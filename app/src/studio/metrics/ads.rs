use super::*;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode};
const TOKEN: &str = "https://oauth2.googleapis.com/token";

#[derive(serde::Deserialize)]
struct Auth {
    email: String,
    rsa_hex: String,
    developer_token: String,
    manager: String,
}

pub(super) fn campaign_scope(id: &str) -> Result<(&str, &str), ApiError> {
    let (customer, ids) = id.split_once(':').ok_or_else(invalid)?;
    if customer.len() != 10
        || !customer.bytes().all(|c| c.is_ascii_digit())
        || ids.len() > 400
        || ids
            .split(',')
            .any(|n| !n.bytes().all(|c| c.is_ascii_digit()) || n.parse::<u64>().is_err() || n.starts_with('0'))
    {
        return Err(invalid());
    }
    Ok((customer, ids))
}

pub(super) async fn report(id: &str, key: &str, today: time::Date) -> Result<Value, ApiError> {
    let (customer, ids) = campaign_scope(id)?;
    let auth: Auth = serde_json::from_str(key).map_err(|_| invalid())?;
    let now = OffsetDateTime::now_utc().unix_timestamp();
    let jwt=encode(&Header::new(Algorithm::RS256),&json!({"iss":auth.email,"aud":TOKEN,"scope":"https://www.googleapis.com/auth/adwords","iat":now-30,"exp":now+300}),&EncodingKey::from_rsa_der(&hex::decode(auth.rsa_hex).map_err(|_|invalid())?)).map_err(|_|unavailable())?;
    let token = fetch(
        CLIENT.post(TOKEN).form(&[("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"), ("assertion", &jwt)]),
    )
    .await?;
    let access = token["access_token"].as_str().ok_or_else(unavailable)?;
    let query = |q: String| {
        fetch(
            CLIENT
                .post(format!("https://googleads.googleapis.com/v24/customers/{customer}/googleAds:search"))
                .header("developer-token", &auth.developer_token)
                .header("login-customer-id", &auth.manager)
                .bearer_auth(access)
                .json(&json!({"query":q})),
        )
    };
    // Leave a day for accounts west of UTC to finish their reporting day.
    let start = today - time::Duration::days(31);
    let end = today - time::Duration::days(2);
    let filter = format!("FROM campaign WHERE campaign.id IN ({ids})");
    let (meta, stats) = tokio::try_join!(
        query(format!("SELECT customer.currency_code, customer.time_zone, campaign.id {filter}")),
        query(format!(
            "SELECT segments.date, metrics.cost_micros, metrics.clicks, metrics.impressions {filter} AND segments.date BETWEEN '{start}' AND '{end}'"
        ))
    )?;
    summarize(ids, &meta, &stats, start)
}

fn summarize(ids: &str, meta: &Value, stats: &Value, start: time::Date) -> Result<Value, ApiError> {
    let campaigns = meta["results"].as_array().ok_or_else(unavailable)?;
    if !ids.split(',').all(|id| campaigns.iter().any(|r| r["campaign"]["id"] == id))
        || stats.get("nextPageToken").is_some()
    {
        return Err(unavailable());
    }
    let account = &campaigns[0]["customer"];
    let currency = account["currencyCode"]
        .as_str()
        .filter(|s| s.len() == 3 && s.bytes().all(|b| b.is_ascii_uppercase()))
        .ok_or_else(unavailable)?;
    let mut days: BTreeMap<_, _> = (0..30).map(|i| ((start + time::Duration::days(i)).to_string(), 0u64)).collect();
    let mut clicks = 0u64;
    let mut impressions = 0u64;
    // Google omits results on successful searches with no activity.
    if stats.get("results").is_none() && stats.get("fieldMask").is_none() {
        return Err(unavailable());
    }
    if let Some(rows) = stats.get("results") {
        for r in rows.as_array().ok_or_else(unavailable)? {
            let n =
                |field: &str| r["metrics"][field].as_str().and_then(|s| s.parse::<u64>().ok()).ok_or_else(unavailable);
            let cost = days.get_mut(r["segments"]["date"].as_str().ok_or_else(unavailable)?).ok_or_else(unavailable)?;
            *cost = cost.checked_add(n("costMicros")?).ok_or_else(unavailable)?;
            clicks = clicks.checked_add(n("clicks")?).ok_or_else(unavailable)?;
            impressions = impressions.checked_add(n("impressions")?).ok_or_else(unavailable)?;
        }
    }
    Ok(
        json!({"micros":days,"currency":currency,"timezone":account["timeZone"],"clicks":clicks,"impressions":impressions}),
    )
}

#[test]
fn ads_scope_and_totals() {
    assert!(campaign_scope("1234567890:1,2").is_ok());
    assert!(campaign_scope("1234567890:1) OR (2").is_err());
    let start = OffsetDateTime::UNIX_EPOCH.date();
    let meta = json!({"results":[{"customer":{"currencyCode":"USD"},"campaign":{"id":"1"}},{"campaign":{"id":"2"}}]});
    let row =
        json!({"metrics":{"costMicros":"500001","clicks":"3","impressions":"8"},"segments":{"date":"1970-01-01"}});
    let stats = json!({"results":[row,row]});
    let summary = summarize("1,2", &meta, &stats, start).unwrap();
    assert_eq!(summary["micros"]["1970-01-01"], 1000002);
    assert_eq!(summary["clicks"], 6);
    assert!(summarize("3", &meta, &stats, start).is_err());
}
