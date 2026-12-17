# BlockSign eSign für n8n

Drei importierbare n8n-Teilworkflows für elektronische Signaturen (EES, FES, QES) und Zustellnachweise. Sie nehmen je Aufruf ein PDF oder einen Vorgangsstand entgegen. Ein eigener n8n-Workflow verbindet sie mit einer Dateiablage, einem ERP oder einem CRM. Die Vorlagen verwenden eingebaute n8n-Nodes. [ZIP herunterladen](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-n8n.zip)

## Einrichtung

1. Die drei JSON-Dateien aus `workflows/` in n8n importieren. In jedem HTTP-Request-Node dieselbe **Header Auth**-Credential auswählen. [n8n-Workflowimport](https://docs.n8n.io/workflows/export-import/)
2. Einen eSign-API-Key im [BlockSign-Konto](https://blocksign.io/) anlegen. In n8n heißt das Header-Feld der Credential `Authorization`. Der Wert lautet `Bearer <BlockSign-API-Key>`. BlockSign rechnet die gewählten Leistungen über das Konto ab. [BlockSign-API](https://blocksign.io/api/docs) · [Kontakt](mailto:dennis@blocksign.io)
3. Die drei Teilworkflows in n8n veröffentlichen (**Publish**). In einem eigenen Workflow mit **Execute Sub-workflow** und aktivierter Option **Wait for Sub-Workflow Completion** aufrufen. Bei einer Liste im aufrufenden Node den Modus **Run once for each item** wählen, damit jede Datei einzeln verarbeitet wird. [n8n-Teilworkflows](https://docs.n8n.io/flow-logic/subworkflows/)

## Ablauf

| Teilworkflow | Eingabe | Ergebnis |
| --- | --- | --- |
| [PDF hochladen](workflows/01-upload.json) | Ein PDF bis 10 MiB in `binary.file`. In `json` stehen `email` und optional `signer_firstname`, `signer_lastname`, `level`, `page`, `x`, `y`, `reference`. | `state` mit BlockSign-Dokument-ID und nächster Phase. |
| [Vorgang weiterführen](workflows/02-advance.json) | `json.state` unverändert aus dem letzten Ergebnis. | Führt einen Schritt aus, etwa Signatur vorbereiten, Einladung senden oder Status prüfen. Liefert den aktualisierten Zustand. |
| [Nachweis abrufen](workflows/03-evidence.json) | `json.state` und optional `json.artifact` mit `pdf` (Standard) oder `audit` (nur Signatur). | Prüft die Bestätigung bei BlockSign. Danach liegt das PDF in `binary.file` oder der Audit-Trail in `json.audit`. |

Wähle `document_type` als `signature` (Standard) oder `pod` und für beide Typen `level` als `aes` (EES, Standard, auch als `ees`), `fes` oder `qes`. Alte Vorgänge mit `level=pod` laufen als Zustellnachweis mit EES weiter. Bei Signaturen sind Seite 1 und X/Y jeweils 50 die Standardposition. `reference` ist optional und wird im Zustand mitgeführt, etwa für eine interne Auftragsnummer.

### Einen Auftrag mit Rückablage automatisieren

1. Im aufrufenden Workflow das vorhandene PDF laden und im Feld `file` bereitstellen. `email`, das gewünschte Verfahren und die Auftragsreferenz als JSON ergänzen.
2. **PDF hochladen** einmal ausführen und das ausgegebene `state` am Auftrag oder in einer n8n Data Table speichern.
3. **Vorgang weiterführen** mit diesem Zustand aufrufen. Bei `pending` das neue `state` speichern und frühestens nach `retryAfterSeconds` erneut aufrufen, etwa über einen Wait-Node oder einen geplanten Workflow. Pro Vorgang jeweils nur einen Aufruf gleichzeitig ausführen.
4. Bei `completed` den **Nachweis abrufen** und `binary.file` mit der gespeicherten Auftragsreferenz im Quellsystem ablegen. Ein zweiter Aufruf mit `artifact: "audit"` liefert bei Signaturen den Audit-Trail separat.

| Status | Behandlung |
| --- | --- |
| `pending` | Zustand speichern und nach `retryAfterSeconds` weiterführen. |
| `completed` | Nachweis abrufen oder das zurückgegebene Artefakt speichern. |
| `closed` | Vorgang beendet, etwa durch Ablehnung oder Ablauf. |
| `blocked` | `reason` und gegebenenfalls `httpStatus` prüfen, etwa bei fehlenden API-Rechten oder ausstehender Zahlung. |
| `review_required` | BlockSign-Vorgang vor einem weiteren Schreibversuch in BlockSign prüfen. Bei bekannter Vorgangs-ID lässt sich mit **Nachweis abrufen** eine inzwischen bestätigte Signatur oder Zustellung prüfen. |

Der aufrufende Workflow verwaltet den Zustand, die Zuordnung zum Quellsystem und die Aufbewahrung. Doppelte Starts aus der Quelle über die Auftrags- oder Dokument-ID abfangen. Transportfehler bei Schreiboperationen werden als unklarer Zustand zurückgegeben. Automatische Wiederholungen eines vollständigen Upload- oder Versandschritts bleiben deaktiviert.

Die Vorlagen deaktivieren das Speichern von Ausführungsdaten in den Teilworkflows. In produktiven Abläufen die Aufbewahrung im aufrufenden Workflow ebenfalls passend einstellen.

## Paket und Prüfung

`scripts/build-n8n.sh` baut das ZIP. `node plugins/n8n/src/workflows.mjs` aktualisiert die JSON-Dateien aus dem Quellcode. Die CI importiert die Vorlagen in n8n 2.49.9 und prüft Signatur und Zustellnachweis einschließlich der kompakten BlockSign-Versandbestätigung mit einer simulierten API. Ein Live-Test mit einem freigeschalteten BlockSign-Konto ist offen.

## BlockSign Connect

From the extracted ZIP on the server run `npm run connect -- --config /private/profile/connection.json` with Node.js 24. For a dedicated self-hosted instance, deploy the ZIP’s `custom/` directory as an n8n custom extension on every worker. Set `BLOCKSIGN_CONNECT_FILE` to the same absolute path. Generate a private random profile secret with `openssl rand -hex 32`. Set `BLOCKSIGN_N8N_PROFILE` to that value and save the same value in a BlockSign Connect credential. Import only the three `connect-workflows/` files and select the credential. The private extension needs validation in your n8n environment. For managed instances use the original `workflows/` and Header Auth. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
