/**
 * Latihan dua langkah: kartu langkah 1, "Akses Latihanmu", "Kelas yang cocok untukmu", dan tautan internal.
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { gabungAkses, progresAksesBeli, teksMasaAkses, type BarisAkses } from "@/lib/shared/latihan/aksesSaya";

function render(berkas: string, props: unknown): string {
  const kode = `
    (await import("node:module")).default._extensions[".css"] = () => {};
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const R = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const konteks = (R.default ?? R).AppRouterContext;
    const mod = await import(process.argv[1]);
    const K = typeof mod.default === "function" ? mod.default : mod.default.default;
    process.stdout.write(renderToStaticMarkup(
      React.createElement(konteks.Provider, { value: {} }, React.createElement(K, JSON.parse(process.argv[2])))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, berkas, JSON.stringify(props)], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

const ID_A = "00000000-0000-4000-8000-0000000000a1";
const ID_B = "00000000-0000-4000-8000-0000000000b2";
const ID_ADMIN = "00000000-0000-4000-8000-0000000000ad";
const SUB_PU = "00000000-0000-4000-8000-000000000101";
const SUB_PM = "00000000-0000-4000-8000-000000000102";

const akses = (id: string, lain: Record<string, unknown> = {}) => ({
  akses_id: id, cakupan: "subtes", subtes_id: SUB_PU, tingkat: "reguler", sumber: "bayar", berakhir_pada: null, ...lain,
});
const barisAkses = (id: string, userId: string, lain: Record<string, unknown> = {}) => ({
  id, user_id: userId, produk_id: null, grup_id: null, mulai_pada: "2026-12-01T18:00:00Z", dicabut_pada: null, ...lain,
});
const kelasBaris = (id: string) => ({
  id, nama: `Kelas ${id}`, tipe_kelas: "group", mode_pembelajaran: "online", jumlah_sesi: 4, harga: 100000, diskon_persen: 0,
  kapasitas: null, deskripsi: null, program_kategori: "snbt", tingkat_kelas: "SMA", link_lynkid: null, jadwal: null,
  jadwal_pilih_siswa: false, subtes_id: null, pendaftaran_ditutup: false, subtes: null, mentor: null, tampil_di_katalog: true,
});

let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let aksesPerSiswa: Record<string, unknown[]>;
let titik: typeof import("@/lib/latihan/titikMasuk");
let halaman: typeof import("@/lib/latihan/halaman");
let server: typeof import("@/lib/latihan/server");
let kosongkan: () => void;
const envAsli = process.env.LATIHAN_SISWA_AKTIF;

function siapkan(penjualanAktif: boolean) {
  db = {
    users: [ID_A, ID_B, ID_ADMIN].map((id) => ({ id, sesi_valid_sejak: null })),
    user_roles: [ID_A, ID_B].map((id) => ({ user_id: id, role_type: "student", status: "active" })),
    pengaturan_latihan: [{ penjualan_aktif: penjualanAktif }],
    subtes: [
      { id: SUB_PU, nama: "Penalaran Umum", kategori: "tps" },
      { id: SUB_PM, nama: "Penalaran Matematika", kategori: "tps" },
    ],
    paket_latihan_produk: [{ id: "gab", nama: "Paket Duo", cakupan: "pilihan", subtes_id: null, tingkat: "reguler", harga_normal: 45000, harga_diskon: null }],
    paket_latihan_produk_subtes: [{ produk_id: "gab", subtes_id: SUB_PU }, { produk_id: "gab", subtes_id: SUB_PM }],
    latihan_akses: [],
    kelas: ["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8"].map(kelasBaris),
    kelas_subtes: [{ kelas_id: "k1", subtes: { nama: "Penalaran Umum" } }],
    enrollments: [],
    latihan_sesi: [],
    latihan_jawaban: [],
  };
  fake = buatFakeSupabase(db);
  aksesPerSiswa = {};
  const ok = (data: unknown) => ({ data, error: null });
  fake.rpcHandlers.latihan_produk_dijual = () => ok([{ produk_id: "gab" }]);
  fake.rpcHandlers.latihan_produk_dimiliki = () => ok([]);
  fake.rpcHandlers.latihan_akses_berlaku = (a) => ok(aksesPerSiswa[String(a.p_user_id)] ?? []);
  kosongkan();
}

before(async () => {
  process.env.LATIHAN_SISWA_AKTIF = "true";
  const { supabaseServer } = await import("@/lib/supabase/server");
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  titik = await import("@/lib/latihan/titikMasuk");
  halaman = await import("@/lib/latihan/halaman");
  server = await import("@/lib/latihan/server");
  ({ kosongkanCacheSingkat: kosongkan } = await import("@/lib/cache/cacheSingkat"));
});
after(() => {
  if (envAsli === undefined) delete process.env.LATIHAN_SISWA_AKTIF;
  else process.env.LATIHAN_SISWA_AKTIF = envAsli;
});
beforeEach(() => siapkan(true));

const siswa = (userId: string) => ({ userId, role: "student" as const });
const kuki = (userId: string | null) =>
  new NextRequest("http://localhost/", {
    headers: userId ? { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId, role: "student" })}` } : {},
  }).cookies;

describe("kartu Akses Penuh di langkah 1", () => {
  it("penjualan aktif atau admin: tampil dengan harga dari data", async () => {
    const tawar = { bolehPaket: true, hargaMulai: 45000, milik: null };
    assert.deepEqual(await titik.muatKartuAksesPenuh(siswa(ID_A)), tawar);
    assert.deepEqual(await titik.muatKartuAksesPenuh(null), tawar);
    siapkan(false);
    assert.deepEqual(await titik.muatKartuAksesPenuh({ userId: ID_ADMIN, role: "admin" }), tawar);
  });

  it("penjualan mati: siswa tanpa akses beli (termasuk hanya bonus kelas) tidak mendapat kartu; pembeli tetap, sebagai akses aktif", async () => {
    siapkan(false);
    assert.equal(await titik.muatKartuAksesPenuh(siswa(ID_A)), null);
    assert.equal(await titik.muatKartuAksesPenuh(null), null);
    aksesPerSiswa[ID_A] = [akses("x", { sumber: "bonus_kelas" })];
    assert.equal(await titik.muatKartuAksesPenuh(siswa(ID_A)), null);
    aksesPerSiswa[ID_A] = [akses("x"), akses("y", { subtes_id: SUB_PM })];
    assert.deepEqual(await titik.muatKartuAksesPenuh(siswa(ID_A)), {
      bolehPaket: false, hargaMulai: null, milik: { semua: false, subtesIds: [SUB_PU, SUB_PM] },
    });
    assert.equal(await titik.muatKartuAksesPenuh(siswa(ID_B)), null, "tidak bocor ke siswa lain");
  });

  const LANGKAH = "./components/latihan/LangkahSatu.tsx";
  const props = (nilai: unknown, lain: Record<string, unknown> = {}) => ({
    kuota: { terpakai: 4, batas: 7, sisa: 3 }, berjalan: [], perluKlaim: false, perluVerifikasi: false, soalGratis: 18,
    akses: nilai, hrefGratis: "/latihan-soal/subtes", ...lain,
  });
  const tawaran = { bolehPaket: true, hargaMulai: 25000, progres: null };

  it("dua kartu kelas, tanpa daftar subtes; progres kuota di kartu gratis; banner Lanjutkan tetap", () => {
    const html = render(LANGKAH, props(tawaran, {
      berjalan: [{ sesiId: "s9", subtes: { id: "a", nama: "Penalaran Umum" }, dijawab: 2, jumlahSoal: 5 }],
    }));
    assert.match(html, /aria-label="Coba Gratis"[^>]*href="\/latihan-soal\/subtes"/);
    assert.match(html, /aria-label="Akses Penuh"[^>]*href="\/latihan\/paket"/);
    assert.match(html, />4 dari 7 latihan, 18 dari 35 soal</);
    assert.match(html, /role="progressbar"[^>]*aria-valuemax="7"[^>]*aria-valuenow="4"/);
    assert.match(html, />Paling lengkap</);
    assert.match(html, /Mulai dari Rp\s?25\.000/);
    assert.match(html, /href="\/latihan\/s9"[^>]*>Lanjutkan/);
    assert.doesNotMatch(html, /daftar-subtes|berbayar|tak terbatas|INTENSIF|sudah habis/i);
  });

  it("tamu: tanpa progres", () => {
    const html = render(LANGKAH, props(tawaran, { soalGratis: null }));
    assert.match(html, />7 latihan, 35 soal</);
    assert.doesNotMatch(html, /progressbar| dari 7 latihan/);
  });

  it("kuota habis: pesan jelas; tautan ke Akses Penuh hanya bila boleh ditawarkan", () => {
    const habis = { kuota: { terpakai: 7, batas: 7, sisa: 0 } };
    const nyala = render(LANGKAH, props(tawaran, habis));
    assert.match(nyala, /Jatah latihan gratismu sudah habis/);
    assert.match(nyala, /href="\/latihan\/paket"[^>]*>Lanjut dengan Akses Penuh</);
    for (const nilai of [null, { bolehPaket: false, hargaMulai: null, progres: { subtes: [], lainnya: 0 } }]) {
      const mati = render(LANGKAH, props(nilai, habis));
      assert.match(mati, /Jatah latihan gratismu sudah habis/);
      assert.doesNotMatch(mati, /Lanjut dengan Akses Penuh/);
    }
  });

  it("tanpa tawaran: hanya Coba Gratis; pemilik akses: progres per subtes, maksimal 3 lalu '+N subtes lain'", () => {
    const satu = render(LANGKAH, props(null));
    assert.match(satu, /Coba Gratis/);
    assert.doesNotMatch(satu, /Akses Penuh|latihan\/paket/);
    const daftar = ["A", "B", "C", "D", "E"].map((n) => ({ id: n, nama: `Subtes ${n}` }));
    const progres = progresAksesBeli(daftar, { semua: true, subtesIds: [] }, { B: 12, D: 3 });
    assert.deepEqual(progres.subtes.map((x) => x.nama), ["Subtes B", "Subtes D", "Subtes A"]);
    assert.equal(progres.lainnya, 2);
    assert.deepEqual(progresAksesBeli(daftar, { semua: false, subtesIds: ["C"] }, {}), { subtes: [{ nama: "Subtes C", dikerjakan: 0 }], lainnya: 0 });
    const milik = render(LANGKAH, props({ bolehPaket: true, hargaMulai: null, progres }));
    assert.match(milik, />Akses aktif</);
    assert.match(milik, />Subtes B: 12 soal dikerjakan</);
    assert.match(milik, />\+2 subtes lain</);
    assert.doesNotMatch(milik, /Subtes C|Paling lengkap|Mulai dari/);
  });

  it("bonus kelas tampil di kartu gratis", () => {
    const html = render(LANGKAH, props(null, { bonus: [{ nama: "Penalaran Umum", terpakai: 8, kuota: 30 }] }));
    assert.match(html, />Bonus kelas Penalaran Umum: 8 dari 30 soal</);
  });
});

const sesiBaris = (id: string, userId: string, lain: Record<string, unknown> = {}) => ({
  id, pemilik_tipe: "siswa", pemilik_id: userId, subtes_id: SUB_PU, status: "selesai", jumlah_soal: 5, sumber_akses: "gratis",
  dibuat_pada: "2026-12-10T01:00:00Z", selesai_pada: "2026-12-10T02:00:00Z", ...lain,
});
const jawab = (sesiId: string, n: number, benar = 0) =>
  Array.from({ length: n }, (_, i) => ({ sesi_id: sesiId, urutan: i + 1, benar: i < benar, dijawab_pada: "2026-12-10T01:30:00Z" }));

describe("progres dan riwayat milik sendiri", () => {
  beforeEach(() => {
    db.latihan_sesi.push(
      sesiBaris("g1", ID_A),
      sesiBaris("b1", ID_A, { subtes_id: SUB_PM, sumber_akses: "berbayar", selesai_pada: "2026-12-11T02:00:00Z" }),
      sesiBaris("j1", ID_A, { status: "berjalan", dibuat_pada: "2026-12-12T01:00:00Z", selesai_pada: null }),
      sesiBaris("lain", ID_B),
    );
    db.latihan_jawaban.push(...jawab("g1", 5, 4), ...jawab("b1", 5, 2), ...jawab("j1", 2), ...jawab("lain", 5, 5));
  });

  it("jumlah soal per subtes dan soal gratis hanya dari latihan pemilik", async () => {
    const p = await server.progresLatihan({ tipe: "siswa", id: ID_A });
    assert.ok(p !== "gagal");
    assert.deepEqual(p.dikerjakan, { [SUB_PU]: 7, [SUB_PM]: 5 });
    assert.equal(p.soalGratis, 7);
    assert.deepEqual(p.mulaiBerjalan, { j1: "2026-12-12T01:00:00Z" });
    const kosong = await server.progresLatihan(null);
    assert.ok(kosong !== "gagal" && kosong.soalGratis === 0);
  });

  it("riwayat singkat: terbaru dulu, berlangsung dan selesai, maksimal 5; tamu dan siswa lain tidak bocor", async () => {
    const p = await server.progresLatihan({ tipe: "siswa", id: ID_A });
    assert.ok(p !== "gagal");
    const r = await halaman.muatRiwayatSingkat(kuki(ID_A), p.berjalan, p.mulaiBerjalan);
    assert.deepEqual(r.item.map((x) => [x.sesiId, x.selesai, x.nilai]), [["j1", false, 2], ["b1", true, 2], ["g1", true, 4]]);
    assert.equal(r.adaSelesai, true);
    assert.deepEqual(await halaman.muatRiwayatSingkat(kuki(null), [], {}), { item: [], adaSelesai: false });
    for (let i = 0; i < 6; i++) db.latihan_sesi.push(sesiBaris(`t${i}`, ID_A));
    assert.equal((await halaman.muatRiwayatSingkat(kuki(ID_A), p.berjalan, p.mulaiBerjalan)).item.length, 5);
  });

  const RIWAYAT = "./components/latihan/RiwayatSingkat.tsx";
  it("tampilan: skor atau soal terjawab, tanggal WIB, status, tautan; kosong tidak dirender", () => {
    const dasar = { subtesNama: "Penalaran Umum", waktu: "2026-12-07T18:00:00Z", total: 5 };
    const html = render(RIWAYAT, {
      item: [{ ...dasar, sesiId: "s1", selesai: true, nilai: 4 }, { ...dasar, sesiId: "s2", selesai: false, nilai: 2 }],
      adaSelesai: true,
    });
    for (const t of ["Riwayat latihan", "8 Desember 2026 · Selesai", "4/5 benar", "Berlangsung", "2/5 soal dijawab"]) assert.ok(html.includes(t), t);
    assert.match(html, /href="\/latihan-soal\/s1"/);
    assert.match(html, /href="\/latihan\/s2"/);
    assert.match(html, /href="\/latihan-soal\/riwayat"[^>]*>Lihat semua riwayat</);
    assert.match(html, /flex-wrap/);
    assert.equal(render(RIWAYAT, { item: [], adaSelesai: false }), "");
  });
});

describe("Akses Latihanmu", () => {
  it("bundel ber-grup_id sama jadi satu kartu bernama paketnya", async () => {
    aksesPerSiswa[ID_A] = [akses("x"), akses("y", { subtes_id: SUB_PM }), akses("z", { sumber: "admin", tingkat: "hots", berakhir_pada: "2027-01-31T17:00:00Z" })];
    db.latihan_akses.push(
      barisAkses("x", ID_A, { grup_id: "g1", produk_id: "gab" }),
      barisAkses("y", ID_A, { grup_id: "g1", produk_id: "gab" }),
      barisAkses("z", ID_A),
    );
    const hasil = await titik.muatAksesSaya(ID_A);
    assert.notEqual(hasil, "gagal");
    const kartu = hasil as Exclude<typeof hasil, "gagal">;
    assert.equal(kartu.length, 2);
    const gab = kartu.find((k) => k.kunci === "g1");
    assert.equal(gab?.nama, "Paket Duo");
    assert.deepEqual(gab?.isi, ["Penalaran Matematika", "Penalaran Umum"]);
    assert.equal(gab?.subtesId, null);
    assert.equal(kartu.find((k) => k.kunci === "z")?.subtesId, SUB_PU);
  });

  it("akses yang dicabut tidak tampil; baris milik siswa lain tidak pernah terbaca", async () => {
    // Database tidak mengembalikan akses yang dicabut; baris dicabut dan milik B juga disaring saat membaca rincian.
    aksesPerSiswa[ID_A] = [akses("x"), akses("cabut"), akses("milikB")];
    db.latihan_akses.push(barisAkses("x", ID_A), barisAkses("cabut", ID_A, { dicabut_pada: "2026-12-02T00:00:00Z" }), barisAkses("milikB", ID_B));
    const hasil = await titik.muatAksesSaya(ID_A);
    assert.deepEqual((hasil as { kunci: string }[]).map((k) => k.kunci), ["x"]);
    assert.deepEqual(await titik.muatAksesSaya(ID_B), []);
  });

  it("gagal baca rincian = 'gagal', bukan kosong", async () => {
    aksesPerSiswa[ID_A] = [akses("x")];
    fake.gagal.add("latihan_akses");
    assert.equal(await titik.muatAksesSaya(ID_A), "gagal");
  });

  it("kartu: sumber, cakupan, tingkat, mulai WIB, masa berlaku, tombol ke subtesnya", () => {
    const baris = (lain: Partial<BarisAkses>): BarisAkses => ({
      akses_id: "x", cakupan: "subtes", subtes_id: SUB_PU, tingkat: "reguler", sumber: "bayar", berakhir_pada: null,
      grup_id: null, produk_id: null, mulai_pada: "2026-12-01T18:00:00Z", ...lain,
    });
    const nama = new Map([[SUB_PU, "Penalaran Umum"]]);
    const kartu = gabungAkses([baris({})], nama, new Map());
    const html = render("./components/latihan/AksesSaya.tsx", { akses: kartu, hrefSubtes: "/latihan-soal/subtes" });
    for (const t of ["Akses Latihanmu", ">Dibeli<", "Penalaran Umum", "Tingkat Reguler · Mulai 2 Desember 2026", "Akses tidak ada batas waktu"]) {
      assert.ok(html.includes(t), t);
    }
    assert.match(html, new RegExp(`href="/latihan-soal/subtes#subtes-${SUB_PU}"[^>]*>Mulai latihan<`));
    assert.equal(teksMasaAkses({ sumber: "admin", berakhirPada: "2027-01-31T17:00:00Z" }), "Akses sampai 31 Januari 2027");
    assert.match(teksMasaAkses({ sumber: "bonus_kelas", berakhirPada: null }), /selama kelasmu berjalan/);
    assert.equal(render("./components/latihan/AksesSaya.tsx", { akses: [], hrefSubtes: "/x" }), "");
  });
});

describe("Kelas yang cocok untukmu", () => {
  it("tidak bergantung pada saklar penjualan; subtes terlemah dulu; maksimal 6 + tanda ada lagi", async () => {
    siapkan(false);
    const tamu = await titik.muatKelasCocok(kuki(null));
    assert.equal(tamu.items.length, 6);
    assert.equal(tamu.lebih, true);
  });

  it("kelas yang sudah diikuti tidak ditawarkan lagi, hanya untuk pemiliknya", async () => {
    db.enrollments.push({ user_id: ID_A, kelas_id: "k1" }, { user_id: ID_A, kelas_id: "k2" });
    const a = await titik.muatKelasCocok(kuki(ID_A));
    assert.deepEqual(a.items.map((k) => k.id), ["k3", "k4", "k5", "k6", "k7", "k8"]);
    assert.equal(a.lebih, false);
    assert.ok((await titik.muatKelasCocok(kuki(ID_B))).items.some((k) => k.id === "k1"));
  });

  it("gagal baca kelas yang diikuti: tidak menawarkan apa pun", async () => {
    fake.gagal.add("enrollments");
    assert.deepEqual(await titik.muatKelasCocok(kuki(ID_A)), { items: [], lebih: false });
  });

  it("kosong = tidak dirender; terisi = kartu kelas dalam grid 1/2/3 kolom", async () => {
    const KOMPONEN = "./components/latihan/KelasCocok.tsx";
    assert.equal(render(KOMPONEN, { items: [], lebih: false, sessionRole: null }), "");
    const { items } = await titik.muatKelasCocok(kuki(null));
    const html = render(KOMPONEN, { items: items.slice(0, 2), lebih: true, sessionRole: null });
    assert.match(html, /Kelas yang cocok untukmu/);
    assert.match(html, /grid-cols-1[^"]*sm:grid-cols-2[^"]*lg:grid-cols-3/);
    assert.match(html, /href="\/program\/kelas\/k1"/);
    assert.match(html, /href="\/program"[^>]*>Lihat semua kelas</);
  });

  it("dipasang di kedua halaman langkah 2, bukan di langkah 1; daftar subtes hanya di langkah 2", () => {
    for (const b of ["app/latihan/subtes/page.tsx", "app/(protected)/(siswa)/latihan-soal/subtes/page.tsx", "app/latihan/paket/page.tsx"]) {
      assert.match(readFileSync(b, "utf8"), /<KelasCocok /, b);
    }
    for (const b of ["app/latihan/page.tsx", "app/(protected)/(siswa)/latihan-soal/page.tsx"]) {
      assert.doesNotMatch(readFileSync(b, "utf8"), /KelasCocok|PilihSubtes/, b);
    }
    for (const b of ["app/latihan/subtes/page.tsx", "app/(protected)/(siswa)/latihan-soal/subtes/page.tsx"]) {
      assert.match(readFileSync(b, "utf8"), /<PilihSubtes/, b);
    }
  });
});

describe("tautan internal Latihan", () => {
  it("setiap tujuan /latihan* yang tertulis di kode punya halaman", () => {
    const ada = (rute: string) =>
      [`app/${rute}/page.tsx`, `app/(protected)/(siswa)/${rute}/page.tsx`].some((p) => existsSync(p));
    const berkas = ["app", "components", "lib"].flatMap((d) =>
      (readdirSync(d, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => `${d}/${f}`),
    );
    const tujuan = new Set<string>();
    for (const b of berkas) {
      for (const m of readFileSync(b, "utf8").matchAll(/["'`]\/(latihan(?:-soal)?(?:\/(?:subtes|paket|riwayat))?)(?=["'`?#])/g)) tujuan.add(m[1]);
    }
    for (const t of ["latihan", "latihan/subtes", "latihan/paket", "latihan-soal", "latihan-soal/subtes"]) assert.ok(tujuan.has(t), t);
    for (const t of tujuan) assert.ok(ada(t), t);
  });
});
