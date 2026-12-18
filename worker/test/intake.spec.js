import { describe, it, expect } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { buildContent, cleanResult, readRequest, MAX_BYTES } from "../src/intake.js";
import { handle } from "../src/index.js";
import { memStore, fakeAuth } from "./memstore.js";

const pdf = { name: "SRO.pdf", type: "application/pdf", data: btoa("%PDF-1.7 test") };
const f = (value, sure = true) => ({ value, source: "File 1, header", sure });
const raw = (over = {}) => ({
  documents: [{ file: 1, kind: "sro", summary: "Work order" }],
  fields: { sro: f("S000010001"), kpsRef: f("E000123456"), customer: f("walmart"), storeNo: f("#0001"), address: f("1 Test St"), city: f("Testville"), province: f("ab"),
    kpsContact: f("Pat"), storeContact: f("", false), storeContactPhone: f("", false), deadlineDate: f("2027-01-15") },
  boxes: [{ name: "Dairy Cooler", kpsType: "Dairy Cooler", notes: "", source: "File 1", sure: true }], issues: [], ...over,
});
const reply = (r, stop_reason = "end_turn") => ({ stop_reason, content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(r) }] });
const ctx = (body, env = { ANTHROPIC_API_KEY: "test" }) => ({ env, request: new Request("https://w.test/r/intake/read", { method: "POST", body: JSON.stringify(body) }) });

describe("intake", () => {
  it("numbers every file and keeps each kind in its own block", () => {
    const r = buildContent({ files: [pdf, { name: "plan.png", type: "image/png", data: "aaaa" }, { name: "sheet.xlsx", text: "A1: x" }] });
    expect(r.content.map(c => c.type)).toEqual(["text", "document", "text", "image", "text", "document", "text"]);
    expect(r.content[4].text).toBe("File 3: sheet.xlsx");
  });

  it("refuses nothing, unknown types, fake PDFs and oversized sets", () => {
    expect(buildContent({ files: [] }).error).toBe("no_files");
    expect(buildContent({ files: [{ name: "a.exe", type: "application/x-msdownload", data: "aaaa" }] }).error).toBe("bad_file");
    expect(buildContent({ files: [{ ...pdf, data: btoa("not a pdf") }] }).error).toBe("bad_file");
    expect(buildContent({ files: [{ ...pdf, data: pdf.data.padEnd(MAX_BYTES * 1.35, "A") }] }).error).toBe("too_large");
    expect(buildContent({ files: Array(21).fill(pdf) }).error).toBe("too_many_files");
  });

  it("tidies good values", () => {
    const { fields, issues } = cleanResult(raw(), 1);
    expect(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.value]))).toMatchObject({ sro: "S10001", customer: "Walmart", storeNo: "0001", province: "AB", deadlineDate: "2027-01-15", storeContact: "" });
    expect(issues).toEqual([]);
  });

  it("blanks values that can't be right and says so", () => {
    const r = raw();
    r.fields.deadlineDate = f("2027-02-30");
    r.fields.province = f("TX");
    const out = cleanResult(r, 2);
    expect(out.fields.deadlineDate).toEqual({ value: "", source: "", sure: false });
    expect(out.fields.province.value).toBe("");
    expect(out.issues).toHaveLength(3); // both values, plus file 2 that was never described
  });

  it("returns the cleaned result, and plain messages when reading fails", async () => {
    expect((await (await readRequest(ctx({ files: [pdf] }), async () => reply(raw()))).json()).fields.sro.value).toBe("S10001");
    const err = async ask => { const r = await readRequest(ctx({ files: [pdf] }), ask); return [r.status, (await r.json()).error]; };
    expect(await err(async () => reply(raw(), "refusal"))).toEqual([502, "reader_declined"]);
    expect(await err(async () => reply(raw(), "max_tokens"))).toEqual([502, "reader_incomplete"]);
    const api = status => async () => { throw Anthropic.APIError.generate(status, { error: { message: "x" } }, "x", new Headers()); };
    expect(await err(api(401))).toEqual([503, "reader_key_refused"]);
    expect(await err(api(400))).toEqual([422, "reader_rejected"]);
    expect(await err(api(429))).toEqual([503, "reader_busy"]);
    expect(await err(api(500))).toEqual([502, "reader_failed"]);
    expect((await readRequest(ctx({ files: [pdf] }, {}))).status).toBe(503);
  });

  it("is for signed-in reviewers only", async () => {
    const env = { AUTH_WORKER: fakeAuth(), AUTH_WORKER_URL: "https://auth.test", ANTHROPIC_API_KEY: "" };
    const go = h => handle(new Request("https://w.test/r/intake/read", { method: "POST", headers: h, body: "{}" }), env, { waitUntil() {} }, memStore());
    expect((await go({})).status).toBe(401);
    expect((await go({ Authorization: "Bearer nobody" })).status).toBe(403);
    expect((await go({ "X-Survey-Link": "a", "X-Survey-Pin": "123456" })).status).toBe(401);
    expect((await go({ Authorization: "Bearer rev" })).status).toBe(503); // past the gate; no key set
  });
});
