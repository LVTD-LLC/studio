//! Compact, read-only projection of the same owner-scoped snapshots as the dashboard.
use super::{ApiError, Command, invalid, read_projects};
use serde_json::{Value, json};
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

pub(super) async fn report(db: &app_core::Pool, owner: Uuid, c: &Command) -> Result<Value, ApiError> {
    let today = OffsetDateTime::now_utc().date();
    let end = if c.action == "last_week" {
        today - Duration::days(i64::from(today.weekday().number_days_from_monday()))
    } else {
        today
    };
    let dates: Vec<_> = (1..=14).rev().map(|n| (end - Duration::days(n)).to_string()).collect();
    let offset = c.offset.unwrap_or_default() as usize;
    let page = read_projects(db, owner, c.project, 0).await?;
    let next = (page.len().saturating_sub(offset) > 10).then(|| offset + 10);
    let mut projects = Vec::new();
    for row in page.into_iter().skip(offset).take(10) {
        // Only show contains shipping and entries. Bound detail reads and never forward raw snapshots.
        let p = if c.project.is_some() {
            row
        } else {
            let id = row["id"].as_str().and_then(|s| Uuid::parse_str(s).ok()).ok_or_else(invalid)?;
            read_projects(db, owner, Some(id), 0).await?.remove(0)
        };
        projects.push(project(&p, &dates));
    }
    Ok(json!({"dates":dates,"start":dates[7],"through":dates[13],"projects":projects,"next_offset":next,
      "guide":"Daily arrays: previous 7 then report 7, null = unknown. Net changes require adjacent observations. Search dates Pacific; ads account-local. Current counts are live, not historical. Recent samples filter the latest 20 per feed; use show with offset for history."}))
}

pub(super) fn project(p: &Value, dates: &[String]) -> Value {
    let mut series = json!({});
    let mut sync = json!({});
    for (provider, s) in p["sources"].as_object().into_iter().flatten() {
        let d = &s["snapshot"];
        sync[provider] = json!({"synced":s["synced"],"pending":d.is_null() && provider!="github"});
        let mut add = |key: &str, days: &Value, net: bool| {
            let values: Vec<_> = dates
                .iter()
                .map(|day| {
                    let v = &days[day];
                    if net {
                        let Some(before) = day_before(day) else { return Value::Null };
                        return match (v.as_f64(), days[before].as_f64()) {
                            (Some(a), Some(b)) => json!(a - b),
                            _ => Value::Null,
                        };
                    }
                    if v.is_number() {
                        return v.clone();
                    }
                    if provider == "github"
                        && s["synced"].as_str().and_then(|x| x.get(..10)).is_some_and(|x| day.as_str() < x)
                    {
                        return json!(0);
                    }
                    Value::Null
                })
                .collect();
            series[format!("{provider}:{key}")] = json!(values);
        };
        match provider.as_str() {
            "github" => add("merged", &p["pr_days"], false),
            "postgres" => {
                for (name, report) in std::iter::once(("", d))
                    .chain(d["reports"].as_object().into_iter().flatten().map(|(k, v)| (k.as_str(), v)))
                {
                    let mut columns = json!({});
                    for row in report["rows"].as_array().into_iter().flatten() {
                        let Some(day) = row["day"].as_str() else { continue };
                        for (k, v) in row.as_object().into_iter().flatten() {
                            if v.is_number() {
                                columns[k][day] = v.clone();
                            }
                        }
                    }
                    for (key, days) in columns.as_object().into_iter().flatten() {
                        let label = match name {
                            "" => key.clone(),
                            "Closing" => format!("net:{key}"),
                            _ => format!("{name}:{key}"),
                        };
                        add(&label, days, name == "Closing");
                    }
                }
            }
            "stripe" | "openseo" => {
                for (k, days) in d["series"].as_object().into_iter().flatten() {
                    let key = if provider == "stripe" { format!("net_minor:{k}") } else { k.clone() };
                    add(&key, days, false);
                }
                if provider == "stripe" && d["payments"] == 0 {
                    let mut zero = json!({});
                    if let Some(from) = d["from"].as_str().and_then(parse_day) {
                        for i in 0..d["day_count"].as_i64().unwrap_or(30).clamp(0, 366) {
                            zero[(from + Duration::days(i)).to_string()] = json!(0);
                        }
                    }
                    add("payments", &zero, false);
                }
            }
            "google-ads" => add(&format!("micros:{}", d["currency"].as_str().unwrap_or("")), &d["micros"], false),
            "directory" => add("net_listings", &d["listed"], true),
            "listmonk" => add("net_confirmed", &d["confirmed"], true),
            "sentry" => {
                add("events", &d["events"], false);
                add("distinct_issues", &d["issues"], false);
            }
            "mailgun" => add("accepted", &d["outgoing"], false),
            "posthog-us" | "posthog-eu" => {
                add("pageviews", &d["days"], false);
                add("daily_unique", &d["visitors"], false);
            }
            _ => {}
        }
    }
    let within = |v: &Value| {
        v.as_str().and_then(|s| s.get(..10)).is_some_and(|day| day >= dates[7].as_str() && day <= dates[13].as_str())
    };
    let mut result = json!({"id":p["id"],"name":p["name"],"domain":p["domain"],"sync":sync,"daily":series,
      "current":{"tasks":p["tasks"],"open":p["pending"],"checks_done":p["ready"],"checks_applicable":p["total"],"crons":p["crons"]}});
    for kind in ["pulls", "commits"] {
        let items: Vec<_> = p["shipping"][kind]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|v| within(&v["shipped"]))
            .map(|v| json!([v["shipped"], v["ref"], v["title"]]))
            .collect();
        result[kind] = json!(items);
    }
    let updates:Vec<_>=p["entries"].as_array().into_iter().flatten().filter(|v|within(&v["created"]) && matches!(v["kind"].as_str(),Some("task"|"log"))).take(20)
        .map(|v|json!({"created":v["created"],"kind":v["kind"],"status":v["status"],"body":v["body"].as_str().unwrap_or_default().chars().take(240).collect::<String>()})).collect();
    result["created"] = json!(updates);
    result
}
pub(super) fn parse_day(day: &str) -> Option<time::Date> {
    time::Date::parse(day, time::macros::format_description!("[year]-[month]-[day]")).ok()
}
fn day_before(day: &str) -> Option<String> {
    Some(parse_day(day)?.previous_day()?.to_string())
}

#[test]
fn separates_net_from_events_and_omits_connection_details() {
    let dates: Vec<_> = (1..=14).map(|d| format!("2026-12-{d:02}")).collect();
    let p = json!({"sources":{"postgres":{"sql":"private","snapshot":{"rows":[{"day":"2026-12-09","trials":3}],"reports":{"Closing":{"rows":[{"day":"2026-12-08","users":9},{"day":"2026-12-09","users":6}]}}}},"github":{"synced":"2026-12-09T01:00:00Z"}}});
    let r = project(&p, &dates);
    assert!(!r.to_string().contains("private"));
    assert_eq!(r["daily"]["postgres:trials"][8], 3);
    assert_eq!(r["daily"]["postgres:net:users"][8], -3.0);
    assert!(r["daily"]["postgres:net:users"][7].is_null());
    assert_eq!(r["daily"]["github:merged"][7], 0);
    assert!(r["daily"]["github:merged"][8].is_null());
}
