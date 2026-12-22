//! Browser-only live status. Only the private adapter knows Gateway endpoints and device tokens.
use super::*;
use std::{collections::HashMap, sync::LazyLock, time::Duration};

struct Adapter {
    client: reqwest::Client,
    url: reqwest::Url,
    key: String,
}

static ADAPTER: LazyLock<Option<Adapter>> = LazyLock::new(|| {
    let config = std::env::var("STUDIO_OPENCLAW").ok()?;
    let mut parts = config.split(',');
    let url = reqwest::Url::parse(parts.next()?).ok()?;
    let key = parts.next()?.to_owned();
    if url.scheme() != "https" || url.path() != "/v1/health" || key.len() != 64 || hex::decode(&key).is_err() {
        return None;
    }
    let ca = reqwest::Certificate::from_der(&hex::decode(parts.next()?).ok()?).ok()?;
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .tls_certs_only([ca])
        .timeout(Duration::from_secs(8))
        .build()
        .ok()?;
    Some(Adapter { client, url, key })
});

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Health {
    release: String,
    model: Option<String>,
    uptime_s: u64,
    checked: i64,
    crons: Counts,
    #[serde(default, skip_serializing)]
    jobs: Option<Vec<Job>>,
}
#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Counts {
    enabled: u32,
    ok: u32,
    failed: u32,
    skipped: u32,
    pending: u32,
    overdue: u32,
}
type Reports = HashMap<Uuid, Option<Health>>;

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Detail {
    kind: String,
    model: Option<String>,
    inherited: bool,
    thinking: Option<String>,
    timeout_s: Option<u64>,
    duration_ms: Option<u64>,
    errors: Option<u64>,
    prompt: Option<String>,
    truncated: bool,
    checked: i64,
}

pub(super) async fn detail(entry: Uuid, job: Uuid) -> Result<Value, ApiError> {
    let adapter = ADAPTER.as_ref().ok_or_else(missing)?;
    let result: Detail = fetch(adapter, &json!({"entry":entry,"job":job})).await.ok_or_else(missing)?;
    Ok(json!(result))
}

async fn fetch<T: serde::de::DeserializeOwned>(adapter: &Adapter, catalog: &Value) -> Option<T> {
    let mut res = adapter.client.post(adapter.url.clone()).json(catalog).bearer_auth(&adapter.key).send().await.ok()?;
    if res.status() != StatusCode::OK {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.ok()? {
        if bytes.len() + chunk.len() > 524288 {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).ok()
}

fn merge(data: &mut Value, reports: &Reports) {
    // Match only the signed-in owner's keys, never a mutable name or a requested agent ID.
    if let Some(keys) = data["keys"].as_array_mut() {
        for key in keys {
            if let Some(report) =
                key["entry"].as_str().and_then(|id| Uuid::parse_str(id).ok()).and_then(|id| reports.get(&id))
            {
                key["runtime"] = json!(report);
            }
        }
    }
}

#[cfg(test)]
#[test]
fn matches_only_owned_ids_and_rejects_unexpected_fields() {
    let a = "00000000-0000-0000-0000-000000000001";
    let b = "00000000-0000-0000-0000-000000000002";
    let mut profile = json!({"keys":[{"entry":a,"name":"same"}]});
    let mut reports = json!({a:null,b:{"release":"2026.12.8","model":null,"uptime_s":32,"checked":42,
        "crons":{"enabled":1,"ok":0,"failed":1,"skipped":0,"pending":0,"overdue":0}}});
    merge(&mut profile, &serde_json::from_value(reports.clone()).unwrap());
    assert_eq!(profile, json!({"keys":[{"entry":a,"name":"same","runtime":null}]}));
    reports[b]["token"] = json!("not allowed");
    assert!(serde_json::from_value::<Reports>(reports).is_err());
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Job {
    id: Uuid,
    name: String,
    matches: Vec<Uuid>,
    schedule: String,
    enabled: bool,
    last: Option<i64>,
    next: Option<i64>,
    status: String,
    overdue: bool,
}

// Keep the last complete observation. Missing from a successful page is distinct
// from a failed read. Archive disappeared jobs for 30 days, preserving overrides.
fn reconcile(previous: &Value, jobs: &[Job], checked: i64) -> Value {
    let mut next = json!({});
    if let Some(old) = previous.as_object() {
        for (id, job) in old {
            let removed = job["removed"].as_i64().unwrap_or(checked);
            if checked - removed < 30 * 86400 {
                next[id] = job.clone();
                next[id]["removed"] = json!(removed);
            }
        }
    }
    for job in jobs {
        next[job.id.to_string()] = json!(job);
    }
    next
}

pub(super) async fn attach(db: &app_core::Pool, owner: Uuid, c: &Command, data: &mut Value) -> Result<(), ApiError> {
    if c.action == "cron_choice" {
        let key = c.entry.ok_or_else(invalid)?;
        let job = Uuid::parse_str(c.external_id.as_deref().ok_or_else(invalid)?).map_err(|_| invalid())?;
        if c.status.as_deref() == Some("auto") {
            sqlx::query!("DELETE FROM cron_choices c USING api_keys k WHERE c.key_id=k.id AND k.user_id=$1 AND c.key_id=$2 AND job_id=$3",owner,key,job).execute(db).await?;
        } else if sqlx::query!(
            r#"INSERT INTO cron_choices(key_id,job_id,project_id)
            SELECT i.key_id,$3::uuid,$4::uuid FROM cron_inventory i JOIN api_keys k ON k.id=i.key_id
            WHERE k.user_id=$1 AND i.key_id=$2 AND i.jobs ? ($3::uuid)::text
            AND ($4 IS NULL OR EXISTS (SELECT FROM projects WHERE id=$4 AND owner_id=$1))
            ON CONFLICT(key_id,job_id) DO UPDATE SET project_id=excluded.project_id"#,
            owner,
            key,
            job,
            c.project
        )
        .execute(db)
        .await?
        .rows_affected()
            == 0
        {
            return Err(missing());
        }
    }
    let projects = sqlx::query!(
        r#"SELECT p.id,p.name,p.domain,c.external_id as "repo?"
        FROM projects p LEFT JOIN connections c ON c.project_id=p.id AND c.provider='github'
        WHERE p.owner_id=$1 ORDER BY lower(p.name)"#,
        owner
    )
    .fetch_all(db)
    .await?;
    let keys = data["keys"].as_array().ok_or_else(invalid)?.iter().map(|k| k["entry"].clone()).collect::<Vec<_>>();
    let catalog = json!({"keys":keys,"projects":projects.iter().map(|p|json!({"id":p.id,"name":p.name,"domain":p.domain,"repo":p.repo})).collect::<Vec<_>>()});
    data["catalog"] = catalog["projects"].clone();
    let reports = if let Some(adapter) = ADAPTER.as_ref() {
        let reports: Option<Reports> = fetch(adapter, &catalog).await;
        if reports.is_none() {
            data["runtime_unavailable"] = json!(true);
        }
        reports.unwrap_or_default()
    } else {
        Reports::new()
    };
    merge(data, &reports);
    let observations = sqlx::query!(
        r#"SELECT i.key_id,i.checked,i.jobs,
        (SELECT jsonb_object_agg(c.job_id::text,c.project_id) FROM cron_choices c WHERE c.key_id=i.key_id) as choices
        FROM cron_inventory i JOIN api_keys k ON k.id=i.key_id WHERE k.user_id=$1"#,
        owner
    )
    .fetch_all(db)
    .await?;
    for k in data["keys"].as_array_mut().ok_or_else(invalid)? {
        let id = serde_json::from_value::<Uuid>(k["entry"].clone()).map_err(|_| invalid())?;
        let old = observations.iter().find(|r| r.key_id == id);
        let mut jobs = old.map_or(Value::Null, |r| r.jobs.clone());
        let mut checked = old.map_or(0, |r| r.checked);
        if let Some(Some(report)) = reports.get(&id)
            && let Some(page) = &report.jobs
            && report.checked >= checked
        {
            if report.checked > checked {
                jobs = reconcile(&jobs, page, report.checked);
                checked = report.checked;
                sqlx::query!(
                    r#"INSERT INTO cron_inventory(key_id,checked,jobs)
                    SELECT id,$3,$4 FROM api_keys WHERE id=$1 AND user_id=$2
                    ON CONFLICT(key_id) DO UPDATE SET checked=excluded.checked,jobs=excluded.jobs
                    WHERE cron_inventory.checked<excluded.checked"#,
                    id,
                    owner,
                    checked,
                    jobs
                )
                .execute(db)
                .await?;
            }
            k["fresh"] = json!(true);
        }
        if checked > 0 {
            k["observed"] = json!(checked);
            k["inventory"] = jobs;
            k["choices"] = json!(old.and_then(|r| r.choices.as_ref()));
        }
    }
    Ok(())
}

#[cfg(test)]
#[test]
fn complete_snapshots_replace_archive_and_restore_by_id() {
    let id = "00000000-0000-0000-0000-000000000001";
    let job =
        json!({"id":id,"name":"daily","matches":[],"schedule":"UTC","enabled":false,"status":"ok","overdue":false});
    let jobs: Vec<Job> = serde_json::from_value(json!([job])).unwrap();
    let first = reconcile(&Value::Null, &jobs, 1);
    let gone = reconcile(&first, &[], 2);
    assert_eq!(gone[id]["removed"], 2);
    assert_eq!(reconcile(&gone, &jobs, 3), first);
    assert_eq!(reconcile(&gone, &[], 31 * 86400), json!({}));
    let mut bad = job;
    bad["payload"] = json!("not allowed");
    assert!(serde_json::from_value::<Job>(bad).is_err());
}
