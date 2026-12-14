use super::*;

// Only operators choose destinations. Never forward a token to a caller-provided URL.
pub(super) fn target<'a>(alias: &str, credential: &'a str) -> Result<(String, u64, &'a str, &'a str), ApiError> {
    let config = std::env::var("STUDIO_LISTMONK_TARGETS").unwrap_or_default();
    let (host, id) = config
        .split(',')
        .filter_map(|s| s.trim().split_once('='))
        .find(|(name, _)| *name == alias)
        .and_then(|(_, v)| v.split_once('/'))
        .ok_or_else(|| {
            Status(StatusCode::UNPROCESSABLE_ENTITY, "Unknown Listmonk alias. Check STUDIO_LISTMONK_TARGETS.".into())
        })?;
    let id = id.parse::<u64>().ok().filter(|n| *n > 0).ok_or_else(invalid)?;
    if host.is_empty() || !host.bytes().all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b)) {
        return Err(invalid());
    }
    let (user, key) = credential.split_once(':').filter(|(u, k)| !u.is_empty() && !k.is_empty()).ok_or_else(invalid)?;
    Ok((format!("https://{host}/api/lists/{id}"), id, user, key))
}

pub(super) async fn report(alias: &str, credential: &str, old: Option<&str>) -> Result<Value, ApiError> {
    let (url, id, user, key) = target(alias, credential)?;
    let v = fetch(CLIENT.get(url).basic_auth(user, Some(key))).await?;
    snapshot(&v, id, old, OffsetDateTime::now_utc().date())
}

fn snapshot(v: &Value, id: u64, old: Option<&str>, day: time::Date) -> Result<Value, ApiError> {
    let data = &v["data"];
    if data["id"].as_u64() != Some(id) {
        return Err(unavailable());
    }
    let counts = data["subscriber_statuses"].as_object().ok_or_else(unavailable)?;
    let count = |key: &str| counts.get(key).map_or(Ok(0), |n| n.as_u64().ok_or_else(unavailable));
    let mut confirmed = BTreeMap::<String, u64>::new();
    if let Some(raw) = old {
        let history: Value = serde_json::from_str(raw).map_err(|_| unavailable())?;
        confirmed = serde_json::from_value(history["confirmed"].clone()).map_err(|_| unavailable())?;
        let cutoff = (day - time::Duration::days(HISTORY)).to_string();
        confirmed.retain(|d, _| d > &cutoff);
    }
    confirmed.insert(day.to_string(), count("confirmed")?);
    Ok(json!({"confirmed":confirmed,"pending":count("unconfirmed")?}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn listmonk_daily_counts() {
        let response = json!({"data":{"id":3,"subscriber_statuses":{"confirmed":3,"unconfirmed":12,"unsubscribed":1},"subscriber_count":16}});
        let old = r#"{"confirmed":{"2024-01-01":1,"2026-12-13":2,"2026-12-14":9}}"#;
        let day = time::Date::from_calendar_date(2026, time::Month::December, 14);
        let day = day.unwrap();
        assert_eq!(
            snapshot(&response, 3, Some(old), day).unwrap(),
            json!({"confirmed":{"2026-12-13":2,"2026-12-14":3},"pending":12})
        );
        assert!(snapshot(&response, 4, None, day).is_err());
        assert!(snapshot(&json!({"data":{"id":3}}), 3, None, day).is_err());
        assert_eq!(
            snapshot(&json!({"data":{"id":3,"subscriber_statuses":{}}}), 3, None, day).unwrap()["confirmed"]["2026-12-14"],
            0
        );
    }
}
