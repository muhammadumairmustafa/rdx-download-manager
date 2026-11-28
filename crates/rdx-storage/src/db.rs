use rdx_core::error::RdxError;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePool, SqlitePoolOptions};
use std::str::FromStr;
use tracing::info;

/// Database connection and migration manager.
pub struct Database {
    pool: SqlitePool,
}

impl Database {
    /// Connect to SQLite and run migrations.
    pub async fn connect(path: &str) -> Result<Self, RdxError> {
        let options = SqliteConnectOptions::from_str(path)
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?
            .create_if_missing(true)
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
            .synchronous(sqlx::sqlite::SqliteSynchronous::Normal);

        let pool = SqlitePoolOptions::new()
            .max_connections(5)
            .connect_with(options)
            .await
            .map_err(|e| RdxError::DatabaseError(e.to_string()))?;

        info!("Database connected");

        // Run migrations
        sqlx::migrate!("./migrations")
            .run(&pool)
            .await
            .map_err(|e| RdxError::DatabaseError(format!("Migration failed: {e}")))?;

        info!("Database migrations complete");

        Ok(Self { pool })
    }

    /// Get a reference to the connection pool.
    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }
}
