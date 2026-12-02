import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type Db = ReturnType<typeof drizzle<typeof schema>>;

interface DbEnv {
  /** Optional Hyperdrive binding (wrangler.jsonc) — pooled + low-latency. */
  HYPERDRIVE?: { connectionString: string };
}

function createDb(connectionString: string | undefined): Db {
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. " +
        "Copy .env.example to .env.local and add your Postgres connection string."
    );
  }
  const client = postgres(connectionString, {
    max: 1,
    connect_timeout: 10,
    // Our schema has no array/custom types; skips a catalog round trip
    // on every new connection (one per request on Workers).
    fetch_types: false,
    onnotice: () => {},
  });
  return drizzle(client, { schema });
}

/**
 * Workers can't reuse a socket across requests ("Cannot perform I/O on
 * behalf of a different request"), so on Cloudflare each request gets its
 * own client, keyed by its ExecutionContext. Outside Workers (tsx scripts,
 * `next dev`) one process-wide client is reused.
 */
const perRequest = new WeakMap<object, Db>();
// On globalThis, not module scope: `next dev` re-evaluates this module per
// bundle layer and on HMR, and each copy would open (and leak) a socket.
const processCache = globalThis as { __processDb?: Db };

function currentDb(): Db {
  let cf: ReturnType<typeof getCloudflareContext> | undefined;
  try {
    cf = getCloudflareContext();
  } catch {
    // Not running inside a Worker request.
  }
  if (!cf) {
    return (processCache.__processDb ??= createDb(process.env.DATABASE_URL));
  }

  const ctx = cf.ctx as object;
  let db = perRequest.get(ctx);
  if (!db) {
    const env = cf.env as DbEnv;
    db = createDb(env.HYPERDRIVE?.connectionString ?? process.env.DATABASE_URL);
    perRequest.set(ctx, db);
  }
  return db;
}

/**
 * Lazy proxy so the many `import { db } from "@/db"` call sites stay as
 * they are while the real client is resolved per request.
 */
export const db = new Proxy({} as Db, {
  get(_, prop) {
    const target = currentDb();
    const value = Reflect.get(target, prop);
    return typeof value === "function" ? value.bind(target) : value;
  },
});
