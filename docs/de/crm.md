# CRM-Integrationen

[Dokumentationsindex](../README.md) · [English](../en/crm.md) · [Repository-Übersicht](../../liesmich.md)

## CRM-Integrationen

| Funktion | onOffice enterprise | assfinet Cloud | Propstack | Pipedrive | HubSpot | Salesforce | AMEISE über Qonekto |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ZIP-Paket | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-onoffice.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-assfinet.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-propstack.zip) | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-pipedrive.zip) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Bedienung mit CRM-Datensatzbezug | Ja · Dienst im onOffice Marketplace | Ja · separate Web-App mit assfinet-Anmeldung | Ja · separate Web-App mit Teamzugang | Ja · Team-Web-App oder optionaler Menüeintrag am Deal | Ja · Team-Web-App mit Deal-ID | Ja · Team-Web-App mit Opportunity-ID | Ja · Team-Web-App mit Aktensuche |
| PDFs aus vorhandenen CRM-Datensätzen auswählen | Ja · Kontakt oder Immobilienobjekt | Ja · Kunden-, Vertrags- oder Schadenakte | Ja · Kontakt, Immobilie oder Projekt | Ja · hochgeladene PDFs am Deal | Ja · PDFs aus Notizen am Deal | Ja · mit der Opportunity verknüpfte Salesforce Files | Ja · Kundenarchiv oder Vertrag |
| EES, FES und QES | Ja | Ja | Ja | Ja | Ja | Ja | Ja |
| PDF-Seite und X/Y-Position der Signatur festlegen | Ja | Ja | Ja | Ja | Ja | Ja | Ja |
| Elektronischer Zustellnachweis | Ja | Ja | Ja | Ja | Ja | Ja | Ja |
| Status pro Vorgang aktualisieren | Ja · manuell | Ja · manuell | Ja · manuell | Ja · manuell | Ja · manuell | Ja · manuell | Ja · manuell |
| Bestätigtes PDF herunterladen | Ja | Ja | Ja | Ja | Ja | Ja | Ja |
| Audit-Trail zu Signaturen als JSON herunterladen | Ja | Ja | Ja | Ja | Ja | Ja · verbleibt in BlockSign | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja | Ja | Ja | Ja | Ja · inhaltsgebunden | Ja · inhaltsgebunden | Ja |
| Bestätigtes PDF in der Akte ablegen | Ja · Aktivität mit PDF im Maklerbuch | Ja · Rückablage per Konfiguration aktivierbar | Ja · private Datei am Datensatz | Ja · Datei im selben Deal | Ja · private Datei an neuer Notiz im selben Deal | Ja · neue Salesforce-Datei an derselben Opportunity | Ja · intern mit optionaler Vertragszuordnung |
| Unklar bestätigte Ablage prüfen | Ja · manuell im Maklerbuch | Ja · Datei in der Akte aus der App prüfen | Ja · Dateiinhalt in der Akte aus der App prüfen | Ja · Dateiinhalt am Deal aus der App prüfen | Ja · Notiz-/Deal-Zuordnung, Dateiname und Inhalts-Hash | Ja · Opportunity-Zuordnung, eindeutiger Titel und Inhalts-Hash | Ja · Sichtbarkeit, Zuordnung und Dateiinhalt |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschalteten Konten | Offen | Offen | Offen | Offen | Offen | Offen | Offen |
| Marketplace-Veröffentlichung | Offen | Entfällt · selbst gehostete Web-App | Entfällt · selbst gehostete Web-App | Selbst gehostete Web-App | Entfällt · selbst gehostete Service-Key-Integration | Entfällt · selbst gehostete External Client App | Selbst gehostete Web-App |

Die onOffice-Integration startet am Kontakt oder Immobilienobjekt und legt das bestätigte PDF auf Wunsch im Maklerbuch ab. [onOffice einrichten](../../plugins/onoffice/README.md)

Die assfinet-App arbeitet mit Kunden-, Vertrags- und Schadenakten der assfinet Cloud. Mitarbeitende melden sich mit ihrem assfinet-Konto an und können bestätigte PDFs in derselben Akte ablegen. [assfinet einrichten](../../plugins/assfinet/README.md)

Die Propstack-App verarbeitet PDFs an Kontakten, Immobilien und Projekten. Bestätigte PDFs lassen sich als private Datei am Datensatz ablegen. [Propstack einrichten](../../plugins/propstack/README.md)

Pipedrive versendet PDFs aus Deals und legt die bestätigte Fassung im selben Deal ab. Der Deal lässt sich per ID oder über einen optionalen Menüeintrag öffnen. [Pipedrive einrichten](../../plugins/pipedrive/README.md)

HubSpot liest PDFs aus Notizen eines Deals und legt die bestätigte Fassung als private Datei an einer neuen Notiz im selben Deal ab. Der Kontozugriff erfolgt über einen eingeschränkten Service Key. [HubSpot einrichten](../../plugins/hubspot/README.md)

Salesforce liest aktuelle, mit einer Opportunity verknüpfte PDFs und legt die bestätigte Fassung als neue Salesforce-Datei an demselben Datensatz ab. Sichtbarkeit und Dateirechte bestimmt der dedizierte Run-As-Benutzer der External Client App. [Salesforce einrichten](../../plugins/salesforce/README.md)

Über Qonekto können Sie Kunden und Verträge in AMEISE suchen, ein PDF prüfen und zur Unterschrift oder zum Zustellnachweis versenden. Die bestätigte Fassung lässt sich intern in derselben Akte ablegen. [AMEISE über Qonekto einrichten](../../plugins/qonekto/README.md)
