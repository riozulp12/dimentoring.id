/**
 * PR 4a (perbaikan) — sisi server titik masuk Paket Latihan, dengan Supabase tiruan: kepemilikan sesi di route,
 * bendera Penjualan aktif, admin, galat baca akses (paket tersembunyi, kelas tetap), cache singkat, dan jumlah query.
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";

const ID_A = "00000000-0000-4000-8000-0000000000a1";
const ID_B = "00000000-0000-4000-8000-0000000000b2";
const ID_ADMIN = "00000000-0000-4000-8000-0000000000ad";
const SESI_A = "00000000-0000-4000-8000-00000000005a";
const SESI_B = "00000000-0000-4000-8000-00000000005b";
const SUB_PU = "00000000-0000-4000-8000-000000000101";
const SUB_PM = "00000000-0000-4000-8000-000000000102";

let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let hitungan: string[];
let milikProduk: Record<string, string[]>;
let aksesPerSiswa: Record<string, unknown[]>;
let galatRpc: Set<string>;
let GET: (r: NextRequest, c: { params: Promise<{ sesiId: string }> }) => Promise<Response>;
let titik: typeof import("@/lib/latihan/titikMasuk");
let kosongkan: () => void;
const envAsli = process.env.LATIHAN_SISWA_AKTIF;

const kuki = (userId: string | null, role: "student" | "admin" = "student") =>
  new NextRequest("http://localhost/api/latihan/x/penawaran", {
    headers: userId ? { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId, role })}` } : {},
  });
const panggil = (userId: string | null, sesiId: string, role: "student" | "admin" = "student") =>
  GET(kuki(userId, role), { params: Promise.resolve({ sesiId }) });
const jumlah = (awalan: string) => hitungan.filter((h) => h.startsWith(awalan)).length;

const kelasBaris = (id: string) => ({
  id, nama: `Kelas ${id}`, tipe_kelas: "group", mode_pembelajaran: "online", jumlah_sesi: 4, harga: 100000, diskon_persen: 0,
  kapasitas: null, deskripsi: null, program_kategori: "snbt", tingkat_kelas: "SMA", link_lynkid: null, jadwal: null,
  jadwal_pilih_siswa: false, subtes_id: null, pendaftaran_ditutup: false, subtes: null, mentor: null, tampil_di_katalog: true,
});
const produk = (id: string, cakupan: string, subtesId: string | null, harga: number) => ({
  id, nama: `Paket ${id}`, cakupan, subtes_id: subtesId, tingkat: "reguler", harga_normal: harga, harga_diskon: null,
});

function siapkan(penjualanAktif: boolean) {
  db = {
    users: [ID_A, ID_B, ID_ADMIN].map((id) => ({ id, sesi_valid_sejak: null })),
    user_roles: [ID_A, ID_B].map((id) => ({ user_id: id, role_type: "student", status: "active" })),
    pengaturan_latihan: [{ penjualan_aktif: penjualanAktif }],
    subtes: [
      { id: SUB_PU, nama: "Penalaran Umum", kategori: "tps" },
      { id: SUB_PM, nama: "Penalaran Matematika", kategori: "tps" },
    ],
    soal_bank: [1, 2, 3, 4, 5].map((n) => ({
      id: `s${n}`, tipe: "pilihan_ganda", redaksi: `Soal ${n}`, konten: { v: 1, opsi: [{ label: "A", teks: "a" }, { label: "B", teks: "b" }] },
      stimulus_id: null, kunci: { v: 1, opsi: "B" }, pembahasan: "x", subtes_id: SUB_PU, status: "terpublikasi",
    })),
    soal_stimulus: [],
    paket_latihan_produk: [
      produk("pu", "subtes", SUB_PU, 30000),
      produk("pm", "subtes", SUB_PM, 25000),
      produk("all", "semua", null, 90000),
    ],
    paket_latihan_produk_subtes: [],
    kelas: ["k1", "k2", "k3", "k4", "k5", "k6"].map(kelasBaris),
    kelas_subtes: [{ kelas_id: "k1", subtes: { nama: "Penalaran Umum" } }],
    enrollments: [],
    latihan_sesi: [],
    latihan_jawaban: [],
  };
  fake = buatFakeSupabase(db);
  milikProduk = {};
  aksesPerSiswa = {};
  galatRpc = new Set();
  const sesiMilik: Record<string, string> = { [SESI_A]: ID_A, [SESI_B]: ID_B };
  const ok = (data: unknown) => ({ data, error: null });
  fake.rpcHandlers.latihan_batas_laju = () => ok(true);
  fake.rpcHandlers.latihan_produk_dijual = () => ok(db.paket_latihan_produk.map((p) => ({ produk_id: p.id })));
  fake.rpcHandlers.latihan_produk_dimiliki = (a) =>
    galatRpc.has("latihan_produk_dimiliki")
      ? { data: null, error: { message: "putus", code: "XX000" } }
      : ok((milikProduk[String(a.p_user_id)] ?? []).map((produk_id) => ({ produk_id })));
  fake.rpcHandlers.latihan_akses_berlaku = (a) =>
    galatRpc.has("latihan_akses_berlaku")
      ? { data: null, error: { message: "putus", code: "XX000" } }
      : ok(aksesPerSiswa[String(a.p_user_id)] ?? []);
  fake.rpcHandlers.latihan_baca_sesi = (a) => {
    const id = String(a.p_sesi_id);
    if (sesiMilik[id] !== a.p_pemilik_id) return ok({ status: "tidak_ditemukan" });
    return ok({
      status: "ok",
      sesi: { id, subtes_id: SUB_PU, subtes_nama: "Penalaran Umum", status: "selesai", jumlah_soal: 5 },
      jawaban: [1, 2, 3, 4, 5].map((n) => ({ soal_id: `s${n}`, urutan: n, jawaban: {}, benar: n <= 2, dijawab: true })),
    });
  };
  hitungan = [];
  kosongkan();
}

before(async () => {
  process.env.LATIHAN_SISWA_AKTIF = "true";
  const { supabaseServer } = await import("@/lib/supabase/server");
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => {
      hitungan.push(`from:${t}`);
      return fake.from(t);
    },
    rpc: (n: string, a: Record<string, unknown>) => {
      hitungan.push(`rpc:${n}`);
      return fake.rpc(n, a);
    },
  });
  ({ GET } = await import("@/app/api/latihan/[sesiId]/penawaran/route"));
  titik = await import("@/lib/latihan/titikMasuk");
  ({ kosongkanCacheSingkat: kosongkan } = await import("@/lib/cache/cacheSingkat"));
});
after(() => {
  if (envAsli === undefined) delete process.env.LATIHAN_SISWA_AKTIF;
  else process.env.LATIHAN_SISWA_AKTIF = envAsli;
});
beforeEach(() => siapkan(true));

type Penawaran = { penawaran: { rekomendasiPaket: { id: string }[]; rekomendasiKelas: { id: string } | null; tampilPaket: boolean; paket: { id: string }[]; kelas: { id: string }[] } | null };
const baca = async (res: Response) => (await res.json()) as Penawaran & { success?: boolean };

describe("kepemilikan sesi di route", () => {
  it("siswa A membaca sesinya sendiri; sesi siswa B dan tamu tanpa kuki = 404 tanpa data", async () => {
    const sendiri = await panggil(ID_A, SESI_A);
    assert.equal(sendiri.status, 200);
    assert.ok((await baca(sendiri)).penawaran);
    const milikB = await panggil(ID_A, SESI_B);
    assert.equal(milikB.status, 404);
    assert.equal(JSON.stringify(await milikB.json()).includes("penawaran"), false);
    const tamu = await panggil(null, SESI_A);
    assert.equal(tamu.status, 404);
    assert.equal((await panggil(ID_A, "bukan-uuid")).status, 404);
  });

  it("route hanya membaca: tidak ada tulisan ke database", async () => {
    await panggil(ID_A, SESI_A);
    assert.deepEqual(fake.log, []);
    assert.equal(hitungan.some((h) => /^rpc:latihan_(mulai|jawab|klaim)/.test(h)), false);
  });

  it("flag Latihan mati: 404", async () => {
    process.env.LATIHAN_SISWA_AKTIF = "";
    try {
      assert.equal((await panggil(ID_A, SESI_A)).status, 404);
    } finally {
      process.env.LATIHAN_SISWA_AKTIF = "true";
    }
  });
});

describe("bendera Penjualan aktif", () => {
  const akses = (cakupan: "subtes" | "semua", subtesId: string | null) => ({
    akses_id: "x", cakupan, subtes_id: subtesId, tingkat: "reguler", sumber: "bayar", berakhir_pada: null,
  });
  const ids = (d: { id: string }[] | undefined) => (d ?? []).map((x) => x.id);

  it("mati: tanpa latihan, kelas tetap tampil (maks 5), subtes terlemah dulu", async () => {
    siapkan(false);
    const { penawaran } = await baca(await panggil(ID_A, SESI_A));
    assert.deepEqual(penawaran?.paket, []);
    assert.deepEqual(penawaran?.rekomendasiPaket, []);
    assert.equal(penawaran?.rekomendasiKelas?.id, "k1", "kelas yang memuat subtes terlemah ada di blok");
    assert.equal(penawaran?.kelas.length, 5);
    assert.ok(!ids(penawaran?.kelas).includes("k1"), "tidak diulang di panel");
    assert.equal(jumlah("rpc:latihan_produk_dijual"), 0, "katalog paket tidak dibaca saat penjualan mati");
  });

  it("paket di blok subtes terlemah tidak diulang di panel", async () => {
    const { penawaran } = await baca(await panggil(ID_A, SESI_A));
    assert.deepEqual(ids(penawaran?.rekomendasiPaket), ["pu"]);
    assert.deepEqual(ids(penawaran?.paket), ["all"]);
  });

  it("yang sudah dimiliki tidak ditawarkan; semua paket relevan sudah di blok = panel tanpa paket", async () => {
    milikProduk[ID_A] = ["pu"];
    const { penawaran } = await baca(await panggil(ID_A, SESI_A));
    assert.deepEqual(ids(penawaran?.rekomendasiPaket), ["all"], "pu dimiliki, pm tidak mencakup Penalaran Umum");
    assert.deepEqual(penawaran?.paket, []);
  });

  it("subtes yang sudah dibeli tidak ditawarkan; beralih ke subtes lain", async () => {
    aksesPerSiswa[ID_A] = [akses("subtes", SUB_PU)];
    const { penawaran } = await baca(await panggil(ID_A, SESI_A));
    assert.deepEqual(ids(penawaran?.rekomendasiPaket), ["all"]);
    assert.deepEqual(ids(penawaran?.paket), ["pm"]);
  });

  it("kelas yang sudah diikuti tidak ditawarkan", async () => {
    db.enrollments.push({ user_id: ID_A, kelas_id: "k1" });
    const { penawaran } = await baca(await panggil(ID_A, SESI_A));
    assert.ok(![penawaran?.rekomendasiKelas?.id, ...ids(penawaran?.kelas)].includes("k1"));
    assert.equal(penawaran?.rekomendasiKelas?.id, "k2");
  });

  it("admin: melihat paket walau penjualan mati", async () => {
    siapkan(false);
    const p = await titik.muatPenawaranHasil(kuki(ID_ADMIN, "admin").cookies, { tipe: "anon", id: "anon-1" }, { sesiId: SESI_A, subtes: { id: SUB_PU, nama: "Penalaran Umum" }, benar: 2, total: 5 });
    assert.ok(p && p.rekomendasiPaket.length > 0);
  });

  it("hasil Assessment: saklar/admin, subtes terlemah dari skor, kepemilikan", async () => {
    const siswaA = { userId: ID_A, role: "student" as const };
    assert.deepEqual(ids((await titik.muatLatihanAssessment(null, [])).paket), ["pm", "pu", "all"]);
    const skor = [{ subtes: "Penalaran Umum", skor: 300 }, { subtes: "Penalaran Matematika", skor: 700 }];
    const hasil = await titik.muatLatihanAssessment(siswaA, skor);
    assert.deepEqual([hasil.subtesTerlemah, ids(hasil.paket)], ["Penalaran Umum", ["pu", "all"]]);
    aksesPerSiswa[ID_A] = [akses("subtes", SUB_PU)];
    assert.deepEqual(ids((await titik.muatLatihanAssessment(siswaA, skor)).paket), ["pm", "all"]);
    aksesPerSiswa[ID_A] = [akses("semua", null)];
    assert.deepEqual((await titik.muatLatihanAssessment(siswaA, skor)).paket, []);
    siapkan(false);
    assert.deepEqual((await titik.muatLatihanAssessment(siswaA, skor)).paket, []);
    assert.deepEqual((await titik.muatLatihanAssessment(null, skor)).paket, []);
    assert.ok((await titik.muatLatihanAssessment({ userId: ID_ADMIN, role: "admin" }, [])).paket.length > 0);
  });

  it("rekomendasi kelas Assessment: maksimal 5, tanpa kelas yang diikuti pengunjung, tak bergantung saklar", async () => {
    siapkan(false);
    const { muatKelasRekomendasi } = await import("@/lib/assessment/kelasRekomendasi");
    assert.equal((await muatKelasRekomendasi(null, null)).kelasRekomendasi.length, 5);
    db.enrollments.push({ user_id: ID_A, kelas_id: "k1" });
    const r = await muatKelasRekomendasi(null, { userId: ID_A });
    assert.deepEqual(r.kelasRekomendasi.map((k) => k.id), ["k2", "k3", "k4", "k5", "k6"]);
    assert.match(r.kelasRekomendasi[0].hargaMulai, /100\.000/);
  });

  it("hasil Assessment: pembayaran menunggu tetap tampil berlabel (walau pendaftaran ditutup); yang lunas tidak", async () => {
    const { muatKelasRekomendasi } = await import("@/lib/assessment/kelasRekomendasi");
    db.kelas[0].pendaftaran_ditutup = true;
    db.enrollments.push(
      { user_id: ID_A, kelas_id: "k1", status_pembayaran: "menunggu" },
      { user_id: ID_A, kelas_id: "k2", status_pembayaran: "lunas" },
      { user_id: ID_A, kelas_id: "k3", status_pembayaran: "lunas" },
      { user_id: ID_A, kelas_id: "k3", status_pembayaran: "menunggu" },
    );
    const r = (await muatKelasRekomendasi(null, { userId: ID_A })).kelasRekomendasi;
    assert.deepEqual(r.map((k) => [k.id, k.status]), [
      ["k1", "Menunggu pembayaran"], ["k4", undefined], ["k5", undefined], ["k6", undefined],
    ]);
    assert.ok(!(await muatKelasRekomendasi(null, null)).kelasRekomendasi.some((k) => k.status || k.id === "k1"));
  });

  it("siswa mendapat penawaran; tamu (tanpa sesi) tidak", async () => {
    const sesi = { sesiId: SESI_A, subtes: { id: SUB_PU, nama: "Penalaran Umum" }, benar: 2, total: 5 };
    assert.equal(await titik.muatPenawaranHasil(kuki(ID_A).cookies, { tipe: "siswa", id: ID_A }, sesi) !== null, true);
    assert.equal(await titik.muatPenawaranHasil(kuki(null).cookies, { tipe: "anon", id: "a" }, sesi), null);
  });
});

describe("galat baca: ajakan paket disembunyikan, kelas tetap tampil", () => {
  for (const nama of ["latihan_akses_berlaku", "latihan_produk_dimiliki"]) {
    it(`${nama} gagal`, async () => {
      galatRpc.add(nama);
      const { penawaran } = await baca(await panggil(ID_A, SESI_A));
      assert.ok(penawaran, "kelas tetap menghasilkan penawaran");
      assert.deepEqual(penawaran.paket, []);
      assert.ok(penawaran.kelas.length > 0);
    });
  }

  it("daftar subtes gagal dibaca: paket tersembunyi, kelas tetap", async () => {
    fake.gagal.add("subtes");
    const { penawaran } = await baca(await panggil(ID_A, SESI_A));
    assert.ok(penawaran);
    assert.deepEqual(penawaran.paket, []);
    assert.ok(penawaran.kelas.length > 0);
  });

  it("card dashboard: gagal baca akses = tersembunyi; punya akses berbayar = tersembunyi; bukan siswa = tersembunyi", async () => {
    assert.equal(await titik.muatKartuPaketDashboard(kuki(ID_A).cookies), true);
    galatRpc.add("latihan_akses_berlaku");
    assert.equal(await titik.muatKartuPaketDashboard(kuki(ID_A).cookies), false);
    galatRpc.clear();
    aksesPerSiswa[ID_A] = [{ akses_id: "x", cakupan: "semua", subtes_id: null, tingkat: "reguler", sumber: "bayar", berakhir_pada: null }];
    assert.equal(await titik.muatKartuPaketDashboard(kuki(ID_A).cookies), false);
    aksesPerSiswa[ID_A] = [{ akses_id: "y", cakupan: "subtes", subtes_id: SUB_PU, tingkat: "reguler", sumber: "bonus_kelas", berakhir_pada: null }];
    assert.equal(await titik.muatKartuPaketDashboard(kuki(ID_A).cookies), true, "bonus kelas bukan akses berbayar");
    assert.equal(await titik.muatKartuPaketDashboard(kuki(ID_ADMIN, "admin").cookies), false);
    siapkan(false);
    assert.equal(await titik.muatKartuPaketDashboard(kuki(ID_A).cookies), false);
  });
});

describe("cache singkat dan jumlah query", () => {
  it("bendera dibaca sekali per umur cache, bukan tiap navigasi; perubahan terlihat setelah cache habis", async () => {
    for (let i = 0; i < 5; i++) assert.equal(await titik.bolehTampilPaketUntuk("student"), true);
    assert.equal(jumlah("from:pengaturan_latihan"), 1);
    db.pengaturan_latihan[0].penjualan_aktif = false;
    assert.equal(await titik.bolehTampilPaketUntuk("student"), true, "masih cache");
    kosongkan();
    assert.equal(await titik.bolehTampilPaketUntuk("student"), false);
    assert.equal(await titik.bolehTampilPaketUntuk("admin"), true);
  });

  it("gagal baca bendera: dianggap mati dan tidak disimpan", async () => {
    fake.gagal.add("pengaturan_latihan");
    assert.equal(await titik.bolehTampilPaketUntuk("student"), false);
    fake.gagal.delete("pengaturan_latihan");
    assert.equal(await titik.bolehTampilPaketUntuk("student"), true);
  });

  it("data bersama (katalog, kelas, subtes, bendera) tidak dibaca ulang; data per siswa tetap dibaca tiap panggilan", async () => {
    await panggil(ID_A, SESI_A);
    const dingin = hitungan.length;
    hitungan.length = 0;
    await panggil(ID_A, SESI_A);
    const hangat = hitungan.length;
    for (const bersama of ["from:pengaturan_latihan", "from:kelas", "from:kelas_subtes", "from:subtes", "from:soal_bank", "from:paket_latihan_produk", "rpc:latihan_produk_dijual"]) {
      assert.equal(jumlah(bersama), 0, `${bersama} dibaca ulang`);
    }
    assert.equal(jumlah("rpc:latihan_akses_berlaku"), 1, "per siswa: tidak di-cache");
    assert.equal(jumlah("rpc:latihan_produk_dimiliki"), 1, "per siswa: tidak di-cache");
    assert.equal(jumlah("rpc:latihan_baca_sesi"), 1);
    assert.ok(hangat < dingin, `hangat ${hangat} < dingin ${dingin}`);
    assert.ok(hangat <= 12, `query per panggilan (hangat) = ${hangat}`);
    console.log(`[ukur] query per panggilan penawaran: dingin ${dingin}, hangat ${hangat}`);
  });

  it("cache tidak dipakai lintas siswa untuk data per siswa", async () => {
    milikProduk[ID_A] = ["all"];
    const a = await baca(await panggil(ID_A, SESI_A));
    const b = await baca(await panggil(ID_B, SESI_B));
    assert.ok(!a.penawaran?.paket.some((i) => i.id === "all"), "A memiliki paket semua");
    assert.ok(b.penawaran?.paket.some((i) => i.id === "all"), "B tidak ikut tersembunyi");
  });

  it("route tidak memuat soal maupun kunci jawaban", async () => {
    await panggil(ID_A, SESI_A);
    assert.equal(jumlah("from:soal_stimulus"), 0, "bacaan soal tidak dimuat");
    assert.equal(hitungan.filter((h) => h === "from:soal_bank").length <= 2, true, "soal_bank hanya dari daftar subtes (cek tersedia), bukan isi soal");
  });
});

describe("tawaran di halaman daftar subtes", () => {
  it("bendera menyala: 'Mulai dari' = harga paket termurah dari data, dan id paket itu untuk ?produk=", async () => {
    assert.deepEqual(await titik.muatTawaranDaftar("student"), { tampilPaket: true, hargaMulai: 25000 });
    db.paket_latihan_produk.push(produk("murah", "subtes", SUB_PM, 9000));
    kosongkan();
    assert.deepEqual(await titik.muatTawaranDaftar("student"), { tampilPaket: true, hargaMulai: 9000 });
  });

  it("bendera mati: siswa tidak mendapat tawaran, admin selalu", async () => {
    siapkan(false);
    assert.deepEqual(await titik.muatTawaranDaftar("student"), { tampilPaket: false, hargaMulai: null });
    assert.deepEqual(await titik.muatTawaranDaftar(null), { tampilPaket: false, hargaMulai: null });
    assert.deepEqual(await titik.muatTawaranDaftar("admin"), { tampilPaket: true, hargaMulai: 25000 });
  });

  it("tanpa paket yang dijual atau katalog gagal dibaca: tidak ada tawaran (kolom Akses Penuh tidak muncul)", async () => {
    db.paket_latihan_produk.length = 0;
    fake.rpcHandlers.latihan_produk_dijual = () => ({ data: [], error: null });
    assert.deepEqual(await titik.muatTawaranDaftar("student"), { tampilPaket: false, hargaMulai: null });
    assert.equal(await titik.muatKartuPaketDashboard(kuki(ID_A).cookies), false, "kartu dashboard ikut tidak menawarkan");
    kosongkan();
    fake.rpcHandlers.latihan_produk_dijual = () => ({ data: null, error: { message: "putus", code: "XX000" } });
    assert.deepEqual(await titik.muatTawaranDaftar("student"), { tampilPaket: false, hargaMulai: null });
  });
});
