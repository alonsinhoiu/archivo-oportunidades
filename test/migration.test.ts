import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("PostgreSQL: CAS, aislamiento, revocación y expiración de la lista compartida", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth."user"(id text primary key);
      insert into auth."user" values ('owner'),('other');
    `);
    await pg.exec(readFileSync(new URL("../migrations/20261211000000_archive.sql", import.meta.url), "utf8"));
    const token = "a".repeat(64);
    const future = "2027-03-01T00:00:00Z";
    const past = "2026-12-09T00:00:00Z";
    await pg.exec("set role service_role");
    const args = ["owner", 0, JSON.stringify({ note: "privada" }), JSON.stringify([{ title: "Publicada", closesAt: future }, { title: "Expirada", closesAt: past }]), JSON.stringify([{ digest: token, expires: future }])];
    const commit = "select archive_commit($1,$2,$3,$4,$5) as ok";
    assert.equal((await pg.query<{ ok: boolean }>(commit, args)).rows[0].ok, true);
    assert.equal((await pg.query<{ ok: boolean }>(commit, args)).rows[0].ok, false);
    assert.equal((await pg.query<{ read: unknown }>("select archive_read('other') as read")).rows[0].read, null);
    const shared = await pg.query<{ value: { entries: { title: string }[] } }>("select archive_guest($1,$2) as value", [token, "2026-12-10T20:00:00Z"]);
    assert.deepEqual(shared.rows[0].value.entries.map(x => x.title), ["Publicada"]);
    const revoked = await pg.query<{ ok: boolean }>(commit, ["owner", 1, args[2], args[3], "[]"]);
    assert.equal(revoked.rows[0].ok, true);
    assert.equal((await pg.query<{ value: unknown }>("select archive_guest($1,$2) as value", [token, past])).rows[0].value, null);
    for (const role of ["authenticated", "anon"]) {
      await pg.exec("reset role; set role " + role);
      await assert.rejects(() => pg.query("select archive_read('owner')"), /permission denied/);
      await assert.rejects(() => pg.query("select * from archive_private.archive"), /permission denied/);
      await assert.rejects(() => pg.query("select archive_guest($1,$2)", [token, past]), /permission denied/);
    }
  } finally { await pg.close(); }
});
