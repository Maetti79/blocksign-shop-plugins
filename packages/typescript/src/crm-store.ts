import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Document } from "./blocksign.ts";

export type RecordScope = { module: string; recordId: number | string };
export type FileEntry = { id: number | string; name: string };
type Credentials = { token: string; secret: string };

export type Job = {
  id: string;
  source: FileEntry;
  email: string;
  document: Document;
  stopped?: boolean;
  activityId?: number;
  archive?: "creating" | "attaching" | "done";
  archiveFileId?: string;
  archiveHash?: string;
};

export class Store {
  private readonly db: DatabaseSync;
  private readonly key: Buffer;
  private readonly customer: string;

  constructor(directory: string, key: Buffer, customer: string, filename = "onoffice.sqlite") {
    mkdirSync(directory, { mode: 0o700, recursive: true });
    const path = join(directory, filename);
    this.db = new DatabaseSync(path);
    chmodSync(path, 0o600);
    this.key = key;
    this.customer = customer;
    try {
      this.db.exec(`
        PRAGMA busy_timeout = 0;
        PRAGMA locking_mode = EXCLUSIVE;
        BEGIN EXCLUSIVE;
        CREATE TABLE IF NOT EXISTS credentials (customer TEXT PRIMARY KEY, payload BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS jobs (
          id TEXT PRIMARY KEY, owner TEXT NOT NULL, module TEXT NOT NULL, record_id INTEGER NOT NULL,
          payload BLOB NOT NULL, original BLOB
        );
        CREATE INDEX IF NOT EXISTS jobs_scope ON jobs (owner, module, record_id);
      `);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  private seal(bytes: Buffer, purpose: string): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(this.customer + ":" + purpose));
    const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
  }

  private open(box: Uint8Array, purpose: string): Buffer {
    const decipher = createDecipheriv("aes-256-gcm", this.key, box.subarray(0, 12));
    decipher.setAAD(Buffer.from(this.customer + ":" + purpose));
    decipher.setAuthTag(box.subarray(12, 28));
    return Buffer.concat([decipher.update(box.subarray(28)), decipher.final()]);
  }

  session<T>(value: T): string {
    return this.seal(Buffer.from(JSON.stringify(value)), "session").toString("base64url");
  }

  readSession<T>(token: string): T {
    return JSON.parse(this.open(Buffer.from(token, "base64url"), "session").toString());
  }

  credentials(): Credentials | undefined {
    const row = this.db.prepare("SELECT payload FROM credentials WHERE customer = ?").get(this.customer);
    return row && JSON.parse(this.open(row.payload as Uint8Array, "credentials").toString());
  }

  activate(value: Credentials): void {
    this.db.prepare("INSERT OR REPLACE INTO credentials VALUES (?, ?)").run(
      this.customer, this.seal(Buffer.from(JSON.stringify(value)), "credentials"),
    );
  }

  private jobKey(id: string, owner: string, scope: RecordScope): string {
    return ["job", id, owner, scope.module, scope.recordId].join(":");
  }

  insert(job: Job, owner: string, scope: RecordScope, pdf: Buffer): void {
    const key = this.jobKey(job.id, owner, scope);
    this.db.prepare("INSERT OR IGNORE INTO jobs VALUES (?, ?, ?, ?, ?, ?)").run(
      job.id, owner, scope.module, scope.recordId,
      this.seal(Buffer.from(JSON.stringify(job)), key), this.seal(pdf, key + ":pdf"),
    );
  }

  list(owner: string, scope: RecordScope, offset: number): Job[] {
    const rows = this.db.prepare(`
      SELECT id, payload FROM jobs WHERE owner = ? AND module = ? AND record_id = ?
      ORDER BY rowid DESC LIMIT 20 OFFSET ?
    `).all(owner, scope.module, scope.recordId, offset);
    return rows.map(({ id, payload }) => JSON.parse(this.open(payload as Uint8Array, this.jobKey(String(id), owner, scope)).toString()));
  }

  get(id: string, owner: string, scope: RecordScope): Job | undefined {
    const row = this.db.prepare("SELECT payload FROM jobs WHERE id = ? AND owner = ? AND module = ? AND record_id = ?")
      .get(id, owner, scope.module, scope.recordId);
    return row && JSON.parse(this.open(row.payload as Uint8Array, this.jobKey(id, owner, scope)).toString());
  }

  original(id: string, owner: string, scope: RecordScope): Buffer {
    const row = this.db.prepare("SELECT original FROM jobs WHERE id = ? AND owner = ? AND module = ? AND record_id = ?")
      .get(id, owner, scope.module, scope.recordId);
    if (!row?.original) throw new Error("Missing source PDF");
    return this.open(row.original as Uint8Array, this.jobKey(id, owner, scope) + ":pdf");
  }

  save(job: Job, owner: string, scope: RecordScope): void {
    this.db.prepare(`
      UPDATE jobs SET payload = ?, original = CASE WHEN ? THEN NULL ELSE original END
      WHERE id = ? AND owner = ? AND module = ? AND record_id = ?
    `).run(
      this.seal(Buffer.from(JSON.stringify(job)), this.jobKey(job.id, owner, scope)), Number(Boolean(job.document.documentId)),
      job.id, owner, scope.module, scope.recordId,
    );
  }
}
