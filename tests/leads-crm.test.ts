/**
 * CRM Leads (Analytics > Leads): logika murni, rute Admin (Supabase tiruan), dan
 * db/leads_crm.sql di Postgres memori (PGLITE_DIR=<folder> npm test).
 */
import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { ADA_PGLITE, buatDbSkema, jalankanPatch, type Pg } from "./helpers/pgliteSkema";
import {
  adaKalimatBerhenti,
  alasanTakBisaHubungi,
  geserTemplat,
  isiTemplat,
  kodeTemplatBaru,
  samarkanNoWa,
  templatAktif,
  urlWa,
  validasiTemplat,
} from "@/lib/shared/crmLead";
import { normalisasiNoWa } from "@/lib/shared/noWa";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const SISWA = "aaaaaaaa-0000-4000-8000-000000000002";
const MENTOR = "aaaaaaaa-0000-4000-8000-000000000003";
const BERHENTI = "aaaaaaaa-0000-4000-8000-000000000004";
const LEAD = "bbbbbbbb-0000-4000-8000-000000000001";

describe("logika CRM", () => {
  it("templat diisi, termasuk nama berisi '$&'; penampung asing dibiarkan", () => {
    assert.equal(
      isiTemplat("Halo {nama}, {kelas} di {tautan} {nama} {lain}", { nama: "A$&", kelas: "UTBK", tautan: "https://x.id" }),
      "Halo A$&, UTBK di https://x.id A$& {lain}",
    );
  });
  it("nomor 08xx jadi 62xx, disamarkan di tabel", () => {
    assert.equal(normalisasiNoWa("0812-3456-7890"), "6281234567890");
    assert.equal(samarkanNoWa("6281234567890"), "0812*****890");
  });
  it("URL wa.me mengodekan pesan", () => {
    const pesan = "Halo A & B?\n100% #1";
    const url = urlWa("6281234567890", pesan);
    assert.ok(url.startsWith("https://wa.me/6281234567890?text=Halo%20A%20%26%20B%3F%0A100%25%20%231"));
    assert.equal(new URL(url).searchParams.get("text"), pesan);
  });
  it("tombol Hubungi nonaktif untuk minta_berhenti, notifikasi mati, atau tanpa nomor", () => {
    const b = { status: "belum_dihubungi" as const, noWaSamar: "0812*890", notifWaMati: false };
    assert.equal(alasanTakBisaHubungi(b), null);
    assert.match(alasanTakBisaHubungi({ ...b, status: "minta_berhenti" })!, /berhenti/);
    assert.match(alasanTakBisaHubungi({ ...b, notifWaMati: true })!, /notifikasi/);
    assert.match(alasanTakBisaHubungi({ ...b, noWaSamar: null })!, /Nomor/);
  });
});

describe("aturan templat", () => {
  it("hanya {nama} {kelas} {tautan}; isi kosong atau kepanjangan ditolak", () => {
    assert.equal(validasiTemplat("A", "Halo {nama} {kelas} {tautan}"), null);
    for (const isi of ["Halo {email}", "Halo {Nama}", "Halo {nama", "Halo nama}", "{{nama}}"]) assert.match(validasiTemplat("A", isi)!, /Penampung/, isi);
    for (const isi of ["", "   ", "x".repeat(601)]) assert.match(validasiTemplat("A", isi)!, /Isi/);
    assert.equal(validasiTemplat("A", "x".repeat(600)), null);
    for (const nama of ["", "x".repeat(61)]) assert.match(validasiTemplat(nama, "isi")!, /Nama/);
  });
  it("kalimat berhenti hanya peringatan", () => {
    assert.equal(adaKalimatBerhenti("Kalau tidak mau, balas BERHENTI."), true);
    assert.equal(adaKalimatBerhenti('balas "berhenti"'), true);
    assert.equal(adaKalimatBerhenti("Halo"), false);
    assert.equal(validasiTemplat("A", "Halo"), null);
  });
  it("dropdown: nonaktif tidak muncul, urut menurut urutan; geser menomori ulang; kode tidak bentrok", () => {
    const t = (kode: string, urutan: number, aktif = true) => ({ kode, nama: kode, isi: "x", aktif, urutan });
    const daftar = [t("c", 3), t("a", 1), t("b", 2, false)];
    assert.deepEqual(templatAktif(daftar).map((x) => x.kode), ["a", "c"]);
    assert.deepEqual(geserTemplat(daftar, "c", -1).map((x) => [x.kode, x.urutan]), [["c", 2], ["b", 3]]);
    assert.deepEqual(geserTemplat(daftar, "a", -1), []);
    assert.equal(kodeTemplatBaru("Belum Bayar!", ["belum_bayar"]), "belum_bayar_2");
    assert.equal(kodeTemplatBaru("?", []), "templat");
  });
});

type Baris = Record<string, unknown>;
let tabel: Record<string, Baris[]>;
let panggilanRpc: { nama: string; arg: Baris }[];

class Kueri {
  private saringan: [string, unknown][] = [];
  constructor(private nama: string) {}
  select() { return this; }
  order() { return this; }
  eq(k: string, v: unknown) { this.saringan.push([k, v]); return this; }
  private baris() { return (tabel[this.nama] ?? []).filter((b) => this.saringan.every(([k, v]) => b[k] === v)); }
  range(a: number, b: number) { return Promise.resolve({ data: this.baris().slice(a, b + 1), error: null }); }
  maybeSingle() { return Promise.resolve({ data: this.baris()[0] ?? null, error: null }); }
  then<T>(ok: (h: { data: Baris[]; error: null }) => T) { return Promise.resolve({ data: this.baris(), error: null }).then(ok); }
}

describe("rute Admin CRM", () => {
  let leadsRoute: typeof import("@/app/api/admin/crm/leads/route");
  let templatRoute: typeof import("@/app/api/admin/crm/templat/route");
  let sesi: typeof import("@/lib/auth/session");

  before(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
    process.env.SESSION_SECRET = "test-session-secret";
    const { supabaseServer } = await import("@/lib/supabase/server");
    (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
    Object.assign(supabaseServer as unknown as Record<string, unknown>, {
      from: (nama: string) => new Kueri(nama),
      rpc: (nama: string, arg: Baris) => {
        panggilanRpc.push({ nama, arg });
        return Promise.resolve({ data: { hasil: "ok", status: "sudah_dihubungi" }, error: null });
      },
    });
    leadsRoute = await import("@/app/api/admin/crm/leads/route");
    templatRoute = await import("@/app/api/admin/crm/templat/route");
    sesi = await import("@/lib/auth/session");
  });

  beforeEach(() => {
    panggilanRpc = [];
    const user = (id: string, nama: string, no_wa: string | null) => ({ id, nama, nama_panggilan: null, no_wa, notif_wa: true, created_at: "2026-01-01T00:00:00Z" });
    tabel = {
      users: [user(SISWA, "Sari Dewi", "081234567890"), user(MENTOR, "Mentor Uji", "081111111111"), user(BERHENTI, "Budi", "081298765432")],
      user_roles: [
        { user_id: ADMIN, role_type: "admin", status: "active" },
        { user_id: SISWA, role_type: "student", status: "active" },
        { user_id: MENTOR, role_type: "mentor", status: "active" },
        { user_id: BERHENTI, role_type: "student", status: "active" },
      ],
      leads: [{ id: LEAD, no_wa: "6285500000000", nama: "Tamu", user_id: null, assessment_id: "as1", status: "baru", created_at: "2026-02-01T00:00:00Z" }],
      assessments: [{ id: "as1", user_id: null, jalur: "snbt", nilai_akhir_label: "Tinggi", created_at: "2026-02-01T00:00:00Z", input_data: { rahasia: 1 } }],
      kontak_lead: [{ user_id: BERHENTI, lead_id: null, status_kontak: "minta_berhenti", catatan: null, dihubungi_terakhir: null }],
      templat_wa: [{ kode: "belum_lengkap", nama: "Belum lengkap", isi: "Halo {nama} {tautan}", aktif: true, urutan: 1 }],
    };
  });

  const minta = (url: string, peran: "admin" | "student" | "mentor" | null, userId = ADMIN, body?: unknown) =>
    new NextRequest(`http://localhost${url}`, {
      method: body ? "POST" : "GET",
      headers: peran ? { cookie: `${sesi.SESSION_COOKIE_NAME}=${sesi.createSessionToken({ userId, role: peran })}` } : {},
      body: body ? JSON.stringify(body) : undefined,
    });

  it("tanpa login 401; siswa, mentor, dan admin nonaktif 403, tanpa rpc", async () => {
    const aksi = { kunci: `u:${SISWA}`, aksi: "hubungi", templat: "belum_lengkap" };
    for (const [peran, id, status] of [[null, ADMIN, 401], ["student", SISWA, 403], ["mentor", MENTOR, 403], ["admin", SISWA, 403]] as const) {
      for (const res of [
        await leadsRoute.GET(minta("/api/admin/crm/leads", peran, id)),
        await leadsRoute.POST(minta("/api/admin/crm/leads", peran, id, aksi)),
        await templatRoute.GET(minta("/api/admin/crm/templat", peran, id)),
        await templatRoute.POST(minta("/api/admin/crm/templat", peran, id, { kode: "x_x", nama: "x", isi: "x" })),
      ]) assert.equal(res.status, status);
    }
    assert.equal(panggilanRpc.length, 0);
  });

  it("daftar: nomor disamarkan, mentor tidak ikut, jawaban asesmen tidak terkirim, segmen menyaring", async () => {
    const teks = await (await leadsRoute.GET(minta("/api/admin/crm/leads", "admin"))).text();
    assert.ok(!teks.includes("81234567890") && !teks.includes("rahasia") && !teks.includes("Mentor Uji"));
    assert.equal(JSON.parse(teks).total, 3);
    const asesmen = await (await leadsRoute.GET(minta("/api/admin/crm/leads?segmen=asesmen", "admin"))).json();
    assert.deepEqual(asesmen.items.map((i: Baris) => [i.kunci, i.jalur, i.labelHasil]), [[`l:${LEAD}`, "SNBT", "Tinggi"]]);
  });

  it("hubungi: mencatat lewat rpc dan memberi tautan terisi; minta_berhenti ditolak", async () => {
    const res = await leadsRoute.POST(minta("/api/admin/crm/leads", "admin", ADMIN, { kunci: `u:${SISWA}`, aksi: "hubungi", templat: "belum_lengkap" }));
    const url = new URL((await res.json()).url);
    assert.equal(url.pathname, "/6281234567890");
    assert.match(url.searchParams.get("text")!, /^Halo Sari https:\/\/\S+\/lengkapi-profil$/);
    assert.deepEqual([panggilanRpc[0].arg.p_aksi, panggilanRpc[0].arg.p_user, panggilanRpc[0].arg.p_admin], ["hubungi", SISWA, ADMIN]);

    const tolak = await leadsRoute.POST(minta("/api/admin/crm/leads", "admin", ADMIN, { kunci: `u:${BERHENTI}`, aksi: "hubungi", templat: "belum_lengkap" }));
    assert.equal(tolak.status, 409);
    assert.equal(panggilanRpc.length, 1);
  });

  it("templat: server menolak yang tidak sah, menyimpan yang sah atas nama admin", async () => {
    const kirim = (isi: string, nama = "Baru") =>
      templatRoute.POST(minta("/api/admin/crm/templat", "admin", ADMIN, { kode: "baru", nama, isi, aktif: false, urutan: 4 }));
    for (const res of [await kirim("Halo {email}"), await kirim(""), await kirim("x".repeat(601)), await kirim("ok", "x".repeat(61))]) {
      assert.equal(res.status, 400);
    }
    assert.equal(panggilanRpc.length, 0);
    assert.equal((await kirim("Halo {nama}")).status, 200); // tanpa kalimat berhenti tetap diterima
    assert.deepEqual([panggilanRpc[0].arg.p_admin, panggilanRpc[0].arg.p_aktif, panggilanRpc[0].arg.p_urutan], [ADMIN, false, 4]);
  });

  it("status dan catatan tidak sah ditolak sebelum menyentuh database", async () => {
    for (const isi of [{ status: "ngawur" }, { catatan: "x".repeat(301) }, {}]) {
      const res = await leadsRoute.POST(minta("/api/admin/crm/leads", "admin", ADMIN, { kunci: `u:${SISWA}`, aksi: "ubah", ...isi }));
      assert.equal(res.status, 400);
    }
    assert.equal(panggilanRpc.length, 0);
  });
});

describe("db/leads_crm.sql", { skip: ADA_PGLITE ? false : "PGLITE_DIR belum diisi" }, () => {
  let db: Pg;
  let admin: string, siswa: string, lead: string;
  const satu = async <T = Baris>(sql: string, p?: unknown[]) => (await db.query<T>(sql, p)).rows[0];
  const ubah = async (aktor: string, aksi: string, user: string | null, l: string | null, status: string | null = null, catatan: string | null = null) =>
    (await satu<{ h: Baris }>("SELECT kontak_lead_ubah($1,$2,$3,$4,$5,$6) AS h", [aktor, aksi, user, l, status, catatan])).h;

  before(async () => {
    db = await buatDbSkema();
    await jalankanPatch(db, "db/leads_crm_rollback.sql");
    await jalankanPatch(db, "db/leads_crm.sql");
    await jalankanPatch(db, "db/leads_crm.sql"); // idempoten
    const orang = async (nama: string, wa: string, peran: string) => {
      const { id } = await satu<{ id: string }>("INSERT INTO users (nama, email, no_wa) VALUES ($1::text, $1::text || '@contoh.id', $2) RETURNING id", [nama, wa]);
      await db.query("INSERT INTO user_roles (user_id, role_type, status) VALUES ($1, $2, 'active')", [id, peran]);
      return id;
    };
    admin = await orang("adm", "081000000001", "admin");
    siswa = await orang("sis", "081234567890", "student");
    lead = (await satu<{ id: string }>(
      "INSERT INTO leads (no_wa, sumber, consent_wa, consent_versi, consent_at) VALUES ('6281234567890', 'assessment_snbp', true, 'v1', now()) RETURNING id",
    )).id;
  });

  it("verify: semua true, tiga templat", async () => {
    const { readFileSync } = await import("node:fs");
    const hasil = (await db.query<{ cek: string; hasil: string }>(readFileSync("db/leads_crm_verify.sql", "utf8"))).rows;
    assert.deepEqual(hasil.filter((r) => r.hasil !== "true").map((r) => [r.cek, r.hasil]), [["templat awal", "3"]]);
  });

  it("non-admin ditolak fungsi; anon tanpa hak; service_role tidak bisa menulis langsung", async () => {
    await assert.rejects(ubah(siswa, "hubungi", siswa, null), /crm_bukan_admin/);
    await assert.rejects(db.query("SELECT templat_wa_simpan($1,'abc','a','b',true,0)", [siswa]), /crm_bukan_admin/);
    for (const [peran, sql] of [
      ["anon", "SELECT * FROM kontak_lead"],
      ["authenticated", "SELECT * FROM templat_wa"],
      ["service_role", "INSERT INTO templat_wa (kode, nama, isi) VALUES ('zz', 'a', 'b')"],
      ["service_role", "DELETE FROM kontak_lead_log"],
    ]) {
      await db.exec(`SET ROLE ${peran}`);
      await assert.rejects(db.query(sql), /permission denied/);
      await db.exec("RESET ROLE");
    }
  });

  it("hubungi mengubah belum_dihubungi sekali; status manual tidak tertimpa; semua tercatat", async () => {
    assert.equal((await ubah(admin, "hubungi", siswa, null)).status, "sudah_dihubungi");
    assert.equal((await ubah(admin, "ubah", siswa, null, "tertarik", "minat UTBK")).status, "tertarik");
    assert.equal((await ubah(admin, "hubungi", siswa, null)).status, "tertarik");
    const log = (await db.query("SELECT aksi, status_lama, status_baru, catatan_diubah FROM kontak_lead_log ORDER BY dibuat_pada")).rows;
    assert.deepEqual(log.map((l) => Object.values(l)), [
      ["hubungi", "belum_dihubungi", "sudah_dihubungi", false],
      ["ubah", "sudah_dihubungi", "tertarik", true],
      ["hubungi", "tertarik", "tertarik", false],
    ]);
  });

  it("minta_berhenti berlaku untuk lead bernomor sama; anonimisasi mengosongkan catatan", async () => {
    await ubah(admin, "ubah", siswa, null, "minta_berhenti");
    assert.equal((await ubah(admin, "hubungi", null, lead)).hasil, "berhenti");
    await db.query("UPDATE users SET nama = 'Akun dihapus' WHERE id = $1", [siswa]);
    assert.equal((await satu("SELECT catatan FROM kontak_lead WHERE user_id = $1", [siswa])).catatan, null);
  });
});
