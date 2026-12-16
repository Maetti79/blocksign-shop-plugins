"""Preserve old proof-of-delivery records before removing the legacy level option."""
from odoo.tools import SQL


def migrate(cr, version):
    for name in ("blocksign_request", "blocksign_send_wizard"):
        cr.execute("SELECT to_regclass(%s)", (name,))
        if not cr.fetchone()[0]:
            continue
        table = SQL.identifier(name)
        cr.execute(SQL("ALTER TABLE %s ADD COLUMN IF NOT EXISTS document_type varchar", table))
        cr.execute(SQL("UPDATE %s SET document_type = 'pod', level = 'aes' WHERE level = 'pod'", table))
        cr.execute(SQL("UPDATE %s SET document_type = 'signature' WHERE document_type IS NULL", table))
