import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * Storage for the four documents the API works with (todos, users, sessions,
 * teams).
 *
 * Locally the documents stay plain JSON files in `server/data`. When
 * `DATABASE_URL` is set (Vercel + Neon, or any Postgres) the same documents are
 * stored as JSONB rows in a single `app_store` table. The API code is identical
 * in both modes: it reads a document and mutates it through a transaction.
 *
 * Mutations always re-read the document inside a lock, so two serverless
 * invocations cannot overwrite each other's changes. Postgres uses a
 * transaction-scoped advisory lock (PgBouncer-safe); the file store serialises
 * mutations in-process.
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readFileWithRetry(file) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const raw = (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '');
      return { status: 'ok', raw };
    } catch (error) {
      if (error.code === 'ENOENT') return { status: 'missing' };
      // OneDrive and antivirus briefly lock files; retry before giving up.
      if (attempt < 4 && ['EBUSY', 'EACCES', 'EPERM', 'EMFILE', 'ENFILE'].includes(error.code)) {
        await sleep(120);
        continue;
      }
      return { status: 'error', error };
    }
  }
  return { status: 'error', error: new Error('Unreadable') };
}

function normalizeList(raw, normalize) {
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.map(normalize).filter(Boolean) : [];
}

/* ---------- File store (local development) ---------- */

function createFileStore({ dataDir, documents }) {
  const writeChains = new Map();
  let mutationTail = Promise.resolve();

  function persistFile(file, data) {
    const snapshot = JSON.stringify(data ?? [], null, 2);
    const previous = writeChains.get(file) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        await fs.mkdir(dataDir, { recursive: true });
        const temp = `${file}.tmp`;
        await fs.writeFile(temp, snapshot, 'utf8');
        await fs.rename(temp, file);
      })
      .catch((error) => {
        console.error(`[api] Failed to save ${path.basename(file)}:`, error);
      });
    writeChains.set(file, next);
    return next;
  }

  async function readDoc(name) {
    const doc = documents[name];
    await fs.mkdir(dataDir, { recursive: true });
    const read = await readFileWithRetry(doc.file);

    if (read.status === 'missing') {
      await persistFile(doc.file, []);
      return [];
    }

    if (read.status === 'error') {
      console.error(`[api] Could not read ${path.basename(doc.file)}:`, read.error.message);
      console.error('[api] Starting with an empty list; the file was left untouched.');
      return [];
    }

    try {
      return normalizeList(read.raw, doc.normalize);
    } catch (error) {
      const backup = `${doc.file}.corrupt-${Date.now()}`;
      try {
        await fs.copyFile(doc.file, backup);
        console.error(`[api] ${path.basename(doc.file)} is not valid JSON (${error.message}).`);
        console.error(`[api] A copy was saved to ${backup}.`);
      } catch (copyError) {
        console.error('[api] Could not back up the unreadable data file:', copyError.message);
      }
      // Tasks are recoverable from a backup; accounts are not, so keep the file.
      if (doc.resetCorrupt !== false) await persistFile(doc.file, []);
      return [];
    }
  }

  function withMutationLock(fn) {
    const run = mutationTail.then(fn, fn);
    mutationTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  return {
    kind: 'file',
    async read(name) {
      return readDoc(name);
    },
    async mutate(names, fn) {
      const unique = [...new Set(names)].sort();
      return withMutationLock(async () => {
        const docs = {};
        for (const name of unique) docs[name] = await readDoc(name);
        const result = await fn(docs);
        for (const name of unique) await persistFile(documents[name].file, docs[name]);
        return result;
      });
    },
  };
}

/* ---------- Postgres store (production) ---------- */

function createPostgresStore({ connectionString, documents }) {
  let pool = null;
  let readyPromise = null;

  async function getPool() {
    if (pool) return pool;
    let pg;
    try {
      pg = (await import('pg')).default;
    } catch {
      throw new Error('DATABASE_URL is set but the "pg" package is not installed. Run npm install.');
    }
    pool = new pg.Pool({
      connectionString,
      max: Math.max(1, Number(process.env.PG_POOL_MAX) || 3),
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
      ssl: /sslmode=require|neon\.tech/i.test(connectionString)
        ? { rejectUnauthorized: false }
        : undefined,
    });
    pool.on('error', (error) => console.error('[store] Postgres pool error:', error.message));
    return pool;
  }

  async function seedDocument(client, name) {
    const doc = documents[name];
    let seed = [];
    try {
      const raw = (await fs.readFile(doc.file, 'utf8')).replace(/^\uFEFF/, '');
      seed = normalizeList(raw, doc.normalize);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error(`[store] Could not seed ${name} from ${doc.file}:`, error.message);
      }
    }
    await client.query(
      `INSERT INTO app_store (name, data) VALUES ($1, $2::jsonb)
       ON CONFLICT (name) DO NOTHING`,
      [name, JSON.stringify(seed)],
    );
  }

  async function init() {
    const client = await (await getPool()).connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS app_store (
          name text PRIMARY KEY,
          data jsonb NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      for (const name of Object.keys(documents)) {
        const { rows } = await client.query('SELECT 1 FROM app_store WHERE name = $1', [name]);
        if (rows.length === 0) await seedDocument(client, name);
      }
    } finally {
      client.release();
    }
  }

  function ready() {
    if (!readyPromise) {
      readyPromise = init().catch((error) => {
        readyPromise = null;
        throw error;
      });
    }
    return readyPromise;
  }

  async function readDoc(client, name) {
    const { rows } = await client.query('SELECT data FROM app_store WHERE name = $1', [name]);
    const data = rows[0]?.data;
    return Array.isArray(data) ? data.map(documents[name].normalize).filter(Boolean) : [];
  }

  return {
    kind: 'postgres',
    async read(name) {
      await ready();
      const client = await (await getPool()).connect();
      try {
        return await readDoc(client, name);
      } finally {
        client.release();
      }
    },
    async mutate(names, fn) {
      await ready();
      const unique = [...new Set(names)].sort();
      const client = await (await getPool()).connect();
      try {
        await client.query('BEGIN');
        // Transaction-scoped locks work through PgBouncer's transaction mode.
        for (const name of unique) {
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [name]);
        }
        const docs = {};
        for (const name of unique) docs[name] = await readDoc(client, name);
        const result = await fn(docs);
        for (const name of unique) {
          await client.query(
            `INSERT INTO app_store (name, data, updated_at) VALUES ($1, $2::jsonb, now())
             ON CONFLICT (name) DO UPDATE
             SET data = EXCLUDED.data, updated_at = now()`,
            [name, JSON.stringify(docs[name])],
          );
        }
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

export function createStore({ dataDir, documents }) {
  const connectionString = (process.env.DATABASE_URL || '').trim();
  if (connectionString) {
    console.log('[api] Using Postgres storage (app_store table).');
    return createPostgresStore({ connectionString, documents });
  }
  return createFileStore({ dataDir, documents });
}
