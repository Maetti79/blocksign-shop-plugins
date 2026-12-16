# BlockSign eSign für WooCommerce

[Zur Projektübersicht](../../README.md)

## Installation und Betrieb

1. Baue die Plugin-ZIP mit `scripts/build-woocommerce.sh`. Lade `build/blocksign-esign-woocommerce.zip` unter **Plugins → Installieren → Plugin hochladen** hoch und aktiviere das Plugin. Bei Composer-verwalteten WordPress-Installationen ist alternativ `composer require blocksign/woocommerce-esign` vorgesehen.
2. Lege ein einfaches **virtuelles** Produkt mit gewünschtem Preis an. WooCommerces Standard-Downloadfunktion bleibt für dieses Produkt ausgeschaltet.
3. Kopiere die Erklärung als `agreement.pdf` und das Exposé als `download.pdf` in ein Verzeichnis außerhalb des Webroots, das der PHP-Prozess lesen kann und das der Webserver auch über Aliase nicht veröffentlicht. Die Erklärung braucht Platz für das Signaturfeld an der im nächsten Schritt konfigurierten Position.
4. Melde dich bei [BlockSign](https://blocksign.io/login) an und erstelle einen API-Key für eSign. Hinterlege unter **Einstellungen → BlockSign eSign** den Schlüssel und den absoluten Pfad zum privaten PDF-Verzeichnis. Wenn du die Werte in `wp-config.php` als `BLOCKSIGN_ESIGN_API_KEY` und `BLOCKSIGN_ESIGN_FILES` aus der Serverkonfiguration bereitstellst, haben diese Werte Vorrang.
5. Wähle unter **Einstellungen → BlockSign eSign** den Produktbereich sowie Signaturniveau, Seite und Position. Für die Signaturanfrage ist eine gültige E-Mail-Adresse erforderlich.

Ein im Backend gespeicherter API-Key liegt in der Shop-Datenbank. Das Kennwortfeld erscheint bei jedem Öffnen leer. Um den gespeicherten Key zu löschen, aktiviere **Remove the saved key** und speichere das Formular.

Der Job in WooCommerce Action Scheduler lädt die Erklärung hoch, bereitet die Signaturanfrage vor, sendet die BlockSign-Einladung und prüft anschließend den Status. Nach bestätigtem Abschluss erscheint der Link in der WooCommerce-Bestellansicht beim erneuten Laden. Die Downloadroute prüft Bestellberechtigung und Signaturstatus bei jedem Aufruf. Für Gastbestellungen ist der Bestellschlüssel der Zugangsschlüssel und entsprechend vertraulich zu behandeln.

Action Scheduler benötigt einen funktionierenden WordPress-Cron. Die Statusabfrage endet spätestens nach sieben Tagen. Wenn ein Upload oder das Anlegen einer Signaturanfrage mit unklarem Ergebnis fehlschlägt, hält der Job zur manuellen Prüfung an und hinterlegt eine Bestellnotiz. Bei einer unklaren Antwort auf den Einladungsversand prüft der Job dagegen ausschließlich die bereits gespeicherte BlockSign-Request-ID; er versendet keine zweite Einladung. Kann der Status innerhalb von sieben Tagen nicht bestätigt werden, bleibt der Vorgang zur manuellen Prüfung gesperrt. Die beiden PDF-Dateien müssen für bestehende Bestellungen unverändert verfügbar bleiben. Der Pilot prüft ihre SHA-256-Werte. Ein produktiver Wechsel von Dokumentversionen benötigt getrennte private Dateien pro Version.


## Signaturposition mit einem Test-PDF prüfen

Speichere zuerst den eSign-API-Key unter **Einstellungen → BlockSign eSign**. Unter **Test a signature position** wählst du ein PDF bis 10 MiB, gibst die E-Mail-Adresse eines Testempfängers ein und legst Signaturstufe, Seite und X/Y fest. Seite 1 ist die erste Seite. X wird vom linken, Y vom oberen Seitenrand gemessen. Der Test übernimmt zunächst die gespeicherten Werte, lässt sich aber unabhängig davon ändern.

Öffne die BlockSign-Einladung, um das Feld im Signaturablauf zu prüfen. Nach dem Signieren stehen **Check test status** und der Download des signierten Test-PDFs bereit. Wenn BlockSign das Dokument noch verarbeitet, kannst du den vorbereiteten Test über **Continue test invitation** fortsetzen. Bei unklarem Versandstatus prüfe zuerst die angezeigte BlockSign-Referenz.

Der Test legt keine Bestellung an. Das Upload-PDF wird nicht in die WordPress-Mediathek übernommen. BlockSign verarbeitet das Test-PDF und versendet die Einladung über dein Konto. Für den Test können Gebühren anfallen. [BlockSign-Preise](https://blocksign.io/pricing)

## Produktzuordnung

Unter **Protected products** wählst du für welche Produkte die Einstellung gilt.

- **Single product** verwendet die bestehende Produkt-ID. Diese Auswahl gilt beim Update automatisch weiter. Mit Produkt-ID 0 werden in diesem Modus keine neuen Vorgänge angelegt.
- **Product category** verwendet die eingegebene Kategorie-ID. Berechtigt sind geeignete virtuelle Produkte, die direkt dieser Kategorie zugeordnet sind.
- **Products marked on their edit screen** verwendet die Checkbox **Require BlockSign eSign** unter **Produktdaten → Allgemein** des klassischen WooCommerce-Produkteditors.
- **All eligible virtual products** gilt für geeignete virtuelle Produkte im ganzen Shop. Produkte mit einem aktiven eigenen Shop-Download bleiben außerhalb dieser Auswahl.

Die Modulkonfiguration gilt für alle erfassten Produkte. Das erste Pflichtdokument und der private Download können je Produkt abweichen. Bestellungen können geschützte und ungeschützte Produkte kombinieren. Der Shop zeigt für jedes geschützte Produkt einen eigenen Downloadlink, sobald alle Pflichtdokumente der Bestellung bestätigt sind. Identische Dokumente mit identischen Signaturparametern werden pro Bestellung einmal angefordert. Änderungen der Zuordnung gelten für neue Bestellungen.

## Eigene PDFs je Produkt

Lade unter **Einstellungen → BlockSign eSign → Document library** ein Vertrags-PDF bis 10 MiB hoch und speichere Signaturstufe, Seite und X/Y-Position. WordPress benötigt Schreibzugriff auf das konfigurierte private PDF-Verzeichnis. Wähle das Dokument im Produkteditor unter **Produktdaten → Allgemein → BlockSign document**. Die Auswahl legt das erste Pflichtdokument samt Position fest. Aktiviere den Schutz des Produkts über die passende Produktregel.

Mit **Use the agreement filename below** gilt weiterhin das Dateifeld **BlockSign primary agreement PDF** mit der globalen Signaturposition. Bei **BlockSign protected download PDF** legst du das freizugebende PDF fest. Die Dateien müssen im privaten BlockSign-Verzeichnis liegen. Leere Felder verwenden `agreement.pdf` und `download.pdf`.

Bestellungen speichern Dateinamen, Dateihashes und Signaturpositionen. Änderungen an der Bibliothek oder Produktzuordnung gelten für neue Bestellungen. Lass die zugehörigen Dateien für bestehende Bestellungen unverändert verfügbar. Lade für geänderte Inhalte ein neues Dokument hoch.

## Signaturniveau und Position

Das Modul bietet EES, FES und QES an. X und Y werden in PDF-Einheiten vom linken bzw. oberen Seitenrand gemessen. Standard ist EES auf Seite 1 bei X/Y = 50/50. Die Bestellung speichert die gewählten Werte. Ältere Bestellungen behalten ihre bisherigen Standardwerte. Welche Signaturstufen genutzt werden können, hängt vom BlockSign-Konto ab.

## Mehrere Pflichtdokumente

Standardmäßig verwendet das Modul `agreement.pdf` als erstes Pflichtdokument. Hinterlege weitere PDF-Dateien im selben privaten Verzeichnis und trage sie unter **Additional required PDFs** ein, eine pro Zeile.

```text
mandate.pdf | EES | 1 | 50 | 50
terms.pdf | FES | 2 | 12.5 | 40
```

Die Felder geben Dateiname, Signaturniveau, PDF-Seite und X/Y-Koordinaten an. Verwende eindeutige PDF-Dateinamen ohne Verzeichnispfad. `agreement.pdf` und `download.pdf` sind reserviert. Die Bestellung speichert die Dokumentliste, die Signaturparameter und die Dateihashes beim Kauf. Bestehende Bestellungen behalten ihre bisherigen Anforderungen.

Für zusätzliche Dokumente einer Produktkategorie nutze **Additional PDFs by product category**. Setze die Kategorie-ID an den Zeilenanfang, zum Beispiel `21 | category-terms.pdf | FES | 1 | 50 | 50`. Bei einem geschützten Produkt gelten die Dokumente seiner direkt zugeordneten Kategorien zusätzlich zu den shopweiten Dokumenten. Identische Dokumente mit identischen Einstellungen werden zusammengeführt.

Der Worker startet das nächste Dokument, nachdem BlockSign das vorherige bestätigt hat. Der Shop gibt den Download erst frei, wenn alle Pflichtdokumente unterschrieben sind. Ein abgebrochener oder abgelaufener Vorgang hält die Freigabe gesperrt.

## Signatur nach Zahlung

Hat die Bestellung einen positiven Gesamtbetrag, wartet der Shop auf die Zahlungsbestätigung. Bei 0 € bleibt der bestehende Ablauf erhalten. Verwende für bezahlte Produkte eine Zahlungsart, die erst nach Zahlungseingang einen bezahlten Status setzt. Die Standard-Nachnahme wird für diese Downloads nicht unterstützt und sollte für das Produkt im Shop deaktiviert sein.

## Zeitpunkt pro Produkt oder Kategorie

Unter **Signature timing by product or category** lassen sich für geschützte Produkte abweichende Zeitpunkte eintragen. **Signature timing** bleibt der Standard für Produkte ohne passende Regel.

```text
category | 21 | before_order
product | 42 | before_payment
product | 43 | after_payment
```

Eine Produktregel hat Vorrang. Treffen mehrere Kategorieregeln zu, gilt der früheste der gewählten Zeitpunkte. In gemischten Warenkörben startet das Plugin zuerst die Dokumente vor Bestellabgabe. Weitere Dokumente können die Zahlung auf der Bestellzahlungsseite sperren oder erst nach Zahlungseingang starten. Bei 0 € werden Dokumente der Zahlungsphasen nach der Bestellabgabe angefordert. Identische Dokumente mit identischen Signaturdetails werden einmal zum frühesten erforderlichen Zeitpunkt bestätigt. Für die Auslieferung müssen alle Pflichtdokumente vollständig bestätigt sein.

WooCommerce reagiert auf Zahlungsbestätigung und Statuswechsel. Der Vorgang verlangt einen bezahlten Status und ein Zahlungsdatum. Auch wenn nur ein Teilbetrag erstattet wurde, bleibt der Download gesperrt.

## Signatur vor Zahlung

Wähle unter **Einstellungen → BlockSign eSign** bei **Signature timing** die Option **Before payment**. Die Einstellung gilt für neue bezahlte Bestellungen des konfigurierten PDF-Produkts. Der klassische Checkout (Shortcode) und Checkout Blocks legen eine offene Bestellung an und leiten zur Bestellansicht weiter, während BlockSign die Einladungen versendet. Nach der letzten bestätigten Signatur erscheint dort **Continue to payment**. Gäste können die Bestellansicht nach dem Signieren erneut öffnen. WooCommerce prüft die Signaturen auch bei einem direkten Aufruf des Bestellzahlungsformulars.

Diese Variante setzt einen Zahlungsanbieter voraus, der WooCommerces standardmäßige Seite zur Zahlung offener Bestellungen unterstützt. Verwende für das geschützte Produkt den normalen Checkout ohne Express-Zahlungsbuttons. Der Store-API-Checkout gibt während der Signatur einen ausstehenden Zahlungsstatus und den Link zur Bestellansicht zurück. Im Block-Template der Bestellbestätigung zeigt der Block **Zusätzliche Informationen** die Signaturhinweise und den Zahlungslink. Die Bestellung wird vor der Signatur angelegt. Wenn die Unterschrift vor einer verbindlichen Bestellung vorliegen muss, brauchst du eine Sperre vor der verbindlichen Bestellabgabe.

## Bestellabgabe erst nach Signatur

Wähle unter **Signature timing** die Option **Before order**. Der erste Checkout-Versuch prüft die Angaben und plant die BlockSign-Einladungen im Hintergrund. Der Kunde bleibt auf der Checkout-Seite. Nach der Bestätigung aller Pflichtdokumente sendet er das Formular erneut ab. Erst dann legt WooCommerce die Bestellung an und startet bei einem zahlungspflichtigen Warenkorb die Zahlung. Die Auswahl gilt auch für 0‑€‑Bestellungen.

Die Bestätigung gilt bis zu sieben Tage für die Checkout-Sitzung, den Warenkorb, die E-Mail-Adresse, den Gesamtbetrag und die Dokumentversionen. Eine Bestellung verbraucht die Bestätigung. Bei geänderten Angaben startet ein neuer Vorgang. Wenn die Bestellerstellung nach dem Verbrauch fehlschlägt, muss der Kunde erneut bestätigen. Der Modus gilt im klassischen Checkout und in Checkout Blocks ohne Express-Zahlungsbuttons. Checkout Blocks kann einen internen Bestellentwurf speichern. Er bleibt bis zur Bestätigung ein Entwurf, und der Zahlungsanbieter wird in dieser Phase nicht aufgerufen.

## Versandfreigabe für physische Produkte

Aktiviere **Require BlockSign before shipping** unter **Produktdaten → Allgemein** für ein einfaches, physisches Produkt. Das Produkt verwendet seine eigenen oder die shopweiten Pflichtdokumente. Für die Versandposition ist keine private Download-Datei erforderlich. Enthält ein Warenkorb eine solche Position, gilt die Versandfreigabe für die gesamte Bestellung.

Nach der Zahlung führt WooCommerce eine noch offene Bestellung unter **Awaiting BlockSign confirmation**. Der Bestand wird mit der regulären WooCommerce-Logik berücksichtigt. Sind die Pflichtdokumente bestätigt, setzt der Worker die Bestellung auf **Processing**, damit die Versandbearbeitung beginnen kann. Bestätigen Kunden die Dokumente bereits vor der Bestellabgabe oder Zahlung, geht die Bestellung nach erfolgter Zahlung direkt in die reguläre Bearbeitung.

Versand- und ERP-Integrationen müssen den WooCommerce-Status **Processing** abwarten. Eine Integration, die schon auf das Zahlungsevent versendet, braucht eine eigene Sperre. Prüfe den Ablauf mit deinem Zahlungsanbieter und deiner Versandsoftware im Testshop. Nachnahme wird für geschützte Bestellungen nicht unterstützt.

## Mitgliederbereich oder Kundenzugang freigeben

Erstelle eine **private WordPress-Seite** ohne Seitenpasswort und trage ihre ID bei einem einfachen virtuellen Produkt unter **Produktdaten → Allgemein → BlockSign private access page ID** ein. Käufer müssen sich vor dem Checkout anmelden. Die Produktzuordnung gilt unabhängig vom gewählten Bereich für PDF-Downloads. Eine Download-Datei ist für das Zugangsprodukt nicht erforderlich.

Sobald die Zahlung und alle Pflichtdokumente bestätigt sind, erscheint der Link in der Bestellansicht unter **Mein Konto**. Bei jedem Aufruf prüft der Shop das angemeldete Kundenkonto, die Bestellposition sowie den Zahlungs- und Bestätigungsstatus. Stornierte oder erstattete Bestellungen verlieren den Zugang. Änderungen der Seiten-ID am Produkt gelten für neue Bestellungen. Die Seite muss auch danach privat bleiben.

Der geschützte Bereich gibt den gespeicherten Seiteninhalt aus. Verwende dort keine vertraulichen Dateien aus der öffentlich erreichbaren WordPress-Mediathek. Für solche PDFs steht der geschützte Download des Moduls zur Verfügung.

## Elektronischer Zustellnachweis

Wähle **Proof of delivery** für das erste Pflichtdokument und dann EES, FES oder QES. Für ein zusätzliches PDF verwende etwa `mitteilung.pdf | POD | FES`. Bei einer Kategorie stellst du ihre ID voran, zum Beispiel `21 | mitteilung.pdf | POD | QES`. Die Kurzform `mitteilung.pdf | POD` entspricht EES. Für die Empfangsbestätigung entfällt die Signaturposition.

Der Shop wartet auf die Bestätigung für genau dieses Dokument und diesen Empfänger. Eine versendete Einladung genügt für die Freigabe nicht. Ist die private Archivierung aktiviert, speichert das Modul das zugestellte PDF mit dem von BlockSign eingebetteten Nachweis als `<document-id>.delivery.pdf`. Der Ablauf ist mit simulierten API-Antworten geprüft. Der Test mit einem echten BlockSign-Konto steht noch aus.

## Signierte PDFs und Audit-Trails archivieren

Lege für die optionale Archivierung ein separates, privates Verzeichnis außerhalb aller Webroots an. Definiere in `wp-config.php` zusätzlich die Konstante `BLOCKSIGN_ESIGN_ARCHIVE` mit dem absoluten Pfad. Der WordPress-Cron-Benutzer benötigt dort Schreibzugriff.

Nach Bestätigung aller Pflichtsignaturen ruft der Hintergrundjob pro BlockSign-Vorgang das signierte PDF und den Audit-Trail ab. Er speichert sie im Unterordner `woocommerce-<site-id>-<bestell-id>` als `<request-id>.pdf` und `<request-id>.audit.json`. Das Limit für ein signiertes PDF beträgt 16 MiB. Die Dateien sind über den Server verfügbar. Ein Fehler bei der Archivierung wird protokolliert und lässt die normale Downloadfreigabe unberührt. Abgeschlossene Bestellungen ohne geplanten Hintergrundjob werden beim Aktivieren der Archivierung nicht rückwirkend verarbeitet.

## Prüfung vor einem Live-Einsatz

Führe in einem Testshop eine Gast- und eine Kontobestellung durch. Prüfe die Sperre vor Abschluss, die BlockSign-Einladung, das Erscheinen des Links nach Bestätigung, den Download und den verweigerten Zugriff mit ungültigem Bestellschlüssel. Prüfe klassischen Checkout und Checkout Blocks separat. In dieser Repository-Version wurde der Live-Ablauf mit WooCommerce und einem BlockSign-API-Key noch nicht verifiziert.

Teste mit einer verzögerten Zahlung und zwei Pflichtdokumenten. Vor der Zahlungsbestätigung darf keine Signaturanfrage starten. Nach der Zahlung bleibt das PDF bis zur zweiten Unterschrift gesperrt. Prüfe anschließend den Download und die erneute Sperre nach Stornierung oder Erstattung. Die neuen Zahlungsabläufe sind in der CI mit simulierten Shop- und BlockSign-Antworten geprüft.

## BlockSign Connect

Install the complete plugin ZIP. Set `BLOCKSIGN_CONNECT_FILE` outside the web root for the shop and its workers. In the installed module directory run `php blocksign.php connect`. If the grant lacks `signatures:write`, signature preparation stays blocked. Keep a working API key until the required permission is granted. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
