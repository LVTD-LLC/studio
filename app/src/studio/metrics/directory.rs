use super::*;
use std::collections::HashSet;

// Never follow a caller-supplied URL or fetch individual directory pages.
pub(super) fn host(alias: &str) -> Result<String, ApiError> {
    let targets = std::env::var("STUDIO_DIRECTORY_HOSTS").unwrap_or_default();
    targets
        .split(',')
        .filter_map(|s| s.trim().split_once('='))
        .find(|(name, _)| *name == alias)
        .map(|(_, host)| host.to_owned())
        .filter(|host| !host.is_empty() && host.bytes().all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b)))
        .ok_or_else(|| {
            Status(StatusCode::UNPROCESSABLE_ENTITY, "Unknown directory alias. Check STUDIO_DIRECTORY_HOSTS.".into())
        })
}

pub(super) async fn report(alias: &str, old: Option<&str>) -> Result<Value, ApiError> {
    let origin = format!("https://{}", host(alias)?);
    let mut res = CLIENT.get(format!("{origin}/sitemap.xml")).send().await.map_err(|_| unavailable())?;
    if res.status() != StatusCode::OK {
        return Err(unavailable());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| unavailable())? {
        if bytes.len() + chunk.len() > 2_000_000 {
            return Err(unavailable());
        }
        bytes.extend_from_slice(&chunk);
    }
    let count = published(std::str::from_utf8(&bytes).map_err(|_| unavailable())?, &origin)?;
    let day = OffsetDateTime::now_utc().date();
    let mut listed = BTreeMap::<String, usize>::new();
    if let Some(raw) = old {
        let v: Value = serde_json::from_str(raw).map_err(|_| unavailable())?;
        listed = serde_json::from_value(v["listed"].clone()).map_err(|_| unavailable())?;
        let cutoff = (day - time::Duration::days(HISTORY)).to_string();
        listed.retain(|d, _| d > &cutoff);
    }
    listed.insert(day.to_string(), count);
    Ok(json!({"listed":listed}))
}

fn published(xml: &str, origin: &str) -> Result<usize, ApiError> {
    let doc = roxmltree::Document::parse_with_options(
        xml,
        roxmltree::ParsingOptions { nodes_limit: 150_000, ..Default::default() },
    )
    .map_err(|_| unavailable())?;
    let root = doc.root_element();
    if !root.has_tag_name("urlset") {
        return Err(unavailable());
    }
    let prefix = format!("{origin}/projects/");
    let mut slugs = HashSet::new();
    for url in root.children().filter(|n| n.has_tag_name("url")) {
        let loc = url
            .children()
            .find(|n| n.has_tag_name("loc") && n.tag_name().namespace() == root.tag_name().namespace())
            .and_then(|n| n.text())
            .ok_or_else(unavailable)?;
        if let Some(slug) = loc.trim().strip_prefix(&prefix) {
            let slug = slug.trim_end_matches('/');
            if !slug.is_empty() && !slug.contains(['/', '?', '#']) {
                slugs.insert(slug);
            }
        }
    }
    // A changed URL scheme must not overwrite a populated directory with a false zero.
    if slugs.is_empty() {
        return Err(unavailable());
    }
    Ok(slugs.len())
}

#[test]
fn directory_counts_only_unique_canonical_projects() {
    let xml = r#"<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>https://demo.com/projects/a</loc></url>
      <url><loc>https://demo.com/projects/a/</loc></url>
      <url><loc>https://demo.com/projects/b</loc></url>
      <url><loc>https://demo.com/projects/b/edit</loc></url>
      <url><loc>https://other.com/projects/c</loc></url>
      <url><loc>https://demo.com/jobs/a</loc></url></urlset>"#;
    assert_eq!(published(xml, "https://demo.com").unwrap(), 2);
    for invalid in ["<urlset/>", "<urlset>", "<sitemapindex/>", "<urlset><url/></urlset>"] {
        assert!(published(invalid, "https://demo.com").is_err());
    }
}
