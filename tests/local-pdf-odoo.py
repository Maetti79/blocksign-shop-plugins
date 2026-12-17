"""Transactional payload checks independent of a running Odoo instance."""
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, "plugins/odoo/blocksign_esign")
from client import BlockSign, ServiceError, recipient_names  # noqa: E402


DOC = "11111111-1111-4111-8111-111111111111"
REQUEST = "22222222-2222-4222-8222-222222222222"
EMAIL = "test+one@example.org"
PDF = b"%PDF-1.6\nOdoo quotation\n%%EOF\n"


class OdooPdf(unittest.TestCase):
    def setUp(self):
        self.api = BlockSign("offline-fixture")
        self.api._call = Mock()

    def test_signature(self):
        for level in ("aes", "fes", "qes"):
            self.api._call.return_value = {"document_id": DOC}
            self.assertEqual(self.api.upload(PDF, False), DOC)
            self.api._call.assert_called_with("POST", "/api/v1/documents", file=PDF)
            self.api._call.return_value = {"request_id": REQUEST}
            self.assertEqual(self.api.prepare(DOC, EMAIL, level, 2, 0, 55.25, " Jörg ", "Ng"), REQUEST)
            self.api._call.assert_called_with("POST", "/api/v1/signature-requests", payload={
                "document_id": DOC, "signer_email": EMAIL, "signer_firstname": "Jörg", "signer_lastname": "Ng",
                "signature_level": level, "page": 2, "x": 0, "y": 55.25,
            })

    def test_delivery(self):
        self.api._call.return_value = {"uuid": DOC}
        self.assertEqual(self.api.upload(PDF, True), DOC)
        self.api._call.assert_called_with("POST", "/api/upload-document", file=PDF)
        self.api._call.return_value = {"uuid": DOC, "email": EMAIL, "success": "invitation email sent"}
        for level in ("aes", "fes", "qes"):
            self.api.invite(DOC, EMAIL, False, "Ng", level=level)
            self.api._call.assert_called_with("POST", "/api/invite-for-sign", payload={
                "uuid": DOC, "email": EMAIL, "lastname": "Ng", "type": "pod", "signature_level": level,
            })
        self.assertEqual(self.api.status(DOC, EMAIL), "waiting")
        self.api._call.return_value = {"success": "Document is signed"}
        self.assertEqual(self.api.status(DOC, EMAIL), "pdf")

    def test_invalid_input(self):
        self.assertEqual(recipient_names(False, " "), {})
        for value in ("A\nB", "x" * 101):
            with self.assertRaises(ServiceError):
                self.api.invite(DOC, EMAIL, value)
        with self.assertRaises(ServiceError):
            self.api.upload(b"%PDF-1.7", False)
        with self.assertRaises(ServiceError):
            self.api.invite(DOC, EMAIL, level="pod")
        self.api._call.assert_not_called()


if __name__ == "__main__":
    unittest.main()
