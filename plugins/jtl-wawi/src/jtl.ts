import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

const cloudBase = "https://api.jtl-cloud.com/erp/v2/";
const tokenEndpoint = "https://id.jtl-cloud.com/oauth/v2/token";
const generated = { id: "generate", name: "Auftrags-PDF aus JTL-Wawi erzeugen" };

type Local = { base: string; apiKey: string; appId: string; appVersion: string; challenge: string; resource?: "salesOrders" | "sales-orders" };
type Cloud = { tenant: string; clientId: string; clientSecret: string; appId: string; appVersion: string };
export type JtlConfig = (Local | Cloud) & { formId?: string; company?: string };

function uuid(value: unknown): string | undefined {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value) ? value.toLowerCase() : undefined;
}

function orderId(value: unknown): string {
  const id = uuid(value);
  if (!id) throw new Error("Invalid Wawi ID");
  return id;
}

function credentials(config: Cloud, send: typeof fetch) {
  let token: { value: string; until: number } | undefined;
  let refreshing: Promise<string> | undefined;
  return async () => {
    if (token && Date.now() < token.until) return token.value;
    refreshing ??= (async () => {
      const result = await json(await send(tokenEndpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
        headers: {
          Authorization: "Basic " + Buffer.from(config.clientId + ":" + config.clientSecret).toString("base64"),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ grant_type: "client_credentials", scope: "openid" }),
      }));
      const { access_token: value, expires_in: expires } = object(result);
      if (typeof value !== "string" || !value || typeof expires !== "number" || !Number.isFinite(expires) || expires <= 0) {
        throw new Error("Invalid Wawi access token");
      }
      token = { value, until: Date.now() + Math.max(0, expires - 60) * 1000 };
      return value;
    })().finally(() => { refreshing = undefined; });
    return refreshing;
  };
}

export class Jtl implements Records {
  private readonly base: URL;
  private readonly resource: string;
  private readonly auth: () => Promise<Record<string, string>>;

  private readonly config: JtlConfig;
  private readonly send: typeof fetch;

  constructor(config: JtlConfig, send: typeof fetch = fetch) {
    this.config = config;
    this.send = send;
    if ("tenant" in config) {
      this.base = new URL(cloudBase);
      this.resource = "salesOrders";
      if (!config.clientId || !config.clientSecret || !config.appId || !config.appVersion || !uuid(config.tenant)) {
        throw new Error("Invalid JTL Cloud credentials");
      }
      const token = credentials(config, send);
      this.auth = async () => ({
        Authorization: "Bearer " + await token(), "x-appid": config.appId,
        "x-appversion": config.appVersion, "x-tenant-id": config.tenant,
      });
    } else {
      this.base = new URL(config.base);
      this.resource = config.resource ?? "salesOrders";
      if (this.base.username || this.base.password || this.base.search || this.base.hash || !this.base.pathname.endsWith("/")
          || (this.base.protocol !== "https:" && !(this.base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(this.base.hostname)))
          || !config.apiKey || !config.appId || !config.appVersion || !config.challenge || config.challenge.length > 30) {
        throw new Error("Invalid local Wawi API configuration");
      }
      this.auth = async () => ({
        Authorization: "Wawi " + config.apiKey, "api-version": "2.0", "x-appid": config.appId,
        "x-appversion": config.appVersion, "x-challengecode": config.challenge,
      });
    }
    if (config.formId) orderId(config.formId);
    if (config.company && !uuid(config.company) && !/^[1-9][0-9]{0,9}$/.test(config.company)) throw new Error("Invalid Wawi company ID");
  }

  id(query: URLSearchParams): string | undefined {
    const records = query.getAll("record");
    return records.length === 1 ? uuid(records[0].trim()) : undefined;
  }

  private async request(id: number | string, suffix = "", method = "GET", body?: string): Promise<Response> {
    return this.send(new URL(this.resource + "/" + orderId(id) + suffix, this.base), {
      method, body, redirect: "error", signal: AbortSignal.timeout(35_000),
      headers: {
        ...await this.auth(),
        ...(this.config.company ? { "x-companyid": this.config.company } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        Accept: "application/json, application/pdf",
      },
    });
  }

  async title(id: number | string): Promise<string> {
    const order = object(await json(await this.request(id)));
    if (orderId(order.id) !== id) throw new Error("Unexpected Wawi order");
    return typeof order.salesOrderNumber === "string" ? order.salesOrderNumber : String(id);
  }

  private async attachments(id: number | string) {
    const data = await json(await this.request(id, "/files"));
    if (!Array.isArray(data)) throw new Error("Invalid Wawi file list");
    return data.map(object).filter((file) => uuid(file.salesOrderId) === id && uuid(file.id)
      && typeof file.fileName === "string" && /\.pdf$/i.test(file.fileName))
      .map((file) => ({ id: orderId(file.id), name: String(file.fileName), size: Number(file.size) }));
  }

  async files(id: number | string, page: number) {
    const all = (await this.attachments(id)).filter((file) => !(file.size > sourceLimit) && !file.name.startsWith("BlockSign "));
    const list = [generated, ...all];
    return { files: list.slice((page - 1) * pageSize, page * pageSize), hasNext: list.length > page * pageSize };
  }

  private async readPdf(response: Response, limit: number): Promise<Buffer> {
    if (/^application\/(?:pdf|octet-stream)(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
      return pdf(await bytes(response, limit), limit);
    }
    const value: unknown = JSON.parse((await bytes(response, Math.ceil(limit / 3) * 4 + 128)).toString("utf8"));
    if (typeof value !== "string" || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
      throw new Error("Invalid Wawi PDF encoding");
    }
    return pdf(Buffer.from(value, "base64"), limit);
  }

  async source(id: number | string, fileId: string, page: number) {
    const file = (await this.files(id, page)).files.find((item) => item.id === fileId);
    if (!file) throw new Error("File not available on Wawi order");
    if (file.id === generated.id) {
      const query = this.config.formId ? "?" + new URLSearchParams({ formId: this.config.formId }) : "";
      const content = await this.readPdf(await this.request(id, "/output/pdf" + query, "POST"), sourceLimit);
      return { file: { ...file, name: "Auftrags-PDF " + await this.title(id) + ".pdf" }, pdf: content };
    }
    return { file, pdf: await this.readPdf(await this.request(id, "/files/" + file.id), sourceLimit) };
  }

  async archive(id: number | string, name: string, content: Buffer): Promise<void> {
    const result = object(await json(await this.request(id, "/files", "POST", JSON.stringify({
      fileData: content.toString("base64"), fileDataType: "application/pdf", fileName: name,
    }))));
    if (uuid(result.salesOrderId) !== id || !uuid(result.id) || result.fileName !== name) throw new Error("Unconfirmed Wawi attachment");
  }

  async findArchive(id: number | string, name: string, hash: string): Promise<boolean> {
    const files = await this.attachments(id);
    for (const file of files) {
      if (file.name !== name) continue;
      const content = await this.readPdf(await this.request(id, "/files/" + file.id), archiveLimit);
      if (sha256(content) === hash) return true;
    }
    return false;
  }
}
