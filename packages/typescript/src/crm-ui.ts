import type { IncomingMessage, ServerResponse } from "node:http";
import type { FileEntry, Job } from "./crm-store.ts";
import { placement } from "./blocksign.ts";
import { type CrmWorkflow, levelLabels, workflowStatus } from "./crm-workflow.ts";

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));
}

export function headers(response: ServerResponse, nonce: string, frameAncestors: string): void {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Security-Policy",
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors ${frameAncestors}`);
}

export function html(response: ServerResponse, nonce: string, title: string, body: string, status = 200): void {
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
.filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.5rem}
.check,.list-nav{display:flex;align-items:center;gap:.65rem}.check input{width:auto;margin:0}
.list-nav{flex-wrap:wrap;gap:1rem}.list-nav a,.record-link strong{color:#173e87}
.record-link{display:block;color:inherit;text-decoration:none;padding:.75rem .4rem;border-top:1px solid #d5deeb;overflow-wrap:anywhere}
.record-link:hover,.record-link:focus{background:#edf4ff}.record-link strong{text-decoration:underline}
.record-link span{display:block;color:#475569;font-size:.95rem}.record-link+nav{margin-top:1rem}
details summary{cursor:pointer;color:#173e87;margin-bottom:1rem}main{overflow-wrap:anywhere}
fieldset[hidden],fieldset[hidden]+p{display:none}
[role=alert]{padding:.75rem 1rem;background:#fff2df;border-left:4px solid #aa5700;color:#6b3600}
@media(max-width:30rem){body{padding:1rem}h1{font-size:1.55rem}fieldset label{min-width:4rem}.actions form,button{width:100%}}
</style></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main>
<script nonce="${nonce}">
  for (const type of document.querySelectorAll('select[name="document_type"]')) {
    const position = type.form.querySelector('[data-position]');
    if (!position) continue;
    function updatePosition() {
      position.hidden = position.disabled = type.value === "pod";
    }
    type.addEventListener("change", updatePosition);
    window.addEventListener("pageshow", updatePosition);
    updatePosition();
  }
</script></body></html>`);
}

function hidden(name: string, value: string): string {
  return `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
}

export function form(actionPath: string, session: string, action: string, body: string, fields: Record<string, string> = {}): string {
  return `<form action="${actionPath}" method="post">${hidden("session", session)}${hidden("action", action)}${Object.entries(fields)
    .map(([name, value]) => hidden(name, value)).join("")}${body}</form>`;
}

export async function formData(request: IncomingMessage): Promise<URLSearchParams> {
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


function button(label: string): string {
  return `<button>${escapeHtml(label)}</button>`;
}

export function inviteForm(
  actionPath: string, session: string, files: FileEntry[], sourceLabel: string, fields: Record<string, string> = {},
  fileId?: string, recipient = "", preview = false,
): string {
  if (!files.length) return "<p>Auf dieser Seite sind keine PDFs verfügbar.</p>";
  const source = fileId ? hidden("file", fileId) + `<p><strong>${escapeHtml(files[0].name)}</strong></p>`
    : `<label>${escapeHtml(sourceLabel)}<select name="file" required><option value="">Dokument auswählen</option>${files.map((file) => `<option value="${escapeHtml(String(file.id))}">${escapeHtml(file.name)}</option>`).join("")}</select></label>`;
  return form(actionPath, session, "start", `${source}
    ${preview ? '<p><button name="intent" value="preview" formnovalidate>Original-PDF prüfen</button></p>' : ""}
    <label>Empfänger-E-Mail<input name="email" type="email" maxlength="254" ${recipient ? `value="${escapeHtml(recipient)}" ` : ""}required></label>
    <label>Vorname (optional)<input name="signer_firstname" maxlength="100"></label>
    <label>Nachname (optional)<input name="signer_lastname" maxlength="100"></label>
    <label>Dokumenttyp<select name="document_type">
      <option value="signature">Signatur</option>
      <option value="pod">Zustellnachweis (PoD)</option>
    </select></label>
    <label>Signaturstufe<select name="level">${Object.entries(levelLabels).map(([level, label]) => `<option value="${level}">${label}</option>`).join("")}</select></label>
    <p>BlockSign prüft vor der Bestätigung, ob für die gewählte Stufe eine Registrierung erforderlich ist.</p>
    <fieldset data-position><legend>Signaturposition auf dem PDF</legend>
    <label>Seite<input type="number" name="page" min="1" step="1" value="1" required></label>
    <label>X<input type="number" name="x" min="0" step="any" value="50" required></label>
    <label>Y<input type="number" name="y" min="0" step="any" value="50" required></label></fieldset>
    <p>Die Position wird ab der linken oberen Ecke der Seite gemessen. Für PoD ist sie ohne Bedeutung.</p>${preview
      ? '<button name="intent" value="send">BlockSign-Einladung senden</button>' : button("BlockSign-Einladung senden")}`, fields);
}

export function jobCard(
  actionPath: string, session: string, job: Job, fields: Record<string, string>, archiveLabel: string, archiveStatus: string,
  canCheckArchive = false,
): string {
  const values = { ...fields, job: job.id };
  const action = (name: string, label: string) => form(actionPath, session, name, button(label), values);
  const completed = job.document.completed;
  const spec = placement(job.document.placement);
  const refresh = completed || job.stopped || job.document.phase.endsWith("_pending_review") ? "" : action("refresh", "Status aktualisieren");
  const download = completed ? action("pdf", "PDF herunterladen") : "";
  const audit = completed && spec.document_type === "signature" ? action("audit", "Audit-Trail herunterladen") : "";
  const archive = completed && !job.archive && archiveLabel ? action("archive", archiveLabel) : "";
  const checkArchive = canCheckArchive ? action("check-archive", "Ablage prüfen") : "";
  const inReview = job.document.phase.endsWith("_pending_review") || job.document.phase === "verify_send"
    || job.archive === "creating" || job.archive === "attaching";
  const reference = inReview ? `<p>Referenz ${escapeHtml(job.document.requestId ?? job.document.documentId ?? job.id)}</p>` : "";
  return `<section><p><strong>${escapeHtml(job.source.name)}</strong><br>${escapeHtml(job.email)} · ${spec.document_type === "pod" ? "Zustellnachweis · " : ""}${levelLabels[spec.signature_level]}</p>
    <p>${workflowStatus(job)}</p>${archiveStatus ? `<p>${escapeHtml(archiveStatus)}</p>` : ""}${reference}
    <div class="actions">${refresh}${download}${audit}${archive}${checkArchive}</div></section>`;
}

export async function sendEvidence(response: ServerResponse, workflow: CrmWorkflow, job: Job, kind: "pdf" | "audit"): Promise<void> {
  const file = await workflow.evidence(job, kind);
  response.writeHead(200, {
    "Content-Type": kind === "pdf" ? "application/pdf" : "application/json",
    "Content-Disposition": `attachment; filename="${file.name}"`,
    "Content-Length": file.content.length,
  });
  response.end(file.content);
}
