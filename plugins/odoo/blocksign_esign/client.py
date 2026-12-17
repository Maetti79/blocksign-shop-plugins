"""BlockSign REST protocol for the native Odoo app."""
import json
import re
from time import monotonic
from urllib.parse import urlencode

import requests

ORIGIN = "https://blocksign.io"
SOURCE_LIMIT = 10 * 1024 * 1024
PDF_LIMIT = 16 * 1024 * 1024
JSON_LIMIT = 1024 * 1024
UUID = re.compile(r"[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}", re.IGNORECASE | re.ASCII)


class ServiceError(Exception):
    """The request or response could not be verified."""

    def __init__(self, status=None):
        self.status = status
        super().__init__("BlockSign API request or response failed")


def recipient_names(firstname=None, lastname=None, *, delivery=False):
    result = {}
    for key, part in (("firstname", firstname), ("lastname", lastname)):
        if part is None or part is False:
            continue
        if not isinstance(part, str) or re.search(r"[\x00-\x1f\x7f]", part) or len(part.strip()) > 100:
            raise ServiceError()
        if part.strip():
            result[key if delivery else "signer_" + key] = part.strip()
    return result


def verify_pdf(data, maximum):
    if (not isinstance(data, bytes) or len(data) > maximum or not data.startswith(b"%PDF-")
            or not re.search(rb"%%EOF[\x00\x09\x0a\x0c\x0d\x20]*\Z", data[-1024:])):
        raise ServiceError()
    return data


def identifier(value):
    if not isinstance(value, str) or not UUID.fullmatch(value):
        raise ServiceError()
    return value


class BlockSign:
    def __init__(self, key):
        self.key = key

    def _call(self, method, path, *, payload=None, file=None, limit=JSON_LIMIT):
        headers = {"Authorization": f"Bearer {self.key}", "Accept": "application/json"}
        files = None
        if file is not None:
            files = {"file": ("document.pdf", file, "application/pdf")}
        if limit == PDF_LIMIT:
            headers["Accept"] = "application/pdf"
        deadline = monotonic() + 15
        try:
            with requests.request(
                method, ORIGIN + path, headers=headers, json=payload, files=files,
                stream=True, timeout=(5, 10), allow_redirects=False,
            ) as response:
                if not 200 <= response.status_code < 300:
                    raise ServiceError(response.status_code)
                raw = bytearray()
                for chunk in response.iter_content(chunk_size=65536):
                    if len(raw) + len(chunk) > limit or monotonic() > deadline:
                        raise ServiceError()
                    raw.extend(chunk)
        except requests.RequestException:
            raise ServiceError() from None
        if limit == PDF_LIMIT:
            return bytes(raw)
        try:
            data = json.loads(raw)
        except (ValueError, UnicodeError):
            raise ServiceError() from None
        if not isinstance(data, dict):
            raise ServiceError()
        return data

    def upload(self, pdf, delivery):
        path = "/api/upload-document" if delivery else "/api/v1/documents"
        result = self._call("POST", path, file=verify_pdf(pdf, SOURCE_LIMIT))
        return identifier(result.get("uuid" if delivery else "document_id"))

    def prepare(self, document, email, level, page, x, y, firstname=None, lastname=None):
        if level not in ("aes", "fes", "qes"):
            raise ServiceError()
        result = self._call("POST", "/api/v1/signature-requests", payload={
            "document_id": identifier(document), "signer_email": email, "signature_level": level,
            "page": page, "x": x, "y": y, **recipient_names(firstname, lastname),
        })
        return identifier(result.get("request_id"))

    def send(self, request):
        result = self._call("POST", self._signature_url(request) + "/send")
        if not (result.get("sent_at") or result.get("completed") is True or result.get("sent_now") == 1):
            raise ServiceError()

    def invite(self, document, email, firstname=None, lastname=None, *, level="aes"):
        if level not in ("aes", "fes", "qes"):
            raise ServiceError()
        result = self._call("POST", "/api/invite-for-sign", payload={
            "uuid": identifier(document), "email": email, "type": "pod", "signature_level": level,
            **recipient_names(firstname, lastname, delivery=True),
        })
        if (result.get("uuid") != document or str(result.get("email", "")).casefold() != email.casefold()
                or result.get("success") != "invitation email sent"):
            raise ServiceError()

    def status(self, document, email, request=None, verify_send=False):
        if request is None:
            try:
                result = self._call("GET", self._delivery_url("/api/documents/signed_status", document, email))
            except ServiceError as error:
                if error.status == 404:
                    return "waiting"
                raise
            return "pdf" if result.get("success") == "Document is signed" else "waiting"

        result = self._call("GET", self._signature_url(request))
        if result.get("document_id") != document or result.get("request_id") != request:
            raise ServiceError()
        if result.get("completed") is True:
            signers = result.get("signers")
            if not isinstance(signers, list) or not any(
                isinstance(signer, dict) and signer.get("signed_at")
                and str(signer.get("email", "")).casefold() == email.casefold()
                for signer in signers
            ):
                raise ServiceError()
            return "pdf"
        if result.get("status") in ("cancelled", "canceled", "declined", "expired"):
            return "closed"
        if verify_send:
            return "waiting" if result.get("sent_at") else "review"
        return "waiting"

    def pdf(self, document, request=None):
        path = self._signature_url(request) + "/document" if request else self._delivery_url("/api/download-document", document)
        return verify_pdf(self._call("GET", path, limit=PDF_LIMIT), PDF_LIMIT)

    def audit(self, request):
        result = self._call("GET", self._signature_url(request) + "/audit-trail")
        if result.get("request_id") != request or not isinstance(result.get("signatures"), list):
            raise ServiceError()
        return (json.dumps(result, indent=2, ensure_ascii=False) + "\n").encode()

    @staticmethod
    def _signature_url(request):
        return "/api/v1/signature-requests/" + identifier(request)

    @staticmethod
    def _delivery_url(path, document, email=None):
        query = {"uuid": identifier(document)}
        if email is not None:
            query["email"] = email
        return path + "?" + urlencode(query)
