// Installer access (/i/*): a link token + a 6-digit PIN, scoped to one survey.
// The database holds only sha256(token) and hmac(PIN_PEPPER, id:pin).

import { randomToken, newPin, sha256Hex, pinHash, safeEqual } from "./crypto.js";

export const MAX_PIN_FAILURES = 5;
const DAY = 86_400_000;
export const MAX_LINK_DAYS = 90;

export function linkState(link, now = new Date()) {
  if (!link) return "missing";
  if (link.revoked_at) return "revoked";
  if (link.locked_at || link.failed_pins >= MAX_PIN_FAILURES) return "locked";
  if (new Date(link.expires_at) <= now) return "expired";
  return "ok";
}

// Default expiry: the KPS deadline date + 7 days (end of that day, UTC), or
// 30 days from now when the survey has no deadline yet. Never past 90 days.
export function defaultExpiry(deadlineDate, now = new Date()) {
  let t;
  if (/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate || "")) t = Date.parse(`${deadlineDate}T23:59:59Z`) + 7 * DAY;
  if (!t || t <= now.getTime()) t = now.getTime() + 30 * DAY;
  return new Date(Math.min(t, now.getTime() + MAX_LINK_DAYS * DAY));
}

export function clampExpiry(requested, now = new Date()) {
  const t = Date.parse(requested);
  if (!Number.isFinite(t) || t <= now.getTime()) return null;
  return new Date(Math.min(t, now.getTime() + MAX_LINK_DAYS * DAY));
}

// Returns the row to insert plus the plaintext token and PIN, which are shown
// to Ben once and never stored.
export async function mintLink(env, { surveyId, label, expiresAt, actor }) {
  const id = crypto.randomUUID();
  const token = randomToken();
  const pin = newPin();
  return {
    token,
    pin,
    row: {
      id,
      survey_id: surveyId,
      token_hash: await sha256Hex(token),
      pin_hash: await pinHash(env.PIN_PEPPER, id, pin),
      label: String(label || "").slice(0, 80),
      created_by: actor,
      expires_at: expiresAt.toISOString(),
    },
  };
}

const REFUSALS = {
  missing: [404, "link_not_found", "This link isn't valid. Ask Ben for a new one."],
  revoked: [410, "link_revoked", "This link was turned off. Ask Ben for a new one."],
  expired: [410, "link_expired", "This link has expired. Ask Ben for a new one."],
  locked: [423, "link_locked", "Too many wrong PINs. The link is locked; ask Ben for a new one."],
};

// Returns { ok, link } or { ok:false, status, error, message, attemptsLeft? }.
export async function checkInstaller(request, env, store, now = new Date()) {
  const token = request.headers.get("X-Survey-Link") || "";
  const pin = request.headers.get("X-Survey-Pin") || "";
  if (!token || !pin) return { ok: false, status: 401, error: "link_and_pin_required", message: "Open your survey link and enter the PIN." };
  if (!env.PIN_PEPPER) return { ok: false, status: 500, error: "server_not_configured", message: "The server is missing a setting. Tell Ben." };

  const link = token.length <= 100 ? await store.findLinkByTokenHash(await sha256Hex(token)) : null;
  const state = linkState(link, now);
  if (state !== "ok") {
    const [status, error, message] = REFUSALS[state];
    return { ok: false, status, error, message, outcome: state === "missing" ? "bad_link" : `link_${state}` };
  }
  const good = /^\d{6}$/.test(pin) && safeEqual(await pinHash(env.PIN_PEPPER, link.id, pin), link.pin_hash);
  if (!good) {
    const failed = await store.recordPinFailure(link.id, MAX_PIN_FAILURES);
    const attemptsLeft = Math.max(0, MAX_PIN_FAILURES - failed);
    if (attemptsLeft === 0) {
      await store.logEvent({ surveyId: link.survey_id, actor: `link:${link.id}`, action: "link_locked", detail: { label: link.label } });
      const [status, error, message] = REFUSALS.locked;
      return { ok: false, status, error, message, outcome: "link_locked" };
    }
    return { ok: false, status: 401, error: "wrong_pin", message: `Wrong PIN. ${attemptsLeft} tries left.`, attemptsLeft, outcome: "wrong_pin" };
  }
  // Claim the link in the same row the wrong guesses count on. In a burst of guesses, all past the
  // check above, the right one still loses if the link locked first.
  if (!(await store.claimLinkUse(link.id, MAX_PIN_FAILURES))) {
    const [status, error, message] = REFUSALS.locked;
    return { ok: false, status, error, message, outcome: "link_locked" };
  }
  return { ok: true, link };
}
