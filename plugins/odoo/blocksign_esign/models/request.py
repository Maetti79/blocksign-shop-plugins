import base64
from datetime import timedelta
from time import monotonic

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.orm.domains import Domain

from ..client import BlockSign, ServiceError
from ..connect import ConnectError

DOCUMENT_TYPES = [("signature", "Signature"), ("pod", "Proof of delivery")]
LEVELS = [
    ("aes", "Simple electronic signature (EES)"),
    ("fes", "Advanced electronic signature (FES)"),
    ("qes", "Qualified electronic signature (QES)"),
]
PHASES = [
    ("upload", "Queued for upload"), ("prepare", "Preparing signature"), ("send", "Sending signature invitation"),
    ("verify_send", "Verifying signature invitation"),
    ("invite", "Sending delivery invitation"), ("waiting", "Waiting for confirmation"),
    ("pdf", "Downloading confirmed PDF"), ("audit", "Downloading audit trail"),
    ("done", "Filed on sales order"), ("closed", "Closed without confirmation"),
    ("rejected", "Rejected by BlockSign"), ("review", "Needs review"),
]
REMOTE_WRITES = {"upload", "prepare", "send", "invite"}
RETRYABLE_WRITE_RESPONSES = {401, 403, 429}


class BlockSignAccessRule(models.Model):
    _inherit = "ir.rule"

    def _compute_domain(self, model_name, mode="read"):
        domain = super()._compute_domain(model_name, mode)
        if model_name != "blocksign.request" or self.env.su:
            return domain
        if not self.env["sale.order"].has_access("read"):
            return Domain.FALSE
        # The ORM evaluates record-rule relations in sudo. Embed the current user's order rules first.
        order_domain = super()._compute_domain("sale.order", "read")
        return domain & Domain("order_id", "any", order_domain)


class BlockSignRequest(models.Model):
    _name = "blocksign.request"
    _description = "BlockSign Request"
    _rec_name = "source_name"
    _order = "id desc"

    order_id = fields.Many2one("sale.order", required=True, index=True, ondelete="cascade")
    company_id = fields.Many2one("res.company", required=True, index=True)
    source_name = fields.Char(required=True)
    recipient = fields.Char(required=True)
    signer_firstname = fields.Char(string="Recipient first name")
    signer_lastname = fields.Char(string="Recipient last name")
    document_type = fields.Selection(DOCUMENT_TYPES, required=True, default="signature")
    level = fields.Selection(LEVELS, string="Signature level", required=True)
    page = fields.Integer(default=1, required=True)
    x = fields.Float(default=50, required=True, digits=(16, 5))
    y = fields.Float(default=50, required=True, digits=(16, 5))
    submitted_by = fields.Many2one("res.users", required=True)
    submission_id = fields.Integer(required=True, groups="base.group_system")
    _submission_unique = models.Constraint("UNIQUE(submission_id)", "This form has already been submitted.")

    source_pdf = fields.Binary(attachment=False, groups="base.group_system", prefetch=False)
    phase = fields.Selection(PHASES, required=True, default="upload", index=True)
    next_check = fields.Datetime(default=fields.Datetime.now, index=True)
    attempts = fields.Integer(default=0, groups="base.group_system")
    last_error = fields.Char()
    document_id = fields.Char()
    signature_id = fields.Char()
    pdf_attachment_id = fields.Many2one("ir.attachment", ondelete="set null")
    audit_attachment_id = fields.Many2one("ir.attachment", ondelete="set null")

    def action_check_now(self):
        self.ensure_one()
        self.check_access("read")
        self.order_id.check_access("write")
        request = self.sudo().try_lock_for_update()
        if request and request.next_check:
            request.next_check = fields.Datetime.now()
            self.env.ref("blocksign_esign.ir_cron_blocksign_requests").sudo()._trigger()
        return True

    def action_download_pdf(self):
        return self._download(self.pdf_attachment_id, self.order_id)

    def action_download_audit(self):
        return self._download(self.audit_attachment_id, self)

    def _download(self, attachment, target):
        self.ensure_one()
        self.check_access("read")
        self.order_id.check_access("read")
        if not attachment or attachment.res_model != target._name or attachment.res_id != target.id:
            raise UserError(self.env._("The requested evidence is unavailable."))
        attachment.check_access("read")
        return {"type": "ir.actions.act_url", "url": f"/web/content/{attachment.id}?download=true", "target": "download"}

    def _file_evidence(self, target, name, data, mime_type):
        self.ensure_one()
        return self.env["ir.attachment"].with_company(self.company_id).create({
            "name": name, "raw": data, "mimetype": mime_type, "type": "binary", "public": False,
            "res_model": target._name, "res_id": target.id, "company_id": self.company_id.id,
        })

    def _advance(self, service, phase):
        self.ensure_one()
        delivery = self.document_type == "pod"
        signature = self.signature_id or None
        values = {"last_error": False, "attempts": 0, "next_check": fields.Datetime.now()}

        if phase == "upload":
            pdf = base64.b64decode(self.with_context(bin_size=False).source_pdf)
            values.update(document_id=service.upload(pdf, delivery), source_pdf=False, phase="invite" if delivery else "prepare")
        elif phase == "prepare":
            values.update(signature_id=service.prepare(
                self.document_id, self.recipient, self.level, self.page, self.x, self.y,
                self.signer_firstname, self.signer_lastname,
            ), phase="send")
        elif phase == "send":
            service.send(signature)
            values["phase"] = "waiting"
        elif phase == "invite":
            service.invite(self.document_id, self.recipient, self.signer_firstname, self.signer_lastname, level=self.level)
            values["phase"] = "waiting"
        elif phase in {"waiting", "verify_send"}:
            result = service.status(self.document_id, self.recipient, signature, verify_send=phase == "verify_send")
            values["phase"] = result
            if result == "waiting":
                values["next_check"] += timedelta(minutes=2)
            elif result in {"closed", "review"}:
                values["next_check"] = False
                if result == "review":
                    values["last_error"] = self.env._(
                        "BlockSign status does not confirm that the invitation was sent. Verify the request before sending again."
                    )
        elif phase == "pdf":
            data = service.pdf(self.document_id, signature)
            suffix = "delivery" if delivery else "signed"
            attachment = self._file_evidence(self.order_id, f"BlockSign-{self.id}-{suffix}.pdf", data, "application/pdf")
            values.update(pdf_attachment_id=attachment.id, phase="done" if delivery else "audit")
            if delivery:
                values["next_check"] = False
        elif phase == "audit":
            data = service.audit(signature)
            attachment = self._file_evidence(self, f"BlockSign-{self.id}-audit.json", data, "application/json")
            values.update(audit_attachment_id=attachment.id, phase="done", next_check=False)
        else:
            raise ValueError(f"Unknown BlockSign phase: {phase}")
        self.write(values)

    def _record_failure(self, error, phase):
        status = error.status
        if phase in REMOTE_WRITES and status in {400, 404, 422}:
            self.write({
                "phase": "rejected", "next_check": False,
                "last_error": self.env._("BlockSign rejected the action with HTTP %s. Verify the input before creating a new request.", status),
            })
            return
        if phase in REMOTE_WRITES and not (
            status in RETRYABLE_WRITE_RESPONSES or (status == 409 and phase in {"prepare", "invite"})
        ):
            self.last_error = self.env._("BlockSign did not confirm the action. Verify the request with BlockSign before sending again.")
            return
        attempts = self.attempts + 1
        self.write({
            "phase": phase, "attempts": attempts,
            "next_check": fields.Datetime.now() + timedelta(minutes=min(2 ** min(attempts, 8), 60)),
            "last_error": self.env._("BlockSign returned HTTP %s.", status) if status else self.env._("BlockSign did not return valid evidence or status."),
        })

    def _lock_sales_order(self, phase):
        order = self.order_id.try_lock_for_update(allow_referencing=True)
        if not order:
            self.write({
                "phase": phase, "next_check": fields.Datetime.now() + timedelta(minutes=1), "last_error": False,
            })
            return False
        if self.company_id != order.company_id:
            self.write({
                "phase": "review", "next_check": False,
                "last_error": self.env._("The sales order changed company. Verify the BlockSign request before sending again."),
            })
            return False
        if order.state == "cancel" and phase in REMOTE_WRITES:
            self.write({"phase": "closed", "next_check": False, "last_error": False})
            return False
        return True

    def _process_locked(self, cron):
        self.ensure_one()
        phase = self.phase
        if not self._lock_sales_order(phase):
            return
        key = self.company_id.blocksign_api_key
        if not key:
            try:
                key, _ = self.company_id._blocksign_connect().check(write=phase in REMOTE_WRITES)
            except (ConnectError, OSError):
                key = None
        if not key:
            self.write({
                "last_error": self.env._("Check BlockSign access, permissions and billing for this company."),
                "next_check": fields.Datetime.now() + timedelta(minutes=15),
            })
            return

        if phase in REMOTE_WRITES:
            # Commit before the external write so a crash cannot repeat a billable action. A prepared
            # signature has a stable request ID and can be reconciled with a read-only status request.
            self.write({
                "phase": "verify_send" if phase == "send" else "review",
                "next_check": fields.Datetime.now() if phase == "send" else False,
                "last_error": self.env._("BlockSign has not confirmed the action yet."),
            })
            if not cron._commit_progress():
                return
            self = self.try_lock_for_update()
            if not self:
                return
            if not self._lock_sales_order(phase):
                return

        try:
            self._advance(BlockSign(key), phase)
        except ServiceError as error:
            self._record_failure(error, phase)

    @api.model
    def _cron_process(self):
        if not self.env.context.get("cron_id"):
            raise UserError(self.env._("Run the BlockSign queue from Scheduled Actions."))
        requests = self.sudo()
        cron = requests.env["ir.cron"]
        domain = [("next_check", "<=", fields.Datetime.now())]
        batch = requests.search(domain, order="next_check, id", limit=20)
        if not cron._commit_progress(remaining=len(batch)):
            return
        for candidate in batch:
            if self.env.context.get("cron_end_time", float("inf")) - monotonic() < 5:
                return
            request = candidate.try_lock_for_update().filtered_domain(domain)
            if request:
                request._process_locked(cron)
            if not cron._commit_progress(1):
                return
        cron._commit_progress(remaining=requests.search_count([("next_check", "<=", fields.Datetime.now())]))
