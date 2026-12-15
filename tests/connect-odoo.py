"""Exercise Odoo's POSIX transport adapter with the same fixture as PHP and Node."""
import json
import os
import sys
import tempfile
from pathlib import Path
from unittest import TestCase
from urllib.parse import quote

sys.path.insert(0, "plugins/odoo/blocksign_esign")
from connect import Connect, ConnectError  # noqa: E402

test = TestCase()
f = json.loads(Path("tests/connect-v1.json").read_text())
f["manifest"]["integrations"] = {"odoo": f["client"]}
f["status"]["integration_id"] = "odoo"
errors = ["authorization_pending", "slow_down"]
now = 100
exchanges = []


def mock(path, form=None, access=None):
    if path == "/api/v1/connect/manifest":
        return f["manifest"]
    if path == "/api/v1/connect/status":
        test.assertTrue(access)
        return f["status"]
    test.assertEqual(form["client_id"], f["client"]["client_id"])
    if path == "/oauth/device/code":
        return f["challenge"]
    if path == "/oauth/revoke":
        return {}
    test.assertEqual(path, "/oauth/token")
    exchanges.append(form["grant_type"])
    if errors:
        err = errors.pop(0)
        if err == "lost":
            raise OSError()
        return dict(error=err)
    return f["tokens"]


with tempfile.TemporaryDirectory() as folder:
    os.environ["BLOCKSIGN_ODOO_CONNECT_DIR"] = folder
    client = Connect("test", 1, 2, mock, lambda: now)
    other = Connect("test", 1, 3, mock, lambda: now)
    cases = json.loads(Path("tests/connect-codes.json").read_text())
    for mode, codes in cases.items():
        for code in codes:
            url = "https://blocksign.io/connect#code=" + quote(code, safe="")
            f["challenge"].update(user_code=code, verification_uri_complete=url)
            if mode == "invalid":
                test.assertRaises(ConnectError, other.begin, with_link=True)
                test.assertFalse(other.pending.exists())
            else:
                test.assertEqual(client.begin(with_link=True), (code, 120, url if mode == "direct" else None))
    for index, variant in enumerate(("AB%20CD", "AB+CD", "AB%20CD&extra=1", "OTHER")):
        company = Connect("test", 11 + index, 2, mock, lambda: now)
        url = "https://blocksign.io/connect#code=" + variant
        f["challenge"].update(user_code="AB CD", verification_uri_complete=url)
        test.assertEqual(company.begin(with_link=True), ("AB CD", 120, url if index == 0 else None))
        test.assertNotIn("AB CD", company.pending.read_text())
        test.assertNotIn("#code=", company.pending.read_text())
    del f["challenge"]["verification_uri_complete"]
    f["challenge"]["user_code"] = "ABCD-EFGH"
    test.assertEqual(client.begin(), ("ABCD-EFGH", 120))
    test.assertRaises(ConnectError, other.poll)
    for step in (0, 2, 2, 6):
        now += step
        test.assertIsNone(client.poll())
    now += 1
    test.assertTrue(client.poll()["connected"])
    for db, company in (("test", 2), ("prod", 1)):
        test.assertRaises(ConnectError, Connect(db, company, 2, mock).check)
    test.assertEqual(other.check(True)[0], "sample_access")
    test.assertEqual(client.file.stat().st_mode & 0o777, 0o600)
    f["status"]["can_send"] = False
    test.assertRaises(ConnectError, other.check, True)
    f["status"]["can_send"] = True
    f["status"]["organization"]["id"] = 9
    test.assertRaises(ConnectError, other.check)
    f["status"]["organization"]["id"] = 7
    f["tokens"]["refresh_token"] = "rotated"
    now += 150
    other.check()
    client.check()
    test.assertEqual(exchanges.count("refresh_token"), 1)
    now += 150
    errors.append("lost")
    test.assertRaises(ConnectError, client.check)
    test.assertRaises(ConnectError, other.check)
    test.assertEqual(exchanges.count("refresh_token"), 2)
    client.logout()
    test.assertFalse(client.file.exists())
    client.begin()
    now += 2
    errors.append("access_denied")
    test.assertRaises(ConnectError, client.poll)
    client.begin()
    now += 125
    test.assertRaises(ConnectError, client.poll)
    print("Odoo shared contract, company isolation, polling, rotation and revocation passed.")
