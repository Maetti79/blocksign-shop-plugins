import { escapeHtml, form } from "../../../packages/typescript/src/crm-ui.ts";
import { object, pageSize } from "../../../packages/typescript/src/record-api.ts";

export const root = "/qonekto";

export function ameiseId(value: unknown): string {
  if ((typeof value !== "string" && typeof value !== "number") || !/^[1-9]\d{0,15}$/.test(String(value))
      || !Number.isSafeInteger(Number(value))) throw new Error("Invalid AMEISE ID");
  return String(value);
}

export function recordId(value: string | number) {
  const [customer, contract, ...extra] = String(value).split(":");
  if (extra.length) throw new Error("Invalid AMEISE record");
  return { customer: ameiseId(customer), contract: contract === undefined ? undefined : ameiseId(contract) };
}

export function label(...parts: unknown[]): string {
  return parts.filter((value) => typeof value === "string" && value.trim()).join(" ");
}

export async function search(session: string, fields: URLSearchParams | undefined, get: (path: string) => Promise<unknown>) {
  const type = fields?.get("type") ?? "kunde";
  const query = fields?.get("query")?.trim() ?? "";
  const customer = fields?.has("customer") ? ameiseId(fields.get("customer")) : undefined;
  const page = ameiseId(fields?.get("page") ?? "1");
  if ((type !== "kunde" && type !== "vertrag") || Number(page) > 9999 || query.length > 100
      || (customer && (type !== "vertrag" || query))) throw new Error("Invalid search");
  const lookup = (body: string, params = {}) => form(root + "/action", session, "lookup", body, params);
  const controls = `<section><h2>Akte suchen</h2>${lookup(`
    <div class="filters"><label>Bereich<select name="type">
      <option value="kunde"${type === "kunde" ? " selected" : ""}>Kunden</option>
      <option value="vertrag"${type === "vertrag" ? " selected" : ""}>Verträge</option>
    </select></label>
    <label>Suchbegriff<input name="query" maxlength="100" required value="${escapeHtml(query)}"></label></div>
    <p>Für Kunden den Namen oder die E-Mail-Adresse eingeben, für Verträge die Versicherungsscheinnummer oder das Risiko.</p>
    <p><button>Suchen</button></p>`)}
    <details><summary>Mit AMEISE-ID öffnen</summary>
      <form method="get" action="${root}">
        <label>Kunden-ID<input name="kunde" inputmode="numeric" pattern="[1-9][0-9]{0,15}" required></label>
        <label>Vertrags-ID (optional)<input name="vertrag" inputmode="numeric" pattern="[1-9][0-9]{0,15}"></label>
        <button>Akte öffnen</button>
      </form>
    </details></section>`;
  if (!fields || (!query && !customer)) return controls;
  const params = new URLSearchParams({ per_page: String(pageSize), page });
  if (customer) params.set("kunde_id", customer);
  else params.set("search", query);
  const result = object(await get(type + "?" + params));
  const meta = object(result.meta);
  if (!Array.isArray(result.data) || result.data.length > pageSize || meta.current_page !== Number(page)
      || typeof meta.last_page !== "number" || !Number.isSafeInteger(meta.last_page)) throw new Error("Invalid result page");
  const rows = result.data.map((item) => {
    const row = object(item);
    const id = ameiseId(row.ameise_id);
    if (type === "kunde") {
      const name = label(row.vorname, row.nachname) || "Kundenakte";
      return `<div class="list-nav"><a class="record-link" href="${root}?record=${id}">
        <strong>${escapeHtml(name)}</strong><span>Kunde ${id} · ${escapeHtml(label(row.ort))}</span></a>
        ${lookup("<button>Verträge anzeigen</button>", { type: "vertrag", customer: id })}</div>`;
    }
    const owner = ameiseId(row.kunde_id);
    if (customer && owner !== customer) throw new Error("Unexpected contract owner");
    return `<a class="record-link" href="${root}?record=${owner}:${id}">
      <strong>${escapeHtml(label(row.gesellschaft, row.versicherungsscheinnummer) || "Vertrag " + id)}</strong>
      <span>Kunde ${owner} · Vertrag ${id} · ${escapeHtml(label(row.sparte))}</span></a>`;
  });
  const button = (caption: string, target: number) => lookup(`<button>${caption}</button>`, {
    type, query, page: String(target), ...(customer ? { customer } : {}),
  });
  return `${controls}<section><h2>${customer ? "Verträge für Kunde " + customer : "Suchergebnisse"}</h2>
    ${rows.join("") || "<p>Keine passenden Akten gefunden.</p>"}
    <nav class="list-nav">${Number(page) > 1 ? button("Zurück", Number(page) - 1) : ""} Seite ${page}
    ${Number(page) < meta.last_page && Number(page) < 9999 ? button("Weiter", Number(page) + 1) : ""}</nav></section>`;
}
