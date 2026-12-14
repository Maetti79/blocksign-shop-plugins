import { escapeHtml } from "../../../packages/typescript/src/crm-ui.ts";
import type { Row } from "./lexware.ts";

type Filter = { number: string; type: string; history: boolean; page: number; last: boolean };

export function renderList(root: string, rows: Row[], { number, type, history, page, last }: Filter) {
  function pageLink(target: number, label: string) {
    const params = new URLSearchParams({ number, type, page: String(target) });
    if (history) params.set("history", "1");
    return `<a href="${root}?${escapeHtml(params.toString())}">${label}</a>`;
  }
  const items = rows.map((row) => {
    const details = [row.contact, row.date, row.amount, row.state].filter(Boolean).join(" · ");
    return `<a class="record-link" href="${root}?record=${encodeURIComponent(row.id)}"><strong>${row.label} ${escapeHtml(row.number)}</strong>
      <span>${escapeHtml(details)}</span></a>`;
  });
  return `<section><h2>Beleg auswählen</h2>
    <form method="get" action="${root}">
      <div class="filters"><label>Belegart<select name="type">
        <option value="">Angebote und Auftragsbestätigungen</option>
        <option value="quotation"${type === "quotation" ? " selected" : ""}>Angebote</option>
        <option value="orderconfirmation"${type === "orderconfirmation" ? " selected" : ""}>Auftragsbestätigungen</option>
      </select></label>
      <label>Belegnummer (optional)<input name="number" maxlength="100" placeholder="z. B. AG0006" value="${escapeHtml(number)}"></label></div>
      <label class="check"><input type="checkbox" name="history" value="1"${history ? " checked" : ""}>Auch abgeschlossene Belege, Entwürfe und Archiv anzeigen</label>
      <div class="list-nav"><button>Belege suchen</button><a href="${root}">Filter zurücksetzen</a></div>
    </form></section>
    <section><h2>${history ? "Alle Belege" : "Offene Belege"}</h2>
      ${items.join("") || "<p>Keine passenden Belege gefunden.</p>"}
      <nav class="list-nav" aria-label="Belegseiten">
        ${page > 1 ? pageLink(page - 1, "Zurück") : ""} Seite ${page}
        ${!last && page < 9999 ? pageLink(page + 1, "Weiter") : ""}
      </nav></section>
    <p>BlockSign liest das Beleg-PDF aus Lexware Office. Nach der Bestätigung kannst du die Nachweise unter „Meine Vorgänge“ am jeweiligen Beleg herunterladen.</p>`;
}
