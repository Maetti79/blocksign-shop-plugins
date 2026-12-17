import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { advance, evidence, isDelivery } from "../../../packages/typescript/src/blocksign.ts";
import type { Transport } from "../../../packages/typescript/src/blocksign.ts";
import { signingScopes } from "../../../packages/typescript/src/connect.ts";
import { allows } from "../../../packages/typescript/src/gate.ts";
import { asset, shopifyId } from "./config.ts";
import { templates, type FileRef } from "./templates.ts";
import type { Selection } from "./product.ts";
import { queued, sendCopies, sendmail } from "./copies.ts";
import type { Deliver } from "./copies.ts";
import type { Config, Rule } from "./config.ts";
import { chooseRule, matches, paid, tagPrefix } from "./commerce.ts";
import type { DraftJob, Job, JobDocument, Order, OrderJob } from "./commerce.ts";
import type { Queue } from "./queue.ts";
import type { Shopify } from "./shopify.ts";

const minute = 60_000;
const week = 7 * 24 * 60 * minute;
const validEmail = (email: string | null | undefined): email is string => !!email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export function downloadable(order: Order, job: OrderJob): boolean {
  return job.phase === "ready" && paid(order) && matches(order, job)
    && allows("fulfillment", job.documents.map((document) => ({ timing: "after_payment", completed: document.completed })));
}

export function service(config: Config, db: Queue, api: Shopify, blocksign: Transport, deliver: Deliver = sendmail) {
  // Check before changing any upload/send phase. A billing outage can then resume safely.
  async function workspace(write: boolean, delivery = false) {
    const status = await config.workspaceStatus();
    const id = status.organization?.id;
    if (!status.connected || !id || !Number.isSafeInteger(id) ||
        (status.integration_id != null && status.integration_id !== "shopify")) throw new Error("Invalid workspace.");
    db.bind(config.shop, id);
    if (write && (status.billing_state !== "ready" || !status.can_send || status.next_action !== "none"
      || !signingScopes.every((scope) => scope === "offline_access" || (delivery && scope === "signatures:write")
        || status.scopes.includes(scope)))) throw new Error("Workspace billing or signing permission required.");
  }

  async function purchaseRule(slug: string): Promise<Selection | undefined> {
    const rule = config.rules.find((entry) => entry.slug === slug && entry.flow === "before_payment");
    if (rule) return { rule };
    const match = config.productMetafields && /^variant-([1-9][0-9]{0,19})$/.exec(slug);
    if (!match) return undefined;
    return api.productRule({ variant: shopifyId("ProductVariant", match[1]) }, true);
  }

  async function startDraft(customer: string, rule: Rule, pdf?: FileRef): Promise<DraftJob> {
    if (rule.flow !== "before_payment" || !rule.slug || !rule.variant) throw new Error("Invalid BlockSign purchase.");
    const previous = db.findDraft(customer, rule.slug);
    if (previous?.kind === "draft" && (previous.expires > Date.now() || previous.phase !== "confirming")) return previous;
    if (previous?.kind === "draft") db.removeExpiredDraft(previous.id);
    const email = await api.customerEmail(customer);
    if (!validEmail(email)) throw new Error("A verified Shopify customer email is required.");
    await workspace(false);
    const { snapshot, blobs } = templates(config, api);
    const state = await snapshot(rule, { variant: rule.variant }, pdf);
    if (config.includeCustomerName) {
      const signer = await api.customerName(customer, email);
      for (const document of state.documents) document.signer = signer;
    }
    const job: DraftJob = {
      ...state,
      id: randomUUID(), kind: "draft", phase: "confirming", customer, email,
      slug: rule.slug, variant: rule.variant, mode: rule.mode, expires: Date.now() + week,
    };
    if (!db.insert(job, Date.now(), blobs)) {
      const existing = db.findDraft(customer, rule.slug);
      if (existing?.kind === "draft") return existing;
      throw new Error("Could not create a BlockSign confirmation.");
    }
    return job;
  }

  function relatedDraft(order: Order): DraftJob | undefined {
    for (const tag of order.tags) {
      if (!tag.startsWith(tagPrefix)) continue;
      const result = db.load(tag.slice(tagPrefix.length));
      if (result?.kind === "draft") return result;
    }
    return db.draftForOrder(order.id);
  }

  async function reconcile(id: string): Promise<void> {
    const order = await api.order(id);
    if (order && order.id !== id) throw new Error("Unexpected Shopify order.");
    const existing = db.load(id);
    if (existing?.kind === "order" && existing.phase !== "needs_draft") {
      if (!order || !matches(order, existing) || order.cancelledAt || Number(order.totalRefundedSet.shopMoney.amount) !== 0) {
        db.save({ ...existing, phase: "excluded" }, 0);
        if (order && existing.shipment && order.tags.includes("blocksign-ready")) await api.tagOrder(id, false);
        return;
      }
      if (existing.phase !== "excluded" && paid(order)) {
        db.save({ ...existing, expires: existing.expires || Date.now() + week }, Date.now());
      } else if (!paid(order) && existing.shipment && order.tags.includes("blocksign-ready")) {
        await api.tagOrder(id, false);
        db.save({ ...existing, tagged: false }, 0);
      }
      return;
    }
    if (!order || order.cancelledAt || order.lineItems.pageInfo.hasNextPage || Number(order.totalRefundedSet.shopMoney.amount) !== 0
      || (existing?.kind === "order" && !matches(order, existing))) {
      if (existing?.kind === "order") db.save({ ...existing, phase: "excluded" }, 0);
      return;
    }
    const lines = order.lineItems.nodes;
    const selections: (Selection | undefined)[] = [];
    for (const line of lines) {
      const rule = chooseRule(config, line);
      if (rule) selections.push({ rule });
      else if (config.productMetafields && (line.variant || line.product)) {
        selections.push(await api.productRule({ variant: line.variant?.id, product: line.product?.id }));
      } else selections.push(undefined);
    }
    const rules = selections.map((entry) => entry?.rule);
    if (!rules.some(Boolean)) return;
    const customer = order.customer?.id;
    if (!customer || !validEmail(order.email)) throw new Error("Shopify protected customer data is unavailable.");

    const draft = relatedDraft(order);
    const requiresDraft = !!draft || existing?.phase === "needs_draft" || rules.some((rule) => rule?.flow === "before_payment");
    const details = {
      id, customer, email: order.email, amount: order.totalPriceSet.shopMoney.amount,
      currency: order.totalPriceSet.shopMoney.currencyCode,
      lines: lines.map((line) => ({ id: line.id, quantity: line.quantity, variant: line.variant?.id ?? null })),
    };
    if (requiresDraft && (!draft || !draft.draftId || draft.phase !== "invoice"
      || (draft.order && draft.order !== order.id) || lines.length !== 1 || lines[0].variant?.id !== draft.variant
      || lines[0].quantity !== 1 || draft.customer !== customer || draft.email.toLowerCase() !== order.email.toLowerCase()
      || !allows("payment", draft.documents.map((document) => ({ timing: "before_payment", completed: document.completed })))
      || await api.draftOrder(draft.draftId) !== order.id)) {
      // Do not request a second payment or grant access from an order tag alone.
      if (!existing) db.insert({ ...details, kind: "order", phase: "needs_draft", documents: [],
        downloads: [], shipment: false, expires: 0 }, 0);
      return;
    }
    await workspace(false);
    const { snapshot, blobs } = templates(config, api);
    const documents = new Map<string, JobDocument>();
    const downloads = new Map();
    let shipment = false;
    for (const [index, rule] of rules.entries()) {
      if (!rule) continue;
      const line = lines[index];
      const state = draft ?? await snapshot(rule, {
        variant: line.variant?.id, product: line.product?.id,
      }, selections[index]?.pdf);
      for (const document of state.documents) {
        const key = JSON.stringify([document.shopifyFileId ?? document.file, document.hash, document.placement]);
        const previous = documents.get(key);
        if (!previous) documents.set(key, document);
        else if (document.copies) {
          previous.copies = { ...previous.copies, ...document.copies };
          previous.merchant ??= document.merchant;
        }
      }
      if (state.download) downloads.set(state.download.hash, state.download);
      shipment ||= (draft?.mode ?? rule.mode) === "shipment";
    }

    if (config.includeCustomerName && !draft && documents.size) {
      const signer = await api.customerName(customer, order.email);
      for (const document of documents.values()) document.signer = signer;
    }
    const job: OrderJob = {
      ...details, kind: "order", phase: "waiting",
      documents: [...documents.values()], downloads: [...downloads.values()],
      shipment, expires: paid(order) ? Date.now() + week : 0, draft: draft?.id,
    };
    if (existing?.phase === "needs_draft") db.save(job, paid(order) ? Date.now() : 0);
    else db.insert(job, paid(order) ? Date.now() : 0, blobs);
    if (draft) db.save({ ...draft, order: id }, 0);
  }

  async function archive(job: OrderJob, persist: () => void): Promise<void> {
    if (!config.archive) return;
    const document = job.documents.find((item) => !(job.archived ?? []).includes(item.documentId ?? ""));
    if (!document?.documentId) return;
    const folder = join(config.archive, "shopify-" + job.id.split("/").at(-1));
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const stat = lstatSync(folder);
    if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0) throw new Error("Invalid private Shopify archive.");
    for (const file of await evidence(document, blocksign)) {
      const temporary = join(folder, ".blocksign-" + randomUUID());
      try {
        writeFileSync(temporary, file.content, { mode: 0o600, flag: "wx" });
        renameSync(temporary, join(folder, file.name));
      } finally {
        rmSync(temporary, { force: true });
      }
    }
    job.archived = [...(job.archived ?? []), document.documentId];
    persist();
  }

  async function process(job: Job): Promise<void> {
    if (job.phase === "needs_draft" || job.phase === "excluded") return;
    const persist = () => db.save(job, Date.now());
    const pending = job.documents.find((document) => !document.completed);
    if (job.kind === "order") {
      const order = await api.order(job.id);
      if (!order || !matches(order, job) || order.cancelledAt || Number(order.totalRefundedSet.shopMoney.amount) !== 0) {
        job.phase = "excluded";
        db.save(job, 0);
        if (order && job.shipment && order.tags.includes("blocksign-ready")) await api.tagOrder(job.id, false);
        return;
      }
      if (!paid(order)) {
        if (job.shipment && order.tags.includes("blocksign-ready")) {
          await api.tagOrder(job.id, false);
          job.tagged = false;
        }
        db.save(job, 0);
        return;
      }
    }
    if (job.kind === "draft" && job.phase === "invoice") {
      if (queued(job)) await workspace(false);
      const linked = job.draftId ? await api.draftOrder(job.draftId) : null;
      if (linked) {
        // The linked order inherits the remaining copies and rechecks cancellation/payment.
        job.order = linked;
        db.event(linked);
        db.save(job, 0);
        return;
      }
      if (queued(job) && Date.now() <= job.expires) {
        const current = await api.customerEmail(job.customer);
        if (current?.toLowerCase() !== job.email.toLowerCase()) {
          db.save(job, 0);
          return;
        }
        await sendCopies(job, config, blocksign, persist, deliver);
      }
      db.save(job, Date.now() + (queued(job) && Date.now() <= job.expires ? 1000 : 5 * minute));
      return;
    }
    if (Date.now() > job.expires || pending?.phase.endsWith("_pending_review") || job.phase === "invoice_pending_review") {
      db.save(job, 0);
      return;
    }
    if (pending || queued(job) || config.archive) {
      await workspace(!!pending && ["upload", "prepare", "delivery_invite"].includes(pending.phase),
        !!pending && isDelivery(pending.placement));
    }
    if (pending) {
      if (job.kind === "draft" && (await api.customerEmail(job.customer))?.toLowerCase() !== job.email.toLowerCase()) {
        db.save(job, 0);
        return;
      }
      const retry = await advance(
        pending, job.email, persist, async () => pending.shopifyFileId
          ? db.template(job.id, pending.hash)
          : asset(config.files, pending.file, 10 * 1024 * 1024), blocksign,
        { verifySendOnRetry: true },
      );
      if (retry || !pending.completed) {
        db.save(job, retry ? Date.now() + 2 * minute : 0);
        return;
      }
      if (job.documents.some((document) => !document.completed)) {
        db.save(job, Date.now() + 1000);
        return;
      }
    }

    if (job.kind === "draft") {
      const current = await api.customerEmail(job.customer);
      if (Date.now() > job.expires || !validEmail(current) || current.toLowerCase() !== job.email.toLowerCase()) {
        db.save(job, 0);
        return;
      }
      job.phase = "invoice_pending_review";
      persist();
      const draft = await api.draft(job);
      job.invoice = draft.invoiceUrl;
      job.draftId = draft.id;
      job.phase = "invoice";
      db.save(job, Date.now() + (queued(job) ? 1000 : 5 * minute));
      return;
    }
    job.phase = "ready";
    persist();
    if (job.shipment && !job.tagged) {
      const order = await api.order(job.id);
      if (order && downloadable(order, job)) {
        await api.tagOrder(job.id, true);
        job.tagged = true;
        persist();
      }
    }
    if (queued(job)) {
      const current = await api.order(job.id);
      if (!current || !downloadable(current, job)) {
        db.save(job, 0);
        return;
      }
      await sendCopies(job, config, blocksign, persist, deliver);
    }
    await archive(job, persist);
    const moreEvidence = config.archive && job.documents.some((document) => !(job.archived ?? []).includes(document.documentId ?? ""));
    db.save(job, moreEvidence || queued(job) ? Date.now() + 1000 : 0);
  }

  async function tick(): Promise<void> {
    const lock = db.lock();
    if (!lock) return;
    try {
      for (const event of db.events()) {
        if (!db.renew(lock)) return;
        try {
          await reconcile(event.id);
          db.acknowledge(event.id, event.rev);
        } catch {
          db.retry(event.id, event.rev);
          console.warn("BlockSign could not reconcile a Shopify order.");
        }
      }
      for (const job of db.due()) {
        if (!db.renew(lock)) return;
        try {
          await process(job);
        } catch {
          const held = job.phase === "invoice_pending_review" || job.documents.some((document) => document.phase.endsWith("_pending_review"));
          db.save(job, held ? 0 : Date.now() + 2 * minute);
          console.warn(held ? "A Shopify BlockSign job requires manual review." : "A Shopify BlockSign job will retry.");
        }
      }
    } finally {
      db.unlock(lock);
    }
  }

  return { startDraft, purchaseRule, tick };
}
