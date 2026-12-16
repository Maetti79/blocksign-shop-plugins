"use strict";

const { createHash } = require("node:crypto");
const { createClient } = require("../lib/client");
const workflow = require("../lib/workflow");
const locks = new Map();

async function runLocked(key, action) {
  const previous = locks.get(key) || Promise.resolve();
  const current = previous.catch(() => undefined).then(action);
  locks.set(key, current);
  try {
    return await current;
  } finally {
    if (locks.get(key) === current) locks.delete(key);
  }
}

function contextKey(configId, key) {
  return `blocksign_${configId}_${createHash("sha256").update(key).digest("hex").slice(0, 32)}`;
}

function contextStore(node, configNode) {
  const flow = node.context().flow;
  const storeName = configNode.contextStore || undefined;
  return {
    load: async key => storeName ? flow.get(contextKey(configNode.id, key), storeName) : flow.get(contextKey(configNode.id, key)),
    save: async (key, value) => new Promise((resolve, reject) => {
      const callback = error => error ? reject(error) : resolve();
      if (storeName) flow.set(contextKey(configNode.id, key), value, storeName, callback);
      else flow.set(contextKey(configNode.id, key), value, callback);
    }),
  };
}

function inputOf(msg, config) {
  const supplied = msg.blocksign && typeof msg.blocksign === "object" ? msg.blocksign : {};
  return {
    ...supplied,
    idempotencyKey: supplied.idempotencyKey,
    email: supplied.email || config.email,
    // A name configured for one fixed address must never follow an email override.
    signer_firstname: supplied.signer_firstname ?? (!supplied.email || supplied.email === config.email ? config.signer_firstname : undefined),
    signer_lastname: supplied.signer_lastname ?? (!supplied.email || supplied.email === config.email ? config.signer_lastname : undefined),
    document_type: supplied.document_type ?? (supplied.level?.toLowerCase() === "pod" ? "pod" : config.document_type || undefined),
    level: supplied.level ?? supplied.signature_level ?? config.level,
    page: supplied.page === undefined ? config.page : supplied.page,
    x: supplied.x === undefined ? config.x : supplied.x,
    y: supplied.y === undefined ? config.y : supplied.y,
    pdf: msg.payload,
  };
}

module.exports = function register(RED) {
  function BlockSignConfig(config) {
    RED.nodes.createNode(this, config);
    this.contextStore = config.contextStore || "";
    this.useConnect = config.useConnect === true;
  }
  RED.nodes.registerType("blocksign-config", BlockSignConfig, {
    credentials: { apiKey: { type: "password" } },
  });

  function registerOperation(type, operation) {
    function BlockSignNode(config) {
      RED.nodes.createNode(this, config);
      const node = this;
      const account = RED.nodes.getNode(config.account);
      node.on("input", async (msg, send, done) => {
        send = send || node.send.bind(node);
        try {
          if (!account) throw new Error("Select a BlockSign account.");
          let key = account.credentials?.apiKey;
          if (!key && account.useConnect) {
            // Profile mapping is server-managed. Never take credential paths from a flow or message.
            if (!/^[a-z0-9_-]+$/i.test(account.id)) throw new Error("Invalid configuration node ID.");
            const file = process.env["BLOCKSIGN_CONNECT_FILE_" + account.id];
            if (!file) throw new Error("The operator must configure the Connect profile for this node.");
            const { credentialFor } = await import("../lib/connect.mjs");
            key = credentialFor("node-red", {BLOCKSIGN_CONNECT_FILE: file});
          }
          if (!key) throw new Error("Select a BlockSign account with an API key or Connect profile.");
          const input = inputOf(msg, config);
          const output = await runLocked(`${account.id}:${input.idempotencyKey}`, () =>
            operation(input, contextStore(node, account), createClient(key)));
          msg.blocksign = { ...msg.blocksign, ...output };
          if (output.artifact && output.artifact.kind === "pdf") {
            msg.payload = output.artifact.content;
            msg.filename = output.artifact.filename;
          } else if (output.artifact && output.artifact.kind === "audit") {
            msg.payload = output.artifact.content;
            msg.filename = output.artifact.filename;
          }
          const color = output.status === "completed" ? "green" : output.status === "review_required" ? "red" : "yellow";
          node.status({ fill: color, shape: "dot", text: output.status });
          send(msg);
          if (done) done();
        } catch (error) {
          node.status({ fill: "red", shape: "ring", text: "failed" });
          if (done) done(error); else node.error(error, msg);
        }
      });
    }
    RED.nodes.registerType(type, BlockSignNode);
  }

  registerOperation("blocksign-upload", workflow.upload);
  registerOperation("blocksign-invite", workflow.invite);
  registerOperation("blocksign-status", workflow.status);
  registerOperation("blocksign-evidence", workflow.evidence);
};

module.exports._contextKey = contextKey;
module.exports._runLocked = runLocked;
