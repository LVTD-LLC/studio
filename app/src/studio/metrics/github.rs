//! Only repository identifiers reach GitHub. Do not follow redirects or persist response bodies.
use super::*;

pub(super) fn repository(input: &str) -> Result<&str, ApiError> {
    let repo = input
        .trim()
        .strip_prefix("https://github.com/")
        .unwrap_or(input.trim())
        .trim_end_matches('/')
        .trim_end_matches(".git");
    let (owner, name) = repo.split_once('/').ok_or_else(invalid)?;
    if owner.len() > 39
        || name.len() > 100
        || [owner, name].into_iter().any(|part| {
            matches!(part, "" | "." | "..") || !part.bytes().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        })
    {
        return Err(Status(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Use a GitHub repository link or owner/repository.".into(),
        ));
    }
    Ok(repo)
}

fn change(item: &Value, kind: &str) -> Result<Option<Value>, ApiError> {
    let (reference, date, title) = if kind == "pull" {
        if item.get("merged_at").ok_or_else(unavailable)?.is_null() {
            return Ok(None);
        }
        (item["number"].as_u64().ok_or_else(unavailable)?.to_string(), &item["merged_at"], &item["title"])
    } else {
        (
            item["sha"]
                .as_str()
                .filter(|s| s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit()))
                .ok_or_else(unavailable)?
                .to_owned(),
            &item["commit"]["committer"]["date"],
            &item["commit"]["message"],
        )
    };
    let author = item[if kind == "pull" { "user" } else { "author" }]["login"].as_str().unwrap_or("");
    let summary = title
        .as_str()
        .ok_or_else(unavailable)?
        .lines()
        .next()
        .unwrap_or_default()
        .chars()
        .take(240)
        .collect::<String>();
    Ok(Some(
        json!({"kind":kind,"ref":reference,"shipped":date.as_str().ok_or_else(unavailable)?,"author":author,"title":summary}),
    ))
}

struct PageBatch {
    changes: Vec<Value>,
    next: u32,
}

// Always refresh the newest page. Bound work for large repos and cycle through
// older pages to pick up backfilled merges and records displaced by new pushes.
async fn load(repo: &str, token: &str, kind: &str, cursor: u32) -> Result<PageBatch, ApiError> {
    let path = if kind == "pull" { "pulls?state=closed&sort=updated&direction=desc&" } else { "commits?" };
    let mut changes = vec![];
    let mut next = cursor.max(2);
    for page in [1, next] {
        let mut req = CLIENT
            .get(format!("https://api.github.com/repos/{repo}/{path}per_page=100&page={page}"))
            .header("User-Agent", "LVTD-Studio")
            .header("Accept", "application/vnd.github+json");
        if !token.is_empty() {
            req = req.bearer_auth(token)
        }
        let response = fetch(req).await.map_err(|_| {
            Status(
                StatusCode::BAD_GATEWAY,
                "GitHub sync failed. Check the repository, rate limit and read access to Contents and Pull requests."
                    .into(),
            )
        })?;
        let rows = response.as_array().ok_or_else(unavailable)?;
        for item in rows {
            if let Some(record) = change(item, kind)? {
                changes.push(record)
            }
        }
        if rows.len() < 100 {
            next = 2;
            break;
        }
        next = page.saturating_add(1);
    }
    Ok(PageBatch { changes, next })
}

pub(super) async fn sync(
    db: &Pool,
    owner: Uuid,
    p: Uuid,
    repo: &str,
    token: &str,
    key: &str,
    revision: Option<Uuid>,
) -> Result<(), ApiError> {
    let repo = repository(repo)?;
    let cursors = sqlx::query!(
        r#"SELECT coalesce((snapshot->>'next_pull')::int,2) AS "pull!",
        coalesce((snapshot->>'next_commit')::int,2) AS "commit!"
        FROM projects p LEFT JOIN connections c ON c.project_id=p.id AND provider='github' AND revision=$3
        WHERE p.id=$1 AND p.owner_id=$2"#,
        p,
        owner,
        revision
    )
    .fetch_optional(db)
    .await?
    .ok_or_else(missing)?;
    let bearer = if token == APP { Some(Config::load(owner)?.token(owner, Some(repo)).await?) } else { None };
    let access = bearer.as_deref().unwrap_or(token);
    let (pulls, commits) = tokio::time::timeout(Duration::from_secs(22), async {
        tokio::try_join!(
            load(repo, access, "pull", cursors.pull as u32),
            load(repo, access, "commit", cursors.commit as u32)
        )
    })
    .await
    .map_err(|_| unavailable())??;
    let mut tx = db.begin().await?;
    if revision.is_none() {
        // Replace only after both permissions have been verified.
        // Serialize replacements and preserve the history FK on credential changes.
        sqlx::query!("SELECT id FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE", p, owner)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(missing)?;
        sqlx::query!(
            "DELETE FROM connections WHERE project_id=$1 AND provider='github' AND lower(external_id)<>lower($2)",
            p,
            repo
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query!(
            "INSERT INTO connections(project_id,provider,external_id,credential,refresh_due)
        SELECT id,'github',$3,pgp_sym_encrypt($4,$5),
        (date_trunc('day',now() AT TIME ZONE 'UTC' - interval '4 hours') + interval '28 hours') AT TIME ZONE 'UTC'
        FROM projects WHERE id=$1 AND owner_id=$2
        ON CONFLICT(project_id,provider) DO UPDATE SET credential=excluded.credential,
        external_id=excluded.external_id,refresh_due=excluded.refresh_due,revision=gen_random_uuid()",
            p,
            owner,
            repo,
            token,
            key
        )
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query!(
        "SELECT project_id FROM connections WHERE project_id=$1 AND provider='github'
        AND ($2::uuid IS NULL OR revision=$2) FOR UPDATE",
        p,
        revision
    )
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(missing)?;
    let mut changes = pulls.changes;
    changes.extend(commits.changes);
    upsert(&mut tx, p, json!(changes).to_string()).await?;
    sqlx::query!("UPDATE connections SET synced=now(),snapshot=(
        SELECT jsonb_build_object('pulls',count(*) FILTER(WHERE kind='pull'),'commits',count(*) FILTER(WHERE kind='commit'),
        'mode',$4::text,'next_pull',$2::int,'next_commit',$3::int) FROM github_changes WHERE project_id=$1)
        WHERE project_id=$1 AND provider='github'",p,pulls.next as i32,commits.next as i32,if token==APP {"app"}else{"pull"}).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}

async fn upsert(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, p: Uuid, changes: String) -> Result<(), ApiError> {
    sqlx::query!("INSERT INTO github_changes(project_id,kind,ref,title,author,shipped)
        SELECT DISTINCT ON(kind,ref) $1,kind,ref,title,author,shipped
        FROM jsonb_to_recordset($2::text::jsonb) AS c(kind text,ref text,title text,author text,shipped timestamptz)
        ON CONFLICT(project_id,kind,ref) DO UPDATE SET title=excluded.title,author=excluded.author,shipped=excluded.shipped",
        p,changes).execute(&mut **tx).await?;

    Ok(())
}

#[derive(serde::Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Publication {
    repository: String,
    changes: Vec<Summary>,
}

#[derive(serde::Deserialize, serde::Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
struct Summary {
    kind: String,
    #[serde(rename = "ref")]
    reference: String,
    author: String,
    title: String,
    shipped: String,
}

pub(crate) async fn publish(db: &Pool, token: &str, batch: Publication) -> Result<(), ApiError> {
    use sha2::{Digest, Sha256};
    use time::format_description::well_known::Rfc3339;
    let denied = || Status(StatusCode::UNAUTHORIZED, "Invalid publisher.".into());
    if !token.starts_with("feed_") || token.len() != 69 {
        return Err(denied());
    }
    if batch.changes.is_empty() || batch.changes.len() > 50 {
        return Err(invalid());
    }
    for row in &batch.changes {
        let valid = match row.kind.as_str() {
            "pull" => row.reference.parse::<u64>().is_ok_and(|n| n > 0 && n.to_string() == row.reference),
            "commit" => row.reference.len() == 40 && row.reference.bytes().all(|c| c.is_ascii_hexdigit()),
            _ => false,
        };
        if !valid
            || row.author.len() > 100
            || row.title.chars().count() > 240
            || row.author.contains(char::is_control)
            || row.title.contains('\0')
            || OffsetDateTime::parse(&row.shipped, &Rfc3339).is_err()
        {
            return Err(invalid());
        }
    }
    let digest = Sha256::digest(token.as_bytes()).to_vec();
    let mut tx = db.begin().await?;
    // The locked connection determines the owner and project; the caller cannot choose either.
    let p = sqlx::query_scalar!(
        "SELECT project_id FROM connections WHERE provider='github' AND snapshot->>'mode'='push'
 AND external_id=$1 AND credential=$2 FOR UPDATE",
        batch.repository,
        digest
    )
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(denied)?;
    upsert(&mut tx, p, json!(batch.changes).to_string()).await?;
    sqlx::query!("UPDATE connections SET synced=now(),snapshot=(
 SELECT jsonb_build_object('mode','push','pulls',count(*) FILTER(WHERE kind='pull'),'commits',count(*) FILTER(WHERE kind='commit'))
 FROM github_changes WHERE project_id=$1) WHERE project_id=$1 AND provider='github'",p).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}

#[test]
fn github_identifiers_and_merged_changes_only() {
    assert_eq!(repository("https://github.com/org/project.git/").unwrap(), "org/project");
    for bad in ["https://other.invalid/org/repo", "org/..", "org/project?x=1", "org/a/b", "org/%2e", "org/"] {
        assert!(repository(bad).is_err())
    }
    assert!(change(&json!({"merged_at":null}), "pull").unwrap().is_none());
    let pr =
        change(&json!({"number":42,"merged_at":"2026-01-01T10:00:00Z","title":"Ship","user":{"login":"dev"}}), "pull")
            .unwrap()
            .unwrap();
    assert_eq!(pr["ref"], "42");
    let commit=change(&json!({"sha":"a".repeat(40),"commit":{"message":"title\nprivate body","committer":{"date":"2026-01-01T10:00:00Z"}}}),"commit").unwrap().unwrap();
    assert_eq!(commit["title"], "title");
}

#[test]
fn app_scope_is_exact_and_fails_closed() {
    let owner = Uuid::new_v4();
    assert!(app_scope(owner, owner, "LVTD-LLC/shiprust").is_ok());
    assert!(app_scope(owner, Uuid::new_v4(), "LVTD-LLC/shiprust").is_err());
    assert!(app_scope(owner, owner, "LVTD-LLC-other/shiprust").is_err());
    assert!(app_scope(owner, owner, "LVTD-LLC/../other").is_err());
}

// Stored instead of a bearer token. Resolved afresh on each worker/manual sync.
pub(super) const APP: &str = "github-app:v1";

struct Config {
    owner: Uuid,
    client: String,
    installation: u64,
    key: jsonwebtoken::EncodingKey,
}

fn app_scope(owner: Uuid, allowed: Uuid, repo: &str) -> Result<&str, ApiError> {
    if owner != allowed {
        return Err(missing());
    }
    repository(repo)?.strip_prefix("LVTD-LLC/").ok_or_else(invalid)
}

impl Config {
    fn load(owner: Uuid) -> Result<Self, ApiError> {
        let config = std::env::var("STUDIO_GH_APP").map_err(|_| missing())?;
        let mut fields = config.split(':');
        let allowed = fields.next().and_then(|v| v.parse::<Uuid>().ok()).ok_or_else(unavailable)?;
        if owner != allowed {
            return Err(missing());
        }
        let client = field(fields.next(), 100)?.to_owned();
        let installation = fields.next().and_then(|v| v.parse().ok()).ok_or_else(unavailable)?;
        let der = hex::decode(fields.next().ok_or_else(unavailable)?).map_err(|_| unavailable())?;
        Ok(Self { owner: allowed, client, installation, key: jsonwebtoken::EncodingKey::from_rsa_der(&der) })
    }

    async fn token(&self, owner: Uuid, repo: Option<&str>) -> Result<String, ApiError> {
        use jsonwebtoken::{Algorithm, Header, encode};
        let scope = match repo {
            Some(repo) => {
                json!({"repositories":[app_scope(owner,self.owner,repo)?],"permissions":{"contents":"read","pull_requests":"read"}})
            }
            None => json!({"permissions":{"metadata":"read"}}),
        };
        let now = OffsetDateTime::now_utc().unix_timestamp();
        let jwt =
            encode(&Header::new(Algorithm::RS256), &json!({"iss":self.client,"iat":now-60,"exp":now+480}), &self.key)
                .map_err(|_| unavailable())?;
        let result = fetch(
            CLIENT
                .post(format!("https://api.github.com/app/installations/{}/access_tokens", self.installation))
                .header("User-Agent", "LVTD-Studio")
                .bearer_auth(jwt)
                .json(&scope),
        )
        .await?;
        result["token"].as_str().filter(|s| !s.is_empty()).map(str::to_owned).ok_or_else(unavailable)
    }
}

pub(crate) async fn repositories(owner: Uuid) -> Result<Value, ApiError> {
    let config = Config::load(owner)?;
    let token = config.token(owner, None).await?;
    let mut repos = Vec::new();
    for page in 1..=10 {
        let data = fetch(
            CLIENT
                .get(format!("https://api.github.com/installation/repositories?per_page=100&page={page}"))
                .header("User-Agent", "LVTD-Studio")
                .bearer_auth(&token),
        )
        .await?;
        let rows = data["repositories"].as_array().ok_or_else(unavailable)?;
        for row in rows {
            if let Some(full) = row["full_name"].as_str().filter(|name| app_scope(owner, config.owner, name).is_ok()) {
                repos.push(full.to_owned());
            }
        }
        if rows.len() < 100 {
            break;
        }
    }
    repos.sort_by_key(|s| s.to_ascii_lowercase());
    Ok(json!({"repositories":repos}))
}
