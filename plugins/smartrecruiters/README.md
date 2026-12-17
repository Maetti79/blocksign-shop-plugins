# BlockSign eSign für SmartRecruiters

Die selbst gehostete Web-App verarbeitet PDF-Anhänge im Kontext einer konkreten SmartRecruiters-Bewerbung. Recruiter prüfen das Original, fordern eine Signatur oder einen Zustellnachweis mit EES, FES oder QES über BlockSign an und legen das bestätigte PDF anschließend als neuen `GENERIC_FILE`-Anhang bei derselben Bewerbung ab.

## Voraussetzungen und Einrichtung

1. Im SmartRecruiters **Credential Manager** ein OAuth-Client-Credential für den Dienst erstellen. Die Integration benötigt ausschließlich `candidates_read` zum Lesen von Kandidat, Bewerbung und Anhängen sowie `candidates_create` zum Hinzufügen des bestätigten Anhangs. Zusätzlich muss das Credential eine Systemrolle beziehungsweise Access Group besitzen, die den betreffenden Kandidaten und Job sehen und Anhänge hinzufügen darf. API Keys haben organisationsweiten Zugriff und sind laut Hersteller nur für Tests empfohlen; die App verwendet deshalb OAuth 2.0 Client Credentials. [Authentifizierung](https://developers.smartrecruiters.com/docs/authentication), [Client-Credentials-Ablauf](https://developers.smartrecruiters.com/docs/authentication-oauth-client-credential), [Scopes](https://developers.smartrecruiters.com/docs/access-scopes)
2. Einen BlockSign-eSign-API-Key einrichten. Für Konto, API-Key und Abrechnung ist Dennis erreichbar: [dennis@blocksign.io](mailto:dennis@blocksign.io).
3. `plugins/smartrecruiters/.env.example` kopieren, Werte setzen und den Node.js-24-Dienst hinter einem HTTPS-Reverse-Proxy starten. Der Proxy authentifiziert Recruiter und setzt `X-BlockSign-Operator` und `X-BlockSign-Proxy-Key`; eingehende öffentliche Header mit diesen Namen müssen entfernt werden.

| Variable | Bedeutung |
| --- | --- |
| `SMARTRECRUITERS_PUBLIC_URL` | Öffentliche HTTPS-Origin des Dienstes. |
| `SMARTRECRUITERS_PROXY_SECRET` | 64 Hex-Zeichen als Geheimnis zwischen Proxy und App. |
| `SMARTRECRUITERS_STORAGE_DIR`, `SMARTRECRUITERS_STORAGE_KEY` | Privates SQLite-Verzeichnis und stabiles Base64-kodiertes 32-Byte-Geheimnis. |
| `SMARTRECRUITERS_CLIENT_ID`, `SMARTRECRUITERS_CLIENT_SECRET` | OAuth-Client-Credential mit den beiden genannten Scopes und einer begrenzten Rolle. |
| `BLOCKSIGN_ESIGN_API_KEY` | eSign-API-Key des BlockSign-Kontos. |
| `HOST`, `PORT` | Interne Bind-Adresse und Port, standardmäßig `127.0.0.1:3000`. |

## Ablauf und Schutzmaßnahmen

1. Die Kandidaten- und Job-ID mit `~` verbinden und öffnen, zum Beispiel `/smartrecruiters?record=candidate_123~job-456`. Die App ruft zuerst genau `/candidates/{id}/jobs/{jobId}` ab. Ein unbekannter, nicht zugeordneter oder nicht berechtigter Kontext wird von SmartRecruiters mit 403/404 abgewiesen. [Bewerbung abrufen](https://developers.smartrecruiters.com/reference/candidatesgetapplication-1)
2. Die App listet nur Anhänge aus `/candidates/{id}/jobs/{jobId}/attachments`. Angeboten werden PDFs bis 10 MiB. Der Download erfolgt über den aktuellen, nicht veralteten Endpunkt `/candidates/attachments/{attachmentId}`; SmartRecruiters weist bei fehlender Berechtigung und bei erkannter Malware mit 403 ab. Vor und nach dem Download werden Name, Typ und – sofern geliefert – Größe erneut geprüft. [Anhänge der Bewerbung](https://developers.smartrecruiters.com/reference/candidatesattachmentslistforjob-1), [Anhang herunterladen](https://developers.smartrecruiters.com/reference/candidatesattachmentsgetforjob-1)
3. Original prüfen, Empfängeradresse kontrollieren, Dokumenttyp (Signatur oder Zustellnachweis) und Stufe (EES, FES oder QES) wählen und senden. Der lokale Vorgang ist an Recruiter, Kandidat und Job gebunden. Ein stabiler Idempotenzschlüssel und die Statusabfrage verhindern einen zweiten Versand nach einer unklaren BlockSign-Antwort.
4. Status aktualisieren und bestätigtes PDF beziehungsweise Audit-Trail herunterladen. **In SmartRecruiters ablegen** erzeugt einen neuen `GENERIC_FILE`-Anhang im selben Kandidaten-/Job-Kontext. Die App begrenzt die Rückablage auf 2 MiB, entsprechend dem von SmartRecruiters für Bewerbungsanhänge dokumentierten Grenzwert. [Anhang hinzufügen](https://developers.smartrecruiters.com/reference/candidatesattachmentsaddforjob-1), [Dateigrenze](https://developers.smartrecruiters.com/docs/post-an-application)
5. Ist die Upload-Antwort verloren gegangen, wird nicht erneut hochgeladen. **Ablage prüfen** sucht im selben Bewerbungskontext nach genau einem gleichnamigen PDF und vergleicht den SHA-256-Inhalt.

Die App verändert weder Kandidatenstatus noch Quelldokumente und versendet keine Nachrichten über SmartRecruiters. Das Candidate API ist adaptiv gedrosselt; Herstellerangaben nennen höchstens acht parallele Aufrufe, 429 mit `Retry-After` sowie ein empfohlenes Timeout von mindestens 128 Sekunden. Die App verwendet 130 Sekunden, führt höchstens einen kurzen, servergesteuerten Retry aus und speichert keine OAuth-Tokens dauerhaft. [Customer API](https://developers.smartrecruiters.com/docs/customer-overview), [Limits](https://developers.smartrecruiters.com/docs/application-api-1)

## Tests und offene Live-Abnahme

- `npm --prefix plugins/smartrecruiters test` prüft OAuth, Rollenfehler, Kandidaten-/Job-Zuordnung, PDF-Vorschau, EES/FES/QES, Zustellnachweis, Status, bestätigtes PDF, Audit-Trail, Doppelversandschutz und hash-geprüfte Rückablage mit simulierten Diensten.
- `scripts/build-record-app.sh smartrecruiters` erzeugt `build/blocksign-esign-smartrecruiters.zip`.
- Offen bleibt die Live-Abnahme mit einem freigeschalteten SmartRecruiters-Kundenkonto und BlockSign-Testkonto. Dabei sind insbesondere die kundenspezifische Systemrolle/Access Group, die tatsächlich gewährten Scopes, Malware-Prüfung, Anhangslimits und adaptive Drosselung zu bestätigen. Eine Marketplace-Veröffentlichung ist nicht Bestandteil dieses Pakets.

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
