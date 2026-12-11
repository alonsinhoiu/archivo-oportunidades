import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { emptyState, shareProjection, type SharedEntry, type State } from "./domain";

export const guestHash = (token: string) => createHash("sha256").update(token).digest("hex");
export const tokenValid = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token);
type Snapshot = { version: number; state: State };
type GuestResult = { entries: SharedEntry[] } | null;
export interface ArchiveStore {
  get(owner: string): Promise<State>;
  update<T>(owner: string, transaction: (state: State) => T): Promise<T>;
  guest(token: string, now?: Date): Promise<GuestResult>;
}

function published(state: State, now = new Date(0)) {
  return state.entries.map(entry => shareProjection(entry, now)).filter((e): e is SharedEntry => e !== null);
}

export class LocalStore implements ArchiveStore {
  private db: DatabaseSync;
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS archive(owner TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS publications(owner TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS guests(hash TEXT PRIMARY KEY, owner TEXT NOT NULL, expires TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS guests_owner ON guests(owner);
    `);
  }
  private state(owner: string): State {
    const row = this.db.prepare("SELECT data FROM archive WHERE owner=?").get(owner);
    return row ? JSON.parse(String(row.data)) as State : emptyState();
  }
  async get(owner: string) { return this.state(owner); }
  async update<T>(owner: string, transaction: (state: State) => T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const state = this.state(owner);
      const result = transaction(state);
      this.db.prepare("INSERT INTO archive VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data").run(owner, JSON.stringify(state));
      this.db.prepare("INSERT INTO publications VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data").run(owner, JSON.stringify(published(state)));
      this.db.prepare("DELETE FROM guests WHERE owner=?").run(owner);
      const insert = this.db.prepare("INSERT INTO guests VALUES (?,?,?)");
      for (const invite of state.invites) insert.run(invite.hash, owner, invite.expiresAt);
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  async guest(token: string, now = new Date()) {
    if (!tokenValid(token)) return null;
    const row = this.db.prepare("SELECT p.data FROM guests g JOIN publications p ON p.owner=g.owner WHERE g.hash=? AND g.expires>?")
      .get(guestHash(token), now.toISOString());
    if (!row) return null;
    const entries: SharedEntry[] = JSON.parse(String(row.data));
    return { entries: entries.filter(entry => !entry.closesAt || Date.parse(entry.closesAt) > +now) };
  }
}

function adminClient() {
  const url = process.env.AMPLIFY_BACKEND_URL;
  if (!url) throw new Error("Falta AMPLIFY_BACKEND_URL.");
  return createClient(url, { awsCredentialsProvider: fromNodeProviderChain() });
}
export class CloudStore implements ArchiveStore {
  private async snapshot(owner: string): Promise<Snapshot> {
    const { data, error } = await adminClient().rpc("archive_read", { p_owner: owner });
    if (error) throw new Error("No se pudo leer el archivo en Amplify.");
    return data as Snapshot | null ?? { version: 0, state: emptyState() };
  }
  async get(owner: string) { return (await this.snapshot(owner)).state; }
  async update<T>(owner: string, transaction: (state: State) => T) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const { state, version } = await this.snapshot(owner);
      const result = transaction(state);
      const { data, error } = await adminClient().rpc("archive_commit", {
        p_owner: owner, p_expected: version, p_state: state, p_publications: published(state),
        p_guests: state.invites.map(i => ({ digest: i.hash, expires: i.expiresAt })),
      });
      if (error) throw new Error("No se pudo guardar el archivo en Amplify.");
      if (data === true) return result;
    }
    throw new Error("Otra operación está actualizando el archivo. Vuelve a intentarlo.");
  }
  async guest(token: string, now = new Date()) {
    if (!tokenValid(token)) return null;
    const { data, error } = await adminClient().rpc("archive_guest", { p_digest: guestHash(token), p_at: now.toISOString() });
    if (error) throw new Error("No se pudo abrir la lista compartida.");
    return data as GuestResult;
  }
}

let local: LocalStore | undefined;
export const localMode = () => !process.env.AMPLIFY_BACKEND_URL && (process.env.NODE_ENV !== "production" || process.env.ARCHIVE_LOCAL === "1");
export const getStore = (): ArchiveStore => {
  if (process.env.AMPLIFY_BACKEND_URL) return new CloudStore();
  if (!localMode()) throw new Error("Configura Amplify o activa explícitamente el modo local.");
  return local ??= new LocalStore(resolve(process.env.ARCHIVE_DATA_PATH ?? ".data/archive.sqlite"));
};
