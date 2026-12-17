import { credentialFor } from "../../../packages/typescript/src/connect.ts";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store } from "../../../packages/typescript/src/crm-store.ts";
import { escapeHtml, form, formData, headers, html, inviteForm, jobCard, sendEvidence } from "../../../packages/typescript/src/crm-ui.ts";
import { CrmWorkflow, setting, workflowStatus } from "../../../packages/typescript/src/crm-workflow.ts";
import { Assfinet, authorize, callbackPath, caseLabels, caseScope, environments, exchange, uuid,
  type CaseRecord, type CaseScope, type Identity } from "./assfinet.ts";

type Config = {
  origin: string; clientId: string; clientSecret: string; environment: keyof typeof environments;
  license: string; storageHosts: string[]; archiveEnabled: boolean;
};
type View = { sessionId: string; scope: CaseScope; nonce: string };
const root = "/assfinet";
const actions = root + "/action";
const loginCookie = "__Host-blocksign-assfinet-login";
const sessionCookie = "__Host-blocksign-assfinet";
const caseOptions = Object.keys(caseLabels).map((label) => `<option value="${label}">${label}</option>`).join("");

function cookies(request: IncomingMessage): Map<string, string> {
  const values = (request.headers.cookie ?? "").split(/;\s*/).filter((entry) => entry.includes("="));
  return new Map(values.map((entry) => {
    const index = entry.indexOf("=");
    return [entry.slice(0, index), entry.slice(index + 1)];
  }));
}

function cookie(name: string, value: string, seconds: number): string {
  return `${name}=${value}; Path=/; Max-Age=${Math.max(0, seconds)}; Secure; HttpOnly; SameSite=Lax`;
}

function redirect(response: ServerResponse, location: string, cookies: string[] = []): void {
  if (cookies.length) response.setHeader("Set-Cookie", cookies);
  response.writeHead(303, { Location: location });
  response.end();
}

function caseUrl(scope: CaseScope, options: Record<string, string> = {}): string {
  return root + "?" + new URLSearchParams({ case: scope.module, record: scope.recordId, ...options });
}

function pageIndex(value: string | null): number {
  return value && /^\d{1,5}$/.test(value) ? Number(value) : 0;
}

export function createApp(config: Config, store: Store, blocksign: Transport, requestFetch = fetch) {
  const workflow = new CrmWorkflow(store, blocksign, { verifySendOnRetry: true });
  const remote = environments[config.environment];
  const sessions = new Map<string, Identity>();

  async function showCase(
    response: ServerResponse, nonce: string, sessionId: string, identity: Identity, crm: Assfinet, record: CaseRecord, query: URLSearchParams,
  ): Promise<void> {
    const filePage = pageIndex(query.get("files"));
    const jobPage = pageIndex(query.get("jobs"));
    const fileStart = filePage * 100;
    const available = await crm.files(record);
    const files = available.slice(fileStart, fileStart + 100);
    const scope = record.scope;
    const jobs = store.list(identity.subject, scope, jobPage * 20);
    const view = store.session<View>({ sessionId, scope, nonce: randomUUID() });
    const defaultFields = { files: String(filePage), jobs: String(jobPage) };
    const newJob = inviteForm(actions, view, files, "PDF aus assfinet", defaultFields);
    const fileButtons = `<div class="actions">
      ${filePage > 0 ? `<a href="${escapeHtml(caseUrl(scope, { ...defaultFields, files: String(filePage - 1) }))}">Vorherige Dateien</a>` : ""}
      ${available.length > fileStart + 100 ? `<a href="${escapeHtml(caseUrl(scope, { ...defaultFields, files: String(filePage + 1) }))}">Weitere Dateien</a>` : ""}</div>`;
    const cards = jobs.map((job) => jobCard(
      actions, view, job, defaultFields, config.archiveEnabled ? "In assfinet ablegen" : "",
      job.archive === "done" ? "PDF in assfinet abgelegt."
        : job.archive ? "Ablagestatus unklar. Bitte in assfinet prüfen." : "",
      job.archive === "attaching" && Boolean(job.archiveFileId),
    )).join("");
    const jobButtons = `<div class="actions">
      ${jobPage > 0 ? `<a href="${escapeHtml(caseUrl(scope, { ...defaultFields, jobs: String(jobPage - 1) }))}">Neuere Vorgänge</a>` : ""}
      ${jobs.length === 20 ? `<a href="${escapeHtml(caseUrl(scope, { ...defaultFields, jobs: String(jobPage + 1) }))}">Ältere Vorgänge</a>` : ""}</div>`;
    html(response, nonce, "Signatur und Zustellnachweis", `
      <p>${scope.module} ${escapeHtml(record.amsidnr)} · <a href="${root}">Datensatz wechseln</a></p>
      ${query.has("error") ? '<p role="status">Die Aktion konnte nicht vollständig bestätigt werden. Prüfen Sie den Vorgang.</p>' : ""}
      <section><h2>Dokument senden</h2>${newJob}${fileButtons}</section>
      <h2>Meine Vorgänge</h2>${cards || "<p>Hier sind noch keine Vorgänge vorhanden.</p>"}${jobButtons}`);
  }

  return createServer(async (request, response) => {
    const nonce = randomBytes(18).toString("base64");
    headers(response, nonce, "'none'");
    try {
      if (!request.url?.startsWith("/") || request.url.startsWith("//")) throw new Error("Invalid URL");
      const url = new URL(request.url, config.origin);
      const requestCookies = cookies(request);
      const sessionId = requestCookies.get(sessionCookie) ?? "";
      const now = Date.now();
      for (const [id, identity] of sessions) if (identity.until <= now) sessions.delete(id);
      const identity = sessions.get(sessionId);
      if (request.method === "GET" && url.pathname === root + "/login") {
        const { verifier, state, location } = authorize(config, remote.auth);
        const scope = caseScope(url.searchParams);
        const login = store.session({ verifier, state, scope, expires: now + 5 * 60_000 });
        redirect(response, location, [cookie(loginCookie, login, 300)]);
        return;
      }
      if (request.method === "GET" && url.pathname === callbackPath) {
        response.setHeader("Set-Cookie", cookie(loginCookie, "", 0));
        const login = store.readSession<{ verifier: string; state: string; scope?: CaseScope; expires: number }>(
          requestCookies.get(loginCookie) ?? "",
        );
        const code = url.searchParams.get("code");
        if (!code || code.length > 4096 || login.expires <= now || url.searchParams.get("state") !== login.state) {
          throw new Error("Invalid assfinet login");
        }
        if (sessions.size >= 1000 && !identity) throw new Error("Too many active assfinet sessions");
        const authenticated = await exchange(config, remote.auth, code, login.verifier, requestFetch);
        const id = randomBytes(32).toString("base64url");
        sessions.delete(sessionId);
        sessions.set(id, authenticated);
        redirect(response, login.scope ? caseUrl(login.scope) : root, [
          cookie(loginCookie, "", 0), cookie(sessionCookie, id, Math.floor((authenticated.until - Date.now()) / 1000)),
        ]);
        return;
      }
      if (request.method === "GET" && url.pathname === root && !identity) {
        const scope = caseScope(url.searchParams);
        const loginPath = root + "/login" + (scope ? "?" + new URLSearchParams({ case: scope.module, record: scope.recordId }) : "");
        html(response, nonce, "BlockSign für assfinet", `<p><a href="${escapeHtml(loginPath)}">Mit assfinet anmelden</a></p>`);
        return;
      }
      if (!identity) {
        html(response, nonce, "Anmeldung erforderlich", `<p><a href="${root}/login">Mit assfinet anmelden</a></p>`, 401);
        return;
      }
      const crm = new Assfinet(remote.api, identity, config.license, config.storageHosts, requestFetch);
      if (request.method === "GET" && url.pathname === root) {
        const scope = caseScope(url.searchParams);
        if (!scope) {
          const logout = store.session({ sessionId });
          html(response, nonce, "BlockSign für assfinet", `<section><h2>Datensatz öffnen</h2>
            <form method="get" action="${root}"><label>Datensatztyp<select name="case">${caseOptions}</select></label>
            <label>Datensatz-GUID<input name="record" required maxlength="36" placeholder="GUID des Datensatzes"></label>
            <button>Dokumente anzeigen</button></form></section>${form(actions, logout, "logout", "<button>Abmelden</button>")}`);
          return;
        }
        await showCase(response, nonce, sessionId, identity, crm, await crm.record(scope), url.searchParams);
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
        // The form must have been issued to the authenticated session.
      }
      if (view?.sessionId !== sessionId) {
        html(response, nonce, "Aufruf ungültig", "", 403);
        return;
      }
      const action = fields.get("action");
      if (action === "logout") {
        sessions.delete(sessionId);
        redirect(response, root, [cookie(sessionCookie, "", 0)]);
        return;
      }
      if (!view.scope || !view.nonce) throw new Error("Invalid case form");
      const { scope } = view;
      const user = identity.subject;
      const record = await crm.record(scope);
      const pages = { files: String(pageIndex(fields.get("files"))), jobs: String(pageIndex(fields.get("jobs"))) };
      try {
        if (action === "start") {
          const fileId = uuid(fields.get("file"));
          if (!fileId) throw new Error("Missing file");
          const { email, placement, signer } = setting(fields);
          const job = await workflow.start(view.nonce, user, scope, email, placement, () => crm.download(record, fileId), signer);
          await workflow.advance(job.id, user, scope);
        } else {
          const job = store.get(uuid(fields.get("job")), user, scope);
          if (!job) {
            html(response, nonce, "Vorgang nicht gefunden", `<p><a href="${root}">Zur Übersicht</a></p>`, 404);
            return;
          }
          if (action === "pdf" || action === "audit") {
            await sendEvidence(response, workflow, job, action);
            return;
          }
          if (action === "refresh") await workflow.advance(job.id, user, scope);
          else if (action === "check-archive") {
            await workflow.exclusively(job.id, user, scope, async (current, save) => {
              if (!current.document.completed || current.archive !== "attaching" || !current.archiveFileId) return;
              if (await crm.hasArchived(record, current.id, current.archiveFileId)) {
                current.archive = "done";
                save();
              }
            });
          } else if (action === "archive" && config.archiveEnabled) {
            await workflow.exclusively(job.id, user, scope, async (current, save) => {
              if (!current.document.completed || current.archive) return;
              const pdf = await workflow.evidence(current, "pdf");
              const name = "BlockSign-" + pdf.name;
              const fileId = await crm.upload(Buffer.from(pdf.content), name);
              current.archiveFileId = fileId;
              current.archive = "attaching";
              save();
              await crm.archive(record, current.id, fileId, workflowStatus(current) + " · BlockSign " + pdf.name);
              current.archive = "done";
              save();
            });
          } else throw new Error("Unknown action");
        }
      } catch {
        redirect(response, caseUrl(scope, { ...pages, error: "1" }));
        return;
      }
      redirect(response, caseUrl(scope, pages));
    } catch {
      if (response.headersSent) response.destroy();
      else html(response, nonce, "Vorgang nicht möglich", `<p>Prüfen Sie die Anmeldedaten oder die Datensatz-GUID. <a href="${root}">Zur Übersicht</a></p>`, 422);
    }
  });
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const url = new URL(env.ASSFINET_PUBLIC_URL ?? "");
  const clientId = env.ASSFINET_CLIENT_ID;
  const clientSecret = env.ASSFINET_CLIENT_SECRET;
  const environment = env.ASSFINET_ENV ?? "production";
  const license = env.ASSFINET_LICENSE;
  const storageHosts = (env.ASSFINET_DOWNLOAD_HOSTS ?? "").toLowerCase().split(",").map((host) => host.trim()).filter(Boolean);
  const apiKey = credentialFor("assfinet", env);
  const directory = env.ASSFINET_STORAGE_DIR;
  const key = Buffer.from(env.ASSFINET_STORAGE_KEY ?? "", "base64");
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password
      || !clientId || !clientSecret || !license || !apiKey || !directory || key.length !== 32
      || !Object.hasOwn(environments, environment) || !storageHosts.length
      || storageHosts.some((host) => !/^(?:[a-z0-9][a-z0-9-]*\.)+blob\.core\.windows\.net$/.test(host))) {
    throw new Error("Invalid assfinet configuration. See plugins/assfinet/README.md.");
  }
  if (checkOnly) return false;
  process.umask(0o077);
  const store = new Store(resolve(directory), key, environment + ":" + license, "assfinet.sqlite");
  createApp({
    origin: url.origin, clientId, clientSecret, environment: environment as keyof typeof environments, license, storageHosts,
    archiveEnabled: env.ASSFINET_ARCHIVE_ENABLED === "true",
  }, store, transport(apiKey)).listen(Number(env.PORT ?? "3000"), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
