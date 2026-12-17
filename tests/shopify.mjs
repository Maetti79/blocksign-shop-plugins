import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import test from "node:test";
import { app } from "../plugins/shopify/src/server.ts";
import { apiVersion } from "../plugins/shopify/src/commerce.ts";

const orderId = "gid://shopify/Order/410";
const draftOrderId = "gid://shopify/Order/411";
const freeOrderId = "gid://shopify/Order/412";
const shipmentOrderId = "gid://shopify/Order/413";
const productId = "gid://shopify/Product/110";
const variantId = "gid://shopify/ProductVariant/120";
const onlyDraftVariant = "gid://shopify/ProductVariant/121";
const customer = "gid://shopify/Customer/210";
const email = "customer@example.test";
const workspaceStatus = async () => ({
  connected: true, organization: { id: 7 }, billing_state: "ready", can_send: true, next_action: "none",
  scopes: ["documents:read", "documents:write", "signatures:read", "signatures:write", "signatures:send"],
});
const secret = "local-only-shopify-fixture-secret";
const shop = "blocksign-fixture.myshopify.com";
const documentId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const requestId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

function proxy(customerId, extras = {}) {
  const parameters = {
    shop, logged_in_customer_id: String(customerId), path_prefix: "/apps/blocksign",
    timestamp: String(Math.floor(Date.now() / 1000)), ...extras,
  };
  const canonical = Object.entries(parameters).map(([key, value]) => key + "=" + value).sort().join("");
  return new URLSearchParams({ ...parameters, signature: createHmac("sha256", secret).update(canonical).digest("hex") });
}

function amount(value) {
  return { shopMoney: { amount: value, currencyCode: "EUR" } };
}

function order(id, variant, price = "25.00") {
  return {
    id, email, customer: { id: customer }, cancelledAt: null, tags: [],
    displayFinancialStatus: "PENDING", totalPriceSet: amount(price), totalOutstandingSet: amount(price), totalRefundedSet: amount("0.00"),
    lineItems: { pageInfo: { hasNextPage: false }, nodes: [{
      id: "gid://shopify/LineItem/" + id.split("/").at(-1),
      quantity: 1, currentQuantity: 1, variant: { id: variant }, product: { id: productId, tags: [] },
    }] },
  };
}

test("Shopify verifies the checkout identity, waits for payment, releases downloads, and signs before draft invoices", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = mkdtempSync(join(tmpdir(), "blocksign-shopify-"));
  const archive = join(root, "archive");
  mkdirSync(archive);
  for (const file of ["agreement.pdf", "download.pdf"]) writeFileSync(join(root, file), "%PDF-local fixture\n%%EOF\n");
  const paidOrder = order(orderId, variantId);
  const manualOrder = order(draftOrderId, onlyDraftVariant);
  const freeOrder = order(freeOrderId, variantId, "0.00");
  const shipmentOrder = order(shipmentOrderId, "gid://shopify/ProductVariant/122");
  shipmentOrder.lineItems.nodes[0].product.tags = ["blocksign-versand"];
  const orders = new Map([[orderId, paidOrder], [draftOrderId, manualOrder], [freeOrderId, freeOrder], [shipmentOrderId, shipmentOrder]]);
  const calls = [];
  let confirmed = true;
  let issuedDraft;
  const api = {
    order: async (id) => orders.get(id) ?? null,
    customerEmail: async () => email,
    customerName: async (id, recipient) => {
      assert.equal(id, customer);
      assert.equal(recipient, email);
      return { signer_firstname: "Jörg", signer_lastname: "Ng" };
    },
    draft: async (job) => {
      assert.equal(job.customer, customer);
      assert.equal(job.variant, onlyDraftVariant);
      assert(job.documents.every((document) => document.completed));
      assert.equal(issuedDraft, undefined);
      issuedDraft = job.id;
      return { id: "gid://shopify/DraftOrder/510", invoiceUrl: "https://" + shop + "/invoices/example" };
    },
    draftOrder: async () => manualOrder.tags.includes("blocksign-pre-" + issuedDraft) ? manualOrder.id : null,
    tagOrder: async (id, add) => {
      assert.equal(id, shipmentOrderId);
      shipmentOrder.tags = add ? ["blocksign-ready"] : [];
    },
  };
  const client = async (method, path, type, body) => {
    calls.push([method, path]);
    if (path === "/api/v1/signature-requests") {
      assert.deepEqual(JSON.parse(body), { document_id: documentId, signer_email: email,
        signer_firstname: "Jörg", signer_lastname: "Ng", page: 1, x: 50, y: 50, signature_level: "aes" });
    }
    if (path === "/api/invite-for-sign") {
      assert.deepEqual(JSON.parse(body), { uuid: documentId, email, type: "pod", signature_level: "qes", firstname: "Jörg", lastname: "Ng" });
    }
    if (path === "/api/v1/documents" || path === "/api/upload-document") {
      return path === "/api/v1/documents" ? { document_id: documentId } : { uuid: documentId };
    }
    if (path === "/api/v1/signature-requests") return { request_id: requestId };
    if (path.endsWith("/send")) return { sent_at: "2026-01-01T00:00:00Z" };
    if (path === "/api/invite-for-sign") return { uuid: documentId, email, success: "invitation email sent" };
    if (path.startsWith("/api/documents/signed_status?")) return { success: confirmed ? "Document is signed" : "Document is not signed" };
    if (path === "/api/download-document?uuid=" + documentId || path.endsWith("/document")) {
      return Buffer.from("%PDF-confirmed Shopify fixture\n%%EOF\n");
    }
    if (path.endsWith("/audit-trail")) return { request_id: requestId, signatures: [{ email }] };
    return { request_id: requestId, document_id: documentId, completed: confirmed, signers: [
      { email, signed_at: "2026-01-01T00:00:00Z" },
    ] };
  };
  const runtime = app({
    shop, workspaceStatus, appSecret: secret, appId: "local", blocksignKey: "local", db: join(root, "state.sqlite"), port: 3000,
    files: root, archive, includeCustomerName: true, rules: [
      { variant: variantId, flow: "after_payment", mode: "download", documents: [{ file: "agreement.pdf" }], download: "download.pdf" },
      { variant: onlyDraftVariant, flow: "before_payment", slug: "private-access", mode: "membership", documents: [{ file: "agreement.pdf" }], download: "download.pdf" },
      { tag: "blocksign-versand", flow: "after_payment", mode: "shipment", documents: [{ file: "agreement.pdf", placement: { document_type: "pod", signature_level: "qes" } }] },
    ],
  }, api, client);
  t.after(async () => {
    runtime.server.close();
    await once(runtime.server, "close");
    runtime.close();
    rmSync(root, { recursive: true, force: true });
  });
  runtime.server.listen(0, "127.0.0.1");
  await once(runtime.server, "listening");
  const origin = "http://127.0.0.1:" + runtime.server.address().port;
  const forBuyer = (path, params = {}, options) => fetch(origin + path + "?" + proxy(210, params), options);
  const webhook = (topic, id, valid = true) => {
    const payload = JSON.stringify({ admin_graphql_api_id: id });
    return fetch(origin + "/webhooks", {
      method: "POST", body: payload, headers: {
        "x-shopify-shop-domain": shop, "x-shopify-topic": topic,
        "x-shopify-hmac-sha256": valid ? createHmac("sha256", secret).update(payload).digest("base64") : "invalid",
      },
    });
  };

  assert.equal((await webhook("orders/create", orderId, false)).status, 401);
  await runtime.tick();
  assert.equal(calls.length, 0);
  assert.equal((await webhook("orders/create", orderId)).status, 204);
  await runtime.tick();
  assert.equal(calls.length, 0, "a pending payment cannot trigger an invitation");
  assert.equal((await forBuyer("/proxy/order/410", { download: "0" })).status, 404);

  paidOrder.displayFinancialStatus = "PAID";
  paidOrder.totalOutstandingSet = amount("0.00");
  assert.equal((await webhook("orders/paid", orderId)).status, 204);
  assert.equal((await webhook("orders/paid", orderId)).status, 204);
  await runtime.tick();
  assert.equal(calls.filter(([, path]) => path.endsWith("/send")).length, 1);
  assert.deepEqual(readdirSync(join(archive, "shopify-410")).sort(), [requestId + ".audit.json", requestId + ".pdf"]);
  assert.match(readFileSync(join(archive, "shopify-410", requestId + ".pdf"), "utf8"), /^%PDF-/);
  const download = await forBuyer("/proxy/order/410", { download: "0" });
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("cache-control"), "private, no-store");
  assert.match(await download.text(), /^%PDF-/);
  assert.equal((await fetch(origin + "/proxy/order/410?" + proxy(211, { download: "0" }))).status, 404);
  const tampered = proxy(211, { download: "0" });
  tampered.set("logged_in_customer_id", "210");
  assert.equal((await fetch(origin + "/proxy/order/410?" + tampered)).status, 403);

  paidOrder.totalRefundedSet = amount("5.00");
  assert.equal((await forBuyer("/proxy/order/410", { download: "0" })).status, 404, "refund blocks access before a webhook arrives");
  assert.equal((await webhook("orders/create", freeOrderId)).status, 204);
  await runtime.tick();
  assert.equal((await forBuyer("/proxy/order/412", { download: "0" })).status, 200);

  manualOrder.displayFinancialStatus = "PAID";
  manualOrder.totalOutstandingSet = amount("0.00");
  assert.equal((await webhook("orders/paid", draftOrderId)).status, 204);
  await runtime.tick();
  assert.equal((await forBuyer("/proxy/order/411", { download: "0" })).status, 404, "standard checkout cannot unlock an unsigned draft-only product");
  assert.match(await (await forBuyer("/proxy/order/411")).text(), /Bestelle nicht erneut/);

  confirmed = false;
  const start = "/proxy/purchase/private-access";
  const form = await (await forBuyer(start)).text();
  const token = form.match(/name="token" value="([a-f0-9]+)"/)?.[1];
  assert(token);
  assert.equal((await forBuyer(start, {}, { method: "POST", body: "token=invalid" })).status, 403);
  assert.equal((await forBuyer(start, {}, { method: "POST", body: "token=" + token, redirect: "manual" })).status, 303);
  await runtime.tick();
  assert.equal(issuedDraft, undefined);
  assert.doesNotMatch(await (await forBuyer(start)).text(), /Zum Shopify-Zahlungslink/);

  t.mock.timers.setTime(Date.now() + 121_000);
  confirmed = true;
  await runtime.tick();
  assert(issuedDraft);
  assert.match(await (await forBuyer(start)).text(), /Zum Shopify-Zahlungslink/);
  manualOrder.tags = ["blocksign-pre-" + issuedDraft];
  assert.equal((await webhook("orders/paid", draftOrderId)).status, 204);
  await runtime.tick();
  assert.equal((await forBuyer("/proxy/order/411", { download: "0" })).status, 200);

  shipmentOrder.displayFinancialStatus = "PAID";
  shipmentOrder.totalOutstandingSet = amount("0.00");
  assert.equal((await webhook("orders/paid", shipmentOrderId)).status, 204);
  await runtime.tick();
  assert.deepEqual(shipmentOrder.tags, ["blocksign-ready"]);
  assert.deepEqual(readdirSync(join(archive, "shopify-413")), [documentId + ".delivery.pdf"]);
  shipmentOrder.displayFinancialStatus = "VOIDED";
  assert.equal((await webhook("orders/updated", shipmentOrderId)).status, 204);
  await runtime.tick();
  assert.deepEqual(shipmentOrder.tags, []);
});

test("Shopify 2026-10 resumes an ambiguous signature send through status without a duplicate invitation", async (t) => {
  assert.equal(apiVersion, "2026-10");
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = mkdtempSync(join(tmpdir(), "blocksign-shopify-retry-"));
  writeFileSync(join(root, "agreement.pdf"), "%PDF-retry fixture\n%%EOF\n");
  const current = order(orderId, variantId);
  current.displayFinancialStatus = "PAID";
  current.totalOutstandingSet = amount("0.00");
  let sends = 0;
  const paths = [];
  const client = async (_method, path) => {
    paths.push(path);
    if (path === "/api/v1/documents") return { document_id: documentId };
    if (path === "/api/v1/signature-requests") return { request_id: requestId };
    if (path.endsWith("/send")) {
      sends++;
      throw new Error("Shopify lost the BlockSign send response");
    }
    if (path === `/api/v1/signature-requests/${requestId}`) {
      return { request_id: requestId, document_id: documentId, completed: true, sent_at: "2026-12-15T00:00:00Z", signers: [{ email, signed_at: "2026-12-15T00:00:01Z" }] };
    }
    assert.fail("Unexpected BlockSign path " + path);
  };
  const runtime = app({
    shop, workspaceStatus, appSecret: secret, appId: "local", blocksignKey: "local", db: join(root, "state.sqlite"), port: 3000,
    files: root, rules: [{ variant: variantId, flow: "after_payment", mode: "shipment", documents: [{ file: "agreement.pdf", placement: { signature_level: "qes" } }] }],
  }, {
    order: async () => current, customerEmail: async () => email,
    draft: async () => assert.fail("No draft expected"), draftOrder: async () => null,
    tagOrder: async (_id, add) => { current.tags = add ? ["blocksign-ready"] : []; },
  }, client);
  t.after(() => { runtime.close(); rmSync(root, { recursive: true, force: true }); });
  const payload = JSON.stringify({ admin_graphql_api_id: orderId });
  runtime.server.listen(0, "127.0.0.1");
  await once(runtime.server, "listening");
  t.after(async () => { runtime.server.close(); await once(runtime.server, "close"); });
  const response = await fetch("http://127.0.0.1:" + runtime.server.address().port + "/webhooks", {
    method: "POST", body: payload, headers: {
      "x-shopify-shop-domain": shop, "x-shopify-topic": "orders/paid",
      "x-shopify-hmac-sha256": createHmac("sha256", secret).update(payload).digest("base64"),
    },
  });
  assert.equal(response.status, 204);
  await runtime.tick();
  await runtime.tick();
  assert.equal(sends, 1);
  t.mock.timers.setTime(Date.now() + 121_000);
  await runtime.tick();
  assert.equal(sends, 1);
  assert.equal(paths.filter((path) => path === `/api/v1/signature-requests/${requestId}`).length, 1);
  assert.deepEqual(current.tags, ["blocksign-ready"]);
});

test("TypeScript workflow supports electronic proof of delivery", async () => {
  const { advance, sha256 } = await import("../packages/typescript/src/blocksign.ts");
  const file = Buffer.from("%PDF-fixture\n%%EOF\n");
  const document = { file: "notice.pdf", hash: sha256(file), placement: { signature_level: "pod", page: 1, x: 50, y: 50 }, phase: "upload", completed: false };
  const phases = [];
  const paths = [];
  await advance(document, email, () => phases.push(document.phase), async () => file, async (method, uri) => {
    paths.push(uri);
    if (uri === "/api/upload-document") return { uuid: documentId };
    if (uri === "/api/invite-for-sign") return { uuid: documentId, email, success: "invitation email sent" };
    return { success: "Document is signed" };
  });
  assert(document.completed);
  assert(phases.includes("delivery_invite_pending_review"));
  assert(paths.at(-1).includes("signed_status?"));

  const uncertain = { file: "notice.pdf", hash: document.hash, placement: document.placement, phase: "upload", completed: false };
  let invitations = 0;
  await assert.rejects(advance(uncertain, email, () => {}, async () => file, async (_method, uri) => {
    if (uri === "/api/upload-document") return { uuid: documentId };
    if (uri === "/api/invite-for-sign") {
      invitations++;
      throw new Error("Delivery invitation response lost");
    }
    assert.fail("Unexpected delivery path " + uri);
  }), /response lost/);
  assert.equal(uncertain.phase, "delivery_invite_pending_review");
  assert.equal(await advance(uncertain, email, () => {}, async () => file, async () => assert.fail("No retry expected")), false);
  assert.equal(invitations, 1);
});

test("server-side setup checks the Shopify store without a mutation",async t=>{
  const {shopify} = await import("../plugins/shopify/src/shopify.ts");
  let myshopifyDomain = shop;
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    assert.equal(init.redirect,"error");
    assert.equal(new URL(url).hostname,shop);
    if (url.endsWith("/access_token")) return Response.json({access_token:"test-only",expires_in:3600});
    assert.match(JSON.parse(init.body).query,/^query BlockSignShop/);
    return Response.json({data:{shop:{myshopifyDomain}}});
  });
  const api = shopify({shop,appId:"app",appSecret:secret});
  await api.verifyShop();
  myshopifyDomain = "other.myshopify.com";
  await assert.rejects(api.verifyShop(),/Unexpected Shopify store/);
});

import { queue } from "../plugins/shopify/src/queue.ts";
import { service } from "../plugins/shopify/src/workflow.ts";
import { loadConfig } from "../plugins/shopify/src/config.ts";
import { downloadTemplate, resolveTemplate } from "../plugins/shopify/src/templates.ts";
import { message } from "../plugins/shopify/src/copies.ts";
import { shopify } from "../plugins/shopify/src/shopify.ts";

const cdn = "https://cdn.shopify.com/s/files/1/0123/4567/8910/files/terms.pdf?v=1";
const original = "%PDF-1.7\nShopify template A\n%%EOF\n";
const signed = "%PDF-1.7\nSigned by customer\n%%EOF\n";
const field = "custom.blocksign_pdf";
const merchant = "store@example.test";
const from = "copy@example.test";
const generic = (n = 1) => ({
  type: "file_reference", reference: {
    __typename: "GenericFile", id: "gid://shopify/GenericFile/" + n, fileStatus: "READY",
    mimeType: "application/pdf", url: cdn,
  },
});
const pdfResponse = (bytes = original) => new Response(bytes, { headers: { "content-type": "application/pdf" } });

test("Shopify PDF selection validates owner, selects the variant before the product and fails closed on broken overrides", async (t) => {
  const product = { id: productId, metafield: generic(2) };
  const productVariant = { id: variantId, metafield: generic(1), product };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(new URL(url).hostname, shop);
    if (url.endsWith("/access_token")) return Response.json({ access_token: "shop-only", expires_in: 3600 });
    const { query, variables } = JSON.parse(init.body);
    assert.equal(init.headers["X-Shopify-Access-Token"], "shop-only");
    assert.equal(variables.key, "blocksign_pdf");
    assert.equal(variables.namespace, "custom");
    assert.match(query, /GenericFile/);
    assert(!query.includes("custom.blocksign_pdf"));
    return Response.json({ data: { productVariant, product } });
  });
  const api = shopify({ shop, appId: "test", appSecret: secret });
  const source = { variant: variantId, product: productId };
  assert.deepEqual(await api.template(source, field), generic(1).reference);
  productVariant.metafield = null;
  assert.deepEqual(await api.template(source, field), generic(2).reference);
  assert.deepEqual(await api.template({ product: productId }, field), generic(2).reference);
  await assert.rejects(api.template({ ...source, product: "gid://shopify/Product/99" }, field), /Unexpected/);
  for (const bad of [ { reference: null }, { type: "url" },
    ...[{ fileStatus: "PROCESSING" }, { mimeType: "image/png" }, { __typename: "Video" }, { id: "123" }]
      .map((change) => ({ reference: { ...generic().reference, ...change } })) ]) {
    productVariant.metafield = { ...generic(), ...bad };
    await assert.rejects(api.template(source, field), /unavailable/);
  }
  product.metafield = null;
  await assert.rejects(api.template({ product: productId }, field), /unavailable/);
  await assert.rejects(resolveTemplate(async () => assert.fail(), {}, field), /no Shopify product/);
});

test("CDN fetch rejects non-Shopify URLs, redirects, incomplete or oversized files and never passes credentials", async (t) => {
  let response;
  const calls = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, cdn);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.deepEqual(options.headers, { Accept: "application/pdf" });
    return response;
  });
  for (const bad of ["http://cdn.shopify.com", "https://cdn.shopify.com.invalid", "https://a@cdn.shopify.com",
    "https://cdn.shopify.com:8080", "https://localhost"]) {
    await assert.rejects(downloadTemplate(cdn.replace("https://cdn.shopify.com", bad)), /Invalid Shopify file URL/);
  }
  assert.equal(calls.mock.callCount(), 0);
  for (response of [pdfResponse("HTML"), pdfResponse("%PDF-1.7"), new Response(original),
    new Response("redirect", { status: 302, headers: { location: cdn } }),
    pdfResponse(new Uint8Array(10 * 1024 * 1024 + 1))]) await assert.rejects(downloadTemplate(cdn));
  response = pdfResponse();
  response.headers.set("content-length", "10485761");
  await assert.rejects(downloadTemplate(cdn));
  response = pdfResponse();
  assert.equal((await downloadTemplate(cdn)).toString(), original);
});

test("Shop-only configuration has no private source directory and rejects ambiguous files or recipients", (t) => {
  const root = mkdtempSync(join(tmpdir(), "blocksign-rules-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const path = join(root, "shop.json");
  const read = (document, copies = [], env = {}) => {
    writeFileSync(path, JSON.stringify({ shop, db: join(root, "db.sqlite"), rules: [
      { flow: "after_payment", mode: "signature", documents: [document], copies },
    ] }));
    return loadConfig({ BLOCKSIGN_SHOPIFY_CONFIG: path, SHOPIFY_CLIENT_ID: "test", SHOPIFY_CLIENT_SECRET: secret,
      BLOCKSIGN_ESIGN_API_KEY: "test", ...env });
  };
  const doc = { metafield: field };
  assert.equal(read(doc).files, undefined);
  assert.equal(read(doc).mail, undefined);
  assert.equal(read(doc, ["merchant"], { BLOCKSIGN_SHOPIFY_COPY_FROM: from, BLOCKSIGN_SHOPIFY_MERCHANT_EMAIL: merchant }).mail.merchant, merchant);
  for (const invalid of [{}, { ...doc, file: "terms.pdf" }, { metafield: cdn }, { file: "terms.pdf" }]) assert.throws(() => read(invalid));
  assert.throws(() => read(doc, ["merchant"]));
  assert.throws(() => read(doc, ["other"]));
  assert.throws(() => read(doc, ["customer"], { BLOCKSIGN_SHOPIFY_COPY_FROM: "me@example.test\nBcc: other@example.test" }));
  assert.throws(() => message(from, email + "\r\nBcc: other@example.test", Buffer.from(signed)));
  const mime = message(from, email, Buffer.from(signed));
  assert(mime.includes("To: " + email + "\r\n"));
  assert(mime.includes(Buffer.from(signed).toString("base64")));
});

function scenario(t, copies, options = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const root = mkdtempSync(join(tmpdir(), "blocksign-snapshot-"));
  const path = join(root, "orders.sqlite");
  let db = queue(path);
  const current = order(orderId, variantId, options.free ? "0.00" : "25.00");
  const sent = [], paths = [], uploads = [];
  let resolveCount = 0, downloads = 0;
  let completed = false, signer = email;
  const api = {
    order: async () => current, customerEmail: async () => email,
    template: async (source, key) => {
      assert.equal(source.variant, variantId);
      assert.equal(key, field);
      resolveCount++;
      return generic().reference;
    },
    draft: async () => ({ id: "gid://shopify/DraftOrder/9", invoiceUrl: "https://" + shop + "/invoices/test" }),
    draftOrder: async () => current.tags.some((tag) => tag.startsWith("blocksign-pre-")) ? current.id : null,
  };
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, cdn);
    return pdfResponse(++downloads === 1 ? original : "%PDF-changed\n%%EOF");
  });
  const blocksign = async (_method, endpoint, _type, body) => {
    paths.push(endpoint);
    if (endpoint === "/api/v1/documents") {
      uploads.push(Buffer.from(body).toString());
      return { document_id: documentId };
    }
    if (endpoint === "/api/v1/signature-requests") {
      const prepared = JSON.parse(body);
      assert.equal(prepared.document_id, documentId);
      assert.equal(prepared.signer_email, email);
      return { request_id: requestId };
    }
    if (endpoint.endsWith("/send")) return { sent_at: "2026-01-01" };
    if (endpoint.endsWith("/document")) return Buffer.from(signed);
    return { request_id: requestId, document_id: documentId, completed, signers: [{ email: signer, signed_at: "2026-01-02" }] };
  };
  const rule = { variant: variantId, mode: "signature", flow: options.draft ? "before_payment" : "after_payment",
    slug: options.draft ? "join" : undefined, copies, documents: [{ metafield: field }] };
  const config = { shop, workspaceStatus, rules: [rule], mail: { from, merchant: options.merchant || merchant } };
  const workflow = () => service(config, db, api, blocksign, async (sender, to, pdf) => {
    sent.push([sender, to, pdf.toString()]);
    if (options.fail && to === email) throw new Error("Ambiguous mail response.");
  });
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  return {
    current, sent, paths, uploads, api, rule, config,
    event() { db.event(orderId); }, job(id = orderId) { return db.load(id); },
    restart() { db.close(); db = queue(path); },
    read(hash) { return db.template(orderId, hash); },
    counts() { return [resolveCount, downloads]; },
    pay() { current.displayFinancialStatus = "PAID"; current.totalOutstandingSet = amount("0.00"); db.event(orderId); },
    sign(who = email) { completed = true; signer = who; },
    draft() { return workflow().startDraft(customer, rule); },
    async tick(ms = 0) { t.mock.timers.setTime(Date.now() + ms); await workflow().tick(); },
  };
}

test("A Shopify template is frozen before payment and uploaded once after restart. Only verified signed bytes are mailed", async (t) => {
  const s = scenario(t, ["customer", "merchant"]);
  s.event();
  await s.tick();
  const doc = s.job().documents[0];
  assert.equal(s.read(doc.hash).toString(), original);
  assert(!JSON.stringify(s.job()).includes(cdn));
  assert.equal(s.paths.length, 0);
  s.restart();
  s.pay();
  s.event();
  await s.tick();
  assert.equal(s.uploads.length, 1);
  assert(s.uploads[0].includes(original));
  assert.throws(() => s.read(doc.hash));
  assert.deepEqual(s.sent, []);
  s.sign("wrong@example.test");
  await s.tick(121000);
  assert.equal(s.job().phase, "waiting");
  assert.deepEqual(s.sent, []);
  s.sign();
  await s.tick(121000);
  assert.equal(s.job().phase, "ready");
  s.restart();
  s.event();
  await s.tick();
  assert.deepEqual(s.counts(), [1, 1]);
  assert.deepEqual(s.sent, [[from, email, signed], [from, merchant, signed]]);
  assert.equal(s.paths.filter((path) => path.endsWith("/send")).length, 1);
  assert.equal(s.paths.filter((path) => path.endsWith("/document")).length, 1);
});

for (const copies of [undefined, ["customer"], ["merchant"], ["customer", "merchant"]]) {
  test("Free order copy preferences " + (copies?.join("+") || "workspace only"), async (t) => {
    const s = scenario(t, copies, { free: true });
    s.sign();
    s.event();
    await s.tick();
    assert.equal(s.job().phase, "ready");
    assert.deepEqual(s.sent.map((entry) => entry[1]), (copies || []).map((r) => r === "merchant" ? merchant : email));
    assert.equal(s.paths.includes("/api/v1/signature-requests/" + requestId + "/document"), !!copies);
  });
}

test("An uncertain mail handoff stays on hold and never blocks the second recipient or replays", async (t) => {
  const s = scenario(t, ["customer", "merchant"], { fail: true });
  s.pay();
  s.sign();
  await s.tick();
  s.restart();
  s.event();
  await s.tick();
  assert.equal(s.job().phase, "ready");
  assert.deepEqual(s.job().documents[0].copies, { customer: "pending_review", merchant: "accepted" });
  assert.equal(s.sent.length, 2);
});

test("Duplicate lines and identical recipients produce one invitation and one signed copy", async (t) => {
  const s = scenario(t, ["customer", "merchant"], { merchant: email });
  s.current.lineItems.nodes.push({ ...s.current.lineItems.nodes[0], id: "gid://shopify/LineItem/555" });
  s.pay();
  s.sign();
  await s.tick();
  assert.equal(s.uploads.length, 1);
  assert.equal(s.sent.length, 1);
  assert.equal(s.counts()[1], 1);
});

for (const reason of ["refund", "cancel", "changed email"]) {
  test("No signed mail or release after " + reason, async (t) => {
    const s = scenario(t, ["customer"]);
    s.pay();
    await s.tick();
    if (reason === "refund") s.current.totalRefundedSet = amount("1.00");
    if (reason === "cancel") s.current.cancelledAt = "2026-12-01";
    if (reason === "changed email") s.current.email = "someone@example.test";
    s.sign();
    await s.tick(121000);
    assert.equal(s.job().phase, "excluded");
    assert.equal(s.sent.length, 0);
  });
}

test("A missing required reference blocks the entire order until the template is fixed", async (t) => {
  const s = scenario(t, ["customer"]);
  const resolve = s.api.template;
  s.api.template = async () => { throw new Error("Missing file"); };
  s.pay();
  await s.tick();
  assert.equal(s.job(), undefined);
  assert.equal(s.paths.length, 0);
  s.api.template = resolve;
  await s.tick(61000);
  assert.equal(s.uploads.length, 1);
});

test("Draft uses the variant, mails after signing and skips repeated copies when the invoice becomes an order", async (t) => {
  const s = scenario(t, ["merchant"], { draft: true });
  const draft = await s.draft();
  await s.tick();
  assert.equal(s.job(draft.id).phase, "confirming");
  s.sign();
  await s.tick(121000);
  assert.equal(s.job(draft.id).phase, "invoice");
  await s.tick(2000);
  s.current.tags = ["blocksign-pre-" + draft.id];
  s.pay();
  await s.tick();
  assert.equal(s.job().phase, "ready");
  assert.deepEqual(s.sent, [[from, merchant, signed]]);
  assert.equal(s.uploads.length, 1);
});

test("Immediate invoice checkout transfers unsent copies to the order once", async (t) => {
  const s = scenario(t, ["customer"], { draft: true });
  const draft = await s.draft();
  s.sign();
  await s.tick();
  s.current.tags = ["blocksign-pre-" + draft.id];
  s.pay();
  await s.tick(2000);
  s.event();
  await s.tick(301000);
  assert.deepEqual(s.sent, [[from, email, signed]]);
  assert.equal(s.job().documents[0].copies.customer, "accepted");
  assert.equal(s.uploads.length, 1);
});

test("An order cancellation discards its pending Shopify PDFs before payment", async (t) => {
  const s = scenario(t, []);
  s.event();
  await s.tick();
  const hash = s.job().documents[0].hash;
  s.current.cancelledAt = "2026-12-01";
  s.event();
  await s.tick();
  assert.throws(() => s.read(hash));
  assert.equal(s.paths.length, 0);
});

test("Direct installations hold unpaid workspace usage before upload and resume on the same workspace only", async (t) => {
  const s = scenario(t, ["customer"]);
  const ready = await workspaceStatus();
  s.pay();
  for (const status of [
    { ...ready, billing_state: "past_due" },
    { ...ready, organization: { id: 8 } },
    { ...ready, next_action: "complete_billing_setup" },
    { ...ready, can_send: false },
    { ...ready, organization: null },
    { ...ready, scopes: [] },
  ]) {
    s.config.workspaceStatus = async () => status;
    await s.tick(121000);
    assert.deepEqual(s.paths, []);
    assert.equal(s.job().documents[0].phase, "upload");
    s.restart();
  }
  s.config.workspaceStatus = workspaceStatus;
  s.sign();
  await s.tick(121000);
  assert.equal(s.uploads.length, 1);
  assert.equal(s.paths.filter((path) => path.endsWith("/send")).length, 1);
  assert.equal(s.sent.length, 1);
});

test("A workspace change between order creation and payment cannot transfer the pending document", async (t) => {
  const s = scenario(t, ["customer"]);
  s.event();
  await s.tick();
  s.restart();
  s.config.workspaceStatus = async () => ({ ...await workspaceStatus(), organization: { id: 8 } });
  s.pay();
  await s.tick();
  assert.equal(s.job().documents[0].phase, "upload");
  assert.deepEqual(s.paths, []);
});

test("An existing API key uses the read-only workspace status check and never calls Stripe or Shopify billing", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "blocksign-key-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const path = join(root, "shop.json");
  writeFileSync(path, JSON.stringify({ shop, db: join(root, "db.sqlite"), rules: [] }));
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push([url, init.method]);
    return Response.json({ ...await workspaceStatus(), integration_id: null, billing_state: "past_due" });
  });
  const config = loadConfig({ BLOCKSIGN_SHOPIFY_CONFIG: path, SHOPIFY_CLIENT_ID: "test",
    SHOPIFY_CLIENT_SECRET: secret, BLOCKSIGN_ESIGN_API_KEY: "test" });
  assert.equal((await config.workspaceStatus()).billing_state, "past_due");
  assert.deepEqual(calls, [["https://blocksign.io/api/v1/connect/status", "GET"]]);
});

test("Shopify imports names only on opt-in for the same customer and recipient address", async (t) => {
  const config = { shop, appId: "test", appSecret: secret };
  let queries = 0;
  let profile = { id: customer, firstName: " Jörg ", lastName: "Ng", defaultEmailAddress: { emailAddress: email } };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("/access_token")) return Response.json({ access_token: "shop-only", expires_in: 3600 });
    const { query, variables } = JSON.parse(init.body);
    assert.equal(variables.id, customer);
    assert.match(query, /firstName lastName/);
    queries++;
    if (!profile) return Response.json({ errors: [{ message: "Field access denied" }] });
    return Response.json({ data: { customer: profile } });
  });
  assert.deepEqual(await shopify(config).customerName(customer, email), {});
  assert.equal(queries, 0);
  const api = shopify({ ...config, includeCustomerName: true });
  assert.deepEqual(await api.customerName(customer, email), { signer_firstname: "Jörg", signer_lastname: "Ng" });
  assert.deepEqual(await api.customerName(customer, "someone-else@example.org"), {});
  profile = { ...profile, id: "gid://shopify/Customer/999" };
  assert.deepEqual(await api.customerName(customer, email), {});
  profile = null;
  assert.deepEqual(await api.customerName(customer, email), {});
  assert.equal(queries, 4);
});

import { selectProduct, settingsQuery } from "../plugins/shopify/src/product.ts";
const choice = (value) => ({ type: "single_line_text_field", value });
const numberField = (value) => ({ type: "number_integer", value: String(value) });
const noFields = () => ({ pdf: null, level: null, kind: null, mode: null, page: null, x: null, y: null });
function productFields() {
  return {
    id: variantId, ...noFields(),
    product: {
      id: productId, tags: [], status: "ACTIVE", pdf: generic(2), kind: choice("Signatur"),
      level: choice("EES"), mode: choice("Nach Bezahlung"), page: numberField(1), x: numberField(130), y: numberField(560),
    },
  };
}

test("Product metafields are optional, strictly typed and resolved independently per variant", async (t) => {
  const config = { shop, rules: [], productMetafields: true };
  const n = productFields();
  const lookup = (purchase = false) => selectProduct(config, { variant: variantId, product: productId }, n, purchase);
  const api = shopify(config);
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url.endsWith("/admin/oauth/access_token")) return Response.json({ access_token: "offline", expires_in: 3600 });
    const body = JSON.parse(opts.body);
    assert.equal(body.query, settingsQuery);
    assert.deepEqual(body.variables, { id: variantId });
    return Response.json({ data: { node: n } });
  });
  assert.equal((await api.productRule({ variant: variantId })).pdf.id, generic(2).reference.id);
  assert.equal(lookup(true), undefined);
  n.x = numberField(0);
  n.pdf = generic(3);
  assert.deepEqual(lookup().rule.documents[0].placement,
    { document_type: "signature", signature_level: "aes", page: 1, x: 0, y: 560 });
  assert.equal(lookup().pdf.id, generic(3).reference.id);
  for (const [key, bad] of [["pdf", { type: "file_reference", reference: null }], ["kind", choice("wrong")],
    ["level", choice("pod")], ["level", choice(" ")], ["mode", choice("delayed")], ["page", numberField(0)],
    ["y", numberField(-1)], ["x", choice("10")]]) {
    const prev = n[key];
    n[key] = bad;
    assert.throws(lookup, /Invalid|missing/);
    n[key] = prev;
  }
  n.mode = choice("before_payment");
  assert.equal(lookup(true).rule.slug, "variant-120");
  config.rules = [{ tag: "manual" }];
  n.product.tags.push("manual");
  assert.equal(lookup(true), undefined);
  config.rules = [];
  n.product.status = "DRAFT";
  assert.equal(lookup(true), undefined);
  n.pdf = null;
  n.product.pdf = null;
  assert.throws(lookup, /missing/);
  Object.assign(n, noFields()); Object.assign(n.product, noFields());
  assert.equal(lookup(), undefined);
  n.product.id = "gid://shopify/Product/555";
  assert.throws(lookup, /Unexpected/);
});

for (const timing of ["Vor Bezahlung", "Nach Bezahlung"]) {
  for (const kind of ["Signatur", "PoD"]) {
    for (const level of ["EES", "FES", "QES"]) {
      test("Shopify fields to invitation and completion: " + [timing, kind, level].join(", "), async (t) => {
        t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
        const db = queue(":memory:");
        t.after(() => db.close());
        const node = productFields();
        node.kind = choice(kind); node.mode = choice(timing); node.level = choice(level);
        const before = timing === "Vor Bezahlung";
        const isPod = kind === "PoD";
        const current = order(orderId, variantId);
        const cfg = { rules: [], shop, productMetafields: true, workspaceStatus };
        let invoiceCount = 0, uploadCount = 0, inviteCount = 0, confirmed = false, linked = false;
        const api = {
          productRule: async (source, purchase) => selectProduct(cfg, source, node, purchase),
          order: async () => current, customerEmail: async () => email,
          draft: async () => {
            invoiceCount++;
            return { id: "gid://shopify/DraftOrder/20", invoiceUrl: "https://" + shop + "/invoices/test" };
          },
          draftOrder: async () => linked ? orderId : null,
        };
        t.mock.method(globalThis, "fetch", async (url) => {
          assert.equal(url, cdn);
          return pdfResponse();
        });
        const transport = async (method, path, _, body) => {
          if (path === (isPod ? "/api/upload-document" : "/api/v1/documents")) {
            uploadCount++;
            return isPod ? { uuid: documentId } : { document_id: documentId };
          }
          if (path === (isPod ? "/api/invite-for-sign" : "/api/v1/signature-requests")) {
            const data = JSON.parse(body);
            assert.equal(data.signature_level, level === "EES" ? "aes" : level.toLowerCase());
            assert.equal(data.signer_email ?? data.email, email);
            if (isPod) {
              assert.equal(data.type, "pod");
              for (const k of ["page", "x", "y"]) assert.equal(data[k], undefined);
              inviteCount++;
              return { uuid: documentId, email, success: "invitation email sent" };
            }
            assert.deepEqual([data.page, data.x, data.y], [1, 130, 560]);
            return { request_id: requestId };
          }
          if (path.endsWith("/send")) { inviteCount++; return { sent_at: "2026-01-01" }; }
          assert.equal(method, "GET");
          if (isPod) return { success: confirmed ? "Document is signed" : "pending" };
          return { completed: confirmed, document_id: documentId, request_id: requestId, signers: [{ email, signed_at: "2026-01-02" }] };
        };
        const flow = service(cfg, db, api, transport);
        const selection = await flow.purchaseRule("variant-120");
        let draft;
        if (before) {
          draft = await flow.startDraft(customer, selection.rule, selection.pdf);
          assert.equal((await flow.startDraft(customer, selection.rule, selection.pdf)).id, draft.id);
        } else {
          assert.equal(selection, undefined);
          db.event(orderId); await flow.tick();
          assert.equal(uploadCount, 0);
          current.displayFinancialStatus = "PAID";
          current.totalOutstandingSet = amount("0.00");
          db.event(orderId);
        }
        await flow.tick();
        assert.deepEqual([uploadCount, inviteCount, invoiceCount], [1, 1, 0]);
        confirmed = true;
        t.mock.timers.setTime(Date.now() + 121000); await flow.tick();
        assert.equal(invoiceCount, before ? 1 : 0);
        if (before) {
          current.tags = ["blocksign-pre-" + draft.id];
          current.displayFinancialStatus = "PAID"; current.totalOutstandingSet = amount("0.00");
          db.event(orderId); await flow.tick();
          assert.equal(db.load(orderId).phase, "needs_draft", "a matching tag alone cannot release an order");
          linked = true;
        }
        db.event(orderId); await flow.tick(); db.event(orderId); await flow.tick();
        assert.equal(db.load(orderId).phase, "ready");
        assert.deepEqual([uploadCount, inviteCount, invoiceCount], [1, 1, before ? 1 : 0]);
      });
    }
  }
}

test("Mixed-order release waits for both a tag rule and the variant PDF without duplicate invitations", async (t) => {
  const s = scenario(t, []);
  s.config.productMetafields = true;
  s.rule.tag = "download";
  delete s.rule.variant;
  s.current.lineItems.nodes[0].product.tags = ["download"];
  const second = structuredClone(s.current.lineItems.nodes[0]);
  second.id = "gid://shopify/LineItem/552";
  second.variant.id = onlyDraftVariant;
  second.product.tags = [];
  s.current.lineItems.nodes.push(second);
  const n = productFields(); n.id = onlyDraftVariant; n.level = choice("FES");
  s.api.productRule = async (source) => selectProduct(s.config, source, n);
  s.sign(); s.pay(); await s.tick();
  assert.equal(s.job().documents.length, 2);
  assert.equal(s.job().phase, "waiting");
  assert.deepEqual(s.job().documents.map((d) => d.completed), [true, false]);
  s.event(); await s.tick(1500);
  assert.equal(s.job().phase, "ready");
  s.event(); await s.tick(2000);
  assert.equal(s.paths.filter((path) => path.endsWith("/send")).length, 2);
});

test("Buyer sees the requested type and enrollment notice before starting the generated flow", async (t) => {
  const cfg = { rules: [], appSecret: secret, shop, productMetafields: true, workspaceStatus, db: ":memory:" };
  const n = productFields();
  n.mode = choice("Vor Bezahlung");
  const runtime = app(cfg, { productRule: async (source, purchase) => selectProduct(cfg, source, n, purchase) },
    async () => assert.fail("A preview must not start a signature or charge"));
  runtime.server.listen(0, "127.0.0.1");
  await once(runtime.server, "listening");
  t.after(() => { runtime.server.close(); runtime.close(); });
  const url = "http://127.0.0.1:" + runtime.server.address().port + "/proxy/purchase/variant-120?" + proxy(210);
  const ees = await (await fetch(url)).text();
  assert.match(ees, /Unterschrift · EES/);
  assert.match(ees, /keine Identifizierungskosten/);
  n.level = choice("QES"); n.kind = choice("PoD");
  const qes = await (await fetch(url)).text();
  assert.match(qes, /Zustellnachweis · QES/);
  assert.match(qes, /wer sie übernimmt/);
  n.product.status = "DRAFT";
  assert.equal((await fetch(url)).status, 404);
});
