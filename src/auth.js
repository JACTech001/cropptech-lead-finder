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
  if (!cookie) {
    console.warn("[Auth/Session] No browser cookie header reached the session endpoint.");
    return null;
  }
  const response = await fetch(new URL("get-session", AUTH_BASE_URL.endsWith("/") ? AUTH_BASE_URL : AUTH_BASE_URL + "/"), {
    method: "GET",
    headers: { cookie, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000)
  });
  console.info("[Auth/Session] Neon Auth get-session status:", response.status);
  if (response.status === 401 || response.status === 403) {
    console.warn("[Auth/Session] Neon Auth rejected the browser session cookie.");
    return null;
  }
  if (!response.ok) throw new Error("Authentication service could not validate this session.");

  const payload = await response.json();
  // Neon Auth's managed REST API wraps successful responses in { data: ... }.
  // Keep compatibility with plain Better Auth responses, which return the
  // session object directly.
  const sessionData = payload?.data && typeof payload.data === "object"
    ? payload.data
    : payload;
  const validPayload = Boolean(sessionData?.user?.id && sessionData?.session);
  console.info("[Auth/Session] Session payload validation:", validPayload ? "valid" : "missing user/session");
  if (!validPayload) return null;
  return sessionData;
}

export async function getUserAccess(userId) {
  const result = await getPool().query(
    "SELECT user_id, role, lead_access, career_access, active FROM public.app_user_access WHERE user_id = $1 LIMIT 1",
    [userId]
  );
  const access = result.rows[0] || null;
  console.info("[Auth/Session] Workspace access lookup:", access ? `found; active=${access.active === true}` : "no matching access row");
  return access;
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
  if (access.role === "owner") return true;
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
