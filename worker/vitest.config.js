import { defineConfig } from "vitest/config";

// Node-environment tests: pure helpers (hashing, link state, sanitising) plus
// route tests that run the real router against an in-memory fake of Neon, R2
// and the AUTH_WORKER binding (test/fakes.js). Nothing here touches the network.
export default defineConfig({
  test: { environment: "node", include: ["test/**/*.spec.js"] },
});
