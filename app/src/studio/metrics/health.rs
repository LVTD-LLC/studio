use super::*;
use time::{Date, format_description::well_known::Rfc2822};

pub(super) fn validate(provider: &str, id: &str) -> Result<(), ApiError> {
    let valid = match provider {
        "sentry" => id.split_once(':').is_some_and(|(org, p)| {
            !org.is_empty()
                && org.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
                && p.parse::<u64>().is_ok_and(|n| n > 0)
                && p.bytes().all(|b| b.is_ascii_digit())
        }),
        "mailgun" => {
            id.contains('.')
                && id.split('.').all(|s| {
                    !s.is_empty() && s.len() <= 63 && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
                })
        }
        _ => false,
    };
    if valid && id.len() <= 100 { Ok(()) } else { Err(invalid()) }
}

fn daily(v: &Value, mail: bool, today: Date) -> Result<BTreeMap<String, u64>, ApiError> {
    let mut days = BTreeMap::new();
    for row in v[if mail { "stats" } else { "data" }].as_array().ok_or_else(unavailable)? {
        let (day, count) = if mail {
            let stamp = row["time"].as_str().ok_or_else(unavailable)?.replace(" UTC", " +0000");
            (OffsetDateTime::parse(&stamp, &Rfc2822).map_err(|_| unavailable())?.date(), &row["accepted"]["outgoing"])
        } else {
            (
                OffsetDateTime::from_unix_timestamp(row[0].as_i64().ok_or_else(unavailable)?)
                    .map_err(|_| unavailable())?
                    .date(),
                &row[1][0]["count"],
            )
        };
        if day < today && day >= today - time::Duration::days(30) {
            days.insert(day.to_string(), count.as_u64().ok_or_else(unavailable)?);
        }
    }
    if !days.contains_key(&today.previous_day().ok_or_else(unavailable)?.to_string()) {
        return Err(unavailable());
    }
    Ok(days)
}

pub(super) async fn report(provider: &str, id: &str, key: &str, today: Date) -> Result<Value, ApiError> {
    validate(provider, id)?;
    if provider == "mailgun" {
        let result = fetch(
            CLIENT
                .get(format!("https://api.mailgun.net/v3/{id}/stats/total?event=accepted&duration=31d&resolution=day"))
                .basic_auth("api", Some(key)),
        )
        .await?;
        return Ok(json!({"outgoing":daily(&result,true,today)?}));
    }
    let (org, project) = id.split_once(':').ok_or_else(invalid)?;
    let get = |axis| {
        fetch(
            CLIENT
                .get(format!("https://sentry.io/api/0/organizations/{org}/events-stats/"))
                .query(&[
                    ("project", project),
                    ("dataset", "errors"),
                    ("query", "event.type:error"),
                    ("interval", "1d"),
                    ("statsPeriod", "31d"),
                    ("yAxis", axis),
                ])
                .bearer_auth(key),
        )
    };
    let (events, issues) = tokio::try_join!(get("count()"), get("count_unique(issue)"))?;
    Ok(json!({"events":daily(&events,false,today)?,"issues":daily(&issues,false,today)?}))
}

#[test]
fn aggregate_only_complete_days() {
    let today = OffsetDateTime::from_unix_timestamp(86400).unwrap().date();
    let mail = json!({"stats":[{"time":"Thu, 01 Jan 1970 00:00:00 UTC","accepted":{"outgoing":5,"total":7}}]});
    assert_eq!(daily(&mail, true, today).unwrap()["1970-01-01"], 5);
    let events = json!({"data":[[0,[{"count":3}]],[86400,[{"count":11}]]]});
    assert_eq!(daily(&events, false, today).unwrap().into_values().collect::<Vec<_>>(), [3]);
    assert!(daily(&json!({"stats":[]}), true, today).is_err());
    assert!(validate("mailgun", "example.com/other").is_err());
    assert!(validate("sentry", "org:123").is_ok());
    assert!(validate("sentry", "org:-1").is_err());
}
