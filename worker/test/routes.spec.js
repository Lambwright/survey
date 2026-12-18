import { describe, it, expect, beforeEach } from "vitest";
import { handle } from "../src/index.js";
import { memStore, memBucket, fakeAuth } from "./memstore.js";
import { purgeDue } from "../src/purge.js";

const ORIGIN = "https://lambwright.github.io";
let env, store, waits;
const exec = { waitUntil: p => waits.push(p) };

beforeEach(() => {
  store = memStore();
  waits = [];
  env = { AUTH_WORKER: fakeAuth(), AUTH_WORKER_URL: "https://auth.test", ALLOWED_ORIGIN: ORIGIN, APP_URL: "https://app.test/survey/", PIN_PEPPER: "test-pepper", AUTH_SERVICE_KEY: "k", PHOTOS: memBucket(), PHOTO_RETENTION_DAYS: "90" };
});

async function call(method, path, { as, body, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (as) h.Authorization = `Bearer ${as}`;
  if (body !== undefined) h["Content-Type"] = "application/json";
  const res = await handle(new Request(`https://w.test${path}`, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) }), env, exec, store);
  await Promise.all(waits.splice(0));
  const ct = res.headers.get("Content-Type") || "";
  return { status: res.status, res, body: ct.includes("json") ? await res.json() : null };
}

const ID = "11111111-2222-3333-4444-555555555555";
// Always ahead of today, so link expiry (deadline + 7 days) never depends on when the tests run.
const dayFromNow = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const DEADLINE = dayFromNow(10);
const job = (extra = {}) => ({ id: ID, sro: "S10001", storeNo: "0001", deadlineDate: DEADLINE, boxes: [], reviewNotes: "", fixList: "", ...extra });

async function setup() {
  expect((await call("POST", "/r/surveys", { as: "ben", body: job() })).status).toBe(201);
  const link = await call("POST", `/r/surveys/${ID}/links`, { as: "ben", body: { label: "Dave" } });
  expect(link.status).toBe(201);
  const token = link.body.url.split("#/i/")[1];
  return { link: link.body, inst: { "X-Survey-Link": token, "X-Survey-Pin": link.body.pin } };
}
const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const meta = m => encodeURIComponent(JSON.stringify({ boxId: "b1", shot: "door-1", seq: 0, caption: "c", ...m }));

describe("Ben's side", () => {
  it("health needs no auth; /r needs a SURVEY role", async () => {
    expect((await call("GET", "/health")).body.ok).toBe(true);
    expect((await call("GET", "/r/surveys")).status).toBe(401);
    expect((await call("GET", "/r/surveys", { as: "bogus" })).status).toBe(401);
    const r = await call("GET", "/r/surveys", { as: "nobody" });
    expect(r.status).toBe(403);
    expect(env.AUTH_WORKER.reports.at(-1).events[0]).toMatchObject({ outcome: "forbidden", username: "nobody" });
    expect((await call("GET", "/r/me", { as: "rev" })).body.user.role).toBe("reviewer");
  });

  it("creates, reads, saves with version check", async () => {
    await call("POST", "/r/surveys", { as: "ben", body: job() });
    expect((await call("POST", "/r/surveys", { as: "ben", body: job() })).status).toBe(409);
    const g = await call("GET", `/r/surveys/${ID}`, { as: "rev" });
    expect(g.body).toMatchObject({ version: 1, status: "draft", doc: { sro: "S10001" } });
    expect((await call("PUT", `/r/surveys/${ID}`, { as: "rev", body: { baseVersion: 1, doc: job({ city: "Testville" }) } })).body.version).toBe(2);
    const stale = await call("PUT", `/r/surveys/${ID}`, { as: "rev", body: { baseVersion: 1, doc: job() } });
    expect(stale.status).toBe(409);
    expect(stale.body.current.version).toBe(2);
    expect((await call("PUT", `/r/surveys/${ID}`, { as: "rev", body: { baseVersion: 2, doc: job({ id: "other-id-123" }) } })).status).toBe(400);
  });

  it("approval makes it read-only; only admin reopens", async () => {
    await call("POST", "/r/surveys", { as: "ben", body: job() });
    expect((await call("POST", `/r/surveys/${ID}/status`, { as: "rev", body: { to: "approved" } })).body.status).toBe("approved");
    expect((await call("PUT", `/r/surveys/${ID}`, { as: "rev", body: { baseVersion: 2, doc: job() } })).status).toBe(423);
    expect((await call("POST", `/r/surveys/${ID}/links`, { as: "rev", body: {} })).status).toBe(423);
    expect((await call("POST", `/r/surveys/${ID}/status`, { as: "rev", body: { to: "changes" } })).status).toBe(409);
    expect((await call("POST", `/r/surveys/${ID}/status`, { as: "ben", body: { to: "changes" } })).body.status).toBe("changes");
    expect((await call("POST", `/r/surveys/${ID}/status`, { as: "ben", body: { to: "draft" } })).status).toBe(400);
  });

  it("stores only hashes of the link token and PIN", async () => {
    const { link } = await setup();
    const row = store._.links.get(link.id);
    expect(link.url).toMatch(/^https:\/\/app\.test\/survey\/#\/i\/[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(row)).not.toContain(link.pin);
    expect(JSON.stringify(row)).not.toContain(link.url.split("#/i/")[1]);
    expect(row.expires_at).toBe(`${new Date(Date.parse(DEADLINE) + 7 * 86_400_000).toISOString().slice(0, 10)}T23:59:59.000Z`);
    const g = await call("GET", `/r/surveys/${ID}`, { as: "ben" });
    expect(g.body.links[0]).toMatchObject({ label: "Dave", state: "ok" });
    expect(g.body.links[0].pin_hash).toBeUndefined();
  });
});

describe("installer side", () => {
  it("needs link and PIN; locks after 5 wrong PINs", async () => {
    const { inst } = await setup();
    expect((await call("GET", "/i/survey")).status).toBe(401);
    expect((await call("GET", "/i/survey", { headers: { ...inst, "X-Survey-Link": "nope" } })).status).toBe(404);
    expect((await call("GET", "/i/survey", { headers: inst })).body.doc.sro).toBe("S10001");
    const wrong = { ...inst, "X-Survey-Pin": inst["X-Survey-Pin"] === "000000" ? "111111" : "000000" };
    for (let left = 4; left >= 1; left--) {
      const r = await call("GET", "/i/survey", { headers: wrong });
      expect(r.status).toBe(401);
      expect(r.body.attemptsLeft).toBe(left);
    }
    expect((await call("GET", "/i/survey", { headers: wrong })).status).toBe(423);
    expect((await call("GET", "/i/survey", { headers: inst })).status).toBe(423); // right PIN too late
    expect(store._.events.some(e => e.action === "link_locked")).toBe(true);
  });

  it("a burst of guesses can't get past the lock", async () => {
    const { inst } = await setup();
    const right = inst["X-Survey-Pin"];
    // Hold every lookup until all have read the link as unlocked, then let them race.
    const find = store.findLinkByTokenHash;
    let open, seen = 0;
    const gate = new Promise(r => (open = r));
    store.findLinkByTokenHash = async h => { const l = await find(h); if (++seen === 21) open(); await gate; return l; };
    // The right guess arrives last: hold its claim until the wrong ones are counted.
    const claim = store.claimLinkUse;
    store.claimLinkUse = async (...a) => { await new Promise(r => setTimeout(r, 50)); return claim(...a); };
    const pins = Array.from({ length: 21 }, (_, i) => String(i).padStart(6, "0")).filter(p => p !== right).slice(0, 20);
    const res = await Promise.all([...pins, right].map(p => call("GET", "/i/survey", { headers: { ...inst, "X-Survey-Pin": p } })));
    expect(res.at(-1).status).toBe(423);
    expect(res.some(r => r.status === 200)).toBe(false);
  });

  it("never sends Ben's review notes to the installer, and keeps them on save", async () => {
    const { inst } = await setup();
    await call("PUT", `/r/surveys/${ID}`, { as: "ben", body: { baseVersion: 1, doc: job({ reviewNotes: "private", fixList: "redo door 1" }) } });
    const g = await call("GET", "/i/survey", { headers: inst });
    expect(g.body.doc.fixList).toBe("redo door 1");
    expect(JSON.stringify(g.body)).not.toContain("private");
    expect((await call("PUT", "/i/survey", { headers: inst, body: { baseVersion: 2, doc: g.body.doc } })).status).toBe(200);
    expect((await call("GET", `/r/surveys/${ID}`, { as: "ben" })).body.doc.reviewNotes).toBe("private");
  });

  it("a right PIN resets the failure count", async () => {
    const { inst, link } = await setup();
    await call("GET", "/i/survey", { headers: { ...inst, "X-Survey-Pin": "abc" } });
    expect(store._.links.get(link.id).failed_pins).toBe(1);
    await call("GET", "/i/survey", { headers: inst });
    expect(store._.links.get(link.id).failed_pins).toBe(0);
  });

  it("revoked and expired links are refused", async () => {
    const { inst, link } = await setup();
    store._.links.get(link.id).expires_at = "2020-01-01T00:00:00Z";
    expect((await call("GET", "/i/survey", { headers: inst })).body.error).toBe("link_expired");
    store._.links.get(link.id).expires_at = "2099-01-01T00:00:00Z";
    expect((await call("POST", `/r/surveys/${ID}/links/${link.id}/revoke`, { as: "rev" })).status).toBe(200);
    expect((await call("GET", "/i/survey", { headers: inst })).body.error).toBe("link_revoked");
  });

  it("saves can't touch Ben's review notes; submit, then read-only", async () => {
    const { inst } = await setup();
    await call("PUT", `/r/surveys/${ID}`, { as: "ben", body: { baseVersion: 1, doc: job({ fixList: "Re-shoot door 2" }) } });
    const s = await call("PUT", "/i/survey", { headers: inst, body: { baseVersion: 2, doc: job({ fixList: "", reviewNotes: "hacked", city: "Testville" }) } });
    expect(s.body.version).toBe(3);
    expect(store._.surveys.get(ID).doc).toMatchObject({ fixList: "Re-shoot door 2", reviewNotes: "", city: "Testville" });
    expect((await call("PUT", "/i/survey", { headers: inst, body: { baseVersion: 2, doc: job() } })).status).toBe(409);
    expect((await call("POST", "/i/survey/submit", { headers: inst })).body.status).toBe("submitted");
    expect((await call("PUT", "/i/survey", { headers: inst, body: { baseVersion: 4, doc: job() } })).status).toBe(423);
    expect((await call("GET", "/i/survey", { headers: inst })).body.readOnly).toBe(true);
    expect((await call("POST", "/i/survey/submit", { headers: inst })).status).toBe(409);
  });

  it("uploads, reads and deletes photos within its own survey only", async () => {
    const { inst } = await setup();
    const P = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const up = (h, extra = {}) => call("PUT", `/i/photos/${P}`, { headers: { ...h, "Content-Type": "image/jpeg", "X-Photo-Meta": meta(), ...extra }, raw: jpeg() });
    expect((await up(inst)).status).toBe(200);
    expect((await up(inst)).status).toBe(200); // retry from the queue is fine
    expect(env.PHOTOS.objs.has(`s/${ID}/${P}.jpg`)).toBe(true);
    expect((await up(inst, { "Content-Type": "image/png" })).status).toBe(415);
    expect((await up(inst, { "X-Photo-Meta": "junk" })).status).toBe(400);
    expect((await call("PUT", `/i/photos/${P}`, { headers: { ...inst, "Content-Type": "image/jpeg", "X-Photo-Meta": meta() }, raw: new Uint8Array([1, 2, 3]) })).status).toBe(415);

    const got = await call("GET", `/i/photos/${P}`, { headers: inst });
    expect(got.status).toBe(200);
    expect(got.res.headers.get("Content-Type")).toBe("image/jpeg");
    expect((await call("GET", `/r/photos/${P}`, { as: "rev" })).status).toBe(200);

    // A second survey's link can't see or overwrite this photo.
    const ID2 = "99999999-2222-3333-4444-555555555555";
    await call("POST", "/r/surveys", { as: "ben", body: job({ id: ID2 }) });
    const l2 = (await call("POST", `/r/surveys/${ID2}/links`, { as: "ben", body: {} })).body;
    const inst2 = { "X-Survey-Link": l2.url.split("#/i/")[1], "X-Survey-Pin": l2.pin };
    expect((await call("GET", `/i/photos/${P}`, { headers: inst2 })).status).toBe(404);
    expect((await up(inst2)).status).toBe(409);
    expect((await call("DELETE", `/i/photos/${P}`, { headers: inst2 })).status).toBe(404);

    expect((await call("DELETE", `/i/photos/${P}`, { headers: inst })).status).toBe(200);
    expect(env.PHOTOS.objs.size).toBe(0);
  });
});

describe("delete survey", () => {
  it("admin only; removes links, photo rows and R2 objects; keeps an audit event", async () => {
    const { inst } = await setup();
    await call("PUT", "/i/photos/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", { headers: { ...inst, "Content-Type": "image/jpeg", "X-Photo-Meta": meta() }, raw: jpeg() });
    expect((await call("DELETE", `/r/surveys/${ID}`, { as: "rev" })).status).toBe(403);
    const d = await call("DELETE", `/r/surveys/${ID}`, { as: "ben" });
    expect(d.body).toMatchObject({ ok: true, photosDeleted: 1 });
    expect(store._.surveys.size + store._.links.size + store._.photos.size + env.PHOTOS.objs.size).toBe(0);
    expect(store._.events.at(-1)).toMatchObject({ action: "deleted", surveyId: ID });
    expect((await call("GET", "/i/survey", { headers: inst })).status).toBe(404);
    expect((await call("DELETE", `/r/surveys/${ID}`, { as: "ben" })).status).toBe(404);
  });
});

describe("CORS and purge", () => {
  it("only the Pages origin gets CORS", async () => {
    const ok = await call("OPTIONS", "/r/surveys", { headers: { Origin: ORIGIN } });
    expect(ok.res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(ok.res.headers.get("Access-Control-Allow-Headers")).toContain("X-Survey-Pin");
    const bad = await call("GET", "/health", { headers: { Origin: "https://evil.test" } });
    expect(bad.res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("deletes photos 90 days after approval, a couple of surveys at a time", async () => {
    const { inst } = await setup();
    await call("PUT", "/i/photos/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", { headers: { ...inst, "Content-Type": "image/jpeg", "X-Photo-Meta": meta() }, raw: jpeg() });
    await call("POST", `/r/surveys/${ID}/status`, { as: "ben", body: { to: "approved" } });
    expect(await purgeDue(env, store)).toBe(0);
    store._.surveys.get(ID).approved_at = new Date(Date.now() - 91 * 86_400_000).toISOString();
    await call("GET", "/r/surveys", { as: "ben" }); // opening the list triggers it
    expect(env.PHOTOS.objs.size).toBe(0);
    expect(store._.photos.size).toBe(0);
    expect(store._.surveys.get(ID).photos_purged_at).toBeTruthy();
    expect(await purgeDue(env, store)).toBe(0);
  });
});
