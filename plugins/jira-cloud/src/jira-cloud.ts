import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "../../../packages/typescript/src/blocksign.ts";
import { archiveLimit, bytes, json, object, pageSize, pdf, sourceLimit } from "../../../packages/typescript/src/record-api.ts";
import type { Records } from "../../../packages/typescript/src/record-app.ts";

export const root = "/jira-cloud";

export type JiraCloudConfig = {
  baseUrl: string; email: string; apiToken: string; accountId: string; projectKey: string;
};

type JiraAttachment = {
  id: string; name: string; size: number; mime: string; created: string; revision: string;
};
type JiraIssue = { id: string; key: string; summary: string; attachments: JiraAttachment[] };

function safeText(value: unknown, maximum: number): string {
  return typeof value === "string" && value.trim() && value.length <= maximum ? value.trim() : "";
}

function safeId(value: unknown, label: string): string {
  const result = safeText(String(value ?? ""), 64);
  if (!/^[1-9][0-9]{0,19}$/.test(result)) throw new Error("Invalid Jira " + label);
  return result;
}

function safeFilename(value: unknown): string {
  const result = safeText(value, 255);
  if (!result || /[\x00-\x1f\\/]/u.test(result)) throw new Error("Invalid Jira file name");
  return result;
}

function safeTimestamp(value: unknown): string {
  const result = safeText(value, 64);
  if (!result || !Number.isFinite(Date.parse(result))) throw new Error("Invalid Jira timestamp");
  return result;
}

export class JiraCloud implements Records {
  private readonly base: URL;
  private readonly api: URL;
  private readonly authorization: string;
  private readonly accountId: string;
  private readonly projectKey: string;
  private readonly send: typeof fetch;

  constructor(config: JiraCloudConfig, send: typeof fetch = fetch) {
    const base = new URL(config.baseUrl);
    const email = safeText(config.email, 254);
    const token = safeText(config.apiToken, 1024);
    const accountId = safeText(config.accountId, 128);
    const projectKey = safeText(config.projectKey, 10).toUpperCase();
    if (base.protocol !== "https:" || !/^[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/i.test(base.hostname)
        || base.port || base.pathname !== "/" || base.search || base.hash || base.username || base.password
        || !/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(email)
        || !token || /[\r\n]/.test(token) || !/^[A-Za-z0-9:_-]{1,128}$/.test(accountId)
        || !/^[A-Z][A-Z0-9_]{1,9}$/.test(projectKey)) {
      throw new Error("Invalid Jira Cloud configuration");
    }
    this.base = base;
    this.api = new URL("rest/api/3/", base);
    this.authorization = "Basic " + Buffer.from(email + ":" + token).toString("base64");
    this.accountId = accountId;
    this.projectKey = projectKey;
    this.send = send;
  }

  private target(path: string): URL {
    const result = new URL(path, this.api);
    if (result.origin !== this.base.origin || !result.pathname.startsWith(this.api.pathname)
        || result.username || result.password || result.hash) throw new Error("Unsafe Jira Cloud API link");
    return result;
  }

  private async request(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", this.authorization);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    let response = await this.send(this.target(path), {
      ...init, headers, redirect: "error", signal: AbortSignal.timeout(35_000),
    });
    const method = init.method ?? "GET";
    const seconds = Number(response.headers.get("retry-after"));
    if (retry && method === "GET" && [429, 503].includes(response.status)
        && Number.isFinite(seconds) && seconds >= 0 && seconds <= 10) {
      await response.body?.cancel();
      await sleep(seconds * 1000);
      response = await this.request(path, init, false);
    }
    return response;
  }

  async verify(): Promise<string> {
    const user = object(await json(await this.request("myself")));
    const accountId = safeText(user.accountId, 128);
    if (accountId !== this.accountId || user.active !== true) {
      throw new Error("Jira Cloud account is not the configured active account");
    }
    return safeText(user.displayName, 255) || accountId;
  }

  id(query: URLSearchParams): string | undefined {
    const values = query.getAll("record");
    if (!values.length) return;
    if (values.length !== 1) throw new Error("Invalid Jira issue key");
    const result = values[0].trim().toUpperCase();
    if (!new RegExp("^" + this.projectKey + "-[1-9][0-9]{0,14}$").test(result)) {
      throw new Error("Invalid Jira issue key");
    }
    return result;
  }

  private attachment(value: unknown, issueId: string): JiraAttachment {
    const row = object(value);
    const id = safeId(row.id, "attachment ID");
    const name = safeFilename(row.filename);
    const size = Number(row.size);
    const mime = safeText(row.mimeType, 128).toLowerCase();
    const created = safeTimestamp(row.created);
    if (!Number.isSafeInteger(size) || size < 1 || size > 2_147_483_647 || !mime) {
      throw new Error("Invalid Jira attachment");
    }
    return {
      id, name, size, mime, created,
      revision: sha256(Buffer.from(JSON.stringify([issueId, id, name, size, mime, created]))),
    };
  }

  private issue(value: unknown, expectedKey: string): JiraIssue {
    const row = object(value);
    const id = safeId(row.id, "issue ID");
    const key = safeText(row.key, 64).toUpperCase();
    const fields = object(row.fields);
    const project = object(fields.project);
    const summary = safeText(fields.summary, 255);
    if (key !== expectedKey || safeText(project.key, 10).toUpperCase() !== this.projectKey || !summary
        || !Array.isArray(fields.attachment) || fields.attachment.length > 100) {
      throw new Error("Invalid or unscoped Jira issue");
    }
    return { id, key, summary, attachments: fields.attachment.map((entry) => this.attachment(entry, id)) };
  }

  private async current(key: string): Promise<JiraIssue> {
    const expected = this.id(new URLSearchParams({ record: key }));
    if (!expected) throw new Error("Missing Jira issue key");
    const fields = encodeURIComponent("summary,project,attachment");
    return this.issue(await json(await this.request(`issue/${encodeURIComponent(expected)}?fields=${fields}`)), expected);
  }

  async title(id: string | number): Promise<string> {
    const issue = await this.current(String(id));
    return `${issue.key} ${issue.summary}`;
  }

  async files(id: string | number, page: number) {
    if (!Number.isSafeInteger(page) || page < 1 || page > 5) throw new Error("Invalid Jira attachment page");
    const issue = await this.current(String(id));
    const files = issue.attachments.filter((entry) => entry.mime === "application/pdf" && entry.size <= sourceLimit);
    const start = (page - 1) * pageSize;
    return {
      files: files.slice(start, start + pageSize).map((entry) => ({ id: entry.revision, name: entry.name })),
      hasNext: start + pageSize < files.length,
    };
  }

  private async download(id: string, limit: number): Promise<Buffer> {
    const response = await this.request(`attachment/content/${safeId(id, "attachment ID")}?redirect=false`, {
      headers: { Accept: "application/pdf" },
    });
    if (!/^application\/pdf(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
      await response.body?.cancel();
      throw new Error("Jira Cloud did not return a PDF");
    }
    return pdf(await bytes(response, limit), limit);
  }

  async source(id: string | number, selected: string, page: number) {
    const issue = await this.current(String(id));
    if (!Number.isSafeInteger(page) || page < 1 || page > 5) throw new Error("Invalid Jira attachment page");
    const start = (page - 1) * pageSize;
    const visible = issue.attachments.filter((entry) => entry.mime === "application/pdf" && entry.size <= sourceLimit)
      .slice(start, start + pageSize);
    const attachment = visible.find((entry) => entry.revision === selected);
    if (!attachment) throw new Error("Jira attachment changed");
    const content = await this.download(attachment.id, sourceLimit);
    if (content.length !== attachment.size) throw new Error("Jira attachment size mismatch");
    const after = await this.current(issue.key);
    if (!after.attachments.some((entry) => entry.revision === selected)) {
      throw new Error("Jira attachment changed during download");
    }
    return { file: { id: selected, name: attachment.name }, pdf: content };
  }

  async archive(id: string | number, name: string, content: Buffer): Promise<string> {
    const issue = await this.current(String(id));
    const safeName = safeFilename(name);
    const confirmed = pdf(content, archiveLimit);
    const body = new FormData();
    body.append("file", new Blob([new Uint8Array(confirmed)], { type: "application/pdf" }), safeName);
    const response = await this.request(`issue/${encodeURIComponent(issue.key)}/attachments`, {
      method: "POST", headers: { "X-Atlassian-Token": "no-check" }, body,
    });
    const value = await json(response);
    if (response.status !== 200 || !Array.isArray(value) || value.length !== 1) {
      throw new Error("Unconfirmed Jira attachment");
    }
    const saved = this.attachment(value[0], issue.id);
    if (saved.name !== safeName || saved.size !== confirmed.length || saved.mime !== "application/pdf") {
      throw new Error("Unconfirmed Jira attachment");
    }
    const after = await this.current(issue.key);
    if (!after.attachments.some((entry) => entry.id === saved.id && entry.name === safeName)) {
      throw new Error("Jira attachment is not assigned to the source issue");
    }
    return saved.id;
  }

  async findArchive(id: string | number, name: string, hash: string, knownId?: string): Promise<boolean> {
    const issue = await this.current(String(id));
    const safeName = safeFilename(name);
    const matches = issue.attachments.filter((entry) => entry.name === safeName && entry.mime === "application/pdf");
    if (matches.length !== 1 || knownId && matches[0].id !== safeId(knownId, "attachment ID")) return false;
    const content = await this.download(matches[0].id, archiveLimit);
    return content.length === matches[0].size && sha256(content) === hash;
  }
}
