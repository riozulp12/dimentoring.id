/**
 * Paket Latihan di aplikasi: aturan bersama, API & data menu Admin "Kelola Paket Latihan", dan akses
 * kartu siswa. Aturan database (hak akses, penjaga harga, log) diuji di latihan-akses-sql.test.ts.
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db } from "./_fakeSupabase";
import { createSessionToken, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { kondisiKartu, labelAkses, teksBonus } from "@/lib/shared/latihan/klien";
import {
  akhirTanggalWib,
  cekBentrok,
  FAKTOR_STOK_HOTS,
  hitungSaranHarga,
  JUMLAH_SOAL_BAWAAN,
  isianBerubah,
  jendelaJualTeks,
  keteranganAkhirAkses,
  langkahBuatPaket,
  muatIsianKartu,
  nilaiDariKartu,
  periksaIsian,
  periksaPaketBaru,
  peringatanHarga,
  peringatanStokHots,
  PESAN_LEBIH_MAHAL,
  ringkasanProduk,
  sedangDijual,
  teksSaranHarga,
  type Cakupan,
  type Produk,
} from "@/lib/shared/latihan/paket";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ADMIN, SISWA, SISWA_B, MENTOR] = [uuid(1), uuid(2), uuid(3), uuid(4)];
const [SUBTES_A, SUBTES_B] = [uuid(11), uuid(12)];
const [P_A, P_B, P_SEMUA, AKSES] = [uuid(21), uuid(22), uuid(23), uuid(31)];

const produk = (
  id: string,
  cakupan: Cakupan,
  subtesId: string | null,
  harga: number,
  aktif = true,
  lain: Partial<Produk> = {},
): Produk => ({
  id,
  nama: id,
  cakupan,
  subtesId,
  subtesIds: [],
  tingkat: "reguler",
  hargaNormal: harga,
  hargaDiskon: null,
  berlakuSampai: "2099-06-30",
  dijualMulai: null,
  dijualSampai: null,
  durasiMinimumHari: null,
  aktif,
  ...lain,
});
const barisProduk = (id: string, cakupan: string, subtes_id: string | null, harga: number) => ({
  id,
  nama: id === P_SEMUA ? "Latihan Semua Subtes" : "Latihan subtes",
  cakupan,
  subtes_id,
  tingkat: "reguler",
  harga_normal: harga,
  harga_diskon: null,
  berlaku_sampai: "2099-06-30",
  dijual_mulai: null,
  dijual_sampai: null,
  durasi_minimum_hari: null,
  aktif: true,
  diarsipkan_pada: null,
});

let db: Db;
let fake: ReturnType<typeof buatFakeSupabase>;
let POST: typeof import("@/app/api/admin/paket-latihan/route").POST;
let admin: typeof import("@/lib/admin/paketLatihan");
let halaman: typeof import("@/lib/latihan/halaman");

before(async () => {
  const { supabaseServer } = await import("@/lib/supabase/server");
  (await import("./helpers/sesiUji")).izinkanSesiUji(supabaseServer);
  Object.assign(supabaseServer as unknown as Record<string, unknown>, {
    from: (t: string) => fake.from(t),
    rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
  });
  POST = (await import("@/app/api/admin/paket-latihan/route")).POST;
  admin = await import("@/lib/admin/paketLatihan");
  halaman = await import("@/lib/latihan/halaman");
});

beforeEach(() => {
  db = {
    user_roles: [
      { user_id: ADMIN, role_type: "admin", status: "active" },
      { user_id: SISWA, role_type: "student", status: "active" },
    ],
    subtes: [
      { id: SUBTES_A, nama: "Penalaran Umum", kategori: "tps" },
      { id: SUBTES_B, nama: "Penalaran Matematika", kategori: "tps" },
    ],
    soal_bank: [
      { id: "q1", subtes_id: SUBTES_A, status: "terpublikasi", tingkat_kesulitan: "mudah" },
      { id: "q2", subtes_id: SUBTES_A, status: "terpublikasi", tingkat_kesulitan: "sedang" },
      { id: "q3", subtes_id: SUBTES_A, status: "terpublikasi", tingkat_kesulitan: "hots" },
      { id: "q4", subtes_id: SUBTES_A, status: "draft", tingkat_kesulitan: "mudah" },
    ],
    paket_latihan_produk: [
      barisProduk(P_A, "subtes", SUBTES_A, 50000),
      barisProduk(P_B, "subtes", SUBTES_B, 40000),
      barisProduk(P_SEMUA, "semua", null, 80000),
    ],
    paket_latihan_produk_subtes: [],
    pengaturan_latihan: [{ penjualan_aktif: false }],
    pengaturan_latihan_subtes: [{ subtes_id: SUBTES_B, jumlah_soal_paket: 30 }],
    latihan_akses: [],
    users: [{ id: SISWA, nama: "Siswa Uji", email: "siswa@contoh.test" }],
    latihan_sesi: [],
  };
  fake = buatFakeSupabase(db);
});

const kirim = async (peran: "admin" | "student" | "mentor" | null, body: unknown) => {
  const userId = { admin: ADMIN, student: SISWA, mentor: MENTOR };
  const r = await POST(
    new NextRequest("http://localhost/api/admin/paket-latihan", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(peran ? { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: userId[peran], role: peran })}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
  return { status: r.status, body: (await r.json()) as { success: boolean; error?: string } };
};
const jawabRpc = (nama: string, status: string) => {
  fake.rpcHandlers[nama] = () => ({ data: { status }, error: null });
};
const isian = {
  nama: "Paket uji",
  hargaNormal: 60000,
  hargaDiskon: null,
  berlakuSampai: "2099-06-30",
  dijualMulai: null,
  dijualSampai: null,
  durasiMinimumHari: null,
  aktif: true,
};

describe("aturan bersama", () => {
  it("saran harga: jumlah harga efektif satuan yang SEDANG dijual; nama subtes tanpa harga; bukan penolakan", () => {
    const sat = (id: string, sub: string, harga: number, lain: Partial<Produk> = {}) => produk(id, "subtes", sub, harga, true, lain);
    const dasar = [sat("a", "a", 50000), { ...sat("b", "b", 40000), hargaDiskon: 30000 }];
    assert.deepEqual(hitungSaranHarga(dasar, "reguler", ["a", "b"], "2099-03-01"), { total: 80000, subtesTanpaHarga: [] }, "diskon dipakai bila ada");
    assert.deepEqual(hitungSaranHarga(dasar, "reguler", ["a", "z"], "2099-03-01"), { total: 50000, subtesTanpaHarga: ["z"] });
    assert.deepEqual(hitungSaranHarga(dasar, "reguler", ["z"], "2099-03-01"), { total: null, subtesTanpaHarga: ["z"] });
    assert.deepEqual(hitungSaranHarga(dasar, "hots", ["a", "b"], "2099-03-01"), { total: null, subtesTanpaHarga: ["a", "b"] }, "tingkat lain tidak dihitung");
    // Hanya yang sedang dijual: nonaktif, belum dibuka, atau sudah ditutup tidak ikut; paket gabungan tidak ikut.
    const rupa = [
      sat("a1", "a", 1000, { aktif: false }),
      sat("a2", "a", 2000, { dijualMulai: "2099-04-01" }),
      sat("a3", "a", 3000, { dijualSampai: "2099-02-28" }),
      produk("g", "pilihan", null, 1, true, { subtesIds: ["a", "b"] }),
      sat("a4", "a", 9000),
    ];
    assert.deepEqual(hitungSaranHarga(rupa, "reguler", ["a"], "2099-03-01"), { total: 9000, subtesTanpaHarga: [] });
    assert.equal(hitungSaranHarga(rupa, "reguler", ["a"], "2099-04-01").total, 2000, "paket mulai dijual hari itu, termurah dipakai");
    assert.deepEqual(hitungSaranHarga(dasar, "reguler", ["a", "a", "b"], "2099-03-01").total, 80000, "subtes ganda dihitung sekali");
    const nama = (id: string) => `Subtes ${id}`;
    assert.deepEqual(teksSaranHarga({ total: 50000, subtesTanpaHarga: ["z", "y"] }, nama), ["Saran harga: Rp50.000", "belum ada harga satuan untuk: Subtes z, Subtes y"]);
    assert.deepEqual(teksSaranHarga({ total: null, subtesTanpaHarga: ["z"] }, nama), ["belum ada harga satuan untuk: Subtes z"]);
  });

  it("peringatan harga: hanya bila harga efektif >= saran dan saran lengkap; tidak pernah menolak (cekBentrok lolos)", () => {
    const lengkap = { total: 80000, subtesTanpaHarga: [] };
    assert.equal(peringatanHarga({ hargaNormal: 79999, hargaDiskon: null }, lengkap), null);
    assert.equal(peringatanHarga({ hargaNormal: 80000, hargaDiskon: null }, lengkap), PESAN_LEBIH_MAHAL);
    assert.equal(peringatanHarga({ hargaNormal: 90000, hargaDiskon: null }, lengkap), "Lebih mahal atau sama dengan membeli satuan.");
    assert.equal(peringatanHarga({ hargaNormal: 90000, hargaDiskon: 70000 }, lengkap), null, "harga diskon yang dibandingkan");
    assert.equal(peringatanHarga({ hargaNormal: null, hargaDiskon: null }, lengkap), null, "harga belum diisi");
    assert.equal(peringatanHarga({ hargaNormal: 90000, hargaDiskon: null }, { total: 50000, subtesTanpaHarga: ["z"] }), null, "saran belum lengkap");
    assert.equal(peringatanHarga({ hargaNormal: 90000, hargaDiskon: null }, { total: null, subtesTanpaHarga: [] }), null);
    // Gabungan/semua yang lebih mahal dari satuan, atau tanpa satuan sama sekali, tetap lolos pemeriksaan sisi server.
    const dasar = [produk("a", "subtes", "a", 50000), produk("b", "subtes", "b", 40000)];
    assert.equal(cekBentrok([...dasar, produk("s", "semua", null, 900000), produk("g", "pilihan", null, 1, true, { subtesIds: ["a", "z"] })]), null);
    assert.equal(cekBentrok([produk("s", "semua", null, 1000)]), null);
  });

  it("peringatan stok HOTS: subtes di himpunan dengan stok HOTS < 2x soal per latihan (bawaan bila belum diisi)", () => {
    const sub = (id: string, hots: number, jumlah: number | null) => ({ id, nama: `Sub ${id}`, jumlahSoalPaket: jumlah, terbit: { hots } });
    const semua = [sub("a", 9, null), sub("b", 20, 10), sub("c", 19, 10), sub("d", 0, 5)];
    assert.deepEqual(peringatanStokHots(["a"], semua), [`Stok HOTS subtes Sub a baru 9, sebaiknya minimal ${2 * JUMLAH_SOAL_BAWAAN}.`]);
    assert.deepEqual(peringatanStokHots(["b"], semua), [], "tepat 2x tidak diperingatkan");
    assert.deepEqual(peringatanStokHots(["b", "c", "d"], semua), ["Stok HOTS subtes Sub c baru 19, sebaiknya minimal 20.", "Stok HOTS subtes Sub d baru 0, sebaiknya minimal 10."]);
    assert.deepEqual(peringatanStokHots([], semua), []);
    assert.equal(FAKTOR_STOK_HOTS, 2);
  });

  it("bentrok: dua paket aktif berkunci sama tidak boleh punya jendela jual beririsan; kunci beda atau nonaktif boleh", () => {
    const sA = (id: string, mulai: string | null, sampai: string | null, lain: Partial<Produk> = {}) =>
      produk(id, "subtes", "a", 10000, true, { dijualMulai: mulai, dijualSampai: sampai, ...lain });
    assert.equal(cekBentrok([sA("awal", "2099-01-01", "2099-01-15"), sA("reguler", "2099-01-16", "2099-02-28")]), null, "bersebelahan");
    assert.match(cekBentrok([sA("awal", "2099-01-01", "2099-01-15"), sA("reguler", "2099-01-15", null)])!, /"awal".*"reguler"/, "sehari beririsan, menyebut nama paket");
    assert.ok(cekBentrok([sA("x", null, null), sA("y", "2099-05-01", null)]), "tanpa jendela = beririsan dengan semuanya");
    assert.equal(cekBentrok([sA("x", null, null), sA("y", null, null, { aktif: false })]), null, "nonaktif tidak dihitung");
    assert.equal(cekBentrok([sA("x", null, null), sA("y", null, null, { tingkat: "hots" })]), null, "tingkat beda");
    assert.equal(cekBentrok([sA("x", null, null), sA("y", null, null, { subtesId: "b" })]), null, "subtes beda");
    const gab = (id: string, ids: string[]) => produk(id, "pilihan", null, 10000, true, { subtesIds: ids });
    assert.ok(cekBentrok([gab("g1", ["a", "b"]), gab("g2", ["b", "a"])]), "himpunan sama (urutan bebas) bentrok");
    assert.equal(cekBentrok([gab("g1", ["a", "b"]), gab("g2", ["a", "c"])]), null, "himpunan beda");
    assert.ok(cekBentrok([produk("s1", "semua", null, 1), produk("s2", "semua", null, 1)]));
  });

  it("paket baru: nama wajib, cakupan, tingkat, 2-6 subtes gabungan tanpa duplikat, subtes harus dikenal", () => {
    const sah = new Set(["a", "b", "c", "d", "e", "f", "g"]);
    const dasar = { nama: " Early Bird ", cakupan: "subtes", subtesId: "a", tingkat: "reguler", hargaNormal: 15000 };
    const ok = periksaPaketBaru(dasar, sah);
    assert.ok("data" in ok);
    assert.equal(ok.data.nama, "Early Bird");
    assert.equal(ok.data.aktif, false, "paket baru bawaannya nonaktif");
    assert.deepEqual([ok.data.subtesId, ok.data.subtesIds], ["a", []]);
    for (const salah of [{ nama: "  " }, { cakupan: "lain" }, { tingkat: "mudah" }, { subtesId: "z" }, { subtesId: undefined }]) {
      assert.ok("pesan" in periksaPaketBaru({ ...dasar, ...salah }, sah), JSON.stringify(salah));
    }
    const pilihan = (subtesIds: unknown) => periksaPaketBaru({ ...dasar, cakupan: "pilihan", subtesId: undefined, subtesIds }, sah);
    assert.ok("data" in pilihan(["a", "b"]));
    assert.ok("data" in pilihan(["a", "b", "c", "d", "e", "f"]));
    for (const salah of [["a"], [], ["a", "b", "c", "d", "e", "f", "g"], ["a", "a"], ["a", "z"], "a,b", undefined]) {
      assert.ok("pesan" in pilihan(salah), JSON.stringify(salah));
    }
    const semuaSubtes = periksaPaketBaru({ ...dasar, cakupan: "semua", subtesId: "z" }, sah);
    assert.ok("data" in semuaSubtes);
    assert.deepEqual([semuaSubtes.data.subtesId, semuaSubtes.data.subtesIds], [null, []]);
    assert.ok("pesan" in periksaPaketBaru({ ...dasar, dijualMulai: "2099-02-01", dijualSampai: "2099-01-01" }, sah), "jendela terbalik");
  });

  it("langkah buat paket: paket dulu; jumlah soal hanya bila subtes dan berbeda", () => {
    const ok = periksaPaketBaru({ nama: "P", cakupan: "subtes", subtesId: SUBTES_A, tingkat: "reguler", hargaNormal: 1000 });
    assert.ok("data" in ok);
    const langkah = langkahBuatPaket({ paket: ok.data, punyaJumlah: true, jumlahDimuat: null, jumlahBaru: 25 });
    assert.deepEqual(langkah.map((l) => l.isi.aksi), ["buat_produk", "jumlah_soal"]);
    assert.deepEqual(langkah[0].isi, {
      aksi: "buat_produk", nama: "P", cakupan: "subtes", tingkat: "reguler", subtesId: SUBTES_A,
      hargaNormal: 1000, hargaDiskon: null, dijualMulai: null, dijualSampai: null, aktif: false,
    });
    assert.deepEqual(langkahBuatPaket({ paket: ok.data, punyaJumlah: true, jumlahDimuat: 25, jumlahBaru: 25 }).map((l) => l.isi.aksi), ["buat_produk"]);
    assert.deepEqual(langkahBuatPaket({ paket: ok.data, punyaJumlah: false, jumlahDimuat: null, jumlahBaru: 25 }).map((l) => l.isi.aksi), ["buat_produk"]);
  });

  it("jendela jual, ringkasan baris daftar, dan 'sedang dijual'", () => {
    const hari = "2026-01-10";
    assert.equal(jendelaJualTeks({ dijualMulai: "2026-01-01", dijualSampai: "2026-01-15" }, hari), "1-15 Jan");
    assert.equal(jendelaJualTeks({ dijualMulai: "2026-01-28", dijualSampai: "2026-02-05" }, hari), "28 Jan - 5 Feb");
    assert.equal(jendelaJualTeks({ dijualMulai: "2026-03-01", dijualSampai: null }, hari), "mulai 1 Mar");
    assert.equal(jendelaJualTeks({ dijualMulai: null, dijualSampai: "2026-03-01" }, hari), "sampai 1 Mar");
    assert.equal(jendelaJualTeks({ dijualMulai: null, dijualSampai: null }, hari), null);
    assert.equal(jendelaJualTeks({ dijualMulai: "2027-01-01", dijualSampai: "2027-01-15" }, hari), "1-15 Jan 2027");
    const p = produk("x", "subtes", SUBTES_A, 15000, true, { berlakuSampai: null, dijualMulai: "2026-01-01", dijualSampai: "2026-01-15" });
    assert.equal(ringkasanProduk(p, 20, hari), "Rp15.000 | dijual 1-15 Jan | tanpa batas waktu | 20 soal");
    assert.equal(ringkasanProduk(p, null, hari), "Rp15.000 | dijual 1-15 Jan | tanpa batas waktu | 20 soal", "bawaan 20 soal");
    assert.match(ringkasanProduk(produk("g", "pilihan", null, 30000, true, { subtesIds: ["a", "b", "c"], berlakuSampai: null }), null, hari), /Rp30\.000 \| tanpa batas waktu \| 3 subtes$/);
    assert.doesNotMatch(ringkasanProduk(produk("s", "semua", null, 80000, true, { berlakuSampai: null }), null, hari), /soal|subtes$/);
    assert.equal(sedangDijual(p, hari), true);
    assert.equal(sedangDijual(p, "2026-01-16"), false, "sesudah ditutup");
    assert.equal(sedangDijual(p, "2025-12-31"), false, "sebelum dibuka");
    assert.equal(sedangDijual({ ...p, aktif: false }, hari), false);
    assert.equal(sedangDijual({ ...p, hargaNormal: null }, hari), false);
    assert.equal(sedangDijual({ ...p, dijualMulai: null, dijualSampai: null }, "2099-01-01"), true);
  });

  it("kartu produk: hanya isian yang berubah dari nilai yang dimuat yang dikirim", () => {
    const dimuat = { ...isian, hargaDiskon: 55000 };
    // Tanggal berakhir akses & durasi minimum tidak ada di kartu: kuncinya tidak pernah ikut terkirim.
    assert.deepEqual(nilaiDariKartu(muatIsianKartu(dimuat)), {
      nama: "Paket uji",
      hargaNormal: 60000,
      hargaDiskon: 55000,
      dijualMulai: null,
      dijualSampai: null,
      aktif: true,
    });
    assert.deepEqual(isianBerubah(dimuat, nilaiDariKartu(muatIsianKartu(dimuat))), {}, "tanpa perubahan: tidak ada yang dikirim");
    assert.deepEqual(isianBerubah(dimuat, dimuat), {}, "tanpa perubahan: tidak ada yang dikirim");
    const sekarang = nilaiDariKartu({ ...muatIsianKartu(dimuat), hargaNormal: "65000", dijualSampai: "2099-05-01" });
    assert.deepEqual(isianBerubah(dimuat, sekarang), { hargaNormal: 65000, dijualSampai: "2099-05-01" });
    const dikirim = Object.keys(isianBerubah({ ...dimuat, berlakuSampai: null }, nilaiDariKartu({ ...muatIsianKartu(dimuat), aktif: false })));
    assert.deepEqual(dikirim, ["aktif"], "tanggal berakhir tersimpan (juga yang kosong) tidak pernah dikirim dari kartu");
    // Mengosongkan isian = null yang disengaja, tetap terkirim.
    assert.deepEqual(isianBerubah(dimuat, nilaiDariKartu({ ...muatIsianKartu(dimuat), hargaDiskon: "" })), { hargaDiskon: null });
    // Data baru (Admin lain baru menyimpan) menjadi patokan berikutnya.
    const baru = { ...dimuat, hargaNormal: 70000 };
    assert.deepEqual(isianBerubah(baru, nilaiDariKartu(muatIsianKartu(baru))), {});
  });

  it("isian produk: diskon < normal, tanggal sah, produk aktif cukup berharga (tanggal akhir opsional)", () => {
    assert.deepEqual(periksaIsian(isian), { data: isian });
    for (const salah of [
      { hargaDiskon: 60000 },
      { hargaNormal: -1 },
      { hargaNormal: 1.5 },
      { hargaNormal: null },
      { berlakuSampai: "2027-02-31" },
      { dijualSampai: "besok" },
      { durasiMinimumHari: 0 },
      { aktif: "ya" },
    ]) {
      assert.ok("pesan" in periksaIsian({ ...isian, ...salah }), JSON.stringify(salah));
    }
    assert.ok("data" in periksaIsian({ ...isian, hargaNormal: null, berlakuSampai: null, aktif: false }));
    // Tanpa tanggal berakhir: produk aktif sah (akses yang dibeli tanpa batas waktu); tanpa harga tetap ditolak.
    assert.deepEqual(periksaIsian({ ...isian, berlakuSampai: null }), { data: { ...isian, berlakuSampai: null } });
    assert.deepEqual(periksaIsian({ hargaNormal: 15000, aktif: true }), {
      data: { nama: "", hargaNormal: 15000, hargaDiskon: null, berlakuSampai: null, dijualMulai: null, dijualSampai: null, durasiMinimumHari: null, aktif: true },
    });
    const tanpaHarga = periksaIsian({ aktif: true });
    assert.ok("pesan" in tanpaHarga);
    assert.doesNotMatch(tanpaHarga.pesan, /tanggal/i, "pesan tidak lagi meminta tanggal berakhir");
  });

  it("isian yang tidak dikirim memakai nilai tersimpan; null eksplisit menghapus", () => {
    const tersimpan = { ...isian, hargaDiskon: 50000, durasiMinimumHari: 14 };
    assert.deepEqual(periksaIsian({ hargaNormal: 70000 }, tersimpan), { data: { ...tersimpan, hargaNormal: 70000 } });
    assert.deepEqual(periksaIsian({ hargaDiskon: null }, tersimpan), { data: { ...tersimpan, hargaDiskon: null } });
    // null eksplisit pada tanggal berakhir menghapusnya; produk aktif tetap sah tanpa tanggal.
    assert.deepEqual(periksaIsian({ berlakuSampai: null }, tersimpan), { data: { ...tersimpan, berlakuSampai: null } });
    assert.ok("pesan" in periksaIsian({ hargaNormal: null }, tersimpan));
  });

  it("produk aktif tidak boleh bertanggal akhir lampau (WIB); nonaktif boleh", () => {
    const wib = (geser: number) => new Date(Date.now() + 7 * 3600_000 + geser * 86_400_000).toISOString().slice(0, 10);
    const hasil = periksaIsian({ ...isian, berlakuSampai: wib(-1) });
    assert.ok("pesan" in hasil);
    assert.match(hasil.pesan, /sudah lewat/);
    assert.ok("data" in periksaIsian({ ...isian, berlakuSampai: wib(0) }));
    assert.ok("data" in periksaIsian({ ...isian, berlakuSampai: wib(-1), aktif: false }));
    // Tanggal lampau yang SUDAH tersimpan juga menghalangi aktivasi, kecuali dikosongkan.
    const lama = { ...isian, berlakuSampai: wib(-3), aktif: false };
    assert.ok("pesan" in periksaIsian({ aktif: true }, lama));
    assert.ok("data" in periksaIsian({ aktif: true, berlakuSampai: null }, lama));
  });

  it("tanggal akhir = akhir hari WIB; label akses", () => {
    assert.equal(akhirTanggalWib("2027-01-31"), "2027-01-31T17:00:00.000Z");
    assert.equal(labelAkses("2027-01-31T17:00:00+00:00"), "Akses sampai 31 Januari 2027");
    assert.equal(labelAkses(null), "Akses selama kelasmu berjalan (maksimal 120 hari sejak daftar)");
    assert.equal(labelAkses(null, true), "Akses tanpa batas waktu");
    assert.equal(labelAkses("2027-01-31T17:00:00+00:00", true), "Akses tanpa batas waktu");
  });

  it("keterangan akhir akses sadar-sumber: NULL berarti lain pada bayar, bonus kelas, dan admin", () => {
    assert.equal(keteranganAkhirAkses("bayar", null), "tanpa batas waktu");
    assert.equal(keteranganAkhirAkses("bonus_kelas", null), "mengikuti kelas");
    assert.equal(keteranganAkhirAkses("bayar", "2027-01-31T17:00:00+00:00"), "sampai 31 Januari 2027");
    assert.equal(keteranganAkhirAkses("admin", "2027-01-31T17:00:00+00:00"), "sampai 31 Januari 2027");
    assert.equal(keteranganAkhirAkses("bonus_kelas", "2027-01-31T17:00:00+00:00"), "sampai 31 Januari 2027");
    assert.doesNotMatch(keteranganAkhirAkses("admin", null), /tanpa batas|mengikuti kelas/, "admin tidak pernah tanpa batas");
  });
});

describe("API admin paket latihan", () => {
  it("hanya admin", async () => {
    for (const [peran, status] of [[null, 401], ["student", 403], ["mentor", 403]] as const) {
      assert.equal((await kirim(peran, { aksi: "penjualan", aktif: true })).status, status);
    }
    db.user_roles = db.user_roles.filter((r) => r.user_id !== ADMIN);
    assert.equal((await kirim("admin", { aksi: "penjualan", aktif: true })).status, 403);
    assert.equal(fake.rpcLog.length, 0);
  });

  it("simpan produk: lewat RPC; harga bebas (tidak ada penjaga harga), isian tidak valid ditolak sebelum menulis", async () => {
    jawabRpc("latihan_simpan_produk", "ok");
    assert.equal((await kirim("admin", { aksi: "simpan_produk", produkId: P_A, ...isian })).status, 200);
    assert.deepEqual(fake.rpcLog.at(-1)!.args, {
      p_admin_id: ADMIN,
      p_produk_id: P_A,
      p_data: {
        nama: "Paket uji",
        harga_normal: 60000,
        harga_diskon: null,
        berlaku_sampai: "2099-06-30",
        dijual_mulai: null,
        dijual_sampai: null,
        durasi_minimum_hari: null,
        aktif: true,
      },
    });
    // Hanya isian yang dikirim yang diteruskan: sisanya dipertahankan database.
    assert.equal((await kirim("admin", { aksi: "simpan_produk", produkId: P_A, hargaNormal: 65000 })).status, 200);
    assert.deepEqual(fake.rpcLog.pop()!.args.p_data, { harga_normal: 65000 });
    // Aktif tanpa tanggal berakhir: boleh, dan yang diteruskan hanya yang dikirim (tanggal tersimpan tidak disentuh).
    (db.paket_latihan_produk.find((p) => p.id === P_A) as Record<string, unknown>).berlaku_sampai = null;
    assert.equal((await kirim("admin", { aksi: "simpan_produk", produkId: P_A, aktif: true, hargaNormal: 45000 })).status, 200);
    assert.deepEqual(fake.rpcLog.pop()!.args.p_data, { harga_normal: 45000, aktif: true });
    // Harga satuan diturunkan di bawah yang lain: tidak ditolak (Admin menentukan sendiri semua harga).
    assert.equal((await kirim("admin", { aksi: "simpan_produk", produkId: P_A, ...isian, hargaNormal: 30000 })).status, 200);
    fake.rpcLog.pop();
    assert.equal(fake.rpcLog.length, 1);
    assert.equal((await kirim("admin", { aksi: "simpan_produk", produkId: uuid(99), ...isian })).status, 404);
    assert.equal((await kirim("admin", { aksi: "simpan_produk", produkId: P_A, ...isian, hargaDiskon: 99999 })).status, 400);
  });

  it("status RPC diterjemahkan; galat database 500 tanpa rincian", async () => {
    for (const [status, kode] of [["tanggal_lampau", 409], ["bentrok", 409], ["harga_melanggar", 409], ["input_tidak_valid", 400], ["tidak_berubah", 200]] as const) {
      jawabRpc("latihan_simpan_produk", status);
      assert.equal((await kirim("admin", { aksi: "simpan_produk", produkId: P_A, ...isian })).status, kode, status);
    }
    // harga_melanggar (rollback 3a terpasang): 409 dengan pesan database bila ada, selain itu pesan baku; bukan 500.
    fake.rpcHandlers.latihan_simpan_produk = () => ({ data: { status: "harga_melanggar", pesan: 'Harga paket "G" (Rp90000) harus lebih murah.' }, error: null });
    const khusus = await kirim("admin", { aksi: "simpan_produk", produkId: P_A, ...isian });
    assert.deepEqual([khusus.status, khusus.body.error], [409, 'Harga paket "G" (Rp90000) harus lebih murah.']);
    jawabRpc("latihan_simpan_produk", "harga_melanggar");
    const baku = await kirim("admin", { aksi: "simpan_produk", produkId: P_A, ...isian });
    assert.equal(baku.status, 409);
    assert.match(baku.body.error!, /harus lebih murah daripada total harga satuan/);
    const r = await kirim("admin", { aksi: "penjualan", aktif: true });
    assert.equal(r.status, 500);
    assert.doesNotMatch(r.body.error!, /function|PGRST/);
  });

  it("saklar penjualan & jumlah soal", async () => {
    jawabRpc("latihan_simpan_penjualan", "ok");
    jawabRpc("latihan_simpan_jumlah_soal", "ok");
    assert.equal((await kirim("admin", { aksi: "penjualan", aktif: true })).status, 200);
    assert.deepEqual(fake.rpcLog.at(-1)!.args, { p_admin_id: ADMIN, p_aktif: true });
    assert.equal((await kirim("admin", { aksi: "jumlah_soal", subtesId: SUBTES_A, jumlah: 25 })).status, 200);
    assert.deepEqual(fake.rpcLog.at(-1)!.args, { p_admin_id: ADMIN, p_subtes_id: SUBTES_A, p_jumlah: 25 });
    for (const jumlah of [0, 51, 2.5, "20"]) {
      assert.equal((await kirim("admin", { aksi: "jumlah_soal", subtesId: SUBTES_A, jumlah })).status, 400);
    }
    assert.equal((await kirim("admin", { aksi: "penjualan", aktif: "ya" })).status, 400);
    assert.equal((await kirim("admin", { aksi: "apa" })).status, 400);
  });

  it("buat paket: nama/cakupan/himpunan diperiksa, bentrok jendela ditolak sebelum menulis, harga gabungan bebas", async () => {
    jawabRpc("latihan_simpan_produk", "ok");
    const baru = { aksi: "buat_produk", nama: " Early Bird ", cakupan: "subtes", subtesId: SUBTES_A, tingkat: "reguler", hargaNormal: 15000, dijualMulai: "2099-01-01", dijualSampai: "2099-01-15", aktif: true };
    assert.equal((await kirim("admin", baru)).status, 409, "P_A aktif tanpa jendela: beririsan");
    (db.paket_latihan_produk.find((p) => p.id === P_A) as Record<string, unknown>).aktif = false;
    (db.paket_latihan_produk.find((p) => p.id === P_SEMUA) as Record<string, unknown>).aktif = false;
    assert.equal((await kirim("admin", baru)).status, 200);
    assert.deepEqual(fake.rpcLog.at(-1)!.args, {
      p_admin_id: ADMIN,
      p_produk_id: null,
      p_data: {
        nama: "Early Bird", cakupan: "subtes", tingkat: "reguler", subtes_id: SUBTES_A,
        harga_normal: 15000, harga_diskon: null, dijual_mulai: "2099-01-01", dijual_sampai: "2099-01-15", aktif: true,
      },
    });
    const gab = { aksi: "buat_produk", nama: "Paket PU+PM", cakupan: "pilihan", tingkat: "reguler", subtesIds: [SUBTES_A, SUBTES_B], hargaNormal: 80000, aktif: false };
    assert.equal((await kirim("admin", gab)).status, 200);
    assert.deepEqual((fake.rpcLog.at(-1)!.args.p_data as Record<string, unknown>).subtes_ids, [SUBTES_A, SUBTES_B]);
    assert.ok(!("subtes_id" in (fake.rpcLog.at(-1)!.args.p_data as object)));
    const sebelum = fake.rpcLog.length;
    for (const salah of [
      { nama: " " }, { cakupan: "lain" }, { tingkat: "x" }, { subtesIds: [SUBTES_A] }, { subtesIds: [SUBTES_A, SUBTES_A] },
      { subtesIds: [SUBTES_A, uuid(77)] }, { hargaDiskon: 90000 },
    ]) {
      assert.equal((await kirim("admin", { ...gab, ...salah })).status, 400, JSON.stringify(salah));
    }
    assert.equal((await kirim("admin", { ...baru, subtesId: uuid(77) })).status, 400, "subtes tak dikenal");
    assert.equal(fake.rpcLog.length, sebelum, "semua penolakan terjadi sebelum RPC");
    // Gabungan aktif boleh lebih mahal dari jumlah satuan (P_A, P_B aktif) dan boleh tanpa paket satuan: hanya saran.
    (db.paket_latihan_produk.find((p) => p.id === P_A) as Record<string, unknown>).aktif = true;
    assert.equal((await kirim("admin", { ...gab, hargaNormal: 900000, aktif: true })).status, 200);
  });

  it("hapus paket: lewat RPC; hasil dihapus/diarsipkan diteruskan; id tidak valid ditolak", async () => {
    fake.rpcHandlers.latihan_hapus_produk = () => ({ data: { status: "ok", hasil: "diarsipkan" }, error: null });
    const r = (await (await POST(
      new NextRequest("http://localhost/api/admin/paket-latihan", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `${SESSION_COOKIE_NAME}=${createSessionToken({ userId: ADMIN, role: "admin" })}` },
        body: JSON.stringify({ aksi: "hapus_produk", produkId: P_A }),
      }),
    )).json()) as { success: boolean; hasil?: string };
    assert.deepEqual(r, { success: true, status: "ok", hasil: "diarsipkan" } as never);
    assert.deepEqual(fake.rpcLog.at(-1)!.args, { p_admin_id: ADMIN, p_produk_id: P_A });
    assert.equal((await kirim("admin", { aksi: "hapus_produk", produkId: "x" })).status, 400);
    assert.equal((await kirim("student", { aksi: "hapus_produk", produkId: P_A })).status, 403);
    jawabRpc("latihan_hapus_produk", "tidak_ditemukan");
    assert.equal((await kirim("admin", { aksi: "hapus_produk", produkId: P_A })).status, 404);
  });

  it("pesan khusus dari database (nama paket bentrok) menggantikan pesan baku", async () => {
    fake.rpcHandlers.latihan_simpan_produk = () => ({ data: { status: "bentrok", pesan: 'Bentrok dengan paket "Early Bird".' }, error: null });
    const r = await kirim("admin", { aksi: "simpan_produk", produkId: P_A, ...isian });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, 'Bentrok dengan paket "Early Bird".');
  });

  it("beri akses: cakupan dari produk, alasan wajib; cabut: alasan wajib", async () => {
    jawabRpc("latihan_beri_akses_admin", "ok");
    jawabRpc("latihan_cabut_akses", "ok");
    const beri = { aksi: "beri_akses", userId: SISWA, produkId: P_A, berakhir: "2027-03-31", alasan: " ganti rugi " };
    assert.equal((await kirim("admin", beri)).status, 200);
    assert.deepEqual(fake.rpcLog.at(-1)!.args, {
      p_admin_id: ADMIN,
      p_user_id: SISWA,
      p_subtes_id: SUBTES_A,
      p_tingkat: "reguler",
      p_berakhir_pada: "2027-03-31T17:00:00.000Z",
      p_alasan: "ganti rugi",
      p_produk_id: P_A,
    });
    assert.equal((await kirim("admin", { ...beri, produkId: P_SEMUA })).status, 200);
    assert.equal(fake.rpcLog.at(-1)!.args.p_subtes_id, null);
    const sebelum = fake.rpcLog.length;
    for (const salah of [{ alasan: "  " }, { berakhir: "x" }, { userId: "x" }, { produkId: "x" }]) {
      assert.equal((await kirim("admin", { ...beri, ...salah })).status, 400, JSON.stringify(salah));
    }
    assert.equal((await kirim("admin", { aksi: "cabut_akses", aksesId: AKSES, alasan: "" })).status, 400);
    assert.equal(fake.rpcLog.length, sebelum);
    assert.equal((await kirim("admin", { aksi: "cabut_akses", aksesId: AKSES, alasan: "salah orang" })).status, 200);
  });
});

describe("data menu admin", () => {
  it("produk, jumlah soal terbit per tingkat, dan status pemegang akses", async () => {
    const akses = (id: string, lain: Record<string, unknown>) => ({
      id,
      user_id: SISWA,
      cakupan: "subtes",
      subtes_id: SUBTES_A,
      tingkat: "reguler",
      sumber: "admin",
      mulai_pada: "2026-01-01T00:00:00Z",
      berakhir_pada: "2099-01-01T00:00:00Z",
      dicabut_pada: null,
      dicabut_alasan: null,
      ...lain,
    });
    db.latihan_akses = [
      akses("aktif", {}),
      akses("lewat", { berakhir_pada: "2020-01-01T00:00:00Z" }),
      akses("cabut", { dicabut_pada: "2026-02-01T00:00:00Z", dicabut_alasan: "x" }),
      akses("refund", { sumber: "bayar", cakupan: "semua", subtes_id: null }),
    ];
    fake.rpcHandlers.latihan_akses_berlaku = () => ({ data: [{ akses_id: "aktif" }], error: null });
    const d = await admin.getPaketLatihanData();
    assert.ok(d);
    assert.equal(d.penjualanAktif, false);
    assert.equal(d.produk.length, 3);
    assert.deepEqual(d.subtes.map((s) => [s.nama, s.jumlahSoalPaket, s.terbit]), [
      ["Penalaran Umum", null, { mudah: 1, sedang: 1, hots: 1 }],
      ["Penalaran Matematika", 30, { mudah: 0, sedang: 0, hots: 0 }],
    ]);
    assert.deepEqual(d.akses.map((a) => [a.id, a.status, a.nama, a.cakupan]), [
      ["aktif", "aktif", "Siswa Uji", "Penalaran Umum"],
      ["lewat", "berakhir", "Siswa Uji", "Penalaran Umum"],
      ["cabut", "dicabut", "Siswa Uji", "Penalaran Umum"],
      ["refund", "tidak_berlaku", "Siswa Uji", "Semua subtes"],
    ]);
  });

  it("paket diarsipkan tidak tampil; himpunan paket gabungan terbaca; akses satu grup tampil SATU entri", async () => {
    const GAB = uuid(24);
    db.paket_latihan_produk.push(
      { ...barisProduk(uuid(25), "subtes", SUBTES_A, 99999), diarsipkan_pada: "2026-01-01T00:00:00Z" },
      { ...barisProduk(GAB, "pilihan", null, 70000), nama: "Paket PU dan PM" },
    );
    db.paket_latihan_produk_subtes = [
      { produk_id: GAB, subtes_id: SUBTES_A },
      { produk_id: GAB, subtes_id: SUBTES_B },
    ];
    const grup = uuid(40);
    const akses = (id: string, subtes: string, dibuat: string) => ({
      id, user_id: SISWA, cakupan: "subtes", subtes_id: subtes, tingkat: "reguler", sumber: "admin", grup_id: grup,
      mulai_pada: "2026-01-01T00:00:00Z", berakhir_pada: "2099-01-01T00:00:00Z", dicabut_pada: null, dicabut_alasan: null, dibuat_pada: dibuat,
    });
    db.latihan_akses = [akses("g-a", SUBTES_A, "2026-01-02T00:00:00Z"), akses("g-b", SUBTES_B, "2026-01-02T00:00:00Z")];
    fake.rpcHandlers.latihan_akses_berlaku = () => ({ data: [{ akses_id: "g-a" }, { akses_id: "g-b" }], error: null });
    const d = await admin.getPaketLatihanData();
    assert.ok(d);
    assert.deepEqual(d.produk.map((p) => p.id).sort(), [P_A, P_B, P_SEMUA, GAB].sort(), "yang diarsipkan tidak ada");
    assert.deepEqual(d.produk.find((p) => p.id === GAB)!.subtesIds.sort(), [SUBTES_A, SUBTES_B].sort());
    assert.deepEqual(d.produk.map((p) => p.cakupan), ["subtes", "subtes", "pilihan", "semua"], "urutan: satuan, gabungan, semua");
    assert.equal(d.akses.length, 1);
    assert.deepEqual([d.akses[0].cakupan, d.akses[0].subtesNama, d.akses[0].status], [
      "Gabungan: Penalaran Umum, Penalaran Matematika",
      ["Penalaran Umum", "Penalaran Matematika"],
      "aktif",
    ]);
  });

  it("galat baca = null, bukan daftar kosong", async () => {
    fake.gagal.add("latihan_akses");
    assert.equal(await admin.getPaketLatihanData(), null);
  });

  it("halaman & menu hanya untuk admin", () => {
    const page = readFileSync("app/(protected)/(admin)/kelola-paket-latihan/page.tsx", "utf8");
    assert.match(page, /session\.role !== "admin"/);
    const menu = readFileSync("components/dashboard/sidebarMenuConfig.ts", "utf8");
    assert.equal(menu.match(/href: "\/kelola-paket-latihan"/g)?.length, 1);
    assert.ok(menu.indexOf("/kelola-paket-latihan") > menu.indexOf("  admin: ["));
    assert.match(readFileSync("lib/analytics/metaPixel.ts", "utf8"), /"kelola-paket-latihan"/);
  });
});

describe("akses di kartu siswa", () => {
  const kuki = (userId: string | null, role: "student" | "mentor" = "student") => {
    const token = userId ? createSessionToken({ userId, role }) : undefined;
    return { get: (n: string) => (n === SESSION_COOKIE_NAME && token ? { value: token } : undefined) } as never;
  };
  const SUBTES = [SUBTES_A, SUBTES_B].map((id) => ({ id, nama: id, tersedia: true }));

  it("hanya akses milik siswa yang login; gabungan memakai tanggal paling lambat", async () => {
    db.user_roles.push({ user_id: SISWA_B, role_type: "student", status: "active" });
    const baris = (cakupan: string, subtes_id: string | null, berakhir_pada: string | null, sumber = "admin") => ({
      cakupan,
      subtes_id,
      sumber,
      berakhir_pada,
    });
    fake.rpcHandlers.latihan_akses_berlaku = (a) => ({
      data:
        a.p_user_id === SISWA
          ? [
              baris("subtes", SUBTES_A, "2027-02-01T00:00:00Z"),
              baris("subtes", SUBTES_A, "2027-05-01T00:00:00Z", "bayar"),
              baris("semua", null, null, "bonus_kelas"),
            ]
          : [],
      error: null,
    });
    assert.deepEqual(await halaman.muatAksesKartu(kuki(SISWA), SUBTES), {
      [SUBTES_A]: { sampai: "2027-05-01T00:00:00Z", tanpaBatas: false },
      [SUBTES_B]: { sampai: null, tanpaBatas: false },
    });
    assert.deepEqual(await halaman.muatAksesKartu(kuki(SISWA_B), SUBTES), {});
    assert.deepEqual(await halaman.muatAksesKartu(kuki(MENTOR, "mentor"), SUBTES), {});
    assert.deepEqual(await halaman.muatAksesKartu(kuki(null), SUBTES), {});
  });

  it("NULL berarti lain per sumber: bayar tanpa tanggal = tanpa batas dan mengalahkan yang bertanggal; bonus = mengikuti kelas", async () => {
    const baris = (cakupan: string, subtes_id: string | null, sumber: string, berakhir_pada: string | null) => ({
      cakupan,
      subtes_id,
      sumber,
      berakhir_pada,
    });
    const pakai = (data: unknown[]) => {
      fake.rpcHandlers.latihan_akses_berlaku = () => ({ data, error: null });
      return halaman.muatAksesKartu(kuki(SISWA), SUBTES);
    };
    // Tanpa batas (bayar, subtes A) + bonus kelas (semua, NULL) + admin bertanggal: A tanpa batas, B mengikuti kelas.
    assert.deepEqual(
      await pakai([
        baris("subtes", SUBTES_A, "bayar", null),
        baris("semua", null, "bonus_kelas", null),
        baris("subtes", SUBTES_A, "admin", "2027-05-01T00:00:00Z"),
      ]),
      { [SUBTES_A]: { sampai: "2027-05-01T00:00:00Z", tanpaBatas: true }, [SUBTES_B]: { sampai: null, tanpaBatas: false } },
    );
    // Hanya bonus NULL: bukan tanpa batas.
    assert.deepEqual(await pakai([baris("semua", null, "bonus_kelas", null)]), {
      [SUBTES_A]: { sampai: null, tanpaBatas: false },
      [SUBTES_B]: { sampai: null, tanpaBatas: false },
    });
    // Akses bayar bertanggal bukan tanpa batas.
    assert.deepEqual(await pakai([baris("subtes", SUBTES_B, "bayar", "2027-05-01T00:00:00Z")]), {
      [SUBTES_B]: { sampai: "2027-05-01T00:00:00Z", tanpaBatas: false },
    });
    assert.equal(labelAkses(null, true), "Akses tanpa batas waktu");
  });

  it("kuota bonus di kartu: hanya bila akses reguler subtes itu SEMATA-MATA bonus kelas; pembeli/Admin tidak dibatasi; gagal baca = tanpa angka", async () => {
    const baris = (cakupan: string, subtes_id: string | null, sumber: string, lain: Record<string, unknown> = {}) => ({
      cakupan, subtes_id, sumber, tingkat: "reguler", berakhir_pada: sumber === "bayar" ? null : "2027-01-15T00:00:00Z", ...lain,
    });
    fake.rpcHandlers.latihan_bonus_ringkas = () => ({
      data: [{ subtes_id: SUBTES_A, kuota: 30, sisa: 12 }, { subtes_id: SUBTES_B, kuota: 30, sisa: 0 }],
      error: null,
    });
    fake.rpcHandlers.latihan_akses_berlaku = () => ({ data: [baris("semua", null, "bonus_kelas")], error: null });
    assert.deepEqual(await halaman.muatAksesKartu(kuki(SISWA), SUBTES), {
      [SUBTES_A]: { sampai: "2027-01-15T00:00:00Z", tanpaBatas: false, bonus: { sisa: 12, kuota: 30 } },
      [SUBTES_B]: { sampai: "2027-01-15T00:00:00Z", tanpaBatas: false, bonus: { sisa: 0, kuota: 30 } },
    });
    // Subtes A dibeli: A tanpa angka bonus; B tetap berkuota (reguler), tetapi ditandai ada akses lain (HOTS berbayar).
    fake.rpcHandlers.latihan_akses_berlaku = () => ({
      data: [baris("semua", null, "bonus_kelas"), baris("subtes", SUBTES_A, "bayar"), baris("subtes", SUBTES_B, "bayar", { tingkat: "hots" })],
      error: null,
    });
    const campur = await halaman.muatAksesKartu(kuki(SISWA), SUBTES);
    assert.equal(campur[SUBTES_A].bonus, undefined);
    assert.deepEqual(campur[SUBTES_B].bonus, { sisa: 0, kuota: 30, aksesLain: true });
    // Kartu B tidak ditutup: HOTS berbayar tetap bisa dikerjakan walau kuota bonus reguler habis (jatah gratis habis pun).
    const kondisiB = (sisa: number) => kondisiKartu({ tersedia: true, berjalan: false, pernah: true, sisa, sudahBeli: true, bonusHabis: true, aksesLain: campur[SUBTES_B].bonus?.aksesLain });
    assert.deepEqual([kondisiB(0), kondisiB(5)], ["sudah_beli", "sudah_beli"]);
    assert.equal(teksBonus(campur[SUBTES_B].bonus!), "Kuota bonus soal reguler sudah terpakai");
    // Gagal baca ringkasan bonus: kartu tetap tampil tanpa angka.
    fake.rpcHandlers.latihan_akses_berlaku = () => ({ data: [baris("semua", null, "bonus_kelas")], error: null });
    fake.rpcHandlers.latihan_bonus_ringkas = () => ({ data: null, error: { message: "galat tiruan" } });
    assert.deepEqual(await halaman.muatAksesKartu(kuki(SISWA), SUBTES), {
      [SUBTES_A]: { sampai: "2027-01-15T00:00:00Z", tanpaBatas: false },
      [SUBTES_B]: { sampai: "2027-01-15T00:00:00Z", tanpaBatas: false },
    });
    // Database belum dimigrasi 3a (fungsi tidak ada): tanpa angka.
    delete fake.rpcHandlers.latihan_bonus_ringkas;
    assert.equal((await halaman.muatAksesKartu(kuki(SISWA), SUBTES))[SUBTES_A].bonus, undefined);
  });

  it("database belum dimigrasi atau galat: tanpa akses, halaman tetap jalan", async () => {
    assert.deepEqual(await halaman.muatAksesKartu(kuki(SISWA), SUBTES), {});
    fake.rpcHandlers.latihan_akses_berlaku = () => ({ data: null, error: { message: "galat tiruan" } });
    assert.deepEqual(await halaman.muatAksesKartu(kuki(SISWA), SUBTES), {});
  });
});
