import pg from 'pg';

const { Pool } = pg;

let pool = null;
let schemaReadyPromise = null;

/**
 * Resolves the PostgreSQL connection string from standard Vercel/Node env vars.
 * @returns {string|undefined}
 */
export function getDatabaseUrl() {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.DB_URL
  );
}

/**
 * Returns a shared PostgreSQL connection pool for serverless invocations.
 * @returns {pg.Pool}
 */
export function getPool() {
  if (pool) return pool;

  const connectionString = getDatabaseUrl();
  if (!connectionString) {
    const err = new Error(
      'Database connection is not configured. Set DATABASE_URL (or POSTGRES_URL) in Vercel Environment Variables.'
    );
    err.statusCode = 500;
    throw err;
  }

  const isLocal =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1');

  pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });

  return pool;
}

/**
 * Ensures required PostgreSQL tables and indexes exist (idempotent per cold start).
 * @param {pg.Pool} [dbPool]
 */
export async function ensureSchema(dbPool = getPool()) {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS picnic_trips (
          id BIGSERIAL PRIMARY KEY,
          title VARCHAR(255),
          origin VARCHAR(255),
          destination VARCHAR(255),
          public_token VARCHAR(64) NOT NULL UNIQUE,
          status VARCHAR(255) DEFAULT 'CREATED',
          created_at TIMESTAMPTZ DEFAULT NOW(),
          started_at TIMESTAMPTZ,
          stopped_at TIMESTAMPTZ,
          members_seeded BOOLEAN NOT NULL DEFAULT FALSE
        );
      `);
      await dbPool.query(`
        ALTER TABLE picnic_trips
        ADD COLUMN IF NOT EXISTS members_seeded BOOLEAN NOT NULL DEFAULT FALSE;
      `);
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS trip_locations (
          id BIGSERIAL PRIMARY KEY,
          trip_id BIGINT NOT NULL REFERENCES picnic_trips(id) ON DELETE CASCADE,
          latitude DOUBLE PRECISION NOT NULL,
          longitude DOUBLE PRECISION NOT NULL,
          speed_kph DOUBLE PRECISION,
          recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await dbPool.query(`
        CREATE INDEX IF NOT EXISTS idx_trip_recorded
        ON trip_locations (trip_id, recorded_at);
      `);
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS trip_viewers (
          id BIGSERIAL PRIMARY KEY,
          trip_id BIGINT NOT NULL REFERENCES picnic_trips(id) ON DELETE CASCADE,
          viewer_id VARCHAR(64) NOT NULL,
          name VARCHAR(120) NOT NULL,
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (trip_id, viewer_id)
        );
      `);
      await dbPool.query(`
        CREATE INDEX IF NOT EXISTS idx_trip_viewers_seen
        ON trip_viewers (trip_id, last_seen_at DESC);
      `);
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS trip_messages (
          id BIGSERIAL PRIMARY KEY,
          trip_id BIGINT REFERENCES picnic_trips(id) ON DELETE CASCADE,
          author_name VARCHAR(120) NOT NULL,
          author_role VARCHAR(32) NOT NULL DEFAULT 'participant',
          body TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await dbPool.query(`
        ALTER TABLE trip_messages
        ALTER COLUMN trip_id DROP NOT NULL;
      `);
      await dbPool.query(`
        CREATE INDEX IF NOT EXISTS idx_trip_messages_created
        ON trip_messages (trip_id, created_at DESC);
      `);
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS trip_attendance (
          id BIGSERIAL PRIMARY KEY,
          trip_id BIGINT NOT NULL REFERENCES picnic_trips(id) ON DELETE CASCADE,
          student_name VARCHAR(120) NOT NULL,
          pickup_point VARCHAR(160) NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'WAITING',
          boarded_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await dbPool.query(`
        CREATE INDEX IF NOT EXISTS idx_trip_attendance_created
        ON trip_attendance (trip_id, created_at ASC);
      `);
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS picnic_budget (
          id INTEGER PRIMARY KEY DEFAULT 1,
          total_collection INTEGER NOT NULL DEFAULT 19800,
          target_budget INTEGER NOT NULL DEFAULT 19800,
          member_count INTEGER NOT NULL DEFAULT 22,
          seeded BOOLEAN NOT NULL DEFAULT FALSE,
          members_seeded BOOLEAN NOT NULL DEFAULT FALSE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await dbPool.query(`
        ALTER TABLE picnic_budget
        ADD COLUMN IF NOT EXISTS members_seeded BOOLEAN NOT NULL DEFAULT FALSE;
      `);
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS picnic_members (
          id BIGSERIAL PRIMARY KEY,
          name VARCHAR(120) NOT NULL,
          fee_amount INTEGER NOT NULL DEFAULT 0,
          food_preference VARCHAR(16) NOT NULL DEFAULT 'UNSET',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await dbPool.query(`
        ALTER TABLE picnic_members
        ADD COLUMN IF NOT EXISTS food_preference VARCHAR(16) NOT NULL DEFAULT 'UNSET';
      `);
      await dbPool.query(`
        CREATE TABLE IF NOT EXISTS picnic_expenses (
          id BIGSERIAL PRIMARY KEY,
          title VARCHAR(160) NOT NULL,
          category VARCHAR(64) NOT NULL DEFAULT 'Transport',
          amount INTEGER NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'PAID',
          spent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}
