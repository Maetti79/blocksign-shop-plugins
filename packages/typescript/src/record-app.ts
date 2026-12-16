import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import { sha256, type Transport } from "./blocksign.ts";
import type { FileEntry, Job, RecordScope, Store } from "./crm-store.ts";
import { escapeHtml, formData, headers, html, inviteForm, jobCard, sendEvidence } from "./crm-ui.ts";
import { CrmWorkflow, setting } from "./crm-workflow.ts";
import { archiveLimit, pdf } from "./record-api.ts";

type RecordId = RecordScope["recordId"];
type Config = {
  origin: string; proxySecret: string; name: string; path: string; recordLabel: string; idLabel: string;
  verifySendOnRetry?: boolean; archiveSizeLimit?: number; preview?: boolean; documentHint?: string; idMaxLength?: number;
  stableInvitationKey?: boolean;
  archiveActionText?: string; archiveDoneText?: string; archivePendingText?: string;
};
export type Records = {
  id: (query: URLSearchParams) => RecordId | undefined;
  lookup?: (session: string, fields?: URLSearchParams) => Promise<string>;
  title: (id: RecordId) => Promise<string | { title: string; recipient: string }>;
  files: (id: RecordId, page: number) => Promise<{ files: FileEntry[]; hasNext: boolean }>;
  source: (id: RecordId, fileId: string, page: number) => Promise<{ file: FileEntry; pdf: Buffer }>;
  archive: (id: RecordId, name: string, content: Buffer) => Promise<void | string>;
  findArchive: (id: RecordId, name: string, hash: string, fileId?: string) => Promise<boolean>;
};
// A sales document is itself the source PDF. It may become read-only while
// the operator still needs to check a request or retrieve its evidence.
export type SalesDocuments = Pick<Records, "id" | "source"> & {
  browse: (query: URLSearchParams) => Promise<string>;
  detail: (id: RecordId) => Promise<{ title: string; file?: FileEntry; notice: string; permalink: string }>;
};
type View = {
  user: string; scope: RecordScope; nonce: string; expires: number; filePage: number; jobPage: number;
  fileId?: string; choices?: string[]; instance?: string;
};
type Lookup = { user: string; expires: number; lookup: string };

function page(value: string | null): number {
  return value && /^[1-9][0-9]{0,3}$/.test(value) ? Number(value) : 1;
}

function archiveTitle(job: Job): string {
  const kind = job.document.placement.signature_level === "pod" ? "Zustellnachweis" : "Signatur";
  return `BlockSign ${kind} ${job.id}.pdf`;
}

export function createRecordApp(config: Config, store: Store, blocksign: Transport, records: Records | SalesDocuments) {
  const { name, path, recordLabel, idLabel, origin } = config;
  const actions = path + "/action";
  const proxyDigest = Buffer.from(sha256(Buffer.from(config.proxySecret)), "hex");
  const workflow = new CrmWorkflow(store, blocksign, { verifySendOnRetry: config.verifySendOnRetry });
  const starting = new Set<string>();
  // Preview hashes live only for this process. Invalidate those forms on restart.
  const instance = config.preview ? randomUUID() : undefined;
  const previews = new Map<string, { file: string; hash: string }>();

  function recordUrl(id: RecordId, files: number, jobs: number, error = false): string {
    return path + "?" + new URLSearchParams({
      record: String(id), files: String(files), jobs: String(jobs), ...(error ? { error: "1" } : {}),
    });
  }

  async function showRecord(response: ServerResponse, nonce: string, user: string, id: RecordId, query: URLSearchParams) {
    const filePage = page(query.get("files"));
    const jobPage = page(query.get("jobs"));
    let title: string, files: FileEntry[], hasNext = false, details = "", recipient = "";
    let fileId: string | undefined;
    if ("detail" in records) {
      if (filePage !== 1) throw new Error("Invalid page");
      const doc = await records.detail(id);
      title = doc.title;
      files = doc.file ? [doc.file] : [];
      fileId = doc.file && String(doc.file.id);
      details = `<p><a href="${escapeHtml(doc.permalink)}" target="_blank" rel="noopener noreferrer">In ${name} öffnen</a></p>
        <p>${escapeHtml(doc.notice)}</p>`;
    } else {
      const record = await records.title(id);
      title = typeof record === "string" ? record : record.title;
      if (typeof record !== "string") recipient = record.recipient;
      ({ files, hasNext } = await records.files(id, filePage));
    }
    const scope = { module: path, recordId: id };
    const jobs = store.list(user, scope, (jobPage - 1) * 20);
    const choices = config.preview ? files.map((item) => String(item.id)) : undefined;
    const view = store.session<View>({ user, scope, filePage, jobPage, fileId, choices, instance, nonce: randomUUID(), expires: Date.now() + 15 * 60_000 });
    const link = (label: string, f: number, j: number) => `<a href="${escapeHtml(recordUrl(id, f, j))}">${label}</a>`;
    const cards = jobs.map((job) => jobCard(
      actions, view, job, {}, "archive" in records ? (config.archiveActionText ?? `In ${name} ablegen`) : "",
      job.archive === "done" ? (config.archiveDoneText ?? `PDF in ${name} abgelegt.`)
        : job.archive ? (config.archivePendingText ?? "Ablage noch nicht bestätigt.") : "",
      job.archive === "attaching" && Boolean(job.archiveHash),
    )).join("");
    const sender = "detail" in records && !files.length ? "" : `<section><h2>Dokument senden</h2>
      ${config.documentHint ? `<p>${escapeHtml(config.documentHint)}</p>` : ""}
      ${recipient && files.length ? "<p>Bitte prüfen Sie die E-Mail-Adresse aus der Kundenakte vor dem Versand.</p>" : ""}
      ${inviteForm(actions, view, files, "PDF auswählen", {}, fileId, recipient, config.preview)}
      <div class="actions">
      ${filePage > 1 ? link("Vorherige Dateien", filePage - 1, jobPage) : ""}
      ${hasNext && filePage < 9999 ? link("Weitere Dateien", filePage + 1, jobPage) : ""}</div></section>`;
    html(response, nonce, `BlockSign für ${name}`, `
      <p>${recordLabel} ${escapeHtml(title || String(id))} · <a href="${path}">Datensatz wechseln</a></p>
      ${query.has("error") ? '<p role="status">Die Aktion konnte nicht abgeschlossen werden. Prüfen Sie die Auswahl und den Vorgangsstatus.</p>' : ""}
      ${details}
      ${(fileId || config.preview) && jobs.length && files.length ? `<details><summary>${fileId ? "Weitere Einladung für diesen Beleg" : "Weitere Einladung erstellen"}</summary>${sender}</details>` : sender}
      <h2>Meine Vorgänge</h2>${cards || "<p>Hier sind noch keine Vorgänge vorhanden.</p>"}
      <div class="actions">
      ${jobPage > 1 ? link("Neuere Vorgänge", filePage, jobPage - 1) : ""}
      ${jobs.length === 20 && jobPage < 9999 ? link("Ältere Vorgänge", filePage, jobPage + 1) : ""}</div>
      ${config.preview && files.length ? `<script nonce="${nonce}">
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

  async function archive(job: Job, save: () => void, id: RecordId, checkOnly: boolean) {
    if (!("archive" in records)) throw new Error("Read-only integration");
    if (!job.document.completed || job.archive === "done") return;
    const filename = archiveTitle(job);
    if (!checkOnly && !job.archive) {
      const { content } = await workflow.evidence(job, "pdf");
      const confirmed = pdf(content, config.archiveSizeLimit ?? archiveLimit);
      job.archiveHash = sha256(confirmed);
      job.archive = "attaching";
      save();
      const fileId = await records.archive(id, filename, confirmed);
      if (fileId) {
        job.archiveFileId = fileId;
        save();
      }
    }
    if (job.archive === "attaching" && job.archiveHash && await records.findArchive(id, filename, job.archiveHash, job.archiveFileId)) {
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
      const url = new URL(request.url, origin);
      // Keep search terms out of URLs and bind lookup forms to this operator.
      const lookup = async (fields?: URLSearchParams) => {
        if (!("lookup" in records) || !records.lookup) throw new Error("No search available");
        const session = store.session<Lookup>({ user, lookup: path, expires: Date.now() + 15 * 60_000 });
        html(response, nonce, `BlockSign für ${name}`, await records.lookup(session, fields));
      };
      if (request.method === "GET" && url.pathname === path) {
        const id = records.id(url.searchParams);
        if (id !== undefined) {
          await showRecord(response, nonce, user, id, url.searchParams);
          return;
        }
        if ("browse" in records) {
          html(response, nonce, `BlockSign für ${name}`, await records.browse(url.searchParams));
          return;
        }
        if (records.lookup) return await lookup();
        html(response, nonce, `BlockSign für ${name}`, `<section><h2>Datensatz öffnen</h2>
          <form method="get" action="${path}"><label>${idLabel}<input name="record" required maxlength="${config.idMaxLength ?? 36}"></label>
          <button>Dokumente anzeigen</button></form></section>`, url.search ? 422 : 200);
        return;
      }
      if (request.method !== "POST" || url.pathname !== actions || url.search) {
        html(response, nonce, "Seite nicht gefunden", `<p><a href="${path}">Zu BlockSign</a></p>`, 404);
        return;
      }
      const requestOrigin = request.headers.origin;
      if (requestOrigin !== origin && requestOrigin !== "null" && requestOrigin !== undefined
          || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers["content-type"] ?? "")) {
        html(response, nonce, "Aufruf ungültig", "", 403);
        return;
      }
      const fields = await formData(request);
      let view: View | Lookup | undefined;
      try {
        view = store.readSession<View | Lookup>(fields.get("session") ?? "");
      } catch {
        // Only forms issued to the current operator and integration are valid.
      }
      if (!view || view.user !== user || Date.now() >= view.expires
          || ("lookup" in view ? view.lookup !== path || fields.get("action") !== "lookup" : view.scope.module !== path)) {
        html(response, nonce, "Formular abgelaufen oder ungültig", `<p><a href="${path}">Datensatz erneut öffnen</a></p>`, 403);
        return;
      }
      if ("lookup" in view) return await lookup(fields);
      const { scope, filePage, jobPage } = view;
      const id = scope.recordId;
      const currentFile = "detail" in records ? (await records.detail(id)).file : undefined;
      if ("title" in records) await records.title(id);
      let error = false;
      try {
        const action = fields.get("action");
        if (action === "start") {
          const selection = fields.get("file") ?? "";
          if (config.preview && (view.instance !== instance || !view.choices?.includes(selection))) throw new Error("Invalid selection");
          if ("detail" in records && (!currentFile || view.fileId !== currentFile.id || view.fileId !== fields.get("file"))) {
            throw new Error("Source changed");
          }
          if (!starting.has(view.nonce)) {
            starting.add(view.nonce);
            try {
              const { nonce, expires } = view;
              if (config.preview && fields.get("intent") === "preview") {
                const original = await records.source(id, selection, filePage);
                if (!previews.has(nonce)) setTimeout(() => previews.delete(nonce), expires - Date.now()).unref();
                previews.set(nonce, { file: selection, hash: sha256(original.pdf) });
                response.writeHead(200, {
                  "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="Original.pdf"',
                  "Content-Length": original.pdf.length,
                });
                response.end(original.pdf);
                return;
              }
              if (config.preview && fields.get("intent") !== "send") throw new Error("Missing send confirmation");
              const { email, placement, signer } = setting(fields);
              const preview = previews.get(nonce);
              const loadSource = async () => {
                const source = await records.source(id, selection, filePage);
                if (preview && (preview.file !== selection || preview.hash !== sha256(source.pdf))) {
                  throw new Error("The reviewed PDF changed");
                }
                return source;
              };
              const original = config.stableInvitationKey ? await loadSource() : undefined;
              const jobId = original ? sha256(Buffer.from(JSON.stringify([
                "record-v1", user, path, String(id), String(original.file.id), sha256(original.pdf),
                email.toLowerCase(), placement,
              ]))) : nonce;
              const start = async () => {
                const job = await workflow.start(jobId, user, scope, email, placement, original ? async () => original : loadSource, signer);
                await workflow.advance(job.id, user, scope);
              };
              if (!config.stableInvitationKey) await start();
              else if (!starting.has(jobId)) {
                starting.add(jobId);
                try { await start(); } finally { starting.delete(jobId); }
              }
            } finally {
              starting.delete(view.nonce);
            }
          }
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
          if (action === "refresh") {
            // A refresh may still send an invitation after a temporary failure.
            if ("detail" in records && !["status", "delivery_status", "verify_send"].includes(job.document.phase)
                && currentFile?.id !== job.source.id) throw new Error("Source changed");
            await workflow.advance(job.id, user, scope);
          } else if (action === "archive" || action === "check-archive") {
            await workflow.exclusively(job.id, user, scope, (current, save) => archive(current, save, id, action === "check-archive"));
          } else throw new Error("Unknown action");
        }
      } catch {
        error = true;
      }
      response.writeHead(303, { Location: recordUrl(id, filePage, jobPage, error) });
      response.end();
    } catch {
      if (response.headersSent) response.destroy();
      else html(response, nonce, "Vorgang nicht möglich", `<p>Prüfen Sie die Datensatz-ID und die API-Berechtigung. <a href="${path}">Zur Übersicht</a></p>`, 422);
    }
  });
}
