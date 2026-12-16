import { credentialFor } from "../../../packages/typescript/src/connect.ts";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256, transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store, type Job } from "../../../packages/typescript/src/crm-store.ts";
import { escapeHtml, formData, headers, html, inviteForm, jobCard, sendEvidence } from "../../../packages/typescript/src/crm-ui.ts";
import { CrmWorkflow, setting } from "../../../packages/typescript/src/crm-workflow.ts";
import { ArchiveRejected, positiveId, Propstack, PropstackError, readScope, recordLabels, type Scope } from "./propstack.ts";

type Config = { origin: string; proxySecret: string; apiKey: string; downloadHosts: string[] };
type View = {
  user: string; scope: Scope; nonce: string; expires: number; filePage: number; jobPage: number;
  revisions?: Record<number, string>;
};
const root = "/propstack";
const actions = root + "/action";
const ttl = 15 * 60_000;
const pageLimit = 10_000;
const messages = {
  changed: "Die Dateiauswahl hat sich geändert. Prüfen Sie das PDF und wählen Sie es erneut aus.",
  host: "Der Download-Host ist nicht freigegeben. Lassen Sie PROPSTACK_DOWNLOAD_HOSTS prüfen.",
  size: "Das PDF ist zu groß. Die Grenze liegt bei 10 MiB für den Versand und 16 MiB für die Ablageprüfung.",
  pdf: "Die Datei ist kein vollständiges PDF. Prüfen Sie das Dokument in Propstack.",
  permission: "Propstack hat die Ablage abgelehnt. Prüfen Sie die Schreibrechte und starten Sie die Ablage erneut.",
  rejected: "Propstack hat die Ablage abgelehnt. Prüfen Sie die Datei und den Datensatz vor einem neuen Versuch.",
  limit: "Zu viele Anfragen an Propstack. Bitte warten Sie und prüfen Sie dann den Vorgangsstatus.",
  invalid: "Prüfen Sie Empfänger, Verfahren und Signaturposition.",
  failed: "Die Aktion konnte nicht abgeschlossen werden. Prüfen Sie zuerst den Vorgangsstatus.",
};
const options = Object.entries(recordLabels).map(([type, label]) => `<option value="${type}">${label}</option>`).join("");

function page(value: string | null): number {
  return Math.min(positiveId(value) || 1, pageLimit);
}

function caseUrl(scope: Scope, filePage: number, jobPage: number, error?: keyof typeof messages): string {
  return root + "?" + new URLSearchParams({
    case: scope.module, record: String(scope.recordId), files: String(filePage), jobs: String(jobPage),
    ...(error ? { error } : {}),
  });
}

function archiveTitle(job: Job): string {
  const kind = job.document.placement.signature_level === "pod" ? "Zustellnachweis" : "Signatur";
  return `BlockSign ${kind} ${job.id}.pdf`;
}

export function createApp(config: Config, store: Store, blocksign: Transport, propstackFetch = fetch) {
  const proxyDigest = Buffer.from(sha256(Buffer.from(config.proxySecret)), "hex");
  const crm = new Propstack(config.apiKey, config.downloadHosts, propstackFetch);
  const workflow = new CrmWorkflow(store, blocksign, { verifySendOnRetry: true });
  const starting = new Map<string, Promise<void>>();

  async function inviteOnce(view: View, fields: URLSearchParams): Promise<void> {
    const { user, scope, nonce, filePage } = view;
    if (store.get(nonce, user, scope)) return;
    const fileId = positiveId(fields.get("file"));
    const revision = view.revisions?.[fileId];
    if (!revision) throw new PropstackError("changed");
    let input;
    try {
      input = setting(fields);
    } catch {
      throw new PropstackError("invalid");
    }
    const job = await workflow.start(nonce, user, scope, input.email, input.placement,
      () => crm.source(scope, fileId, filePage, revision), input.signer);
    await workflow.advance(job.id, user, scope);
  }

  async function showCase(
    response: ServerResponse, nonce: string, user: string, scope: Scope, query: URLSearchParams,
  ): Promise<void> {
    const { title, recipient } = await crm.record(scope);
    const filePage = page(query.get("files"));
    const jobPage = page(query.get("jobs"));
    const { files, hasNext } = await crm.files(scope, filePage);
    const jobs = store.list(user, scope, (jobPage - 1) * 20);
    const state: View = { user, scope, filePage, jobPage, nonce: randomUUID(), expires: Date.now() + ttl };
    const view = store.session(state);
    const revisions = Object.fromEntries(files.map(({ id, revision }) => [id, revision]));
    const invite = store.session<View>({ ...state, revisions });
    const choices = files.map(({ id, name }) => ({ id, name: `ID ${id} · ${name}` }));
    const newJob = inviteForm(actions, invite, choices, "PDF aus Propstack", {}, undefined, recipient);
    const code = query.get("error");
    const message = code && Object.hasOwn(messages, code) ? messages[code as keyof typeof messages] : "";
    const link = (label: string, files: number, jobs: number) => `<a href="${escapeHtml(caseUrl(scope, files, jobs))}">${label}</a>`;
    const fileButtons = `<div class="actions">
      ${filePage > 1 ? link("Vorherige Dateien", filePage - 1, jobPage) : ""}
      ${hasNext && filePage < pageLimit ? link("Weitere Dateien", filePage + 1, jobPage) : ""}</div>`;
    const jobButtons = `<div class="actions">
      ${jobPage > 1 ? link("Neuere Vorgänge", filePage, jobPage - 1) : ""}
      ${jobs.length === 20 && jobPage < pageLimit ? link("Ältere Vorgänge", filePage, jobPage + 1) : ""}</div>`;
    const cards = jobs.map((job) => jobCard(
      actions, view, job, {}, "Privat in Propstack ablegen",
      job.archive === "done" ? "PDF privat in Propstack abgelegt."
        : job.archive ? `Ablage noch nicht bestätigt. Prüfen Sie die Datei „${archiveTitle(job)}“ in Propstack.` : "",
      job.archive === "attaching" && Boolean(job.archiveHash),
    )).join("");
    html(response, nonce, "Signatur und Zustellnachweis", `
      <p>${recordLabels[scope.module]} ${scope.recordId}${title ? " · " + escapeHtml(title) : ""} · <a href="${root}">Datensatz wechseln</a></p>
      ${message ? `<p role="alert">${escapeHtml(message)}</p>` : ""}
      <section><h2>Dokument senden</h2>
      ${recipient && files.length ? "<p>Die E-Mail-Adresse stammt aus dem Kontakt. Bitte vor dem Versand prüfen.</p>" : ""}
      ${newJob}${fileButtons}</section>
      <h2>Meine Vorgänge</h2>${cards || "<p>Hier sind noch keine Vorgänge vorhanden.</p>"}${jobButtons}
      ${files.length ? `<script nonce="${nonce}">
        const level = document.querySelector('select[name="level"]');
        const position = level.form.querySelector('fieldset');
        function updatePosition() {
          position.hidden = position.disabled = level.value === "pod";
        }
        level.addEventListener("change", updatePosition);
        window.addEventListener("pageshow", updatePosition);
        updatePosition();
      </script>` : ""}`);
  }

  async function archive(job: Job, save: () => void, scope: Scope, checkOnly: boolean): Promise<void> {
    if (!job.document.completed || job.archive === "done") return;
    const title = archiveTitle(job);
    if (!checkOnly && !job.archive) {
      const pdf = await workflow.evidence(job, "pdf");
      job.archiveHash = sha256(pdf.content);
      job.archive = "attaching";
      save();
      try {
        await crm.archive(scope, title, pdf.content);
      } catch (error) {
        if (error instanceof ArchiveRejected) {
          delete job.archive;
          delete job.archiveHash;
          save();
        }
        throw error;
      }
    }
    if (job.archive === "attaching" && job.archiveHash && await crm.findArchive(scope, title, job.archiveHash)) {
      job.archive = "done";
      save();
    }
  }

  return createServer(async (request, response) => {
    const nonce = randomBytes(18).toString("base64");
    headers(response, nonce, "'none'");
    try {
      const user = request.headers["x-blocksign-operator"];
      const key = request.headers["x-blocksign-proxy-key"];
      if (typeof user !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9@._+-]{0,127}$/.test(user)
          || typeof key !== "string" || !timingSafeEqual(proxyDigest, Buffer.from(sha256(Buffer.from(key)), "hex"))) {
        html(response, nonce, "Anmeldung erforderlich", "<p>Öffnen Sie BlockSign über den geschützten Teamzugang.</p>", 401);
        return;
      }
      if (!request.url?.startsWith("/") || request.url.startsWith("//")) throw new Error("Invalid URL");
      const url = new URL(request.url, config.origin);
      if (request.method === "GET" && url.pathname === root) {
        const scope = readScope(url.searchParams);
        if (scope) {
          await showCase(response, nonce, user, scope, url.searchParams);
          return;
        }
        html(response, nonce, "BlockSign für Propstack", `<section><h2>Datensatz öffnen</h2>
          <form method="get" action="${root}"><label>Datensatztyp<select name="case">${options}</select></label>
          <label>Interne Propstack-ID<input name="record" required inputmode="numeric" pattern="[1-9][0-9]*" maxlength="16"></label>
          <button>Dokumente anzeigen</button></form></section>`, url.search ? 422 : 200);
        return;
      }
      if (request.method !== "POST" || url.pathname !== actions || url.search) {
        html(response, nonce, "Seite nicht gefunden", `<p><a href="${root}">Zu BlockSign</a></p>`, 404);
        return;
      }
      const origin = request.headers.origin;
      if ((origin && origin !== "null" && origin !== config.origin)
          || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers["content-type"] ?? "")) {
        html(response, nonce, "Aufruf ungültig", "", 403);
        return;
      }
      const fields = await formData(request);
      let view: View | undefined;
      try {
        view = store.readSession<View>(fields.get("session") ?? "");
      } catch {
        // Only scoped forms issued to the current operator are valid.
      }
      if (!view || view.user !== user || Date.now() >= view.expires) {
        html(response, nonce, "Formular abgelaufen oder ungültig", `<p><a href="${root}">Datensatz erneut öffnen</a></p>`, 403);
        return;
      }
      const { scope, filePage, jobPage } = view;
      await crm.record(scope);
      let error: keyof typeof messages | undefined;
      let returnPage = jobPage;
      try {
        const action = fields.get("action");
        if (action === "start") {
          returnPage = 1;
          if (!starting.has(view.nonce)) {
            starting.set(view.nonce, inviteOnce(view, fields).finally(() => starting.delete(view.nonce)));
          }
          await starting.get(view.nonce);
        } else {
          const job = store.get(fields.get("job") ?? "", user, scope);
          if (!job) {
            html(response, nonce, "Vorgang nicht gefunden", "", 404);
            return;
          }
          if (action === "pdf" || action === "audit") {
            await sendEvidence(response, workflow, job, action);
            return;
          }
          if (action === "refresh") await workflow.advance(job.id, user, scope);
          else if (action === "archive" || action === "check-archive") {
            await workflow.exclusively(job.id, user, scope, (current, save) => archive(current, save, scope, action === "check-archive"));
          } else throw new Error("Unknown action");
        }
      } catch (cause) {
        error = cause instanceof PropstackError ? cause.code : "failed";
      }
      response.writeHead(303, { Location: caseUrl(scope, filePage, returnPage, error) });
      response.end();
    } catch (error) {
      if (response.headersSent) response.destroy();
      else if (error instanceof PropstackError && error.code === "limit") {
        html(response, nonce, "Bitte warten", `<p>${messages.limit} <a href="${root}">Zur Übersicht</a></p>`, 429);
      } else html(response, nonce, "Vorgang nicht möglich", `<p>Prüfen Sie die Datensatz-ID und die API-Berechtigung. <a href="${root}">Zur Übersicht</a></p>`, 422);
    }
  });
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  function invalid(name: string): never {
    throw new Error(`Fehlender oder ungültiger Wert für ${name}. Siehe plugins/propstack/README.md.`);
  }
  const required = (name: string) => env[name]?.trim() || invalid(name);
  const url = URL.parse(required("PROPSTACK_PUBLIC_URL"));
  if (!url || url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    invalid("PROPSTACK_PUBLIC_URL");
  }
  const apiKey = required("PROPSTACK_API_KEY");
  const proxySecret = required("PROPSTACK_PROXY_SECRET");
  if (!/^[0-9a-f]{64}$/i.test(proxySecret)) invalid("PROPSTACK_PROXY_SECRET");
  const blocksign = credentialFor("propstack", env);
  const directory = required("PROPSTACK_STORAGE_DIR");
  const key = Buffer.from(required("PROPSTACK_STORAGE_KEY"), "base64");
  if (key.length !== 32) invalid("PROPSTACK_STORAGE_KEY");
  const downloadHosts = required("PROPSTACK_DOWNLOAD_HOSTS").toLowerCase().split(",").map((host) => host.trim()).filter(Boolean);
  if (!downloadHosts.length || downloadHosts.some((host) => !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(host))) {
    invalid("PROPSTACK_DOWNLOAD_HOSTS");
  }
  const port = positiveId(env.PORT ?? "3000");
  if (!port || port > 65535) invalid("PORT");
  if (checkOnly) {
    if (!env.PROPSTACK_TEST_CONTACT_ID) return false;
    const recordId = positiveId(env.PROPSTACK_TEST_CONTACT_ID);
    if (!recordId) invalid("PROPSTACK_TEST_CONTACT_ID");
    await new Propstack(apiKey, downloadHosts).record({module:"client", recordId});
    return true;
  }
  process.umask(0o077);
  const store = new Store(resolve(directory), key, "propstack:" + url.origin, "propstack.sqlite");
  createApp({ origin: url.origin, apiKey, proxySecret, downloadHosts }, store, transport(blocksign))
    .listen(port, env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
