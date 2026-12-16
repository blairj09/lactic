import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Vercel asks a team member to "authorize" every push to a branch from a fork (outside
// contributors' PRs), before the ignored build step can skip it. Only main and our own
// claude/ branches deploy, so those PRs get no Vercel comment at all.
const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));

test("Vercel deploys main and claude/ branches only", () => {
  assert.deepEqual(config.git.deploymentEnabled, { "**": false, main: true, "claude/**": true });
});
