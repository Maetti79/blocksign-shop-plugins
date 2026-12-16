import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { workflows } from "../plugins/n8n/src/workflows.mjs";

const exec = promisify(execFile);
const packageDir = process.argv[2] ?? "plugins/n8n/workflows";
const image = "n8nio/n8n:2.49.9";
const credential = { id: "blocksignMock001", name: "BlockSign API (Mock)", type: "httpHeaderAuth",
  data: { name: "Authorization", value: "Bearer mock-key" } };
const ids = { upload: "blocksignUpload1", advance: "blocksignAdvance", evidence: "blocksignProof01" };
const documentId = "96587f42-8fde-46a3-a6da-d6731dc3962a";
const deliveryId = "342c35f0-ffc7-4014-be68-2a551be433ac";
const requestId = "77b8c2df-31b7-4ea6-8a7f-d7d3b0557c20";
const email = "test+alias@example.org";
const pdf = Buffer.from("%PDF-1.6\n%%EOF\n");
const methods = [];
let prepares = 0;
let statuses = 0;
let deliveries = 0;
let failedAssertion;

function json(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(value));
}

const server = createServer(async (request, response) => {
  try {
    assert.equal(request.headers.authorization, "Bearer mock-key");
    const { pathname, searchParams } = new URL(request.url, "http://localhost");
    const method = request.method;
    methods.push(method + " " + pathname);
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    if (method === "POST" && ["/api/v1/documents", "/api/upload-document"].includes(pathname)) {
      assert.match(request.headers["content-type"], /^multipart\/form-data; boundary=/);
      assert.match(body, /name="file"; filename="document.pdf"/);
      assert.ok(body.includes(pdf.toString()));
      if (pathname === "/api/v1/documents") json(response, 202, { document_id: documentId });
      else json(response, 202, { uuid: deliveryId });
      return;
    }
    const signature = (signed = false) => ({
      request_id: requestId, document_id: documentId, signature_level: "fes", sent_at: signed ? "2026-11-30" : null,
      completed: signed, signers: [{ email, signed_at: signed ? "2026-11-30" : null }],
    });
    const path = "/api/v1/signature-requests";
    if (method === "POST" && pathname === path) {
      assert.deepEqual(JSON.parse(body), { document_id: documentId, signer_email: email, signer_firstname: "Jörg", signer_lastname: "Ng", signature_level: "fes", page: 2, x: 25, y: 30 });
      if (prepares++ === 0) json(response, 409, { error: "Still processing" });
      else json(response, 201, signature());
      return;
    }
    if (method === "POST" && pathname === path + "/" + requestId + "/send") {
      assert.equal(body, "");
      // The send endpoint returns a compact acknowledgement. Identity fields are
      // confirmed by the following status request, not repeated in this response.
      json(response, 200, { sent_at: "2026-11-30" });
      return;
    }
    if (method === "GET" && pathname === path + "/" + requestId) {
      json(response, 200, signature(statuses++ > 0));
      return;
    }
    if (method === "POST" && pathname === "/api/invite-for-sign") {
      assert.deepEqual(JSON.parse(body), { uuid: deliveryId, email, type: "pod", signature_level: "qes", firstname: "Jörg", lastname: "Ng" });
      json(response, 200, { uuid: deliveryId, email, success: "invitation email sent" });
      return;
    }
    if (method === "GET" && pathname === "/api/documents/signed_status") {
      assert.equal(searchParams.get("uuid"), deliveryId);
      assert.equal(searchParams.get("email"), email);
      if (deliveries++ === 0) json(response, 404, { error: "Document is Not Signed." });
      else json(response, 200, { success: "Document is signed" });
      return;
    }
    if (method === "GET" && pathname === path + "/" + requestId + "/audit-trail") {
      json(response, 200, { request_id: requestId, signatures: [] });
      return;
    }
    if (method === "GET" && [path + "/" + requestId + "/document", "/api/download-document"].includes(pathname)) {
      if (pathname === "/api/download-document") assert.equal(searchParams.get("uuid"), deliveryId);
      response.writeHead(200, { "Content-Type": "application/pdf" });
      response.end(pdf);
      return;
    }
    assert.fail("Unexpected HTTP request " + method + " " + pathname);
  } catch (error) {
    failedAssertion = error;
    json(response, 500, { error: "Failed test assertion" });
  }
});

function parent(level) {
  const delivery = level === "pod";
  const nodes = [];
  const connections = {};
  const add = (name, type, typeVersion, parameters) => {
    const previous = nodes.at(-1);
    if (previous) connections[previous.name] = { main: [[{ node: name, type: "main", index: 0 }]] };
    nodes.push({ id: randomUUID(), name, type: "n8n-nodes-base." + type, typeVersion, position: [nodes.length * 200, 0], parameters });
  };
  const code = (name, jsCode) => add(name, "code", 2, { jsCode });
  const call = (name, child) => add(name, "executeWorkflow", 1.3, {
    source: "database", workflowId: { __rl: true, mode: "id", value: ids[child] },
    options: { waitForSubWorkflow: true },
  });

  add("Manual", "manualTrigger", 1, {});
  const fields = { document_type: delivery ? "pod" : "signature", level: delivery ? "qes" : level, email, signer_firstname: " Jörg ", signer_lastname: "Ng", page: 2, x: 25, y: 30, reference: "Auftrag-1" };
  code("Fixture", `return [{ json: ${JSON.stringify(fields)}, binary: { file: {
    data: "${pdf.toString("base64")}", fileName: "fixture.pdf", mimeType: "application/pdf"
  } } }];`);
  call("Upload", "upload");
  if (!delivery) call("Draft conflict", "advance");
  call("Prepare or invite", "advance");
  if (!delivery) call("Send", "advance");
  call("Pending proof", "evidence");
  call("Completed", "advance");
  call("Signed PDF", "evidence");
  code("Check binary", `const item = $input.first();
    if (item.json.status !== "completed" || item.json.state.reference !== "Auftrag-1"
      || item.binary?.file?.fileName !== "${delivery ? deliveryId + ".delivery" : requestId}.pdf"
      || (await this.helpers.getBinaryDataBuffer(0, "file")).toString("base64") !== "${pdf.toString("base64")}") {
      throw new Error("Missing file or state");
    }
    if ($("Pending proof").first().json.status !== "pending") throw new Error("Expected pending status");
    return [{ json: { state: item.json.state, artifact: "audit" } }];`);
  if (!delivery) {
    call("Audit", "evidence");
    code("Check audit log", `if ($input.first().json.audit?.request_id !== "${requestId}") throw new Error("Wrong audit log");
      return [{ json: { ok: true } }];`);
  }
  return { id: delivery ? "blocksignSmoke02" : "blocksignSmoke01", name: "Mock " + level, nodes, connections, active: false, settings: { executionOrder: "v1" } };
}

server.listen(0, "127.0.0.1");
await once(server, "listening");
const local = "http://127.0.0.1:" + server.address().port;
const temp = await mkdtemp(join(tmpdir(), "blocksign-n8n-"));
try {
  const source = join(temp, "workflows");
  await mkdir(source);
  const remoteIds = [ids.upload, ids.advance, ids.evidence];
  for (const [index, [filename, expected]] of Object.entries(workflows).entries()) {
    const exported = await readFile(join(packageDir, filename), "utf8");
    assert.deepEqual(JSON.parse(exported), expected, filename + " must match the source generator");
    const fixture = JSON.parse(exported.replaceAll("https://blocksign.io", local));
    fixture.id = remoteIds[index];
    for (const node of fixture.nodes) {
      if (node.type === "n8n-nodes-base.httpRequest") {
        assert.equal(node.credentials, undefined);
        node.credentials = { httpHeaderAuth: { id: credential.id, name: credential.name } };
      }
    }
    await writeFile(join(source, filename), JSON.stringify(fixture));
  }
  await writeFile(join(temp, "credentials.json"), JSON.stringify([credential]));
  const parents = [parent("fes"), parent("pod")];
  for (const workflow of parents) await writeFile(join(source, workflow.id + ".json"), JSON.stringify(workflow));

  const cli = async (...args) => {
    const dockerArgs = [
      "run", "--rm", "--network", "host", "--user", process.getuid() + ":" + process.getgid(),
      "-v", temp + ":/fixtures", "-e", "N8N_USER_FOLDER=/fixtures", "-e", "N8N_ENCRYPTION_KEY=blocksign-test-only",
      "-e", "N8N_DIAGNOSTICS_ENABLED=false", "-e", "N8N_VERSION_NOTIFICATIONS_ENABLED=false",
      // The isolated CLI has no running n8n server to process the publication outbox.
      "-e", "N8N_USE_WORKFLOW_PUBLICATION_SERVICE=false",
      image, ...args,
    ];
    try {
      return (await exec("docker", dockerArgs, { maxBuffer: 8 * 1024 * 1024 })).stdout;
    } catch (error) {
      if (failedAssertion) throw failedAssertion;
      throw new Error(`n8n ${args[0]} fehlgeschlagen\n${error.stdout ?? ""}\n${error.stderr ?? ""}`);
    }
  };
  await cli("import:credentials", "--input=/fixtures/credentials.json");
  await cli("import:workflow", "--separate", "--input=/fixtures/workflows");
  for (const id of remoteIds) {
    const output = await cli("publish:workflow", "--id=" + id);
    assert.match(output, /Restart n8n to apply this change/, output);
  }
  for (const workflow of parents) {
    const output = await cli("execute", "--id=" + workflow.id);
    assert.match(output, /Execution was successful/);
  }
  if (failedAssertion) throw failedAssertion;
  assert.equal(methods.filter((method) => method === "POST /api/v1/documents").length, 1);
  assert.equal(methods.filter((method) => method === "POST /api/upload-document").length, 1);
  assert.equal(methods.filter((method) => method === "POST /api/invite-for-sign").length, 1);
  assert.equal(methods.filter((method) => method.endsWith("/send")).length, 1);
  assert.equal(methods.filter((method) => method.endsWith("/audit-trail")).length, 1);
  assert.equal(methods.filter((method) => method.endsWith("/document") || method.endsWith("/api/download-document")).length, 2);
  console.log("PASS n8n 2.49.9 import, credentials, FES, delivery proof, PDF and audit trail with mocked BlockSign API");
} finally {
  server.close();
  await rm(temp, { recursive: true, force: true });
}
