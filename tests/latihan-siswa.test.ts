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
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db, type Row } from "./_fakeSupabase";
import { KUOTA_LATIHAN, SOAL_PER_LATIHAN } from "@/lib/shared/latihan/kuota";
import { createSessionToken, SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { bacaTokenAnon, buatTokenAnon, COOKIE_ANON_LATIHAN } from "@/lib/latihan/identitas";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SUBTES_A = uuid(1);
const SUBTES_B = uuid(2);
const SUBTES_KOSONG = uuid(3);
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
};
let rute: Rute;
let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let ditandatangani: string[] = [];
let nomorSesi = 0;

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
    subtes: [{ id: SUBTES_A, nama: "Penalaran Umum" }, { id: SUBTES_B, nama: "Literasi" }, { id: SUBTES_KOSONG, nama: "Kosong" }],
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
        konten: { v: 1, blok: [{ jenis: "teks", teks: "Isi bacaan." }, { jenis: "gambar", media_id: M_BACAAN, alt: "peta" }] },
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

/** Tiruan ringkas db/add_latihan_siswa.sql. */
function pasangRpc() {
  const sesi = () => db.latihan_sesi;
  const milik = (s: Row, tipe: unknown, id: unknown) => s.pemilik_tipe === tipe && s.pemilik_id === id;
  const ok = (data: unknown) => ({ data, error: null });

  fake.rpcHandlers.latihan_mulai = (a) => {
    const terpakai = sesi().filter(
      (s) => milik(s, a.p_pemilik_tipe, a.p_pemilik_id) || (a.p_pemilik_tipe === "anon" && s.asal_anon_id === a.p_pemilik_id),
    ).length;
    const jalan = sesi().find((s) => milik(s, a.p_pemilik_tipe, a.p_pemilik_id) && s.subtes_id === a.p_subtes_id && s.status === "berjalan");
    if (jalan) return ok({ status: "dilanjutkan", sesi_id: jalan.id, stok_menipis: false, terpakai });
    if (terpakai >= (a.p_batas_total as number)) return ok({ status: "kuota_habis", terpakai });
    const soal = db.soal_bank.filter((s) => s.subtes_id === a.p_subtes_id && s.status === "terpublikasi").slice(0, a.p_jumlah as number);
    if (soal.length === 0) return ok({ status: "soal_belum_tersedia", terpakai });
    const id = uuid(1000 + ++nomorSesi);
    sesi().push({ id, pemilik_tipe: a.p_pemilik_tipe, pemilik_id: a.p_pemilik_id, subtes_id: a.p_subtes_id, status: "berjalan" });
    soal.forEach((s, i) => db.latihan_jawaban.push({ sesi_id: id, soal_id: s.id, urutan: i + 1, jawaban: null, benar: null }));
    return ok({ status: "dimulai", sesi_id: id, stok_menipis: soal.length < (a.p_jumlah as number), terpakai: terpakai + 1 });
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
    Object.assign(baris, { jawaban: a.p_jawaban, benar: a.p_benar });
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
  };
});

beforeEach(() => {
  process.env.LATIHAN_SISWA_AKTIF = "true";
  db = bangunDb();
  fake = buatFakeSupabase(db);
  pasangRpc();
  ditandatangani = [];
});

// ---- Pembantu permintaan ----

type Siapa = { anon?: string; sesi?: { userId: string; role: "student" | "mentor" } ; cookie?: string };

function permintaan(siapa: Siapa, body?: unknown, method = body === undefined ? "GET" : "POST") {
  const cookie = [
    siapa.anon ? `${COOKIE_ANON_LATIHAN}=${buatTokenAnon(siapa.anon)}` : "",
    siapa.sesi ? `${SESSION_COOKIE_NAME}=${createSessionToken(siapa.sesi)}` : "",
    siapa.cookie ?? "",
  ].filter(Boolean).join("; ");
  return new NextRequest("http://localhost/api/latihan", {
    method,
    headers: { "Content-Type": "application/json", "x-forwarded-for": "10.0.0.1", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const konteks = (sesiId: string) => ({ params: Promise.resolve({ sesiId }) });
/* eslint-disable @typescript-eslint/no-explicit-any */
async function hasil(res: Response): Promise<{ status: number; body: any; teks: string; res: Response }> {
  const teks = await res.text();
  return { status: res.status, body: JSON.parse(teks), teks, res };
}
const mulai = async (siapa: Siapa, subtesId = SUBTES_A) => hasil(await rute.mulai.POST(permintaan(siapa, { subtesId })));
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
      const semua = [await mulai(siswa), await baca(siswa, uuid(9)), await jawab(siswa, uuid(9), PG, { opsi: "A" }), await klaim(siswa)];
      assert.deepEqual(semua.map((r) => r.status), [404, 404, 404, 404], String(nilai));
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
  it("pengunjung baru mendapat cookie httpOnly, Secure, SameSite=Lax, 90 hari, bertanda tangan", async () => {
    const r = await mulai({});
    assert.equal(r.status, 200);
    const cookie = r.res.headers.get("set-cookie") ?? "";
    assert.match(cookie, new RegExp(`^${COOKIE_ANON_LATIHAN}=`));
    for (const pola of [/HttpOnly/i, /Secure/i, /SameSite=lax/i, /Max-Age=7776000/i, /Path=\//i]) assert.match(cookie, pola);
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
    assert.equal(bacaTokenAnon(token), ANON_A);
    for (const palsu of [`${ANON_B}.${token.split(".")[1]}`, ANON_A, `${token}x`, "", undefined]) {
      assert.equal(bacaTokenAnon(palsu), null, String(palsu));
    }
    assert.equal(verifySessionToken(token), null);
    assert.equal(bacaTokenAnon(createSessionToken({ userId: SISWA, role: "student" })), null);
    const sesi = (await mulai(anonA)).body.sesiId;
    const tiruan = { cookie: `${COOKIE_ANON_LATIHAN}=${ANON_A}.tandatanganpalsu` };
    assert.equal((await baca(tiruan, sesi)).status, 404);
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
  it("angka: anonim 5, total 15, 5 soal per latihan", () => {
    assert.deepEqual([KUOTA_LATIHAN.ANON, KUOTA_LATIHAN.TOTAL, SOAL_PER_LATIHAN], [5, 15, 5]);
  });

  it("server mengirim batas sesuai jenis pemilik", async () => {
    await mulai(anonA);
    await mulai(siswa);
    assert.deepEqual(
      panggilan("latihan_mulai").map((p) => [p.args.p_pemilik_tipe, p.args.p_batas_total, p.args.p_jumlah]),
      [["anon", KUOTA_LATIHAN.ANON, SOAL_PER_LATIHAN], ["siswa", KUOTA_LATIHAN.TOTAL, SOAL_PER_LATIHAN]],
    );
  });

  it("anonim 5 lintas subtes; resume tanpa kuota; ke-6 ditolak dengan ajakan login", async () => {
    const pertama = await mulai(anonA, SUBTES_A);
    assert.deepEqual(pertama.body.kuota, { terpakai: 1, batas: 5 });
    assert.equal(pertama.body.stokMenipis, true);
    const lanjut = await mulai(anonA, SUBTES_A);
    assert.deepEqual([lanjut.body.dilanjutkan, lanjut.body.sesiId, lanjut.body.kuota.terpakai], [true, pertama.body.sesiId, 1]);
    assert.equal((await mulai(anonA, SUBTES_B)).body.kuota.terpakai, 2);
    isiSesi(3, "anon", ANON_A);
    const habis = await mulai(anonA, SUBTES_KOSONG);
    assert.equal(habis.status, 403);
    assert.deepEqual([habis.body.kode, habis.body.perluLogin, habis.body.kuota], ["kuota_habis", true, { terpakai: 5, batas: 5 }]);
    assert.equal((await mulai(anonA, SUBTES_B)).body.dilanjutkan, true);
  });

  it("siswa 15 total lintas subtes; ke-16 ditolak", async () => {
    isiSesi(14, "siswa", SISWA);
    assert.deepEqual((await mulai(siswa, SUBTES_A)).body.kuota, { terpakai: 15, batas: 15 });
    const habis = await mulai(siswa, SUBTES_B);
    assert.deepEqual([habis.status, habis.body.kode, habis.body.perluLogin], [403, "kuota_habis", false]);
  });

  it("subtes tanpa soal = 409 soal_belum_tersedia", async () => {
    const r = await mulai(anonA, SUBTES_KOSONG);
    assert.deepEqual([r.status, r.body.kode], [409, "soal_belum_tersedia"]);
  });

  it("input tidak valid = 400", async () => {
    assert.equal((await mulai(anonA, "bukan-uuid")).status, 400);
    assert.equal((await hasil(await rute.mulai.POST(permintaan(anonA, null)))).status, 400);
    assert.equal(panggilan("latihan_mulai").length, 0);
  });
});

describe("klaim anonim", () => {
  it("memindahkan sebatas total 15, anon id diambil dari cookie (bukan body), lalu idempoten", async () => {
    isiSesi(13, "siswa", SISWA);
    isiSesi(3, "anon", ANON_A);
    isiSesi(2, "anon", ANON_B);
    const r = await klaim({ ...siswa, anon: ANON_A }, { anonId: ANON_B, userId: MENTOR });
    assert.deepEqual([r.status, r.body.dipindahkan, r.body.tersisa, r.body.kuota], [200, 2, 1, { terpakai: 15, batas: 15 }]);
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

describe("batas laju", () => {
  it("mulai & jawab berhenti di 429; IP tidak disimpan mentah", async () => {
    const { BATAS_LAJU_LATIHAN } = await import("@/lib/shared/latihan/kuota");
    const sesi = (await mulai(anonA)).body.sesiId;
    for (const [aksi, panggil] of [
      ["mulai", () => mulai(anonA)],
      ["jawab", () => jawab(anonA, sesi, PG, { opsi: "A" })],
    ] as const) {
      const batas = BATAS_LAJU_LATIHAN[aksi].perPemilik;
      db.lead_rate_limit = Array.from({ length: batas }, () => ({ kunci: `latihan-${aksi}:anon:${ANON_A}`, created_at: new Date().toISOString() }));
      const sebelum = fake.rpcLog.length;
      assert.equal((await panggil()).status, 429, aksi);
      assert.equal(fake.rpcLog.length, sebelum);
    }
    db.lead_rate_limit = [];
    await mulai({});
    assert.ok(db.lead_rate_limit.length > 0);
    assert.ok(db.lead_rate_limit.every((r) => !String(r.kunci).includes("10.0.0.1")));
  });
});
