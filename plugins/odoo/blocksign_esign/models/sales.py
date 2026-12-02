import base64
from math import isfinite

from odoo import fields, models
from odoo.exceptions import AccessError, UserError
from odoo.tools import email_normalize

from ..client import SOURCE_LIMIT, ServiceError, verify_pdf
from .request import LEVELS


class Company(models.Model):
    _inherit = "res.company"

    blocksign_api_key = fields.Char(string="BlockSign API key", groups="base.group_system", copy=False)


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
        if not self.company_id.sudo().blocksign_api_key:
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
    level = fields.Selection(LEVELS, required=True, default="aes")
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
        if self.level != "pod" and (self.page < 1 or any(not isfinite(n) or n < 0 for n in (self.x, self.y))):
            raise UserError(self.env._("Enter a page of at least 1 and non-negative X and Y coordinates."))
        name, pdf = self._source_document()
        requests.create({
            "order_id": self.order_id.id, "company_id": self.company_id.id, "source_name": name, "source_pdf": base64.b64encode(pdf),
            "recipient": email, "level": self.level, "page": self.page if self.level != "pod" else 1,
            "x": self.x if self.level != "pod" else 0, "y": self.y if self.level != "pod" else 0,
            "submission_id": self.id, "submitted_by": self.env.uid,
        })
        self.env.ref("blocksign_esign.ir_cron_blocksign_requests").sudo()._trigger()
        return self.order_id.action_blocksign_requests()
