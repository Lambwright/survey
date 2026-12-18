// What the server accepts as a survey document (the app's job object).

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9-]{8,64}$/;

export const isId = s => typeof s === "string" && ID.test(s);

// Returns { ok, doc, meta } or { ok:false, error }. Strips fields the server owns.
export function cleanDoc(input, id) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "doc_must_be_object" };
  if (input.id !== id) return { ok: false, error: "doc_id_mismatch" };
  if (!Array.isArray(input.boxes ?? [])) return { ok: false, error: "boxes_must_be_array" };
  const { status: _status, updatedAt: _u, ...doc } = input;
  const str = v => (typeof v === "string" ? v.slice(0, 120) : "");
  const meta = {
    sro: str(doc.sro),
    customer: str(doc.customer),
    storeNo: str(doc.storeNo),
    city: str(doc.city),
    deadlineDate: ISO_DATE.test(doc.deadlineDate || "") ? doc.deadlineDate : null,
  };
  return { ok: true, doc, meta };
}

// Shape sent back to either side: the stored doc with the server's status/version.
export function present(row) {
  return { id: row.id, version: row.version, status: row.status, doc: { ...row.doc, id: row.id, status: row.status } };
}

// Photo metadata from the X-Photo-Meta header (URI-encoded JSON).
export function parsePhotoMeta(header) {
  let m;
  try {
    m = JSON.parse(decodeURIComponent(header || ""));
  } catch {
    return null;
  }
  if (!m || typeof m.boxId !== "string" || typeof m.shot !== "string") return null;
  const int = v => (Number.isInteger(v) && v >= 0 && v < 100_000 ? v : null);
  const t = Date.parse(m.takenAt);
  return {
    box_id: m.boxId.slice(0, 64),
    shot: m.shot.slice(0, 64),
    seq: int(m.seq) ?? 0,
    caption: typeof m.caption === "string" ? m.caption.slice(0, 300) : "",
    note: typeof m.note === "string" ? m.note.slice(0, 1000) : "",
    w: int(m.w),
    h: int(m.h),
    taken_at: Number.isFinite(t) ? new Date(t).toISOString() : null,
  };
}
