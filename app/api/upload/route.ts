import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { pool } from "@/lib/db";

export const runtime = "nodejs";

const MAX_ROWS = 50000;
const MAX_COLS = 100;

function cleanName(raw: string, i: number, used: Set<string>) {
  let n = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!n) n = `col_${i + 1}`;
  if (/^\d/.test(n)) n = `c_${n}`;
  n = n.slice(0, 50);
  let out = n;
  let k = 2;
  while (used.has(out)) out = `${n}_${k++}`;
  used.add(out);
  return out;
}

// Numbers like "1,00,000" or "5,00,000.50" are treated as numbers.
const stripCommas = (s: string) => s.replace(/,/g, "");

function inferType(values: string[]): "bigint" | "numeric" | "date" | "text" {
  const v = values.map((x) => (x ?? "").trim()).filter((x) => x !== "");
  if (!v.length) return "text";
  if (v.every((x) => /^-?\d+$/.test(stripCommas(x)) && stripCommas(x).length < 16)) return "bigint";
  if (v.every((x) => /^-?\d+(\.\d+)?$/.test(stripCommas(x)))) return "numeric";
  if (v.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x))) return "date";
  return "text";
}

export async function POST(req: Request) {
  const client = await pool.connect().catch(() => null);
  if (!client) {
    return NextResponse.json({ error: "Cannot connect to the database. Check DATABASE_URL in .env.local." }, { status: 500 });
  }
  try {
    const { columns, rows } = (await req.json()) as { columns: string[]; rows: string[][] };
    if (!Array.isArray(columns) || !Array.isArray(rows) || columns.length === 0) {
      return NextResponse.json({ error: "The CSV looks empty." }, { status: 400 });
    }
    if (columns.length > MAX_COLS) return NextResponse.json({ error: `Too many columns (max ${MAX_COLS}).` }, { status: 400 });
    if (rows.length > MAX_ROWS) return NextResponse.json({ error: `Too many rows (max ${MAX_ROWS}).` }, { status: 400 });

    const used = new Set<string>();
    const cols = columns.map((original, i) => {
      const name = cleanName(original, i, used);
      const type = inferType(rows.map((r) => r[i] ?? ""));
      return { name, type, original: String(original) };
    });

    const table = `u_${randomBytes(6).toString("hex")}`;
    const ddl = cols.map((c) => `"${c.name}" ${c.type}`).join(", ");

    await client.query("BEGIN");
    await client.query(`CREATE TABLE uploads."${table}" (${ddl})`);

    const perBatch = Math.max(1, Math.min(500, Math.floor(60000 / cols.length)));
    for (let start = 0; start < rows.length; start += perBatch) {
      const batch = rows.slice(start, start + perBatch);
      const params: (string | null)[] = [];
      const tuples = batch.map((row) => {
        const ph = cols.map((c, i) => {
          let val = (row[i] ?? "").trim();
          if (val === "") params.push(null);
          else {
            if (c.type === "bigint" || c.type === "numeric") val = stripCommas(val);
            params.push(val);
          }
          return `$${params.length}`;
        });
        return `(${ph.join(",")})`;
      });
      await client.query(
        `INSERT INTO uploads."${table}" (${cols.map((c) => `"${c.name}"`).join(",")}) VALUES ${tuples.join(",")}`,
        params
      );
    }
    await client.query("COMMIT");
    return NextResponse.json({ table, columns: cols, rowCount: rows.length });
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    return NextResponse.json({ error: e instanceof Error ? e.message : "Upload failed" }, { status: 500 });
  } finally {
    client.release();
  }
}
