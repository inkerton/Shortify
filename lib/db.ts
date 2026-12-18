import { Pool } from "pg";

const g = globalThis as unknown as { pool?: Pool };

export const pool =
  g.pool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 3,
    ssl: { rejectUnauthorized: false },
  });

if (process.env.NODE_ENV !== "production") g.pool = pool;
