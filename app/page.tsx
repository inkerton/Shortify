"use client";

import { useState } from "react";
import Papa from "papaparse";

type Col = { name: string; type: string; original: string };
type Result = { answer: string; sql: string; columns: string[]; rows: Record<string, unknown>[] };

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [table, setTable] = useState<string | null>(null);
  const [cols, setCols] = useState<Col[]>([]);
  const [rowCount, setRowCount] = useState(0);
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setStatus("Reading CSV...");
    setResult(null);
    setTable(null);
    try {
      const parsed = await new Promise<string[][]>((resolve, reject) =>
        Papa.parse<string[]>(file, {
          skipEmptyLines: true,
          complete: (r) => resolve(r.data),
          error: (err) => reject(err),
        })
      );
      const [header, ...rows] = parsed;
      setStatus("Uploading...");
      const res = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ columns: header, rows }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setTable(data.table);
      setCols(data.columns);
      setRowCount(data.rowCount);
      setStatus("");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function ask() {
    if (!table || !question.trim()) return;
    setBusy(true);
    setStatus("Thinking...");
    setResult(null);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ table, question }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setResult(data);
      setStatus("");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 760, margin: "40px auto", padding: "0 16px" }}>
      <h1>Shortify</h1>

      <section>
        <h3>1. Upload a CSV</h3>
        <input type="file" accept=".csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button onClick={upload} disabled={!file || busy} style={{ marginLeft: 8 }}>
          Upload
        </button>
        {table && (
          <p>
            Loaded {rowCount} rows. Columns: {cols.map((c) => `${c.original} (${c.type})`).join(", ")}
          </p>
        )}
      </section>

      {table && (
        <section>
          <h3>2. Ask anything about it</h3>
          <textarea
            rows={3}
            style={{ width: "100%" }}
            placeholder="e.g. How much payment is left for Aarav Sharma and when does his EMI end?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button onClick={ask} disabled={busy || !question.trim()}>
            Ask
          </button>
        </section>
      )}

      {status && <p>{status}</p>}

      {result && (
        <section>
          {result.answer && <p><strong>{result.answer}</strong></p>}
          <table border={1} cellPadding={6} style={{ borderCollapse: "collapse" }}>
            <thead>
              <tr>{result.columns.map((c) => <th key={c}>{c}</th>)}</tr>
            </thead>
            <tbody>
              {result.rows.map((r, i) => (
                <tr key={i}>{result.columns.map((c) => <td key={c}>{String(r[c] ?? "")}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <details style={{ marginTop: 12 }}>
            <summary>SQL used</summary>
            <pre style={{ whiteSpace: "pre-wrap" }}>{result.sql}</pre>
          </details>
        </section>
      )}
    </main>
  );
}
