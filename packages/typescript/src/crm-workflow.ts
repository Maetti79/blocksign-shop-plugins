import { advance, evidence, isDelivery, placement, sha256, signerName, type SignerName, type AdvanceOptions, type Level, type Placement, type Transport } from "./blocksign.ts";
import type { FileEntry, Job, RecordScope, Store } from "./crm-store.ts";

export const levelLabels: Record<Level, string> = {
  aes: "Einfache Signatur (EES)", fes: "Fortgeschrittene Signatur (FES)", qes: "Qualifizierte Signatur (QES)",
};

export function setting(fields: URLSearchParams): { email: string; placement: Placement; signer: SignerName } {
  const email = fields.get("email")?.trim() ?? "";
  const selected = fields.get("level")?.toLowerCase();
  const kind = fields.get("document_type")?.toLowerCase() ?? (selected === "pod" ? "pod" : "signature");
  const level = selected === "ees" || (selected === "pod" && kind === "pod") ? "aes" : selected;
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(email)
      || (kind !== "signature" && kind !== "pod") || !level || !Object.hasOwn(levelLabels, level)) throw new Error("Invalid recipient or request");
  const number = (key: string) => Number(fields.get(key)?.trim() || NaN);
  const signer = signerName({
    signer_firstname: fields.get("signer_firstname") ?? "",
    signer_lastname: fields.get("signer_lastname") ?? "",
  });
  return { email, signer, placement: placement({ document_type: kind,
    signature_level: level as Level, page: number("page"), x: number("x"), y: number("y"),
  }) };
}

export function workflowStatus(job: Job): string {
  if (job.document.completed) return isDelivery(job.document.placement) ? "Zustellung bestätigt" : "Unterschrift bestätigt";
  if (job.document.phase.endsWith("_pending_review")) return "Versandstatus unklar. Vorgang in BlockSign prüfen.";
  if (job.stopped) return "Vorgang beendet. Keine Bestätigung.";
  if (job.document.phase === "verify_send") return "Versand unklar. Status aktualisieren oder die Referenz in BlockSign prüfen. Keine neue Einladung starten.";
  if (["status", "delivery_status"].includes(job.document.phase)) return "Wartet auf Bestätigung";
  return "Versand ausstehend";
}

export class CrmWorkflow {
  private readonly store: Store;
  private readonly request: Transport;
  private readonly options: AdvanceOptions;
  private readonly busy = new Set<string>();

  constructor(store: Store, request: Transport, options: AdvanceOptions = {}) {
    this.store = store;
    this.request = request;
    this.options = options;
  }

  async start(
    id: string, user: string, scope: RecordScope, email: string, placement: Placement,
    source: () => Promise<{ file: FileEntry; pdf: Buffer }>, signer?: SignerName,
  ): Promise<Job> {
    const existing = this.store.get(id, user, scope);
    if (existing) return existing;
    const { file, pdf } = await source();
    this.store.insert({
      id, source: file, email,
      document: { file: String(file.id), hash: sha256(pdf), placement, signer: signerName(signer), phase: "upload", completed: false },
    }, user, scope, pdf);
    return this.store.get(id, user, scope)!;
  }

  async exclusively(
    id: string, user: string, scope: RecordScope, operate: (job: Job, save: () => void) => Promise<void>,
  ): Promise<void> {
    if (this.busy.has(id)) return;
    this.busy.add(id);
    try {
      const job = this.store.get(id, user, scope);
      if (!job) throw new Error("Missing CRM job");
      await operate(job, () => this.store.save(job, user, scope));
    } finally {
      this.busy.delete(id);
    }
  }

  async advance(id: string, user: string, scope: RecordScope): Promise<void> {
    await this.exclusively(id, user, scope, async (job, save) => {
      if (job.stopped || job.document.completed || job.document.phase.endsWith("_pending_review")) return;
      const pending = await advance(job.document, job.email, save, async () => this.store.original(id, user, scope), this.request, this.options);
      if (!pending && !job.document.completed && !job.document.phase.endsWith("_pending_review")) {
        job.stopped = true;
        save();
      }
    });
  }

  async evidence(job: Job, kind: "pdf" | "audit"): Promise<{ name: string; content: Buffer }> {
    const [file] = await evidence(job.document, this.request, kind);
    if (!file) throw new Error("Missing evidence");
    return file;
  }
}
