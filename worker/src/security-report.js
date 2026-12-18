// Reports refused requests to auth-worker's Security tab (contract:
// auth-worker/README.md). Fire-and-forget; never throws; never sends tokens,
// PINs or bodies. Skipped entirely if AUTH_SERVICE_KEY isn't set.

const flood = new Map();
const WINDOW_MS = 60_000;

function nextCount(key, now = Date.now()) {
  const e = flood.get(key);
  if (!e || now - e.start >= WINDOW_MS) {
    flood.set(key, { count: 1, start: now });
    return e ? e.count : 1;
  }
  e.count += 1;
  return null;
}

export async function reportRefusal(env, { request, route, outcome, username, detail }) {
  try {
    if (!outcome || !env.AUTH_SERVICE_KEY) return;
    const ip = request.headers.get("CF-Connecting-IP") || null;
    const count = nextCount(`${ip || "?"}|${outcome}|${route.replace(/\/[0-9a-f-]{36}/g, "/:id")}`);
    if (count === null) return;
    const event = {
      outcome, route, method: request.method, username: username || undefined, ip, count,
      country: request.cf?.country || null, city: request.cf?.city || null, org: request.cf?.asOrganization || null,
      ua: (request.headers.get("User-Agent") || "").slice(0, 200),
      detail: detail ? String(detail).slice(0, 150) : undefined,
    };
    await env.AUTH_WORKER.fetch(`${env.AUTH_WORKER_URL}/auth/security/report`, {
      method: "POST",
      headers: { "X-Auth-Service-Key": env.AUTH_SERVICE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ events: [event] }),
    });
  } catch {
    // best effort only
  }
}
