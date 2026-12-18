# Shortify

Upload a CSV, ask questions in plain language, get answers computed with SQL (Supabase Postgres + Gemini).

## Run locally or in a GitHub Codespace
1. `npm install`
2. `cp .env.example .env.local` and fill in `DATABASE_URL` and `GEMINI_API_KEY`
   (in Codespaces you can instead add them as Codespaces secrets).
3. Apply `supabase/migrations/20261218000000_csv_uploads.sql` once to your Supabase project
   (SQL editor, or `npx supabase db push`).
4. `npm run dev`, open the forwarded port 3000, upload `sample-emi.csv`, and ask a question.
