// HTTP plumbing shared by every route.

const ALLOW_HEADERS = "Authorization, Content-Type, X-Survey-Link, X-Survey-Pin, X-Photo-Meta";

// Only the Pages origin gets CORS. Local dev goes through Vite's proxy, so it
// stays same-origin. Ben's routes also need a bearer token and the installer
// routes a link token + PIN, so CORS is a second fence, not the only one.
export function withCors(res, request, env) {
  const origin = request.headers.get("Origin");
  if (origin && origin === env.ALLOWED_ORIGIN) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Vary", "Origin");
    res.headers.set("Access-Control-Expose-Headers", "X-Refreshed-Token");
  }
  return res;
}

export function preflight(request, env) {
  const res = new Response(null, { status: 204 });
  res.headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.headers.set("Access-Control-Allow-Headers", ALLOW_HEADERS);
  res.headers.set("Access-Control-Max-Age", "600");
  return withCors(res, request, env);
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const fail = (status, error, extra = {}) => json({ error, ...extra }, status);

export const MAX_JSON_BYTES = 1_000_000;

// Reads a JSON body up to MAX_JSON_BYTES. Returns { ok, body } or { ok:false, res }.
export async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_JSON_BYTES) return { ok: false, res: fail(413, "too_large", { limit: MAX_JSON_BYTES }) };
  try {
    return { ok: true, body: JSON.parse(text || "null") };
  } catch {
    return { ok: false, res: fail(400, "bad_json") };
  }
}
