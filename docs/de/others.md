# Weitere Integrationen nach Typ

[Dokumentationsindex](../README.md) · [English](../en/others.md) · [Repository-Übersicht](../../liesmich.md)

## Dienstleistungs-Integrationen

| Funktion | MOCO |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokument | Aktuell erzeugte PDF eines MOCO-Angebots |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Sichere Rückablage | Ja · neuer Angebotsanhang mit vollständigem SHA-256-Wert im deterministischen Namen |
| Rechte und Datensatzzuordnung prüfen | Ja · API-Key-Rechte, konkretes Angebot, Kundenfreigabe-Zuordnung, E-Mail und Angebotsrevision |
| Plattformbeschränkungen | Kundenfreigabe mit E-Mail muss bereits bestehen; die Anhang-API bietet keinen Inhaltsdownload, daher Prüfung über angenommene API-Antwort und Digest im Namen |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Agenturen und Beratungen prüfen das aktuelle MOCO-Angebots-PDF, fordern eine Signatur oder einen Zustellnachweis an und legen die bestätigte Fassung als inhaltsadressierten Anhang am selben Angebot ab. [MOCO einrichten](../../plugins/moco/README.md)

## HR-Integrationen

| Funktion | Personio |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | Sichere PDFs aus der Personalakte, optional auf eine Kategorie begrenzt |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung verhindern | Ja · auch aus parallel geöffneten Seiten, inhaltsgebundene Idempotenz |
| Bestätigtes PDF in der Personalakte ablegen und prüfen | Ja · konfigurierte Dokumentkategorie und SHA-256-Prüfung |
| Rechte und Datensatzzuordnung prüfen | Ja · Rechte der Custom Integration, Person, Eigentümer und Kategorie |
| Plattformbeschränkung | Personio-Payroll- und DATEV-Dokumente sind nicht über Documents v2 verfügbar |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschalteten Konten | Offen |

Das HR-Team prüft ein sicheres PDF aus der Personio-Personalakte, fordert eine Signatur oder einen Zustellnachweis an und legt die bestätigte Fassung in einer konfigurierten Dokumentkategorie ab. [Personio einrichten](../../plugins/personio/README.md)

## Personalvermittlungs-Integrationen

| Funktion | SmartRecruiters |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDF-Anhänge eines Kandidaten im Kontext eines zugeordneten Jobs |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF an der Bewerbung ablegen und prüfen | Ja · neuer `GENERIC_FILE`-Anhang und SHA-256-Prüfung |
| Rechte und Datensatzzuordnung prüfen | Ja · OAuth-Scopes, Systemrolle/Access Group, Kandidat, Job und Bewerbungskontext |
| Plattformbeschränkungen | OAuth-Credential durch Kundenadmin erforderlich; Rückablage auf 2 MiB begrenzt; adaptive Drosselung und Malware-Prüfung |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Recruiter prüfen ein PDF am Kandidaten für einen konkreten Job, fordern eine Signatur oder einen Zustellnachweis an und legen die bestätigte, inhaltlich geprüfte Fassung an derselben Bewerbung ab. [SmartRecruiters einrichten](../../plugins/smartrecruiters/README.md)

## Vereins-Integrationen

| Funktion | easyVerein |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokument | Von easyVerein erzeugte PDF des Mitgliedsantrags |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF am Mitglied ablegen und prüfen | Ja · ersetzt nach ausdrücklicher Aktion die Antragserklärung und prüft SHA-256 |
| Rechte und Datensatzzuordnung prüfen | Ja · eigene Rolle, Mitglieds-ID, Dateifeld und authentifizierter Download-Link |
| Plattformbeschränkungen | API-Schlüssel alle 30 Tage erneuern; keine Webhooks; Rückablage ersetzt die ursprüngliche Antrags-PDF |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Das Vereinsteam prüft die von easyVerein erzeugte Antrags-PDF, fordert eine Signatur oder einen Zustellnachweis an und ersetzt die Antragserklärung anschließend ausdrücklich durch die bestätigte, inhaltlich geprüfte Fassung. [easyVerein einrichten](../../plugins/easyverein/README.md)

## Stadtwerke-Integrationen

| Funktion | epilot |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | Private PDFs an einem konfigurierten Vertrags-, Auftrags- oder eigenen Entitätsschema |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF am ursprünglichen Vorgang ablegen und prüfen | Ja · neue private Dateirelation und SHA-256-Prüfung |
| Rechte und Datensatzzuordnung prüfen | Ja · begrenzter Access Token, Schema, Vorgang, Organisation, Relation, private Dateisichtbarkeit und Datei-ETag |
| Plattformbeschränkungen | Empfänger wird wegen anpassbarer epilot-Schemas manuell eingetragen; Live-Abnahme der Rollen- und Attributrechte offen |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs und S3 |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Das Stadtwerke-Team prüft ein privates PDF aus einem epilot-Vertrag, Auftrag oder anderen konfigurierten Vorgang, fordert eine Signatur oder einen Zustellnachweis an und legt die bestätigte Fassung als neue private Datei am selben Vorgang ab. [epilot einrichten](../../plugins/epilot/README.md)

## Hausverwaltungs-Integrationen

| Funktion | casavi |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDF-Anlagen an Tickets eines fest konfigurierten Objekts |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF sicher ablegen | Ja · deterministische casavi-Dokument-ID, vollständiger SHA-256-Marker und Freigabe nur an den aktuellen Kontakt |
| Rechte und Datensatzzuordnung prüfen | Ja · API-Zugang zum Konto, festes Objekt, Ticket, aktueller Kontakt und Anlagenrevision |
| Plattformbeschränkungen | API-Zugang erfordert casavi-Connectivity-Freigabe und gilt für das ganze Konto; die Manager API liefert Metadaten, aber keinen erneuten Download des abgelegten Inhalts |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs und Dateispeicher |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Hausverwaltungen prüfen ein PDF am casavi-Ticket, fordern eine Signatur oder einen Zustellnachweis an und legen die bestätigte Fassung unter einer stabilen Dokument-ID ausschließlich für den aktuellen Ticketkontakt ab. [casavi einrichten](../../plugins/casavi/README.md)

## Bau- und Projektmanagement-Integrationen

| Funktion | OpenProject 17.9+ |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDF-Anlagen an Arbeitspaketen eines fest konfigurierten Projekts |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Bestätigtes PDF am ursprünglichen Arbeitspaket ablegen und prüfen | Ja · neue Anlage, authentifizierter erneuter Download und SHA-256-Prüfung |
| Rechte und Datensatzzuordnung prüfen | Ja · Rechte des API-Benutzers, festes Projekt, Arbeitspaket und Anlagencontainer |
| Plattformbeschränkungen | Empfänger wird manuell eingetragen, da Arbeitspakete kein Standardfeld für eine Empfänger-E-Mail besitzen |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs und Objektspeicher |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Bau- und Projektteams prüfen ein Abnahme-, Nachtrags- oder Übergabe-PDF am OpenProject-Arbeitspaket, fordern eine Signatur oder einen Zustellnachweis an und legen die bestätigte, inhaltlich geprüfte Fassung am selben Arbeitspaket ab. [OpenProject einrichten](../../plugins/openproject/README.md)


### Jira Cloud

| Funktion | Jira Cloud |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDF-Anlagen an Vorgängen in einem fest konfigurierten Projekt |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Inhaltsgleiche Einladungen aus parallelen Seiten verhindern | Ja |
| Bestätigtes PDF am ursprünglichen Vorgang ablegen und prüfen | Ja · neue Anlage, tenantgebundener Download und SHA-256-Prüfung |
| Rechte und Datensatzzuordnung prüfen | Ja · Jira-Rechte, erwartete Konto-ID, festes Projekt, Vorgang und Anlagenrevision |
| Plattformbeschränkungen | Empfänger wird manuell eingegeben; API-Token-Modus nur für intern betriebene Automatisierung, nicht für einen verteilten SaaS-Dienst |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Projekt- und Bauteams prüfen eine Freigabe, ein Leistungsverzeichnis, einen Nachtrag oder ein Übergabe-PDF am Jira-Vorgang, fordern Signatur oder Zustellnachweis an und legen die bestätigte, inhaltlich geprüfte Fassung am selben Vorgang ab. [Jira Cloud einrichten](../../plugins/jira-cloud/README.md)

## Vermietungs-Integrationen

| Funktion | Rentman |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDF-Dateien am Projekt, etwa Mietverträge und Übergabeprotokolle |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja |
| Wiederholte Einladung nach unklarer Versandantwort verhindern | Ja |
| Sichere Rückablage | Teilweise · vollständiger SHA-256-Nachweis in einem reservierten Projekt-Zusatzfeld; bestätigtes PDF und Audit-Trail bleiben über BlockSign abrufbar |
| Rechte und Datensatzzuordnung prüfen | Ja · Token-Rolle, Projekt, Kunde, Kundenkontakt und Dateirevision |
| Plattformbeschränkungen | Die öffentliche API 1.22.1 bietet Datei-Lesezugriffe, aber keinen Datei-Upload; die Integration täuscht keine PDF-Rückablage in Rentman vor |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte APIs und Dateispeicher |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen |

Das Vermietungsteam prüft einen Mietvertrag oder ein Übergabe-PDF am Rentman-Projekt, fordert eine Signatur oder einen Zustellnachweis an und schreibt einen verifizierten SHA-256-Nachweis an dasselbe Projekt zurück. [Rentman einrichten](../../plugins/rentman/README.md)

## Dokumentablage

| Funktion | Nextcloud WebDAV | Microsoft SharePoint |
| --- | --- | --- |
| Paket | [Artefakt des jeweiligen Prüflaufs](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [Artefakt des jeweiligen Prüflaufs](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | PDFs in einem fest konfigurierten persönlichen Nextcloud-Ordner | PDFs in einem fest konfigurierten Ordner einer SharePoint-Dokumentbibliothek |
| Anmeldung | Eigener Benutzername und widerrufbares App-Passwort | Microsoft-Entra-App mit Client Credentials; bevorzugt `Sites.Selected` und Freigabe nur der benötigten Site |
| EES, FES und QES | Ja | Ja |
| Elektronischer Zustellnachweis | Ja | Ja |
| Status und Nachweise herunterladen | Ja | Ja |
| Bestätigtes PDF und Signatur-Audit-Trail ablegen | Ja · ausdrückliche Rückablage in einen konfigurierten Unterordner | Bestätigtes PDF ja · kollisionssichere Rückablage in einen getrennten Ordner; Audit-Trail bleibt über BlockSign abrufbar |
| Änderungen an Quelldateien | Keine | Keine |
| Rechte- und Zuordnungsprüfung | Ordner, Pfad und ETag | Site, Drive, Quell-/Nachweisordner, Parent-Referenz und ETag |
| Doppelversandschutz | Ja · stabiler inhaltsgebundener Vorgangsschlüssel | Ja · stabiler inhaltsgebundener Vorgangsschlüssel |
| Automatisierte Funktionstests | Bestanden · simuliertes WebDAV und BlockSign | Bestanden · simuliertes Microsoft Graph, Dateispeicher und BlockSign |
| End-to-End-Abnahme mit freigeschaltetem Konto | Offen | Offen |

Die Nextcloud-App prüft vor dem Versand die WebDAV-ETag der ausgewählten Datei. Ein stabiler Schlüssel aus Bediener, Ordner, Datei, ETag, Empfänger und Verfahren verhindert identische Einladungen auch aus parallel geöffneten Seiten. Nachweise werden ausschließlich neu angelegt und anschließend per SHA-256 geprüft. Vorhandene Inhalte werden nicht überschrieben. [Nextcloud WebDAV einrichten](../../plugins/nextcloud/README.md)

Die SharePoint-App prüft Site, Dokumentbibliothek, Parent-Ordner, ETag und Größe vor sowie nach dem Download. Der Graph-Bearer-Token wird nicht an vorausautorisierte Speicher-URLs gesendet. Bestätigte PDFs werden mit `conflictBehavior=fail` ausschließlich neu angelegt, erneut heruntergeladen und per SHA-256 geprüft. [Microsoft SharePoint einrichten](../../plugins/sharepoint/README.md)

### Paperless-ngx-Dokumentenmanagement

| Funktion | Paperless-ngx |
| --- | --- |
| Paket | [Bau- und Testartefakt](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) |
| Quelldokumente | Beschreibbare PDF-Dokumente, die ein eigener Paperless-API-Benutzer sehen darf |
| EES, FES und QES | Ja |
| Elektronischer Zustellnachweis | Ja |
| Status, bestätigtes PDF und Signatur-Audit-Trail | Ja · Audit-Trail bleibt über BlockSign verfügbar |
| Inhaltsgleiche Einladungen aus parallelen Seiten verhindern | Ja |
| Bestätigtes PDF ablegen und prüfen | Ja · neue Version desselben Stammdokuments, asynchroner Task sowie Prüfung von Bezeichnung und SHA-256 |
| Rechte- und Zuordnungsprüfung | Instanz, API v10, Token- und Objektrechte, Dokument-ID, MIME-Typ, Prüfsumme und Versions-/Stammdokumentzuordnung |
| Plattformbeschränkungen | Versionsverarbeitung erfolgt asynchron; Empfänger-E-Mail wird manuell eingegeben, weil Dokumente kein Standard-Empfängerfeld haben |
| Automatisierte Paket- und Funktionstests | Bestanden · simulierte Paperless-ngx-, Worker- und BlockSign-Dienste |
| End-to-End-Abnahme mit freigeschalteter Instanz | Offen |

Paperless-ngx-Benutzer prüfen die unveränderte Original-PDF, fordern eine Signatur oder einen Zustellnachweis an und legen das bestätigte Ergebnis ausdrücklich als neue, inhaltlich geprüfte Version ab, ohne ältere Versionen zu ersetzen. [Paperless-ngx einrichten](../../plugins/paperless-ngx/README.md)

## Automatisierung und MCP

| Funktion | n8n | Node-RED | OpenAI MCP |
| --- | --- | --- | --- |
| ZIP-Paket | [ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-n8n.zip) | [Getestetes CI-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/actions/workflows/check.yml) | [ZIP · 1.0.1](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-mcp-openai.zip) |
| Einrichtung | [Teilworkflows importieren](../../plugins/n8n/README.md) | [Node-Modul installieren](../../plugins/node-red/README.md) | [BlockSign-MCP-Plugin](../../plugins/openai-mcp/README.md) |
| BlockSign-Anmeldung | API-Key als n8n-Credential | API-Key im Node-RED-Konfigurations-Credential | OAuth |
| PDF hochladen | Ja · Datei aus einem Workflow | Ja · Buffer aus einem Flow | Ja · PDF-Anhang |
| Signatur vorbereiten und versenden | Ja · EES, FES und QES | Ja · EES, FES und QES | Ja · über MCP |
| Elektronischer Zustellnachweis | Ja | Ja | Offen · gesondert zu prüfen |
| Status abrufen | Ja · Signatur und Zustellnachweis | Ja · Signatur und Zustellnachweis | Ja · Signaturstatus |
| Bestätigtes PDF abrufen | Ja · Datei im Workflow | Ja · Buffer im Flow | Ja · Download-Link |
| Audit-Trail zu Signaturen abrufen | Ja · JSON | Ja · JSON | Ja · über MCP |
| Rückablage im Quellsystem | Über den aufrufenden Workflow | Über den aufrufenden Flow | Offen |

Das Node-RED-Modul enthält getrennte Nodes für Upload, Einladung, Status und Nachweise. Ein stabiler Idempotenzschlüssel und persistenter Flow-Context schützen nach unklaren Antworten vor wiederholten Schreibvorgängen. [Node-RED einrichten](../../plugins/node-red/README.md)
