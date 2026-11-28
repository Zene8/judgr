import fs from "node:fs/promises";
import path from "node:path";
import type { Pool, PoolClient } from "pg";
import { getPgPool } from "./db";
import { UPLOAD_CHUNK_BYTES, uploadIdFromRef, type UploadKind } from "./upload-rules";

// Uploaded files live in Postgres when DATABASE_URL is set (required in
// production), otherwise in .data/uploads for local development.

export interface UploadMeta {
  id: string;
  ownerId: string;
  submissionId: string | null;
  kind: UploadKind;
  name: string;
  mime: string;
  size: number;
  createdAt: string;
}

const UPLOAD_DIR = path.join(process.cwd(), ".data", "uploads");
const ID_PATTERN = /^up-[a-f0-9]{32}$/;
const ABANDONED_MS = 24 * 60 * 60 * 1000;

export const partCount = (size: number) => Math.ceil(size / UPLOAD_CHUNK_BYTES);
export const partLength = (size: number, part: number) =>
  Math.min(UPLOAD_CHUNK_BYTES, size - part * UPLOAD_CHUNK_BYTES);

const globalForUploads = globalThis as unknown as { __judgrUploadsReady?: boolean };

export async function ensureUploadTables(pool: Pool): Promise<void> {
  if (globalForUploads.__judgrUploadsReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS judgr_uploads (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      submission_id TEXT,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS judgr_upload_chunks (
      upload_id TEXT NOT NULL REFERENCES judgr_uploads(id) ON DELETE CASCADE,
      part INTEGER NOT NULL,
      data BYTEA NOT NULL,
      PRIMARY KEY (upload_id, part)
    );
  `);
  globalForUploads.__judgrUploadsReady = true;
}

async function uploadPool(): Promise<Pool | null> {
  const pool = getPgPool();
  if (pool) await ensureUploadTables(pool);
  else if (process.env.NODE_ENV === "production") {
    throw new Error("Uploads require PostgreSQL");
  }
  return pool;
}

interface UploadRow {
  id: string;
  owner_id: string;
  submission_id: string | null;
  kind: UploadKind;
  name: string;
  mime: string;
  size: number;
  created_at: Date;
}

const fromRow = (r: UploadRow): UploadMeta => ({
  id: r.id,
  ownerId: r.owner_id,
  submissionId: r.submission_id,
  kind: r.kind,
  name: r.name,
  mime: r.mime,
  size: r.size,
  createdAt: r.created_at.toISOString(),
});

const metaPath = (id: string) => path.join(UPLOAD_DIR, `${id}.json`);
const partPath = (id: string, part: number) => path.join(UPLOAD_DIR, `${id}.${part}.part`);

async function readLocalMeta(id: string): Promise<UploadMeta | null> {
  try {
    return JSON.parse(await fs.readFile(metaPath(id), "utf8")) as UploadMeta;
  } catch {
    return null;
  }
}

async function listLocalMeta(): Promise<UploadMeta[]> {
  const names = await fs.readdir(UPLOAD_DIR).catch(() => [] as string[]);
  const metas = await Promise.all(
    names.filter((n) => n.endsWith(".json")).map((n) => readLocalMeta(n.slice(0, -5)))
  );
  return metas.filter((m): m is UploadMeta => m !== null);
}

const writeLocalMeta = (meta: UploadMeta) =>
  fs.writeFile(metaPath(meta.id), JSON.stringify(meta), "utf8");

async function removeLocal(meta: UploadMeta): Promise<void> {
  for (let part = 0; part < partCount(meta.size); part++) {
    await fs.rm(partPath(meta.id, part), { force: true });
  }
  await fs.rm(metaPath(meta.id), { force: true });
}

export async function getUpload(id: string): Promise<UploadMeta | null> {
  // The id becomes part of a file path, so only accept the generated shape.
  if (!ID_PATTERN.test(id)) return null;
  const pool = await uploadPool();
  if (!pool) return readLocalMeta(id);
  const res = await pool.query<UploadRow>("SELECT * FROM judgr_uploads WHERE id = $1", [id]);
  return res.rows[0] ? fromRow(res.rows[0]) : null;
}

/** Bytes a user has reserved that are not yet part of a submission. */
export async function pendingUploadBytes(ownerId: string): Promise<number> {
  const pool = await uploadPool();
  if (!pool) {
    return (await listLocalMeta())
      .filter((m) => m.ownerId === ownerId && !m.submissionId)
      .reduce((total, m) => total + m.size, 0);
  }
  const res = await pool.query<{ total: string }>(
    "SELECT COALESCE(SUM(size), 0) AS total FROM judgr_uploads WHERE owner_id = $1 AND submission_id IS NULL",
    [ownerId]
  );
  return Number(res.rows[0].total);
}

export async function createUpload(meta: UploadMeta): Promise<void> {
  const pool = await uploadPool();
  if (!pool) {
    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    await writeLocalMeta(meta);
    return;
  }
  await pool.query(
    "INSERT INTO judgr_uploads (id, owner_id, submission_id, kind, name, mime, size, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [meta.id, meta.ownerId, meta.submissionId, meta.kind, meta.name, meta.mime, meta.size, meta.createdAt]
  );
}

export async function writeUploadPart(id: string, part: number, data: Buffer): Promise<void> {
  const pool = await uploadPool();
  if (!pool) {
    await fs.writeFile(partPath(id, part), data);
    return;
  }
  // The row lock stops a part changing after the upload is claimed.
  await pool.query(
    `INSERT INTO judgr_upload_chunks (upload_id, part, data)
     SELECT $1, $2::integer, $3::bytea
     WHERE EXISTS (SELECT 1 FROM judgr_uploads WHERE id = $1 AND submission_id IS NULL FOR SHARE)
     ON CONFLICT (upload_id, part) DO UPDATE SET data = EXCLUDED.data`,
    [id, part, data]
  );
}

export async function readUploadPart(id: string, part: number): Promise<Buffer | null> {
  const pool = await uploadPool();
  if (!pool) return fs.readFile(partPath(id, part)).catch(() => null);
  const res = await pool.query<{ data: Buffer }>(
    "SELECT data FROM judgr_upload_chunks WHERE upload_id = $1 AND part = $2",
    [id, part]
  );
  return res.rows[0]?.data ?? null;
}

export async function readUpload(meta: UploadMeta): Promise<Buffer | null> {
  const parts: Buffer[] = [];
  for (let part = 0; part < partCount(meta.size); part++) {
    const data = await readUploadPart(meta.id, part);
    if (!data) return null;
    parts.push(data);
  }
  return Buffer.concat(parts);
}

async function isUploadComplete(meta: UploadMeta): Promise<boolean> {
  const pool = await uploadPool();
  if (!pool) {
    for (let part = 0; part < partCount(meta.size); part++) {
      const stat = await fs.stat(partPath(meta.id, part)).catch(() => null);
      if (stat?.size !== partLength(meta.size, part)) return false;
    }
    return true;
  }
  const res = await pool.query<{ total: string }>(
    "SELECT COALESCE(SUM(octet_length(data)), 0) AS total FROM judgr_upload_chunks WHERE upload_id = $1",
    [meta.id]
  );
  return Number(res.rows[0].total) === meta.size;
}

const BAD_FILES = "An uploaded file is missing or incomplete. Please choose your files again.";

/**
 * Attaches finished uploads to a new submission. Returns an error message, or
 * null once every file is claimed. Nothing is claimed if any file is invalid.
 */
export async function claimUploads(
  wanted: { ref: string; kind: UploadKind }[],
  ownerId: string,
  submissionId: string
): Promise<string | null> {
  const metas: UploadMeta[] = [];
  for (const { ref, kind } of wanted) {
    const id = uploadIdFromRef(ref);
    const meta = id ? await getUpload(id) : null;
    if (
      !meta ||
      meta.ownerId !== ownerId ||
      meta.kind !== kind ||
      meta.submissionId ||
      metas.some((m) => m.id === meta.id) ||
      !(await isUploadComplete(meta))
    ) {
      return BAD_FILES;
    }
    metas.push(meta);
  }
  if (!metas.length) return null;

  const pool = await uploadPool();
  if (!pool) {
    for (const meta of metas) await writeLocalMeta({ ...meta, submissionId });
    return null;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const res = await client.query(
      "UPDATE judgr_uploads SET submission_id = $1 WHERE id = ANY($2) AND submission_id IS NULL",
      [submissionId, metas.map((m) => m.id)]
    );
    const claimed = res.rowCount === metas.length;
    await client.query(claimed ? "COMMIT" : "ROLLBACK");
    return claimed ? null : BAD_FILES;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** Pass a client to delete inside the caller's Postgres transaction. */
export async function deleteSubmissionUploads(
  submissionIds: string[],
  client?: PoolClient
): Promise<void> {
  if (!submissionIds.length) return;
  const db = client ?? (await uploadPool());
  if (db) {
    await db.query("DELETE FROM judgr_uploads WHERE submission_id = ANY($1)", [submissionIds]);
    return;
  }
  for (const meta of await listLocalMeta()) {
    if (meta.submissionId && submissionIds.includes(meta.submissionId)) await removeLocal(meta);
  }
}

/** Removes uploads that never became part of a submission. */
export async function purgeAbandonedUploads(now = Date.now()): Promise<number> {
  const cutoff = new Date(now - ABANDONED_MS).toISOString();
  const pool = await uploadPool();
  if (!pool) {
    const stale = (await listLocalMeta()).filter((m) => !m.submissionId && m.createdAt < cutoff);
    for (const meta of stale) await removeLocal(meta);
    return stale.length;
  }
  const res = await pool.query(
    "DELETE FROM judgr_uploads WHERE submission_id IS NULL AND created_at < $1",
    [cutoff]
  );
  return res.rowCount ?? 0;
}

/** File names from a zip's central directory. Nothing is decompressed. */
export function listZipEntries(zip: Buffer, limit = 60): string[] {
  // The end-of-directory record sits within the last 22 + 65535 bytes.
  let end = zip.length - 22;
  const floor = Math.max(0, zip.length - 22 - 0xffff);
  while (end >= floor && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < floor || end < 0) return [];

  const total = zip.readUInt16LE(end + 10);
  let offset = zip.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let i = 0; i < total && names.length < limit; i++) {
    if (offset + 46 > zip.length || zip.readUInt32LE(offset) !== 0x02014b50) break;
    const nameLength = zip.readUInt16LE(offset + 28);
    const name = zip.toString("utf8", offset + 46, Math.min(zip.length, offset + 46 + nameLength));
    if (!/(^|\/)(node_modules|\.git|__MACOSX)\//.test(name)) names.push(name.slice(0, 160));
    offset += 46 + nameLength + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32);
  }
  return names;
}
