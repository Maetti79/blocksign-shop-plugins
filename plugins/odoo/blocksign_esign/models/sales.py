import base64
from math import isfinite

from odoo import fields, models
from odoo.exceptions import AccessError, UserError
from odoo.tools import email_normalize

from ..client import SOURCE_LIMIT, ServiceError, recipient_names, verify_pdf
from ..connect import Connect, ConnectError, SCOPES
from .request import DOCUMENT_TYPES, LEVELS


class Company(models.Model):
    _inherit = "res.company"

    blocksign_api_key = fields.Char(string="BlockSign API key", groups="base.group_system", copy=False)


    def _blocksign_connect(self):
        self.ensure_one()
        return Connect(self.env.cr.dbname, self.id, self.env.uid)

    def _blocksign_linked(self):
        try:
            return self._blocksign_connect().file.is_file()
        except (ConnectError, OSError):
            return False

    def _blocksign_manage(self, operation):
        self.ensure_one()
        if not self.env.user.has_group("base.group_system") or self not in self.env.companies:
            raise AccessError(self.env._("Select an authorized company first."))
        self.check_access("write")
        if self.blocksign_api_key:
            raise UserError(self.env._("The existing API key takes precedence."))
        try:
            client = self._blocksign_connect()
            if operation in ("begin", "logout") and self.env["blocksign.request"].sudo().search_count([
                ("company_id", "=", self.id), ("phase", "not in", ["closed", "done"])
            ]):
                raise UserError(self.env._("Finish open BlockSign requests before changing the connection."))
            if operation == "begin":
                code, seconds, complete = client.begin(with_link=True)
                if complete:
                    message = self.env._("Open %s and compare code %s within %s seconds. Confirm the workspace and permissions. "
                                         "Continue billing there if needed, then check the connection.", "%s", code, seconds)
                    return {"type": "ir.actions.client", "tag": "display_notification",
                            "params": {"title": "BlockSign Connect", "message": message, "sticky": True,
                                       "links": [{"label": "BlockSign", "url": complete}]}}
                message = self.env._("Open https://blocksign.io/connect and enter %s within %s seconds. Then check the connection.", code, seconds)
            elif operation == "logout":
                client.logout()
                message = self.env._("Connection revoked.")
            else:
                info = client.check()[1] if client.file.is_file() else client.poll()
                if info:
                    message = self.env._("Organization %s. Billing %s. Next action %s. Missing scopes %s.",
                                         info["organization"]["name"], info["billing_state"], info["next_action"],
                                         ", ".join(sorted(SCOPES - set(info["scopes"]))) or "-")
                else:
                    message = self.env._("Authorization pending. Check again in a few seconds.")
        except (ConnectError, OSError, KeyError, TypeError):
            raise UserError(self.env._("Check the private Connect directory and authorization in BlockSign.")) from None
        return {"type": "ir.actions.client", "tag": "display_notification",
                "params": {"title": "BlockSign", "message": message, "sticky": True}}

    def action_blocksign_connect(self):
        return self._blocksign_manage("begin")

    def action_blocksign_status(self):
        return self._blocksign_manage("status")

    def action_blocksign_disconnect(self):
        return self._blocksign_manage("logout")


class SaleOrder(models.Model):
    _inherit = "sale.order"

    def action_blocksign_send(self):
        self.ensure_one()
        self._blocksign_check_send()
        return {
            "type": "ir.actions.act_window", "name": self.env._("Send with BlockSign"),
            "res_model": "blocksign.send.wizard", "view_mode": "form", "target": "new",
            "context": {"default_order_id": self.id, "default_recipient": email_normalize(self.partner_id.email) or ""},
        }

    def _blocksign_check_send(self):
        self.ensure_one()
        if not self.env.user.has_group("sales_team.group_sale_salesman"):
            raise AccessError(self.env._("BlockSign requires Sales access."))
        self.check_access("write")
        if self.state == "cancel":
            raise UserError(self.env._("A canceled sales order cannot be sent with BlockSign."))
        if not self.company_id.sudo().blocksign_api_key and not self.company_id._blocksign_linked():
            raise UserError(self.env._("Ask an administrator to configure the BlockSign API key for this company."))

    def action_blocksign_requests(self):
        self.ensure_one()
        self.check_access("read")
        return {
            "type": "ir.actions.act_window", "name": self.env._("BlockSign requests"),
            "res_model": "blocksign.request", "view_mode": "list,form",
            "domain": [("order_id", "=", self.id)],
        }


class BlockSignSendWizard(models.TransientModel):
    _name = "blocksign.send.wizard"
    _description = "Send a sales document with BlockSign"

    order_id = fields.Many2one("sale.order", required=True)
    company_id = fields.Many2one(related="order_id.company_id")
    source = fields.Selection([("report", "Generate quotation or order PDF"), ("attachment", "Select an existing PDF")], required=True, default="report")
    attachment_id = fields.Many2one("ir.attachment", string="Source PDF")
    recipient = fields.Char(required=True)
    signer_firstname = fields.Char(string="Recipient first name")
    signer_lastname = fields.Char(string="Recipient last name")
    document_type = fields.Selection(DOCUMENT_TYPES, required=True, default="signature")
    level = fields.Selection(LEVELS, string="Signature level", required=True, default="aes")
    page = fields.Integer(default=1, required=True)
    x = fields.Float(default=50, digits=(16, 5), required=True)
    y = fields.Float(default=50, digits=(16, 5), required=True)

    def _source_document(self):
        self.ensure_one()
        if self.source == "attachment":
            attachment = self.attachment_id
            attachment.check_access("read")
            if (not attachment or attachment.res_model != "sale.order" or attachment.res_id != self.order_id.id
                    or attachment.type != "binary" or attachment.res_field or attachment.mimetype != "application/pdf"
                    or attachment.file_size > SOURCE_LIMIT
                    or (attachment.company_id and attachment.company_id != self.company_id)):
                raise UserError(self.env._("Choose a PDF attachment on this sales order of at most 10 MiB."))
            name, content = attachment.name, attachment.with_context(bin_size=False).raw
        else:
            report = self.env["ir.actions.report"].with_company(self.company_id).with_context(report_pdf_no_attachment=True)
            content, _format = report._render_qweb_pdf("sale.action_report_saleorder", [self.order_id.id])
            name = self.env._("Quotation or order %s.pdf", self.order_id.name)
        try:
            return name, verify_pdf(content, SOURCE_LIMIT)
        except ServiceError:
            raise UserError(self.env._("The document must be a complete PDF of at most 10 MiB.")) from None

    def action_queue(self):
        self.ensure_one()
        self.check_access("write")
        self.order_id._blocksign_check_send()
        if not self.try_lock_for_update():
            raise UserError(self.env._("This form is already being submitted."))
        requests = self.env["blocksign.request"].sudo()
        existing = requests.search([("submission_id", "=", self.id)], limit=1)
        if existing:
            if existing.order_id != self.order_id or existing.submitted_by.id != self.env.uid:
                raise UserError(self.env._("This form has already been submitted."))
            return self.order_id.action_blocksign_requests()

        email = email_normalize(self.recipient)
        if not email or len(email) > 254:
            raise UserError(self.env._("Enter a valid recipient email address."))
        if self.document_type != "pod" and (self.page < 1 or any(not isfinite(n) or n < 0 for n in (self.x, self.y))):
            raise UserError(self.env._("Enter a page of at least 1 and non-negative X and Y coordinates."))
        try:
            names = recipient_names(self.signer_firstname, self.signer_lastname)
        except ServiceError:
            raise UserError(self.env._("Enter each name in one line with up to 100 characters.")) from None
        name, pdf = self._source_document()
        requests.create({
            **names,
            "order_id": self.order_id.id, "company_id": self.company_id.id, "source_name": name, "source_pdf": base64.b64encode(pdf),
            "recipient": email, "document_type": self.document_type, "level": self.level, "page": self.page if self.document_type != "pod" else 1,
            "x": self.x if self.document_type != "pod" else 0, "y": self.y if self.document_type != "pod" else 0,
            "submission_id": self.id, "submitted_by": self.env.uid,
        })
        self.env.ref("blocksign_esign.ir_cron_blocksign_requests").sudo()._trigger()
        return self.order_id.action_blocksign_requests()
