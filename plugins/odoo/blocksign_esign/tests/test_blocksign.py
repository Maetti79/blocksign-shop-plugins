import json
from pathlib import Path
from runpy import run_path
from unittest.mock import patch

from odoo.exceptions import AccessError, UserError
from odoo.modules.neutralize import get_neutralization_queries
from odoo.tests import TransactionCase, tagged
from odoo.tests.common import new_test_user

from .. import client

PDF = b"%PDF-1.6\nTest input\n%%EOF\n"
RESULT = b"%PDF-1.6\nVerified evidence\n%%EOF\n"
DOCUMENT = "aa22f80e-f7af-47b6-aa56-da0bf9018ccd"
SIGNATURE = "b1d772bc-58fe-4732-8576-98765c496d20"
EMAIL = "buyer@example.org"


class Response:
    def __init__(self, data, status=200):
        self.body = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.status_code = status

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def iter_content(self, chunk_size):
        yield self.body


@tagged("post_install", "-at_install")
class TestBlockSign(TransactionCase):

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.company.blocksign_api_key = "fixture-key"
        cls.agent = new_test_user(cls.env, login="blocksign.agent", groups="sales_team.group_sale_salesman")
        cls.other = new_test_user(cls.env, login="blocksign.other", groups="sales_team.group_sale_salesman")
        customer = cls.env["res.partner"].create({"name": "BlockSign Test Customer", "email": EMAIL})
        cls.order = cls.env["sale.order"].create({"partner_id": customer.id, "user_id": cls.agent.id, "company_id": cls.company.id})
        cls.source = cls.env["ir.attachment"].create({
            "name": "Quotation.pdf", "res_model": "sale.order", "res_id": cls.order.id, "company_id": cls.company.id,
            "mimetype": "application/pdf", "raw": PDF, "type": "binary",
        })
        cls.cron = cls.env.ref("blocksign_esign.ir_cron_blocksign_requests")

    def _wizard(self, level="fes", **kwargs):
        action = self.order.with_user(self.agent).action_blocksign_send()
        return self.env["blocksign.send.wizard"].with_user(self.agent).with_context(action["context"]).create({
            "source": "attachment", "attachment_id": self.source.id, "level": level, "page": 2, "x": 40.1, "y": 45, **kwargs,
        })

    def _queue(self, wizard):
        action = wizard.action_queue()
        self.assertEqual(action["domain"], [("order_id", "=", self.order.id)])
        return self.env["blocksign.request"].search([("submission_id", "=", wizard.id)])

    def _run_cron(self):
        with self.enter_registry_test_mode():
            result = self.cron.method_direct_trigger()
        self.assertIs(result, True, result)

    def test_signature_runs_through_odoo_scheduler_and_restricts_access(self):
        wizard = self._wizard(signer_firstname="Jörg", signer_lastname="Ng")
        request = self._queue(wizard)
        self.assertEqual(len(request), 1)
        self.assertEqual(self._queue(wizard), request)
        self.assertEqual(request.phase, "upload")
        self.assertEqual(request.recipient, EMAIL)
        self.assertEqual(request.with_user(self.agent).read(["phase"])[0]["phase"], "upload")
        self.assertFalse(self.env["blocksign.request"].with_user(self.other).search([("id", "=", request.id)]))
        with self.assertRaises(AccessError):
            request.with_user(self.other).read(["recipient"])
        with self.assertRaises(AccessError):
            request.with_user(self.other).action_check_now()
        with self.assertRaises(AccessError):
            request.with_user(self.agent).write({"phase": "done"})
        with self.assertRaises(AccessError):
            self.company.with_user(self.agent).read(["blocksign_api_key"])
        with self.assertRaises(AccessError):
            self.order.with_user(self.other).action_blocksign_send()

        completed = False
        calls = []

        def upstream(method, url, **options):
            self.assertEqual(options["headers"]["Authorization"], "Bearer fixture-key")
            self.assertIs(options["allow_redirects"], False)
            self.assertTrue(url.startswith(client.ORIGIN))
            path = url[len(client.ORIGIN):]
            calls.append((method, path))
            signature_url = f"/api/v1/signature-requests/{SIGNATURE}"
            if path == "/api/v1/documents":
                self.assertEqual(options["files"]["file"][1], PDF)
                return Response({"document_id": DOCUMENT})
            if path == "/api/v1/signature-requests":
                self.assertEqual(options["json"], {
                    "document_id": DOCUMENT, "signer_email": EMAIL, "signature_level": "fes", "page": 2, "x": 40.1, "y": 45.0,
                    "signer_firstname": "Jörg", "signer_lastname": "Ng",
                })
                return Response({"request_id": SIGNATURE})
            if path == signature_url + "/send":
                return Response({"sent_at": "2026-12-02T09:00:00Z"})
            if path == signature_url:
                return Response({"document_id": DOCUMENT, "request_id": SIGNATURE, "completed": completed,
                                 "signers": [{"email": EMAIL, "signed_at": "2026-12-02T09:10:00Z"}]})
            if path == signature_url + "/document":
                self.assertTrue(completed)
                return Response(RESULT)
            self.assertEqual(path, signature_url + "/audit-trail")
            return Response({"request_id": SIGNATURE, "signatures": []})

        with patch.object(client.requests, "request", side_effect=upstream):
            self._run_cron()
            self.assertEqual(request.phase, "waiting")
            self.assertFalse(request.source_pdf)
            self.assertFalse(request.pdf_attachment_id)
            with self.assertRaises(UserError):
                request.with_user(self.agent).action_download_pdf()
            completed = True
            request.with_user(self.agent).action_check_now()
            self._run_cron()
            self._run_cron()
            self.assertEqual(request.phase, "done")
        self.assertEqual(len([call for call in calls if call[0] == "POST"]), 3)
        self.assertEqual(request.pdf_attachment_id.raw, RESULT)
        self.assertEqual(request.pdf_attachment_id.res_model, "sale.order")
        self.assertEqual(request.pdf_attachment_id.res_id, self.order.id)
        self.assertFalse(request.pdf_attachment_id.public)
        self.assertEqual(request.audit_attachment_id.res_model, "blocksign.request")
        self.assertEqual(request.audit_attachment_id.res_id, request.id)
        self.assertIn("/web/content/", request.with_user(self.agent).action_download_audit()["url"])

    def test_upgrade_preserves_delivery_and_signature_progress(self):
        migration = Path(__file__).resolve().parents[1] / "migrations" / "19.0.1.3.0" / "pre-migrate.py"
        migrate = run_path(str(migration))["migrate"]
        cr = self.env.cr
        # Shadow both tables for this test only, without modifying Odoo's records.
        cr.execute("CREATE TEMP TABLE blocksign_request (id int, level varchar, phase varchar, document_id varchar) ON COMMIT DROP")
        cr.execute("CREATE TEMP TABLE blocksign_send_wizard (id int, level varchar) ON COMMIT DROP")
        cr.execute("INSERT INTO blocksign_request VALUES (1, 'pod', 'waiting', %s), (2, 'qes', 'send', %s)", (DOCUMENT, SIGNATURE))
        cr.execute("INSERT INTO blocksign_send_wizard VALUES (3, 'pod')")
        for _ in range(2):
            migrate(cr, "19.0.1.2.0")
        cr.execute("SELECT id, document_type, level, phase, document_id FROM blocksign_request ORDER BY id")
        self.assertEqual(cr.fetchall(), [(1, "pod", "aes", "waiting", DOCUMENT), (2, "signature", "qes", "send", SIGNATURE)])
        cr.execute("SELECT id, document_type, level FROM blocksign_send_wizard")
        self.assertEqual(cr.fetchone(), (3, "pod", "aes"))

    def test_generated_quotation_pdf_and_delivery(self):
        # Render the real PDF without serving stylesheet requests in a test transaction.
        self.env["ir.config_parameter"].set_param("report.url", "http://127.0.0.1:1")
        wizard = self._wizard(document_type="pod", level="qes", source="report", attachment_id=False, signer_lastname="Ng").with_context(force_report_rendering=True)
        request = self._queue(wizard)
        complete = False

        def upstream(method, url, **options):
            path = url.removeprefix(client.ORIGIN)
            if path == "/api/upload-document":
                self.assertTrue(options["files"]["file"][1].startswith(b"%PDF-"))
                return Response({"uuid": DOCUMENT})
            if path == "/api/invite-for-sign":
                self.assertEqual(options["json"], {"uuid": DOCUMENT, "email": EMAIL, "type": "pod", "signature_level": "qes", "lastname": "Ng"})
                return Response({"uuid": DOCUMENT, "email": EMAIL, "success": "invitation email sent"})
            if path == f"/api/documents/signed_status?uuid={DOCUMENT}&email=buyer%40example.org":
                return Response({"success": "Document is signed"}) if complete else Response({}, status=404)
            self.assertEqual(path, f"/api/download-document?uuid={DOCUMENT}")
            return Response(RESULT)

        with patch.object(client.requests, "request", side_effect=upstream):
            self._run_cron()
            self.assertEqual(request.phase, "waiting")
            complete = True
            request.with_user(self.agent).action_check_now()
            self._run_cron()
        self.assertEqual(request.phase, "done")
        self.assertEqual(request.pdf_attachment_id.raw, RESULT)
        self.assertFalse(request.audit_attachment_id)

    def test_lost_signature_send_is_reconciled_without_a_second_invitation(self):
        request = self._queue(self._wizard(level="qes"))
        calls = {"send": 0, "status": 0}

        def upstream(method, url, **options):
            path = url.removeprefix(client.ORIGIN)
            signature_url = f"/api/v1/signature-requests/{SIGNATURE}"
            if path == "/api/v1/documents":
                return Response({"document_id": DOCUMENT})
            if path == "/api/v1/signature-requests":
                return Response({"request_id": SIGNATURE})
            if path == signature_url + "/send":
                calls["send"] += 1
                raise client.requests.ConnectionError("response lost after send")
            self.assertEqual((method, path), ("GET", signature_url))
            calls["status"] += 1
            return Response({
                "document_id": DOCUMENT, "request_id": SIGNATURE, "completed": False,
                "sent_at": "2026-12-15T03:00:00Z", "signers": [{"email": EMAIL, "signed_at": None}],
            })

        with patch.object(client.requests, "request", side_effect=upstream):
            self._run_cron()
            self.assertEqual(request.phase, "waiting")
            request.with_user(self.agent).action_check_now()
            self._run_cron()
        self.assertEqual(calls["send"], 1)
        self.assertGreaterEqual(calls["status"], 2)
        self.assertEqual(request.signature_id, SIGNATURE)
        self.assertFalse(request.pdf_attachment_id)

    def test_lost_delivery_invitation_stays_in_review_without_a_second_invitation(self):
        request = self._queue(self._wizard(document_type="pod", level="aes"))
        calls = {"invite": 0}

        def upstream(method, url, **options):
            path = url.removeprefix(client.ORIGIN)
            if path == "/api/upload-document":
                return Response({"uuid": DOCUMENT})
            self.assertEqual(path, "/api/invite-for-sign")
            calls["invite"] += 1
            raise client.requests.ConnectionError("response lost after invitation")

        with patch.object(client.requests, "request", side_effect=upstream):
            self._run_cron()
            self._run_cron()
        self.assertEqual(calls["invite"], 1)
        self.assertEqual(request.phase, "review")
        self.assertFalse(request.next_check)
        self.assertIn("before sending again", request.last_error)

    def test_wrong_order_attachment_and_uncertain_upload(self):
        other_order = self.order.copy()
        attachment = self.source.copy({"res_id": other_order.id})
        wizard = self._wizard(attachment_id=attachment.id)
        with self.assertRaises(UserError):
            wizard.action_queue()
        request = self._queue(self._wizard(level="qes"))
        with patch.object(client.requests, "request", side_effect=client.requests.ConnectionError) as upstream:
            self._run_cron()
            self._run_cron()
            upstream.assert_called_once()
        self.assertEqual(request.phase, "review")
        self.assertFalse(request.next_check)
        self.assertFalse(request.pdf_attachment_id)

    def test_signature_levels_and_neutralization(self):
        for level in ("aes", "fes", "qes"):
            with self.subTest(level=level), patch.object(client.requests, "request", return_value=Response({"request_id": SIGNATURE})) as upstream:
                self.assertEqual(client.BlockSign("fixture-key").prepare(DOCUMENT, EMAIL, level, 1, 2, 3), SIGNATURE)
                self.assertEqual(upstream.call_args.kwargs["json"]["signature_level"], level)
        request = self._queue(self._wizard())
        self.env.flush_all()
        for query in get_neutralization_queries(["blocksign_esign"]):
            self.env.cr.execute(query)
        self.env.invalidate_all(flush=False)
        self.assertFalse(self.company.blocksign_api_key)
        self.assertEqual(request.phase, "review")
        self.assertFalse(request.next_check)
