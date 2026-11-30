# BlockSign eSign für Propstack

Über die selbst gehostete Web-App versenden Mitarbeitende vorhandene PDFs aus **Kontakten, Immobilien oder Projekten**. BlockSign holt eine einfache, fortgeschrittene oder qualifizierte elektronische Signatur (EES, FES, QES) oder einen elektronischen Zustellnachweis ein. Typische Dokumente sind Makleraufträge, Besichtigungsbestätigungen und Objektunterlagen. Bestätigte PDFs lassen sich privat am ursprünglichen Datensatz ablegen. [Propstack-Dokument-API](https://docs.propstack.de/reference/dokumente) · [Propstack-ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-propstack.zip)

## Einrichtung

1. In Propstack unter **Verwaltung → API-Schlüssel** einen Schlüssel für API V1 anlegen. Er braucht Leserechte für die verwendeten Kontakte, Immobilien und Projekte sowie Rechte zum Lesen und Anlegen von Dokumenten. Alle für die Web-App freigeschalteten Mitarbeitenden arbeiten im CRM mit den Rechten dieses Schlüssels. Vorgänge in der App sind dem jeweiligen Benutzer und Datensatz zugeordnet. [Propstack-API und Berechtigungen](https://docs.propstack.de/)
2. Ein [BlockSign-Konto](https://blocksign.io/) mit eSign-API-Key einrichten. Für Konto, API-Key und Abrechnung ist Dennis erreichbar. [dennis@blocksign.io](mailto:dennis@blocksign.io)
3. Node.js 24 oder neuer und ein persistentes, privates Datenverzeichnis bereitstellen. Die App hinter einem HTTPS-Reverse-Proxy mit Anmeldung für das Maklerteam betreiben. Der Proxy setzt die Benutzerkennung und das gemeinsame Proxy-Geheimnis aus seiner eigenen Konfiguration. Er überschreibt gleichnamige eingehende Header.
4. Die folgenden Werte als Prozessumgebung setzen, mit `npm --prefix plugins/propstack start` starten und die App unter `https://esign.example.org/propstack` öffnen.

| Variable | Wert |
| --- | --- |
| `PROPSTACK_PUBLIC_URL` | HTTPS-Origin der App. |
| `PROPSTACK_API_KEY` | API-V1-Schlüssel des Propstack-Mandanten. |
| `PROPSTACK_PROXY_SECRET` | 64 Hex-Zeichen aus `openssl rand -hex 32`. Der Proxy gibt denselben Wert in `X-BlockSign-Proxy-Key` mit. |
| `PROPSTACK_DOWNLOAD_HOSTS` | Kommagetrennte, vollständige Hostnamen für die Datei-URLs der Propstack-Dokument-API und etwaige Weiterleitungen. Die App sendet den API-Key ausschließlich an die API. |
| `PROPSTACK_STORAGE_DIR` | Privates persistentes SQLite-Verzeichnis. Für jeden Mandanten ein eigener Pfad. |
| `PROPSTACK_STORAGE_KEY` | Stabiles Base64-kodiertes 32-Byte-Geheimnis aus `openssl rand -base64 32`. Verschlüsselt Vorgänge und Formulardaten. |
| `BLOCKSIGN_ESIGN_API_KEY` | eSign-API-Key des BlockSign-Kontos. |
| `HOST`, `PORT` | Interne Bind-Adresse und Port. Standard `127.0.0.1:3000`. |

### Beispiel für den Teamzugang

Der folgende nginx-Ausschnitt gehört in den HTTPS-Serverblock. Die Passwortdatei enthält pro Mitarbeitendem einen eigenen Benutzer. Eine bestehende SSO-Anmeldung kann dieselben Header mit einer stabilen Benutzerkennung setzen.

```nginx
location ~ ^/propstack(?:/|$) {
    auth_basic "BlockSign für Propstack";
    auth_basic_user_file /etc/nginx/propstack.htpasswd;
    proxy_set_header X-BlockSign-Operator $remote_user;
    proxy_set_header X-BlockSign-Proxy-Key "HIER-DEN-WERT-VON-PROPSTACK_PROXY_SECRET-EINSETZEN";
    proxy_set_header Authorization "";
    proxy_pass http://127.0.0.1:3000;
}
```

Der Anwendungsport bleibt im internen Netz. API-Keys, Proxy-Header und signierte Datei-URLs gehören nicht in die Zugriffslogs.

## Ablauf

1. Datensatztyp und interne numerische Propstack-ID eingeben. Ein direkter Link sieht beispielsweise so aus: `/propstack?case=property&record=42`. Die Typen sind `client` für einen Kontakt, `property` für eine Immobilie und `project` für ein Projekt.
2. PDF bis 10 MiB auswählen, Empfänger-E-Mail und Verfahren festlegen. Bei Signatur die Seite und X/Y-Koordinaten des Signaturfelds angeben.
3. Einladung senden. Unter **Meine Vorgänge** den Status aktualisieren. Nach Bestätigung steht das PDF zum Download bereit. Der Audit-Trail zu elektronischen Signaturen ist separat als JSON verfügbar.
4. **Privat in Propstack ablegen** erstellt eine PDF-Datei in der Akte mit dem Tag **BlockSign**. Die Ablage setzt das Dokument auf privat und schaltet die Nutzung als Exposé oder Landing-Page-Datei aus.
5. Bei unklarer Rückmeldung sucht **Ablage prüfen** in der Akte nach dem erwarteten Dokument und vergleicht den Dateiinhalt. Die Prüfung erzeugt keine neue Ablage.

## Tests und Betrieb

- Pro Speicherverzeichnis eine laufende App-Instanz betreiben. Datenbank und Schlüssel getrennt sichern. Die verschlüsselte Originaldatei wird nach bestätigtem Upload an BlockSign aus dem Vorgang entfernt.
- `npm --prefix plugins/propstack test` prüft Teamzugang, Datensatzbindung, Weiterleitungen, E-Signatur, Zustellnachweis und private Ablage mit simulierten APIs.
- `scripts/build-propstack.sh` baut `build/blocksign-esign-propstack.zip`.
- Die Abnahme mit einem freigeschalteten Propstack-Testmandanten und einem BlockSign-Konto ist offen. Sie umfasst den Download privater Dokumente über die konkreten Dateihosts, Versand und Abschluss beider Verfahren sowie die private Rückablage an den verwendeten Datensatztypen. [Propstack-Dateien](https://docs.propstack.de/reference/dokumente)
