import { describe, it, expect } from "vitest";
import { newPin, randomToken, safeEqual, pinHash, sha256Hex } from "../src/crypto.js";
import { linkState, defaultExpiry, clampExpiry, MAX_PIN_FAILURES } from "../src/links.js";
import { cleanDoc, parsePhotoMeta } from "../src/doc.js";

const NOW = new Date("2026-12-03T18:00:00Z");
const DAY = 86_400_000;

describe("crypto", () => {
  it("makes 6-digit PINs and long url-safe tokens", () => {
    for (let i = 0; i < 200; i++) expect(newPin()).toMatch(/^\d{6}$/);
    const t = randomToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(t);
  });
  it("hashes the PIN per link", async () => {
    const a = await pinHash("pepper", "link-1", "123456");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await pinHash("pepper", "link-2", "123456")).not.toBe(a);
    expect(await pinHash("other", "link-1", "123456")).not.toBe(a);
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("compares safely", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "ab")).toBe(false);
    expect(safeEqual(null, "ab")).toBe(false);
  });
});

describe("links", () => {
  const live = { expires_at: new Date(NOW.getTime() + DAY).toISOString(), failed_pins: 0 };
  it("reports state in priority order", () => {
    expect(linkState(null, NOW)).toBe("missing");
    expect(linkState(live, NOW)).toBe("ok");
    expect(linkState({ ...live, revoked_at: "x", locked_at: "x" }, NOW)).toBe("revoked");
    expect(linkState({ ...live, failed_pins: MAX_PIN_FAILURES }, NOW)).toBe("locked");
    expect(linkState({ ...live, expires_at: NOW.toISOString() }, NOW)).toBe("expired");
  });
  it("defaults expiry to deadline + 7 days, else 30 days, never past 90", () => {
    expect(defaultExpiry("2026-12-10", NOW).toISOString()).toBe("2026-12-17T23:59:59.000Z");
    expect(defaultExpiry("", NOW).getTime()).toBe(NOW.getTime() + 30 * DAY);
    expect(defaultExpiry("2026-11-01", NOW).getTime()).toBe(NOW.getTime() + 30 * DAY);
    expect(defaultExpiry("2027-12-01", NOW).getTime()).toBe(NOW.getTime() + 90 * DAY);
    expect(clampExpiry("2026-12-01", NOW)).toBeNull();
    expect(clampExpiry("garbage", NOW)).toBeNull();
    expect(clampExpiry("2027-06-01", NOW).getTime()).toBe(NOW.getTime() + 90 * DAY);
  });
});

describe("doc", () => {
  it("accepts the app's job object and strips server-owned fields", () => {
    const r = cleanDoc({ id: "job-12345", status: "approved", updatedAt: "x", sro: "S10001", storeNo: "0001", deadlineDate: "2026-12-10", boxes: [] }, "job-12345");
    expect(r.ok).toBe(true);
    expect(r.doc.status).toBeUndefined();
    expect(r.meta).toMatchObject({ sro: "S10001", storeNo: "0001", deadlineDate: "2026-12-10" });
  });
  it("rejects mismatched ids and bad shapes", () => {
    expect(cleanDoc({ id: "a" }, "b").error).toBe("doc_id_mismatch");
    expect(cleanDoc([], "b").error).toBe("doc_must_be_object");
    expect(cleanDoc({ id: "b", boxes: {} }, "b").error).toBe("boxes_must_be_array");
    expect(cleanDoc({ id: "b", deadlineDate: "soon" }, "b").meta.deadlineDate).toBeNull();
  });
  it("parses photo metadata", () => {
    const h = encodeURIComponent(JSON.stringify({ boxId: "b1", shot: "door-1", seq: 2, caption: "Box 1: door", takenAt: "2026-12-03T10:00:00Z" }));
    expect(parsePhotoMeta(h)).toMatchObject({ box_id: "b1", shot: "door-1", seq: 2, taken_at: "2026-12-03T10:00:00.000Z" });
    expect(parsePhotoMeta("%%%")).toBeNull();
    expect(parsePhotoMeta(encodeURIComponent("{}"))).toBeNull();
  });
});
