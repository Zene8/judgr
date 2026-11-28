import { Pool } from "pg";

const globalForDb = globalThis as unknown as { __judgrPool?: Pool };

export function getPgPool(): Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!globalForDb.__judgrPool) {
    globalForDb.__judgrPool = new Pool({
      connectionString: url,
      ssl: url.includes("localhost") ? false : { rejectUnauthorized: true },
    });
  }
  return globalForDb.__judgrPool;
}
