import { credentialFor } from "../../../packages/typescript/src/connect.ts";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256, transport, type Transport } from "../../../packages/typescript/src/blocksign.ts";
import { Store, type Job, type RecordScope } from "../../../packages/typescript/src/crm-store.ts";
import { escapeHtml, formData, headers, html, inviteForm, jobCard, sendEvidence } from "../../../packages/typescript/src/crm-ui.ts";
import { CrmWorkflow, setting } from "../../../packages/typescript/src/crm-workflow.ts";
import { Nextcloud, NextcloudError, type ArchivedFile } from "./nextcloud.ts";

type Config = {
  origin: string; proxySecret: string; baseUrl: string; username: string; appPassword: string;
  folder: string; archiveFolder: string;
};
type View = { user: string; nonce: string; expires: number; revisions?: Record<string, string> };

const root = "/nextcloud";
const actions = root + "/action";
const ttl = 15 * 60_000;
const messages = {
  auth: "Nextcloud hat die Anmeldedaten abgelehnt. Prüfen Sie Benutzername und App-Passwort.",
  permission: "Nextcloud hat den Zugriff abgelehnt. Prüfen Sie die Lese- und Schreibrechte des Vertragsordners.",
  missing: "Der konfigurierte Nextcloud-Ordner oder die ausgewählte Datei ist nicht mehr verfügbar.",
  changed: "Die Dateiauswahl hat sich geändert. Prüfen Sie das PDF und wählen Sie es erneut aus.",
  size: "Das PDF oder die Serverantwort ist zu groß. Für den Versand gelten 10 MiB.",
  pdf: "Die ausgewählte Datei ist kein vollständiges PDF.",
  quota: "Das Nextcloud-Speicherkontingent reicht für die Ablage nicht aus.",
  conflict: "Am Ziel liegt bereits eine andere Datei mit demselben Nachweisnamen. Es wurde nichts überschrieben.",
  limit: "Nextcloud begrenzt die Anfragen. Warten Sie und prüfen Sie anschließend den Vorgang erneut.",
  invalid: "Prüfen Sie Empfänger, Verfahren und Signaturposition.",
  failed: "Die Aktion konnte nicht abgeschlossen werden. Prüfen Sie zuerst den Vorgangsstatus.",
};
type Message = keyof typeof messages;

function parseArchived(job: Job): ArchivedFile[] {
  if (!job.archiveFileId) return [];
  try {
    const files = JSON.parse(job.archiveFileId);
    return Array.isArray(files) && files.every((file) => typeof file?.path === "string" && /^[0-9a-f]{64}$/.test(file?.hash)) ? files : [];
  } catch {
    return [];
  }
}

export function createApp(config: Config, store: Store, blocksign: Transport, nextcloudFetch = fetch) {
  const proxyDigest = Buffer.from(sha256(Buffer.from(config.proxySecret)), "hex");
  const cloud = new Nextcloud(config.baseUrl, config.username, config.appPassword, config.folder, config.archiveFolder, nextcloudFetch);
  const workflow = new CrmWorkflow(store, blocksign, { verifySendOnRetry: true });
  const scope: RecordScope = { module: "nextcloud", recordId: config.folder || "/" };
  const starting = new Map<string, Promise<void>>();

  async function inviteOnce(view: View, fields: URLSearchParams): Promise<void> {
    const path = fields.get("file") ?? "";
    const revision = view.revisions?.[path];
    if (!revision) throw new NextcloudError("changed");
    let input;
    try { input = setting(fields); } catch { throw new Error("invalid"); }
    const id = sha256(Buffer.from(JSON.stringify([
      "nextcloud-v1", view.user, scope.recordId, path, revision, input.email.toLowerCase(), input.placement,
    ])));
    if (!starting.has(id)) {
      starting.set(id, (async () => {
        if (store.get(id, view.user, scope)) return;
        const job = await workflow.start(id, view.user, scope, input.email, input.placement, () => cloud.source(path, revision), input.signer);
        await workflow.advance(job.id, view.user, scope);
      })().finally(() => starting.delete(id)));
    }
    await starting.get(id);
  }

  async function show(response: ServerResponse, nonce: string, user: string, code?: string): Promise<void> {
    const files = await cloud.list();
    const jobs = store.list(user, scope, 0);
    const state: View = { user, nonce: randomUUID(), expires: Date.now() + ttl };
    const view = store.session(state);
    const revisions = Object.fromEntries(files.map(({ path, revision }) => [path, revision]));
    const invite = store.session<View>({ ...state, revisions });
    const alert = code && Object.hasOwn(messages, code) ? `<p role="alert">${escapeHtml(messages[code as Message])}</p>` : "";
    const cards = jobs.map((job) => jobCard(
      actions, view, job, {}, "Nachweise in Nextcloud ablegen",
      job.archive === "done" ? "Signiertes PDF und vorhandener Audit-Trail wurden im Nachweisordner abgelegt."
        : job.archive ? "Ablage noch nicht vollständig bestätigt. Prüfen Sie die gespeicherten Dateien in Nextcloud." : "",
      job.archive === "attaching" && parseArchived(job).length > 0,
    )).join("");
    html(response, nonce, "BlockSign für Nextcloud", `${alert}<p>Vertragsordner <strong>${escapeHtml(config.folder || "/")}</strong></p>
      <section><h2>Dokument senden</h2>${inviteForm(actions, invite, files, "PDF aus Nextcloud")}</section>
      <h2>Meine Vorgänge</h2>${cards || "<p>Hier sind noch keine Vorgänge vorhanden.</p>"}
      ${files.length ? `<script nonce="${nonce}">
        const level=document.querySelector('select[name="level"]');const position=level.form.querySelector('fieldset');
        function update(){position.hidden=position.disabled=level.value==='pod'}
        level.addEventListener('change',update);window.addEventListener('pageshow',update);update();
      </script>` : ""}`);
  }

  async function archive(job: Job, save: () => void, checkOnly: boolean): Promise<void> {
    if (!job.document.completed || job.archive === "done") return;
    let archived = parseArchived(job);
    if (!checkOnly && !job.archive) {
      const delivery = job.document.placement.signature_level === "pod";
      const paths = cloud.archivePaths(String(job.source.id), job.id, delivery);
      const pdf = await workflow.evidence(job, "pdf");
      const files = [{ path: paths.pdf, content: pdf.content, contentType: "application/pdf" }];
      if (!delivery && paths.audit) {
        const audit = await workflow.evidence(job, "audit");
        files.push({ path: paths.audit, content: audit.content, contentType: "application/json" });
      }
      archived = files.map((file) => ({ path: file.path, hash: sha256(file.content) }));
      job.archive = "attaching";
      job.archiveFileId = JSON.stringify(archived);
      save();
      try {
        await cloud.archive(files);
      } catch (error) {
        if (error instanceof NextcloudError && error.code !== "failed") {
          delete job.archive;
          delete job.archiveFileId;
          save();
        }
        throw error;
      }
    }
    if (archived.length) {
      const complete = (await Promise.all(archived.map((file) => cloud.matches(file)))).every(Boolean);
      if (complete) job.archive = "done";
      else if (checkOnly) {
        delete job.archive;
        delete job.archiveFileId;
      }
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
      if (!request.url?.startsWith("/") || request.url.startsWith("//")) throw new Error("invalid");
      const url = new URL(request.url, config.origin);
      if (request.method === "GET" && url.pathname === root) {
        await show(response, nonce, user, url.searchParams.get("error") ?? undefined);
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
      try { view = store.readSession<View>(fields.get("session") ?? ""); } catch { /* Invalid scoped form. */ }
      if (!view || view.user !== user || Date.now() >= view.expires) {
        html(response, nonce, "Formular abgelaufen oder ungültig", `<p><a href="${root}">Ordner erneut öffnen</a></p>`, 403);
        return;
      }
      let error: Message | undefined;
      try {
        const action = fields.get("action");
        if (action === "start") {
          await inviteOnce(view, fields);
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
            await workflow.exclusively(job.id, user, scope, (current, save) => archive(current, save, action === "check-archive"));
          } else throw new Error("invalid");
        }
      } catch (cause) {
        if (cause instanceof NextcloudError) error = cause.code;
        else if (cause instanceof Error && cause.message === "invalid") error = "invalid";
        else error = "failed";
      }
      response.writeHead(303, { Location: root + (error ? "?error=" + error : "") });
      response.end();
    } catch (cause) {
      const code = cause instanceof NextcloudError ? cause.code : "failed";
      const status = code === "auth" ? 401 : code === "permission" ? 403 : code === "limit" ? 429 : 422;
      html(response, nonce, "Vorgang nicht möglich", `<p>${escapeHtml(messages[code])} <a href="${root}">Zur Übersicht</a></p>`, status);
    }
  });
}

export async function start(env: NodeJS.ProcessEnv = process.env, checkOnly = false) {
  const invalid = (name: string): never => { throw new Error(`Fehlender oder ungültiger Wert für ${name}. Siehe plugins/nextcloud/README.md.`); };
  const required = (name: string) => env[name]?.trim() || invalid(name);
  const publicUrl = URL.parse(required("NEXTCLOUD_PUBLIC_URL")) ?? invalid("NEXTCLOUD_PUBLIC_URL");
  if (publicUrl.protocol !== "https:" || publicUrl.pathname !== "/" || publicUrl.search || publicUrl.hash || publicUrl.username || publicUrl.password) invalid("NEXTCLOUD_PUBLIC_URL");
  const storageKey = required("NEXTCLOUD_STORAGE_KEY");
  if (!/^[0-9a-f]{64}$/i.test(storageKey)) invalid("NEXTCLOUD_STORAGE_KEY");
  const config: Config = {
    origin: publicUrl.origin,
    proxySecret: required("NEXTCLOUD_PROXY_SECRET"),
    baseUrl: required("NEXTCLOUD_BASE_URL"),
    username: required("NEXTCLOUD_USERNAME"),
    appPassword: required("NEXTCLOUD_APP_PASSWORD"),
    folder: env.NEXTCLOUD_FOLDER?.trim() ?? "",
    archiveFolder: env.NEXTCLOUD_ARCHIVE_FOLDER?.trim() || "BlockSign",
  };
  if (checkOnly) {
    await new Nextcloud(config.baseUrl, config.username, config.appPassword, config.folder, config.archiveFolder).list();
    return true;
  }
  const store = new Store(resolve(required("NEXTCLOUD_STORAGE_DIR")), Buffer.from(storageKey, "hex"), `${config.baseUrl}:${config.username}:${config.folder}`, "nextcloud.sqlite");
  const server = createApp(config, store, transport(credentialFor("nextcloud", env)));
  server.on("close", () => store.close());
  server.listen(Number(env.PORT ?? 3000), env.HOST ?? "127.0.0.1");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
