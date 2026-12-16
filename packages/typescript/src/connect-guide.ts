import { setTimeout as sleep } from "node:timers/promises";
import { billing, completeUri, ConnectError, issuer, signingScopes, type ConnectStatus } from "./connect.ts";
import { qrcode } from "./qr-encoder.mjs";

// Only public endpoints or the verified code fragment. Four white modules on all sides.
export function terminalQr(url: string, code = "", columns = 0) {
  if (url !== issuer + "/connect" && url !== billing && !completeUri(code, url)) return "";
  const qr = qrcode(0, "M");
  qr.addData(url, "Byte");
  qr.make();
  const size = qr.getModuleCount() + 8;
  if (columns && columns <= size) return "";
  const pixel = (x: number, y: number) => Number(x >= 4 && x < size - 4 && y >= 4 && y < size - 4 && qr.isDark(y - 4, x - 4));
  let result = "";
  for (let y = 0; y < size; y += 2) {
    let line = "";
    for (let x = 0; x < size; x++) line += " ▀▄█"[pixel(x, y) + 2 * pixel(x, y + 1)];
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
  sameBrowser?: boolean;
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
  // This wizard only runs in direct installations. Store billing belongs to the hosted Shopify app.
  if (info.billing_manage_url !== billing || (!flow.sameBrowser && !await (flow.available ?? billingAvailable)())) {
    return {info, action:"billing_page_unavailable"};
  }
  flow.show(flow.sameBrowser ? "" : billing, info.billing_state, flow.wait);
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
