-- Uploaded CSVs live in their own schema, separate from public.
create schema if not exists uploads;
revoke all on schema uploads from public, anon, authenticated;

-- A role that can only read from the uploads schema. The app switches to it
-- (SET LOCAL ROLE) before running any AI-written query.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'csv_reader') then
    create role csv_reader nologin;
  end if;
end $$;

grant csv_reader to postgres;
grant usage on schema uploads to csv_reader;
alter default privileges in schema uploads grant select on tables to csv_reader;
