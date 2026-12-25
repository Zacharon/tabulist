import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { type DbConfig, dbConfigFromEnv } from '@civic-ledger/db';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createTestDatabase, type MigratedDatabase, migratedDatabase, urlFor } from './helpers';

/**
 * T-O O1 on a real server: what a login placed in DATABASE_URL_READONLY can actually do decides
 * whether a production read-only consumer may use it (A61 gap: a writable role there was not
 * detected). Disposable logins with random names; dropped after the database.
 */
// Loaded per test so the baseline characterization below runs even before the module exists.
const attestation = () => import('../packages/db/src/readonly-attestation');

const ROLES_SQL = fileURLToPath(new URL('../scripts/db/roles.sql', import.meta.url));
const suffix = randomBytes(4).toString('hex');
const LOGINS = {
  owner: `att_owner_${suffix}`,
  loader: `att_loader_${suffix}`,
  reader: `att_reader_${suffix}`,
  readerNoDefault: `att_reader_nd_${suffix}`,
  columnUpdate: `att_col_upd_${suffix}`,
  columnInsert: `att_col_ins_${suffix}`,
  switcher: `att_switcher_${suffix}`,
  startsAsReader: `att_starts_ro_${suffix}`,
  roleMaker: `att_role_maker_${suffix}`,
  switchesToRoleMaker: `att_to_maker_${suffix}`,
  serverProgram: `att_program_${suffix}`,
  middle: `att_middle_${suffix}`,
  twoSteps: `att_two_steps_${suffix}`,
  writeAll: `att_write_all_${suffix}`,
} as const;
const PASSWORD = `pw-${suffix}`;

let db: MigratedDatabase;
const urls = {} as Record<keyof typeof LOGINS | 'superuser', string>;

async function exec(url: string, statement: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  db = await migratedDatabase();
  await exec(db.database.url, await readFile(ROLES_SQL, 'utf8'));
  await exec(
    db.database.url,
    `create role ${LOGINS.owner} login password '${PASSWORD}';
     create role ${LOGINS.loader} login password '${PASSWORD}' in role civic_ingest;
     alter role ${LOGINS.loader} set default_transaction_read_only = on;
     create role ${LOGINS.reader} login password '${PASSWORD}' in role civic_readonly;
     alter role ${LOGINS.reader} set default_transaction_read_only = on;
     create role ${LOGINS.readerNoDefault} login password '${PASSWORD}' in role civic_readonly;
     ${[
       LOGINS.columnUpdate,
       LOGINS.columnInsert,
       LOGINS.switcher,
       LOGINS.startsAsReader,
       LOGINS.switchesToRoleMaker,
       LOGINS.serverProgram,
       LOGINS.twoSteps,
       LOGINS.writeAll,
     ]
       .map(
         (name) => `create role ${name} login password '${PASSWORD}' in role civic_readonly;
           alter role ${name} set default_transaction_read_only = on;`,
       )
       .join('\n')}
     create role ${LOGINS.roleMaker} login createrole password '${PASSWORD}';
     grant update (full_name) on person to ${LOGINS.columnUpdate};
     grant insert (full_name) on person to ${LOGINS.columnInsert};
     grant civic_ingest to ${LOGINS.switcher} with inherit false;
     grant civic_ingest to ${LOGINS.startsAsReader};
     alter role ${LOGINS.startsAsReader} set role = 'civic_readonly';
     grant ${LOGINS.roleMaker} to ${LOGINS.switchesToRoleMaker} with inherit false;
     create role ${LOGINS.middle} nologin in role civic_ingest;
     grant ${LOGINS.middle} to ${LOGINS.twoSteps} with inherit false;
     grant pg_write_all_data to ${LOGINS.writeAll};
     grant pg_execute_server_program to ${LOGINS.serverProgram};
     do $$ declare t record; begin
       for t in select tablename from pg_tables where schemaname = 'public' loop
         execute format('alter table public.%I owner to ${LOGINS.owner}', t.tablename);
       end loop;
     end $$;`,
  );
  const admin = inject('pgAdminUrl');
  urls.superuser = db.database.url;
  for (const [key, name] of Object.entries(LOGINS)) {
    urls[key as keyof typeof LOGINS] = urlFor(admin, db.database.name, {
      name,
      password: PASSWORD,
    });
  }
});

afterAll(async () => {
  await db?.cleanup();
  const admin = new pg.Client({ connectionString: inject('pgAdminUrl') });
  await admin.connect();
  try {
    for (const name of Object.values(LOGINS)) await admin.query(`drop role if exists ${name}`);
  } finally {
    await admin.end();
  }
});

/** The production configuration path: the login sits in DATABASE_URL_READONLY. */
function productionConfig(readOnlyUrl: string, extra: Record<string, string> = {}) {
  const env = {
    NODE_ENV: 'production',
    DATABASE_URL: urls.superuser,
    DATABASE_URL_READONLY: readOnlyUrl,
    ...extra,
  };
  const config: DbConfig = dbConfigFromEnv(env, { readOnly: true });
  expect(config).toMatchObject({ kind: 'pg', url: readOnlyUrl });
  return { env, config };
}

describe('read-only credential attestation on Postgres', () => {
  it('baseline gap: the static configuration check accepts the owner login, which can write', async () => {
    productionConfig(urls.owner);
    const client = new pg.Client({ connectionString: urls.owner });
    await client.connect();
    try {
      await client.query('begin read write');
      await client.query('update person set full_name = full_name where false');
      await client.query('rollback');
    } finally {
      await client.end();
    }
  });

  it('refuses the schema-owner login placed in DATABASE_URL_READONLY', async () => {
    const { attestReadOnlyCredentials, createReadOnlyGate, ReadOnlyCredentialsError } =
      await attestation();
    const { env, config } = productionConfig(urls.owner);
    const result = await attestReadOnlyCredentials(config, env);
    expect(result.action).toBe('refuse');
    if (result.action !== 'refuse') return;
    expect(result.problems).toEqual(
      expect.arrayContaining(['owns_relations', 'writable_relations']),
    );
    expect(result.warnings).toContain('default_transaction_read_only_off');
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    expect(JSON.stringify(result)).not.toContain(LOGINS.owner);
    // The gate a production consumer runs before its first read fails closed, permanently.
    const gate = createReadOnlyGate(
      () => attestReadOnlyCredentials(config, env),
      () => {},
    );
    await expect(gate()).rejects.toBeInstanceOf(ReadOnlyCredentialsError);
  });

  it('refuses a superuser URL and an ingest (DML) login', async () => {
    const { attestReadOnlyCredentials } = await attestation();
    const superuser = productionConfig(urls.superuser);
    const su = await attestReadOnlyCredentials(superuser.config, superuser.env);
    expect(su.action).toBe('refuse');
    if (su.action === 'refuse') expect(su.problems).toContain('superuser');

    const loader = productionConfig(urls.loader);
    const dml = await attestReadOnlyCredentials(loader.config, loader.env);
    expect(dml.action).toBe('refuse');
    if (dml.action === 'refuse') {
      expect(dml.problems).toEqual(['writable_relations', 'writable_sequences']);
      // default_transaction_read_only is set, but `begin read write` defeats it: privileges decide.
      expect(dml.warnings).toEqual([]);
    }
  });

  const update = 'update person set full_name = full_name';
  it.each([
    ['may update one column', 'columnUpdate', update, ['writable_relations']],
    [
      'may insert into one column',
      'columnInsert',
      'insert into person (full_name) select full_name from person where false',
      ['writable_relations'],
    ],
    [
      'can switch to the ingest role',
      'switcher',
      `set role civic_ingest; ${update}`,
      ['writable_relations', 'writable_sequences'],
    ],
    [
      'can reach the ingest role through another role',
      'twoSteps',
      `set role civic_ingest; ${update}`,
      ['writable_relations', 'writable_sequences'],
    ],
    ['may write to every table', 'writeAll', update, ['writable_relations', 'writable_sequences']],
    [
      'starts as civic_readonly but can switch back to itself',
      'startsAsReader',
      `reset role; set role none; ${update}`,
      ['writable_relations', 'writable_sequences'],
    ],
    [
      'can switch to a role that creates roles',
      'switchesToRoleMaker',
      `set role ${LOGINS.roleMaker}; create role att_made_${suffix}`,
      ['create_role'],
    ],
    ['can run programs on the server', 'serverProgram', null, ['superuser']],
  ] as const)('refuses a civic_readonly login that %s', async (_, login, write, problems) => {
    // The login really can write: `begin read write` defeats default_transaction_read_only.
    if (write) await exec(urls[login], `begin read write; ${write}; rollback;`);
    const { attestReadOnlyCredentials } = await attestation();
    const { env, config } = productionConfig(urls[login]);
    const result = await attestReadOnlyCredentials(config, env);
    expect(result).toMatchObject({ action: 'refuse', problems, warnings: [] });
  });

  it('refuses a login that may write to every table before there are any', async () => {
    const { attestReadOnlyCredentials } = await attestation();
    const empty = await createTestDatabase();
    try {
      const check = async (name: string) => {
        const url = urlFor(empty.url, empty.name, { name, password: PASSWORD });
        const { env, config } = productionConfig(url);
        return attestReadOnlyCredentials(config, env);
      };
      expect(await check(LOGINS.reader)).toMatchObject({ action: 'accept', problems: [] });
      expect(await check(LOGINS.writeAll)).toMatchObject({
        action: 'refuse',
        problems: ['writable_relations'],
      });
    } finally {
      await empty.drop();
    }
  });

  it('accepts a civic_readonly member login set up as OPERATIONS.md describes', async () => {
    const { attestReadOnlyCredentials, createReadOnlyGate } = await attestation();
    const { env, config } = productionConfig(urls.reader);
    const result = await attestReadOnlyCredentials(config, env);
    expect(result).toMatchObject({ action: 'accept', problems: [], warnings: [] });
    const gate = createReadOnlyGate(
      () => attestReadOnlyCredentials(config, env),
      () => {},
    );
    await expect(gate()).resolves.toBeUndefined();
  });

  it('only warns for a civic_readonly login without default_transaction_read_only', async () => {
    const { attestReadOnlyCredentials } = await attestation();
    const { env, config } = productionConfig(urls.readerNoDefault);
    const result = await attestReadOnlyCredentials(config, env);
    expect(result).toMatchObject({
      action: 'warn',
      problems: [],
      warnings: ['default_transaction_read_only_off'],
    });
  });

  it('acknowledged owner credentials run, but the warning names what the login can do', async () => {
    const { attestReadOnlyCredentials } = await attestation();
    const { env, config } = productionConfig(urls.owner, { DB_ALLOW_OWNER_CREDENTIALS: '1' });
    const result = await attestReadOnlyCredentials(config, env);
    expect(result.action).toBe('warn');
    if (result.action === 'warn') expect(result.problems).toContain('owns_relations');
  });
});
