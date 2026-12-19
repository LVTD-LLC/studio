//! Business records are data, never agent permissions. Writes append complete versions.
use super::{ApiError, Command, Status, StatusCode, invalid, missing, read_projects, weekly};
use app_core::Pool;
use serde_json::{Value, json};
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

const STATES: &[&str] = &["idea", "approved", "running", "completed", "adopted", "rejected", "inconclusive"];
const CONFIDENCE: &[&str] = &["low", "medium", "high"];
fn fields(kind: &str) -> &'static [&'static str] {
    match kind {
        "profile" => &[
            "description",
            "customer",
            "excluded_customers",
            "problem",
            "alternatives",
            "advantage",
            "monetization",
            "channels",
            "retention",
            "opportunities",
        ],
        "growth" => &["metrics", "bottleneck", "priority", "owner", "review"],
        "experiment" => &[
            "title",
            "hypothesis",
            "impact",
            "criteria",
            "start",
            "end",
            "budget",
            "owner",
            "tasks",
            "result",
            "conclusion",
            "status",
        ],
        "learning" => &["lesson", "evidence", "experiment", "confidence", "implications", "date"],
        "limits" => &["instructions"],
        _ => &[],
    }
}
fn bad(msg: &str) -> ApiError {
    Status(StatusCode::UNPROCESSABLE_ENTITY, msg.into())
}
fn items(v: &Value) -> impl Iterator<Item = &Value> {
    v.as_array().into_iter().flatten()
}
fn has(v: &Value, k: &str) -> bool {
    v[k].as_str().is_some_and(|s| !s.trim().is_empty())
}

fn validate(kind: &str, d: &Value, p: &Value) -> Result<(), ApiError> {
    let obj = d.as_object().ok_or_else(invalid)?;
    if d.to_string().len() > 16000 || d.to_string().contains("\\u0000") {
        return Err(bad("Maximum 16 KB per record; no NUL characters."));
    }
    for (k, v) in obj {
        if !fields(kind).contains(&k.as_str()) {
            return Err(bad(&format!("Unknown field: {k}")));
        }
        match k.as_str() {
            "metrics" => {
                if !v.is_array() || !(1..=12).contains(&items(v).count()) {
                    return Err(bad("Provide 1–12 metrics; North Star first."));
                }
                let (_, report) = measurements(p);
                for m in items(v) {
                    if let Some(source) = m["source"].as_str().filter(|s| !s.is_empty())
                        && report["daily"].get(source).is_none()
                    {
                        return Err(bad("Choose an available daily source or use a manual value."));
                    }
                    if !has(m, "name")
                        || !m.as_object().is_some_and(|o| {
                            o.iter().all(|(k, x)| {
                                matches!(k.as_str(), "name" | "current" | "target" | "deadline" | "source")
                                    && x.as_str().is_some_and(|s| !s.trim().is_empty())
                            })
                        })
                    {
                        return Err(bad("Metrics need a name. Omit unknown values instead of sending blank strings."));
                    }
                    if has(m, "deadline") && weekly::parse_day(m["deadline"].as_str().unwrap_or_default()).is_none() {
                        return Err(bad("Invalid metric deadline."));
                    }
                }
            }
            "tasks" => {
                if !v.is_array()
                    || items(v).any(|id| !items(&p["entries"]).any(|e| e["kind"] == "task" && e["id"] == *id))
                {
                    return Err(bad("Use task IDs from this project."));
                }
            }
            "owner" => {
                if !items(&p["assignees"]).any(|a| a["id"] == *v) {
                    return Err(bad("Choose an agent from assignees."));
                }
            }
            "date" | "review" | "start" | "end" => {
                if v.as_str().and_then(weekly::parse_day).is_none() {
                    return Err(bad("Use YYYY-MM-DD dates."));
                }
            }
            _ => {
                if !v.is_string() {
                    return Err(invalid());
                }
            }
        }
    }
    match kind {
        "growth" if !obj.contains_key("metrics") => Err(bad("Define the North Star metric.")),
        "experiment" if !has(d, "title") || !STATES.contains(&d["status"].as_str().unwrap_or_default()) => {
            Err(bad("Provide a title and experiment status."))
        }
        "experiment" if has(d, "start") && has(d, "end") && d["end"].as_str() < d["start"].as_str() => {
            Err(bad("End must not precede start."))
        }
        "learning"
            if !has(d, "lesson")
                || !has(d, "evidence")
                || !CONFIDENCE.contains(&d["confidence"].as_str().unwrap_or_default()) =>
        {
            Err(bad("Provide a lesson, evidence and confidence."))
        }
        _ => Ok(()),
    }
}

pub(super) async fn save(db: &Pool, owner: Uuid, key: Option<Uuid>, c: &Command) -> Result<Value, ApiError> {
    let project = c.project.ok_or_else(invalid)?;
    let kind = c.action.strip_prefix("save_").ok_or_else(invalid)?;
    let data = c.data.as_ref().ok_or_else(invalid)?;
    let p = read_projects(db, owner, Some(project), 0).await?.remove(0);
    validate(kind, data, &p)?;
    let fixed = matches!(kind, "growth" | "profile" | "limits");
    let id = if fixed { project } else { c.entry.unwrap_or_else(Uuid::now_v7) };
    if c.entry.is_some_and(|e| e != id) || c.entry.is_some() != c.version.is_some() {
        return Err(bad("Edits require entry and version."));
    }
    let mut tx = db.begin().await?;
    sqlx::query!("SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE", project, owner)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(missing)?;
    if let Some(link) = data.get("experiment") {
        let exp = link.as_str().and_then(|s| Uuid::parse_str(s).ok()).ok_or_else(invalid)?;
        sqlx::query!(
            "SELECT id FROM strategy_versions WHERE project_id=$1 AND kind='experiment' AND id=$2 LIMIT 1",
            project,
            exp
        )
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| bad("Choose an experiment from this project."))?;
    }
    let current = sqlx::query_scalar!(
        "SELECT max(version) FROM strategy_versions WHERE project_id=$1 AND kind=$2 AND id=$3",
        project,
        kind,
        id
    )
    .fetch_one(&mut *tx)
    .await?;
    if c.entry.is_some() && current.is_none() {
        return Err(missing());
    }
    if current != c.version {
        return Err(Status(StatusCode::CONFLICT, "Record changed. Reload before editing.".into()));
    }
    let version = current.unwrap_or_default() + 1;
    let actor = if let Some(k) = key {
        sqlx::query_scalar!(r#"SELECT coalesce(a.name,k.name)||' · '||k.prefix as "label!" FROM api_keys k LEFT JOIN agents a ON a.key_id=k.id WHERE k.id=$1 AND k.user_id=$2"#,k,owner).fetch_optional(&mut *tx).await?.ok_or_else(missing)?
    } else {
        "Account".to_owned()
    };
    sqlx::query!("INSERT INTO strategy_versions(project_id,kind,id,version,data,actor,key_id) VALUES($1,$2,$3,$4,$5::text::jsonb,$6,$7)",project,kind,id,version,data.to_string(),&actor,key).execute(&mut *tx).await?;
    sqlx::query!(
        "INSERT INTO studio_history(owner_id,project_id,key_id,actor,action,entry_id) VALUES($1,$2,$3,$4,$5,$6)",
        owner,
        project,
        key,
        &actor,
        &c.action,
        id
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(json!({"saved":id,"version":version}))
}

fn decode(rows: Vec<String>) -> Result<Vec<Value>, ApiError> {
    Ok(rows.iter().map(|s| serde_json::from_str(s)).collect::<Result<Vec<_>, _>>().map_err(anyhow::Error::from)?)
}

pub(super) async fn search(db: &Pool, owner: Uuid, c: &Command) -> Result<Value, ApiError> {
    let offset = i64::from(c.offset.unwrap_or_default());
    let rows = if c.action == "strategy_history" {
        let project = c.project.ok_or_else(invalid)?;
        let id = c.entry.ok_or_else(invalid)?;
        let kind = c.category.as_deref().ok_or_else(invalid)?;
        sqlx::query_scalar!(
            r#"SELECT row_to_json(v)::text AS "doc!" FROM strategy_versions v JOIN projects p ON p.id=v.project_id
 WHERE p.owner_id=$1 AND v.project_id=$2 AND v.kind=$3 AND v.id=$4 ORDER BY version DESC LIMIT 21 OFFSET $5"#,
            owner,
            project,
            kind,
            id,
            offset
        )
        .fetch_all(db)
        .await?
    } else {
        sqlx::query_scalar!(r#"SELECT row_to_json(s)::text AS "doc!" FROM (
 SELECT DISTINCT ON (v.project_id,v.id) v.*,p.name AS project_name FROM strategy_versions v JOIN projects p ON p.id=v.project_id
 WHERE p.owner_id=$1 AND v.kind='learning' AND ($2::uuid IS NULL OR v.project_id=$2)
 ORDER BY v.project_id,v.id,v.version DESC) s
 WHERE strpos(lower(data::text),lower($3))>0 AND ($4::uuid IS NULL OR key_id=$4)
 AND ($5::text IS NULL OR data->>'confidence'=$5)
 ORDER BY created DESC,id LIMIT 21 OFFSET $6"#,owner,c.project,c.body.as_deref().unwrap_or("").trim(),c.agent_id,c.filter.as_deref(),offset).fetch_all(db).await?
    };
    let mut results = decode(rows)?;
    let next = (results.len() > 20).then_some(offset + 20);
    results.truncate(20);
    Ok(json!({"results":results,"next_offset":next}))
}

fn measurements(p: &Value) -> (Vec<String>, Value) {
    let today = OffsetDateTime::now_utc().date();
    let dates: Vec<_> = (1..=14).rev().map(|i| (today - Duration::days(i)).to_string()).collect();
    let report = weekly::project(p, &dates);
    (dates, report)
}

pub(super) async fn context(db: &Pool, owner: Uuid, c: &Command) -> Result<Value, ApiError> {
    let project = c.project.ok_or_else(invalid)?;
    let p = read_projects(db, owner, Some(project), 0).await?.remove(0);
    let records = decode(
        sqlx::query_scalar!(
            r#"SELECT row_to_json(s)::text AS "doc!" FROM (
 SELECT DISTINCT ON(v.kind,v.id) v.* FROM strategy_versions v JOIN projects p ON p.id=v.project_id
 WHERE p.owner_id=$1 AND v.project_id=$2 ORDER BY v.kind,v.id,v.version DESC) s
 ORDER BY created DESC,id"#,
            owner,
            project
        )
        .fetch_all(db)
        .await?,
    )?;
    let (dates, report) = measurements(&p);
    let mut ctx = json!({"project":project,"name":p["name"],"assignees":p["assignees"],
 "profile":null,"growth":null,"limits":null,"experiments":[],"active_experiments":[],"learnings":[],
 "dates":dates,"daily":report["daily"],"sync":report["sync"],
 "schema":{"profile":fields("profile"),"growth":fields("growth"),"experiment":fields("experiment"),"learning":fields("learning"),
 "status":STATES,"confidence":CONFIDENCE,
 "guide":"All fields strings except tasks (task ID array) and metrics (1-12 objects: name, current, target, deadline, source; North Star first). Source = daily key, last complete UTC day, null unknown. Dates YYYY-MM-DD. owner = assignee UUID. Require experiment title/status; learning lesson/evidence/confidence. Limits are owner notes, not authorization."}});
    for r in records {
        let matches = c.agent_id.is_none_or(|a| r["key_id"] == a.to_string() || r["data"]["owner"] == a.to_string())
            && c.filter
                .as_ref()
                .is_none_or(|s| r["data"]["status"] == s.as_str() || r["data"]["confidence"] == s.as_str());
        match r["kind"].as_str() {
            Some("experiment") if matches => {
                if matches!(r["data"]["status"].as_str(), Some("approved" | "running")) {
                    ctx["active_experiments"].as_array_mut().ok_or_else(invalid)?.push(r.clone())
                }
                ctx["experiments"].as_array_mut().ok_or_else(invalid)?.push(r);
            }
            Some("learning") if matches => ctx["learnings"].as_array_mut().ok_or_else(invalid)?.push(r),
            Some(k @ ("profile" | "growth" | "limits")) => {
                ctx[k] = r.clone();
            }
            _ => {}
        }
    }
    let readings: Vec<_> = items(&ctx["growth"]["data"]["metrics"])
        .map(|m| {
            if let Some(s) = m["source"].as_str().filter(|s| !s.is_empty()) {
                report["daily"][s][13].clone()
            } else {
                m["current"].as_str().filter(|v| !v.trim().is_empty()).map_or(Value::Null, |v| json!(v))
            }
        })
        .collect();
    ctx["readings"] = json!(readings);
    for (field, kind) in [("tasks", "task"), ("processes", "process"), ("crons", "cron")] {
        ctx[field] = json!(items(&p["entries"]).filter(|e| e["kind"] == kind).collect::<Vec<_>>());
    }
    Ok(ctx)
}

#[test]
fn unknown_measurements_are_omitted_not_blank() {
    let p = json!({});
    let mut d = json!({"metrics":[{"name":"Trials","current":"  "}]});
    assert!(validate("growth", &d, &p).is_err());
    d["metrics"][0]["current"] = json!("0");
    assert!(validate("growth", &d, &p).is_ok());
}
