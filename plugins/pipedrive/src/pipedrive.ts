import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

const companyHost = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pipedrive\.com$/i;
const hostName = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i;
const archiveSearchLimit = 200;

export type PipedriveConfig = { company: string; apiToken: string; downloadHosts?: string[] };

function positiveId(value: unknown): number | undefined {
  if (typeof value === "string" && !/^[1-9][0-9]{0,15}$/.test(value)) return undefined;
  const id = typeof value === "string" ? Number(value) : value;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

function readId(value: unknown): number {
  const id = positiveId(value);
  if (!id) throw new Error("Invalid Pipedrive ID");
  return id;
}

async function payload(response: Response) {
  const result = object(await json(response));
  if (result.success !== true) throw new Error("Pipedrive API request failed");
  return result;
}

// A hosted upload may have a generated file_name and a distinct user-visible name.
function fileNames(file: Record<string, unknown>): string[] {
  return [file.name, file.file_name].filter((value): value is string => typeof value === "string" && !!value.trim());
}

export class Pipedrive implements Records {
  private readonly origin: string;
  private readonly downloadHosts: Set<string>;

  private readonly config: PipedriveConfig;
  private readonly send: typeof fetch;

  constructor(config: PipedriveConfig, send: typeof fetch = fetch) {
    this.config = config;
    this.send = send;
    if (!companyHost.test(config.company) || !config.apiToken || config.downloadHosts?.some((host) => !hostName.test(host))) {
      throw new Error("Invalid Pipedrive configuration");
    }
    this.origin = "https://" + config.company.toLowerCase();
    this.downloadHosts = new Set(config.downloadHosts?.map((host) => host.toLowerCase()));
  }

  id(query: URLSearchParams): number | undefined {
    if (query.has("record")) {
      if (query.has("resource") || query.has("selectedIds")) return undefined;
      return query.getAll("record").length === 1 ? positiveId(query.get("record")?.trim()) : undefined;
    }
    if (query.getAll("resource").length === 1 && query.get("resource") === "deal"
        && query.getAll("selectedIds").length === 1) return positiveId(query.get("selectedIds"));
  }

  private request(path: string, method = "GET", body?: FormData) {
    return this.send(this.origin + path, {
      method, body, redirect: "error", signal: AbortSignal.timeout(35_000),
      headers: { "x-api-token": this.config.apiToken, Accept: "application/json" },
    });
  }

  async verifyAccount() {
    const user = object((await payload(await this.request("/api/v1/users/me"))).data);
    if (!positiveId(user.id) || !positiveId(user.company_id) ||
        (user.company_domain && String(user.company_domain) + ".pipedrive.com" !== this.config.company)) {
      throw new Error("Unexpected Pipedrive account");
    }
  }

  async title(id: number | string): Promise<string> {
    const deal = object((await payload(await this.request("/api/v2/deals/" + readId(id)))).data);
    if (readId(deal.id) !== id) throw new Error("Unexpected Pipedrive deal");
    return typeof deal.title === "string" ? deal.title : String(id);
  }

  private async attachments(id: number | string, start: number, limit: number) {
    const response = await payload(await this.request(`/api/v1/deals/${readId(id)}/files?start=${start}&limit=${limit}&sort=id%20ASC`));
    const data = response.data ?? [];
    if (!Array.isArray(data)) throw new Error("Invalid Pipedrive file list");
    const files = data.map(object).flatMap((file) => {
      const fileId = positiveId(file.id);
      if (!fileId || positiveId(file.deal_id) !== id || file.active_flag === false) return [];
      if (file.remote_location && file.remote_location !== "s3") return [];
      const names = fileNames(file);
      if (!names.some((name) => /\.pdf$/i.test(name))) return [];
      return [{ id: fileId, names, size: Number(file.file_size) }];
    });
    const pagination = response.additional_data && object(response.additional_data).pagination;
    const paging = pagination ? object(pagination) : {};
    const next = paging.more_items_in_collection === true ? positiveId(paging.next_start) : undefined;
    if (paging.more_items_in_collection === true && (!next || next <= start)) throw new Error("Invalid Pipedrive file pagination");
    return { files, next };
  }

  async files(id: number | string, page: number) {
    const listed = await this.attachments(id, (page - 1) * pageSize, pageSize);
    return {
      files: listed.files.filter((file) => !(file.size > sourceLimit) && !file.names.some((name) => name.startsWith("BlockSign ")))
        .map((file) => ({ id: file.id, name: file.names[0] })),
      hasNext: listed.next !== undefined,
    };
  }

  private async readPdf(id: number, limit: number): Promise<Buffer> {
    let url = new URL("/api/v1/files/" + id + "/download", this.origin);
    const signal = AbortSignal.timeout(35_000);
    for (let hop = 0; hop <= 3; hop++) {
      const response = await this.send(url, {
        redirect: "manual", signal, headers: hop === 0 ? { "x-api-token": this.config.apiToken } : {},
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) return pdf(await bytes(response, limit), limit);
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Missing Pipedrive download redirect");
      url = new URL(location, url);
      if (url.protocol !== "https:" || url.port || url.username || url.password || !this.downloadHosts.has(url.hostname)) {
        throw new Error("Pipedrive download redirected to an unconfigured host");
      }
    }
    throw new Error("Too many Pipedrive download redirects");
  }

  async source(id: number | string, fileId: string, page: number) {
    const file = (await this.files(id, page)).files.find((item) => item.id === positiveId(fileId));
    if (!file) throw new Error("File not available on Pipedrive deal");
    return { file, pdf: await this.readPdf(file.id, sourceLimit) };
  }

  async archive(id: number | string, name: string, content: Buffer): Promise<void> {
    const body = new FormData();
    body.set("deal_id", String(readId(id)));
    body.set("file", new Blob([new Uint8Array(content)], { type: "application/pdf" }), name);
    const saved = object((await payload(await this.request("/api/v1/files", "POST", body))).data);
    if (!positiveId(saved.id) || positiveId(saved.deal_id) !== id || !fileNames(saved).includes(name)) throw new Error("Unconfirmed Pipedrive attachment");
  }

  async findArchive(id: number | string, name: string, hash: string): Promise<boolean> {
    let start = 0;
    for (let page = 0; page < archiveSearchLimit; page++) {
      const { files, next } = await this.attachments(id, start, 100);
      for (const file of files) {
        if (file.names.includes(name) && sha256(await this.readPdf(file.id, archiveLimit)) === hash) return true;
      }
      if (next === undefined) return false;
      start = next;
    }
    throw new Error("Pipedrive attachment search limit reached");
  }
}
