mod ads;
mod directory;
pub(crate) mod github;
mod health;
mod listmonk;
mod postgres;
use super::*;
use app_core::Pool;
use reqwest::Client;
use std::{collections::BTreeMap, sync::LazyLock, time::Duration};
use time::OffsetDateTime;

static CLIENT: LazyLock<Client> = LazyLock::new(|| {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(12))
        .build()
        .expect("metrics HTTP client")
});
fn unavailable() -> ApiError {
    Status(
        StatusCode::BAD_GATEWAY,
        "Refresh failed. Check project, permissions and provider availability. Previous data retained.".into(),
    )
}
pub(super) async fn operate(db: &Pool, owner: Uuid, p: Uuid, c: &Command) -> Result<(), ApiError> {
    let provider = field(c.provider.as_deref(), 20)?;
    if !matches!(
        provider,
        "posthog-us"
            | "posthog-eu"
            | "openseo"
            | "stripe"
            | "postgres"
            | "github"
            | "listmonk"
            | "directory"
            | "mailgun"
            | "sentry"
            | "google-ads"
    ) {
        return Err(invalid());
    }
    if c.action == "disconnect" {
        if sqlx::query!("DELETE FROM connections c USING projects p WHERE c.project_id=p.id AND p.id=$1 AND p.owner_id=$2 AND provider=$3",p,owner,provider).execute(db).await?.rows_affected()==0{return Err(missing())}
        return Ok(());
    }
    let key = std::env::var("STUDIO_MASTER_KEY")
        .ok()
        .filter(|s| s.len() >= 32)
        .ok_or_else(|| Status(StatusCode::SERVICE_UNAVAILABLE, "Configure STUDIO_MASTER_KEY first.".into()))?;
    if c.action == "query" {
        if provider != "postgres" {
            return Err(invalid());
        }
        let sql = field(c.sql.as_deref(), 8000)?;
        let r=sqlx::query!(r#"SELECT external_id,revision,pgp_sym_decrypt(credential,$3) AS "password!" FROM connections JOIN projects ON project_id=id WHERE project_id=$1 AND owner_id=$2 AND provider='postgres'"#,p,owner,&key).fetch_optional(db).await?.ok_or_else(missing)?;
        let result = postgres::report(db, owner, p, &r.external_id, &r.password, sql).await?;
        if sqlx::query!("UPDATE connections SET statement=$1,snapshot=$2::text::jsonb,synced=now(),revision=gen_random_uuid() WHERE project_id=$3 AND provider='postgres' AND revision=$4",sql,result.to_string(),p,r.revision).execute(db).await?.rows_affected()==0{return Err(missing())}
        return Ok(());
    }
    if c.action == "connect_app" {
        if provider != "github" || c.credential.is_some() {
            return Err(invalid());
        }
        return github::sync(db, owner, p, field(c.external_id.as_deref(), 200)?, github::APP, &key, None).await;
    }
    if c.action == "connect" {
        if provider == "github" {
            let repo = field(c.external_id.as_deref(), 200)?;
            let token = c.credential.as_deref().unwrap_or("").trim();
            if token == github::APP || token.len() > 1024 || token.chars().any(char::is_control) {
                return Err(invalid());
            }
            return github::sync(db, owner, p, repo, token, &key, None).await;
        }
        let ext = c.external_id.as_deref().unwrap_or("").trim();
        let token = if provider == "directory" {
            directory::host(ext)?;
            "public"
        } else {
            field(c.credential.as_deref(), if provider == "google-ads" { 8192 } else { 1024 })?
        };
        if provider == "listmonk" {
            listmonk::target(ext, token)?;
        }
        if provider == "google-ads" {
            ads::campaign_scope(ext)?;
        } else if matches!(provider, "mailgun" | "sentry") {
            health::validate(provider, ext)?;
        } else if ext.len() > 100
            || !ext.bytes().all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
            || (provider != "stripe" && ext.is_empty())
            || (provider.starts_with("posthog") && ext.parse::<u64>().is_err())
            || (provider == "openseo" && !token.starts_with("Basic "))
        {
            return Err(invalid());
        }
        if provider == "postgres" {
            let sql = field(c.sql.as_deref(), 8000)?;
            let result = postgres::report(db, owner, p, ext, token, sql).await?;
            if sqlx::query!("INSERT INTO connections(project_id,provider,external_id,credential,statement,snapshot,synced) SELECT id,'postgres',$3,pgp_sym_encrypt($4,$5),$6,$7::text::jsonb,now() FROM projects WHERE id=$1 AND owner_id=$2 ON CONFLICT(project_id,provider) DO UPDATE SET external_id=$3,credential=excluded.credential,statement=$6,snapshot=excluded.snapshot,synced=now(),revision=gen_random_uuid(),refresh_due=now()",p,owner,ext,token,&key,sql,result.to_string()).execute(db).await?.rows_affected()==0{return Err(missing())}
            return Ok(());
        }
        if sqlx::query!("INSERT INTO connections(project_id,provider,external_id,credential) SELECT id,$3,$4,pgp_sym_encrypt($5,$6) FROM projects WHERE id=$1 AND owner_id=$2 ON CONFLICT(project_id,provider) DO UPDATE SET external_id=$4,credential=excluded.credential,revision=gen_random_uuid(),snapshot=NULL,synced=NULL,refresh_due=now()",p,owner,provider,ext,token,&key).execute(db).await?.rows_affected()==0{return Err(missing())}
        return Ok(());
    }
    refresh(db, owner, p, provider, &key, None).await
}

pub(crate) async fn refresh_scheduled(db: &Pool, p: Uuid, provider: &str, revision: Uuid) -> Result<(), ApiError> {
    let Some(owner) = sqlx::query_scalar!(
        "SELECT owner_id FROM projects JOIN connections ON projects.id=project_id
        WHERE project_id=$1 AND provider=$2 AND revision=$3",
        p,
        provider,
        revision
    )
    .fetch_optional(db)
    .await?
    else {
        return Ok(());
    };
    let key = std::env::var("STUDIO_MASTER_KEY").map_err(|_| unavailable())?;
    refresh(db, owner, p, provider, &key, Some(revision)).await
}

async fn refresh(
    db: &Pool,
    owner: Uuid,
    p: Uuid,
    provider: &str,
    key: &str,
    expected: Option<Uuid>,
) -> Result<(), ApiError> {
    let Some(row) = sqlx::query!(
        r#"SELECT revision,external_id,statement,CASE WHEN provider IN ('listmonk','directory') THEN snapshot::text END AS history,pgp_sym_decrypt(credential,$4) as "token!"
        FROM projects p JOIN connections c ON c.project_id=p.id
        WHERE p.id=$1 AND owner_id=$2 AND provider=$3 AND ($5::uuid IS NULL OR revision=$5) AND (snapshot->>'mode') IS DISTINCT FROM 'push'"#,
        p,
        owner,
        provider,
        key,
        expected
    )
    .fetch_optional(db)
    .await?
    else {
        return if expected.is_some() { Ok(()) } else { Err(missing()) };
    };
    if provider == "github" {
        return github::sync(db, owner, p, &row.external_id, &row.token, key, Some(row.revision)).await;
    }
    let data = if provider == "directory" {
        directory::report(&row.external_id, row.history.as_deref()).await?
    } else if provider == "listmonk" {
        listmonk::report(&row.external_id, &row.token, row.history.as_deref()).await?
    } else if provider == "postgres" {
        postgres::report(db, owner, p, &row.external_id, &row.token, row.statement.as_deref().ok_or_else(invalid)?)
            .await?
    } else {
        tokio::time::timeout(Duration::from_secs(22), pull(provider, &row.external_id, &row.token))
            .await
            .map_err(|_| unavailable())??
    };
    if sqlx::query!("UPDATE connections SET snapshot=$1::text::jsonb,synced=now() WHERE project_id=$2 AND provider=$3 AND revision=$4",data.to_string(),p,provider,row.revision).execute(db).await?.rows_affected()==0{return Err(missing())}
    Ok(())
}
async fn fetch(r: reqwest::RequestBuilder) -> Result<Value, ApiError> {
    let res = r.send().await.and_then(|r| r.error_for_status()).map_err(|_| unavailable())?;
    let raw = res.text().await.map_err(|_| unavailable())?;
    let data = raw.lines().find_map(|l| l.strip_prefix("data:")).unwrap_or(&raw);
    serde_json::from_str(data).map_err(|_| unavailable())
}
const HISTORY: i64 = 366;
async fn pull(provider: &str, id: &str, key: &str) -> Result<Value, ApiError> {
    let today = OffsetDateTime::now_utc().date();
    if provider == "google-ads" {
        return ads::report(id, key, today).await;
    }
    if matches!(provider, "mailgun" | "sentry") {
        return health::report(provider, id, key, today).await;
    }
    let start = today - time::Duration::days(HISTORY);
    let empty_days = || -> BTreeMap<String, i64> {
        (0..HISTORY).map(|d| ((start + time::Duration::days(d)).to_string(), 0)).collect()
    };
    if provider == "openseo" {
        let mut counts = empty_days();
        let mut exposure = empty_days();
        let v=fetch(CLIENT.post("https://openseo.lvtd.dev/mcp").header("Authorization",key).header("Accept","application/json, text/event-stream").json(&json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_search_console_performance","arguments":{"projectId":id,"dimensions":["date"],"startDate":start.to_string(),"endDate":(today-time::Duration::DAY).to_string()}}}))).await?;
        let data = &v["result"]["structuredContent"];
        if data["ok"] != true {
            return Err(unavailable());
        }
        let mut clicks = 0;
        let mut impressions = 0;
        for r in data["rows"].as_array().ok_or_else(unavailable)? {
            if let Some(date) = r["date"].as_str().or_else(|| r["keys"][0].as_str()) {
                counts.insert(date.into(), r["clicks"].as_i64().ok_or_else(unavailable)?);
                exposure.insert(date.into(), r["impressions"].as_i64().ok_or_else(unavailable)?);
            }
            clicks += r["clicks"].as_u64().ok_or_else(unavailable)?;
            impressions += r["impressions"].as_u64().ok_or_else(unavailable)?;
        }
        return Ok(
            json!({"series":{"Clicks":counts,"Impressions":exposure},"clicks":clicks,"impressions":impressions,"from":start.to_string()}),
        );
    }
    if provider == "stripe" {
        let mut cursor = None;
        let mut totals = BTreeMap::<String, i64>::new();
        let mut payments = 0;
        let mut series = BTreeMap::<String, BTreeMap<String, i64>>::new();
        for _ in 0..50 {
            let mut r = CLIENT.get("https://api.stripe.com/v1/charges").bearer_auth(key).query(&[
                ("limit", 100),
                ("created[gte]", start.midnight().assume_utc().unix_timestamp()),
                ("created[lt]", today.midnight().assume_utc().unix_timestamp()),
            ]);
            if !id.is_empty() {
                r = r.header("Stripe-Context", id).header("Stripe-Version", "2025-09-30.clover")
            }
            if let Some(after) = cursor {
                r = r.query(&[("starting_after", after)])
            }
            let page = fetch(r).await?;
            let rows = page["data"].as_array().ok_or_else(unavailable)?;
            for charge in rows {
                if charge["paid"] == true && charge["captured"] == true {
                    let currency = charge["currency"].as_str().ok_or_else(unavailable)?.to_owned();
                    let amount = charge["amount_captured"].as_i64().ok_or_else(unavailable)?
                        - charge["amount_refunded"].as_i64().ok_or_else(unavailable)?;
                    *totals.entry(currency.clone()).or_default() += amount;
                    let day = OffsetDateTime::from_unix_timestamp(charge["created"].as_i64().ok_or_else(unavailable)?)
                        .map_err(|_| unavailable())?
                        .date()
                        .to_string();
                    *series.entry(currency).or_insert_with(empty_days).entry(day).or_default() += amount;
                    payments += 1;
                }
            }
            if page["has_more"] == false {
                return Ok(
                    json!({"series":series,"payments":payments,"day_count":HISTORY,"minor_units":totals,"from":start.to_string()}),
                );
            }
            cursor = Some(rows.last().and_then(|r| r["id"].as_str()).ok_or_else(unavailable)?.to_owned());
        }
        return Err(unavailable());
    }
    let region = if provider == "posthog-us" { "us" } else { "eu" };
    // HogQL toDate has no timezone argument. Bucket epoch seconds so the
    // series always aligns with the UTC window, even across DST changes.
    let epoch = start.midnight().assume_utc().unix_timestamp();
    let end = today.midnight().assume_utc().unix_timestamp();
    let query = traffic_query(epoch, end);
    let v = fetch(
        CLIENT
            .post(format!("https://{region}.posthog.com/api/projects/{id}/query/"))
            .bearer_auth(key)
            .json(&json!({"query":{"kind":"HogQLQuery","query":query}})),
    )
    .await?;
    traffic(start, &v)
}

// PostHog defaults to 100 rows, which would drop the newest days before zero filling.
fn traffic_query(epoch: i64, end: i64) -> String {
    format!(
        "SELECT intDiv(toUnixTimestamp(timestamp) - {epoch},86400) AS day_index, count(), uniqExact(distinct_id) FROM events WHERE event = '$pageview' AND toUnixTimestamp(timestamp) >= {epoch} AND toUnixTimestamp(timestamp) < {end} GROUP BY day_index ORDER BY day_index LIMIT {HISTORY}"
    )
}

fn traffic(start: time::Date, v: &Value) -> Result<Value, ApiError> {
    let mut days: BTreeMap<_, u64> = (0..HISTORY).map(|d| ((start + time::Duration::days(d)).to_string(), 0)).collect();
    let mut visitors = days.clone();
    for r in v["results"].as_array().ok_or_else(unavailable)? {
        let index = r[0].as_i64().filter(|n| (0..HISTORY).contains(n)).ok_or_else(unavailable)?;
        let day = (start + time::Duration::days(index)).to_string();
        days.insert(day.clone(), r[1].as_u64().ok_or_else(unavailable)?);
        visitors.insert(day, r[2].as_u64().ok_or_else(unavailable)?);
    }
    Ok(json!({"views":days.values().sum::<u64>(),"days":days,"visitors":visitors}))
}

#[test]
fn sparse_traffic_fills_missing_days_and_rejects_bad_buckets() {
    let start = time::macros::date!(2026 - 01 - 30);
    let series = traffic(start, &json!({"results":[[0,2,1],[29,7,5]]})).unwrap();
    assert!(traffic_query(0, 366 * 86400).ends_with("LIMIT 366"));
    assert_eq!(series["visitors"]["2026-02-01"], 0);
    assert_eq!(series["visitors"]["2026-02-28"], 5);
    assert!(traffic(start, &json!({"results":[[0,2]]})).is_err());
    assert_eq!(series["views"], 9);
    assert_eq!(series["days"]["2026-02-01"], 0);
    assert_eq!(series["days"]["2026-02-28"], 7);
    assert_eq!(traffic(start, &json!({"results":[[365,42,30]]})).unwrap()["days"]["2027-01-30"], 42);
    assert_eq!(series["days"].as_object().unwrap().len(), HISTORY as usize);
    assert!(traffic(start, &json!({"results":[[HISTORY,7,3]]})).is_err());
}
