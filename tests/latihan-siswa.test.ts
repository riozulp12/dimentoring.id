/**
 * Latihan Siswa B1 — API /api/latihan/* (mulai, baca, jawab, klaim) terhadap Supabase TIRUAN.
 * Fungsi SQL (db/add_latihan_siswa.sql) ditiru di `pasangRpc`; perilaku SQL aslinya diuji oleh
 * db/test_latihan_siswa_DRYRUN.sql. Yang diuji di sini: identitas pemilik, angka kuota yang
 * dikirim server, kebocoran kunci/pembahasan, penilaian, flag, dan kepemilikan sesi.
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db, type Row } from "./_fakeSupabase";
import {
  BATAS_AKUN_BARU,
  BATAS_ANON_BARU,
  BATAS_JAWAB_KASAR_PER_JAM,
  BATAS_JAWAB_PER_JAM_BERBAYAR,
  BATAS_LAJU_LATIHAN,
  batasJawabPerJam,
  KOMPOSISI_LATIHAN,
  KUOTA_LATIHAN,
  SOAL_PER_LATIHAN,
} from "@/lib/shared/latihan/kuota";
import { createHmac } from "node:crypto";
import { createSessionToken, SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { bacaTokenAnon, buatTokenAnon, COOKIE_ANON_LATIHAN, isUuid } from "@/lib/latihan/identitas";
import { buatAlurLatihan } from "@/lib/shared/latihan/klien";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SUBTES_A = uuid(1);
const SUBTES_B = uuid(2);
const SUBTES_KOSONG = uuid(3); // kategori di luar SNBT: tidak boleh dilatih
const SUBTES_TANPA_SOAL = uuid(4); // subtes SNBT yang belum punya soal terpublikasi
const [PG, MAJEMUK, ISIAN, LAIN] = [uuid(11), uuid(12), uuid(13), uuid(14)];
const BACAAN = uuid(21);
const [M_SOAL, M_BAHAS, M_BACAAN, M_LAIN] = [uuid(31), uuid(32), uuid(33), uuid(34)];
const SISWA = uuid(41);
const MENTOR = uuid(42);
const ANON_A = uuid(51);
const ANON_B = uuid(52);

type Rute = {
  mulai: typeof import("@/app/api/latihan/mulai/route");
  baca: typeof import("@/app/api/latihan/[sesiId]/route");
  jawab: typeof import("@/app/api/latihan/[sesiId]/jawab/route");
  klaim: typeof import("@/app/api/latihan/klaim/route");
  kuota: typeof import("@/app/api/latihan/kuota/route");
};
let halaman: typeof import("@/lib/latihan/halaman");
let rute: Rute;
let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let ditandatangani: string[] = [];
let nomorSesi = 0;
/** Penghitung tiruan latihan_batas_laju (jendela waktunya diuji di DRYRUN SQL). */
let laju = new Map<string, { jumlah: number; jendela: unknown }>();

// ---- Data uji. Semua teks rahasia soal n memuat "RAHASIA-n"; "BOCOR" tidak boleh pernah keluar. ----

function bangunDb(): Db {
  const opsi = ["A", "B", "C", "D", "E"].map((label) => ({ label, teks: `opsi ${label}`, benar: "BOCOR-OPSI" }));
  const soal = (id: string, subtes: string, isi: Row): Row => ({
    id,
    subtes_id: subtes,
    status: "terpublikasi",
    stimulus_id: null,
    aturan_skor: "semua_benar",
    bobot: "1",
    ...isi,
  });
  return {
    subtes: [
      { id: SUBTES_B, nama: "Literasi", kategori: "literasi" },
      { id: SUBTES_A, nama: "Penalaran Umum", kategori: "tps" },
      { id: SUBTES_KOSONG, nama: "Kosong", kategori: "tka_elektif" },
    ],
    soal_bank: [
      soal(PG, SUBTES_A, {
        tipe: "pilihan_ganda",
        stimulus_id: BACAAN,
        redaksi: "Lihat {{g1}}.",
        konten: {
          v: 1,
          opsi,
          catatan_penulis: "BOCOR-KONTEN",
          gambar: [
            { kode: "g1", media_id: M_SOAL, alt: "gambar soal" },
            { kode: "g2", media_id: M_BAHAS, alt: "RAHASIA-1 alt pembahasan" },
          ],
        },
        kunci: { v: 1, opsi: "C", catatan: "RAHASIA-1 kunci" },
        pembahasan: "RAHASIA-1 pembahasan {{g2}}",
      }),
      soal(MAJEMUK, SUBTES_A, {
        tipe: "majemuk_kompleks",
        redaksi: "Benar atau salah?",
        konten: { v: 1, label_kolom: ["Benar", "Salah"], pernyataan: [{ id: "p1", teks: "satu" }, { id: "p2", teks: "dua" }] },
        kunci: { v: 1, per_baris: { p1: 0, p2: 1 }, catatan: "RAHASIA-2 kunci" },
        pembahasan: "RAHASIA-2 pembahasan",
      }),
      soal(ISIAN, SUBTES_A, {
        tipe: "isian",
        redaksi: "Setengah = {{r1}}, ibu kota = {{r2}}",
        konten: { v: 1, rumpang: [{ id: "r1", jenis: "angka" }, { id: "r2", jenis: "teks" }] },
        kunci: { v: 1, rumpang: { r1: { diterima: ["1/2"] }, r2: { diterima: ["RAHASIA-3 Jakarta"] } } },
        pembahasan: "RAHASIA-3 pembahasan",
      }),
      soal(LAIN, SUBTES_B, {
        tipe: "pilihan_ganda",
        redaksi: "Soal subtes lain {{g1}}",
        konten: { v: 1, opsi, gambar: [{ kode: "g1", media_id: M_LAIN, alt: "lain" }] },
        kunci: { v: 1, opsi: "A", catatan: "RAHASIA-4 kunci" },
        pembahasan: "RAHASIA-4 pembahasan",
      }),
    ],
    soal_stimulus: [
      {
        id: BACAAN,
        judul_internal: "BOCOR-JUDUL",
        konten: {
          v: 1,
          blok: [
            { jenis: "teks", teks: "Isi bacaan.", catatan_guru: "BOCOR-BLOK" },
            { jenis: "gambar", media_id: M_BACAAN, alt: "peta", path: "BOCOR-PATH" },
            { jenis: "tabel", judul: "T", kepala: ["a", { x: "BOCOR-KEPALA" }], baris: [["1", "2"]], kunci_bantu: "BOCOR-TABEL" },
            { jenis: "catatan", teks: "BOCOR-JENIS" },
          ],
        },
      },
    ],
    soal_media: [
      { id: M_SOAL, path: "soal.png", lebar: 10, tinggi: 10 },
      { id: M_BAHAS, path: "pembahasan.png", lebar: 10, tinggi: 10 },
      { id: M_BACAAN, path: "bacaan.png", lebar: 10, tinggi: 10 },
      { id: M_LAIN, path: "lain.png", lebar: 10, tinggi: 10 },
    ],
    user_roles: [
      { user_id: SISWA, role_type: "student", status: "active" },
      { user_id: MENTOR, role_type: "mentor", status: "active" },
    ],
    lead_rate_limit: [],
    latihan_sesi: [],
    latihan_jawaban: [],
  };
}

/** Tiruan ringkas db/add_latihan_siswa.sql + add_latihan_pemilihan.sql (komposisi kesulitan tidak ditiru). */
function pasangRpc() {
  const sesi = () => db.latihan_sesi;
  const milik = (s: Row, tipe: unknown, id: unknown) => s.pemilik_tipe === tipe && s.pemilik_id === id;
  const ok = (data: unknown) => ({ data, error: null });

  fake.rpcHandlers.latihan_batas_laju = (a) => {
    const lama = laju.get(a.p_kunci as string);
    const jumlah = (lama?.jumlah ?? 0) + 1;
    laju.set(a.p_kunci as string, { jumlah, jendela: a.p_jendela_detik });
    return ok(jumlah <= (a.p_batas as number));
  };
  fake.rpcHandlers.latihan_mulai = (a) => {
    const terpakai = sesi().filter(
      (s) => milik(s, a.p_pemilik_tipe, a.p_pemilik_id) || (a.p_pemilik_tipe === "anon" && s.asal_anon_id === a.p_pemilik_id),
    ).length;
    const jalan = sesi().find((s) => milik(s, a.p_pemilik_tipe, a.p_pemilik_id) && s.subtes_id === a.p_subtes_id && s.status === "berjalan");
    if (jalan) return ok({ status: "dilanjutkan", sesi_id: jalan.id, stok_menipis: false, terpakai });
    if (terpakai >= (a.p_batas_total as number)) return ok({ status: "kuota_habis", terpakai });
    // Hasil terakhir per soal milik pemilik (baris jawaban tersimpan urut waktu).
    const riwayat = new Map<unknown, unknown>();
    const punya = new Set(sesi().filter((s) => milik(s, a.p_pemilik_tipe, a.p_pemilik_id)).map((s) => s.id));
    for (const j of db.latihan_jawaban) if (punya.has(j.sesi_id)) riwayat.set(j.soal_id, j.benar);
    const kelompok = (s: Row) => (!riwayat.has(s.id) ? 0 : riwayat.get(s.id) === true ? 2 : 1);
    const soal = db.soal_bank
      .filter((s) => s.subtes_id === a.p_subtes_id && s.status === "terpublikasi")
      .sort((x, y) => kelompok(x) - kelompok(y))
      .slice(0, a.p_jumlah as number);
    const baru = soal.filter((s) => kelompok(s) === 0).length;
    if (soal.length === 0) return ok({ status: "soal_belum_tersedia", terpakai });
    const id = uuid(1000 + ++nomorSesi);
    sesi().push({ id, pemilik_tipe: a.p_pemilik_tipe, pemilik_id: a.p_pemilik_id, subtes_id: a.p_subtes_id, status: "berjalan", jumlah_soal: soal.length });
    soal.forEach((s, i) => db.latihan_jawaban.push({ sesi_id: id, soal_id: s.id, urutan: i + 1, jawaban: null, benar: null }));
    return ok({ status: "dimulai", sesi_id: id, stok_menipis: baru < (a.p_jumlah as number), terpakai: terpakai + 1 });
  };
  fake.rpcHandlers.latihan_baca_sesi = (a) => {
    const s = sesi().find((x) => x.id === a.p_sesi_id && milik(x, a.p_pemilik_tipe, a.p_pemilik_id));
    if (!s) return ok({ status: "tidak_ditemukan" });
    const jawaban = db.latihan_jawaban.filter((j) => j.sesi_id === s.id);
    const nama = db.subtes.find((t) => t.id === s.subtes_id)?.nama;
    return ok({
      status: "ok",
      sesi: { id: s.id, subtes_id: s.subtes_id, subtes_nama: nama, status: s.status, jumlah_soal: jawaban.length },
      jawaban: jawaban.map((j) => ({ soal_id: j.soal_id, urutan: j.urutan, jawaban: j.jawaban, benar: j.benar, dijawab: j.benar !== null })),
    });
  };
  fake.rpcHandlers.latihan_catat_jawaban = (a) => {
    const s = sesi().find((x) => x.id === a.p_sesi_id && milik(x, a.p_pemilik_tipe, a.p_pemilik_id));
    const baris = db.latihan_jawaban.find((j) => j.sesi_id === a.p_sesi_id && j.soal_id === a.p_soal_id);
    if (!s || !baris) return ok({ status: "tidak_ditemukan" });
    if (baris.benar !== null) return ok({ status: "sudah_dijawab" });
    Object.assign(baris, { jawaban: a.p_jawaban, benar: a.p_benar, dijawab_pada: "2026-12-01T00:00:00Z" });
    const selesai = db.latihan_jawaban.every((j) => j.sesi_id !== s.id || j.benar !== null);
    if (selesai) s.status = "selesai";
    return ok({ status: "dicatat", selesai });
  };
  fake.rpcHandlers.latihan_klaim_anon = (a) => {
    const punya = sesi().filter((s) => milik(s, "siswa", a.p_user_id)).length;
    const anon = sesi().filter((s) => milik(s, "anon", a.p_anon_id));
    const pindah = anon.slice(0, Math.max((a.p_batas_total as number) - punya, 0));
    for (const s of pindah) Object.assign(s, { pemilik_tipe: "siswa", pemilik_id: a.p_user_id, asal_anon_id: a.p_anon_id });
    return ok({ status: "diklaim", dipindahkan: pindah.length, tersisa: anon.length - pindah.length, terpakai: punya + pindah.length });
  };
}

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.defineProperty(supabaseServer, "storage", {
    configurable: true,
    value: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          ditandatangani.push(...paths);
          return { data: paths.map((path) => ({ path, signedUrl: `https://tanda.test/${path}` })), error: null };
        },
      }),
    },
  });
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  rute = {
    mulai: await import("@/app/api/latihan/mulai/route"),
    baca: await import("@/app/api/latihan/[sesiId]/route"),
    jawab: await import("@/app/api/latihan/[sesiId]/jawab/route"),
    klaim: await import("@/app/api/latihan/klaim/route"),
    kuota: await import("@/app/api/latihan/kuota/route"),
  };
  halaman = await import("@/lib/latihan/halaman");
});

beforeEach(() => {
  process.env.LATIHAN_SISWA_AKTIF = "true";
  db = bangunDb();
  fake = buatFakeSupabase(db);
  pasangRpc();
  ditandatangani = [];
  laju = new Map();
});

// ---- Pembantu permintaan ----

type Siapa = { anon?: string; sesi?: { userId: string; role: "student" | "mentor" } ; cookie?: string };

type Opsi = { kepala?: Record<string, string | null>; mentah?: string; ip?: string };

function permintaan(siapa: Siapa, body?: unknown, method = body === undefined ? "GET" : "POST", opsi: Opsi = {}) {
  const cookie = [
    siapa.anon ? `${COOKIE_ANON_LATIHAN}=${buatTokenAnon(siapa.anon)}` : "",
    siapa.sesi ? `${SESSION_COOKIE_NAME}=${createSessionToken(siapa.sesi)}` : "",
    siapa.cookie ?? "",
  ].filter(Boolean).join("; ");
  const headers = new Headers({ "x-forwarded-for": opsi.ip ?? "10.0.0.1" });
  if (method === "POST") {
    headers.set("content-type", "application/json");
    headers.set("origin", "http://localhost");
    headers.set("sec-fetch-site", "same-origin");
  }
  if (cookie) headers.set("cookie", cookie);
  for (const [nama, nilai] of Object.entries(opsi.kepala ?? {})) {
    if (nilai === null) headers.delete(nama);
    else headers.set(nama, nilai);
  }
  return new NextRequest("http://localhost/api/latihan", {
    method,
    headers,
    body: opsi.mentah ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
}
const konteks = (sesiId: string) => ({ params: Promise.resolve({ sesiId }) });
/* eslint-disable @typescript-eslint/no-explicit-any */
async function hasil(res: Response): Promise<{ status: number; body: any; teks: string; res: Response }> {
  const teks = await res.text();
  return { status: res.status, body: JSON.parse(teks), teks, res };
}
const mulai = async (siapa: Siapa, subtesId = SUBTES_A, opsi?: Opsi) =>
  hasil(await rute.mulai.POST(permintaan(siapa, { subtesId }, "POST", opsi)));
const baca = async (siapa: Siapa, sesiId: string) => hasil(await rute.baca.GET(permintaan(siapa), konteks(sesiId)));
const jawab = async (siapa: Siapa, sesiId: string, soalId: string, jawaban: unknown) =>
  hasil(await rute.jawab.POST(permintaan(siapa, { soalId, jawaban }), konteks(sesiId)));
const klaim = async (siapa: Siapa, body: unknown = {}) => hasil(await rute.klaim.POST(permintaan(siapa, body)));
const panggilan = (nama: string) => fake.rpcLog.filter((r) => r.nama === nama);
const isiSesi = (n: number, tipe: string, id: string) => {
  for (let i = 0; i < n; i++) {
    db.latihan_sesi.push({ id: uuid(2000 + ++nomorSesi), pemilik_tipe: tipe, pemilik_id: id, subtes_id: SUBTES_B, status: "selesai" });
  }
};

const anonA: Siapa = { anon: ANON_A };
const siswa: Siapa = { sesi: { userId: SISWA, role: "student" } };

// ---------------------------------------------------------------------------

describe("saklar LATIHAN_SISWA_AKTIF", () => {
  it("nilai selain persis 'true' = 404 di semua rute, tanpa menyentuh database", async () => {
    for (const nilai of [undefined, "", "TRUE", "1"]) {
      if (nilai === undefined) delete process.env.LATIHAN_SISWA_AKTIF;
      else process.env.LATIHAN_SISWA_AKTIF = nilai;
      const semua = [
        await mulai(siswa),
        await baca(siswa, uuid(9)),
        await jawab(siswa, uuid(9), PG, { opsi: "A" }),
        await klaim(siswa),
        await hasil(await rute.kuota.GET(permintaan(siswa))),
      ];
      assert.deepEqual(semua.map((r) => r.status), [404, 404, 404, 404, 404], String(nilai));
      assert.ok(semua.every((r) => !r.res.headers.get("set-cookie")));
    }
    assert.equal(fake.rpcLog.length, 0);
    assert.equal(fake.log.length, 0);
  });

  it("terdaftar di .env.example tanpa nilai", () => {
    assert.match(readFileSync(".env.example", "utf8"), /^LATIHAN_SISWA_AKTIF=\r?$/m);
  });
});

describe("identitas anonim", () => {
  it("pengunjung baru mendapat cookie __Host- httpOnly, Secure, SameSite=Lax, 90 hari, bertanda tangan", async () => {
    const r = await mulai({});
    assert.equal(r.status, 200);
    const cookie = r.res.headers.get("set-cookie") ?? "";
    assert.equal(COOKIE_ANON_LATIHAN, "__Host-dm_latihan_anon");
    assert.match(cookie, new RegExp(`^${COOKIE_ANON_LATIHAN}=`));
    for (const pola of [/HttpOnly/i, /Secure/i, /SameSite=lax/i, /Max-Age=7776000/i, /Path=\/(;|$)/i]) assert.match(cookie, pola);
    assert.doesNotMatch(cookie, /Domain=/i);
    const token = decodeURIComponent(cookie.split(";")[0].split("=")[1]);
    assert.equal(bacaTokenAnon(token), db.latihan_sesi[0].pemilik_id);
    assert.equal(db.latihan_sesi[0].pemilik_tipe, "anon");
  });

  it("cookie yang sah dipakai ulang, tidak diganti", async () => {
    const r = await mulai(anonA);
    assert.equal(r.res.headers.get("set-cookie"), null);
    assert.equal(db.latihan_sesi[0].pemilik_id, ANON_A);
  });

  it("tanda tangan palsu ditolak; token anonim dan token sesi tidak bisa saling menggantikan", async () => {
    const token = buatTokenAnon(ANON_A);
    const [id, terbit, ttd] = token.split(".");
    assert.equal(bacaTokenAnon(token), ANON_A);
    for (const palsu of [`${ANON_B}.${terbit}.${ttd}`, `${id}.${Number(terbit) - 1}.${ttd}`, `${id}.${ttd}`, id, `${token}x`, `${token}.x`, "", undefined]) {
      assert.equal(bacaTokenAnon(palsu), null, String(palsu));
    }
    assert.equal(verifySessionToken(token), null);
    assert.equal(verifySessionToken(`${id}.${ttd}`), null);
    assert.equal(bacaTokenAnon(createSessionToken({ userId: SISWA, role: "student" })), null);
    const sesi = (await mulai(anonA)).body.sesiId;
    const tiruan = { cookie: `${COOKIE_ANON_LATIHAN}=${ANON_A}.${terbit}.tandatanganpalsu` };
    assert.equal((await baca(tiruan, sesi)).status, 404);
  });

  it("token lebih tua dari 90 hari (atau dari masa depan) ditolak server", async () => {
    const sekarang = Math.floor(Date.now() / 1000);
    const hari = 24 * 60 * 60;
    assert.equal(bacaTokenAnon(buatTokenAnon(ANON_A, sekarang - 89 * hari)), ANON_A);
    assert.equal(bacaTokenAnon(buatTokenAnon(ANON_A, sekarang - 90 * hari - 5)), null);
    assert.equal(bacaTokenAnon(buatTokenAnon(ANON_A, sekarang + 3600)), null);
    const sesi = (await mulai(anonA)).body.sesiId;
    const basi = { cookie: `${COOKIE_ANON_LATIHAN}=${buatTokenAnon(ANON_A, sekarang - 91 * hari)}` };
    assert.equal((await baca(basi, sesi)).status, 404);
  });

  it("cookie lama (tanpa awalan __Host-, format lama) tidak dipakai", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    const lama = `${ANON_A}.${createHmac("sha256", process.env.SESSION_SECRET!).update(`latihan-anon:v1:${ANON_A}`).digest("base64url")}`;
    for (const cookie of [
      `dm_latihan_anon=${lama}`,
      `dm_latihan_anon=${buatTokenAnon(ANON_A)}`,
      `${COOKIE_ANON_LATIHAN}=${lama}`,
    ]) {
      assert.equal((await baca({ cookie }, sesi)).status, 404, cookie.split("=")[0]);
    }
  });

  it("status siswa dibaca dari user_roles, bukan dari role di cookie sesi", async () => {
    db.user_roles.push({ user_id: MENTOR, role_type: "student", status: "active" });
    await mulai({ sesi: { userId: MENTOR, role: "mentor" } });
    assert.deepEqual([db.latihan_sesi[0].pemilik_tipe, db.latihan_sesi[0].pemilik_id], ["siswa", MENTOR]);
    db.user_roles = db.user_roles.filter((r) => r.user_id !== SISWA);
    await mulai({ ...siswa, anon: ANON_A }, SUBTES_B);
    assert.deepEqual([db.latihan_sesi[1].pemilik_tipe, db.latihan_sesi[1].pemilik_id], ["anon", ANON_A]);
  });

  it("gagal membaca peran = 500, tidak diam-diam dianggap anonim", async () => {
    fake.gagal.add("user_roles");
    assert.equal((await mulai({ ...siswa, anon: ANON_A })).status, 500);
    assert.equal(fake.rpcLog.length, 0);
  });
});

describe("kuota", () => {
  const { ANON, TOTAL } = KUOTA_LATIHAN;

  it("1 latihan = 5 soal; total siswa lebih besar daripada jatah anonim", () => {
    assert.equal(SOAL_PER_LATIHAN, 5);
    assert.ok(ANON >= 1 && TOTAL > ANON);
  });

  it("server mengirim batas sesuai jenis pemilik", async () => {
    await mulai(anonA);
    await mulai(siswa);
    assert.deepEqual(
      // Batas 0 = pembacaan jatah (cek akun baru), bukan mulai latihan.
      panggilan("latihan_mulai")
        .filter((p) => p.args.p_batas_total !== 0)
        .map((p) => [p.args.p_pemilik_tipe, p.args.p_batas_total, p.args.p_jumlah]),
      [["anon", KUOTA_LATIHAN.ANON, SOAL_PER_LATIHAN], ["siswa", KUOTA_LATIHAN.TOTAL, SOAL_PER_LATIHAN]],
    );
  });

  it(`anonim ${ANON} latihan lintas subtes; resume tanpa kuota; berikutnya ditolak dengan ajakan login`, async () => {
    isiSesi(ANON - 1, "anon", ANON_A);
    const pertama = await mulai(anonA, SUBTES_A);
    assert.deepEqual(pertama.body.kuota, { terpakai: ANON, batas: ANON });
    const habis = await mulai(anonA, SUBTES_B);
    assert.equal(habis.status, 403);
    assert.deepEqual([habis.body.kode, habis.body.perluLogin, habis.body.kuota], ["kuota_habis", true, { terpakai: ANON, batas: ANON }]);
    const lanjut = await mulai(anonA, SUBTES_A);
    assert.deepEqual([lanjut.body.dilanjutkan, lanjut.body.sesiId, lanjut.body.kuota.terpakai], [true, pertama.body.sesiId, ANON]);
  });

  it(`siswa ${TOTAL} total lintas subtes; berikutnya ditolak`, async () => {
    isiSesi(TOTAL - 1, "siswa", SISWA);
    assert.deepEqual((await mulai(siswa, SUBTES_A)).body.kuota, { terpakai: TOTAL, batas: TOTAL });
    const habis = await mulai(siswa, SUBTES_B);
    assert.deepEqual([habis.status, habis.body.kode, habis.body.perluLogin], [403, "kuota_habis", false]);
  });

  it("subtes tanpa soal = 409 soal_belum_tersedia", async () => {
    db.subtes.push({ id: SUBTES_TANPA_SOAL, nama: "Tanpa Soal", kategori: "tps" });
    const r = await mulai(anonA, SUBTES_TANPA_SOAL);
    assert.deepEqual([r.status, r.body.kode], [409, "soal_belum_tersedia"]);
  });

  it("input tidak valid = 400", async () => {
    assert.equal((await mulai(anonA, "bukan-uuid")).status, 400);
    assert.equal((await hasil(await rute.mulai.POST(permintaan(anonA, null)))).status, 400);
    assert.equal(panggilan("latihan_mulai").length, 0);
  });
});

describe("klaim anonim", () => {
  it(`memindahkan sebatas total ${KUOTA_LATIHAN.TOTAL}, anon id diambil dari cookie (bukan body), lalu idempoten`, async () => {
    isiSesi(KUOTA_LATIHAN.TOTAL - 2, "siswa", SISWA);
    isiSesi(3, "anon", ANON_A);
    isiSesi(2, "anon", ANON_B);
    const r = await klaim({ ...siswa, anon: ANON_A }, { anonId: ANON_B, userId: MENTOR });
    assert.deepEqual([r.status, r.body.dipindahkan, r.body.tersisa, r.body.kuota], [200, 2, 1, { terpakai: KUOTA_LATIHAN.TOTAL, batas: KUOTA_LATIHAN.TOTAL }]);
    assert.deepEqual(panggilan("latihan_klaim_anon")[0].args, { p_anon_id: ANON_A, p_user_id: SISWA, p_batas_total: KUOTA_LATIHAN.TOTAL });
    assert.equal((await klaim({ ...siswa, anon: ANON_A })).body.dipindahkan, 0);
  });

  it("tanpa login 401, bukan siswa 403, tanpa cookie anonim tidak memindahkan apa pun", async () => {
    assert.equal((await klaim(anonA)).status, 401);
    assert.equal((await klaim({ sesi: { userId: MENTOR, role: "mentor" }, anon: ANON_A })).status, 403);
    const r = await klaim(siswa);
    assert.deepEqual([r.status, r.body.dipindahkan], [200, 0]);
    assert.equal(panggilan("latihan_klaim_anon").length, 0);
  });
});

/** Seperti browser: cookie anonim hilang bila respons menghapusnya dengan atribut yang sah untuk __Host-. */
const sesudah = (siapa: Siapa, res: Response): Siapa => {
  const hapus = res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE_ANON_LATIHAN}=;`));
  const sah = !!hapus && [/Max-Age=0/i, /Secure/i, /Path=\/(;|$)/i].every((p) => p.test(hapus)) && !/Domain=/i.test(hapus);
  return sah ? { ...siswa, ...siapa, anon: undefined } : siapa;
};

/** Satu kunjungan /latihan lalu pilih subtes: flag dari server, permintaan klien ke rute asli. */
async function kunjungi(siapa: Siapa) {
  let kini = siapa;
  const kuki = permintaan(kini);
  const data = await halaman.muatHalamanPilih(kuki.cookies, kuki.headers);
  assert.ok(data.status === "ok");
  const urutan: string[] = [];
  const alur = buatAlurLatihan({
    perluKlaim: data.perluKlaim,
    ambil: async (url, init) => {
      urutan.push(url);
      const rutenya = url === "/api/latihan/klaim" ? rute.klaim : rute.mulai;
      const res = await rutenya.POST(permintaan(kini, JSON.parse(String(init?.body))));
      kini = sesudah(kini, res);
      return res;
    },
  });
  const aksi = await alur.mulai(SUBTES_A);
  return { perluKlaim: data.perluKlaim, urutan, aksi, siapa: kini };
}

describe("cookie anonim sesudah klaim", () => {
  it("klaim berhasil menghapus cookie anonim; kunjungan kedua tidak memanggil klaim", async () => {
    await mulai(anonA);
    const satu = await kunjungi({ ...siswa, ...anonA });
    assert.deepEqual(satu.urutan, ["/api/latihan/klaim", "/api/latihan/mulai"]);
    assert.equal(satu.siapa.anon, undefined);
    const dua = await kunjungi(satu.siapa);
    assert.equal(dua.perluKlaim, false);
    assert.deepEqual(dua.urutan, ["/api/latihan/mulai"]);
    assert.equal(panggilan("latihan_klaim_anon").length, 1);
  });

  it("berhasil dengan 0 sesi dipindahkan (kosong atau jatah akun penuh) tetap menghapus cookie", async () => {
    for (const isi of [() => {}, () => (isiSesi(KUOTA_LATIHAN.TOTAL, "siswa", SISWA), isiSesi(1, "anon", ANON_A))]) {
      isi();
      const r = await klaim({ ...siswa, ...anonA });
      assert.deepEqual([r.status, r.body.dipindahkan], [200, 0]);
      assert.equal(sesudah({ ...siswa, ...anonA }, r.res).anon, undefined);
    }
  });

  it("klaim gagal (database, batas laju, bukan siswa) mempertahankan cookie; latihan tidak dimulai", async () => {
    await mulai(anonA);
    const asli = fake.rpcHandlers.latihan_klaim_anon;
    fake.rpcHandlers.latihan_klaim_anon = () => ({ data: null, error: { message: "galat tiruan" } });
    // Batas 0 = pembacaan kuota oleh halaman, bukan mulai latihan.
    const dimulai = () => panggilan("latihan_mulai").filter((p) => p.args.p_batas_total !== 0).length;
    const sebelum = dimulai();
    const r = await kunjungi({ ...siswa, ...anonA });
    assert.deepEqual([r.urutan, r.aksi.aksi, r.siapa.anon], [["/api/latihan/klaim"], "pesan", ANON_A]);
    assert.equal(dimulai(), sebelum);

    fake.rpcHandlers.latihan_klaim_anon = asli;
    laju.set(`latihan-klaim:siswa:${SISWA}`, { jumlah: BATAS_LAJU_LATIHAN.klaim.perPemilik, jendela: 3600 });
    const ditahan = await klaim({ ...siswa, ...anonA });
    const mentor = await klaim({ sesi: { userId: MENTOR, role: "mentor" }, ...anonA });
    assert.deepEqual([ditahan.status, mentor.status], [429, 403]);
    for (const x of [ditahan, mentor]) assert.equal(x.res.headers.get("set-cookie"), null);
  });

  it("klaim lalu logout: pengunjung baru dihitung pada batas per IP; token lama tetap habis jatahnya", async () => {
    await mulai(anonA);
    await klaim({ ...siswa, ...anonA });
    const { GET } = await import("@/app/api/auth/logout/route");
    await GET(new NextRequest("http://localhost/api/auth/logout"));
    assert.equal((await mulai(anonA)).body.kode, "kuota_habis");

    const baru = await mulai({});
    assert.equal(baru.status, 200);
    assert.match(baru.res.headers.get("set-cookie") ?? "", new RegExp(`^${COOKIE_ANON_LATIHAN}=`));
    const kunci = [...laju.keys()].find((k) => k.startsWith("latihan-anon-baru:ip:"))!;
    assert.equal(laju.get(kunci)!.jumlah, 1);
    laju.set(kunci, { jumlah: BATAS_ANON_BARU.perIp, jendela: BATAS_ANON_BARU.jendelaDetik });
    assert.equal((await mulai({})).status, 429);
  });
});

describe("kebocoran kunci & pembahasan", () => {
  const rahasia = (teks: string, nomor: number[]) => {
    assert.doesNotMatch(teks, /BOCOR/);
    for (const n of nomor) assert.ok(!teks.includes(`RAHASIA-${n}`), `rahasia soal ${n} bocor`);
  };

  it("mulai & baca sebelum dijawab: tanpa kunci, pembahasan, maupun gambar pembahasan", async () => {
    const awal = await mulai(anonA);
    rahasia(awal.teks, [1, 2, 3, 4]);
    const r = await baca(anonA, awal.body.sesiId);
    assert.equal(r.status, 200);
    rahasia(r.teks, [1, 2, 3, 4]);
    assert.doesNotMatch(r.teks, /"kunci"|"pembahasan"|"per_baris"|"diterima"|pembahasan\.png|lain\.png/);
    assert.ok(!r.teks.includes(M_BAHAS) && !r.teks.includes(M_LAIN));
    assert.match(r.res.headers.get("cache-control") ?? "", /no-store/);
    const soal = r.body.sesi.soal;
    assert.deepEqual(soal.map((s: any) => [s.urutan, s.dijawab, s.hasil]), [[1, false, null], [2, false, null], [3, false, null]]);
    assert.deepEqual(soal[0].konten.opsi[0], { label: "A", teks: "opsi A" });
    assert.deepEqual(soal[0].konten.gambar.map((g: any) => g.kode), ["g1"]);
    assert.deepEqual(Object.keys(soal[0].media).sort(), [M_SOAL, M_BACAAN].sort());
    assert.equal(soal[0].media[M_SOAL].url, "https://tanda.test/soal.png");
    assert.equal(soal[0].bacaan[0].teks, "Isi bacaan.");
    assert.deepEqual([...ditandatangani].sort(), ["bacaan.png", "soal.png"]);
    assert.deepEqual([r.body.sesi.subtes.nama, r.body.sesi.jumlahSoal, r.body.sesi.status], ["Penalaran Umum", 3, "berjalan"]);
  });

  it("sesudah menjawab satu soal: hanya kunci & pembahasan soal itu", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    const r = await jawab(anonA, sesi, PG, { opsi: "A" });
    assert.equal(r.status, 200);
    rahasia(r.teks, [2, 3, 4]);
    assert.deepEqual([r.body.soal.soalId, r.body.soal.hasil.benar, r.body.soal.hasil.kunci.opsi], [PG, false, "C"]);
    assert.match(r.body.soal.hasil.pembahasan, /RAHASIA-1 pembahasan/);
    assert.equal(r.body.soal.media[M_BAHAS].url, "https://tanda.test/pembahasan.png");
    const lagi = await baca(anonA, sesi);
    rahasia(lagi.teks, [2, 3, 4]);
    assert.match(lagi.body.sesi.soal[0].hasil.pembahasan, /RAHASIA-1/);
    assert.deepEqual(lagi.body.sesi.soal[0].hasil.jawaban, { opsi: "A" });
    assert.deepEqual([lagi.body.sesi.soal[1].hasil, lagi.body.sesi.soal[2].hasil], [null, null]);
    assert.ok(!ditandatangani.includes("lain.png"));
  });

  it("jawaban tidak valid / ditolak tidak mengembalikan rahasia dan tidak dicatat", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    for (const [soalId, j] of [
      [PG, { opsi: "Z" }], [PG, {}], [PG, null], [PG, "C"],
      [MAJEMUK, { per_baris: { p9: 0 } }], [MAJEMUK, { per_baris: { p1: "0" } }],
      [ISIAN, { rumpang: { r1: "   " } }], [ISIAN, { rumpang: { r1: "9".repeat(500) } }],
    ] as const) {
      const r = await jawab(anonA, sesi, soalId, j);
      assert.equal(r.status, 400, JSON.stringify(j));
      rahasia(r.teks, [1, 2, 3, 4]);
    }
    assert.equal((await jawab(anonA, sesi, LAIN, { opsi: "A" })).status, 404);
    assert.equal(panggilan("latihan_catat_jawaban").length, 0);
  });
});

describe("penilaian di server (nilaiJawaban)", () => {
  const kasus: [string, string, unknown, boolean][] = [
    ["pilihan ganda benar", PG, { opsi: "C" }, true],
    ["pilihan ganda salah", PG, { opsi: "B" }, false],
    ["majemuk semua benar", MAJEMUK, { per_baris: { p1: 0, p2: 1 } }, true],
    ["majemuk satu salah", MAJEMUK, { per_baris: { p1: 0, p2: 0 } }, false],
    ["majemuk sebagian kosong", MAJEMUK, { per_baris: { p1: 0 } }, false],
    ["isian: pecahan setara & normalisasi teks", ISIAN, { rumpang: { r1: "0,5", r2: "  rahasia-3 JAKARTA " } }, true],
    ["isian salah", ISIAN, { rumpang: { r1: "0,6", r2: "RAHASIA-3 Jakarta" } }, false],
  ];
  for (const [nama, soalId, isi, benar] of kasus) {
    it(nama, async () => {
      const sesi = (await mulai(anonA)).body.sesiId;
      const r = await jawab(anonA, sesi, soalId, isi);
      assert.equal(r.status, 200);
      assert.equal(r.body.soal.hasil.benar, benar);
      assert.deepEqual(panggilan("latihan_catat_jawaban")[0].args.p_benar, benar);
    });
  }

  it("klien tidak bisa menentukan nilai; field asing tidak disimpan", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    await jawab(anonA, sesi, PG, { opsi: "B", benar: true, sampah: "x" });
    const args = panggilan("latihan_catat_jawaban")[0].args;
    assert.deepEqual([args.p_jawaban, args.p_benar], [{ opsi: "B" }, false]);
  });

  it("memakai lib bersama, tanpa logika penilaian sendiri", () => {
    assert.match(readFileSync("lib/latihan/server.ts", "utf8"), /from "@\/lib\/shared\/studio-soal\/nilaiJawaban"/);
  });

  it("sesi selesai saat soal terakhir dijawab", async () => {
    const sesi = (await mulai(anonA, SUBTES_B)).body.sesiId;
    assert.equal((await jawab(anonA, sesi, LAIN, { opsi: "A" })).body.selesai, true);
  });
});

describe("jawaban ganda", () => {
  it("jawaban kedua 409, yang pertama utuh", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    await jawab(anonA, sesi, PG, { opsi: "A" });
    const r = await jawab(anonA, sesi, PG, { opsi: "C" });
    assert.deepEqual([r.status, r.body.kode], [409, "sudah_dijawab"]);
    assert.doesNotMatch(r.teks, /RAHASIA/);
    assert.deepEqual(db.latihan_jawaban[0].jawaban, { opsi: "A" });
    assert.equal(panggilan("latihan_catat_jawaban").length, 1);
  });

  it("kalah balapan di database (RPC menolak) = 409 tanpa kunci", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    fake.rpcHandlers.latihan_catat_jawaban = () => ({ data: { status: "sudah_dijawab" }, error: null });
    const r = await jawab(anonA, sesi, PG, { opsi: "C" });
    assert.equal(r.status, 409);
    assert.doesNotMatch(r.teks, /RAHASIA|"kunci"/);
  });

  it("gagal mencatat = 500 tanpa kunci", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    fake.rpcHandlers.latihan_catat_jawaban = () => ({ data: null, error: { message: "galat tiruan" } });
    const r = await jawab(anonA, sesi, PG, { opsi: "C" });
    assert.equal(r.status, 500);
    assert.doesNotMatch(r.teks, /RAHASIA|"kunci"/);
  });
});

describe("kepemilikan sesi", () => {
  it("pemilik lain, siswa lain, atau tanpa identitas tidak bisa membaca atau menjawab", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    db.user_roles.push({ user_id: uuid(43), role_type: "student", status: "active" });
    const orangLain: Siapa[] = [{ anon: ANON_B }, {}, siswa, { ...siswa, anon: ANON_A }, { sesi: { userId: uuid(43), role: "student" } }];
    for (const siapa of orangLain) {
      const b = await baca(siapa, sesi);
      const j = await jawab(siapa, sesi, PG, { opsi: "C" });
      assert.deepEqual([b.status, j.status], [404, 404], JSON.stringify(siapa));
      assert.doesNotMatch(b.teks + j.teks, /RAHASIA|Lihat/);
    }
    assert.equal(db.latihan_jawaban[0].jawaban, null);
    assert.deepEqual(ditandatangani, []);
    assert.equal((await baca(anonA, "bukan-uuid")).status, 404);
  });
});

describe("batas laju atomik", () => {
  it("keempat aksi memakai RPC latihan_batas_laju per pemilik & IP; lewat batas = 429 sebelum apa pun dikerjakan", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    for (const [aksi, rpc, pemilik, panggil] of [
      ["mulai", "latihan_mulai", `anon:${ANON_A}`, () => mulai(anonA)],
      ["jawab", "latihan_catat_jawaban", `anon:${ANON_A}`, () => jawab(anonA, sesi, PG, { opsi: "A" })],
      ["baca", "latihan_baca_sesi", `anon:${ANON_A}`, () => baca(anonA, sesi)],
      ["klaim", "latihan_klaim_anon", `siswa:${SISWA}`, () => klaim({ ...siswa, anon: ANON_A })],
    ] as const) {
      const kunci = `latihan-${aksi}:${pemilik}`;
      laju = new Map([[kunci, { jumlah: BATAS_LAJU_LATIHAN[aksi].perPemilik, jendela: 0 }]]);
      const sebelum = panggilan(rpc).length;
      const r = await panggil();
      assert.equal(r.status, 429, aksi);
      assert.equal(panggilan(rpc).length, sebelum, aksi);
      assert.equal(r.res.headers.get("set-cookie"), null);
      laju = new Map();
      assert.equal((await panggil()).status < 429, true, aksi);
      const args = panggilan("latihan_batas_laju").filter((p) => p.args.p_kunci === kunci).at(-1)!.args;
      assert.deepEqual([args.p_batas, args.p_jendela_detik], [BATAS_LAJU_LATIHAN[aksi].perPemilik, 3600], aksi);
      assert.ok([...laju.keys()].some((k) => k.startsWith(`latihan-${aksi}:ip:`)), aksi);
    }
    assert.ok([...laju.keys()].every((k) => !k.includes("10.0.0.1")));
    assert.equal(fake.tulisan(undefined, "lead_rate_limit").length, 0);
  });

  it("batas IP berlaku walau cookie dibuang", async () => {
    await mulai({});
    const kunciIp = [...laju.keys()].find((k) => k.startsWith("latihan-mulai:ip:"))!;
    laju.set(kunciIp, { jumlah: BATAS_LAJU_LATIHAN.mulai.perIp, jendela: 3600 });
    assert.equal((await mulai({})).status, 429);
  });

  it("RPC batas laju gagal = 500 (tidak diloloskan)", async () => {
    fake.rpcHandlers.latihan_batas_laju = () => ({ data: null, error: { message: "galat tiruan" } });
    const r = await mulai(anonA);
    assert.equal(r.status, 500);
    assert.doesNotMatch(r.teks, /galat tiruan/);
    assert.equal(panggilan("latihan_mulai").length, 0);
  });
});

describe("batas identitas anonim baru per IP", () => {
  const batas = BATAS_ANON_BARU.perIp;
  it(`maks ${batas} per IP per 24 jam; ke-${batas + 1} = 429 ramah, tanpa cookie dan tanpa sesi`, async () => {
    assert.equal(BATAS_ANON_BARU.jendelaDetik, 86400);
    for (let i = 0; i < batas; i++) assert.equal((await mulai({})).status, 200, `identitas ke-${i + 1}`);
    const r = await mulai({});
    assert.equal(r.status, 429);
    assert.equal(r.body.kode, "batas_pengunjung_baru");
    assert.match(r.body.error, /Masuk/);
    assert.equal(r.res.headers.get("set-cookie"), null);
    assert.equal(panggilan("latihan_mulai").length, batas);
    assert.equal(db.latihan_sesi.length, batas);
    const kunci = [...laju.entries()].filter(([k]) => k.startsWith("latihan-anon-baru:ip:"));
    assert.equal(kunci.length, 1);
    assert.equal(kunci[0][1].jendela, 86400);
    assert.ok(!kunci[0][0].includes("10.0.0.1"));
    // Yang sudah punya identitas, siswa login, dan IP lain tidak terkena.
    assert.equal((await mulai(anonA)).status, 200);
    assert.equal((await mulai(siswa)).status, 200);
    assert.equal((await mulai({}, SUBTES_A, { ip: "10.0.0.2" })).status, 200);
  });

  it("identitas yang sudah dihitung langsung diberi cookie, walau subtesnya belum ada soal", async () => {
    db.subtes.push({ id: SUBTES_TANPA_SOAL, nama: "Tanpa Soal", kategori: "tps" });
    const r = await mulai({}, SUBTES_TANPA_SOAL);
    assert.equal(r.status, 409);
    assert.match(r.res.headers.get("set-cookie") ?? "", new RegExp(`^${COOKIE_ANON_LATIHAN}=`));
  });

  it("body tidak valid tidak memakan jatah identitas", async () => {
    assert.equal((await mulai({}, "bukan-uuid")).status, 400);
    assert.ok([...laju.keys()].every((k) => !k.startsWith("latihan-anon-baru:")));
  });
});

describe("batas akun baru per IP (latihan pertama)", () => {
  const akun = (n: number): Siapa => {
    const id = uuid(300 + n);
    if (!db.user_roles.some((r) => r.user_id === id)) db.user_roles.push({ user_id: id, role_type: "student", status: "active" });
    return { sesi: { userId: id, role: "student" } };
  };
  const kunciIp = (jendela: "jam" | "hari") => [...laju.keys()].filter((k) => k.startsWith(`latihan-akun-baru-${jendela}:ip:`));
  const penuhi = async () => {
    for (let i = 1; i <= BATAS_AKUN_BARU.perJam; i++) assert.equal((await mulai(akun(i))).status, 200, `akun ke-${i}`);
  };

  it("akun ke-6 dalam satu jam dari IP yang sama ditahan, tanpa angka batas", async () => {
    assert.deepEqual([BATAS_AKUN_BARU.perJam, BATAS_AKUN_BARU.perHari], [5, 15]);
    await penuhi();
    const r = await mulai(akun(6));
    assert.deepEqual([r.status, r.body.kode], [429, "batas_akun_baru"]);
    assert.equal(r.body.error, "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti atau hubungi kami lewat WhatsApp.");
    assert.doesNotMatch(r.teks, /(5|15)/);
    assert.equal(db.latihan_sesi.length, BATAS_AKUN_BARU.perJam);
    assert.deepEqual([laju.get(kunciIp("jam")[0])!.jendela, laju.get(kunciIp("hari")[0])!.jendela], [3600, 86400]);
    assert.ok(!kunciIp("jam")[0].includes("10.0.0.1"));
    assert.equal((await mulai(akun(7), SUBTES_A, { ip: "10.0.0.2" })).status, 200);
  });

  it("akun lama, sesi berjalan, dan pengunjung anonim tidak terkena", async () => {
    await penuhi();
    // Akun ke-1 sudah punya sesi: melanjutkan maupun memulai subtes lain tidak dihitung lagi.
    assert.equal((await mulai(akun(1))).body.dilanjutkan, true);
    assert.equal((await mulai(akun(1), SUBTES_B)).status, 200);
    isiSesi(1, "siswa", SISWA);
    assert.equal((await mulai(siswa)).status, 200);
    assert.equal((await mulai(anonA)).status, 200);
    assert.equal(laju.get(kunciIp("jam")[0])!.jumlah, BATAS_AKUN_BARU.perJam);
  });

  it("batas harian berlaku walau batas per jam sudah longgar lagi", async () => {
    await mulai(akun(1));
    laju.set(kunciIp("hari")[0], { jumlah: BATAS_AKUN_BARU.perHari, jendela: 86400 });
    laju.delete(kunciIp("jam")[0]);
    assert.equal((await mulai(akun(2))).body.kode, "batas_akun_baru");
  });

  it("klaim pertama dihitung dan ditahan juga; cookie dipertahankan", async () => {
    await penuhi();
    await mulai(anonA);
    const baru = { ...akun(6), ...anonA };
    const r = await klaim(baru);
    assert.deepEqual([r.status, r.body.kode], [429, "batas_akun_baru"]);
    assert.equal(r.res.headers.get("set-cookie"), null);
    assert.equal(panggilan("latihan_klaim_anon").length, 0);
  });

  it("satu akun dihitung sekali (klaim yang memindahkan latihan, lalu mulai); klaim kosong tidak dihitung", async () => {
    await klaim({ ...akun(2), anon: ANON_B });
    assert.deepEqual(kunciIp("jam"), []);
    await mulai(anonA);
    await klaim({ ...akun(1), ...anonA });
    await mulai(akun(1), SUBTES_B);
    assert.equal(laju.get(kunciIp("jam")[0])!.jumlah, 1);
  });

  it("galat penghitung = ditolak, tidak diloloskan", async () => {
    const asli = fake.rpcHandlers.latihan_batas_laju;
    fake.rpcHandlers.latihan_batas_laju = (a) =>
      String(a.p_kunci).startsWith("latihan-akun-baru") ? { data: null, error: { message: "galat tiruan" } } : asli(a);
    assert.equal((await mulai(akun(1))).status, 500);
    assert.equal(db.latihan_sesi.length, 0);
  });
});

describe("CSRF: Content-Type & asal permintaan pada semua POST", () => {
  const kasus: [string, number, Record<string, string | null>][] = [
    ["tanpa Content-Type", 415, { "content-type": null }],
    ["text/plain", 415, { "content-type": "text/plain" }],
    ["form", 415, { "content-type": "application/x-www-form-urlencoded" }],
    ["json palsu di parameter", 415, { "content-type": "text/plain; a=application/json" }],
    ["Origin asing", 403, { origin: "https://jahat.test", "sec-fetch-site": null }],
    ["Origin null", 403, { origin: "null", "sec-fetch-site": null }],
    ["Origin asing walau Sec-Fetch-Site same-site", 403, { origin: "http://sub.localhost", "sec-fetch-site": "same-site" }],
    ["Sec-Fetch-Site cross-site", 403, { "sec-fetch-site": "cross-site" }],
    ["Sec-Fetch-Site none", 403, { "sec-fetch-site": "none" }],
    ["tanpa Origin & Sec-Fetch-Site", 403, { origin: null, "sec-fetch-site": null }],
    ["same-site tanpa Origin", 403, { origin: null, "sec-fetch-site": "same-site" }],
  ];
  for (const [nama, status, kepala] of kasus) {
    it(`${nama} = ${status} di mulai, jawab, klaim; tanpa cookie, RPC, atau tulisan`, async () => {
      const kirim = (body: unknown) => permintaan({ ...siapaUji }, body, "POST", { kepala });
      const siapaUji: Siapa = {};
      const semua = [
        await hasil(await rute.mulai.POST(kirim({ subtesId: SUBTES_A }))),
        await hasil(await rute.jawab.POST(kirim({ soalId: PG, jawaban: { opsi: "A" } }), konteks(uuid(9)))),
        await hasil(await rute.klaim.POST(permintaan({ ...siswa, anon: ANON_A }, {}, "POST", { kepala }))),
      ];
      assert.deepEqual(semua.map((r) => r.status), [status, status, status]);
      assert.ok(semua.every((r) => r.res.headers.get("set-cookie") === null));
      assert.equal(fake.rpcLog.length, 0);
      assert.equal(fake.log.length, 0);
    });
  }

  it("permintaan sah diterima: charset, hanya Origin, atau hanya Sec-Fetch-Site same-origin", async () => {
    for (const kepala of [
      { "content-type": "Application/JSON; charset=utf-8" },
      { "sec-fetch-site": null },
      { origin: null },
      { origin: "https://dimentoring.id", host: "dimentoring.id" },
    ] as Record<string, string | null>[]) {
      assert.equal((await mulai(anonA, SUBTES_A, { kepala })).status, 200, JSON.stringify(kepala));
    }
  });
});

describe("ukuran body", () => {
  const besar = JSON.stringify({ subtesId: SUBTES_A, soalId: PG, jawaban: { opsi: "A" }, isi: "x".repeat(17 * 1024) });
  const kirimJawab = async (siapa: Siapa, sesiId: string, opsi: Opsi) =>
    hasil(await rute.jawab.POST(permintaan(siapa, {}, "POST", opsi), konteks(sesiId)));

  it("lebih dari 16 KB = 413 (dengan atau tanpa Content-Length), tidak diproses", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    const sebelum = panggilan("latihan_mulai").length;
    for (const opsi of [{ mentah: besar }, { mentah: "{}", kepala: { "content-length": "999999" } }]) {
      assert.equal((await mulai(anonA, SUBTES_A, opsi)).status, 413);
      assert.equal((await kirimJawab(anonA, sesi, opsi)).status, 413);
    }
    assert.equal(panggilan("latihan_mulai").length, sebelum);
    assert.equal(panggilan("latihan_catat_jawaban").length, 0);
    const baru = await mulai({}, SUBTES_A, { mentah: besar });
    assert.deepEqual([baru.status, baru.res.headers.get("set-cookie")], [413, null]);
  });

  it("identitas & batas laju diperiksa sebelum body dibaca", async () => {
    assert.equal((await kirimJawab({}, uuid(9), { mentah: besar })).status, 404);
    laju.set(`latihan-mulai:anon:${ANON_A}`, { jumlah: BATAS_LAJU_LATIHAN.mulai.perPemilik, jendela: 3600 });
    assert.equal((await mulai(anonA, SUBTES_A, { mentah: "bukan json" })).status, 429);
  });
});

describe("masukan teks berbahaya & bacaan", () => {
  it("NUL dan surrogate tunggal di isian = 400, tidak dicatat; pasangan surrogate sah diterima", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    for (const rumpang of [{ r1: "1\u0000" }, { r2: "\u0000" }, { r1: "1", r2: "a\ud800" }, { r2: "\udc00b" }, { r2: "\udc00\ud800" }]) {
      const r = await jawab(anonA, sesi, ISIAN, { rumpang });
      assert.deepEqual([r.status, r.body.kode], [400, "jawaban_tidak_valid"], JSON.stringify(rumpang));
    }
    assert.equal(panggilan("latihan_catat_jawaban").length, 0);
    assert.equal((await jawab(anonA, sesi, ISIAN, { rumpang: { r2: "senyum \ud83d\ude00" } })).status, 200);
  });

  it("blok bacaan: hanya field yang diizinkan per jenis; jenis asing dibuang", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    const r = await baca(anonA, sesi);
    assert.doesNotMatch(r.teks, /BOCOR/);
    assert.deepEqual(r.body.sesi.soal[0].bacaan, [
      { jenis: "teks", teks: "Isi bacaan." },
      { jenis: "gambar", media_id: M_BACAAN, alt: "peta" },
      { jenis: "tabel", judul: "T", kepala: ["a", ""], baris: [["1", "2"]] },
    ]);
  });
});

describe("migrasi (statis)", () => {
  const sql = readFileSync("db/add_latihan_siswa.sql", "utf8").replace(/\r\n/g, "\n");

  it("semua fungsi baru menaruh pg_temp di akhir search_path", () => {
    const fungsi = sql.match(/CREATE OR REPLACE FUNCTION latihan_/g) ?? [];
    assert.equal(fungsi.length, 6);
    assert.equal(sql.match(/^SET search_path = public, pg_temp$/gm)?.length, fungsi.length);
  });

  it("batas laju satu pernyataan upsert; indeks lead_rate_limit aditif", () => {
    assert.match(sql, /INSERT INTO latihan_laju AS l[\s\S]*?ON CONFLICT \(kunci\) DO UPDATE[\s\S]*?RETURNING/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS \w+ ON lead_rate_limit\(created_at\);/);
  });

  it("schema.sql memuat salinan migrasi yang sama", () => {
    // latihan_klaim_anon sudah diganti add_latihan_akses.sql dan latihan_mulai fix_latihan_soal_baru_dulu.sql; penjaga jalankan-ulang hanya ada di file migrasi.
    const fungsi = (s: string, n: string) => new RegExp(`CREATE OR REPLACE FUNCTION ${n}\\([\\s\\S]*?\\nEND \\$\\$;\\n`).exec(s)![0];
    const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
    const harap = [["latihan_mulai", "db/fix_latihan_soal_baru_dulu.sql"], ["latihan_klaim_anon", "db/add_latihan_akses.sql"]].reduce(
      (s, [n, f]) => s.replace(fungsi(sql, n), () => fungsi(baca(f), n)),
      sql.replace(/-- Dijalankan ulang di atas[\s\S]*?END \$cek\$;\n\n/, ""),
    );
    assert.ok(readFileSync("db/schema.sql", "utf8").replace(/\r\n/g, "\n").includes(harap));
  });
});

describe("migrasi anonimisasi (statis)", () => {
  const baca = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
  const sql = baca("db/add_trigger_anonim_data_latihan.sql");
  const tanpaKomentar = sql.replace(/^--.*$/gm, "");

  it("schema.sql memuat salinan migrasi yang sama (latihan_anonimkan_akun sudah diganti add_latihan_3a.sql)", () => {
    const fungsi = (t: string) => /CREATE OR REPLACE FUNCTION latihan_anonimkan_akun\([\s\S]*?\nEND \$\$;\n/.exec(t)![0];
    const harap = sql.replace(fungsi(sql), () => fungsi(baca("db/add_latihan_3a.sql")));
    assert.ok(baca("db/schema.sql").includes(harap));
  });

  it("gagal jelas bila tabel latihan belum ada, sebelum mengubah apa pun", () => {
    const syarat = tanpaKomentar.indexOf("to_regclass('public.latihan_sesi') IS NULL");
    assert.ok(syarat >= 0 && syarat < tanpaKomentar.indexOf("ALTER TABLE latihan_sesi"));
    assert.match(tanpaKomentar, /RAISE EXCEPTION 'Tabel latihan_\* belum ada/);
  });

  it("CHECK menerima 'dihapus'; trigger BEFORE DELETE ON users per baris; fungsi SECURITY DEFINER dengan pg_temp", () => {
    assert.match(tanpaKomentar, /pemilik_tipe IN \('anon', 'siswa', 'dihapus'\)/);
    assert.match(tanpaKomentar, /CREATE TRIGGER trg_latihan_anonimkan_akun\s+BEFORE DELETE ON users\s+FOR EACH ROW/);
    assert.match(tanpaKomentar, /DROP TRIGGER IF EXISTS trg_latihan_anonimkan_akun ON users;/);
    assert.equal(tanpaKomentar.match(/CREATE OR REPLACE FUNCTION/g)?.length, 2);
    assert.equal(tanpaKomentar.match(/^SECURITY DEFINER$/gm)?.length, 2);
    assert.equal(tanpaKomentar.match(/^SET search_path = public, pg_temp$/gm)?.length, 2);
  });

  it("EXECUTE dicabut dari PUBLIC, anon, authenticated; hanya fungsi RPC yang diberikan ke service_role", () => {
    assert.match(tanpaKomentar, /REVOKE ALL ON FUNCTION latihan_anonimkan_akun\(UUID\) FROM PUBLIC, anon, authenticated;/);
    assert.match(tanpaKomentar, /GRANT EXECUTE ON FUNCTION latihan_anonimkan_akun\(UUID\) TO service_role;/);
    assert.match(tanpaKomentar, /REVOKE ALL ON FUNCTION latihan_anonimkan_saat_akun_dihapus\(\) FROM PUBLIC, anon, authenticated;/);
    assert.doesNotMatch(tanpaKomentar, /GRANT EXECUTE ON FUNCTION latihan_anonimkan_saat_akun_dihapus/);
  });

  it("memutus semua pengenal: pemilik_id acak per baris, asal_anon_id NULL, sisa anon yang diklaim ikut, laju dibersihkan", () => {
    const pembaruan = tanpaKomentar.match(/UPDATE latihan_sesi\s+SET pemilik_tipe = 'dihapus', pemilik_id = gen_random_uuid\(\), asal_anon_id = NULL/g);
    assert.equal(pembaruan?.length, 2);
    assert.ok(
      tanpaKomentar.indexOf("WHERE pemilik_tipe = 'anon' AND pemilik_id = ANY (v_anon)") <
        tanpaKomentar.indexOf("WHERE pemilik_tipe = 'siswa' AND pemilik_id = p_user_id;"),
      "sisa sesi anonim harus dianonimkan sebelum asal_anon_id-nya hilang",
    );
    assert.match(tanpaKomentar, /DELETE FROM latihan_laju/);
    assert.doesNotMatch(tanpaKomentar, /DELETE FROM latihan_(sesi|jawaban)/);
  });

  it("fungsi kuota dan pemilihan soal menolak/tidak menghitung pemilik_tipe 'dihapus' (add_latihan_siswa.sql tidak berubah)", () => {
    const asal = baca("db/add_latihan_siswa.sql");
    assert.match(asal, /p_pemilik_tipe NOT IN \('anon', 'siswa'\)/);
    // Setiap pembacaan latihan_sesi di fungsi memfilter pemilik_tipe = parameter atau 'siswa'/'anon' tetap.
    assert.equal(asal.match(/s\.pemilik_tipe = p_pemilik_tipe AND s\.pemilik_id = p_pemilik_id/g)?.length, 4);
    assert.doesNotMatch(asal, /dihapus/);
  });

  it("rollback dan verify tersedia dan memuat uji transaksi yang dibatalkan", () => {
    const rb = baca("db/add_trigger_anonim_data_latihan_rollback.sql");
    assert.match(rb, /DROP TRIGGER IF EXISTS trg_latihan_anonimkan_akun ON users;/);
    assert.match(rb, /DROP FUNCTION IF EXISTS latihan_anonimkan_akun\(UUID\);/);
    const vf = baca("db/add_trigger_anonim_data_latihan_verify.sql");
    assert.match(vf, /\nBEGIN;\nDO \$\$[\s\S]*DELETE FROM users WHERE id = v_a;[\s\S]*\nROLLBACK;\n?$/);
  });
});

// ---- B2: sisa kuota & data halaman siswa --------------------------------------

const kuota = async (siapa: Siapa) => hasil(await rute.kuota.GET(permintaan(siapa)));
/** Kuki & header seperti yang diterima server component. */
const dariHalaman = (siapa: Siapa) => {
  const r = permintaan(siapa);
  return { kuki: r.cookies, kepala: r.headers };
};

describe("GET /api/latihan/kuota", () => {
  it("pengunjung baru: sisa penuh, tanpa cookie baru, tanpa memanggil latihan_mulai", async () => {
    const r = await kuota({});
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.kuota, { terpakai: 0, batas: KUOTA_LATIHAN.ANON, sisa: KUOTA_LATIHAN.ANON });
    assert.equal(r.res.headers.get("set-cookie"), null);
    assert.equal(r.res.headers.get("cache-control"), "private, no-store");
    assert.equal(panggilan("latihan_mulai").length, 0);
  });

  it("menghitung pemakaian per pemilik tanpa membuat sesi, juga saat ada sesi berjalan", async () => {
    await mulai(anonA);
    assert.deepEqual((await kuota(anonA)).body.kuota, { terpakai: 1, batas: 1, sisa: 0 });
    isiSesi(3, "siswa", SISWA);
    assert.deepEqual((await kuota(siswa)).body.kuota, { terpakai: 3, batas: 7, sisa: 4 });
    isiSesi(9, "siswa", SISWA);
    assert.equal((await kuota(siswa)).body.kuota.sisa, 0);
    assert.equal(db.latihan_sesi.length, 13);
    assert.ok(panggilan("latihan_mulai").slice(1).every((p) => p.args.p_batas_total === 0));
  });

  it("flag mati = 404; memakai batas laju atomik", async () => {
    await kuota(anonA);
    assert.ok([...laju.keys()].some((k) => k === `latihan-baca:anon:${ANON_A}`));
    laju.set(`latihan-baca:anon:${ANON_A}`, { jumlah: BATAS_LAJU_LATIHAN.baca.perPemilik, jendela: 3600 });
    assert.equal((await kuota(anonA)).status, 429);
    process.env.LATIHAN_SISWA_AKTIF = "";
    assert.equal((await kuota(anonA)).status, 404);
  });
});

describe("data halaman pilih subtes", () => {
  it("hanya subtes SNBT (tps & literasi), urut; sisa kuota ikut", async () => {
    const { kuki, kepala } = dariHalaman({});
    const r = await halaman.muatHalamanPilih(kuki, kepala);
    assert.ok(r.status === "ok");
    assert.deepEqual(r.subtes.map((s) => s.nama), ["Penalaran Umum", "Literasi"]);
    assert.deepEqual([r.kuota.sisa, r.siswa, r.perluKlaim], [1, false, false]);
  });

  it("perluKlaim hanya untuk siswa login yang masih membawa cookie anonim", async () => {
    const cek = async (siapa: Siapa) => {
      const { kuki, kepala } = dariHalaman(siapa);
      const r = await halaman.muatHalamanPilih(kuki, kepala);
      assert.ok(r.status === "ok");
      return [r.siswa, r.perluKlaim];
    };
    assert.deepEqual(await cek(anonA), [false, false]);
    assert.deepEqual(await cek(siswa), [true, false]);
    assert.deepEqual(await cek({ ...siswa, ...anonA }), [true, true]);
    assert.deepEqual(await cek({ sesi: { userId: MENTOR, role: "mentor" }, ...anonA }), [false, false]);
  });
});

describe("peringatan soal baru (muatSoalBaru)", () => {
  const ok = (data: unknown) => ({ data, error: null });
  const panggilan: unknown[] = [];
  const muat = (siapa: Siapa) => halaman.muatSoalBaru(dariHalaman(siapa).kuki);
  beforeEach(() => {
    panggilan.length = 0;
    fake.rpcHandlers.latihan_soal_baru = (a) => {
      panggilan.push(a);
      return ok(a.p_pemilik_id === SISWA ? [{ subtes_id: SUBTES_A, baru: 3 }, { subtes_id: SUBTES_B, baru: 0 }] : []);
    };
  });

  it("satu panggilan per halaman, identitas dari cookie, angka per subtes; tidak bocor antar pemilik", async () => {
    assert.deepEqual(await muat(siswa), { [SUBTES_A]: 3, [SUBTES_B]: 0 });
    assert.deepEqual(await muat(anonA), {});
    assert.deepEqual(panggilan, [
      { p_pemilik_tipe: "siswa", p_pemilik_id: SISWA, p_jumlah_gratis: SOAL_PER_LATIHAN },
      { p_pemilik_tipe: "anon", p_pemilik_id: ANON_A, p_jumlah_gratis: SOAL_PER_LATIHAN },
    ]);
  });

  it("pengunjung tanpa identitas tidak memanggil apa pun; fungsi belum dimigrasi atau galat = tanpa pesan", async () => {
    assert.deepEqual(await muat({}), {});
    assert.equal(panggilan.length, 0);
    for (const code of ["PGRST202", "XX000"]) {
      fake.rpcHandlers.latihan_soal_baru = () => ({ data: null, error: { code, message: "galat uji" } });
      assert.deepEqual(await muat(siswa), {}, code);
    }
  });
});

describe("ketersediaan subtes & sesi berjalan", () => {
  const muat = async (siapa: Siapa) => {
    const { kuki, kepala } = dariHalaman(siapa);
    const r = await halaman.muatHalamanPilih(kuki, kepala);
    assert.ok(r.status === "ok");
    return r;
  };

  it("tiap subtes hanya membawa boolean tersedia (minimal 1 soal terpublikasi), tanpa jumlah soal", async () => {
    db.subtes.push({ id: uuid(4), nama: "Penalaran Matematika", kategori: "tps" });
    db.soal_bank.push({ id: uuid(91), subtes_id: uuid(4), status: "draf" });
    const r = await muat({});
    assert.deepEqual(r.subtes, [
      { id: SUBTES_A, nama: "Penalaran Umum", tersedia: true },
      { id: uuid(4), nama: "Penalaran Matematika", tersedia: false },
      { id: SUBTES_B, nama: "Literasi", tersedia: true },
    ]);
  });

  it("sesi berjalan milik pemanggil saja, dengan hitungan jawaban dan tanpa isi soal", async () => {
    assert.deepEqual([(await muat({})).berjalan, (await muat({})).adaJawaban], [[], false]);
    const sesiId = (await mulai(anonA)).body.sesiId;
    let r = await muat(anonA);
    const awal = { sesiId, subtes: { id: SUBTES_A, nama: "Penalaran Umum" }, dijawab: 0, jumlahSoal: 3 };
    assert.deepEqual([r.berjalan, r.adaJawaban, r.kuota.sisa], [[awal], false, 0]);

    await jawab(anonA, sesiId, PG, { opsi: "A" });
    r = await muat(anonA);
    assert.deepEqual([r.berjalan, r.adaJawaban], [[{ ...awal, dijawab: 1 }], true]);
    assert.doesNotMatch(JSON.stringify(r), /RAHASIA|BOCOR|kunci|pembahasan/);

    for (const asing of [siswa, { anon: ANON_B }]) {
      const x = await muat(asing);
      assert.deepEqual([x.berjalan, x.adaJawaban], [[], false]);
    }

    await jawab(anonA, sesiId, MAJEMUK, { per_baris: { p1: 0, p2: 1 } });
    await jawab(anonA, sesiId, ISIAN, { rumpang: { r1: "1/2", r2: "x" } });
    r = await muat(anonA);
    assert.deepEqual([r.berjalan, r.adaJawaban], [[], true]);
  });

  it("gagal baca tabel = status gagal, bukan dianggap tidak punya sesi", async () => {
    for (const tabel of ["soal_bank", "latihan_sesi"]) {
      fake.gagal.add(tabel);
      const { kuki, kepala } = dariHalaman(anonA);
      assert.equal((await halaman.muatHalamanPilih(kuki, kepala)).status, "gagal", tabel);
      fake.gagal.delete(tabel);
    }
  });
});

describe("data kartu latihan di dashboard", () => {
  const kartu = (siapa: Siapa) => halaman.muatKartuLatihan(permintaan(siapa).cookies);
  const mentor: Siapa = { sesi: { userId: MENTOR, role: "mentor" } };

  it("hanya sesi siswa dengan saklar nyala; selain itu tidak ada kartu", async () => {
    assert.deepEqual(await kartu(siswa), { kuota: { terpakai: 0, batas: 7, sisa: 7 }, berjalan: null });
    const admin = { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: SISWA, role: "admin" })}` };
    // Akun siswa yang sedang memakai peran mentor/admin juga tidak mendapat kartu.
    const gandaMentor: Siapa = { sesi: { userId: SISWA, role: "mentor" } };
    for (const s of [{}, anonA, mentor, admin, gandaMentor]) assert.equal(await kartu(s), null);
    process.env.LATIHAN_SISWA_AKTIF = "";
    fake.rpcLog.length = 0;
    assert.equal(await kartu(siswa), null);
    assert.equal(fake.rpcLog.length, 0);
  });

  it("memakai hitungan jatah yang sama dengan /latihan; latihan berjalan tanpa isi soal", async () => {
    const sesiId = (await mulai(siswa)).body.sesiId;
    await jawab(siswa, sesiId, PG, { opsi: "A" });
    const r = await kartu(siswa);
    assert.deepEqual(r, {
      kuota: { terpakai: 1, batas: 7, sisa: 6 },
      berjalan: { sesiId, subtes: { id: SUBTES_A, nama: "Penalaran Umum" }, dijawab: 1, jumlahSoal: 3 },
    });
    assert.doesNotMatch(JSON.stringify(r), /RAHASIA|BOCOR|kunci|pembahasan/);
  });

  it("gagal baca = kartu disembunyikan, dashboard tidak ikut rusak", async () => {
    fake.gagal.add("latihan_sesi");
    assert.equal(await kartu(siswa), null);
  });
});

describe("data halaman latihan (muatan RSC)", () => {
  const muat = async (siapa: Siapa, sesiId: string) => {
    const { kuki, kepala } = dariHalaman(siapa);
    return halaman.muatHalamanSesi(kuki, kepala, sesiId);
  };

  it("soal belum dijawab tidak membawa kunci, pembahasan, atau gambar pembahasan", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    const awal = await muat(anonA, sesi);
    assert.ok(awal.status === "ok");
    assert.equal(awal.sesi.soal.length, 3);
    const kirim = JSON.stringify(awal);
    assert.doesNotMatch(kirim, /RAHASIA|BOCOR|pembahasan|"kunci"/);
    assert.ok(!ditandatangani.includes("pembahasan.png"));

    await jawab(anonA, sesi, MAJEMUK, { per_baris: { p1: 0, p2: 1 } });
    const lanjut = await muat(anonA, sesi);
    assert.ok(lanjut.status === "ok");
    const isi = JSON.stringify(lanjut);
    assert.match(isi, /RAHASIA-2 pembahasan/);
    assert.doesNotMatch(isi, /RAHASIA-1|RAHASIA-3/);
    for (const s of lanjut.sesi.soal) assert.equal(s.hasil === null, s.soalId !== MAJEMUK);
  });

  it("bukan pemilik / id ngawur = tidak_ada; flag batas laju dihormati", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    for (const [siapa, id] of [[{}, sesi], [{ anon: ANON_B }, sesi], [anonA, "bukan-uuid"], [anonA, uuid(9)]] as const) {
      assert.equal((await muat(siapa, id)).status, "tidak_ada");
    }
    laju.set(`latihan-baca:anon:${ANON_A}`, { jumlah: BATAS_LAJU_LATIHAN.baca.perPemilik, jendela: 3600 });
    assert.equal((await muat(anonA, sesi)).status, "terlalu_sering");
  });
});

describe("kunci sesudah dijawab: hanya bidang yang dikenal", () => {
  it("bidang tambahan di kunci (catatan internal) tidak ikut ke klien; kunci tetap benar", async () => {
    const sesi = (await mulai(anonA)).body.sesiId;
    const r = await jawab(anonA, sesi, PG, { opsi: "A" });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.soal.hasil.kunci, { v: 1, opsi: "C" });
    assert.ok(!r.teks.includes("RAHASIA-1 kunci"));
    const lagi = await baca(anonA, sesi);
    assert.ok(!lagi.teks.includes("RAHASIA-1 kunci"));
    assert.deepEqual(lagi.body.sesi.soal[0].hasil.kunci, { v: 1, opsi: "C" });
  });

  it("kunciAman per tipe: bidang dikenal dipertahankan, selebihnya dibuang", async () => {
    const { kunciAman } = await import("@/lib/latihan/muatan");
    const asing = { penulis: "BOCOR", catatan: "BOCOR", peninjau_id: "BOCOR" };
    assert.deepEqual(kunciAman("pilihan_ganda", { v: 1, opsi: "B", ...asing }), { v: 1, opsi: "B" });
    assert.deepEqual(kunciAman("majemuk_kompleks", { v: 1, per_baris: { p1: 0, p2: 1, p3: 7, p4: "x" }, ...asing }), {
      v: 1,
      per_baris: { p1: 0, p2: 1 },
    });
    assert.deepEqual(
      kunciAman("isian", {
        v: 1,
        rumpang: { r1: { diterima: ["1/2", 5, "0,5"], toleransi: "0,01", ...asing }, r2: { diterima: ["Jakarta"], toleransi: null, catatan: "BOCOR" } },
        ...asing,
      }),
      { v: 1, rumpang: { r1: { diterima: ["1/2", "0,5"], toleransi: "0,01" }, r2: { diterima: ["Jakarta"] } } },
    );
    assert.deepEqual(kunciAman("tipe_baru", { v: 1, opsi: "A", ...asing }), { v: 1 });
    assert.deepEqual(kunciAman("pilihan_ganda", null), { v: 1 });
    assert.ok(!JSON.stringify([kunciAman("isian", { rumpang: { r: { diterima: [], ...asing } }, ...asing })]).includes("BOCOR"));
  });

  it("penilai dan tampilan: kunci yang sudah disaring tetap dipakai apa adanya oleh tampilan hasil", async () => {
    const { barisIsi } = await import("@/lib/shared/latihan/klien");
    const { kunciAman } = await import("@/lib/latihan/muatan");
    const konten = { v: 1, opsi: [{ label: "A", teks: "satu" }, { label: "C", teks: "tiga" }] };
    const tampil = (k: unknown) => JSON.stringify(barisIsi("pilihan_ganda", konten, k));
    assert.equal(tampil(kunciAman("pilihan_ganda", { v: 1, opsi: "C", catatan: "X" })), tampil({ v: 1, opsi: "C" }));
  });
});

describe("Turnstile pada latihan anonim pertama", () => {
  const ENV_T = ["TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"] as const;
  const asli = Object.fromEntries(ENV_T.map((k) => [k, process.env[k]]));
  const fetchAsli = globalThis.fetch;
  let verifikasi: string[];
  let jaringanPutus: boolean;

  beforeEach(() => {
    process.env.TURNSTILE_SECRET_KEY = "rahasia-turnstile";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "kunci-situs";
    verifikasi = [];
    jaringanPutus = false;
    globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
      if (jaringanPutus) throw new Error("putus");
      const token = new URLSearchParams(String(init.body)).get("response") ?? "";
      verifikasi.push(token);
      return Response.json({ success: token === "token-sah" });
    }) as typeof fetch;
  });
  after(() => {
    globalThis.fetch = fetchAsli;
    for (const k of ENV_T) {
      if (asli[k] === undefined) delete process.env[k];
      else process.env[k] = asli[k];
    }
  });

  const mulaiDenganToken = async (siapa: Siapa, captchaToken?: string) =>
    hasil(await rute.mulai.POST(permintaan(siapa, captchaToken === undefined ? { subtesId: SUBTES_A } : { subtesId: SUBTES_A, captchaToken }, "POST")));
  const kunciAnonBaru = () => [...laju.keys()].filter((k) => k.startsWith("latihan-anon-baru:ip:"));

  it("anon tanpa cookie ditolak tanpa token: tidak ada identitas, cookie, sesi, maupun hitungan per IP", async () => {
    for (const token of [undefined, "", "token-palsu"]) {
      const r = await mulaiDenganToken({}, token);
      assert.equal(r.status, 400, String(token));
      assert.equal(r.body.kode, "captcha");
      assert.match(r.body.error, /Pemeriksaan keamanan/);
      assert.ok(!r.res.headers.get("set-cookie"));
    }
    assert.equal(panggilan("latihan_mulai").length, 0);
    assert.deepEqual(kunciAnonBaru(), []);
  });

  it("token valid menerbitkan identitas anon; token sekali pakai diperiksa ke Cloudflare", async () => {
    const r = await mulaiDenganToken({}, "token-sah");
    assert.equal(r.status, 200);
    assert.match(r.res.headers.get("set-cookie") ?? "", /__Host-dm_latihan_anon=/);
    assert.deepEqual(verifikasi, ["token-sah"]);
    assert.equal(kunciAnonBaru().length, 1);
  });

  it("Cloudflare tidak bisa dihubungi: 503 ramah, tidak diloloskan", async () => {
    jaringanPutus = true;
    const catat = mock.method(console, "error", () => {});
    const r = await mulaiDenganToken({}, "token-sah");
    catat.mock.restore();
    assert.equal(r.status, 503);
    assert.equal(r.body.kode, "captcha");
    assert.ok(!r.res.headers.get("set-cookie"));
    assert.equal(panggilan("latihan_mulai").length, 0);
  });

  it("anon dengan cookie sah dan siswa login tidak diminta token", async () => {
    assert.equal((await mulaiDenganToken(anonA)).status, 200);
    assert.equal((await mulaiDenganToken(siswa)).status, 200);
    assert.deepEqual(verifikasi, []);
  });

  it("kunci Turnstile kosong: tanpa pemeriksaan, perilaku seperti sebelumnya", async () => {
    for (const k of ENV_T) delete process.env[k];
    const r = await mulaiDenganToken({});
    assert.equal(r.status, 200);
    assert.deepEqual(verifikasi, []);
    process.env.TURNSTILE_SECRET_KEY = "rahasia";
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY; // salah satu saja = tidak aktif
    assert.equal((await mulaiDenganToken({})).status, 200);
    assert.deepEqual(verifikasi, []);
  });

  it("halaman pilih subtes: perluCaptcha hanya untuk pengunjung tanpa identitas, dan hanya bila aktif", async () => {
    const cek = async (siapa: Siapa) => {
      const { kuki, kepala } = dariHalaman(siapa);
      const r = await halaman.muatHalamanPilih(kuki, kepala);
      assert.ok(r.status === "ok");
      return r.perluCaptcha;
    };
    assert.equal(await cek({}), true);
    assert.equal(await cek(anonA), false);
    assert.equal(await cek(siswa), false);
    delete process.env.TURNSTILE_SECRET_KEY;
    assert.equal(await cek({}), false);
  });

  it("alur klien: token ikut di kiriman pertama, kode 'captcha' jadi pesan ramah", async () => {
    const { buatAlurLatihan, tafsirMulai } = await import("@/lib/shared/latihan/klien");
    const kiriman: unknown[] = [];
    const alur = buatAlurLatihan({
      perluKlaim: false,
      ambil: async (_u, init) => {
        kiriman.push(JSON.parse(String(init?.body)));
        return Response.json({ success: false, kode: "captcha", error: "Pemeriksaan keamanan belum berhasil. Coba lagi, ya." }, { status: 400 });
      },
    });
    const r = await alur.pilih({ id: SUBTES_A, nama: "PU", tersedia: true }, [], "token-sah");
    assert.deepEqual(kiriman, [{ subtesId: SUBTES_A, captchaToken: "token-sah" }]);
    assert.deepEqual(r, { aksi: "captcha", teks: "Pemeriksaan keamanan belum berhasil. Coba lagi, ya." });
    await alur.pilih({ id: SUBTES_A, nama: "PU", tersedia: true }, []);
    assert.deepEqual(kiriman[1], { subtesId: SUBTES_A });
    assert.deepEqual(tafsirMulai(400, { kode: "captcha" }).aksi, "pesan");
  });
});

describe("hapus akun & unduh data: data latihan", () => {
  const LAIN = uuid(61);
  const ANON_B = uuid(52);
  const kukiSiswa = (id = SISWA) => `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: id, role: "student" })}`;
  const req = (metode: "GET" | "POST", cookie: string) =>
    new NextRequest("http://localhost/api/pengaturan/x", {
      method: metode,
      headers: { cookie, "content-type": "application/json" },
      ...(metode === "POST" ? { body: "{}" } : {}),
    });

  function sebarData() {
    db.users = [
      { id: SISWA, nama: "Siswa Uji", email: "siswa@contoh.id", permintaan_hapus_akun: false },
      { id: LAIN, nama: "Siswa Lain", email: "lain@contoh.id", permintaan_hapus_akun: false },
    ];
    db.user_roles.push({ user_id: LAIN, role_type: "student", status: "active" });
    const sesi = (id: string, pemilik_tipe: string, pemilik_id: string, ekstra: Row = {}) =>
      db.latihan_sesi.push({ id, pemilik_tipe, pemilik_id, subtes_id: SUBTES_A, status: "selesai", jumlah_soal: 1, dibuat_pada: "2026-12-01T10:00:00Z", selesai_pada: "2026-12-01T10:05:00Z", ...ekstra });
    sesi(uuid(3001), "siswa", SISWA); // milik sendiri
    sesi(uuid(3002), "siswa", SISWA, { asal_anon_id: ANON_A }); // hasil klaim
    sesi(uuid(3003), "anon", ANON_A); // sisa anon dari browser yang diklaim
    sesi(uuid(3004), "siswa", LAIN); // orang lain
    sesi(uuid(3005), "anon", ANON_B); // anon lain, tidak terkait
    sesi(uuid(3006), "siswa", LAIN, { asal_anon_id: ANON_B });
    for (const id of [3001, 3002, 3003, 3004, 3005, 3006]) {
      db.latihan_jawaban.push({ sesi_id: uuid(id), soal_id: PG, urutan: 1, jawaban: { opsi: "A" }, benar: false, dijawab_pada: "2026-12-01T10:01:00Z" });
    }
  }

  const MILIK_SISWA = [uuid(3001), uuid(3002), uuid(3003)]; // sesi sendiri, hasil klaim, sisa anon yang diklaim
  const salinanLain = () => JSON.stringify(db.latihan_sesi.filter((s) => !MILIK_SISWA.includes(s.id as string)));
  const anonim = () => db.latihan_sesi.filter((s) => MILIK_SISWA.includes(s.id as string));

  it("hapus akun MENGANONIMKAN (bukan menghapus) latihan akun itu, juga sisa anon yang diklaim; milik orang lain utuh", async () => {
    sebarData();
    const lain = salinanLain();
    const { POST } = await import("@/app/api/pengaturan/hapus-akun/route");
    const res = await POST(req("POST", kukiSiswa()));
    assert.equal(res.status, 200);
    assert.equal(db.latihan_sesi.length, 6, "tidak ada sesi yang dihapus");
    assert.equal(db.latihan_jawaban.length, 6, "jawaban untuk statistik tetap ada");
    assert.equal(anonim().length, 3);
    for (const s of anonim()) {
      assert.equal(s.pemilik_tipe, "dihapus");
      assert.equal(s.asal_anon_id, null);
      assert.equal(s.status, "selesai", "isi sesi selain pengenal tidak berubah");
      assert.equal(s.subtes_id, SUBTES_A);
    }
    assert.equal(salinanLain(), lain, "sesi milik orang lain tidak disentuh");
    assert.equal(db.users[0].permintaan_hapus_akun, true);
    assert.equal(db.users[1].permintaan_hapus_akun, false);
  });

  it("tidak ada pengenal akun atau browser anonim yang tersisa; pemilik_id acak dan berbeda per baris", async () => {
    sebarData();
    const { POST } = await import("@/app/api/pengaturan/hapus-akun/route");
    await POST(req("POST", kukiSiswa()));
    const teks = JSON.stringify(anonim());
    assert.ok(!teks.includes(SISWA) && !teks.includes(ANON_A), "id akun / id anonim masih tertinggal");
    assert.equal(new Set(anonim().map((s) => s.pemilik_id)).size, 3);
    for (const s of anonim()) assert.ok(isUuid(s.pemilik_id));
  });

  it("baris dianonimkan tidak dihitung kuota atau 'lanjutkan' siapa pun, juga pemilik lama", async () => {
    sebarData();
    const { POST } = await import("@/app/api/pengaturan/hapus-akun/route");
    await POST(req("POST", kukiSiswa()));
    for (const [tipe, id] of [["siswa", SISWA], ["anon", ANON_A], ["siswa", LAIN], ["anon", ANON_B]] as const) {
      const r = (await fake.rpc("latihan_mulai", { p_pemilik_tipe: tipe, p_pemilik_id: id, p_subtes_id: SUBTES_TANPA_SOAL, p_jumlah: 5, p_batas_total: 7 })).data as Row;
      const harap = id === LAIN || id === ANON_B ? 2 : 0; // LAIN: 3004 + 3006; ANON_B: 3005 (anon) + 3006 (asal_anon_id)
      assert.equal(r.terpakai, harap, `${tipe} ${id}`);
    }
  });

  it("jalur cadangan: latihan_laju yang berkunci id akun / anon yang diklaim dihapus, milik orang lain tetap", async () => {
    sebarData();
    db.latihan_laju = [
      { kunci: `latihan-mulai:siswa:${SISWA}` },
      { kunci: `latihan-jawab:anon:${ANON_A}` },
      { kunci: `ganti-password:akun:${SISWA}` },
      { kunci: `buat-password:akun:${SISWA}` },
      { kunci: `latihan-mulai:siswa:${LAIN}` },
      { kunci: `latihan-mulai:anon:${ANON_B}` },
      { kunci: "latihan-mulai:ip:abcdef" },
    ];
    const { POST } = await import("@/app/api/pengaturan/hapus-akun/route");
    await POST(req("POST", kukiSiswa()));
    assert.deepEqual(
      db.latihan_laju.map((l) => l.kunci),
      [`latihan-mulai:siswa:${LAIN}`, `latihan-mulai:anon:${ANON_B}`, "latihan-mulai:ip:abcdef"],
    );
  });

  it("memakai fungsi SQL bersama bila ada: satu RPC, tanpa menyentuh tabel lewat kode", async () => {
    sebarData();
    fake.rpcHandlers.latihan_anonimkan_akun = () => ({ data: 3, error: null });
    const { POST } = await import("@/app/api/pengaturan/hapus-akun/route");
    assert.equal((await POST(req("POST", kukiSiswa()))).status, 200);
    assert.deepEqual(panggilan("latihan_anonimkan_akun").map((p) => p.args), [{ p_user_id: SISWA }]);
    assert.equal(fake.tulisan("update", "latihan_sesi").length, 0);
    assert.equal(fake.tulisan("delete", "latihan_sesi").length, 0);
    assert.equal(db.users[0].permintaan_hapus_akun, true);
  });

  it("anonimisasi gagal: permintaan belum tercatat, jadi bisa diulang (fungsi SQL maupun jalur cadangan)", async () => {
    const { POST } = await import("@/app/api/pengaturan/hapus-akun/route");
    const catat = mock.method(console, "error", () => {});
    try {
      sebarData();
      fake.rpcHandlers.latihan_anonimkan_akun = () => ({ data: null, error: { code: "XX000", message: "galat tiruan" } });
      assert.equal((await POST(req("POST", kukiSiswa()))).status, 500);
      assert.equal(db.users[0].permintaan_hapus_akun, false);
      delete fake.rpcHandlers.latihan_anonimkan_akun;

      fake.gagal.add("latihan_sesi:update");
      assert.equal((await POST(req("POST", kukiSiswa()))).status, 500);
      assert.equal(db.users[0].permintaan_hapus_akun, false);
    } finally {
      catat.mock.restore();
    }
    fake.gagal.clear();
    assert.equal((await POST(req("POST", kukiSiswa()))).status, 200);
    assert.equal(anonim().filter((s) => s.pemilik_tipe === "dihapus").length, 3);
  });

  it("jalur cadangan gagal di tengah: sisa anon yang diklaim didahulukan, jadi pengulangan menjangkau semuanya", async () => {
    sebarData();
    const { POST } = await import("@/app/api/pengaturan/hapus-akun/route");
    fake.gagalMulaiKe.set("latihan_sesi:update", 2);
    const catat = mock.method(console, "error", () => {});
    assert.equal((await POST(req("POST", kukiSiswa()))).status, 500);
    catat.mock.restore();
    assert.equal(db.latihan_sesi.find((s) => s.id === uuid(3003))?.pemilik_tipe, "dihapus", "sisa anon lebih dulu");
    assert.equal(db.latihan_sesi.find((s) => s.id === uuid(3002))?.asal_anon_id, ANON_A, "klaim belum tersentuh");
    fake.gagalMulaiKe.clear();
    assert.equal((await POST(req("POST", kukiSiswa()))).status, 200);
    assert.deepEqual(anonim().map((s) => s.pemilik_tipe), ["dihapus", "dihapus", "dihapus"]);
    assert.ok(!JSON.stringify(anonim()).includes(ANON_A));
  });

  it("akun tanpa latihan: hapus tetap berhasil; milik akun lain tidak tersentuh", async () => {
    sebarData();
    const { POST } = await import("@/app/api/pengaturan/hapus-akun/route");
    const sebelum = JSON.stringify(db.latihan_sesi.filter((s) => MILIK_SISWA.includes(s.id as string)));
    db.latihan_sesi = db.latihan_sesi.filter((s) => s.pemilik_id !== LAIN && s.asal_anon_id !== ANON_B);
    assert.equal((await POST(req("POST", kukiSiswa(LAIN)))).status, 200);
    assert.equal(JSON.stringify(db.latihan_sesi.filter((s) => MILIK_SISWA.includes(s.id as string))), sebelum);
  });

  it("tabel latihan belum ada: hapus akun tetap berhasil (fungsi SQL, jalur cadangan, dan tabel hilang di tengah)", async () => {
    const { POST } = await import("@/app/api/pengaturan/hapus-akun/route");
    const { supabaseServer } = await import("@/lib/supabase/server");
    const asli = fake.from;
    const hilang = (kode: string) => {
      const q: unknown = new Proxy({}, {
        get: (_t, k) => (k === "then" ? (f: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: kode, message: "tabel tidak ada" } }).then(f) : () => q),
      });
      return q;
    };
    for (const kode of ["42P01", "PGRST205"]) {
      sebarData();
      db.users[0].permintaan_hapus_akun = false;
      // (1) fungsi SQL ada tetapi tabelnya tidak.
      fake.rpcHandlers.latihan_anonimkan_akun = () => ({ data: null, error: { code: kode, message: "tabel tidak ada" } });
      assert.equal((await POST(req("POST", kukiSiswa()))).status, 200, `rpc ${kode}`);
      assert.equal(db.users[0].permintaan_hapus_akun, true);
      // (2) fungsi SQL belum dipasang dan semua tabel latihan belum ada.
      db.users[0].permintaan_hapus_akun = false;
      delete fake.rpcHandlers.latihan_anonimkan_akun;
      Object.assign(supabaseServer as unknown as Record<string, unknown>, {
        from: (t: string) => (t.startsWith("latihan_") ? hilang(kode) : asli(t)),
      });
      try {
        assert.equal((await POST(req("POST", kukiSiswa()))).status, 200, `cadangan ${kode}`);
      } finally {
        Object.assign(supabaseServer as unknown as Record<string, unknown>, { from: (t: string) => fake.from(t) });
      }
      assert.equal(db.users[0].permintaan_hapus_akun, true);
    }
  });

  it("unduh data memuat ringkasan latihan sendiri, tanpa kunci, pembahasan, atau soal; milik orang lain tidak ikut", async () => {
    sebarData();
    const { GET } = await import("@/app/api/pengaturan/unduh-data/route");
    const res = await GET(req("GET", kukiSiswa()));
    assert.equal(res.status, 200);
    const teks = await res.text();
    const isi = JSON.parse(teks);
    assert.equal(isi.latihanSiswa.length, 2);
    assert.deepEqual(isi.latihanSiswa[0], {
      tanggal: "2026-12-01T10:00:00Z",
      subtes: "Penalaran Umum",
      status: "selesai",
      selesaiPada: "2026-12-01T10:05:00Z",
      jumlahSoal: 1,
      jawaban: [{ urutan: 1, jawabanmu: { opsi: "A" }, benar: false, dijawabPada: "2026-12-01T10:01:00Z" }],
    });
    assert.doesNotMatch(teks, /RAHASIA|"kunci"|"pembahasan"|soal_id|redaksi|lain@contoh/);
  });

  it("unduh data akun tanpa latihan: daftar kosong", async () => {
    sebarData();
    db.latihan_sesi.length = 0;
    const { GET } = await import("@/app/api/pengaturan/unduh-data/route");
    const isi = JSON.parse(await (await GET(req("GET", kukiSiswa()))).text());
    assert.deepEqual(isi.latihanSiswa, []);
  });
});

describe("subtes yang boleh dilatih", () => {
  it("subtes di luar kategori SNBT atau yang tidak ada = 400 ramah, tanpa identitas, cookie, sesi, maupun hitungan", async () => {
    for (const id of [SUBTES_KOSONG, uuid(99)]) {
      for (const siapa of [{}, anonA, siswa]) {
        const r = await mulai(siapa, id);
        assert.equal(r.status, 400);
        assert.equal(r.body.error, "Pilih subtes yang valid.");
        assert.ok(!r.res.headers.get("set-cookie"));
      }
    }
    assert.equal(panggilan("latihan_mulai").length, 0);
    assert.equal(db.latihan_sesi.length, 0);
    assert.ok([...laju.keys()].every((k) => !k.startsWith("latihan-anon-baru:") && !k.startsWith("latihan-akun-baru")));
  });

  it("subtes yang ditampilkan di halaman pilih (tps & literasi) tetap bisa dimulai", async () => {
    for (const id of [SUBTES_A, SUBTES_B]) assert.equal((await mulai(anonA, id)).status === 200 || (await mulai(siswa, id)).status === 200, true);
  });

  it("daftar yang dicek rute sama persis dengan daftar yang ditampilkan UI", async () => {
    const { daftarSubtesLatihan, subtesBolehDilatih } = await import("@/lib/latihan/server");
    const tampil = await daftarSubtesLatihan();
    assert.ok(tampil !== "gagal");
    for (const { id } of db.subtes.map((x) => ({ id: x.id as string }))) {
      assert.equal(await subtesBolehDilatih(id), tampil.some((t) => t.id === id), id);
    }
  });

  it("galat database saat memeriksa subtes = 500, tidak diloloskan", async () => {
    fake.gagal.add("subtes:select");
    const catat = mock.method(console, "error", () => {});
    const r = await mulai(siswa);
    catat.mock.restore();
    assert.equal(r.status, 500);
    assert.equal(panggilan("latihan_mulai").length, 0);
  });
});

describe("pemegang akses berbayar", () => {
  const penghitungAkunBaru = () => [...laju.keys()].filter((k) => k.startsWith("latihan-akun-baru"));

  it("tidak dihitung pada batas akun baru per IP; subtes tanpa akses tetap dihitung", async () => {
    fake.rpcHandlers.latihan_akses_berlaku = () => ({
      data: [{ cakupan: "subtes", subtes_id: SUBTES_A, berakhir_pada: null }],
      error: null,
    });
    assert.equal((await mulai(siswa)).status, 200);
    assert.deepEqual(penghitungAkunBaru(), []);
    db.latihan_sesi.length = 0;
    await mulai(siswa, SUBTES_B);
    assert.equal(penghitungAkunBaru().length, 2);
  });
});

describe("PR 3a: kuota bonus, batas jawab per jam, data akses di Unduh Data", () => {
  const ok = (data: unknown) => ({ data, error: null });
  const LAIN = uuid(61);
  const ADMIN_RAHASIA = uuid(62);
  const kukiSiswa = () => `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: SISWA, role: "student" })}`;
  const req = (metode: "GET", cookie: string) =>
    new NextRequest("http://localhost/api/pengaturan/x", { method: metode, headers: { cookie, "content-type": "application/json" } });
  /** latihan_mulai dijawab 'hasil' untuk mulai sungguhan; probe sisa jatah (batas 0, dipakai dasbor) tetap lewat tiruan bawaan. */
  const jawabMulai = (hasil: Record<string, unknown>) => {
    const bawaan = fake.rpcHandlers.latihan_mulai;
    fake.rpcHandlers.latihan_mulai = (a) => (a.p_batas_total === 0 ? bawaan(a) : ok(hasil));
  };
  const akses = (sumber: string, lain: Record<string, unknown> = {}) => ({
    akses_id: uuid(7000),
    cakupan: "subtes",
    subtes_id: SUBTES_A,
    tingkat: "reguler",
    sumber,
    berakhir_pada: sumber === "bayar" ? null : "2027-02-01T00:00:00Z",
    ...lain,
  });

  it("kuota_bonus_habis = 403 ramah tanpa sesi baru; tombol paket hanya bila saklar penjualan menyala", async () => {
    jawabMulai({ status: "kuota_bonus_habis", terpakai: 2, bonus_kuota: 30, bonus_sisa: 0 });
    const sebelum = db.latihan_sesi.length;
    const r = await mulai(siswa);
    assert.deepEqual([r.status, r.body.kode, r.body.error], [403, "kuota_bonus_habis", "Kuota bonus subtes ini sudah terpakai."]);
    assert.deepEqual(r.body.bonus, { kuota: 30, sisa: 0 });
    assert.equal(r.body.tawarkanPaket, false);
    assert.equal(db.latihan_sesi.length, sebelum);
    const { tafsirMulai } = await import("@/lib/shared/latihan/klien");
    assert.deepEqual(tafsirMulai(r.status, r.body), { aksi: "bonus_habis", teks: "Kuota bonus subtes ini sudah terpakai.", paket: false });
    // Tombol paket mengikuti Penjualan aktif di database (cache singkat dikosongkan agar perubahan terbaca).
    const { kosongkanCacheSingkat } = await import("@/lib/cache/cacheSingkat");
    (db.pengaturan_latihan ??= []).splice(0, db.pengaturan_latihan.length, { penjualan_aktif: true });
    kosongkanCacheSingkat();
    try {
      const nyala = await mulai(siswa);
      assert.equal(nyala.body.tawarkanPaket, true);
      assert.deepEqual(tafsirMulai(nyala.status, nyala.body), { aksi: "bonus_habis", teks: "Kuota bonus subtes ini sudah terpakai.", paket: true });
    } finally {
      db.pengaturan_latihan.splice(0, db.pengaturan_latihan.length);
      kosongkanCacheSingkat();
    }
  });

  it("sesi bonus mengembalikan sisa kuota; sesi biasa tidak memuat info bonus", async () => {
    jawabMulai({ status: "dimulai", sesi_id: uuid(7100), stok_menipis: false, terpakai: 1, bonus_kuota: 30, bonus_sisa: 25 });
    assert.deepEqual((await mulai(siswa)).body.bonus, { kuota: 30, sisa: 25 });
    jawabMulai({ status: "dimulai", sesi_id: uuid(7101), stok_menipis: false, terpakai: 1 });
    assert.ok(!("bonus" in (await mulai(siswa)).body));
  });

  it("batas jawab per jam: 150 untuk gratis, anon, dan bonus kelas; 400 untuk pemegang akses berbayar atau pemberian Admin", async () => {
    assert.equal(batasJawabPerJam([]), BATAS_LAJU_LATIHAN.jawab.perPemilik);
    assert.equal(batasJawabPerJam(["bonus_kelas"]), 150);
    assert.equal(batasJawabPerJam(["bonus_kelas", "bayar"]), BATAS_JAWAB_PER_JAM_BERBAYAR);
    assert.equal(batasJawabPerJam(["admin"]), 400);
    assert.equal(BATAS_JAWAB_PER_JAM_BERBAYAR, 400);

    const sesi = (await mulai(siswa)).body.sesiId;
    const kunci = `latihan-jawab:siswa:${SISWA}`;
    const coba = async (jumlahSebelum: number) => {
      laju.set(kunci, { jumlah: jumlahSebelum, jendela: 3600 });
      const r = await jawab(siswa, sesi, PG, { opsi: "A" });
      return { status: r.status, batas: panggilan("latihan_batas_laju").filter((p) => p.args.p_kunci === kunci).at(-1)!.args.p_batas };
    };
    // Gratis (tanpa akses): tetap 150.
    assert.deepEqual(await coba(150), { status: 429, batas: 150 });
    // Hanya bonus kelas: tetap 150.
    fake.rpcHandlers.latihan_akses_berlaku = () => ok([akses("bonus_kelas")]);
    assert.deepEqual(await coba(150), { status: 429, batas: 150 });
    // Bayar atau Admin: 400.
    for (const sumber of ["bayar", "admin"]) {
      fake.rpcHandlers.latihan_akses_berlaku = () => ok([akses(sumber)]);
      const lolos = await coba(399);
      assert.equal(lolos.batas, 400, sumber);
      assert.notEqual(lolos.status, 429, sumber);
      assert.equal((await coba(400)).status, 429, sumber);
    }
    // Gagal membaca akses: kembali ke batas standar (aman).
    fake.rpcHandlers.latihan_akses_berlaku = () => ({ data: null, error: { message: "galat tiruan" } });
    assert.deepEqual(await coba(150), { status: 429, batas: 150 });
    // Anonim tidak pernah memakai batas berbayar.
    const sesiAnon = (await mulai(anonA)).body.sesiId;
    const kunciAnon = `latihan-jawab:anon:${ANON_A}`;
    laju.set(kunciAnon, { jumlah: 150, jendela: 3600 });
    assert.equal((await jawab(anonA, sesiAnon, PG, { opsi: "A" })).status, 429);
  });

  it("pembatas kasar jawab (400/jam per pemilik) dipasang SEBELUM akses dibaca; pembatas sesuai tingkat tetap berlaku sesudahnya", async () => {
    const sesi = (await mulai(siswa)).body.sesiId;
    const kasar = `latihan-jawab-kasar:siswa:${SISWA}`;
    const tingkat = `latihan-jawab:siswa:${SISWA}`;
    const rpcAkses = () => panggilan("latihan_akses_berlaku").length;
    // Di atas batas kasar: 429 tanpa RPC akses sama sekali.
    laju.set(kasar, { jumlah: BATAS_JAWAB_KASAR_PER_JAM, jendela: 3600 });
    const sebelum = rpcAkses();
    assert.equal((await jawab(siswa, sesi, PG, { opsi: "A" })).status, 429);
    assert.equal(rpcAkses(), sebelum, "RPC akses tidak dipanggil saat dibatasi kasar");
    assert.equal(BATAS_JAWAB_KASAR_PER_JAM, 400);
    // Di bawah batas kasar: akses dibaca, lalu pembatas tingkat (150 untuk gratis) menolak.
    laju.set(kasar, { jumlah: 10, jendela: 3600 });
    laju.set(tingkat, { jumlah: 150, jendela: 3600 });
    assert.equal((await jawab(siswa, sesi, PG, { opsi: "A" })).status, 429);
    assert.ok(rpcAkses() > sebelum, "akses dibaca sesudah lolos pembatas kasar");
    // Kunci tersendiri: pembatas kasar tidak menggandakan hitungan pembatas tingkat.
    assert.notEqual(kasar, tingkat);
    // Anonim juga dibatasi kasar.
    const sesiAnon = (await mulai(anonA)).body.sesiId;
    laju.set(`latihan-jawab-kasar:anon:${ANON_A}`, { jumlah: 400, jendela: 3600 });
    assert.equal((await jawab(anonA, sesiAnon, PG, { opsi: "A" })).status, 429);
  });

  it("Unduh Data memuat akses sendiri (cakupan, tingkat, sumber, mulai, berakhir, status, dicabut) dan kuota bonus; tanpa alasan Admin atau data orang lain", async () => {
    const baris = (id: string, user_id: string, lain: Row) => ({
      id, user_id, cakupan: "subtes", subtes_id: SUBTES_A, tingkat: "reguler", sumber: "bayar", mulai_pada: "2026-10-01T00:00:00Z",
      berakhir_pada: null, dicabut_pada: null, dicabut_alasan: null, payment_id: uuid(8500), dibuat_oleh: ADMIN_RAHASIA, ...lain,
    });
    db.users = [{ id: SISWA, nama: "Siswa Uji", email: "siswa@contoh.id", permintaan_hapus_akun: false }];
    db.latihan_akses = [
      baris(uuid(8001), SISWA, {}),
      baris(uuid(8002), SISWA, { sumber: "bonus_kelas", cakupan: "semua", subtes_id: null, payment_id: null, berakhir_pada: null }),
      baris(uuid(8003), SISWA, { sumber: "admin", tingkat: "hots", berakhir_pada: "2026-11-01T00:00:00Z", dicabut_pada: "2026-10-15T00:00:00Z", dicabut_alasan: "RAHASIA internal Admin" }),
      baris(uuid(8004), SISWA, { sumber: "admin", berakhir_pada: "2026-10-20T00:00:00Z" }),
      baris(uuid(8005), LAIN, { subtes_id: SUBTES_B }),
    ];
    fake.rpcHandlers.latihan_akses_berlaku = () =>
      ok([akses("bayar", { akses_id: uuid(8001) }), akses("bonus_kelas", { akses_id: uuid(8002), cakupan: "semua", subtes_id: null, berakhir_pada: "2027-01-15T00:00:00Z" })]);
    fake.rpcHandlers.latihan_bonus_ringkas = () => ok([{ subtes_id: SUBTES_A, terpakai: 12, kuota: 30, sisa: 18 }]);
    const { GET } = await import("@/app/api/pengaturan/unduh-data/route");
    const res = await GET(req("GET", kukiSiswa()));
    assert.equal(res.status, 200);
    const teks = await res.text();
    const isi = JSON.parse(teks);
    assert.deepEqual(
      isi.aksesLatihan.akses.map((a: Row) => [a.cakupan, a.tingkat, a.sumber, a.berakhirPada, a.status, a.dicabut]),
      [
        ["Penalaran Umum", "reguler", "bayar", null, "aktif", false],
        ["Semua subtes", "reguler", "bonus_kelas", "2027-01-15T00:00:00Z", "aktif", false],
        ["Penalaran Umum", "hots", "admin", "2026-11-01T00:00:00Z", "dicabut", true],
        ["Penalaran Umum", "reguler", "admin", "2026-10-20T00:00:00Z", "berakhir", false],
      ],
    );
    assert.equal(isi.aksesLatihan.akses[0].mulaiPada, "2026-10-01T00:00:00Z");
    assert.deepEqual(isi.aksesLatihan.kuotaBonus, [{ subtes: "Penalaran Umum", terpakai: 12, kuota: 30 }]);
    assert.doesNotMatch(teks, /RAHASIA|payment_id|dibuat_oleh|alasan|lain@contoh/i);
    assert.equal(isi.aksesLatihan.akses.length, 4, "akses orang lain tidak ikut");
  });

  it("Unduh Data tanpa akses: daftar kosong, tanpa galat", async () => {
    db.users = [{ id: SISWA, nama: "Siswa Uji", email: "siswa@contoh.id", permintaan_hapus_akun: false }];
    const { GET } = await import("@/app/api/pengaturan/unduh-data/route");
    const isi = JSON.parse(await (await GET(req("GET", kukiSiswa()))).text());
    assert.deepEqual(isi.aksesLatihan, { akses: [], kuotaBonus: [] });
  });
});

describe("komposisi kesulitan", () => {
  const argumen = () => panggilan("latihan_mulai").at(-1)!.args;

  it("latihan gratis: tanpa komposisi, dan p_komposisi tidak dikirim (jalan juga di database lama)", async () => {
    assert.equal(KOMPOSISI_LATIHAN.gratis, null);
    assert.equal((await mulai(siswa)).status, 200);
    assert.ok(!("p_komposisi" in argumen()));
  });

  it("komposisi yang diberikan diteruskan ke latihan_mulai", async () => {
    const { mulaiLatihan } = await import("@/lib/latihan/server");
    await mulaiLatihan({ tipe: "siswa", id: SISWA }, SUBTES_A, { mudah: 2, sedang: 2, hots: 1 });
    assert.deepEqual(argumen().p_komposisi, { mudah: 2, sedang: 2, hots: 1 });
  });
});

describe("riwayat latihan di dashboard", () => {
  const SISWA_B = uuid(43);
  const siswaB: Siapa = { sesi: { userId: SISWA_B, role: "student" } };

  beforeEach(() => {
    fake = buatFakeSupabase(db, { urut: true });
    pasangRpc();
    db.user_roles.push({ user_id: SISWA_B, role_type: "student", status: "active" });
  });

  const rinci = (siapa: Siapa, sesiId: string) => {
    const r = permintaan(siapa);
    return halaman.muatRiwayatSesi(r.cookies, r.headers, sesiId);
  };
  const muatRiwayat = (siapa: Siapa, hal?: string) => {
    const r = permintaan(siapa);
    return halaman.muatHalamanRiwayat(r.cookies, r.headers, hal);
  };
  const riwayat = async (siapa: Siapa, hal?: string) => {
    const d = await muatRiwayat(siapa, hal);
    assert.ok(d.status === "ok");
    return d;
  };
  /** Sesi selesai ke-n (makin besar makin baru) dengan `benar` dari 5. */
  const tanam = (n: number, pemilik: string, benar = 0) => {
    const id = uuid(3000 + n);
    const kapan = `2026-11-${String(n).padStart(2, "0")}T03:00:00Z`;
    db.latihan_sesi.push({ id, pemilik_tipe: "siswa", pemilik_id: pemilik, subtes_id: SUBTES_B, status: "selesai", jumlah_soal: 5, dibuat_pada: kapan, selesai_pada: kapan });
    for (let i = 0; i < 5; i++) db.latihan_jawaban.push({ sesi_id: id, soal_id: uuid(4000 + i), urutan: i + 1, benar: i < benar, dijawab_pada: kapan });
    return id;
  };

  it("sesi siswa lain, tamu, dan pemilik anonim: tidak_ada", async () => {
    const sesiId = (await mulai(siswa)).body.sesiId;
    assert.equal((await rinci(siswa, sesiId)).status, "ok");
    assert.deepEqual(await rinci(siswaB, sesiId), { status: "tidak_ada" });
    assert.deepEqual(await rinci({}, sesiId), { status: "tidak_ada" });
    const anon = (await mulai(anonA)).body.sesiId;
    assert.deepEqual(await rinci(anonA, anon), { status: "tidak_ada" });
  });

  it("detail hanya memuat soal yang sudah dijawab; soal lain tidak ikut sama sekali", async () => {
    const sesiId = (await mulai(siswa)).body.sesiId;
    await jawab(siswa, sesiId, PG, { opsi: "A" });
    const r = await rinci(siswa, sesiId);
    assert.ok(r.status === "ok");
    assert.equal(r.berjalan, true);
    assert.deepEqual(r.dijawab.map((s) => s.soalId), [PG]);
    assert.equal(r.belumDijawab, 2);
    const teks = JSON.stringify(r);
    assert.match(teks, /RAHASIA-1/);
    assert.doesNotMatch(teks, /RAHASIA-[23]|BOCOR/);
    assert.ok(!teks.includes(MAJEMUK) && !teks.includes(ISIAN));
  });

  it("belum selesai = berjalan (Lanjutkan); selesai = riwayat berskor, terbaru dulu, 10 per halaman", async () => {
    for (let n = 1; n <= 12; n++) tanam(n, SISWA, n === 12 ? 4 : 0);
    tanam(20, SISWA_B, 5);
    db.latihan_sesi = db.latihan_sesi.filter((s) => s.pemilik_id !== SISWA || s.id !== uuid(3001));
    tanam(13, SISWA, 2);
    const sesiId = uuid(5000);
    db.latihan_sesi.push({ id: sesiId, pemilik_tipe: "siswa", pemilik_id: SISWA, subtes_id: SUBTES_A, status: "berjalan", jumlah_soal: 3, dibuat_pada: "2026-12-01T00:00:00Z", selesai_pada: null });

    const r = permintaan(siswa);
    const pilih = await halaman.muatHalamanPilih(r.cookies, r.headers);
    assert.ok(pilih.status === "ok");
    assert.deepEqual(pilih.berjalan.map((s) => s.sesiId), [sesiId]);
    assert.deepEqual(pilih.subtesPernah.sort(), [SUBTES_A, SUBTES_B].sort());

    const satu = await riwayat(siswa);
    assert.equal(satu.jumlahHalaman, 2);
    assert.equal(satu.item.length, 10);
    assert.deepEqual(
      satu.item.slice(0, 3).map((i) => [i.sesiId, i.subtesNama, i.benar, i.total]),
      [[uuid(3013), "Literasi", 2, 5], [uuid(3012), "Literasi", 4, 5], [uuid(3011), "Literasi", 0, 5]],
    );
    const dua = await riwayat(siswa, "2");
    assert.deepEqual(dua.item.map((i) => i.sesiId), [uuid(3003), uuid(3002)]);
    assert.equal((await riwayat(siswa, "99")).halaman, 2);
    assert.equal((await riwayat(siswa, "abc")).halaman, 1);
    assert.deepEqual((await riwayat(siswaB)).item.map((i) => i.sesiId), [uuid(3020)]);
  });

  it("tamu tidak mendapat riwayat", async () => {
    await mulai(anonA);
    assert.deepEqual(await muatRiwayat(anonA), { status: "tidak_ada" });
    assert.deepEqual(await muatRiwayat({}), { status: "tidak_ada" });
  });
});
