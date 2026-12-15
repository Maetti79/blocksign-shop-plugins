"""Paste a provider secret immediately after the prompt and resume from a partial profile."""
import json
import os
from pathlib import Path
import pty
import select
import subprocess
import tempfile
import termios
import time
import zipfile

fixture = json.loads(Path("tests/connect-v1.json").read_text())
with tempfile.TemporaryDirectory() as work:
    home = Path(work)
    with zipfile.ZipFile("build/blocksign-esign-lexware-office.zip") as archive:
        archive.extractall(home)
    cwd = home / "blocksign-lexware-office"
    settings = home / "connection.json.app.json"
    initial = {"LEXWARE_OFFICE_PUBLIC_URL": "https://example.org"}
    settings.write_text(json.dumps(initial))
    settings.chmod(0o600)
    mock = home / "mock.mjs"
    mock.write_text("const status=" + json.dumps(fixture["status"]) + ";\n" + """
globalThis.fetch = async (url, init) => {
  if (init.method !== "GET") throw new Error("unexpected write");
  if (url === "https://blocksign.io/api/v1/connect/status") {
    return Response.json({...status, auth_mode:"api_key",installation_id:null,integration_id:null});
  }
  if (url === "https://api.lexware.io/v1/profile") {
    return Response.json({organizationId:"00000000-0000-4000-8000-000000000001"});
  }
  throw new Error("unexpected request");
};
""")
    env = dict(PATH=os.environ["PATH"], HOME=work, BLOCKSIGN_CONNECT_FILE=str(home / "connection.json"),
               BLOCKSIGN_ESIGN_API_KEY="test-server-key")
    command = ["node", "--import", str(mock), "blocksign.mjs", "connect"]
    master, slave = pty.openpty()
    try:
        # Keep the slave open for inspecting terminal flags at the very first prompt.
        with subprocess.Popen(command, cwd=cwd, env=env, stdin=slave, stdout=slave, stderr=slave) as child:
            output = b""
            pasted = False
            deadline = time.monotonic() + 15
            try:
                while select.select([master], [], [], 0.1)[0] or child.poll() is None:
                    if time.monotonic() > deadline:
                        raise AssertionError("Setup timed out")
                    if not select.select([master], [], [], 0.1)[0]:
                        continue
                    output += os.read(master, 8192)
                    if not pasted and b"LEXWARE_OFFICE_API_KEY > " in output:
                        assert not termios.tcgetattr(slave)[3] & termios.ECHO
                        os.write(master, b"fixture-hidden-provider\n")
                        pasted = True
                assert child.wait() == 0 and pasted and b"verified" in output
                assert b"fixture-hidden-provider" not in output and b"test-server-key" not in output
                assert b"PUBLIC_URL >" not in output
            finally:
                if child.poll() is None:
                    child.kill()
    finally:
        os.close(master)
        os.close(slave)
    saved = json.loads(settings.read_text())
    assert initial.items() <= saved.items()
    assert saved["LEXWARE_OFFICE_API_KEY"] == "fixture-hidden-provider"
    again = subprocess.check_output(command + ["--json"], cwd=cwd, env=env, timeout=15)
    assert json.loads(again)["signatureReady"] and json.loads(settings.read_text()) == saved
    print("PASS hidden immediate paste, partial profile, server key priority and repeat setup")
