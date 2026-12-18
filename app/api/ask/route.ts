import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { gemini } from "@/lib/gemini";

export const runtime = "nodejs";

const TABLE_RE = /^u_[0-9a-f]{12}$/;
const FORBIDDEN =
  /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|execute|set|reset|pg_\w+|information_schema|dblink|lo_\w+)\b/i;

function cleanSql(raw: string) {
  return raw.replace(/```sql|```/gi, "").trim().replace(/;+\s*$/, "").trim();
}

function validate(sql: string, table: string) {
  if (!/^(select|with)\b/i.test(sql)) return "Only SELECT queries are allowed.";
  if (sql.includes(";")) return "Only a single statement is allowed.";
  if (FORBIDDEN.test(sql)) return "That query uses something that is not allowed.";
  const others = (sql.match(/u_[0-9a-f]{12}/g) ?? []).filter((t) => t !== table);
  if (others.length) return "Query may only use the uploaded table.";
  return null;
}

export async function POST(req: Request) {
  try {
    const { table, question } = (await req.json()) as { table: string; question: string };
    if (!TABLE_RE.test(table ?? "")) return NextResponse.json({ error: "Upload a CSV first." }, { status: 400 });
    if (!question?.trim()) return NextResponse.json({ error: "Type a question." }, { status: 400 });

    const meta = await pool.query(
      `SELECT column_name, data_type FROM information_schema.columns
       WHERE table_schema = 'uploads' AND table_name = $1 ORDER BY ordinal_position`,
      [table]
    );
    if (!meta.rowCount) return NextResponse.json({ error: "That upload was not found." }, { status: 404 });
    const sample = await pool.query(`SELECT * FROM uploads."${table}" LIMIT 5`);

    const today = new Date().toISOString().slice(0, 10);
    const prompt = `You write PostgreSQL queries.
Table: uploads."${table}"
Columns: ${meta.rows.map((c) => `${c.column_name} (${c.data_type})`).join(", ")}
Sample rows (JSON): ${JSON.stringify(sample.rows)}
Today's date: ${today}

Question: ${question}

Rules:
- Return ONE read-only SELECT statement and nothing else. No explanation, no markdown.
- Use only the table above, written exactly as uploads."${table}".
- Use CURRENT_DATE for "today". For dates stored as text, convert with to_date(col, 'FORMAT') guessing the format from the sample rows.
- For EMI/loan questions, compute with plain arithmetic: remaining EMIs = tenure - paid, remaining amount = remaining EMIs * emi amount, end date = start date + tenure months (interval), and so on, using the columns that exist.
- Cast to numeric before dividing and ROUND results to 2 decimals.
- Give every output column a clear alias.`;

    const sql = cleanSql(await gemini(prompt));
    const problem = validate(sql, table);
    if (problem) return NextResponse.json({ error: problem, sql }, { status: 400 });

    const client = await pool.connect();
    let result;
    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL ROLE csv_reader");
      await client.query("SET LOCAL statement_timeout = '5s'");
      await client.query("SET LOCAL search_path = uploads");
      result = await client.query(`SELECT * FROM (${sql}) AS q LIMIT 200`);
    } catch (e) {
      return NextResponse.json(
        { error: `The generated query failed: ${e instanceof Error ? e.message : "unknown error"}`, sql },
        { status: 400 }
      );
    } finally {
      await client.query("ROLLBACK").catch(() => {});
      client.release();
    }

    let answer = "";
    try {
      answer = await gemini(
        `Question: ${question}\nQuery results (JSON): ${JSON.stringify(result.rows.slice(0, 30))}\n` +
          `Answer the question in 1-3 plain sentences using only these results. Mention units or dates where relevant.`
      );
    } catch {
      answer = "";
    }

    return NextResponse.json({
      answer,
      sql,
      columns: result.fields.map((f) => f.name),
      rows: result.rows,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong" }, { status: 500 });
  }
}
