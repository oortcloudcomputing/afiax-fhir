// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * PostgreSQL row-level security (RLS) for project isolation.
 *
 * Medplum already restricts every query to the caller's projects in the query builder
 * (Repository.addProjectFilters). RLS adds the same rule inside PostgreSQL as a backstop, so a
 * query-builder bug or a missing filter cannot return or modify another tenant's rows.
 *
 * Every table with a "projectId" column gets ENABLE + FORCE ROW LEVEL SECURITY and one policy:
 * a row is visible and writable only if its projectId is in the session setting
 * `medplum.project_ids`, whenever `medplum.rls_enforce` is 'on'.
 *
 * Repositories acting for a user or client set both settings with SET LOCAL semantics
 * (set_config(..., true)) — at the start of explicit transactions, and around single queries via
 * RlsScopedPool. System repositories (migrations, workers, seeding, super admin) do not set
 * `medplum.rls_enforce`, so internal jobs are unaffected; inside a caller's transaction they use
 * RlsExemptClient.
 *
 * Tables without "projectId" (history, lookup and reference tables) are only ever reached together
 * with, or after, a projectId-filtered read of the owning resource.
 */

import type { Pool, QueryConfig, QueryResult } from 'pg';
import { locks } from '../database';
import { getLogger } from '../logger';
import type { PgQueryable } from './sql';
import { isPoolClient } from './sql';

const POLICY_NAME = 'medplum_project_isolation';
// Saved as the policy's comment. Change it whenever the policy changes, so that servers replace the old one.
const POLICY_VERSION = 'afiax-rls-1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let enabled = false;

/**
 * Returns true if row-level security is active on this server.
 * @returns True when RLS policies are installed and enforced for user repositories.
 */
export function isRowLevelSecurityEnabled(): boolean {
  return enabled;
}

/**
 * Installs (idempotently) the RLS policies on all tables that have a "projectId" column, and turns
 * on enforcement for user repositories. Requires the connecting role to own the tables.
 *
 * PostgreSQL never applies RLS to superusers or roles with BYPASSRLS, so startup fails if the
 * server connects as one — otherwise RLS would appear enabled while enforcing nothing.
 * @param pool - The writer pool.
 * @param options - Options.
 * @param options.allowBypassRole - Install policies even though the current role bypasses them
 *   (used when policies are installed by an administrator role and the server connects as another role).
 * @returns The number of tables protected.
 */
export async function initRowLevelSecurity(pool: Pool, options?: { allowBypassRole?: boolean }): Promise<number> {
  const role = await pool.query<{ rolsuper: boolean; rolbypassrls: boolean; rolname: string }>(
    'SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user'
  );
  const current = role.rows[0];
  if (!options?.allowBypassRole && (current?.rolsuper || current?.rolbypassrls)) {
    throw new Error(
      `rowLevelSecurity is enabled but database role "${current.rolname}" is a superuser or has BYPASSRLS, ` +
        'so PostgreSQL would not enforce the policies. Connect as a non-superuser role without BYPASSRLS.'
    );
  }

  const client = await pool.connect();
  try {
    // One server at a time: several can start together
    await client.query('SELECT pg_advisory_lock($1)', [locks.rowLevelSecurity]);
    try {
      const tables = await client.query<{ table_name: string; installed: boolean }>(
        `SELECT t.relname AS table_name,
           t.relrowsecurity AND t.relforcerowsecurity
             AND coalesce(obj_description(p.oid, 'pg_policy') = $2, false) AS installed
         FROM pg_class t
         JOIN pg_attribute a ON a.attrelid = t.oid AND a.attname = 'projectId' AND NOT a.attisdropped
         LEFT JOIN pg_policy p ON p.polrelid = t.oid AND p.polname = $1
         WHERE t.relnamespace = current_schema()::regnamespace AND t.relkind = 'r'`,
        [POLICY_NAME, POLICY_VERSION]
      );
      for (const { table_name: table, installed } of tables.rows) {
        // Leave installed policies alone: replacing one locks the table
        if (!installed) {
          await client.query(installPolicyStatement(table));
        }
      }
      enabled = true;
      getLogger().info('Row-level security enabled', {
        tables: tables.rows.length,
        installed: tables.rows.filter((row) => !row.installed).length,
      });
      return tables.rows.length;
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [locks.rowLevelSecurity]);
    }
  } finally {
    client.release();
  }
}

/**
 * Builds the statements that protect one table. They are sent as one query, which PostgreSQL runs as one
 * transaction: between dropping and creating a policy, other sessions would see no rows and could not write.
 * @param table - The table name.
 * @returns The SQL.
 */
function installPolicyStatement(table: string): string {
  const ident = `"${table.replaceAll('"', '""')}"`;
  const condition = `(current_setting('medplum.rls_enforce', true) IS DISTINCT FROM 'on'
    OR "projectId" = ANY (string_to_array(nullif(current_setting('medplum.project_ids', true), ''), ',')::uuid[]))`;
  return [
    `DROP POLICY IF EXISTS ${POLICY_NAME} ON ${ident}`,
    `CREATE POLICY ${POLICY_NAME} ON ${ident} USING ${condition} WITH CHECK ${condition}`,
    `COMMENT ON POLICY ${POLICY_NAME} ON ${ident} IS '${POLICY_VERSION}'`,
    `ALTER TABLE ${ident} ENABLE ROW LEVEL SECURITY`,
    `ALTER TABLE ${ident} FORCE ROW LEVEL SECURITY`,
  ].join('; ');
}

/**
 * Removes the RLS policies and stops enforcement.
 * @param pool - The writer pool.
 */
export async function disableRowLevelSecurity(pool: Pool): Promise<void> {
  const tables = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_policies WHERE schemaname = current_schema() AND policyname = $1`,
    [POLICY_NAME]
  );
  for (const { tablename } of tables.rows) {
    const ident = `"${tablename.replaceAll('"', '""')}"`;
    await pool.query(`DROP POLICY IF EXISTS ${POLICY_NAME} ON ${ident}`);
    await pool.query(`ALTER TABLE ${ident} NO FORCE ROW LEVEL SECURITY`);
    await pool.query(`ALTER TABLE ${ident} DISABLE ROW LEVEL SECURITY`);
  }
  enabled = false;
}

/**
 * Stops enforcement for this process (used on shutdown). Installed policies stay in place and are
 * inert until a session sets `medplum.rls_enforce`.
 */
export function resetRowLevelSecurity(): void {
  enabled = false;
}

/**
 * Builds the statement that scopes the current transaction to the given projects.
 * Project ids are validated as UUIDs before being embedded, so the statement is injection-safe.
 * @param projectIds - The project ids the caller may access.
 * @returns A SELECT that sets the transaction-local RLS settings.
 */
export function rlsScopeStatement(projectIds: string[]): string {
  for (const id of projectIds) {
    if (!UUID_PATTERN.test(id)) {
      throw new Error(`Invalid project id for row-level security: ${id}`);
    }
  }
  return `SELECT set_config('medplum.rls_enforce', 'on', true), set_config('medplum.project_ids', '${projectIds.join(',')}', true)`;
}

/**
 * A pool stand-in that runs each query in its own short transaction scoped to the caller's projects.
 * Used by user repositories outside explicit transactions.
 */
export class RlsScopedPool {
  private readonly pool: PgQueryable;
  private readonly projectIds: string[];
  private readonly readOnly: boolean;

  constructor(pool: PgQueryable, projectIds: string[], readOnly: boolean) {
    this.pool = pool;
    this.projectIds = projectIds;
    this.readOnly = readOnly;
  }

  async query(textOrConfig: string | QueryConfig, values?: unknown[]): Promise<QueryResult> {
    // A connection the caller already holds is used as it is, and stays with the caller
    const held = isPoolClient(this.pool);
    const client = held ? this.pool : await (this.pool as Pool).connect();
    let failed: Error | undefined;
    try {
      await client.query(`BEGIN${this.readOnly ? ' READ ONLY' : ''}; ${rlsScopeStatement(this.projectIds)}`);
      const result = await client.query(textOrConfig as string, values);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      failed = err as Error;
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      if (!held) {
        client.release(failed?.message.includes('Connection terminated') ? failed : undefined);
      }
    }
  }
}

/**
 * A client for system repositories working inside a transaction that is limited to a caller's projects.
 * System work is not limited to them (it reads Users and linked Projects, for example), so each query runs with
 * enforcement off, and enforcement is back on before the caller's next query.
 */
export class RlsExemptClient {
  private readonly client: PgQueryable;

  constructor(client: PgQueryable) {
    this.client = client;
  }

  async query(textOrConfig: string | QueryConfig, values?: unknown[]): Promise<QueryResult> {
    // Queued together, without waiting in between, so that no query of the caller can run while enforcement is off
    const off = this.client.query(`SELECT set_config('medplum.rls_enforce', 'off', true)`);
    const query = this.client.query(textOrConfig as string, values);
    const on = this.client.query(`SELECT set_config('medplum.rls_enforce', 'on', true)`);
    const [offResult, result, onResult] = await Promise.allSettled([off, query, on]);
    // A failed query aborts the transaction; rolling back to a savepoint also restores enforcement
    for (const settled of [offResult, result, onResult]) {
      if (settled.status === 'rejected') {
        throw settled.reason;
      }
    }
    return (result as PromiseFulfilledResult<QueryResult>).value;
  }
}
