import { credentialFor } from "../../../packages/typescript/src/connect.ts";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { CrmWorkflow, setting, workflowStatus } from "../../../packages/typescript/src/crm-workflow.ts";
import { marketplaceLaunch, OnOffice, positiveId, type Activation, type Launch, type RecordScope } from "./onoffice.ts";
import { escapeHtml, form, formData, headers, html, inviteForm, jobCard, sendEvidence } from "../../../packages/typescript/src/crm-ui.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";

type View = Launch & { scope: RecordScope };
type Session = ({ kind: "activation" } & Activation) | ({ kind: "service"; nonce: string } & View);
type Config = { origin: string; providerSecret: string; customer: string };
const frameOrigins = ["https://crm.onoffice.de", "https://crm-beta.onoffice.de"];
const paths = { activation: "/onoffice/activate", service: "/onoffice/service", action: "/onoffice/action" };

function readScope(query: URLSearchParams): RecordScope | undefined {
  const estate = positiveId(query.get("estateid"));
  const address = positiveId(query.get("addressid"));
  if (Boolean(estate) === Boolean(address)) return;
  return estate ? { module: "estate", recordId: estate } : { module: "address", recordId: address };
}

export function createApp(config: Config, store: Store, blocksign: Transport, crmFetch = fetch) {
  const workflow = new CrmWorkflow(store, blocksign, { verifySendOnRetry: true });
  let activating = false;

  async function checkAccess(response: ServerResponse, nonce: string, scope: RecordScope, crm: OnOffice): Promise<boolean> {
    if (await crm.canRead(scope)) return true;
    html(response, nonce, "Datensatz nicht verfügbar", "<p>Öffnen Sie einen Datensatz, für den Sie Leserechte haben.</p>", 403);
    return false;
  }

  async function showService(
    response: ServerResponse, nonce: string, view: View, crm: OnOffice, fileOffset = 0, jobOffset = 0, message = "",
  ): Promise<void> {
    const { user, scope } = view;
    const { files, hasNext } = await crm.files(scope, fileOffset);
    const jobs = store.list(user, scope, jobOffset);
    const session = store.session<Session>({ ...view, kind: "service", nonce: randomUUID() });
    const button = (label: string) => `<button>${label}</button>`;
    const newJob = inviteForm(paths.action, session, files, "PDF aus onOffice");
    const fileButtons = `<div class="actions">${fileOffset > 0 ? form(paths.action, session, "list", button("Vorherige Dateien"), { files: String(fileOffset - 100), jobs: String(jobOffset) }) : ""}
      ${hasNext ? form(paths.action, session, "list", button("Weitere Dateien"), { files: String(fileOffset + 100), jobs: String(jobOffset) }) : ""}</div>`;
    const jobCards = jobs.map((job) => jobCard(
      paths.action, session, job, { jobs: String(jobOffset), files: String(fileOffset) },
      job.activityId ? "PDF im Maklerbuch ablegen" : "Im Maklerbuch ablegen",
      job.archive === "done" ? `PDF im Maklerbuch abgelegt (Aktivität ${job.activityId}).`
        : job.archive ? `Ablagestatus unklar. Bitte im Maklerbuch prüfen${job.activityId ? ` (Aktivität ${job.activityId})` : ""}.` : "",
    )).join("");
    const jobButtons = `<div class="actions">${jobOffset > 0 ? form(paths.action, session, "list", button("Neuere Vorgänge"), { jobs: String(jobOffset - 20), files: String(fileOffset) }) : ""}
      ${jobs.length === 20 ? form(paths.action, session, "list", button("Ältere Vorgänge"), { jobs: String(jobOffset + 20), files: String(fileOffset) }) : ""}</div>`;
    html(response, nonce, "Signatur und Zustellnachweis", `
      <p>${scope.module === "estate" ? "Immobilienobjekt" : "Kontakt"} ${scope.recordId}</p>
      ${message ? `<p role="status">${escapeHtml(message)}</p>` : ""}<section><h2>Dokument senden</h2>${newJob}${fileButtons}</section>
      <h2>Meine Vorgänge</h2>${jobCards || "<p>Hier sind noch keine Vorgänge vorhanden.</p>"}${jobButtons}`);
  }

  async function archiveJob(id: string, view: View, crm: OnOffice): Promise<void> {
    await workflow.exclusively(id, view.user, view.scope, async (job, save) => {
      if (!job.document.completed || job.archive) return;
      const pdf = await workflow.evidence(job, "pdf");
      if (!job.activityId) {
        job.archive = "creating";
        save();
        const reference = job.document.requestId ?? job.document.documentId;
        job.activityId = await crm.createActivity(view.scope, `BlockSign: ${workflowStatus(job)}. Referenz ${reference}.`);
        delete job.archive;
        save();
      }
      const uploadId = await crm.stagePdf(pdf.content);
      job.archive = "attaching";
      save();
      job.archiveFileId = String(await crm.attachPdf(job.activityId, "BlockSign-" + pdf.name, uploadId));
      job.archive = "done";
      save();
    });
  }

  return createServer(async (request, response) => {
    const nonce = randomBytes(18).toString("base64");
    headers(response, nonce, frameOrigins.join(" "));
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
          html(response, nonce, "BlockSign aktivieren", form(paths.action, session, "activate",
            '<label>onOffice API-Schlüssel<input type="password" name="secret" autocomplete="off" maxlength="512" required></label><button>Freischalten</button>'));
          return;
        }
        const scope = readScope(url.searchParams);
        const credentials = store.credentials();
        if (!scope || !credentials) {
          html(response, nonce, "BlockSign öffnen", "<p>Aktivieren Sie den Dienst und öffnen Sie ihn aus einem Kontakt oder Immobilienobjekt.</p>", 422);
          return;
        }
        const crm = new OnOffice(credentials, launch, crmFetch);
        if (await checkAccess(response, nonce, scope, crm)) await showService(response, nonce, { ...launch, scope }, crm);
        return;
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
        if (!secret || secret.length > 512 || activating) throw new Error("Cannot activate");
        const credentials = { token: session.token, secret };
        activating = true;
        try {
          await new OnOffice(credentials, session, crmFetch).activate(session.cacheId);
          store.activate(credentials);
        } finally {
          activating = false;
        }
        html(response, nonce, "BlockSign ist aktiv", `<script nonce="${nonce}">for(const origin of ${JSON.stringify(frameOrigins)}) window.parent.postMessage("active", origin)</script>`);
        return;
      }
      const credentials = store.credentials();
      if (session.kind !== "service" || !credentials) throw new Error("Not activated");
      const { user, scope } = session;
      const crm = new OnOffice(credentials, session, crmFetch);
      if (!(await checkAccess(response, nonce, scope, crm))) return;
      const fileOffset = Math.min(positiveId(fields.get("files")), 1_000_000);
      const jobOffset = Math.min(positiveId(fields.get("jobs")), 1_000_000);
      let message = "";
      if (action === "start") {
        const fileId = positiveId(fields.get("file"));
        if (!fileId) throw new Error("Missing file");
        const { email, placement, signer } = setting(fields);
        const job = await workflow.start(session.nonce, user, scope, email, placement, () => crm.download(scope, fileId), signer);
        try {
          await workflow.advance(job.id, user, scope);
        } catch {
          message = "Der Versand konnte nicht vollständig bestätigt werden. Prüfen Sie den Vorgangsstatus.";
        }
      } else if (action !== "list") {
        const job = store.get(fields.get("job") ?? "", user, scope);
        if (!job) {
          html(response, nonce, "Vorgang nicht gefunden", "", 404);
          return;
        }
        if (action === "pdf" || action === "audit") {
          await sendEvidence(response, workflow, job, action);
          return;
        }
        if (action === "refresh" || action === "archive") {
          try {
            if (action === "refresh") await workflow.advance(job.id, user, scope);
            else await archiveJob(job.id, session, crm);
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

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const url = new URL(env.ONOFFICE_PUBLIC_URL ?? "");
  const providerSecret = env.ONOFFICE_PROVIDER_SECRET;
  const customer = env.ONOFFICE_CUSTOMER_WEB_ID;
  const apiKey = credentialFor("onoffice", env);
  const storageDir = env.ONOFFICE_STORAGE_DIR;
  const key = Buffer.from(env.ONOFFICE_STORAGE_KEY ?? "", "base64");
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password
      || !providerSecret || !customer || !apiKey || !storageDir || key.length !== 32) {
    throw new Error("Invalid onOffice configuration. See plugins/onoffice/README.md.");
  }
  if (checkOnly) return false;
  process.umask(0o077);
  const store = new Store(resolve(storageDir), key, customer);
  createApp({ origin: url.origin, providerSecret, customer }, store, transport(apiKey))
    .listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
