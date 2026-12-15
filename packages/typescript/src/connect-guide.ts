import { setTimeout as sleep } from "node:timers/promises";
import { billing, ConnectError, issuer, signingScopes, type ConnectStatus } from "./connect.ts";

// Static QR v3-M matrices, four-module border, 37 bits per row, MSB first.
// The printed user code is entered separately. No third-party QR service or credential in either URL.
const matrices = new Map([
  ["https://blocksign.io/connect", "AAAAAAAAAAAAAAAAAAAAAAAAAP7AY/gEEwaQQC6DfLoBdUdF0Auo7i6AQWupBAP6qq/gABpLAACLp8/IAkWDX8AG7csiAEGbsrALNUTBADxXU/wC/AO7oBUOTBMA1h/MEAZMgR7AC6XBSgAjm/UwDnLE/IAAd0xEA/vD66AQRkkTALrfv9gF06OggC6Uzx4BBKMXsA/soO0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="],
  ["https://blocksign.io/workspace/billing", "AAAAAAAAAAAAAAAAAAAAAAAAAP5yI/gEFvZQQC6wRroBdbuF0Auhia6AQTs1BAP6qq/gABpXAACCiFZwA+o7zYA0pdvAAftZPYAAaEiwgBz8z8wCf6e1gAqjEaUAqyhQYAcnPN3AMY5/cgFzCnoAC/+1+4AAWZRgA/iG64AQQXERALoGn8gF0lljQC6a//wBBMQM0A/v9SoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="],
]);

export function terminalQr(url: string) {
  const matrix = matrices.get(url);
  if (!matrix) return "";
  const bytes = Buffer.from(matrix, "base64");
  const pixel = (n: number) => (bytes[n >> 3] >> (7 - (n & 7))) & 1;
  let result = "";
  for (let y = 0; y < 37; y += 2) {
    let line = "";
    for (let x = 0; x < 37; x++) {
      const n = y * 37 + x;
      line += " ▀▄█"[pixel(n) + 2 * pixel(n + 37)];
    }
    result += "\x1b[30;107m" + line + "\x1b[0m\n";
  }
  return result;
}

// Public reachability check only. Never include a bearer, cookies or follow redirects.
export async function billingAvailable(send: typeof fetch = fetch) {
  try {
    const response = await send(billing, {method:"GET", redirect:"manual", credentials:"omit",
      headers:{Accept:"text/html", "Cache-Control":"no-cache"}, signal:AbortSignal.timeout(15000)});
    await response.body?.cancel();
    if (response.status === 200) return /^text\/html(?:;|$)/i.test(response.headers.get("content-type") ?? "");
    return [302,303].includes(response.status) &&
      [issuer + "/login","/login"].includes(response.headers.get("location") ?? "");
  } catch { return false; }
}

const needsBilling = (s: ConnectStatus) =>
  (s.billing_state === "setup_required" && s.next_action === "complete_billing_setup") ||
  (s.billing_state === "past_due" && s.next_action === "resolve_billing_issue");

type Flow = {
  status: (remainingMs: number) => Promise<ConnectStatus>;
  show: (url: string, state: string, waiting: boolean) => void;
  wait: boolean;
  available?: () => Promise<boolean>;
  pause?: (ms: number) => Promise<void>;
  now?: () => number;
};

export async function guideBilling(id: string, initial: ConnectStatus, flow: Flow) {
  let info = initial;
  if (!needsBilling(info)) return {info};
  if (!info.connected || !Number.isSafeInteger(info.organization?.id) ||
      (info.integration_id != null && id !== info.integration_id)) throw new ConnectError("connection_mismatch");
  const authorized = () => signingScopes.every(s => s === "offline_access" || info.scopes.includes(s));
  if (!authorized()) return {info};
  if (id === "shopify") return {info, action:"use_shop_admin"};
  if (info.billing_manage_url !== billing || !await (flow.available ?? billingAvailable)()) {
    return {info, action:"billing_page_unavailable"};
  }
  flow.show(billing, info.billing_state, flow.wait);
  if (!flow.wait) return {info, action:"check_status_after_billing"};
  const now = flow.now ?? (() => performance.now());
  const deadline = now() + 300_000;
  // Poll the validated status only. Never replay login, checkout or any document action.
  const interval = () => 1000 * Math.max(5, Math.ceil(Number(info.retry_after) || 0));
  let delay = interval();
  while (needsBilling(info) && authorized() && now() + delay < deadline) {
    await (flow.pause ?? sleep)(delay);
    const remaining = deadline - now();
    if (remaining < 1) break;
    try {
      info = await flow.status(remaining);
    } catch (error) {
      if (!(error instanceof ConnectError) || error.message !== "slow_down") throw error;
      delay = Math.max(delay + 5000, (error.retryAfter ?? 0) * 1000);
      continue;
    }
    delay = interval();
    if (!info.connected || info.installation_id !== initial.installation_id ||
        info.organization?.id !== initial.organization?.id || info.integration_id !== initial.integration_id) {
      throw new ConnectError("connection_mismatch");
    }
    if (needsBilling(info) && info.billing_manage_url !== billing) return {info, action:"billing_page_unavailable"};
  }
  return needsBilling(info) && authorized() ? {info, action:"check_status_after_billing"} : {info};
}
