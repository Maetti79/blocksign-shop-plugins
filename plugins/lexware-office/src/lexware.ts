import { setTimeout as sleep } from "node:timers/promises";
import { bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { SalesDocuments } from "../../../packages/typescript/src/record-app.ts";
import { renderList } from "./list.ts";

export const root = "/lexware-office";
const kinds = {
  quotation: { label: "Angebot", path: "quotations" },
  orderconfirmation: { label: "Auftragsbestätigung", path: "order-confirmations" },
};
const statuses = new Map([
  ["open", "Offen"], ["draft", "Entwurf"], ["accepted", "Angenommen"], ["rejected", "Abgelehnt"],
]);

export type LexwareConfig = { apiKey: string; organizationId: string };
export type Row = { id: string; label: string; number: string; contact: string; date: string; state: string; amount: string };

function uuid(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) throw new Error("Invalid ID");
  return value.toLowerCase();
}

function kind(value: unknown) {
  if (value !== "quotation" && value !== "orderconfirmation") throw new Error("Invalid sales document type");
  return kinds[value];
}

function parseRecord(value: string | number) {
  const [type, id, ...extra] = String(value).split(":");
  if (extra.length) throw new Error("Invalid record");
  return { ...kind(type), id: uuid(id), type };
}

function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 512) throw new Error("Invalid text");
  return value.trim();
}

function date(value: unknown): string {
  const parts = typeof value === "string" && /^(\d{4})-(\d\d)-(\d\d)T/.exec(value);
  return parts ? `${parts[3]}.${parts[2]}.${parts[1]}` : "";
}

function status(doc: Record<string, unknown>) {
  const label = statuses.get(text(doc.voucherStatus)) ?? "Sonstiger Status";
  return doc.archived === true ? label + " · Archiviert" : label;
}

// Lexware's two requests/second apply across all endpoints of a client.
export function pacedFetch(send: typeof fetch = fetch): typeof fetch {
  let next = 0;
  let queue = Promise.resolve();
  let waiting = 0;
  return async (url, options) => {
    for (let attempt = 0; ; attempt++) {
      if (waiting >= 16 || next - Date.now() > 10_000) throw new Error("Lexware queue full");
      waiting++;
      const slot = queue.then(async () => {
        // A prior response may extend the pause while this slot is waiting.
        while (next > Date.now()) await sleep(next - Date.now());
        next = Date.now() + 550;
        waiting--;
      });
      queue = slot;
      await slot;
      const response = await send(url, options);
      if (response.status !== 429) return response;
      await response.body?.cancel();
      const seconds = Number(response.headers.get("retry-after") ?? 2);
      const delay = Number.isFinite(seconds) ? Math.max(1, seconds) : 2;
      next = Math.max(next, Date.now() + Math.min(delay, 60) * 1000);
      if (attempt || delay > 10) throw new Error("Lexware rate limit");
    }
  };
}

function get(send: typeof fetch, apiKey: string, path: string, accept = "application/json") {
  if (!apiKey.trim() || /\s/.test(apiKey)) throw new Error("Missing or invalid LEXWARE_OFFICE_API_KEY");
  return send("https://api.lexware.io/v1/" + path, {
    method: "GET", headers: { Authorization: "Bearer " + apiKey, Accept: accept },
    redirect: "error", signal: AbortSignal.timeout(35_000),
  });
}

export async function organization(apiKey: string, send: typeof fetch) {
  return uuid(object(await json(await get(send, apiKey, "profile"))).organizationId);
}

export class Lexware implements SalesDocuments {
  private readonly config: LexwareConfig;
  private readonly send: typeof fetch;

  constructor(config: LexwareConfig, send = pacedFetch()) {
    this.config = { ...config, organizationId: uuid(config.organizationId) };
    this.send = send;
  }

  id(query: URLSearchParams) {
    if (!query.has("record")) return;
    if (query.getAll("record").length !== 1) throw new Error("Ambiguous record");
    const { type, id } = parseRecord(query.get("record")!);
    return type + ":" + id;
  }

  async browse(query: URLSearchParams) {
    const number = query.get("number")?.trim() ?? "";
    const type = query.get("type") ?? "";
    const history = query.get("history") === "1";
    const page = query.get("page") ?? "1";
    if (number.length > 100 || /[\x00-\x1f]/.test(number) || !/^[1-9]\d{0,3}$/.test(page)) throw new Error("Invalid filter");
    if (type) kind(type);
    const filter = new URLSearchParams({
      voucherType: type || "quotation,orderconfirmation", voucherStatus: history ? "any" : "open",
      size: String(pageSize), page: String(Number(page) - 1), sort: "voucherDate,DESC",
    });
    if (!history) filter.set("archived", "false");
    // The voucherlist search expects these entities before URL encoding.
    if (number) filter.set("voucherNumber", number.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"));
    const data = object(await json(await get(this.send, this.config.apiKey, "voucherlist?" + filter)));
    if (!Array.isArray(data.content) || data.content.length > pageSize || data.number !== Number(page) - 1
        || typeof data.last !== "boolean") throw new Error("Invalid result page");
    const rows: Row[] = [];
    for (const entry of data.content) {
      const row = object(entry);
      if (row.voucherType !== "quotation" && row.voucherType !== "orderconfirmation") continue;
      if (type && row.voucherType !== type || !history && (row.archived !== false || row.voucherStatus !== "open")) continue;
      rows.push({
        id: row.voucherType + ":" + uuid(row.id), label: kind(row.voucherType).label,
        number: typeof row.voucherNumber === "string" && row.voucherNumber ? row.voucherNumber : "Ohne Nummer",
        contact: typeof row.contactName === "string" ? row.contactName : "",
        state: status(row), date: date(row.voucherDate),
        amount: typeof row.totalAmount === "number" && row.currency === "EUR"
          ? row.totalAmount.toLocaleString("de-DE", { style: "currency", currency: "EUR" }) : "",
      });
    }
    return renderList(root, rows, { number, type, history, page: Number(page), last: data.last });
  }

  async detail(record: string | number) {
    const { path, id, label } = parseRecord(record);
    const doc = object(await json(await get(this.send, this.config.apiKey, path + "/" + id)));
    if (uuid(doc.id) !== id || uuid(doc.organizationId) !== this.config.organizationId
        || !Number.isSafeInteger(doc.version) || Number(doc.version) < 0 || typeof doc.archived !== "boolean") {
      throw new Error("Unexpected Lexware document");
    }
    const active = doc.voucherStatus === "open" && !doc.archived;
    const number = active ? text(doc.voucherNumber) : String(doc.voucherNumber || "Ohne Nummer");
    const contact = doc.address && object(doc.address).name;
    const title = [label + " " + number, typeof contact === "string" && contact, date(doc.voucherDate), status(doc)].filter(Boolean).join(" · ");
    const expiry = date(doc.expirationDate);
    const notice = active
      ? (expiry ? "Angebot gültig bis " + expiry + ". " : "") + "Bitte prüfe Beleg und Empfänger vor dem Versand. Der Status in Lexware Office bleibt unverändert."
      : "Nur offene, nicht archivierte Belege können versendet werden. Vorhandene Vorgänge bleiben abrufbar.";
    const file = active ? { id: record + ":" + doc.version, name: label + " " + number + ".pdf" } : undefined;
    return { title, notice, file, permalink: "https://app.lexware.de/permalink/" + path + "/view/" + id };
  }

  async source(record: string | number, fileId: string, page: number) {
    const { path, id } = parseRecord(record);
    if (page !== 1 || !fileId.startsWith(record + ":")) throw new Error("Invalid selection");
    const response = await get(this.send, this.config.apiKey, path + "/" + id + "/file", "application/pdf");
    if (response.status !== 200 || response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/pdf") {
      await response.body?.cancel();
      throw new Error("Expected a PDF");
    }
    const content = pdf(await bytes(response, sourceLimit), sourceLimit);
    // The operator's session pins the version. Confirm again after downloading.
    const { file } = await this.detail(record);
    if (!file || file.id !== fileId) throw new Error("Document changed during download");
    return { file, pdf: content };
  }
}
