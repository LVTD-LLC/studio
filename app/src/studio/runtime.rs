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
        .timeout(Duration::from_secs(5))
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

async fn fetch(adapter: &Adapter) -> Option<Reports> {
    let mut res = adapter.client.get(adapter.url.clone()).bearer_auth(&adapter.key).send().await.ok()?;
    if res.status() != StatusCode::OK {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.ok()? {
        if bytes.len() + chunk.len() > 32768 {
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

pub(super) async fn attach(data: &mut Value) {
    if let Some(adapter) = ADAPTER.as_ref() {
        if let Some(reports) = fetch(adapter).await {
            merge(data, &reports);
        } else {
            data["runtime_unavailable"] = json!(true);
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
