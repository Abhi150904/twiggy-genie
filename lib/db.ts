import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;
type Db = { query: Query; tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T> };

async function connectPostgres(url: string): Promise<Db> {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 10_000, query_timeout: 15_000 });
  // Neon closes idle connections; without a listener that error would crash the process.
  pool.on("error", (e) => console.error("idle database connection lost:", e.message));
  return {
    query: async (sql, params) => (await pool.query(sql, params)).rows,
    tx: async (fn) => {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("BEGIN");
        const result = await fn(async (sql, params) => (await client.query(sql, params)).rows);
        await client.query("COMMIT");
        return result;
      } catch (e) {
        broken = await client.query("ROLLBACK").then(() => false, () => true);
        throw e;
      } finally {
        client.release(broken);
      }
    },
  };
}

/** Embedded Postgres for local development and tests, seeded on first use. */
async function connectEmbedded(dir: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const lite = await PGlite.create(dir);
  const query: Query = async (sql, params) => (await lite.query(sql, params)).rows as never;
  const db: Db = {
    query,
    tx: (fn) => lite.transaction((t) => fn(async (sql, params) => (await t.query(sql, params)).rows as never)) as never,
  };
  await setup(db, (sql) => lite.exec(sql));
  return db;
}

/** Creates the tables and loads the dataset. Safe to run again. */
async function setup(db: Db, exec: (sql: string) => Promise<unknown>) {
  const read = (...p: string[]) => readFile(join(/* turbopackIgnore: true */ process.cwd(), ...p), "utf8");
  await exec(await read("lib", "schema.sql"));
  for (const table of ["restaurants", "dishes"]) {
    await db.query(
      `INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb) ON CONFLICT (id) DO NOTHING`,
      [await read("data", `${table}.json`)],
    );
  }
}

export async function setupPostgres(url: string) {
  const db = await connectPostgres(url);
  await setup(db, db.query);
  return db.query<{ restaurants: number; dishes: number }>(
    "SELECT (SELECT count(*)::int FROM restaurants) restaurants, (SELECT count(*)::int FROM dishes) dishes",
  );
}

// Kept on globalThis so Next's dev reloads and separate route bundles share one connection.
const store = globalThis as { twiggyDb?: Promise<Db> };

function db() {
  const url = process.env.DATABASE_URL;
  if (!url && process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  return (store.twiggyDb ??= url ? connectPostgres(url) : connectEmbedded(process.env.PGLITE_DIR ?? ".pglite"));
}

export const query: Query = async (sql, params) => (await db()).query(sql, params);
export const tx: Db["tx"] = async (fn) => (await db()).tx(fn);
