"use strict";

const { randomBytes } = require("node:crypto");

const JSON_LIMIT = 1024 * 1024;
const PDF_LIMIT = 16 * 1024 * 1024;

class BlockSignResponseError extends Error {
  constructor(status) {
    super(`BlockSign API request failed (${status}).`);
    this.name = "BlockSignResponseError";
    this.status = status;
  }
}

function assertApiKey(apiKey) {
  if (typeof apiKey !== "string" || !apiKey.trim() || /[\r\n]/.test(apiKey)) {
    throw new Error("A BlockSign API key is required.");
  }
  return apiKey.trim();
}

async function readLimited(response, limit) {
  const declared = Number(response.headers && response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    await response.body?.cancel();
    throw new Error("BlockSign response exceeds the size limit.");
  }
  const chunks = [];
  let bytes = 0;
  if (response.body) {
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > limit) {
          await reader.cancel();
          throw new Error("BlockSign response exceeds the size limit.");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  return Buffer.concat(chunks);
}

function createClient(apiKey, options = {}) {
  const token = typeof apiKey === "function" ? apiKey : assertApiKey(apiKey);
  const fetchImpl = options.fetch || globalThis.fetch;
  if (typeof fetchImpl !== "function") throw new Error("This package requires Node.js fetch support.");
  const baseUrl = options.baseUrl || "https://blocksign.io";
  if (baseUrl !== "https://blocksign.io" && !options.allowTestBaseUrl) {
    throw new Error("The BlockSign API origin is fixed for production use.");
  }

  return async function request(method, path, requestType = "application/json", body, responseType = "application/json") {
    if (!path.startsWith("/api/")) throw new Error("Invalid BlockSign API path.");
    const response = await fetchImpl(baseUrl + path, {
      method,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(25_000),
      headers: {
        Authorization: `Bearer ${typeof token === "function" ? await token(method, path) : token}`,
        "Content-Type": requestType,
        Accept: responseType,
      },
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new BlockSignResponseError(response.status);
    }
    const data = await readLimited(response, responseType === "application/pdf" ? PDF_LIMIT : JSON_LIMIT);
    if (responseType === "application/pdf") return data;
    try {
      return JSON.parse(data.toString("utf8"));
    } catch {
      throw new Error("BlockSign returned invalid JSON.");
    }
  };
}

function multipartPdf(pdf) {
  const boundary = randomBytes(24).toString("hex");
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="agreement.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
      pdf,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  };
}

module.exports = { BlockSignResponseError, createClient, multipartPdf };
