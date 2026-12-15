import { credentialFor } from "./connect.ts";
export const metadataLimit = 4 * 1024 * 1024;
export const sourceLimit = 10 * 1024 * 1024;
export const archiveLimit = 16 * 1024 * 1024;
export const pageSize = 20;

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid API object");
  return value as Record<string, unknown>;
}

export async function bytes(response: Response, limit: number): Promise<Buffer> {
  const size = Number(response.headers.get("content-length"));
  if (!response.ok || size > limit || !response.body) {
    await response.body?.cancel();
    throw new Error("Invalid or oversized API response");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.length;
      if (length > limit) {
        await reader.cancel();
        throw new Error("Oversized API response");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function json(response: Response): Promise<unknown> {
  return JSON.parse((await bytes(response, metadataLimit)).toString("utf8"));
}

export function pdf(content: Buffer, limit: number): Buffer {
  if (content.length > limit || !content.subarray(0, 5).equals(Buffer.from("%PDF-"))
      || !/%%EOF[\x00\x09\x0a\x0c\x0d\x20]*$/.test(content.subarray(-1024).toString("latin1"))) throw new Error("Invalid PDF");
  return content;
}

export function environment(prefix: string, env: NodeJS.ProcessEnv) {
  const url = new URL(env[prefix + "_PUBLIC_URL"] ?? "");
  const proxySecret = env[prefix + "_PROXY_SECRET"] ?? "";
  const key = Buffer.from(env[prefix + "_STORAGE_KEY"] ?? "", "base64");
  const directory = env[prefix + "_STORAGE_DIR"];
  const apiKey = credentialFor(prefix.toLowerCase().replaceAll("_", "-"), env);
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username || url.password
      || !/^[0-9a-f]{64}$/i.test(proxySecret) || key.length !== 32 || !directory || !apiKey) {
    throw new Error("Invalid BlockSign service configuration");
  }
  return { origin: url.origin, proxySecret, key, directory, apiKey };
}
