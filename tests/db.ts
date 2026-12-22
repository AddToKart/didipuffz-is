import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const dir = new URL('../supabase/', import.meta.url)
export const sqlFile = (path: string) => readFileSync(new URL(path, dir), 'utf8')

/** A Postgres with just enough of Supabase around it to run the real migrations. */
export async function createDb() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    -- Supabase grants everything by default; the migration has to take it back.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
  `)
  for (const file of readdirSync(new URL('migrations/', dir)).sort()) await db.exec(sqlFile(`migrations/${file}`))
  return db
}

/** Runs a query the way the API does: as the logged-in user, with RLS on. */
export function as(db: PGlite, uid: string | null) {
  return async <T = Record<string, any>>(sql: string, params: unknown[] = []) =>
    db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [uid ? JSON.stringify({ sub: uid }) : ''])
      await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
      return (await tx.query<T>(sql, params)).rows
    })
}
