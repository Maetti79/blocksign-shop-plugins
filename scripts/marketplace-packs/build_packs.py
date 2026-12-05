from pathlib import Path
from html import escape
from shutil import copyfile
from zipfile import ZipFile, ZIP_DEFLATED
import csv
import hashlib
import json
import re

from catalog import CATALOG

BASE = Path(__file__).parent
RELEASE = BASE / "release"
DELIVERY = BASE / "delivery"
STAGE = BASE / "packages"
DEMO = STAGE / "gemeinsam"
REPO = "https://github.com/Maetti79/blocksign-shop-plugins"
TAG = "v2026.12.02.1"
SITE = "https://blocksign.io"
PATHS = {
    "woocommerce-wordpress": "woocommerce", "woocommerce-marketplace": "woocommerce",
    "openai-mcp": "openai-mcp",
}

for directory in (DELIVERY, STAGE, DEMO):
    directory.mkdir(exist_ok=True, parents=True)

def write(path, value):
    path.write_text(value.strip() + "\n", encoding="utf-8")

def archive(target, source):
    with ZipFile(target, "w", ZIP_DEFLATED, compresslevel=8) as bundle:
        for path in sorted(source.rglob("*")):
            if path.is_file():
                bundle.write(path, path.relative_to(source).as_posix())
    with ZipFile(target) as bundle:
        assert bundle.testzip() is None

def fixture_pdf(path):
    stream = (
        "BT /F1 23 Tf 55 743 Td (BlockSign Marketplace Demo) Tj "
        "/F1 12 Tf 0 -35 Td (Synthetic quotation - reference DEMO-2026-01.) Tj "
        "0 -20 Td (This document is for testing only and creates no agreement.) Tj "
        "0 -20 Td (Use a dedicated test recipient and a test account.) Tj ET "
        "55 480 420 125 re S"
    ).encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    content = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, obj in enumerate(objects, 1):
        offsets.append(len(content))
        content.extend(f"{i} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(content)
    content.extend(f"xref\n0 {len(objects)+1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        content.extend(f"{offset:010d} 00000 n \n".encode())
    content.extend(f"trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    path.write_bytes(content)

fixture_pdf(DEMO / "blocksign-demo-angebot.pdf")

write(DEMO / "Pruefprotokoll.md", """
# Protokoll für Marketplace-Prüfung

## Umgebung

| Feld | Eintrag |
| --- | --- |
| Plattform, Version, Testmandant | Im Test ergänzen |
| Plugin-Version und Dateiname | Aus dem jeweiligen Paket übernehmen |
| Anbieter-Support | dennis@blocksign.io |
| Datum und prüfende Stelle | Im Test ergänzen |
| BlockSign-Testkonto und Rollen | Zugang ausschließlich in geschützten Review-Feldern hinterlegen |
| Testdatei | blocksign-demo-angebot.pdf |

## Testfälle

| Nr. | Ablauf für passende Integration | Erwartetes Ergebnis | Ergebnis |
| --- | --- | --- | --- |
| 1 | Paket installieren, Testsystem verbinden | Einrichtung vollständig, Geheimnisse im vorgesehenen geschützten Speicher | Offen |
| 2 | Test-PDF zur Signatur senden | Einladung an dedizierten Testempfänger, offener Vorgang im Quellsystem | Offen |
| 3 | Signatur bestätigen und Status aktualisieren | Bestätigtes PDF abrufbar, Audit-Trail für Signaturen verfügbar | Offen |
| 4 | Zustellnachweis durchführen, sofern unterstützt | Bestätigung sichtbar, Nachweis-PDF abrufbar | Offen |
| 5 | Einen anderen Benutzer oder Datensatz verwenden | Zugriff folgt den dokumentierten Rollen und dem ursprünglichen Datensatz | Offen |
| 6 | Fehlende Bestätigung oder Ablehnung prüfen | Dokument bleibt offen oder beendet. Keine Freigabe und kein bestätigter Nachweis | Offen |
| 7 | Bei Shop-Plugins kostenlosen und bezahlten Testkauf durchführen | Download oder andere dokumentierte Freigabe erst nach den jeweiligen Voraussetzungen | Offen |
| 8 | Bei CRM oder ERP Rückablage ausführen, sofern unterstützt | PDF am ursprünglichen Datensatz, bei Wiederholung kein doppelter Eintrag | Offen |

Ergänze für jeden Fall Zeit, Ergebnis und Nachweis. Verwende Testdaten, die für die Prüfung freigegeben sind. Lade Testergebnisse mit personenbezogenen Daten ausschließlich im geschützten Review-Bereich hoch.
""")
write(DEMO / "Anbieterangaben.md", f"""
# Anbieterangaben für das Listing

| Feld | Wert oder Nachweis |
| --- | --- |
| Anbietername aus den bestehenden Produktunterlagen | BlockSign GmbH |
| Website | {SITE}/ |
| Support | {SITE}/contact und dennis@blocksign.io |
| Datenschutz | {SITE}/privacy |
| Nutzungsbedingungen | {SITE}/terms |
| Preise | {SITE}/pricing |
| API-Dokumentation | {SITE}/api/docs |
| Quellcode und Lizenz des Repos | {REPO} · GPL-3.0-or-later |
| Getesteter Quell-Release | {REPO}/releases/tag/{TAG} |

Die Website, Kontaktseite, Datenschutzerklärung, AGB und Preisübersicht wurden öffentlich aufgerufen. Vor Einreichung bestätigt der Anbieter die richtige Firmenidentität im jeweiligen Portal und prüft, ob Datenschutz und AGB den konkreten Integrationsablauf abdecken.

**Texthinweis für Shop-, CRM- und ERP-Anbindungen**

Das Integrationspaket bindet den externen Dienst BlockSign an. Händler oder Teams benötigen ein BlockSign-Konto. Die Preise des gewählten Verfahrens und gegebenenfalls zusätzliche Identifizierungsleistungen ergeben sich aus dem BlockSign-Angebot. Ausgelöste Vorgänge können Kosten verursachen.

**Texthinweis für OpenAI MCP**

Das vorhandene Manifest nennt ein über BlockSign gekauftes Abonnement für den MCP-Zugang. Die Abrechnungsangaben müssen mit dem tatsächlich freigeschalteten Review-Konto und dem veröffentlichten Angebot übereinstimmen.
""")
write(DEMO / "Medien-Aufnahmeplan.md", """
# Medien für Marketplace-Listings

1. Im Testsystem den Einstieg der jeweiligen Integration zeigen, etwa Checkout-Einstellungen, Angebot, Deal oder n8n-Editor.
2. PDF-Auswahl, Empfänger und Signaturart mit dem mitgelieferten Demo-PDF zeigen.
3. Den ausstehenden und den bestätigten Status an einem tatsächlichen Testvorgang zeigen.
4. Bei Rückablage das bestätigte PDF am ursprünglichen Datensatz zeigen. Bei Shop-Plugins kann die Freigabe eines geschützten Downloads gezeigt werden.
5. Die Originalansichten als PNG exportieren und im Portal auf Lesbarkeit und die dort angegebenen Maße prüfen.

Dieses Dokument ist ein Aufnahmeplan. Das Demo-PDF enthält synthetische Daten. Kundenadressen, API-Keys, OAuth-Tokens, produktive Vorgangs-IDs und andere vertrauliche Angaben gehören nicht in die Aufnahmen.
""")

def wp_readme():
    return """=== BlockSign eSign for WooCommerce ===
Tags: woocommerce, electronic signature, digital downloads, document workflow
Requires PHP: 8.1
Requires Plugins: woocommerce
Stable tag: 0.17.0
License: GPL-3.0-or-later
License URI: https://www.gnu.org/licenses/gpl-3.0.html

Collect electronic signatures or delivery proofs for WooCommerce orders and release protected content after confirmation.

== Description ==

BlockSign eSign for WooCommerce lets merchants assign PDF documents to products or product categories. Set the signature level, PDF page and X/Y coordinates. Depending on the configured rule, collect confirmations before order submission, before payment or after payment.

Use it for access to a free property brochure, member documents or an order with contract attachments. If a positive order amount is due, protected content also requires confirmed payment. The plugin supports the classic checkout and Checkout Blocks.

== External services ==

This plugin connects to the BlockSign service when a merchant or customer starts a configured confirmation workflow and when checking status or retrieving evidence. The plugin sends the selected PDF, the recipient email address, the requested signature or delivery-proof type and, for electronic signatures, the PDF page and coordinates. It uses document and request identifiers when querying status and downloading evidence. The site authenticates with the BlockSign API key. BlockSign sends the invitation email and returns status or evidence to the store.

A BlockSign account and API key are required. The BlockSign service may charge for signature and delivery-proof requests. For advanced or qualified signatures, identity verification or signing authorization may carry additional charges under the applicable service terms.

* Service: https://blocksign.io/
* Pricing: https://blocksign.io/pricing
* Terms: https://blocksign.io/terms
* Privacy policy: https://blocksign.io/privacy
* API documentation: https://blocksign.io/api/docs

== Installation ==

1. Install and activate WooCommerce, then install and activate BlockSign eSign for WooCommerce.
2. Create an API key in your BlockSign account and configure it in the BlockSign integration.
3. Place template PDFs in the configured private directory and assign a test rule to a product.
4. Run a trial order with a dedicated test recipient and confirm the expected checkout and download behavior.

== Frequently Asked Questions ==

= Can I use the plugin for a zero-price product? =

Yes. A free order can release protected content once all documents required by its configured rule are confirmed.

= Where do recipients confirm the document? =

They use the invitation sent by BlockSign. The shop checks the status and applies the configured download or fulfilment rules.

== Changelog ==

= 0.17.0 =
* Initial package prepared for the WordPress.org listing.
"""

def store_package(package_id, target, original_name, content):
    with ZipFile(RELEASE / original_name) as original, ZipFile(target, "w", ZIP_DEFLATED, compresslevel=8) as new:
        for entry in original.infolist():
            assert entry.filename not in content
            new.writestr(entry, original.read(entry))
        for name, value in content.items():
            new.writestr(name, value)

for priority, key, name, channel, official, files, short_de, short_en, de, en, checks, status in CATALOG:
    folder = STAGE / (f"{priority:02d}-{key}" if priority else "parallel-onoffice")
    folder.mkdir(exist_ok=True)
    for filename in files:
        copyfile(RELEASE / filename, folder / filename)
    doc_key = PATHS.get(key, key)
    guide = f"{REPO}/tree/main/plugins/{doc_key}"
    listing_billing = (
        "Die Publikationsangaben des vorhandenen MCP-Manifests verlangen für den Zugang ein bei BlockSign erworbenes Abonnement."
        if key == "openai-mcp" else
        "Die Integration verwendet den externen BlockSign-Dienst. Ein BlockSign-Konto ist erforderlich. Die Abrechnung richtet sich nach dem gewählten Verfahren und BlockSign-Angebot."
    )
    write(folder / "Listing-DE-EN.md", f"""
# {name} · Listing für {channel}

## Deutsch

**Titel**

BlockSign eSign für {name}

**Kurzbeschreibung**

{short_de}

**Produktbeschreibung**

{de}

{listing_billing}

## English

**Title**

BlockSign eSign for {name}

**Short description**

{short_en}

**Product description**

{en}

A BlockSign account is required. Service pricing and terms are available on the BlockSign website.

## Links für das Portal

- [Installation und technische Voraussetzungen]({guide})
- [BlockSign-Preise]({SITE}/pricing)
- [BlockSign-Support]({SITE}/contact)
- [Datenschutz]({SITE}/privacy)
- [Nutzungsbedingungen]({SITE}/terms)
""")
    checks_markdown = "\n".join(f"{i}. {item}" for i, item in enumerate(checks, 1))
    published_files = "\n".join(
        f"- [{filename}]({REPO}/releases/download/{TAG}/{filename})" for filename in files
    )
    write(folder / "Einreichung-und-Pruefung.md", f"""
# {name} · Einreichung und Prüfung

**Stand**

{status}.

**Ziel**

[{channel}]({official})

**Version der Originalpakete**

{TAG}. Die mitgelieferten Installer stammen aus dem veröffentlichten GitHub-Release.

{published_files}

## Prüfablauf und offene Angaben

{checks_markdown}

Verwende das gemeinsame Demo-PDF und Prüfprotokoll. Zugangsdaten, Anbieterauswahl, verbindliche Erklärungen und Testnachweise aus einem freigeschalteten Konto werden im zuständigen Portal ergänzt. Ein Artefakt aus dem Release belegt den Paketstand. Eine Herstellerfreigabe und die Abnahme mit einem freigeschalteten BlockSign-Konto bleiben gesonderte Schritte.
""")
    if key in {"onoffice", "propstack", "assfinet", "jtl-wawi"}:
        status_text = (
            "Wir knüpfen an die bereits begonnene Abstimmung zur Anbieteraufnahme an und reichen diese Angaben bei Bedarf zu Ihrer Rückmeldung nach."
            if key == "onoffice" else
            f"Wir möchten mit Ihnen abstimmen, wie wir die fertige Integration für {name} gemeinsam testen und Nutzern zugänglich machen können."
        )
        write(folder / "Partneranfrage-Entwurf.md", f"""
# Nachricht an das Partnerteam von {name}

**Betreff**

BlockSign eSign und Zustellnachweis für {name}

Guten Tag,

{status_text}

{de}

Wir stellen für die technische Prüfung eine Testkonfiguration und ein synthetisches Beispieldokument bereit. Können Sie uns den passenden Ablauf für die Anbieteraufnahme oder technische Abnahme und die dafür benötigten Unterlagen nennen?

[Quellcode und Einrichtung]({guide})

Freundliche Grüße

BlockSign-Team

dennis@blocksign.io
""")
    if key == "woocommerce-wordpress":
        readme = wp_readme()
        write(folder / "readme.txt", readme)
        store_package(key, folder / "blocksign-esign-wordpress-submission.zip", files[0],
                      {"blocksign-esign/readme.txt": readme})
    if key == "odoo":
        with ZipFile(RELEASE / "blocksign-mcp-openai.zip") as upstream:
            icon = upstream.read("assets/icon.png")
        description = f"""<section class="oe_container">
  <div class="oe_row oe_spaced">
    <h1 class="oe_slogan">BlockSign eSign for Odoo 19</h1>
    <p>{escape(en)}</p>
    <h2>Send from the sales order</h2>
    <ol>
      <li>Generate the order PDF or select an existing attachment.</li>
      <li>Choose the recipient and the confirmation method.</li>
      <li>Open the BlockSign request to see status and download evidence.</li>
    </ol>
    <p>For Odoo 19 on Odoo.sh or your own server. Requires a BlockSign account and API key. The BlockSign service bills signature or delivery-proof requests under its published terms.</p>
  </div>
</section>
"""
        store_package(key, folder / "blocksign-esign-odoo-store.zip", files[0], {
            "blocksign_esign/static/description/index.html": description,
            "blocksign_esign/static/description/icon.png": icon,
        })
        write(folder / "Odoo-Import.md", """
# Odoo Apps Repository-Import

Entpacke blocksign-esign-odoo-store.zip in das Repository oder den Branch, den Odoo Apps für Version 19.0 importieren soll. Der Modulordner blocksign_esign enthält __manifest__.py und static/description. Die Modulstruktur bleibt im ZIP installierbar.

Melde den Git-Branch im Odoo Apps-Anbieterportal an. Vorschau, Anbieteridentität und die Angaben zum BlockSign-Dienst dort prüfen. Ergänze echte Screenshots des Odoo-Testsystems, wenn du das Listing fertigstellst. Das Paket enthält die HTML-Beschreibung und das vorhandene BlockSign-Icon.
""")
    if key == "openai-mcp":
        with ZipFile(RELEASE / files[0]) as bundle:
            manifest = json.loads(bundle.read("plugin.json"))
            mcp = json.loads(bundle.read("mcp.json"))
            icon = bundle.read("assets/icon.png")
        fields = manifest["extensions"]["com.openai"]
        assert fields["interface"]["category"] == "Business & Operations"
        assert len(fields["interface"]["shortDescription"]) <= 30
        assert set(mcp["mcpServers"]) == {"blocksign"}
        assert mcp["mcpServers"]["blocksign"]["url"] == "https://blocksign.io/mcp"
        assert len(fields["review"]["test_cases"]["positive"]) == 5
        assert len(fields["review"]["test_cases"]["negative"]) == 3
        fields["interface"]["longDescription"] = (
            "Upload PDFs, prepare and send signature requests, and check signature status. "
            "Retrieve the audit trail or a completed signed PDF from BlockSign. "
            "MCP access requires a BlockSign subscription purchased at blocksign.io."
        )
        fields["interface"]["defaultPrompt"] = [
            "Upload the attached test PDF without inviting a signer.",
            "Check the status of this BlockSign signature request.",
            "Show the audit trail for this BlockSign signature request.",
        ]
        fields["publication"]["release_notes"] = (
            "BlockSign 1.0.1 uses OAuth to upload PDFs, prepare signature requests, check status, and retrieve evidence."
        )
        with ZipFile(folder / "blocksign-mcp-openai-review-draft.zip", "w", ZIP_DEFLATED, compresslevel=8) as draft:
            for path, content in (
                ("plugin.json", json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"),
                ("mcp.json", json.dumps(mcp, ensure_ascii=False, indent=2) + "\n"), ("assets/icon.png", icon),
            ):
                draft.writestr(path, content)
        lines = ["# OpenAI MCP · Reviewfälle und Demo", "", "Status aller Fälle: offen. Der Endpunkt nutzt OAuth. Ein dediziertes Review-Konto und dessen Testvorgänge stehen für diese Prüfung noch aus."]
        for kind, cases in fields["review"]["test_cases"].items():
            lines.extend(["", "## Unterstützte Abläufe" if kind == "positive" else "## Anfragen außerhalb des Funktionsumfangs"])
            for index, case in enumerate(cases, 1):
                lines.extend(["", f"### {index}. {case['description']}", "", f"> {case['prompt']}"])
                if kind == "positive":
                    lines.extend(["", f"**Erwartetes Tool** `{case['tools_triggered']}`", "", case["expected_behavior"]])
        lines.extend(["", "## Demo-Aufnahme", "",
            "1. Mit einem dedizierten Testkonto per OAuth anmelden. Keine Zugangsdaten im Video zeigen.",
            "2. Das synthetische Test-PDF hochladen, ohne eine Einladung auszulösen.",
            "3. Einen Entwurf für einen freigegebenen Testempfänger vorbereiten und die zurückgegebene Vorgangs-ID zeigen.",
            "4. Den Status eines offenen und die Nachweise eines abgeschlossenen Testvorgangs abrufen.",
            "5. Beim Wunsch, den PDF-Text umzuschreiben, die Antwort ohne Aufruf eines Signaturtools zeigen.",
            "6. Den tatsächlichen Mitschnitt reviewerzugänglich hosten, Wiedergabe prüfen und erst dann die URL im Manifest eintragen.",
            "",
            "Die vorhandene Länderliste aus dem Plugin wurde übernommen. Die vier Listing-URLs führen zu veröffentlichten BlockSign-Seiten. Die Anbieteridentität, die konkrete Abdeckung des MCP-Datenflusses durch die Nutzungs- und Datenschutztexte, die Tool-Annotationen und die authentifizierte Review-Ausführung sind noch zu bestätigen.",
            "",
            "Der Entwurf enthält bewusst keine Review-Zugangsdaten, keinen Video-Link und keine erfundenen Test-IDs.",
        ])
        write(folder / "OpenAI-Review-und-Demo.md", "\n".join(lines))
    if key == "n8n":
        write(folder / "Beispielablauf.md", """
# n8n-Beispiel und Creator-Einreichung

Instanz mit den vorhandenen drei Teilworkflows vorbereiten. Verwende die Datei blocksign-demo-angebot.pdf und eine von dir erreichbare Testadresse. Speichere den BlockSign-Key ausschließlich als Header-Auth-Credential.

| Schritt | Aufruf oder Ausgabe |
| --- | --- |
| Eingabe | PDF aus triggerndem Workflow als binary.file, Testadresse in json.email und optional AES sowie Seitenposition setzen |
| Upload | „BlockSign · PDF hochladen“ einmal per Execute Sub-workflow aufrufen und json.state speichern |
| Status | Den gespeicherten Zustand an „BlockSign · Vorgang weiterführen“ geben und bei pending anhand von retryAfterSeconds erneut einplanen |
| Nachweis | Bei completed „BlockSign · Nachweis abrufen“ aufrufen. Das bestätigte PDF liegt in binary.file |
| Ablage | PDF und Vorgangsreferenz an die eigene Dateiablage oder den Testdatensatz weitergeben |

Bei Wiederaufnahme verwende den gespeicherten Zustand. Bei review_required prüfe den vorhandenen Vorgang in BlockSign, bevor ein neuer Schreibversuch ausgelöst wird. Eine Creator-Hub-Vorlage kann daraus als eigener aufrufender Workflow erstellt und mit diesem Ablauf geprüft werden. Die drei enthaltenen JSON-Dateien sind importierbare Teilworkflows.
""")

priority = sorted((row for row in CATALOG if row[0]), key=lambda row: row[0])
rows = ["# Einreichungsprioritäten", "", f"Stand 5. Dezember 2026. Grundlage [BlockSign GitHub-Release {TAG}]({REPO}/releases/tag/{TAG}).", "",
        "| Rang | Integration | Kanal | Paketstatus |", "| --- | --- | --- | --- |"]
for rank, key, name, channel, official, files, shde, shen, de, en, checks, status in priority:
    rows.append(f"| {rank} | {name} | [{channel}]({official}) | {status} |")
rows.extend(["| Parallel | onOffice enterprise | onOffice Marketplace | Anbieteraufnahme begonnen, Rückmeldung ausstehend |", "",
             "Beginne mit 01 WooCommerce auf WordPress.org. Nutze das WordPress-Einreichungs-ZIP im Unterordner, ergänze im Portal die Anbieterangaben und prüfe die unterstützte WordPress-/WooCommerce-Kombination. Danach folgt 02 Odoo Apps mit der Store-Fassung des Addons.",
             "", "Die äußeren Archive enthalten Begleitmaterial. Als Installer oder Portalpaket wird die jeweils benannte innere Datei verwendet. Alle Marketplace-Texte sind Entwürfe. Der enthaltene OpenAI-MCP-Entwurf bleibt bis zur Authentifizierung und dem geprüften Demo-Video offen."])
write(STAGE / "START-HIER.md", "\n".join(rows))
copyfile(STAGE / "START-HIER.md", DELIVERY / "START-HIER.md")
with (DELIVERY / "Prioritaeten.csv").open("w", encoding="utf-8-sig", newline="") as out:
    table = csv.writer(out, delimiter=";")
    table.writerow(["Rang", "Integration", "Kanal", "Paketstatus", "Offizielle Anleitung"])
    for row in priority + [CATALOG[-1]]:
        table.writerow([row[0] or "Parallel", row[2], row[3], row[10], row[4]])

for rank, key, *_ in CATALOG:
    folder = STAGE / (f"{rank:02d}-{key}" if rank else "parallel-onoffice")
    archive(DELIVERY / f"{folder.name}.zip", folder)
archive(DELIVERY / "blocksign-einreichungspakete.zip", STAGE)
assert len(list(DELIVERY.glob("*.zip"))) == 15
assert len(list(STAGE.glob("*/Listing-DE-EN.md"))) == 14
for path in sorted(DELIVERY.glob("*.zip")):
    print(hashlib.sha256(path.read_bytes()).hexdigest(), path.name)
