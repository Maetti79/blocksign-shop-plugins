# ERP-Integrationen

[Dokumentationsindex](../README.md) · [English](../en/erp.md) · [Repository-Übersicht](../../liesmich.md)

## ERP-Integrationen

| Funktion | JTL-Wawi | Odoo 19 | Lexware Office | ERPNext / Frappe | Dolibarr 24.0 | Dynamics 365 Business Central | weclapp |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ZIP-Paket | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-jtl-wawi.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-odoo.zip) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Betriebsvarianten | Ja · selbst gehostete Web-App für lokale ERP-API v2 oder JTL Cloud | Ja · natives Modul für Odoo.sh und selbst betriebenes Odoo | Selbst gehostete Web-App | Selbst gehostete Web-App für die ERPNext-/Frappe-REST-API | Selbst gehostete Web-App für die Dolibarr-24.0-REST-API | Selbst gehostete Web-App für die Business-Central-Online-Standard-API v2.0 | Selbst gehostete Web-App für weclapp API v2 |
| Auftrags-PDF erzeugen oder abrufen | Ja · optionale Vorlagen-UUID | Ja · Angebots- oder Auftragsbericht | PDF-Abruf für Angebote und Auftragsbestätigungen | Angebots- oder Auftrags-PDF aus konfiguriertem Druckformat erzeugen | Vorhandene Auftrags-PDFs abrufen | Lokalisiertes Angebots-PDF abrufen | Aktuelles Angebots-PDF abrufen |
| Anhang aus Verkaufsauftrag auswählen | Ja · PDF | Ja · PDF | Nur das Beleg-PDF | Nur das erzeugte Beleg-PDF | Ja · PDF aus dem Auftrags-Dokumentverzeichnis | Nur das erzeugte Angebots-PDF | Nur das aktuelle aktive Angebots-PDF |
| EES, FES und QES | Ja | Ja | Ja | Ja | Ja | Ja | Ja |
| PDF-Seite und X/Y-Position der Signatur festlegen | Ja | Ja | Ja | Ja | Ja | Ja | Ja |
| Elektronischer Zustellnachweis | Ja | Ja | Ja | Ja | Ja | Ja | Ja |
| Status pro Vorgang aktualisieren | Ja · manuell | Ja · automatisch oder auf Abruf | Ja · manuell | Ja · manuell | Ja · manuell | Ja · manuell | Ja · manuell |
| Bestätigtes PDF und Signatur-Audit-Trail herunterladen | Ja | Ja | Ja | Ja | Ja | Ja | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja | Ja · Signaturversand per Status abgeglichen; unklare Zustelleinladung erfordert Prüfung | Ja | Ja | Ja | Ja | Ja |
| Bestätigtes PDF am Auftrag ablegen und Ablage prüfen | Ja | Ja · automatische Ablage am Auftrag | Nein · nur Lesezugriff | Ja · private Datei am ursprünglichen Angebot oder Verkaufsauftrag | Ja · zugriffsgesteuert, nicht geteilt, ohne Überschreiben und per SHA-256 geprüft | Ja · Dokumentanlage am ursprünglichen Angebot | Ja · neues Dokument am ursprünglichen Angebot, per SHA-256 geprüft |
| Rechte und Datensatzzuordnung prüfen | Ja | Ja | Ja · Organisation und Beleg | Ja · Frappe-Benutzerrollen, DocType und Dokumentname | Ja · eingeschränkter API-Benutzer, optionale Entity, Auftrag und Dokumentpfad | Ja · Entra-App, Mandant, Angebot und Dokumentanlage | Ja · Tenant, Benutzerrolle, Kunde, Angebotsrevision und Dokumentzuordnung |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs | Odoo-19-Integrationstests · simuliertes BlockSign | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschalteten Konten | Offen | Offen | Offen | Offen | Offen | Offen | Offen |

Die JTL-Wawi-Anbindung arbeitet mit Verkaufsaufträgen über die lokale v2-API oder JTL Cloud. Das Team kann ein Auftrags-PDF erzeugen oder einen vorhandenen Anhang auswählen, ihn über BlockSign versenden und die bestätigte Fassung am Auftrag ablegen. [JTL-Wawi einrichten](../../plugins/jtl-wawi/README.md)

In Odoo versendet das Team PDFs direkt aus Angeboten und Verkaufsaufträgen. Odoo prüft den Status und legt das bestätigte PDF am selben Datensatz ab. [Odoo einrichten](../../plugins/odoo/README.md)

In Lexware Office sucht das Team offene Angebote und Auftragsbestätigungen nach Belegnummer. Die App versendet das jeweilige PDF über BlockSign und stellt die Nachweise zum Download bereit. Der Beleg bleibt unverändert. [Lexware Office einrichten](../../plugins/lexware-office/README.md)

In ERPNext sucht das Team eingereichte Angebote und Verkaufsaufträge, prüft das erzeugte Druck-PDF, versendet es über BlockSign und legt die bestätigte Fassung als privaten Anhang am ursprünglichen Dokument ab. [ERPNext / Frappe einrichten](../../plugins/erpnext/README.md)

In Dolibarr öffnet das Team einen Verkaufsauftrag per ID, prüft ein vorhandenes PDF aus dessen Dokumentverzeichnis, versendet es über BlockSign und legt die bestätigte Fassung zugriffsgesteuert, ohne Überschreiben und inhaltlich geprüft wieder ab. [Dolibarr einrichten](../../plugins/dolibarr/README.md)

In Business Central prüft das Team das aktuelle lokalisierte PDF eines offenen oder versendeten Angebots, versendet es über BlockSign und legt die inhaltlich verifizierte Fassung als neue Dokumentanlage am selben Angebot ab. [Business Central einrichten](../../plugins/business-central/README.md)

In weclapp prüft das Team das aktuelle PDF eines aktiven Angebots, versendet es über BlockSign und lädt die bestätigte, per SHA-256 geprüfte Fassung als neues Dokument am selben Angebot hoch. Die Integration nimmt das Angebot weder an noch bucht oder versendet sie es über weclapp. [weclapp einrichten](../../plugins/weclapp/README.md)
