# BlockSign eSign für assfinet Cloud

Über die Web-App wählen Mitarbeitende ein PDF aus einer Kunden-, Vertrags- oder Schadenakte in der assfinet Cloud und versenden es zur elektronischen Signatur oder zum bestätigten Empfang (Zustellnachweis). Für beide Typen stehen EES, FES und QES zur Wahl. Typische Dokumente sind Maklervollmachten, Beratungsdokumentation, Vertragsunterlagen und Schadenmitteilungen.

Die App nutzt die Cloud-API, etwa für ams6 oder mit der Cloud synchronisierte ams.5-Bestände. Sie öffnet sich als eigener Webdienst. Die Anmeldung und die Dateirechte kommen von assfinet. [assfinet Cloud-API](https://assfinet.atlassian.net/wiki/spaces/KNOW/pages/55084541), [Dokumentzugriff](https://assfinet.atlassian.net/wiki/spaces/KNOW/pages/1465483268/)

## Einrichtung

1. Einen assfinet Cloud-Mandanten mit freigeschalteter API verwenden. Bei assfinet einen OAuth-Client für `openid drive`, Authorization Code mit PKCE (S256) und die Rücksprung-URL `https://esign.example.org/assfinet/callback` registrieren. Die App verwendet den assfinet-Zugriffsmodus `Mitarbeiter`. [API-Demozugriff](https://assfinet.atlassian.net/wiki/spaces/KNOW/pages/1443463203/), [OpenID-Konfiguration](https://account.assfinetcloud.de/.well-known/openid-configuration)
2. Ein [BlockSign-Konto](https://blocksign.io/) mit eSign-API-Key einrichten. Für Konto, API-Key und Abrechnung ist Dennis erreichbar. [dennis@blocksign.io](mailto:dennis@blocksign.io)
3. Einen Node.js-24-Dienst hinter HTTPS betreiben. Der Reverse-Proxy reicht die Pfade unter `/assfinet` durch. Querystrings und Formularinhalte gehören wegen des OAuth-Codes und der Dokumentdaten nicht in die Zugriffslogs.
4. `config.example.env` kopieren, die folgenden Werte als Prozessumgebung setzen, mit `npm --prefix plugins/assfinet start` starten und die App unter `https://esign.example.org/assfinet` öffnen.

| Variable | Wert |
| --- | --- |
| `ASSFINET_PUBLIC_URL` | Öffentliche HTTPS-Origin der App. |
| `ASSFINET_CLIENT_ID`, `ASSFINET_CLIENT_SECRET` | Zugangsdaten des freigeschalteten assfinet-OAuth-Clients. |
| `ASSFINET_ENV` | `production` (Standard) oder `staging`. |
| `ASSFINET_LICENSE` | Exakte Lizenzkennung des zugelassenen Cloud-Mandanten. |
| `ASSFINET_DOWNLOAD_HOSTS` | Kommagetrennte Azure-Blob-Hostnamen des assfinet-Mandanten, z. B. `mein-speicher.blob.core.windows.net`. Die Download-Anfrage geht ausschließlich an diese Hosts und enthält keinen OAuth-Token. |
| `ASSFINET_STORAGE_DIR` | Privates persistentes SQLite-Verzeichnis. Pro Installation ein eigener Pfad. |
| `ASSFINET_STORAGE_KEY` | Stabiles Base64-kodiertes 32-Byte-Geheimnis aus `openssl rand -base64 32`. Verschlüsselt Vorgänge und Formularsitzungen. |
| `BLOCKSIGN_ESIGN_API_KEY` | eSign-API-Key des BlockSign-Kontos. |
| `ASSFINET_ARCHIVE_ENABLED` | `true` schaltet die PDF-Rückablage frei. Zuerst mit einem Testdokument prüfen, wie assfinet die Ablage über Standardschlagwörter und Freigabeprofile im Kundenportal sichtbar macht. [assfinet-Freigabeprofile](https://assfinet.atlassian.net/wiki/spaces/KNOW/pages/55117404) |
| `HOST`, `PORT` | Interne Bind-Adresse und Port. Standard `127.0.0.1:3000`. |

## Ablauf

1. **Mit assfinet anmelden** wählen.
2. Datensatztyp und GUID des bestehenden Datensatzes eingeben. Ein Direktlink wie `/assfinet?case=Vertrag&record=<GUID>` öffnet die Akte nach der Anmeldung. Unterstützte Typen sind `Kunde`, `Vertrag` und `Schaden`.
3. Ein PDF bis 10 MiB auswählen, Empfänger-E-Mail und Verfahren festlegen. Bei Signatur die Seite und X/Y-Koordinaten des Signaturfelds angeben.
4. Einladung senden. Unter **Meine Vorgänge** den Status aktualisieren. Vorgänge gehören zum angemeldeten Mitarbeiter und zur geöffneten Akte. Bleibt die Antwort nach dem Signaturversand aus, prüft die App beim Wiederholen zuerst die bestehende BlockSign-Anfrage und sendet keine zweite Einladung. Beim Zustellnachweis bleibt ein unklar beantworteter Versand zur manuellen Prüfung gesperrt.
5. Nach Bestätigung das PDF herunterladen. Zu Signaturen steht der Audit-Trail als JSON zum Download bereit. Wenn die Rückablage aktiviert ist, legt **In assfinet ablegen** das bestätigte PDF in derselben Cloud-Akte ab.

Die Statusabfrage erfolgt im geöffneten Dienst. Nach Ablauf der Sitzung erneut mit assfinet anmelden. Bei unklarer Rückmeldung zur Rückablage sucht **Ablage prüfen** in der Akte nach der erwarteten Datei. Die Prüfung erstellt keine neue Ablage.

## Betrieb und Prüfung

- Pro Speicherverzeichnis eine laufende App-Instanz betreiben. Datenbank und Schlüssel getrennt sichern. Die Originaldatei wird nach bestätigtem Upload an BlockSign aus dem Vorgang entfernt. Vorgangsdaten bleiben lokal in SQLite gespeichert.
- `npm --prefix plugins/assfinet test` prüft Anmeldung, Lizenz- und Datensatzbindung, EES/FES/QES und Zustellnachweis über den gemeinsamen Workflow, verlorene Versandantworten ohne Doppelversand sowie die Rückablage mit simulierten APIs.
- `scripts/build-assfinet.sh` baut `build/blocksign-esign-assfinet.zip`.
- Die Abnahme mit dem zu registrierenden OAuth-Client, einem freigeschalteten assfinet-Testmandanten und einem BlockSign-Konto ist offen. Die Synchronisation der Rückablage aus der Cloud in ams.5 gehört zur Abnahme. [API-Dokumentation und Schema](https://drive-staging.assfinetcloud.de/swagger/index.html)

## BlockSign Connect

Use Node.js 24 and run `npm run connect` in the unpacked ZIP root. Use `npm run blocksign -- test` and `npm start` with the same profile. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
