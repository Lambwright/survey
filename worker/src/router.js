// Small path matcher (HANDOFF pattern). Route options:
//   { roles: [...] }  Ben's side: Einbau ID + appRoles.SURVEY (admin always passes)
//   { installer: true } installer side: link token + PIN
// Handlers get one ctx and return a Response.

import { json, fail } from "./http.js";
import { requireRole } from "./auth.js";
import { checkInstaller } from "./links.js";
import { reportRefusal } from "./security-report.js";

function compile(pattern) {
  const names = [];
  const rx = pattern.replace(/:([A-Za-z]+)/g, (_, n) => (names.push(n), "([^/]+)"));
  return { rx: new RegExp(`^${rx}$`), names };
}

export function makeRouter() {
  const routes = [];
  const add = (method, pattern, opts, handler) => routes.push({ method, ...compile(pattern), opts, handler });

  return {
    get: (p, o, h) => add("GET", p, o, h),
    post: (p, o, h) => add("POST", p, o, h),
    put: (p, o, h) => add("PUT", p, o, h),
    delete: (p, o, h) => add("DELETE", p, o, h),

    async handle(request, env, executionCtx, store) {
      const url = new URL(request.url);
      const matches = routes.filter(r => r.rx.test(url.pathname));
      if (!matches.length) return fail(404, "not_found");
      const route = matches.find(r => r.method === request.method);
      if (!route) return fail(405, "method_not_allowed", { allow: matches.map(m => m.method) });

      const m = url.pathname.match(route.rx);
      const params = {};
      route.names.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
      const ctx = { request, env, executionCtx, url, params, store, auth: null, link: null };
      const refuse = (outcome, username, detail) =>
        executionCtx.waitUntil(reportRefusal(env, { request, route: url.pathname, outcome, username, detail }));

      try {
        if (route.opts.roles) {
          const auth = await requireRole(request, env, route.opts.roles);
          if (!auth.ok) {
            refuse(auth.outcome, auth.user?.username, auth.reason);
            return fail(auth.status, "unauthorized", { reason: auth.reason });
          }
          ctx.auth = auth;
        } else if (route.opts.installer) {
          const chk = await checkInstaller(request, env, store);
          if (!chk.ok) {
            refuse(chk.outcome, null, chk.error);
            return fail(chk.status, chk.error, { message: chk.message, ...(chk.attemptsLeft != null && { attemptsLeft: chk.attemptsLeft }) });
          }
          ctx.link = chk.link;
          executionCtx.waitUntil(store.recordLinkUse(chk.link.id).catch(() => {}));
        }
        const res = await route.handler(ctx);
        if (ctx.auth?.refreshedToken) res.headers.set("X-Refreshed-Token", ctx.auth.refreshedToken);
        return res;
      } catch (e) {
        console.log("route error", url.pathname, e.message);
        return json({ error: "internal_error" }, 500);
      }
    },
  };
}
