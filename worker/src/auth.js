// Ben's side (/r/*): Einbau ID through the AUTH_WORKER service binding (a plain
// fetch to *.workers.dev from a Worker is blocked with error 1042). The role
// comes only from user.appRoles.SURVEY, managed in HELM. Nothing about people
// is stored or hardcoded here.

export const SURVEY_ROLES = ["admin", "reviewer"];

export async function verifyIdentity(request, env) {
  const h = request.headers.get("Authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return { ok: false, status: 401, reason: "No session token was sent.", outcome: "no_token" };
  try {
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Einbau-App": "SURVEY" };
    const ip = request.headers.get("CF-Connecting-IP");
    const ua = request.headers.get("User-Agent");
    if (ip) headers["X-Einbau-Client-IP"] = ip;
    if (ua) headers["X-Einbau-Client-UA"] = ua;
    if (request.cf?.country) headers["X-Einbau-Client-Country"] = request.cf.country;
    const res = await env.AUTH_WORKER.fetch(`${env.AUTH_WORKER_URL}/auth/verify`, { method: "POST", headers, body: "{}" });
    if (!res.ok) return { ok: false, status: 401, reason: `Session rejected (HTTP ${res.status}).`, outcome: "bad_session" };
    const data = await res.json();
    if (!data.valid) return { ok: false, status: 401, reason: "Session is invalid or expired. Please log in again.", outcome: "bad_session" };
    return { ok: true, user: data.user, refreshedToken: data.refreshedToken || null };
  } catch (e) {
    // An outage, not a refusal: no outcome, so it isn't reported as a security event.
    return { ok: false, status: 502, reason: `Couldn't reach auth-worker: ${e.message}` };
  }
}

export function resolveActor(user) {
  const role = user?.appRoles?.SURVEY;
  if (!SURVEY_ROLES.includes(role)) return null;
  const username = String(user?.username || "").toLowerCase();
  return { username, name: user.displayName || username, role };
}

// `roles`: allowed roles; admin always passes. Empty/undefined = any SURVEY role.
export async function requireRole(request, env, roles) {
  const id = await verifyIdentity(request, env);
  if (!id.ok) return id;
  const actor = resolveActor(id.user);
  if (!actor) return { ok: false, status: 403, reason: "You don't have SURVEY access. An admin grants it in HELM.", outcome: "forbidden", user: id.user };
  if (roles?.length && actor.role !== "admin" && !roles.includes(actor.role)) {
    return { ok: false, status: 403, reason: `This needs role: ${roles.join(" or ")}.`, outcome: "forbidden", user: id.user };
  }
  return { ok: true, actor, refreshedToken: id.refreshedToken };
}
