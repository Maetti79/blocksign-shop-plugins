import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";
import { ameiseId, label, recordId, search } from "./search.ts";

const origin = "https://app.qonekto.de";
export type QonektoConfig = { tenant: string; token: string };
type Scope = ReturnType<typeof recordId>;
type Entry = { id: string; subject: string; date: string; url: URL; internal: boolean };

function assigned(row: Record<string, unknown>, scope: Scope) {
  const links = Array.isArray(row.zuordnungen) ? row.zuordnungen.map(object) : [];
  if (links.some((item) => item.typ === "kunde" && String(item.id) !== scope.customer)) return false;
  return !scope.contract || links.some((item) => item.typ === "vertrag" && String(item.id) === scope.contract);
}

function isInternal(row: Record<string, unknown>) {
  const flags = Array.isArray(row.metadaten)
    ? row.metadaten.map(object).filter((item) => item.value === "_kundensichtbar") : [];
  const flag = flags.length === 1 ? flags[0].text : undefined;
  return flag === "0" || flag === 0 || flag === "false" || flag === false;
}

function entryId(value: unknown): string {
  if ((typeof value !== "string" && typeof value !== "number") || !/^[a-zA-Z0-9_-]{1,100}$/.test(String(value))) {
    throw new Error("Invalid archive entry");
  }
  return String(value);
}

export class Qonekto implements Records {
  private readonly config: QonektoConfig;
  private readonly send: typeof fetch;
  private readonly base: string;

  constructor(config: QonektoConfig, send: typeof fetch = fetch) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(config.tenant) || !config.token || /\s/.test(config.token)) {
      throw new Error("Invalid Qonekto tenant or token");
    }
    this.config = config;
    this.base = "/api/" + config.tenant + "/";
    this.send = send;
  }

  private async get(path: string) {
    const response = await this.send(origin + this.base + path, {
      method: "GET", headers: { Authorization: "Bearer " + this.config.token, Accept: "application/json" },
      redirect: "error", signal: AbortSignal.timeout(25_000),
    });
    return json(response);
  }

  async verifyTenant() {
    const profile = object(await this.get("whoami"));
    if (profile.slug !== this.config.tenant) throw new Error("Unexpected Qonekto tenant");
  }

  id(query: URLSearchParams) {
    if (!query.has("record") && !query.has("kunde") && !query.has("vertrag")) return;
    if (["record", "kunde", "vertrag"].some((key) => query.getAll(key).length > 1)
        || query.has("record") && (query.has("kunde") || query.has("vertrag"))) throw new Error("Ambiguous record");
    const id = query.get("record") ?? ameiseId(query.get("kunde")) + (query.get("vertrag") ? ":" + ameiseId(query.get("vertrag")) : "");
    recordId(id);
    return id;
  }

  lookup(session: string, fields?: URLSearchParams) {
    return search(session, fields, (path) => this.get(path));
  }

  async title(id: number | string) {
    const { customer, contract } = recordId(id);
    const person = object(await this.get("kunde/" + customer + "?with-kommunikationen=1"));
    if (ameiseId(person.ameise_id) !== customer) throw new Error("Unexpected customer");
    const recipient = typeof person.email === "string" && person.email.length <= 254
      && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(person.email) ? person.email : "";
    const parts = ["Kunde " + customer, label(person.vorname, person.nachname)];
    if (contract) {
      const policy = object(await this.get("vertrag/" + contract));
      if (ameiseId(policy.ameise_id) !== contract || ameiseId(policy.kunde_id) !== customer) {
        throw new Error("Contract does not belong to customer");
      }
      parts.push("Vertrag " + contract, label(policy.gesellschaft, policy.versicherungsscheinnummer));
    }
    return { title: parts.filter(Boolean).join(" · "), recipient };
  }

  private downloadUrl(value: unknown, customer: string, id: string) {
    if (typeof value !== "string") return;
    const url = URL.parse(value);
    if (!url || url.origin !== origin || url.username || url.password || url.hash
        || url.pathname !== this.base + "archiveintrag/" + id + "/download"
        || ["kunde", "signature", "expires"].some((key) => url.searchParams.getAll(key).length !== 1)
        || url.searchParams.get("kunde") !== customer || !url.searchParams.get("signature")
        || !(Number(url.searchParams.get("expires")) > Date.now() / 1000)) return;
    return url;
  }

  private async entries(scope: Scope): Promise<Entry[]> {
    const path = scope.contract ? "vertrag/" + scope.contract + "/dokument" : "kunde/" + scope.customer + "/archiveintrag";
    const list = await this.get(path);
    if (!Array.isArray(list)) throw new Error("Invalid Qonekto document list");
    const entries: Entry[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const row = object(item);
      // The contract list does not include a document type. Check the actual PDF on download.
      if (row.typ !== "dokument" && !(scope.contract && row.typ == null)) continue;
      if (!assigned(row, scope)) continue;
      const id = entryId(row.id);
      if (seen.has(id)) throw new Error("Ambiguous archive entry");
      seen.add(id);
      const url = this.downloadUrl(row.download_url, scope.customer, id);
      if (!url) continue;
      entries.push({ id, url, subject: label(row.betreff) || "Dokument " + id, date: label(row.datum), internal: isInternal(row) });
    }
    return entries;
  }

  private async download(url: URL) {
    // The short-lived URL authorizes this request by itself. Never pass the API token.
    const response = await this.send(url, { method: "GET", redirect: "error", signal: AbortSignal.timeout(35_000) });
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error("Document unavailable");
    }
    return pdf(await bytes(response, sourceLimit), sourceLimit);
  }

  private async selection(id: number | string, page: number) {
    const list = (await this.entries(recordId(id))).filter(({ subject }) =>
      !/^BlockSign (Signatur|Zustellnachweis) /i.test(subject) && !/\.(?:png|jpe?g|tiff?|xlsx?|docx?|zip|eml)$/i.test(subject));
    const offset = (page - 1) * pageSize;
    const items = list.slice(offset, offset + pageSize).map((entry) => {
      // Bind the chosen revision without retaining a signed URL in sessions or jobs.
      const key = sha256(Buffer.from(JSON.stringify([id, entry.id, entry.subject, entry.date])));
      const name = [entry.subject, entry.date.slice(0, 10), "ID " + entry.id].filter(Boolean).join(" · ");
      return { file: { id: key, name }, url: entry.url };
    });
    return { items, hasNext: offset + pageSize < list.length };
  }

  async files(id: number | string, page: number) {
    const { items, hasNext } = await this.selection(id, page);
    return { files: items.map((item) => item.file), hasNext };
  }

  async source(id: number | string, fileId: string, page: number) {
    const { items } = await this.selection(id, page);
    const item = items.find((item) => item.file.id === fileId);
    if (!item) throw new Error("Archive selection changed");
    return { file: item.file, pdf: await this.download(item.url) };
  }

  async archive(id: number | string, name: string, content: Buffer) {
    const { customer, contract } = recordId(id);
    const body = new FormData();
    body.set("typ", "dokument");
    body.set("betreff", name);
    body.set("meta[kundensichtbar]", "0");
    if (contract) body.set("zuordnung[vertrags_id]", contract);
    body.set("file", new Blob([new Uint8Array(pdf(content, sourceLimit))], { type: "application/pdf" }), name);
    const result = await this.send(origin + this.base + "kunde/" + customer + "/archiveintrag", {
      method: "POST", body, redirect: "error", signal: AbortSignal.timeout(35_000),
      headers: {
        Authorization: "Bearer " + this.config.token, Accept: "application/json",
        "Idempotency-Key": sha256(Buffer.from(this.config.tenant + ":" + id + ":" + name)),
      },
    });
    const row = object(await json(result));
    if (result.status !== 201 || row.Typ !== "dokument" || row.Betreff !== name) throw new Error("Unconfirmed archive result");
    return entryId(row.Id);
  }

  async findArchive(id: number | string, name: string, hash: string, fileId?: string) {
    const matches = (await this.entries(recordId(id))).filter((entry) => entry.subject === name && (!fileId || entry.id === fileId));
    if (matches.length !== 1 || !matches[0].internal) return false;
    return sha256(await this.download(matches[0].url)) === hash;
  }
}
