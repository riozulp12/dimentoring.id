/**
 * "Rekap Ambassador" (Admin): akses, pemetaan yang dikirim ke browser, dan fungsi agregasi SQL
 * (db/rekap_ambassador.sql). Data uji dibuat sendiri di berkas DRY-RUN.
 *
 * Jalankan: PGLITE_DIR=<folder> npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { ADA_PGLITE, buatDbSkema, jalankanPatch } from "./helpers/pgliteSkema";
import { izinkanSesiUji } from "./helpers/sesiUji";
import { createSessionToken, SESSION_COOKIE_NAME, type SessionRole } from "@/lib/auth/session";
import { supabaseServer } from "@/lib/supabase/server";
import { isPathTrackable } from "@/lib/analytics/metaPixel";
import { parseFilterRekap } from "@/lib/shared/rekapAmbassador";
import { GET } from "@/app/api/admin/rekap-ambassador/route";

const PATCH = "db/rekap_ambassador";
const DRY = "db/test_rekap_ambassador_DRYRUN.sql";
const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const BEKAS_ADMIN = "aaaaaaaa-0000-4000-8000-000000000004";
const PENGAJAK = "aaaaaaaa-0000-4000-8000-000000000009";

const panggilan: { fn: string; args: Record<string, unknown> }[] = [];
const MENTAH: Record<string, unknown> = {
  rekap_ambassador: {
    total: 1,
    ringkasan: { pengajak: 1, pendaftar: 1, pembeli: 0, poin_pending: "0", poin_aktif: "0", poin_dicairkan: 0 },
    baris: [{ id: PENGAJAK, nama: "Pengajak", kode: "K1", klik: 2, pendaftar: 1, poin_pending: "150.00" }],
  },
  rekap_ambassador_diajak: [
    { id: "r1", nama: "Budi Santoso", nama_panggilan: null, status: "terdaftar", email: "budi@example.invalid", no_wa: "0812", referee_ip_hash: "x" },
  ],
};

before(() => {
  izinkanSesiUji(supabaseServer);
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (tabel: string) => {
      const saring: Record<string, unknown> = {};
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => ((saring[k] = v), q),
        maybeSingle: async () => ({
          data: tabel === "user_roles" && saring.user_id === ADMIN ? { status: "active", role_type: "admin" } : null,
          error: null,
        }),
        then: (ok: (v: unknown) => unknown) =>
          ok({ data: tabel === "user_roles" && saring.user_id === ADMIN ? [{ status: "active", role_type: "admin" }] : [], count: saring.user_id === ADMIN ? 1 : 0, error: null }),
      };
      return q;
    },
    rpc: async (fn: string, args: Record<string, unknown>) => (panggilan.push({ fn, args }), { data: MENTAH[fn], error: null }),
  });
});

function minta(query: string, role?: SessionRole, userId = ADMIN) {
  const headers: Record<string, string> = {};
  if (role) headers.cookie = `${SESSION_COOKIE_NAME}=${createSessionToken({ userId, role })}`;
  return GET(new NextRequest(`http://localhost/api/admin/rekap-ambassador${query}`, { headers }));
}

describe("rekap ambassador: akses", () => {
  it("tanpa login 401; siswa, mentor, dan admin nonaktif 403; database tidak dipanggil", async () => {
    assert.equal((await minta("")).status, 401);
    for (const q of ["", `?pengajak=${PENGAJAK}`]) {
      assert.equal((await minta(q, "student")).status, 403);
      assert.equal((await minta(q, "mentor")).status, 403);
      assert.equal((await minta(q, "admin", BEKAS_ADMIN)).status, 403);
    }
    assert.equal(panggilan.length, 0);
  });

  it("admin: filter diteruskan, halaman 25 baris", async () => {
    const res = await minta("?dari=2026-12-01&sampai=2026-13-40&cari=%20bud%20&halaman=3", "admin");
    assert.equal(res.status, 200);
    assert.deepEqual(panggilan.at(-1), {
      fn: "rekap_ambassador",
      args: { p_dari: "2026-12-01", p_sampai: null, p_cari: "bud", p_limit: 25, p_offset: 50 },
    });
    assert.equal((await res.json()).baris[0].poinPending, 150);
  });

  it("daftar yang diajak: nama disamarkan, tanpa email, nomor WA, atau hash", async () => {
    const teks = await (await minta(`?pengajak=${PENGAJAK}`, "admin")).text();
    assert.equal(JSON.parse(teks).diajak[0].nama, "B***");
    assert.doesNotMatch(teks, /Santoso|example\.invalid|0812|hash|email|no_wa/);
    assert.equal((await minta("?pengajak=bukan-id", "admin")).status, 400);
  });

  it("filter rusak diabaikan; halaman tidak dilacak Pixel dan hanya ada di menu admin", () => {
    assert.deepEqual(parseFilterRekap(new URLSearchParams("dari=2026-02-30&halaman=-1")), { dari: null, sampai: null, cari: null, halaman: 1 });
    assert.equal(isPathTrackable("/rekap-ambassador"), false);
    assert.equal(baca("components/dashboard/sidebarMenuConfig.ts").match(/\/rekap-ambassador/g)?.length, 1);
  });
});

describe("rekap ambassador: SQL", () => {
  const fungsi = (sql: string, nama: string) => new RegExp(String.raw`CREATE OR REPLACE FUNCTION ${nama}\([\s\S]*?\n\$\$;\n`).exec(sql)?.[0];

  it("schema.sql dan DRY-RUN memuat fungsi yang sama persis; migrasi dan rollback tidak mengubah data", () => {
    for (const nama of ["rekap_ambassador", "rekap_ambassador_diajak"]) {
      const dariPatch = fungsi(baca(`${PATCH}.sql`), nama);
      assert.ok(dariPatch, nama);
      assert.equal(fungsi(baca("db/schema.sql"), nama), dariPatch);
      assert.equal(fungsi(baca(DRY), nama), dariPatch);
      assert.doesNotMatch(dariPatch, /\b(INSERT|UPDATE|DELETE)\b/);
    }
    for (const f of [`${PATCH}.sql`, `${PATCH}_rollback.sql`]) assert.match(baca(f), /^ROLLBACK;/m, f);
  });

  it("DRY-RUN lulus, tidak meninggalkan data; migrasi idempotent dan bisa dibatalkan", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, async () => {
    const db = await buatDbSkema();
    const jumlah = async () => (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM users")).rows[0].n;
    const sebelum = await jumlah();
    await db.exec(baca(DRY));
    assert.equal(await jumlah(), sebelum);
    await jalankanPatch(db, `${PATCH}.sql`);
    await jalankanPatch(db, `${PATCH}.sql`);
    await db.exec(baca(`${PATCH}_verify.sql`));
    await jalankanPatch(db, `${PATCH}_rollback.sql`);
    await db.close();
  });
});
