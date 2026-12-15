"""BlockSign device authorization, isolated by database and company on one POSIX volume."""
import fcntl
import hashlib
import json
import os
import re
import tempfile
import time
from email.utils import parsedate_to_datetime
from math import ceil
from urllib.parse import quote
from contextlib import contextmanager
from pathlib import Path

import requests

ISSUER = "https://blocksign.io"
PATHS = dict(device_authorization="/oauth/device/code", verification="/connect", token="/oauth/token",
             status="/api/v1/connect/status", revocation="/oauth/revoke")
SCOPES = {"documents:read", "documents:write", "signatures:read", "signatures:write", "signatures:send"}


class ConnectError(Exception):
    pass


def require(condition):
    if not condition:
        raise ConnectError()


def request(path, form=None, access=None):
    headers = {"Accept": "application/json"}
    if access:
        headers["Authorization"] = "Bearer " + access
    response = requests.request("POST" if form else "GET", ISSUER + path, headers=headers,
                                data=form, allow_redirects=False, timeout=(5, 15))
    retry = response.headers.get("Retry-After", "0").strip()
    try:
        retry = int(retry) if retry.isdigit() else ceil(parsedate_to_datetime(retry).timestamp() - time.time())
    except (ValueError, TypeError, OverflowError):
        retry = 0
    if response.status_code == 429:
        return {"error": "slow_down", "retry_after": retry}
    if path == PATHS["revocation"]:
        require(response.status_code == 200)
        return {}
    require(response.headers.get("Content-Type", "").startswith("application/json"))
    result = response.json()
    require(isinstance(result, dict) and (response.status_code == 200 or
            (response.status_code == 400 and result.get("error"))))
    if retry > 0:
        result["retry_after"] = max(retry, int(result.get("retry_after", 0)))
    return result


class Connect:
    def __init__(self, db, company, user, send=request, clock=time.time):
        folder = Path(os.environ.get("BLOCKSIGN_ODOO_CONNECT_DIR", ""))
        require(folder.is_absolute() and folder.resolve() == folder and folder.is_dir())
        require(folder.stat().st_uid == os.geteuid() and folder.stat().st_mode & 0o077 == 0)
        prefix = hashlib.sha256(db.encode()).hexdigest() + "-" + str(int(company))
        self.file = folder / (prefix + ".json")
        self.pending = folder / (prefix + "-pending-" + str(int(user)))
        self.send = send
        self.clock = clock

    @staticmethod
    def _read(path):
        require(not path.is_symlink() and path.is_file() and path.stat().st_nlink == 1)
        require(path.stat().st_mode & 0o077 == 0 and path.stat().st_uid == os.geteuid())
        return json.loads(path.read_text(encoding="utf-8"))

    @staticmethod
    def _save(path, value):
        with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as out:
            json.dump(value, out)
            out.flush()
            os.fsync(out.fileno())
        os.replace(out.name, path)

    @contextmanager
    def _locked(self):
        try:
            with open(self.file.with_suffix(".lock"), "a") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX)
                yield
        except (requests.RequestException, OSError, TypeError, KeyError, ValueError, AttributeError) as error:
            raise ConnectError() from error

    def begin(self, *, with_link=False):
        with self._locked():
            require(not self.file.exists())
            manifest = self.send("/api/v1/connect/manifest")
            client = manifest["integrations"]["odoo"]
            require(manifest["issuer"] == ISSUER and manifest["environment"] == "production" and
                    manifest["ready"] is True and re.fullmatch(r"1\.\d+", manifest["contract_version"]) and
                    manifest["openapi_url"] == ISSUER + "/api/v1/connect/openapi.json" and
                    all(manifest["endpoints"][key] == value for key, value in PATHS.items()))
            require(client["enabled"] is True and "device_code" in client["flows"] and
                    re.fullmatch("[a-f0-9-]{36}", client["client_id"]) and
                    SCOPES | {"offline_access"} <= set(client["scopes"]))
            data = self.send(PATHS["device_authorization"], {
                "client_id": client["client_id"], "scope": " ".join(sorted(SCOPES | {"offline_access"}))})
            code = data.get("user_code")
            require(data["verification_uri"] == ISSUER + PATHS["verification"] and
                    isinstance(code, str) and re.fullmatch("[A-Za-z0-9 -]{4,24}", code) and
                    len(code.strip()) >= 4 and re.search("[A-Za-z0-9]", code) and code != data["device_code"] and
                    type(data["expires_in"]) is int and 0 < data["expires_in"] <= 3600)
            # /connect limits the encoded fragment separately from the decoded code.
            encoded = quote(code, safe="")
            expected = ISSUER + PATHS["verification"] + "#code=" + encoded
            complete = expected if len(encoded) <= 32 and data.get("verification_uri_complete") == expected else None
            interval = max(1, int(data.get("interval", 5)), int(data.get("retry_after", 0)))
            self._save(self.pending, dict(device=data["device_code"], expires=self.clock() + data["expires_in"],
                                          after=self.clock() + interval, interval=interval, client=client["client_id"]))
            challenge = code, data["expires_in"]
            return (*challenge, complete) if with_link else challenge

    def _inspect(self, access, previous=None):
        info = self.send(PATHS["status"], None, access)
        require(info["connected"] is True and info["integration_id"] == "odoo" and info["installation_id"]
                and isinstance(info["organization"]["id"], int) and isinstance(info["scopes"], list))
        if previous:
            require(previous["installation"] == info["installation_id"] and
                    previous["organization"] == info["organization"]["id"])
        return info

    def _accept(self, client, tokens, previous=None):
        require(tokens["expires_in"] > 0 and re.fullmatch("[!-~]{1,16384}", tokens["access_token"])
                and re.fullmatch("[!-~]{1,16384}", tokens["refresh_token"]))
        require(not previous or tokens["refresh_token"] != previous["refresh"])
        info = self._inspect(tokens["access_token"], previous)
        self._save(self.file, dict(access=tokens["access_token"], refresh=tokens["refresh_token"],
                                   expires=self.clock() + tokens["expires_in"], client=client,
                                   installation=info["installation_id"], organization=info["organization"]["id"]))
        return info

    def poll(self):
        with self._locked():
            require(not self.file.exists())
            state = self._read(self.pending)
            if self.clock() >= state["expires"]:
                self.pending.unlink()
                raise ConnectError()
            if self.clock() < state["after"]:
                return None
            tokens = self.send(PATHS["token"], dict(client_id=state["client"], device_code=state["device"],
                               grant_type="urn:ietf:params:oauth:grant-type:device_code"))
            if tokens.get("error") in ("authorization_pending", "slow_down"):
                if tokens["error"] == "slow_down":
                    state["interval"] += 5
                state["interval"] = max(state["interval"], int(tokens.get("retry_after", 0)))
                state["after"] = self.clock() + state["interval"]
                self._save(self.pending, state)
                return None
            self.pending.unlink()
            return self._accept(state["client"], tokens)

    def check(self, write=False):
        with self._locked():
            state = self._read(self.file)
            require(not state.get("rotating"))
            if state["expires"] <= self.clock() + 60:
                self._save(self.file, dict(state, rotating=True))
                tokens = self.send(PATHS["token"], dict(grant_type="refresh_token",
                                   client_id=state["client"], refresh_token=state["refresh"]))
                info = self._accept(state["client"], tokens, state)
                state = self._read(self.file)
            else:
                info = self._inspect(state["access"], state)
            if write:
                require(info["can_send"] is True and info["billing_state"] == "ready" and
                        info["next_action"] == "none" and SCOPES <= set(info["scopes"]))
            return state["access"], info

    def logout(self):
        with self._locked():
            state = self._read(self.file)
            result = self.send(PATHS["revocation"], dict(client_id=state["client"], token=state["refresh"],
                               token_type_hint="refresh_token"))
            require(not result.get("error"))
            self.file.unlink()
