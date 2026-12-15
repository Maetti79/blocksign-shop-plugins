"""Read the actual ANSI output of isolated ZIPs. All OAuth and billing responses are local."""
import json
import os
import pty
import re
import select
import subprocess
import sys
import tempfile
import termios
import time
import zipfile
from pathlib import Path
from urllib.parse import quote

import zxingcpp
from PIL import Image

BASE = "https://blocksign.io/connect"
FIXTURE = Path("tests/connect-v1.json")
NODE = """
import {readFileSync} from "node:fs";
const replies = JSON.parse(readFileSync(process.env.REPLIES));
globalThis.fetch = async (url) => {
  const path = new URL(url).pathname;
  if (!Object.hasOwn(replies,path)) throw Error("unexpected request");
  return Response.json(replies[path]);
};
"""
PHP = r"""<?php
namespace BlockSign\ESign;
function curl_init($url) { return (object)['path'=>parse_url($url, PHP_URL_PATH)]; }
function curl_setopt_array($ch,$options) { $ch->options=$options; return true; }
function curl_getinfo($ch,$key) { return $key === CURLINFO_RESPONSE_CODE ? 200 : 'application/json'; }
function curl_exec($ch) {
    $replies = json_decode(file_get_contents(getenv('REPLIES')),true);
    if (!isset($replies[$ch->path])) throw new \LogicException('unexpected request');
    $ch->options[CURLOPT_WRITEFUNCTION]($ch,json_encode($replies[$ch->path]));
    return true;
}
"""


def decode(rows):
    size = len(rows[0])
    assert len(rows) == (size + 1) // 2 and all(len(row) == size for row in rows)
    pixels = [0 if " ▀▄█".index(cell) & mask else 255 for row in rows for mask in (1, 2) for cell in row]
    image = Image.frombytes("L", (size, len(rows) * 2), bytes(pixels))
    result = zxingcpp.read_barcode(image.resize((image.width * 6, image.height * 6), Image.Resampling.NEAREST))
    assert result is not None
    return result.text


def terminal(command, cwd, env, columns):
    master, slave = pty.openpty()
    try:
        termios.tcsetwinsize(slave, (80, columns))
        output = b""
        with subprocess.Popen(command, cwd=cwd, env=env, stdin=slave, stderr=slave, stdout=slave) as child:
            try:
                deadline = time.monotonic() + 15
                while select.select([master], [], [], 0.1)[0] or child.poll() is None:
                    if time.monotonic() > deadline:
                        raise AssertionError("CLI timed out")
                    if select.select([master], [], [], 0.1)[0]:
                        output += os.read(master, 16384)
                assert child.wait() == 2  # Billing remains open, never infer success from the QR.
            finally:
                if child.poll() is None:
                    child.kill()
        return output.decode()
    finally:
        os.close(master)
        os.close(slave)


def exercise(plugin, code, variant, flag="", width=100, docker=False):
    f = json.loads(FIXTURE.read_text())
    f["manifest"]["integrations"] = {plugin: f["client"]}
    f["status"].update(integration_id=plugin, can_send=False, billing_state="setup_required",
                       next_action="complete_billing_setup")
    challenge = f["challenge"]
    challenge.update(user_code=code, interval=1)
    target = BASE + "#code=" + quote(code, safe="")
    if variant in ("valid", "manual"):
        challenge["verification_uri_complete"] = target
    elif variant != "old":
        challenge["verification_uri_complete"] = variant
    replies = {"/api/v1/connect/manifest": f["manifest"], "/oauth/device/code": challenge,
               "/oauth/token": f["tokens"], "/api/v1/connect/status": f["status"]}
    if variant != "valid":
        # Old flow performs a public reachability check. JSON is not a valid billing page.
        replies["/workspace/billing"] = {}
    with tempfile.TemporaryDirectory() as work:
        home = Path(work)
        with zipfile.ZipFile("build/blocksign-esign-" + plugin + ".zip") as archive:
            archive.extractall(home)
        profile = home / "connection.json"
        (home / "replies.json").write_text(json.dumps(replies))
        env = dict(PATH=os.environ["PATH"], HOME=work, TERM="xterm",
                   REPLIES=str(home / "replies.json"), BLOCKSIGN_CONNECT_FILE=str(profile))
        if plugin == "n8n":
            (home / "fixture.mjs").write_text(NODE)
            cmd = ["node", "--import", str(home / "fixture.mjs"), "blocksign.mjs", "connect"]
            cwd = home / "blocksign-n8n"
        else:
            (home / "fixture.php").write_text(PHP)
            cmd = ["php", "-d", "auto_prepend_file=" + str(home / "fixture.php"), "blocksign.php", "connect"]
            cwd = home / "blocksign-esign"
        if docker:
            # Reuse the pinned n8n runtime image already tested in this job. No network access.
            cmd = ["docker", "run", "--rm", "-it", "--network=none", "--user", f"{os.getuid()}:{os.getgid()}",
                   "-v", work + ":/profile", "-w", "/profile/blocksign-n8n", "-e", "TERM=xterm",
                   "-e", "REPLIES=/profile/replies.json", "-e", "BLOCKSIGN_CONNECT_FILE=/profile/connection.json",
                   "--entrypoint", "node", "n8nio/n8n:2.49.9", "--import", "/profile/fixture.mjs", "blocksign.mjs", "connect"]
        out = terminal(cmd + ["--no-wait"] + ([flag] if flag else []), cwd, env, width)
        for value in (challenge["device_code"], *[f["tokens"][k] for k in ("access_token", "refresh_token")],
                      "example.invalid", "#code=", "/workspace/billing", "unexpected request"):
            assert value not in out
        rows = re.findall(r"\x1b\[30;107m([ ▀▄█]+)\x1b\[0m", out)
        if flag in ("--json", "--non-interactive"):
            assert not profile.exists() and code not in out and not rows
            if flag == "--json":
                assert json.loads(out)["next_action"] == "login"
            return
        assert all(text in out for text in (BASE, plugin, code, "120 s", "vergleichen"))
        assert ("selben Browser" in out) == (variant == "valid")
        assert ("billing_page_unavailable" in out) == (variant != "valid")
        assert code not in profile.read_text() and "#code=" not in profile.read_text()
        if flag or width < 40:
            assert not rows
        else:
            assert decode(rows) == (target if variant == "valid" else BASE)


codes = json.loads(Path("tests/connect-codes.json").read_text())
for integration in ("n8n", "woocommerce"):
    for public in codes["direct"]:
        exercise(integration, public, "valid")
    for public in codes["manual"]:
        exercise(integration, public, "manual")
    for invalid in ("old", "https://example.invalid/connect#code=ABCD-EFGH",
                    BASE + "#code=WRONG", BASE + "?x=1#code=ABCD-EFGH", BASE + "#code=ABCD-EFGH&x=1"):
        exercise(integration, "ABCD-EFGH", invalid)
    for switch in ("--no-qr", "--json", "--non-interactive"):
        exercise(integration, "ABCD-EFGH", "valid", switch)
    exercise(integration, "ABCD-EFGH", "valid", width=32)
    print("PASS", integration, "local QR decoding, manual fallback, narrow terminal and automated output")

if "--docker" in sys.argv:
    exercise("n8n", "ABCD-EFGH", "valid", docker=True)
    print("PASS isolated Docker CLI, persistent private profile and single-scan QR")
