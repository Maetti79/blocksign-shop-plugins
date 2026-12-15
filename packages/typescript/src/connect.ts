import { randomUUID } from "node:crypto";
import { mkdirSync, lstatSync, readFileSync, writeFileSync, renameSync, unlinkSync, existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export const issuer = "https://blocksign.io";
export const endpoints = {
  device_authorization: "/oauth/device/code", verification: "/connect", token: "/oauth/token",
  status: "/api/v1/connect/status", revocation: "/oauth/revoke",
};
export const billing = issuer + "/workspace/billing";
// /connect checks the decoded code after trimming and limits the encoded fragment separately.
function validUserCode(code: unknown): code is string {
  return typeof code === "string" && /^[A-Za-z0-9 -]{4,24}$/.test(code) &&
    code.trim().length >= 4 && /[A-Za-z0-9]/.test(code);
}

// Only the public code from this exact response may appear in the fragment.
export function completeUri(code: string, candidate: unknown): string | undefined {
  if (!validUserCode(code)) return;
  const encoded = encodeURIComponent(code);
  if (encoded.length > 32) return;
  const expected = issuer + endpoints.verification + "#code=" + encoded;
  return candidate === expected ? expected : undefined;
}

const grant = "urn:ietf:params:oauth:grant-type:device_code";
export const signingScopes = ["documents:read", "documents:write", "signatures:read", "signatures:write", "signatures:send", "offline_access"];
export type ConnectStatus = {
  connected: boolean; integration_id: string | null; installation_id: string | null;
  organization: {id: number; name: string} | null; scopes: string[]; can_send: boolean;
  billing_state: string; next_action: string; billing_manage_url?: string; retry_after?: number;
};
type Session = {
  format: "node-1"; integration: string; client: string; installation: string; organization: number;
  access: string; refresh: string; expires: number; rotating?: boolean;
};
export type ConnectStore = {
  read(): Session | undefined;
  save(data: Session): void;
  clear(): void;
  locked<T>(operation: () => Promise<T>): Promise<T>;
};
export class ConnectError extends Error {
  retryAfter?: number;
}

function retrySeconds(value: string | null, now: number) {
  if (!value) return 0;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - now) / 1000);
  return seconds > 0 ? seconds : 0;
}

export function privateDirectory(dir: string) {
  if (!isAbsolute(dir) || dir === "/" || resolve(dir) !== dir) throw new ConnectError("private_directory_required");
  mkdirSync(dir, {recursive: true, mode: 0o700});
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || realpathSync(dir) !== dir || (process.platform !== "win32" &&
      ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()))) throw new ConnectError("private_directory_required");
}

export function readPrivate(file: string) {
  privateDirectory(dirname(file));
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || (process.platform !== "win32" &&
      ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()))) throw new ConnectError("private_file_required");
  return readFileSync(file, "utf8");
}

export function fileStore(file: string): ConnectStore {
  if (!isAbsolute(file) || resolve(file) !== file) throw new ConnectError("absolute_config_path_required");
  privateDirectory(dirname(file));
  return {
    read() {
      if (!existsSync(file)) return undefined;
      const data = JSON.parse(readPrivate(file)) as Session;
      const pin = file + ".organization";
      if (existsSync(pin)) check(readPrivate(pin) === JSON.stringify([data.integration, data.organization]), "connection_mismatch");
      return data;
    },
    save(data) {
      // Retain a non-secret tenant binding across logout. Existing queues must not change owner.
      const pin = file + ".organization";
      const identity = JSON.stringify([data.integration, data.organization]);
      if (existsSync(pin)) check(readPrivate(pin) === identity, "connection_mismatch");
      else writeFileSync(pin, identity, {flag:"wx",mode:0o600,flush:true});
      const temp = file + "." + randomUUID();
      writeFileSync(temp, JSON.stringify(data), {flag: "wx", mode: 0o600, flush: true});
      renameSync(temp, file);
    },
    clear: () => unlinkSync(file),
    async locked(operation) {
      // Never steal a lock after a crash. Refresh grants are one-use credentials.
      const lock = file + ".lock";
      for (let i = 0; ; i++) {
        try {
          writeFileSync(lock, String(process.pid), {flag: "wx", mode: 0o600});
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST" || i >= 300) throw new ConnectError("connection_locked");
          await sleep(100);
        }
      }
      try { return await operation(); } finally { unlinkSync(lock); }
    },
  };
}

function check(condition: unknown, code: string): asserts condition {
  if (!condition) throw new ConnectError(code);
}
function secret(value: unknown): string {
  check(typeof value === "string" && /^[!-~]{1,16384}$/.test(value), "invalid_token");
  return value;
}
type Dependencies = { fetch?: typeof fetch; now?: () => number; wait?: (ms: number) => Promise<void> };
export function connect(integration: string, store: ConnectStore, deps: Dependencies = {}) {
  const now = deps.now ?? Date.now;
  const wait = deps.wait ?? sleep;
  const send = deps.fetch ?? fetch;
  async function request(path: string, fields?: Record<string, string>, bearer?: string, timeout = 20000) {
    const headers: Record<string, string> = {Accept: "application/json"};
    if (bearer) headers.Authorization = "Bearer " + secret(bearer);
    let response: Response;
    try {
      response = await send(issuer + path, { method: fields ? "POST" : "GET", headers,
        body: fields ? new URLSearchParams(fields) : undefined, redirect: "error", signal: AbortSignal.timeout(Math.max(1, Math.min(20000, Math.floor(timeout)))) });
    } catch { throw new ConnectError("connection_failed"); }
    if (path === endpoints.revocation && response.status === 200) return {};
    const retry = retrySeconds(response.headers.get("retry-after"), now());
    if (response.status === 429) {
      const error = new ConnectError("slow_down");
      error.retryAfter = retry;
      throw error;
    }
    if (response.status === 401) throw new ConnectError("reauthorize");
    check(response.headers.get("content-type")?.includes("application/json"), "invalid_response");
    const result = await response.json().catch(() => null);
    check(result && typeof result === "object", "invalid_response");
    if (response.status !== 200 || result.error) {
      const allowed = ["authorization_pending", "slow_down", "access_denied", "expired_token", "invalid_grant", "invalid_scope", "invalid_client"];
      const error = new ConnectError(allowed.includes(result.error) ? result.error : "authorization_failed");
      error.retryAfter = Math.max(retry, Math.ceil(Number(result.retry_after) || 0));
      throw error;
    }
    if (retry && (path === endpoints.status || path === endpoints.device_authorization)) result.retry_after = Math.max(retry, Number(result.retry_after) || 0);
    return result;
  }

  async function manifest() {
    const m = await request("/api/v1/connect/manifest");
    check(m.ready === true && m.environment === "production" && m.issuer === issuer && m.billing_manage_url === billing &&
      /^1\.\d+$/.test(m.contract_version) && m.openapi_url === issuer + "/api/v1/connect/openapi.json" &&
      Object.entries(endpoints).every(([key, path]) => m.endpoints?.[key] === path), "connect_unavailable");
    const client = m.integrations?.[integration];
    check(client?.enabled === true && !client.inherits_from && client.flows?.includes("device_code") &&
      typeof client.client_id === "string" && /^[\da-f-]{36}$/i.test(client.client_id) &&
      Array.isArray(client.scopes) && client.scopes.includes("offline_access"), "unsupported_client");
    const scopes = signingScopes.filter(s => client.scopes.includes(s));
    return { client: client.client_id as string, scopes, missing: signingScopes.filter(s => !scopes.includes(s)) };
  }

  async function inspect(token: string, legacy = false, timeout?: number): Promise<ConnectStatus> {
    const status = await request(endpoints.status, undefined, token, timeout);
    check(status.connected === true && Array.isArray(status.scopes) && typeof status.can_send === "boolean" &&
      ["ready","setup_required","past_due","blocked"].includes(status.billing_state) &&
      ["none","complete_billing_setup","contact_workspace_admin","resolve_billing_issue","reauthorize"].includes(status.next_action),
      "invalid_status");
    if (!legacy) check(status.integration_id === integration && typeof status.installation_id === "string" &&
      status.installation_id && Number.isSafeInteger(status.organization?.id), "connection_mismatch");
    if (legacy && status.integration_id != null) check(status.integration_id === integration, "connection_mismatch");
    return status;
  }

  async function accept(client: string, token: Record<string, unknown>, previous?: Session) {
    const access = secret(token.access_token), refresh = secret(token.refresh_token);
    check(Number.isSafeInteger(token.expires_in) && Number(token.expires_in) > 0, "invalid_expiry");
    if (previous) check(refresh !== previous.refresh, "reauthorize");
    const status = await inspect(access);
    if (previous) check(status.installation_id === previous.installation && status.organization!.id === previous.organization,
      "connection_mismatch");
    store.save({format:"node-1", integration, client, access, refresh, installation: status.installation_id!,
      organization: status.organization!.id, expires: now() + Number(token.expires_in) * 1000});
    return status;
  }

  async function login(display: (data: {uri: string; code: string; seconds: number; complete?: string}) => void) {
    check(!store.read(), "already_configured");
    const {client, scopes} = await manifest();
    const device = await request(endpoints.device_authorization, {client_id: client, scope: scopes.join(" ")});
    check(device.verification_uri === issuer + endpoints.verification &&
      validUserCode(device.user_code) && device.user_code !== device.device_code &&
      Number.isSafeInteger(device.expires_in) && device.expires_in > 0 && device.expires_in <= 3600, "invalid_challenge");
    const deviceCode = secret(device.device_code);
    const deadline = now() + device.expires_in * 1000;
    let delay = Number.isSafeInteger(device.interval) && device.interval > 0 ? device.interval : 5;
    delay = Math.max(delay, Math.ceil(Number(device.retry_after) || 0));
    const complete = completeUri(device.user_code, device.verification_uri_complete);
    display({uri: device.verification_uri, code: device.user_code, seconds: device.expires_in,
      ...(complete ? {complete} : {})});
    while (now() < deadline) {
      await wait(Math.min(delay * 1000, deadline - now()));
      if (now() >= deadline) break;
      let tokens;
      try {
        tokens = await request(endpoints.token, {client_id: client, grant_type: grant, device_code: deviceCode});
      } catch (error) {
        if (!(error instanceof ConnectError)) throw error;
        if (error.message === "slow_down") delay = Math.max(delay + 5, error.retryAfter ?? 0);
        else if (error.message === "connection_failed") delay *= 2;
        else if (error.message === "authorization_pending") delay = Math.max(delay, error.retryAfter ?? 0);
        else throw error;
        continue;
      }
      return store.locked(async () => {
        check(!store.read(), "already_configured");
        return accept(client, tokens);
      });
    }
    throw new ConnectError("expired_token");
  }

  function current() {
    const saved = store.read();
    check(saved?.format === "node-1" && saved.integration === integration && saved.installation && saved.organization, "connection_mismatch");
    return saved;
  }
  async function session() {
    const cached = current();
    if (!cached.rotating && cached.expires > now() + 60000) return cached;
    return store.locked(async () => {
      const saved = current();
      check(!saved.rotating, "reauthorize");
      if (saved.expires > now() + 60000) return saved;
      // An interrupted exchange must never replay a potentially spent refresh token.
      store.save({...saved, rotating: true});
      const token = await request(endpoints.token, {client_id: saved.client,
        grant_type: "refresh_token", refresh_token: secret(saved.refresh)});
      await accept(saved.client, token, saved);
      return current();
    });
  }
  async function status(saved?: Session) {
    const state = saved ?? await session();
    const info = await inspect(state.access);
    check(info.installation_id === state.installation && info.organization?.id === state.organization, "connection_mismatch");
    return info;
  }
  // The billing loop only reads the status. Never rotate or replay a grant as part of a poll.
  async function pollStatus(remainingMs: number, key?: string) {
    if (key) return inspect(key, true, remainingMs);
    const saved = current();
    check(!saved.rotating, "reauthorize");
    const info = await inspect(saved.access, false, remainingMs);
    check(info.installation_id === saved.installation && info.organization?.id === saved.organization, "connection_mismatch");
    return info;
  }
  async function credential(method: string, path: string) {
    const state = await session();
    if (method !== "GET") {
      const info = await status(state);
      check(info.can_send && info.billing_state === "ready" && info.next_action === "none", "billing_or_rights_required");
      const delivery = ["/api/upload-document","/api/invite-for-sign"].includes(path);
      check(signingScopes.every(scope => scope === "offline_access" || (delivery && scope === "signatures:write") ||
        info.scopes.includes(scope)), "missing_scope");
    }
    return secret(state.access);
  }
  async function logout() {
    await store.locked(async () => {
      const saved = current();
      await request(endpoints.revocation, {client_id: saved.client, token: secret(saved.refresh), token_type_hint: "refresh_token"});
      store.clear();
    });
  }
  return {login, status, pollStatus, manifest, credential, logout, testKey: (key: string) => inspect(key, true)};
}

export type Credential = string | ((method: string, path: string) => Promise<string>);
export function credentialFor(id: string, env: NodeJS.ProcessEnv = process.env): Credential {
  if (env.BLOCKSIGN_ESIGN_API_KEY) return env.BLOCKSIGN_ESIGN_API_KEY;
  if (!env.BLOCKSIGN_CONNECT_FILE) throw new ConnectError("missing_configuration");
  const store = fileStore(env.BLOCKSIGN_CONNECT_FILE);
  const initial = store.read();
  check(initial?.format === "node-1" && initial.integration === id, "connection_mismatch");
  const client = connect(id, store);
  return async (method, path) => {
    const saved = store.read();
    check(saved?.installation === initial.installation && saved?.organization === initial.organization, "connection_mismatch");
    return client.credential(method, path);
  };
}
