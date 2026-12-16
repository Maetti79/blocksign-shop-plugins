# BlockSign eSign für Microsoft SharePoint · 0.1.0

Die selbst gehostete Node.js-App verbindet einen fest freigegebenen SharePoint-Vertragsordner mit BlockSign. Mitarbeitende prüfen ein PDF, starten eine Signatur oder einen Zustellnachweis mit EES, FES oder QES, verfolgen den Status und laden bestätigtes PDF beziehungsweise Audit-Trail herunter. Das bestätigte PDF kann anschließend in einen getrennten SharePoint-Nachweisordner geschrieben und per SHA-256 erneut geprüft werden.

## Voraussetzungen und Rechte

1. In Microsoft Entra ID eine App Registration für genau diesen Mandanten anlegen. Die App verwendet OAuth 2.0 Client Credentials mit `https://graph.microsoft.com/.default`; Geheimnisse gehören ausschließlich auf den Server. [App-only-Zugriff](https://learn.microsoft.com/graph/auth-v2-service)
2. Bevorzugt die Microsoft-Graph-Anwendungsberechtigung `Sites.Selected` verwenden, Admin-Consent erteilen und der App auf der ausgewählten Site Schreibzugriff geben. Alternativ funktionieren die breiteren, von den Datei-Endpunkten dokumentierten Anwendungsrechte `Files.ReadWrite.All` beziehungsweise `Sites.ReadWrite.All`, sie sind für einen produktiven Minimalzugriff aber nicht empfohlen. [Datei herunterladen](https://learn.microsoft.com/graph/api/driveitem-get-content), [Datei hochladen](https://learn.microsoft.com/graph/api/driveitem-createuploadsession)
3. Site-ID, Dokumentbibliothek/Drive-ID sowie zwei unterschiedliche Ordner-Item-IDs bestimmen: einen Quellordner und einen Nachweisordner. Die App prüft beim Start, dass der Drive zur konfigurierten Site gehört und beide Ordner erreichbar sind.
4. Ein BlockSign-Konto samt eSign-API-Key einrichten. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
5. `.env.example` kopieren, Werte setzen und den Node.js-24-Dienst hinter einem HTTPS-Reverse-Proxy starten. Der Proxy authentifiziert Mitarbeitende und setzt `X-BlockSign-Operator` und `X-BlockSign-Proxy-Key`; diese Header dürfen nicht aus dem öffentlichen Internet übernommen werden.

| Variable | Bedeutung |
| --- | --- |
| `SHAREPOINT_TENANT_ID` | Entra-Mandant als GUID oder verifizierte Mandantendomäne. |
| `SHAREPOINT_CLIENT_ID`, `SHAREPOINT_CLIENT_SECRET` | Server-Credential der App Registration. |
| `SHAREPOINT_SITE_ID`, `SHAREPOINT_DRIVE_ID` | Fest erlaubte Site und Dokumentbibliothek. |
| `SHAREPOINT_SOURCE_FOLDER_ID` | Ordner mit den zu prüfenden PDFs. |
| `SHAREPOINT_ARCHIVE_FOLDER_ID` | Getrennter Ordner für bestätigte BlockSign-PDFs. |
| `SHAREPOINT_PUBLIC_URL`, `SHAREPOINT_PROXY_SECRET` | Öffentliche HTTPS-Origin und 64-stelliges Hex-Geheimnis zum Team-Proxy. |
| `SHAREPOINT_STORAGE_DIR`, `SHAREPOINT_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis. |
| `BLOCKSIGN_ESIGN_API_KEY` | eSign-API-Key; alternativ BlockSign Connect verwenden. |

## Ablauf und Schutzmaßnahmen

1. `/sharepoint` listet höchstens 200 unmittelbare Dateien des fest konfigurierten Quellordners. Angeboten werden vollständige PDFs bis 10 MiB; Unterordner und andere Dateitypen bleiben unberührt.
2. Vor dem Versand lädt die App das PDF über Microsoft Graph und dessen kurzlebige, vorausautorisierte Download-URL. Der Graph-Bearer-Token wird nie an den Dateispeicher weitergegeben. ETag, Dateigröße, Ordner- und Drive-Zuordnung werden vor und nach dem Download geprüft.
3. Bediener, Ordner, Datei-ID, ETag, PDF-Inhalt, Empfänger und Verfahren bilden einen stabilen Vorgangsschlüssel. Dadurch erzeugen parallele Seiten und unklare Versandantworten keine zweite BlockSign-Einladung.
4. Nach Abschluss stehen bestätigtes PDF und bei Signaturen der Audit-Trail bereit. **In Microsoft SharePoint ablegen** startet eine Upload-Session mit `conflictBehavior=fail`; vorhandene Dateien werden weder ersetzt noch umbenannt. Die gespeicherte PDF wird erneut heruntergeladen und vollständig per SHA-256 verglichen.

Die App verändert oder löscht keine Quelldatei und sendet keine SharePoint-E-Mail. Microsoft weist darauf hin, dass vorausautorisierte Download-URLs nur kurz gültig sind; sie werden sofort benutzt und weder gespeichert noch protokolliert. Upload-Sessions können bei Konflikten, Quoten- oder Netzwerkfehlern scheitern. Die Schaltfläche **Ablage prüfen** gleicht eine möglicherweise bereits gespeicherte Datei ab, ohne einen zweiten Upload auszulösen.

## Installation, Connect und Tests

```bash
unzip blocksign-esign-sharepoint.zip
cd blocksign-sharepoint
npm run connect
npm --prefix packages/typescript ci
npm start
```

- `npm --prefix plugins/sharepoint test` prüft OAuth, Site-/Drive-/Ordnerbindung, Dateirevision, Vorschau, EES/FES/QES, Zustellnachweis, getrennte Bediener, Doppelversandschutz, Nachweise und kollisionssichere Rückablage mit simulierten Diensten.
- `scripts/build-record-app.sh sharepoint` baut `build/blocksign-esign-sharepoint.zip`; CI entpackt und testet dieses Paket erneut.
- Die Live-Abnahme mit einem freigeschalteten Microsoft-365-Testmandanten bleibt offen. Dabei sind Admin-Consent, `Sites.Selected`-Grant, Sensitivity-/Retention-Labels, Conditional Access, Quoten und die tatsächliche Dokumentbibliothek zu prüfen.

Es werden keine echten Signaturen, E-Mails oder produktiven SharePoint-Änderungen in den automatisierten Tests ausgelöst.
