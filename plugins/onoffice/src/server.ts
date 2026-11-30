import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { advance, evidence, placement, sha256, transport, type Level, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { marketplaceLaunch, OnOffice, positiveId, type Activation, type Launch, type RecordScope } from "./onoffice.ts";
import { Store, type Job } from "./store.ts";

type View = Launch & { scope: RecordScope };
type Session = ({ kind: "activation" } & Activation) | ({ kind: "service"; nonce: string } & View);
type Config = { origin: string; providerSecret: string; customer: string };
const frameOrigins = ["https://smart.onoffice.de", "https://crm-beta.onoffice.de"];
const paths = { activation: "/onoffice/activate", service: "/onoffice/service", action: "/onoffice/action" };
const levelLabels: Record<Level, string> = { aes: "Einfache Signatur (EES)", fes: "Fortgeschrittene Signatur (FES)", qes: "Qualifizierte Signatur (QES)", pod: "Zustellnachweis" };

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

function headers(response: ServerResponse, nonce: string): void {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Security-Policy",
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors ${frameOrigins.join(" ")}`);
}

function html(response: ServerResponse, nonce: string, title: string, body: string, status = 200): void {
  response.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} • BlockSign</title><style nonce="${nonce}">
:root{color-scheme:light;font:16px/1.5 system-ui;color:#17233a;background:#f6f8fc}
body{max-width:52rem;margin:auto;padding:1.5rem}h1,h2,p{margin:0 0 .75rem}
section{padding:1rem;margin:1rem 0;background:white;border:1px solid #d5deeb;border-radius:.5rem}
label{display:block;margin-bottom:.6rem}input,select,button{box-sizing:border-box;font:inherit;padding:.45em .65em;max-width:100%}
label input,label select{display:block;width:100%;margin-top:.25em}button{background:#173e87;color:white;border:1px solid #173e87;border-radius:.3em;cursor:pointer}
fieldset{display:flex;gap:.45rem;flex-wrap:wrap;border:1px solid #d5deeb;margin:0 0 .6rem}fieldset label{flex:1;min-width:5rem}
.actions{display:flex;gap:.45rem;flex-wrap:wrap}strong{overflow-wrap:anywhere}
</style></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`);
}

function hidden(name: string, value: string): string {
  return `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
}

function form(session: string, action: string, body: string, fields: Record<string, string> = {}): string {
  return `<form action="${paths.action}" method="post">${hidden("session", session)}${hidden("action", action)}${Object.entries(fields)
    .map(([name, value]) => hidden(name, value)).join("")}${body}</form>`;
}

async function formData(request: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  let size = 0;
  let oversized = false;
  for await (const chunk of request) {
    size += chunk.length;
    oversized ||= size > 16 * 1024;
    if (!oversized) chunks.push(chunk);
  }
  if (oversized) throw new Error("Oversized form");
  const values = new URLSearchParams(Buffer.concat(chunks).toString());
  if (new Set(values.keys()).size !== [...values.keys()].length) throw new Error("Duplicate form field");
  return values;
}

function readScope(query: URLSearchParams): RecordScope | undefined {
  const estate = positiveId(query.get("estateid"));
  const address = positiveId(query.get("addressid"));
  if (Boolean(estate) === Boolean(address)) return;
  return estate ? { module: "estate", recordId: estate } : { module: "address", recordId: address };
}

function status(job: Job): string {
  if (job.document.completed) return job.document.placement.signature_level === "pod" ? "Zustellung bestätigt" : "Unterschrift bestätigt";
  if (job.document.phase.endsWith("_pending_review")) return "Versandstatus unklar. Vorgang in BlockSign prüfen.";
  if (job.stopped) return "Vorgang beendet. Keine Bestätigung.";
  if (["status", "delivery_status"].includes(job.document.phase)) return "Wartet auf Bestätigung";
  return "Versand ausstehend";
}

export function createApp(config: Config, store: Store, blocksign: Transport, crmFetch = fetch) {
  const busy = new Set<string>();

  async function showService(
    response: ServerResponse, nonce: string, view: View, crm: OnOffice, fileOffset = 0, jobOffset = 0, message = "",
  ): Promise<void> {
    const { user, scope } = view;
    const { files, hasNext } = await crm.files(scope, fileOffset);
    const jobs = store.list(user, scope, jobOffset);
    const session = store.session<Session>({ ...view, kind: "service", nonce: randomUUID() });
    const button = (label: string) => `<button>${label}</button>`;
    const newJob = files.length ? form(session, "start", `
      <label>PDF aus onOffice<select name="file" required><option value="">Dokument auswählen</option>${files.map((file) => `<option value="${file.id}">${escapeHtml(file.name)}</option>`).join("")}</select></label>
      <label>Empfänger-E-Mail<input name="email" type="email" maxlength="254" required></label>
      <label>Verfahren<select name="level">${Object.entries(levelLabels).map(([level, label]) => `<option value="${level}">${label}</option>`).join("")}</select></label>
      <fieldset><legend>Signaturposition auf dem PDF</legend>
      <label>Seite<input type="number" name="page" min="1" step="1" value="1" required></label>
      <label>X<input type="number" name="x" min="0" step="any" value="50" required></label>
      <label>Y<input type="number" name="y" min="0" step="any" value="50" required></label></fieldset>
      <p>Die Position gilt bei elektronischen Signaturen.</p>${button("BlockSign-Einladung senden")}`) : "<p>Auf dieser Seite sind keine PDFs bis 10 MiB verfügbar.</p>";
    const fileButtons = `<div class="actions">${fileOffset > 0 ? form(session, "list", button("Vorherige Dateien"), { files: String(fileOffset - 100), jobs: String(jobOffset) }) : ""}
      ${hasNext ? form(session, "list", button("Weitere Dateien"), { files: String(fileOffset + 100), jobs: String(jobOffset) }) : ""}</div>`;
    const jobCards = jobs.map((job) => {
      const fields = { job: job.id, jobs: String(jobOffset), files: String(fileOffset) };
      const download = job.document.completed ? form(session, "pdf", button("PDF herunterladen"), fields) : "";
      const audit = job.document.completed && job.document.placement.signature_level !== "pod"
        ? form(session, "audit", button("Audit-Trail herunterladen"), fields) : "";
      const refresh = job.document.completed || job.stopped || job.document.phase.endsWith("_pending_review")
        ? "" : form(session, "refresh", button("Status aktualisieren"), fields);
      const archive = job.document.completed && !job.archive
        ? form(session, "archive", button(job.activityId ? "PDF im Maklerbuch ablegen" : "Im Maklerbuch ablegen"), fields) : "";
      const archiveStatus = job.archive === "done" ? `<p>PDF im Maklerbuch abgelegt (Aktivität ${job.activityId}).</p>`
        : job.archive ? "<p>Ablagestatus unklar. Bitte im Maklerbuch prüfen.</p>" : "";
      return `<section><p><strong>${escapeHtml(job.source.name)}</strong><br>${escapeHtml(job.email)} · ${levelLabels[job.document.placement.signature_level]}</p>
      <p>${status(job)}</p>${archiveStatus}<div class="actions">${refresh}${download}${audit}${archive}</div></section>`;
    }).join("");
    const jobButtons = `<div class="actions">${jobOffset > 0 ? form(session, "list", button("Neuere Vorgänge"), { jobs: String(jobOffset - 20), files: String(fileOffset) }) : ""}
      ${jobs.length === 20 ? form(session, "list", button("Ältere Vorgänge"), { jobs: String(jobOffset + 20), files: String(fileOffset) }) : ""}</div>`;
    html(response, nonce, "Signatur und Zustellnachweis", `
      <p>${scope.module === "estate" ? "Immobilienobjekt" : "Kontakt"} ${scope.recordId}</p>
      ${message ? `<p role="status">${escapeHtml(message)}</p>` : ""}<section><h2>Dokument senden</h2>${newJob}${fileButtons}</section>
      <h2>Meine Vorgänge</h2>${jobCards || "<p>Hier sind noch keine Vorgänge vorhanden.</p>"}${jobButtons}`);
  }

  async function advanceJob(job: Job, view: View): Promise<void> {
    if (busy.has(job.id) || job.stopped || job.document.completed || job.document.phase.endsWith("_pending_review")) return;
    busy.add(job.id);
    try {
      const pending = await advance(job.document, job.email, () => store.save(job, view.user, view.scope),
        async () => store.original(job.id, view.user, view.scope), blocksign);
      if (!pending && !job.document.completed && !job.document.phase.endsWith("_pending_review")) {
        job.stopped = true;
        store.save(job, view.user, view.scope);
      }
    } finally {
      busy.delete(job.id);
    }
  }

  async function archiveJob(job: Job, view: View, crm: OnOffice): Promise<void> {
    if (!job.document.completed || job.archive || busy.has(job.id)) return;
    busy.add(job.id);
    const save = () => store.save(job, view.user, view.scope);
    try {
      const [pdf] = await evidence(job.document, blocksign);
      if (!job.activityId) {
        job.archive = "creating";
        save();
        const reference = job.document.requestId ?? job.document.documentId;
        job.activityId = await crm.createActivity(view.scope, `BlockSign: ${status(job)}. Referenz ${reference}.`);
        delete job.archive;
        save();
      }
      const uploadId = await crm.stagePdf(pdf.content);
      job.archive = "attaching";
      save();
      await crm.attachPdf(job.activityId, "BlockSign-" + pdf.name, uploadId);
      job.archive = "done";
      save();
    } finally {
      busy.delete(job.id);
    }
  }

  return createServer(async (request, response) => {
    const nonce = randomBytes(18).toString("base64");
    headers(response, nonce);
    try {
      if (!request.url?.startsWith("/") || request.url.startsWith("//")) throw new Error("Invalid URL");
      const url = new URL(request.url, config.origin);
      if (request.method === "GET" && (url.pathname === paths.activation || url.pathname === paths.service)) {
        const launch = marketplaceLaunch(url, config.origin, config.providerSecret, config.customer);
        if (!launch) {
          html(response, nonce, "Aufruf ungültig", "<p>Öffnen Sie BlockSign erneut in onOffice.</p>", 403);
          return;
        }
        if (url.pathname === paths.activation) {
          const token = url.searchParams.get("apiToken") ?? "";
          const cacheId = url.searchParams.get("parameterCacheId") ?? "";
          if (!token || token.length > 512 || !cacheId || cacheId.length > 512) throw new Error("Missing activation data");
          const session = store.session<Session>({ ...launch, kind: "activation", token, cacheId });
          html(response, nonce, "BlockSign aktivieren", form(session, "activate",
            '<label>onOffice API-Schlüssel<input type="password" name="secret" autocomplete="off" maxlength="512" required></label><button>Freischalten</button>'));
          return;
        }
        const scope = readScope(url.searchParams);
        const credentials = store.credentials();
        if (!scope || !credentials) {
          html(response, nonce, "BlockSign öffnen", "<p>Aktivieren Sie den Dienst und öffnen Sie ihn aus einem Kontakt oder Immobilienobjekt.</p>", 422);
          return;
        }
        return await showService(response, nonce, { ...launch, scope }, new OnOffice(credentials, launch, crmFetch));
      }
      if (request.method !== "POST" || url.pathname !== paths.action || url.search) {
        html(response, nonce, "Seite nicht gefunden", "", 404);
        return;
      }
      // Sandboxed frames and no-referrer form submissions can send an opaque origin.
      const origin = request.headers.origin;
      if ((origin && origin !== "null" && origin !== config.origin) || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers["content-type"] ?? "")) {
        html(response, nonce, "Aufruf ungültig", "<p>Öffnen Sie BlockSign erneut in onOffice.</p>", 403);
        return;
      }
      const fields = await formData(request);
      let session: Session | undefined;
      try {
        session = store.readSession<Session>(fields.get("session") ?? "");
      } catch {
        // Expired or modified forms require a fresh Marketplace launch.
      }
      if (!session || session.until < Date.now()) {
        html(response, nonce, "Sitzung abgelaufen", "<p>Öffnen Sie BlockSign erneut in onOffice.</p>", 403);
        return;
      }
      const action = fields.get("action");
      if (session.kind === "activation" && action === "activate") {
        const secret = fields.get("secret")?.trim();
        if (!secret || secret.length > 512 || busy.has("activation")) throw new Error("Cannot activate");
        const credentials = { token: session.token, secret };
        busy.add("activation");
        try {
          await new OnOffice(credentials, session, crmFetch).activate(session.cacheId);
          store.activate(credentials);
        } finally {
          busy.delete("activation");
        }
        html(response, nonce, "BlockSign ist aktiv", `<script nonce="${nonce}">for(const origin of ${JSON.stringify(frameOrigins)}) window.parent.postMessage("active", origin)</script>`);
        return;
      }
      const credentials = store.credentials();
      if (session.kind !== "service" || !credentials) throw new Error("Not activated");
      const { user, scope } = session;
      const crm = new OnOffice(credentials, session, crmFetch);
      const fileOffset = Math.min(positiveId(fields.get("files")), 1_000_000);
      const jobOffset = Math.min(positiveId(fields.get("jobs")), 1_000_000);
      let message = "";
      if (action === "start") {
        const fileId = positiveId(fields.get("file"));
        const email = fields.get("email")?.trim() ?? "";
        const level = fields.get("level");
        if (!fileId || email.length > 254 || !/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(email)
            || !level || !Object.hasOwn(levelLabels, level)) throw new Error("Invalid recipient or request");
        const settings = level === "pod" ? placement({ signature_level: level }) : placement({
          signature_level: level as Level, page: positiveId(fields.get("page")),
          x: Number(fields.get("x") || NaN), y: Number(fields.get("y") || NaN),
        });
        if (!store.get(session.nonce, user, scope)) {
          const { file, pdf } = await crm.download(scope, fileId);
          store.insert({
            id: session.nonce, source: file, email,
            document: { file: String(file.id), hash: sha256(pdf), placement: settings, phase: "upload", completed: false },
          }, user, scope, pdf);
        }
        try {
          await advanceJob(store.get(session.nonce, user, scope)!, session);
        } catch {
          message = "Der Versand konnte nicht vollständig bestätigt werden. Prüfen Sie den Vorgangsstatus.";
        }
      } else if (action !== "list") {
        const job = store.get(fields.get("job") ?? "", user, scope);
        if (!job) {
          html(response, nonce, "Vorgang nicht gefunden", "", 404);
          return;
        }
        // Verify current read access with the live claim before using the stored job.
        await crm.files(scope, 0);
        if (action === "pdf" || action === "audit") {
          const files = await evidence(job.document, blocksign);
          const file = files.find((item) => item.name.endsWith(action === "pdf" ? ".pdf" : ".json"));
          if (!file) throw new Error("Missing evidence");
          response.writeHead(200, {
            "Content-Type": action === "pdf" ? "application/pdf" : "application/json",
            "Content-Disposition": `attachment; filename="${file.name}"`,
            "Content-Length": file.content.length,
          });
          response.end(file.content);
          return;
        }
        if (action === "refresh" || action === "archive") {
          try {
            if (action === "refresh") await advanceJob(job, session);
            else await archiveJob(job, session, crm);
          } catch {
            message = "Der Vorgang konnte nicht vollständig bestätigt werden. Prüfen Sie den Status unten.";
          }
        } else {
          throw new Error("Unknown action");
        }
      }
      await showService(response, nonce, session, crm, fileOffset, jobOffset, message);
    } catch {
      if (response.headersSent) response.destroy();
      else html(response, nonce, "Vorgang nicht möglich", "<p>Prüfen Sie die Eingaben und öffnen Sie BlockSign erneut in onOffice.</p>", 422);
    }
  });
}

function start(): void {
  const env = process.env;
  const url = new URL(env.ONOFFICE_PUBLIC_URL ?? "");
  const providerSecret = env.ONOFFICE_PROVIDER_SECRET;
  const customer = env.ONOFFICE_CUSTOMER_WEB_ID;
  const apiKey = env.BLOCKSIGN_ESIGN_API_KEY;
  const storageDir = env.ONOFFICE_STORAGE_DIR;
  const key = Buffer.from(env.ONOFFICE_STORAGE_KEY ?? "", "base64");
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password
      || !providerSecret || !customer || !apiKey || !storageDir || key.length !== 32) {
    throw new Error("Invalid onOffice configuration. See plugins/onoffice/README.md.");
  }
  process.umask(0o077);
  const store = new Store(resolve(storageDir), key, customer);
  createApp({ origin: url.origin, providerSecret, customer }, store, transport(apiKey))
    .listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
