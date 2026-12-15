import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";

const root = path.resolve(process.argv[2] || "build/blocksign-node-red");
const require = createRequire(import.meta.url);
const workflow = require(path.join(root, "lib/workflow.js"));
const manifest = require(path.join(root, "package.json"));

const requestId = "22222222-2222-4222-8222-222222222222";
const documentId = "11111111-1111-4111-8111-111111111111";
let requests = 0;
const store = { load: async () => undefined, save: async () => undefined };
const request = async () => { requests += 1; return {}; };

await assert.rejects(
  () => workflow.status({
    idempotencyKey: "package-check-0001",
    state: {
      version: 1,
      keyFingerprint: "0".repeat(64),
      phase: "status",
      completed: false,
      requestId,
      documentId,
      email: "victim@example.org",
      placement: { signature_level: "aes", page: 1, x: 50, y: 50 },
    },
  }, store, request),
  /persisted BlockSign state/i,
);

assert.equal(manifest.version, "0.2.0");
assert.equal(requests, 0);
console.log(`Node-RED package ${manifest.version}: context assignment regression passed.`);
