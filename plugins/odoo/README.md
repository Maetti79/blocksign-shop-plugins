# BlockSign eSign for Odoo 19

[Deutsch](#deutsch) · [ERP overview](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/README.md#erp-integrations) · [Download ZIP](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-odoo.zip)

The native addon adds **Send with BlockSign** to quotations and sales orders. Generate Odoo's quotation or order PDF, or select an existing PDF attached to the record. Choose a recipient, then select Signature or Proof of Delivery and the level EES, FES or QES. For signatures, set the PDF page and X/Y coordinates. BlockSign emails the invitation.

The scheduled action processes the request, checks its status and attaches the confirmed PDF to the original quotation or sales order. Open **BlockSign** on the order to view requests, trigger the next status check or download evidence. The signature audit trail is stored on the BlockSign request as a JSON attachment. The addon leaves order confirmation, payment and fulfilment to Odoo's existing workflow.

The wizard accepts optional first and last names for both signatures and proof of delivery. Upgrade the existing module to 19.0.1.3.0. The migration keeps old delivery records as PoD with EES. The document source stays in Odoo. BlockSign processes a PDF copy through the company’s API key or Connect profile and bills the corresponding workspace.

## Installation

1. Use Odoo 19 Community or Enterprise running on your own server or Odoo.sh. Unzip the package and put the `blocksign_esign` directory in an Odoo addons path. For Odoo.sh, commit the addon directory to your project's GitHub branch. [Odoo.sh setup](https://www.odoo.com/documentation/19.0/administration/odoo_sh/getting_started/create.html)
2. Update the Apps list, clear the default Apps filter and install **BlockSign eSign for Sales**. The module depends on `sale_management` and uses the Python `requests` library shipped with standard Odoo deployments.
3. As an Odoo administrator, open **Settings → Users & Companies → Companies**, select the correct company and enter its API key on the **BlockSign** tab. Configure each company separately. The key is stored in the Odoo database and visible only to system administrators. [BlockSign account](https://blocksign.io/) · [API](https://blocksign.io/api/docs) · [Pricing](https://blocksign.io/pricing)
4. Give staff the regular Odoo Sales access they need. The wizard checks write access to the order and the request list follows the order's read rights. On hosted instances, enable scheduler execution and outbound HTTPS to `blocksign.io`.
5. Open a quotation and send a test PDF of at most 10 MiB. Check the request from the **BlockSign** button. BlockSign determines available signing levels, recipient verification and charges under your account.

The scheduled action normally runs every minute. Before each external write, Odoo commits a durable safety marker. If the response to a signature invitation is lost, the scheduler uses the already stored request ID for a read-only status check; a confirmed `sent_at` resumes normal polling without sending a second invitation. If BlockSign does not confirm the send, the request enters **Needs review**. A delivery invitation cannot be reconciled unambiguously through the available delivery-status endpoint and therefore stays in **Needs review** after an uncertain response. Check the shown reference before creating another request. A pending signature or delivery confirmation is checked every two minutes. If downloading evidence fails, the scheduler retries the download. The confirmed PDF is available as soon as it is attached, even if the audit trail is still being fetched.

When Odoo neutralizes a database copy, it clears the BlockSign keys and stops pending BlockSign requests. For staging, configure a dedicated test key and enable the scheduled action deliberately.

Odoo Online requires a separate integration path because it does not install custom addons. [Odoo hosting documentation](https://www.odoo.com/documentation/19.0/administration/odoo_sh/getting_started/create.html)

Build and test from the GitHub checkout with `scripts/build-odoo.sh`. CI installs the extracted ZIP on Odoo 19 and PostgreSQL and simulates BlockSign responses. Live acceptance with an authorized BlockSign account is a separate step. [Support](mailto:dennis@blocksign.io)

## Deutsch

Aktualisiere ein installiertes Modul auf 19.0.1.3.0, um ältere Zustellnachweise als PoD mit EES zu übernehmen. Der Assistent übernimmt sie für Signaturen und Zustellnachweise. Das Original kommt aus Odoo. Die Abrechnung erfolgt über den Workspace der verbundenen Firma.

[ERP-Übersicht](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/liesmich.md#erp-integrationen) · [ZIP herunterladen](https://github.com/Maetti79/blocksign-shop-plugins/releases/latest/download/blocksign-esign-odoo.zip)

Öffne in Odoo 19 ein Angebot oder einen Verkaufsauftrag und wähle **Mit BlockSign senden**. Erzeuge das PDF aus dem Datensatz oder wähle einen vorhandenen PDF-Anhang. Gib die Empfängeradresse ein. Wähle Signatur oder Zustellnachweis und die Stufe EES, FES oder QES. Nur für Signaturen stellst du die PDF-Seite und die X/Y-Position ein. BlockSign verschickt die Einladung per E-Mail.

Die geplante Aktion prüft den Status und legt das bestätigte PDF am selben Angebot oder Auftrag ab. Über **BlockSign** öffnest du die Vorgänge und kannst die Abfrage vorziehen oder die Nachweise herunterladen. Der Signatur-Audit-Trail liegt als JSON am jeweiligen BlockSign-Vorgang. Auftragsbestätigung, Zahlung und Auslieferung bleiben Teil des regulären Odoo-Ablaufs.

1. Entpacke `blocksign_esign` in einen Addons-Pfad deiner selbst betriebenen Odoo-19-Instanz oder füge den Ordner deinem Odoo.sh-Repository hinzu.
2. Aktualisiere die Odoo-App-Liste, entferne den voreingestellten Apps-Filter und installiere **BlockSign eSign for Sales**.
3. Hinterlege als Odoo-Administrator den API-Key je Unternehmen auf dem Reiter **BlockSign** unter **Einstellungen → Benutzer und Unternehmen → Unternehmen**. Stelle sicher, dass Odoo geplante Aktionen ausführen und `blocksign.io` per HTTPS erreichen kann. [BlockSign-Konto](https://blocksign.io/) · [API](https://blocksign.io/api/docs) · [Preise](https://blocksign.io/pricing)
4. Öffne ein Angebot und teste den Versand mit einem PDF bis 10 MiB. Nach einer verlorenen Antwort auf eine Signatureinladung gleicht die geplante Aktion die gespeicherte Request-ID ausschließlich per Status-GET ab und sendet nicht erneut. Ein unklarer Zustellnachweis bleibt dagegen bewusst auf **Prüfung erforderlich**, da der verfügbare Zustellstatus den Versand der Einladung nicht eindeutig bestätigt. Prüfe in diesem Fall die angezeigte BlockSign-Referenz, bevor du einen neuen Vorgang anlegst.

Wenn Odoo eine Datenbankkopie neutralisiert, löscht es die BlockSign-Schlüssel aus der Kopie und stoppt die noch offenen Vorgänge. Für Tests in der Kopie hinterlegst du einen eigenen Testschlüssel und aktivierst die geplante Aktion.

Die Abnahme gegen einen freigeschalteten BlockSign-Account steht aus. [Kontakt](mailto:dennis@blocksign.io)

## BlockSign Connect

Set `BLOCKSIGN_ODOO_CONNECT_DIR` to a private 0700 directory on a shared POSIX volume for all Odoo workers. Open the company’s BlockSign tab as a system administrator. Choose Connect. Use the validated BlockSign link if available, or open https://blocksign.io/connect and enter the code manually. Compare the code, approve the workspace and permissions, finish any required billing in the browser, then check the connection in Odoo. Each database and company uses a distinct profile. A saved API key takes precedence. [Setup guide](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/connect.md) · [Deutsch](https://github.com/Maetti79/blocksign-shop-plugins/blob/main/docs/de/connect.md)
