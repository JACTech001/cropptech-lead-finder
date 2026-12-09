import { Pool } from "pg";

const AUTH_BASE_URL = process.env.NEON_AUTH_BASE_URL;
let pool;

function getPool() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured.");
  if (!pool) pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: true } : undefined,
    max: 5,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000
  });
  return pool;
}

export async function getAuthSession(req) {
  if (!AUTH_BASE_URL) throw new Error("NEON_AUTH_BASE_URL is not configured.");
  const cookie = req.headers.cookie || "";
  if (!cookie) return null;
  const response = await fetch(new URL("get-session", AUTH_BASE_URL.endsWith("/") ? AUTH_BASE_URL : AUTH_BASE_URL + "/"), {
    method: "GET",
    headers: { cookie, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000)
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error("Authentication service could not validate this session.");
  const payload = await response.json();
  if (!payload?.user?.id || !payload?.session) return null;
  return payload;
}

export async function getUserAccess(userId) {
  const result = await getPool().query(
    "SELECT user_id, role, lead_access, career_access, active FROM public.app_user_access WHERE user_id = $1 LIMIT 1",
    [userId]
  );
  return result.rows[0] || null;
}

export async function authenticateRequest(req) {
  const session = await getAuthSession(req);
  if (!session) return { ok: false, status: 401, error: "Please sign in to continue." };
  const access = await getUserAccess(session.user.id);
  if (!access || access.active !== true) return { ok: false, status: 403, error: "Your account does not have active access. Contact the workspace administrator." };
  return { ok: true, session, access };
}

export function hasWorkspaceAccess(access, workspace, minimum = "read") {
  if (!access) return false;
  if (["owner", "administrator"].includes(access.role)) return true;
  const level = workspace === "leads" ? access.lead_access : access.career_access;
  const ranks = { none: 0, read: 1, manage: 2 };
  return (ranks[level] ?? 0) >= (ranks[minimum] ?? 1);
}

export async function recordAudit(actorUserId, action, workspace, targetId = null, details = {}) {
  await getPool().query(
    "INSERT INTO public.app_audit_log (actor_user_id, action, workspace, target_id, details) VALUES ($1, $2, $3, $4, $5::jsonb)",
    [actorUserId, action, workspace, targetId, JSON.stringify(details)]
  );
}

export function getDatabasePool() {
  return getPool();
}
