/**
 * PR 4a — titik masuk Paket Latihan di aplikasi siswa: aturan tampil/sembunyi, urutan relevansi, batas 5 card,
 * dan HTML kelima titik. Tampilan dirender di proses terpisah (react-dom/server menolak kondisi "react-server").
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { menuSidebar } from "@/components/dashboard/sidebarMenuConfig";
import {
  bolehTampilPaket,
  MAKS_CARD_PANEL,
  pilihRekomendasiPaket,
  punyaAksesBerbayar,
  subtesTerlemah,
  sudahTercakup,
  susunPanel,
  tampilBarisPaketKartu,
  urutkanKelasRelevan,
  urutkanPaketRelevan,
  type KelasRingkas,
  type PaketRingkas,
  type PenawaranHasil,
} from "@/lib/shared/latihan/titikMasuk";

function render(berkas: string, props: unknown, nama = "default"): string {
  const kode = `
    (await import("node:module")).default._extensions[".css"] = () => {};
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const R = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const konteks = (R.default ?? R).AppRouterContext;
    const mod = await import(process.argv[1]);
    const modul = mod.default?.default !== undefined ? mod.default : mod;
    const K = process.argv[3] === "default" ? (typeof mod.default === "function" ? mod.default : mod.default.default) : (mod[process.argv[3]] ?? modul[process.argv[3]]);
    process.stdout.write(renderToStaticMarkup(
      React.createElement(konteks.Provider, { value: {} }, React.createElement(K, JSON.parse(process.argv[2])))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, berkas, JSON.stringify(props), nama], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

const paket = (id: string, cakupan: PaketRingkas["cakupan"], isi: string[], harga: number, lain: Partial<PaketRingkas> = {}): PaketRingkas => ({
  id,
  nama: `Paket ${id}`,
  cakupan,
  tingkat: "reguler",
  isi,
  harga,
  hemat: 0,
  dimiliki: false,
  ...lain,
});
const kelas = (id: string, subtes: string[] = []): KelasRingkas => ({ id, nama: `Kelas ${id}`, harga: 100000, subtes });

const PU = "Penalaran Umum";
const PM = "Penalaran Matematika";
const KATALOG = [
  paket("pu", "subtes", [PU], 30000),
  paket("pm", "subtes", [PM], 25000),
  paket("gab", "pilihan", [PU, PM], 45000, { hemat: 10000 }),
  paket("all", "semua", [], 90000, { hemat: 40000 }),
  paket("pu-hots", "subtes", [PU], 20000, { tingkat: "hots" }),
];

describe("aturan tampil paket", () => {
  it("bendera mati: siswa tak melihat ajakan paket; menyala atau admin: tampil", () => {
    assert.equal(bolehTampilPaket({ penjualanAktif: false, admin: false }), false);
    assert.equal(bolehTampilPaket({ penjualanAktif: true, admin: false }), true);
    assert.equal(bolehTampilPaket({ penjualanAktif: false, admin: true }), true);
  });

  it("bendera mati: panel hanya kelas (sampai 5), kelas tetap tampil; menyala: paket dulu lalu kelas", () => {
    const daftarKelas = ["k1", "k2", "k3", "k4", "k5", "k6", "k7"].map((id) => kelas(id));
    const mati = susunPanel({ paket: KATALOG, kelas: daftarKelas, subtes: PU, tampilPaket: false });
    assert.equal(mati.length, MAKS_CARD_PANEL);
    assert.ok(mati.every((i) => i.jenis === "kelas"));
    const nyala = susunPanel({ paket: KATALOG, kelas: daftarKelas, subtes: PU, tampilPaket: true });
    assert.equal(nyala.length, MAKS_CARD_PANEL);
    assert.equal(nyala.filter((i) => i.jenis === "paket").length, 3);
    assert.equal(nyala.filter((i) => i.jenis === "kelas").length, 2);
    assert.deepEqual(nyala.map((i) => i.jenis), ["paket", "paket", "paket", "kelas", "kelas"], "paket di depan");
  });

  it("paket kurang dari 3: kelas mengisi sampai 5; tidak pernah lebih dari 5", () => {
    const k = Array.from({ length: 9 }, (_, i) => kelas(`k${i}`));
    const sedikit = susunPanel({ paket: [paket("pu", "subtes", [PU], 1)], kelas: k, subtes: PU, tampilPaket: true });
    assert.equal(sedikit.length, 5);
    assert.equal(sedikit.filter((i) => i.jenis === "paket").length, 1);
    const banyak = susunPanel({ paket: Array.from({ length: 8 }, (_, i) => paket(`p${i}`, "semua", [], 1000 + i)), kelas: k, subtes: PU, tampilPaket: true });
    assert.equal(banyak.length, 5);
    assert.equal(banyak.filter((i) => i.jenis === "paket").length, 3);
    assert.deepEqual(susunPanel({ paket: [], kelas: [], subtes: PU, tampilPaket: true }), []);
  });

  it("siswa pemilik akses tidak melihat card paket yang sudah tercakup", () => {
    assert.equal(punyaAksesBerbayar([{ sumber: "bonus_kelas" }]), false, "bonus kelas bukan pembelian");
    assert.equal(punyaAksesBerbayar([{ sumber: "bayar" }]), true);
    assert.equal(punyaAksesBerbayar([{ sumber: "admin" }]), true);
    assert.equal(punyaAksesBerbayar([]), false);
    const milikPu = [{ cakupan: "subtes" as const, subtes: PU, tingkat: "reguler" as const, sumber: "bayar" as const }];
    assert.equal(sudahTercakup(KATALOG[0], milikPu), true);
    assert.equal(sudahTercakup(KATALOG[1], milikPu), false);
    assert.equal(sudahTercakup(KATALOG[2], milikPu), false, "gabungan belum seluruhnya tercakup");
    assert.equal(sudahTercakup(KATALOG[4], milikPu), false, "tingkat lain tidak ikut tercakup");
    const milikSemua = [{ cakupan: "semua" as const, subtes: null, tingkat: "reguler" as const, sumber: "admin" as const }];
    assert.equal(sudahTercakup(KATALOG[3], milikSemua), true);
    assert.equal(sudahTercakup(KATALOG[2], milikSemua), true);
    assert.equal(sudahTercakup(KATALOG[1], [{ cakupan: "subtes", subtes: PM, tingkat: "reguler", sumber: "bonus_kelas" }]), false);
    assert.equal(sudahTercakup(paket("x", "subtes", [PU], 1, { dimiliki: true }), []), true);
  });

  it("baris kecil di kartu subtes: hanya bila penjualan aktif, tersedia, bukan pemilik akses, dan jatah gratis masih ada", () => {
    const dasar = { tampilPaket: true, tersedia: true, punyaAkses: false, sisaGratis: 3 };
    assert.equal(tampilBarisPaketKartu(dasar), true);
    assert.equal(tampilBarisPaketKartu({ ...dasar, tampilPaket: false }), false);
    assert.equal(tampilBarisPaketKartu({ ...dasar, punyaAkses: true }), false);
    assert.equal(tampilBarisPaketKartu({ ...dasar, tersedia: false }), false);
    assert.equal(tampilBarisPaketKartu({ ...dasar, sisaGratis: 0 }), false, "jatah habis: kartu sudah menuju paket");
  });
});

describe("urutan relevansi", () => {
  it("paket yang mencakup subtes terlemah dulu (satuan, gabungan, semua), lalu termurah; yang tak mencakup tidak ikut", () => {
    assert.deepEqual(urutkanPaketRelevan(KATALOG, PU).map((p) => p.id), ["pu-hots", "pu", "gab", "all"]);
    assert.deepEqual(urutkanPaketRelevan(KATALOG, PM).map((p) => p.id), ["pm", "gab", "all"]);
    assert.deepEqual(urutkanPaketRelevan(KATALOG, "penalaran umum").map((p) => p.id)[1], "pu", "nama tak peka huruf besar");
    assert.ok(!urutkanPaketRelevan([...KATALOG, paket("d", "subtes", [PU], 1, { dimiliki: true })], PU).some((p) => p.id === "d"));
  });

  it("kelas yang memuat subtes dulu, sisanya urutan katalog", () => {
    const urut = urutkanKelasRelevan([kelas("a"), kelas("b", [PM]), kelas("c", [PU]), kelas("d")], PU);
    assert.deepEqual(urut.map((k) => k.id), ["c", "a", "b", "d"]);
    assert.deepEqual(urutkanKelasRelevan([kelas("a"), kelas("b")], null).map((k) => k.id), ["a", "b"]);
  });

  it("rekomendasi: paket termurah yang mencakup, lalu yang paling hemat bila ada", () => {
    assert.deepEqual(pilihRekomendasiPaket(KATALOG, PU).map((p) => p.id), ["pu-hots", "all"]);
    assert.deepEqual(pilihRekomendasiPaket(KATALOG.filter((p) => p.tingkat === "reguler"), PU).map((p) => p.id), ["pu", "all"]);
    assert.deepEqual(pilihRekomendasiPaket([paket("pu", "subtes", [PU], 1)], PU).map((p) => p.id), ["pu"]);
    assert.deepEqual(pilihRekomendasiPaket([], PU), []);
  });

  it("subtes terlemah: persentase benar terendah digabung per subtes", () => {
    assert.equal(subtesTerlemah([]), null);
    assert.equal(subtesTerlemah([{ subtesNama: PU, benar: 4, total: 5 }, { subtesNama: PM, benar: 1, total: 5 }]), PM);
    assert.equal(subtesTerlemah([{ subtesNama: PU, benar: 5, total: 5 }, { subtesNama: PM, benar: 2, total: 5 }, { subtesNama: PM, benar: 5, total: 5 }, { subtesNama: PU, benar: 0, total: 5 }]), PU);
    assert.equal(subtesTerlemah([{ subtesNama: PU, benar: 0, total: 0 }]), null);
  });
});

const penawaran = (lain: Partial<PenawaranHasil> = {}): PenawaranHasil => ({
  subtesTerlemah: PU,
  tampilPaket: true,
  rekomendasiPaket: [paket("pu", "subtes", [PU], 30000), paket("gab", "pilihan", [PU, PM], 45000, { hemat: 15000 })],
  rekomendasiKelas: kelas("k1", [PU]),
  panel: susunPanel({ paket: KATALOG, kelas: [kelas("k1", [PU]), kelas("k2"), kelas("k3")], subtes: PU, tampilPaket: true }),
  ...lain,
});
const PENAWARAN = "./components/latihan/PenawaranLatihan.tsx";

describe("tampilan penawaran di layar hasil", () => {
  it("rekomendasi: subtes terlemah, harga, 'Hemat Rp X', tombol ke /latihan/paket, tanpa 'tak terbatas'", () => {
    const html = render(PENAWARAN, { penawaran: penawaran() }, "RekomendasiHasil");
    assert.match(html, /Penalaran Umum paling perlu diasah/);
    assert.match(html, /Rp\s?30\.000/);
    assert.match(html, /Hemat Rp\s?15\.000/);
    assert.match(html, /<a[^>]*href="\/latihan\/paket"[^>]*>Lihat Paket Latihan<\/a>/);
    assert.match(html, /href="\/program\/kelas\/k1"/);
    assert.match(html, /akses semua soal, tanpa kuota/);
    assert.doesNotMatch(html, /tak terbatas|tanpa batas/i);
  });

  it("bendera mati: rekomendasi hanya kelas, tanpa tautan ke /latihan/paket", () => {
    const html = render(PENAWARAN, { penawaran: penawaran({ tampilPaket: false, rekomendasiPaket: [] }) }, "RekomendasiHasil");
    assert.doesNotMatch(html, /latihan\/paket|Paket Latihan|Hemat/);
    assert.match(html, /href="\/program\/kelas\/k1"/);
    assert.match(html, /href="\/program"/);
  });

  it("panel: judul, sticky di layar lebar, maksimal 5 card, dua tautan 'Lihat semua' bila paket tampil", () => {
    const html = render(PENAWARAN, { penawaran: penawaran() }, "PanelPenawaran");
    assert.match(html, /Latihan Berbayar dan Kelas/);
    assert.match(html, /lg:sticky lg:top-6/);
    assert.equal(html.match(/<li /g)?.length, 5);
    assert.match(html, /href="\/latihan\/paket"[^>]*>Lihat semua latihan berbayar/);
    assert.match(html, /href="\/program"[^>]*>Lihat semua kelas/);
  });

  it("panel dengan bendera mati: hanya kelas, tanpa tautan latihan berbayar", () => {
    const panel = susunPanel({ paket: KATALOG, kelas: ["a", "b", "c", "d", "e", "f"].map((id) => kelas(id)), subtes: PU, tampilPaket: false });
    const html = render(PENAWARAN, { penawaran: penawaran({ tampilPaket: false, panel }) }, "PanelPenawaran");
    assert.equal(html.match(/<li /g)?.length, 5);
    assert.doesNotMatch(html, /latihan\/paket|Paket \w+<|Lihat semua latihan berbayar/);
    assert.match(html, /Lihat semua kelas/);
  });

  it("layar hasil: tanpa penawaran tidak ada panel; hasil lama tetap utuh", () => {
    const soal = (n: number) => ({
      soalId: `s${n}`, urutan: n, tipe: "pilihan_ganda", redaksi: `P${n}`, konten: { v: 1, opsi: [{ label: "A", teks: "a" }, { label: "B", teks: "b" }] },
      bacaan: null, media: {}, dijawab: true,
      hasil: { jawaban: { opsi: "B" }, benar: n === 1, kunci: { v: 1, opsi: "B" }, pembahasan: "x" },
    });
    const props = { sesi: { sesiId: "x", subtes: { id: "a", nama: PU }, status: "selesai", jumlahSoal: 2, soal: [soal(1), soal(2)] }, tautanKonsultasi: "https://wa.me/1" };
    const tanpa = render("./components/latihan/LatihanSesi.tsx", props);
    assert.match(tanpa, /Hasil latihan Penalaran Umum/);
    assert.doesNotMatch(tanpa, /Latihan Berbayar dan Kelas|data-dua-kolom/);
    const dengan = render("./components/latihan/LatihanSesi.tsx", { ...props, penawaranAwal: penawaran() });
    assert.match(dengan, /data-dua-kolom/);
    assert.match(dengan, /Latihan Berbayar dan Kelas/);
    assert.match(dengan, /Lanjut perkuat subtes terlemahmu/);
    assert.ok(dengan.indexOf("Latihan lagi") < dengan.indexOf("Latihan Berbayar dan Kelas"), "panel sesudah hasil (di bawah pada HP)");
  });
});

describe("daftar Latihan Soal, dashboard, dan menu", () => {
  const dasar = {
    subtes: [{ id: "a", nama: PU, tersedia: true }, { id: "b", nama: PM, tersedia: true }],
    kuota: { terpakai: 4, batas: 7, sisa: 3 },
    siswa: true, perluKlaim: false, berjalan: [], adaJawaban: false, perluVerifikasi: false,
  };
  const PILIH = "./components/latihan/PilihSubtes.tsx";

  it("bendera menyala: banner di atas dan baris kecil per kartu (kecuali pemilik akses)", () => {
    const html = render(PILIH, { ...dasar, dashboard: { subtesPernah: [], akses: { a: { sampai: null, tanpaBatas: true } } }, tampilPaket: true });
    assert.match(html, /Mau akses semua soal, tanpa kuota\?/);
    assert.match(html, /href="\/latihan\/paket"[^>]*>Lihat Paket Latihan</);
    assert.equal(html.match(/3 latihan gratis tersisa/g)?.length, 1, "hanya subtes yang belum dimiliki");
    assert.match(html, /Buka semua soal di Paket/);
    assert.doesNotMatch(html, /tak terbatas/i);
  });

  it("bendera mati atau halaman publik: tidak ada banner maupun baris kecil", () => {
    const mati = render(PILIH, { ...dasar, dashboard: { subtesPernah: [], akses: {} } });
    assert.doesNotMatch(mati, /Mau akses semua soal|latihan gratis tersisa|Buka semua soal di Paket/);
    const publik = render(PILIH, { ...dasar, tampilPaket: true });
    assert.doesNotMatch(publik, /Mau akses semua soal|latihan gratis tersisa/);
  });

  it("banner hilang bila semua subtes sudah terbuka", () => {
    const akses = { a: { sampai: null, tanpaBatas: true }, b: { sampai: null, tanpaBatas: true } };
    const html = render(PILIH, { ...dasar, dashboard: { subtesPernah: [], akses }, tampilPaket: true });
    assert.doesNotMatch(html, /Mau akses semua soal|latihan gratis tersisa/);
  });

  it("card dashboard Paket Latihan menuju /latihan/paket", () => {
    const html = render("./components/latihan/KartuPaketLatihan.tsx", {});
    assert.match(html, /Paket Latihan/);
    assert.match(html, /href="\/latihan\/paket"/);
    assert.doesNotMatch(html, /tak terbatas/i);
  });

  it("menu samping: 'Paket Latihan' tepat di bawah Latihan Soal, hanya bila paketAktif", () => {
    const nama = (opsi: { latihanAktif?: boolean; paketAktif?: boolean }) =>
      menuSidebar("siswa", opsi).flatMap((g) => g.items.map((i) => i.label));
    const nyala = nama({ latihanAktif: true, paketAktif: true });
    assert.equal(nyala[nyala.indexOf("Latihan Soal") + 1], "Paket Latihan");
    assert.ok(!nama({ latihanAktif: true, paketAktif: false }).includes("Paket Latihan"));
    assert.ok(!nama({ latihanAktif: true }).includes("Paket Latihan"));
    assert.ok(!nama({ latihanAktif: false, paketAktif: true }).includes("Paket Latihan"), "saklar Latihan mati menutup semuanya");
    assert.ok(nama({ latihanAktif: true }).includes("Latihan Soal"), "menu lama tidak berubah");
  });

  it("sumber: halaman, layout, dan dashboard memakai pemutus server yang sama", () => {
    const sumber = (p: string) => readFileSync(p, "utf8");
    assert.match(sumber("app/(protected)/layout.tsx"), /bolehTampilPaketUntuk\(session\.role\)/);
    assert.match(sumber("app/(protected)/(siswa)/latihan-soal/page.tsx"), /bolehTampilPaketUntuk\(session\.role\)/);
    assert.match(sumber("lib/latihan/titikMasuk.ts"), /bolehTampilPaket\(\{ penjualanAktif: await bacaPenjualanAktif\(\), admin: role === "admin" \}\)/);
    const rute = sumber("app/api/latihan/[sesiId]/penawaran/route.ts");
    assert.match(rute, /export async function GET/);
    assert.doesNotMatch(rute, /export async function (POST|PUT|PATCH|DELETE)/, "hanya membaca");
  });
});
