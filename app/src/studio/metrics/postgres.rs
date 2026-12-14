use super::*;
use sqlx::{
    ConnectOptions, Connection,
    postgres::{PgConnectOptions, PgSslMode},
};
use tokio::sync::Semaphore;

static SLOTS: Semaphore = Semaphore::const_new(4);

pub(super) async fn report(
    db: &Pool,
    owner: Uuid,
    project: Uuid,
    alias: &str,
    password: &str,
    statement: &str,
) -> Result<Value, ApiError> {
    let _permit = SLOTS.try_acquire().map_err(|_| unavailable())?;
    let t=sqlx::query!("SELECT host,port,db_name,login,private_transport FROM reporting_targets t JOIN projects p ON p.id=t.project_id WHERE p.owner_id=$1 AND p.id=$2 AND alias=$3",owner,project,alias).fetch_optional(db).await?.ok_or_else(||Status(StatusCode::UNPROCESSABLE_ENTITY,"No approved PostgreSQL target with this alias for this project.".into()))?;
    let options = PgConnectOptions::new()
        .host(&t.host)
        .port(t.port as u16)
        .database(&t.db_name)
        .username(&t.login)
        .password(password)
        .ssl_mode(if t.private_transport { PgSslMode::Disable } else { PgSslMode::VerifyFull })
        .disable_statement_logging();
    let reports = split_reports(statement)?;
    tokio::time::timeout(Duration::from_secs(18), async {
        let mut result = execute(options.clone(), reports[0].1).await?;
        for (name, sql) in reports.into_iter().skip(1) {
            result["reports"][name] = execute(options.clone(), sql).await?;
        }
        Ok(result)
    })
    .await
    .map_err(|_| unavailable())?
}

// Explicit boundaries only: never split SQL literals or comments on semicolons.
fn split_reports(statement: &str) -> Result<Vec<(&str, &str)>, ApiError> {
    let mut parts = statement.split("\n-- report:");
    let clean = |sql| field(Some(sql), 8000).map(|s| s.trim_end_matches(';'));
    let mut result = vec![("", clean(parts.next().ok_or_else(invalid)?)?)];
    for part in parts {
        let (name, sql) = part.split_once('\n').ok_or_else(invalid)?;
        let name = field(Some(name), 40)?;
        if result.len() >= 8
            || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
            || result.iter().any(|(n, _)| *n == name)
        {
            return Err(invalid());
        }
        result.push((name, clean(sql)?));
    }
    Ok(result)
}

#[test]
fn separate_statements() {
    assert_eq!(
        split_reports(
            "select ';';
-- report: test
select 2"
        )
        .unwrap(),
        [("", "select ';'"), ("test", "select 2")]
    );
    assert!(
        split_reports(
            "select 1
-- report: a
select 2
-- report: a
select 3"
        )
        .is_err()
    );
    assert!(
        split_reports(
            "select 1
-- report: x
"
        )
        .is_err()
    );
}

async fn execute(options: PgConnectOptions, statement: &str) -> Result<Value, ApiError> {
    let mut client = options.connect().await.map_err(|_| unavailable())?;
    let mut tx = client.begin().await.map_err(|_| unavailable())?;
    for cmd in [
        "SET TRANSACTION READ ONLY",
        "SET LOCAL statement_timeout='5s'",
        "SET LOCAL lock_timeout='1s'",
        "SET LOCAL TIME ZONE 'UTC'",
    ] {
        sqlx::query(cmd).execute(&mut *tx).await.map_err(|_| unavailable())?;
    }
    let restricted = sqlx::query_scalar::<_, bool>(
        "SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
      AND current_setting('default_transaction_read_only')='on'
      AND NOT has_database_privilege(current_database(),'CREATE')
      FROM pg_roles WHERE rolname=current_user",
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(|_| unavailable())?;
    if !restricted {
        return Err(unavailable());
    }
    read(tx, statement).await
}

async fn read(mut tx: sqlx::Transaction<'_, sqlx::Postgres>, statement: &str) -> Result<Value, ApiError> {
    // Deliberately dynamic SQL only on the external reporting connection. Extended
    // protocol rejects multiple statements. Never commit or reuse this session.
    let query = format!(
        "SELECT CASE WHEN octet_length(result)<=65536 THEN result END FROM (SELECT coalesce(json_agg(r)::text,'[]') AS result FROM (SELECT * FROM (\n{statement}\n) AS report LIMIT 367) r) payload"
    );
    let data = sqlx::query_scalar::<_, Option<String>>(sqlx::AssertSqlSafe(query))
        .persistent(false)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| unavailable())?
        .ok_or_else(too_large)?;
    tx.rollback().await.map_err(|_| unavailable())?;
    let rows: Vec<Value> = serde_json::from_str(&data).map_err(|_| unavailable())?;
    if rows.len() > 366 || data.len() > 65536 {
        return Err(too_large());
    }
    Ok(json!({"rows":rows}))
}
fn too_large() -> ApiError {
    Status(StatusCode::UNPROCESSABLE_ENTITY, "Limit the report to 366 rows and 64 KiB.".into())
}

#[sqlx::test(migrations = "../migrations")]
async fn report_is_one_bounded_read(pool: sqlx::PgPool) {
    async fn run(pool: &sqlx::PgPool, sql: &str) -> Result<Value, ApiError> {
        let mut tx = pool.begin().await.unwrap();
        sqlx::query("SET TRANSACTION READ ONLY").execute(&mut *tx).await.unwrap();
        read(tx, sql).await
    }
    let result = run(&pool, "WITH s AS (SELECT 2 AS signups) SELECT * FROM s").await.unwrap();
    assert_eq!(result, json!({"rows":[{"signups":2}]}));
    for bad in [
        "SELECT 1; SELECT 2",
        "DELETE FROM users",
        "SELECT generate_series(1,367)",
        "SELECT repeat('x',65537)",
        "SELECT nextval('studio_history_id_seq')",
    ] {
        assert!(run(&pool, bad).await.is_err(), "{bad}");
    }
}
