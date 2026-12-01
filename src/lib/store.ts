import fs from "node:fs/promises";
import path from "node:path";
import type { Pool } from "pg";
import { getPgPool } from "./db";
import { deleteSubmissionUploads, ensureUploadTables } from "./uploads";
import type {
  HackathonConfig,
  OrganizerInvite,
  Submission,
  UserAccount,
} from "./types";
import { allocateOrganizers, needsOrganizerAllocation } from "./organizer-assignments";
import { computeBlendedScore } from "./challenges";

export { computeBlendedScore };

interface DbState {
  activeHackathonId: string | null;
  hackathons: HackathonConfig[];
  submissions: Submission[];
  users: UserAccount[];
  eventMemberships: { eventId: string; userId: string }[];
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "judgr-db.json");

const globalForStore = globalThis as unknown as {
  __judgrMemoryState?: DbState;
  __judgrMemoryMtimeMs?: number;
  __judgrPgReady?: boolean;
  __judgrLocalWrite?: Promise<void>;
};

async function ensurePgTable(pool: Pool): Promise<void> {
  if (globalForStore.__judgrPgReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS judgr_state (
      id TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`CREATE TABLE IF NOT EXISTS judgr_deleted_submissions (id TEXT PRIMARY KEY)`);
  globalForStore.__judgrPgReady = true;
}

function emptyState(): DbState {
  return {
    activeHackathonId: null,
    hackathons: [],
    submissions: [],
    users: [],
    eventMemberships: [],
  };
}

function normalizeState(raw: Partial<DbState>): DbState {
  const hackathons = Array.isArray(raw.hackathons) ? raw.hackathons : [];
  return {
    activeHackathonId: raw.activeHackathonId ?? hackathons[0]?.id ?? null,
    hackathons,
    submissions: Array.isArray(raw.submissions) ? raw.submissions : [],
    users: Array.isArray(raw.users) ? raw.users : [],
    eventMemberships: Array.isArray(raw.eventMemberships) ? raw.eventMemberships : [],
  };
}

async function readState(): Promise<DbState> {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTable(pool);
    const res = await pool.query<{ payload: Partial<DbState> }>(
      "SELECT payload FROM judgr_state WHERE id = $1",
      ["default"]
    );
    if (res.rows.length > 0) {
      return normalizeState(res.rows[0].payload);
    }
    const initial = emptyState();
    await pool.query(
      "INSERT INTO judgr_state (id, payload) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
      ["default", JSON.stringify(initial)]
    );
    return initial;
  }

  // Hot reload can retain an in-memory snapshot from before this field existed.
  const cached = globalForStore.__judgrMemoryState;
  if (cached && !Array.isArray(cached.eventMemberships)) {
    globalForStore.__judgrMemoryState = normalizeState(cached);
  }
  try {
    const stat = await fs.stat(DATA_FILE);
    if (
      globalForStore.__judgrMemoryState &&
      globalForStore.__judgrMemoryMtimeMs === stat.mtimeMs
    ) {
      return globalForStore.__judgrMemoryState;
    }
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = normalizeState(JSON.parse(raw));
    globalForStore.__judgrMemoryState = parsed;
    globalForStore.__judgrMemoryMtimeMs = stat.mtimeMs;
    return parsed;
  } catch {
    if (globalForStore.__judgrMemoryState) {
      return globalForStore.__judgrMemoryState;
    }
    const initial = emptyState();
    globalForStore.__judgrMemoryState = initial;
    try {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(DATA_FILE, JSON.stringify(initial, null, 2), "utf8");
      const stat = await fs.stat(DATA_FILE);
      globalForStore.__judgrMemoryMtimeMs = stat.mtimeMs;
    } catch {
      // Read-only FS
    }
    return initial;
  }
}

async function mutateState<T>(mutate: (state: DbState) => T | Promise<T>): Promise<T> {
  const pool = getPgPool();
  if (pool) {
    await ensurePgTable(pool);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(618724911)");
      const result = await client.query<{ payload: Partial<DbState> }>(
        "SELECT payload FROM judgr_state WHERE id = $1 FOR UPDATE", ["default"]
      );
      const state = normalizeState(result.rows[0]?.payload ?? {});
      const value = await mutate(state);
      await client.query(
        `INSERT INTO judgr_state (id, payload, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
        ["default", JSON.stringify(state)]
      );
      await client.query("COMMIT");
      return value;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  const operation = (globalForStore.__judgrLocalWrite ?? Promise.resolve()).then(async () => {
    const state = await readState();
    const value = await mutate(state);
    await writeLocalState(state);
    return value;
  });
  globalForStore.__judgrLocalWrite = operation.then(() => undefined, () => undefined);
  return operation;
}

async function writeLocalState(state: DbState): Promise<void> {
  globalForStore.__judgrMemoryState = state;
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(DATA_FILE, JSON.stringify(state, null, 2), "utf8");
    const stat = await fs.stat(DATA_FILE);
    globalForStore.__judgrMemoryMtimeMs = stat.mtimeMs;
  } catch {
    // Ignore on read-only FS
  }
}

export async function purgeExpiredSubmissions(now = Date.now()): Promise<number> {
  return removeSubmissions((s, event) => {
    const time = Date.parse(event?.endsAt ?? "");
    return s.retainAfterEvent !== true && now >= time + 24 * 60 * 60 * 1000;
  });
}

export async function eraseSubmission(id: string): Promise<boolean> {
  return (await removeSubmissions((sub) => sub.id === id)) > 0;
}

export async function listOwnedSubmissions(ownerId: string): Promise<Submission[]> {
  const state = await readState();
  return state.submissions.filter((sub) => sub.ownerId === ownerId);
}

async function removeSubmissions(matches: (sub: Submission, event?: HackathonConfig) => boolean): Promise<number> {
  const pool = getPgPool();
  if (!pool) {
    if (process.env.NODE_ENV === "production") throw new Error("Deletion requires PostgreSQL");
    return mutateState(async (state) => {
      const removed = state.submissions.filter((sub) =>
        matches(sub, state.hackathons.find((event) => event.id === sub.hackathonId))
      );
      const ids = new Set(removed.map((sub) => sub.id));
      await deleteSubmissionUploads([...ids]);
      state.submissions = state.submissions.filter((sub) => !ids.has(sub.id));
      return removed.length;
    });
  }
  await ensurePgTable(pool);
  await ensureUploadTables(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(618724911)");
    const result = await client.query<{ payload: Partial<DbState> }>("SELECT payload FROM judgr_state WHERE id = $1 FOR UPDATE", ["default"]);
    if (!result.rows.length) { await client.query("COMMIT"); return 0; }
    const state = normalizeState(result.rows[0].payload);
    const expired = state.submissions.filter((sub) => matches(sub, state.hackathons.find((event) => event.id === sub.hackathonId)));
    for (const sub of expired) await client.query("INSERT INTO judgr_deleted_submissions (id) VALUES ($1) ON CONFLICT DO NOTHING", [sub.id]);
    const ids = new Set(expired.map((s) => s.id));
    await deleteSubmissionUploads([...ids], client);
    state.submissions = state.submissions.filter((s) => !ids.has(s.id));
    if (expired.length) await client.query("UPDATE judgr_state SET payload = $1, updated_at = NOW() WHERE id = $2", [JSON.stringify(state), "default"]);
    await client.query("COMMIT");
    return expired.length;
  } catch (err) { await client.query("ROLLBACK"); throw err; }
  finally { client.release(); }
}

export async function getHackathonConfig(): Promise<HackathonConfig | null> {
  const state = await readState();
  if (!state.activeHackathonId && state.hackathons.length === 0) return null;
  return (
    state.hackathons.find((h) => h.id === state.activeHackathonId) ??
    state.hackathons[0] ??
    null
  );
}

export async function getHackathonById(
  id: string
): Promise<HackathonConfig | null> {
  const state = await readState();
  return state.hackathons.find((h) => h.id === id) ?? null;
}

export async function listHackathons(): Promise<{
  activeHackathonId: string | null;
  hackathons: HackathonConfig[];
}> {
  const state = await readState();
  return {
    activeHackathonId: state.activeHackathonId,
    hackathons: state.hackathons,
  };
}

export async function createHackathon(
  hackathon: HackathonConfig
): Promise<HackathonConfig> {
  return mutateState((state) => {
    state.hackathons.unshift(hackathon);
    state.activeHackathonId ??= hackathon.id;
    return hackathon;
  });
}

export async function setActiveHackathon(
  hackathonId: string
): Promise<HackathonConfig | null> {
  return mutateState((state) => {
    const found = state.hackathons.find((h) => h.id === hackathonId);
    if (!found) return null;
    state.activeHackathonId = found.id;
    return found;
  });
}

export async function updateHackathonConfig(
  next: HackathonConfig
): Promise<HackathonConfig> {
  return mutateState((state) => {
    const idx = state.hackathons.findIndex((h) => h.id === next.id);
    const previous = state.hackathons[idx];
    const updated: HackathonConfig = {
      ...next,
      shortlist: next.judgingMode === "ai_prefilter" && previous?.aiFilterBottomPercent === next.aiFilterBottomPercent
        ? previous?.shortlist : undefined,
      organizerIds: previous?.organizerIds ?? next.organizerIds,
      organizerEmails: previous?.organizerEmails ?? next.organizerEmails,
      invites: previous?.invites ?? next.invites,
      judgeCode: previous?.judgeCode ?? next.judgeCode,
      completedAt: next.stage === "completed"
        ? (previous?.completedAt ?? new Date().toISOString())
        : null,
      updatedAt: new Date().toISOString(),
    };
    if (idx === -1) {
      state.hackathons.unshift(updated);
    } else {
      state.hackathons[idx] = updated;
    }
    state.submissions = state.submissions.map((s) =>
      s.hackathonId === updated.id
        ? {
            ...s,
            finalBlendedScore: computeBlendedScore(
              s,
              updated.aiWeightPercent,
              updated.judgingMode
            ),
          }
        : s
    );
    if (previous?.requiredJudgesPerProject !== updated.requiredJudgesPerProject ||
        previous?.judgingMode !== updated.judgingMode) {
      assignEventProjects(state, updated);
    }
    return updated;
  });
}

export async function setJudgeCode(
  hackathonId: string,
  judgeCode: string
): Promise<HackathonConfig | null> {
  return mutateState((state) => {
    const idx = state.hackathons.findIndex((h) => h.id === hackathonId);
    if (idx === -1) return null;
    state.hackathons[idx] = { ...state.hackathons[idx], judgeCode };
    return state.hackathons[idx];
  });
}

export async function addOrganizerInvite(
  hackathonId: string,
  invite: OrganizerInvite
): Promise<HackathonConfig | null> {
  return mutateState((state) => {
    const idx = state.hackathons.findIndex((h) => h.id === hackathonId);
    if (idx === -1) return null;
    const h = state.hackathons[idx];
    const invites = [...(h.invites ?? []), invite];
    state.hackathons[idx] = { ...h, invites };
    return state.hackathons[idx];
  });
}

export async function acceptOrganizerInvite(
  code: string,
  userEmail: string,
  userId: string
): Promise<boolean> {
  return mutateState((state) => {
    let matched = false;
    const joinedEvents: HackathonConfig[] = [];
    state.hackathons = state.hackathons.map((h) => {
      const invite = (h.invites ?? []).find((inv) => inv.code === code && inv.status === "pending" && inv.email.toLowerCase() === userEmail.toLowerCase());
      if (!invite) return h;
      matched = true;
      const organizerEmails = Array.from(
        new Set([...(h.organizerEmails ?? []), userEmail.toLowerCase()])
      );
      const invites = (h.invites ?? []).map((inv) =>
        inv.code === code ? { ...inv, status: "accepted" as const } : inv
      );
      const joined = { ...h, organizerEmails, organizerIds: [...new Set([...(h.organizerIds ?? []), userId])], invites };
      if (!h.organizerIds?.includes(userId)) joinedEvents.push(joined);
      return joined;
    });
    for (const event of joinedEvents) assignEventProjects(state, event, "all");
    return matched;
  });
}

function assignEventProjects(
  state: DbState,
  config: HackathonConfig,
  redistribute?: "all" | ReadonlySet<string>,
): Submission[] {
  const projects = allocateOrganizers(
    state.submissions.filter((submission) => submission.hackathonId === config.id),
    config,
    redistribute,
  );
  const byId = new Map(projects.map((project) => [project.id, project]));
  state.submissions = state.submissions.map((submission) => byId.get(submission.id) ?? submission);
  return projects;
}

export async function listOrganizerProjects(config: HackathonConfig): Promise<Submission[]> {
  const projects = await listSubmissions(config.id);
  if (config.stage === "completed" || !projects.some((project) => needsOrganizerAllocation(project, config))) {
    return projects;
  }
  return mutateState((state) => {
    const current = state.hackathons.find((event) => event.id === config.id);
    if (!current) return [];
    return current.stage === "completed"
      ? state.submissions.filter((project) => project.hackathonId === current.id)
      : assignEventProjects(state, current);
  });
}

export async function reallocateOrganizerProjects(eventId: string, organizerId: string, projectId?: string) {
  return mutateState((state) => {
    const config = state.hackathons.find((event) => event.id === eventId);
    if (!config?.organizerIds?.includes(organizerId)) return null;
    if (config.stage === "completed" || config.judgingMode === "ai_only") return null;
    if (projectId && !state.submissions.some((project) => project.id === projectId && project.hackathonId === eventId)) return null;
    return assignEventProjects(state, config, projectId ? new Set([projectId]) : "all");
  });
}

function recordEventMembership(state: DbState, eventId: string, userId: string) {
  if (!state.eventMemberships.some((entry) => entry.eventId === eventId && entry.userId === userId)) {
    state.eventMemberships.push({ eventId, userId });
  }
}

export async function joinHackathon(eventId: string, userId: string): Promise<boolean> {
  return mutateState((state) => {
    if (!state.hackathons.some((event) => event.id === eventId)) return false;
    recordEventMembership(state, eventId, userId);
    return true;
  });
}

export async function listJoinedHackathonIds(userId: string): Promise<Set<string>> {
  const state = await readState();
  return new Set([
    ...state.eventMemberships.filter((entry) => entry.userId === userId).map((entry) => entry.eventId),
    ...state.submissions.filter((submission) => submission.ownerId === userId).map((submission) => submission.hackathonId),
    ...state.hackathons.filter((event) => event.organizerIds?.includes(userId)).map((event) => event.id),
  ]);
}

export async function listSubmissions(eventId?: string): Promise<Submission[]> {
  const state = await readState();
  if (!state.activeHackathonId && !eventId) return [];
  return state.submissions
    .filter((s) => s.hackathonId === (eventId ?? state.activeHackathonId))
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
}

export async function listAllSubmissions(): Promise<Submission[]> {
  const state = await readState();
  return state.submissions;
}

export async function getSubmissionById(id: string): Promise<Submission | null> {
  const state = await readState();
  return state.submissions.find((s) => s.id === id) ?? null;
}

export async function createSubmission(sub: Submission): Promise<Submission> {
  return mutateState((state) => {
    state.submissions.unshift(sub);
    if (sub.ownerId) recordEventMembership(state, sub.hackathonId, sub.ownerId);
    const config = state.hackathons.find((event) => event.id === sub.hackathonId);
    return config ? assignEventProjects(state, config).find((project) => project.id === sub.id)! : sub;
  });
}

export async function updateSubmission(
  id: string,
  updater: (current: Submission, config: HackathonConfig, submissions: Submission[]) => Submission
): Promise<Submission | null> {
  return mutateState((state) => {
    const idx = state.submissions.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    const sub = state.submissions[idx];
    const config = state.hackathons.find((h) => h.id === sub.hackathonId);
    if (!config) return null;
    const updated = updater(sub, config, state.submissions);
    if (updated === sub) return sub;
    updated.finalBlendedScore = computeBlendedScore(
      updated,
      config.aiWeightPercent,
      config.judgingMode
    );
    updated.updatedAt = new Date().toISOString();
    state.submissions[idx] = updated;
    return updated;
  });
}

export async function findUserByEmail(
  email: string
): Promise<UserAccount | null> {
  const state = await readState();
  const normalized = email.trim().toLowerCase();
  return (
    state.users.find((u) => u.email.toLowerCase() === normalized) ?? null
  );
}

export async function renameAccount(id: string, name: string): Promise<boolean> {
  return mutateState((state) => {
    const account = state.users.find((user) => user.id === id);
    if (!account) return false;
    account.name = name;
    return true;
  });
}

/** Returns null when the email is already registered (checked under the write lock). */
export async function createUserAccount(
  user: UserAccount
): Promise<UserAccount | null> {
  return mutateState((state) => {
    const email = user.email.trim().toLowerCase();
    if (state.users.some((u) => u.email.toLowerCase() === email)) return null;
    state.users.push(user);
    return user;
  });
}

/** Cheap connectivity probe for health checks. */
export async function pingStore(): Promise<"postgres" | "local"> {
  const pool = getPgPool();
  if (!pool) return "local";
  await pool.query("SELECT 1");
  return "postgres";
}
