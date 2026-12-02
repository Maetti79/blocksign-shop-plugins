{
    "name": "BlockSign eSign for Sales",
    "summary": "Electronic signatures and proof of delivery for quotations and sales orders",
    "version": "19.0.1.0.0",
    "category": "Sales",
    "license": "GPL-3",
    "author": "BlockSign",
    "website": "https://blocksign.io/",
    "depends": ["sale_management"],
    "external_dependencies": {"python": ["requests"]},
    "data": [
        "security/blocksign_rules.xml",
        "security/ir.model.access.csv",
        "views/blocksign_views.xml",
        "data/blocksign_cron.xml",
    ],
    "installable": True,
}
