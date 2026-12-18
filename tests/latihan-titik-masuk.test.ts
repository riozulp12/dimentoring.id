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
  MAKS_PAKET_LATIHAN,
  pilihPaketLengkap,
  pilihRekomendasiPaket,
  produkSorot,
  punyaAksesBerbayar,
  subtesTerlemah,
  sudahTercakup,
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
const kelas = (id: string, subtes: string[] = []): KelasRingkas => ({ id, nama: `Kelas ${id}`, subtes });
const kartu = (id: string) => ({ id, nama: `Kelas ${id}`, deskripsi: PU, hargaMulai: "Rp 100.000" });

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

  it("latihan lebih lengkap: 1-3 paket relevan, satu tempat untuk paket semua subtes", () => {
    assert.deepEqual(pilihPaketLengkap(KATALOG, PU).map((p) => p.id), ["pu-hots", "pu", "all"]);
    assert.deepEqual(pilihPaketLengkap(KATALOG, null).map((p) => p.id), ["pu-hots", "pm", "all"]);
    assert.ok(pilihPaketLengkap(KATALOG, PM).length <= MAKS_PAKET_LATIHAN);
    assert.deepEqual(pilihPaketLengkap([paket("pm", "subtes", [PM], 1)], PU), []);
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
  rekomendasiPaket: [paket("pu", "subtes", [PU], 30000), paket("gab", "pilihan", [PU, PM], 45000, { hemat: 15000 })],
  rekomendasiKelas: kartu("k0"),
  paket: [paket("pu", "subtes", [PU], 30000), paket("gab", "pilihan", [PU, PM], 45000, { hemat: 15000 })],
  kelas: [kartu("k1"), kartu("k2")],
  ...lain,
});
const PENAWARAN = "./components/latihan/PenawaranLatihan.tsx";

describe("tampilan penawaran di layar hasil", () => {
  it("blok di bawah rekap: subtes terlemah, paket, satu kartu kelas baru, tombol", () => {
    const html = render(PENAWARAN, { penawaran: penawaran() }, "RekomendasiHasil");
    assert.match(html, /Lanjut perkuat subtes terlemahmu/);
    assert.match(html, /Dari latihanmu, Penalaran Umum paling perlu diasah\./);
    assert.match(html, /akses semua soal, tanpa kuota/);
    assert.match(html, /<a[^>]*href="\/latihan\/paket\?produk=pu"[^>]*>Lihat Akses Penuh<\/a>/);
    assert.match(html, />Mulai dari<\/span><span[^>]*>Rp 100\.000</);
    assert.match(html, /line-clamp-2/);
    assert.match(html, /href="\/program\/kelas\/k0"[^>]*><span[^>]*>Lihat kelas →/);
    assert.ok(html.indexOf("Lihat semua") < html.indexOf("<ul"), "'Lihat semua' di baris judul, bukan di bawah daftar");
    assert.match(html, /href="\/program"[^>]*>Lihat semua →/);
    assert.doesNotMatch(html, /<img|tak terbatas|tanpa batas/i);
  });

  it("blok tanpa paket: kelas tetap ada, tanpa tautan latihan", () => {
    const html = render(PENAWARAN, { penawaran: penawaran({ rekomendasiPaket: [] }) }, "RekomendasiHasil");
    assert.doesNotMatch(html, /latihan\/paket|Hemat/);
    assert.match(html, /href="\/program\/kelas\/k0"/);
    assert.equal(html.match(/href="\/program"/g)?.length, 1, "satu tautan ke /program");
    assert.match(html, /href="\/program"[^>]*>Lihat semua →/);
    assert.match(html, />Lihat kelas →</);
    assert.doesNotMatch(html, />Lihat kelas<\/a>/);
  });

  it("panel tanpa paket tersisa: section latihan tidak dirender, kelas tetap", () => {
    const html = render(PENAWARAN, { penawaran: penawaran({ paket: [] }) }, "PanelPenawaran");
    assert.doesNotMatch(html, /Latihan Lebih Lengkap|latihan\/paket/);
    assert.match(html, /Lanjut Belajar/);
  });

  it("panel: latihan di atas kelas; paket dengan harga, tautan sorot, dan 'Lihat semua'", () => {
    const html = render(PENAWARAN, { penawaran: penawaran() }, "PanelPenawaran");
    assert.match(html, /lg:sticky lg:top-6/);
    assert.ok(html.indexOf("Latihan Lebih Lengkap") >= 0 && html.indexOf("Latihan Lebih Lengkap") < html.indexOf("Lanjut Belajar"));
    assert.match(html, /Buka semua soal per subtes, tanpa kuota\./);
    assert.doesNotMatch(html, /paling perlu diasah/, "kalimatnya sudah ada di blok bawah rekap");
    assert.match(html, /Rp\s?30\.000/);
    assert.match(html, /Hemat Rp\s?15\.000/);
    assert.match(html, /href="\/latihan\/paket\?produk=pu"/);
    assert.match(html, /href="\/latihan\/paket"[^>]*>Lihat semua →/);
    assert.match(html, /href="\/program\/kelas\/k1"/);
    assert.match(html, /href="\/program"[^>]*>Lihat semua →/);
    assert.doesNotMatch(html, /tak terbatas|tanpa batas|berbayar/i);
  });

  it("tanpa paket: hanya kelas, tanpa tautan latihan; tanpa keduanya: tidak dirender", () => {
    const html = render(PENAWARAN, { penawaran: penawaran({ paket: [] }) }, "PanelPenawaran");
    assert.doesNotMatch(html, /Latihan Lebih Lengkap|latihan\/paket/);
    assert.match(html, /Lanjut Belajar/);
    assert.equal(render(PENAWARAN, { penawaran: penawaran({ paket: [], kelas: [] }) }, "PanelPenawaran"), "");
    assert.equal(render(PENAWARAN, { penawaran: penawaran({ rekomendasiPaket: [], rekomendasiKelas: null }) }, "RekomendasiHasil"), "");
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
    assert.doesNotMatch(tanpa, /Lanjut Belajar|data-dua-kolom/);
    const dengan = render("./components/latihan/LatihanSesi.tsx", { ...props, penawaranAwal: penawaran() });
    assert.match(dengan, /data-dua-kolom/);
    assert.ok(dengan.indexOf("Latihan lagi") < dengan.indexOf("Latihan Lebih Lengkap"), "panel sesudah hasil (di bawah pada HP)");
    const blok = dengan.indexOf("Lanjut perkuat subtes terlemahmu");
    assert.ok(blok >= 0 && blok < dengan.indexOf("Latihan lagi"), "blok subtes terlemah di bawah rekap");
    assert.equal(dengan.match(/href="\/program\/kelas\/k0"/g)?.length, 1, "kelas di blok tidak diulang di panel");
  });
});

describe("daftar Latihan Soal, dashboard, dan menu", () => {
  const dasar = {
    subtes: [{ id: "a", nama: PU, tersedia: true }, { id: "b", nama: PM, tersedia: true }],
    kuota: { terpakai: 4, batas: 7, sisa: 3 },
    siswa: true, perluKlaim: false, berjalan: [], adaJawaban: false, perluVerifikasi: false,
  };
  const PILIH = "./components/latihan/PilihSubtes.tsx";

  const blok = (lain: Record<string, unknown> = {}, akses: Record<string, unknown> = {}) =>
    render(PILIH, { ...dasar, dashboard: { subtesPernah: [], akses }, tampilPaket: true, ...lain });

  it("daftar subtes (langkah 2): tanpa blok pilih cara; baris kecil 'Buka semua soal' ke paket kecuali pemilik akses", () => {
    const html = blok({}, { a: { sampai: null, tanpaBatas: true } });
    assert.doesNotMatch(html, /Pilih cara latihanmu|Coba Gratis|Akses Penuh/);
    assert.match(html, /id="daftar-subtes"/);
    assert.match(html, /id="subtes-a"/);
    assert.equal(html.match(/3 latihan gratis tersisa/g)?.length, 1, "hanya subtes yang belum dimiliki");
    assert.match(html, /3 latihan gratis tersisa · <a[^>]*href="\/latihan\/paket"[^>]*>Buka semua soal<\/a>/);
    assert.doesNotMatch(html, /Mau akses semua soal|tak terbatas|berbayar/i);
  });

  it("bendera mati atau halaman tamu: baris kecil tidak ada", () => {
    for (const lain of [{ tampilPaket: false }, { dashboard: undefined }]) {
      assert.doesNotMatch(blok(lain), /latihan gratis tersisa|Buka semua soal</, JSON.stringify(lain));
    }
  });

  it("kartu Latihan di dashboard: langkah 1 saat ditawarkan, paket saat jatah habis; tanpa tawaran tetap seperti semula", () => {
    const KARTU = "./components/latihan/KartuLatihan.tsx";
    const props = { kuota: { terpakai: 3, batas: 7, sisa: 4 }, berjalan: null };
    const tawar = render(KARTU, { ...props, tawarkan: true });
    assert.match(tawar, />Latihan Soal SNBT</);
    assert.match(tawar.replace(/<[^>]+>/g, ""), /Mulai gratis, atau buka semua soal/);
    assert.match(tawar, /<a[^>]*href="\/latihan-soal\/subtes"[^>]*>Mulai gratis<\/a>/);
    assert.match(tawar, /<a[^>]*href="\/latihan\/paket"[^>]*>buka semua soal<\/a>/);
    assert.match(tawar, /href="\/latihan-soal"[^>]*>Mulai Latihan</);
    assert.doesNotMatch(tawar, /berbayar|Paket Latihan/i);
    const habis = render(KARTU, { kuota: { terpakai: 7, batas: 7, sisa: 0 }, berjalan: null, tawarkan: true });
    assert.match(habis, /href="\/latihan\/paket"[^>]*>Lihat Pilihan Lanjut</);
    const biasa = render(KARTU, props);
    assert.match(biasa, />Latihan Soal</);
    assert.doesNotMatch(biasa, /Latihan Soal SNBT|buka semua soal|latihan\/paket|Akses aktif/);
    const baca = (b: string) => readFileSync(b, "utf8");
    assert.doesNotMatch(baca("components/dashboard/DashboardOverview.tsx"), /KartuPaketLatihan/, "card paket terpisah dihapus");
  });

  it("menu samping tidak punya item 'Paket Latihan' (hanya Latihan Soal)", () => {
    const nama = menuSidebar("siswa", { latihanAktif: true }).flatMap((g) => g.items.map((i) => i.label));
    assert.ok(nama.includes("Latihan Soal"));
    assert.ok(!nama.includes("Paket Latihan"));
    assert.ok(!readFileSync("components/dashboard/sidebarMenuConfig.ts", "utf8").includes("/latihan/paket"));
  });

  it("teks pra-checkout tidak memuat 'berbayar' maupun 'Paket Latihan'; teks hukum tidak berubah", () => {
    const berkas = [
      "components/latihan/PilihSubtes.tsx",
      "components/latihan/PenawaranLatihan.tsx",
      "components/latihan/KartuLatihan.tsx",
      "components/latihan/LatihanSesi.tsx",
      "components/latihan/LangkahSatu.tsx",
      "components/latihan/AksesSaya.tsx",
      "app/latihan/page.tsx",
      "app/(protected)/(siswa)/latihan-soal/page.tsx",
      "app/latihan/paket/page.tsx",
    ];
    for (const b of berkas) {
      const kode = readFileSync(b, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && !/^\s*import /.test(l)).join("\n");
      const teks = [...kode.matchAll(/(["'`])((?:(?!\1)[^\n\\])*)\1|>([^<>{}\n]+)</g)].map((m) => m[2] ?? m[3] ?? "").join("\n");
      assert.doesNotMatch(teks, /berbayar/i, b);
      assert.doesNotMatch(teks, /Paket Latihan/, b);
    }
    // KatalogPaket: judul bagian dan catatan penjualan pra-checkout diganti; dialog/persetujuan tetap.
    const katalog = readFileSync("components/latihan/KatalogPaket.tsx", "utf8");
    assert.doesNotMatch(katalog, /Pembelian Paket Latihan|tampil\("Paket Latihan/);
    assert.match(katalog, /Akses Penuh segera dibuka/);
    assert.match(katalog, /TEKS_PERSETUJUAN_PAKET_LATIHAN/);
    const hukum = readFileSync("lib/shared/kebijakan.ts", "utf8");
    assert.match(hukum, /Paket Latihan adalah produk digital; saya sudah membaca ketentuan pengembalian dana\./);
    assert.match(hukum, /Paket Latihan adalah produk digital tanpa masa percobaan/);
  });

  it("sumber: halaman daftar subtes memakai pemutus server yang sama", () => {
    const sumber = (p: string) => readFileSync(p, "utf8");
    assert.match(sumber("app/(protected)/(siswa)/latihan-soal/page.tsx"), /muatKartuAksesPenuh\(session\)/);
    assert.match(sumber("app/latihan/page.tsx"), /muatKartuAksesPenuh\(session\)/);
    assert.match(sumber("app/(protected)/(siswa)/latihan-soal/subtes/page.tsx"), /muatTawaranDaftar\(session\.role\)/);
    assert.match(sumber("lib/latihan/titikMasuk.ts"), /bolehTampilPaket\(\{ penjualanAktif: await bacaPenjualanAktif\(\), admin: role === "admin" \}\)/);
    const rute = sumber("app/api/latihan/[sesiId]/penawaran/route.ts");
    assert.match(rute, /export async function GET/);
    assert.doesNotMatch(rute, /export async function (POST|PUT|PATCH|DELETE)/, "hanya membaca");
  });
});

describe("landing page: section Latihan Soal SNBT", () => {
  const TRYOUT = "./components/sections/TryoutCTA.tsx";
  const landing = (props: unknown, env: Record<string, string> = { LATIHAN_SISWA_AKTIF: "true" }) => {
    const kode = `
      (await import("node:module")).default._extensions[".css"] = () => {};
      const React = await import("react");
      const { renderToStaticMarkup } = await import("react-dom/server");
      const mod = await import(process.argv[1]);
      const K = typeof mod.default === "function" ? mod.default : mod.default.default;
      process.stdout.write(renderToStaticMarkup(React.createElement(K, JSON.parse(process.argv[2]))));
    `;
    return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, TRYOUT, JSON.stringify(props)], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "", ...env },
    });
  };

  it("kartu latihan = kartu biasa: satu tombol ke /latihan, tanpa harga, tanpa tautan refund", () => {
    const html = landing({});
    assert.match(html, />Latihan Soal SNBT</);
    assert.match(html, /5 soal per latihan, langsung ada pembahasan\. Pilih subtes yang kamu mau\./);
    assert.match(html, /<a [^>]*href="\/latihan"[^>]*>Mulai Latihan<\/a>/);
    assert.equal((html.match(/href="\/latihan/g) ?? []).length, 1);
    assert.equal((html.match(/<article/g) ?? []).length, 2);
    assert.doesNotMatch(html, /Coba Gratis|Akses Penuh|Paling lengkap|Mulai dari Rp|pengembalian dana|berbayar|tak terbatas/i);
    assert.match(html, /Mulai dari latihan soal gratis, lalu uji kesiapanmu lewat try out\./, "subjudul section tidak berubah");
  });

  it("flag Latihan mati: section Try Out lama, tanpa kartu latihan", () => {
    const html = landing({}, { LATIHAN_SISWA_AKTIF: "" });
    assert.doesNotMatch(html, /Latihan Soal SNBT|href="\/latihan/);
    assert.match(html, /Mulai Try Out/);
  });

  it("sumber: beranda dan section tidak membaca penjualan_aktif; tak ada pelacakan baru", () => {
    for (const b of ["app/page.tsx", "components/sections/TryoutCTA.tsx"]) {
      assert.doesNotMatch(readFileSync(b, "utf8"), /muatTawaranDaftar|titikMasuk|penjualan|PilihanLatihan|formatRupiah/i, b);
    }
    assert.doesNotMatch(readFileSync("components/sections/TryoutCTA.tsx", "utf8"), /fbq|gtag|pixel|document\.cookie|localStorage/i);
  });
});

describe("tautan ke paket tertentu (?produk=)", () => {
  const dijual = [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }, { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }];

  it("UUID sah dan sedang dijual disorot; selain itu diabaikan", () => {
    assert.equal(produkSorot(dijual[1].id, dijual), dijual[1].id);
    assert.equal(produkSorot(dijual[1].id.toUpperCase(), dijual), null, "harus sama persis dengan id yang dijual");
    for (const buruk of [undefined, "", "abc", "../../etc", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa", "cccccccc-cccc-4ccc-8ccc-cccccccccccc", ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]]) {
      assert.equal(produkSorot(buruk as never, dijual), null, String(buruk));
    }
    assert.equal(produkSorot(dijual[0].id, []), null);
  });

  it("kartu yang disorot hanya diberi tanda; tidak ada dialog terbuka dan tidak ada pembelian otomatis", () => {
    const KATALOG = "./components/latihan/KatalogPaket.tsx";
    const kartu = (id: string, harga: number) => ({ id, nama: `Paket ${id}`, cakupan: "subtes", tingkat: "reguler", isi: ["Penalaran Umum"], hargaNormal: harga, harga, hemat: 0, dimiliki: false });
    const katalog = { penjualanAktif: true, reguler: [kartu("a", 30000), kartu("b", 40000)], hots: [] };
    const html = render(KATALOG, { katalog, peran: "siswa", sorot: "b" });
    assert.match(html, /id="paket-b"[^>]*data-sorot="ya"/);
    assert.doesNotMatch(html, /id="paket-a"[^>]*data-sorot/);
    assert.doesNotMatch(html, /role="dialog"|aria-modal|Bayar sekarang/i);
    const tanpa = render(KATALOG, { katalog, peran: "siswa" });
    assert.doesNotMatch(tanpa, /data-sorot/);
    const sumber = readFileSync("components/latihan/KatalogPaket.tsx", "utf8");
    const efek = sumber.slice(sumber.indexOf("if (!sorot) return;"), sumber.indexOf("}, [sorot]);"));
    assert.match(efek, /scrollIntoView/);
    assert.doesNotMatch(efek, /buka\(|setTerpilih|fetch|panggil/, "gulir saja");
    const halaman = readFileSync("app/latihan/paket/page.tsx", "utf8");
    assert.match(halaman, /produkSorot\(produk,/);
  });
});

describe("bendera seragam: Penjualan aktif dari database", () => {
  it("env NEXT_PUBLIC_LATIHAN_BERBAYAR_AKTIF tidak lagi dibaca di kode aplikasi", () => {
    for (const b of ["components/latihan/PilihSubtes.tsx", "components/latihan/LatihanSesi.tsx", "app/api/latihan/mulai/route.ts", "lib/latihan/penjualan.ts"]) {
      assert.doesNotMatch(readFileSync(b, "utf8"), /BERBAYAR_AKTIF|isLatihanBerbayarAktif|latihanBerbayarFlag/, b);
    }
    assert.match(readFileSync("app/api/latihan/mulai/route.ts", "utf8"), /tawarkanPaket: await bacaPenjualanAktif\(\)/);
  });
});

describe("dialog konfirmasi pembelian: tata letak tidak melewati tepi dialog", () => {
  const sumber = readFileSync("components/latihan/KatalogPaket.tsx", "utf8");
  const dialog = sumber.slice(sumber.indexOf("<Modal "), sumber.indexOf("</Modal>"));

  it("isi dialog tidak memakai lebar tetap atau padding ganda (Modal sudah membatasi lebar dan memberi padding)", () => {
    assert.doesNotMatch(dialog, /w-\[min\(|w-\[\d+px\]|rounded-\[20px\] bg-white p-5/);
    assert.equal(dialog.match(/flex w-full min-w-0 flex-col gap-4/g)?.length, 2, "dua tampilan: tagihan lama dan konfirmasi");
  });

  it("baris kode promo membungkus di layar sempit; baris harga sejajar kiri-kanan; ketentuan dan persetujuan membungkus", () => {
    assert.match(dialog, /<div className="flex flex-wrap gap-2">\s*<input/);
    assert.match(dialog, /min-w-0 flex-1 basis-40/);
    assert.equal(dialog.match(/<dd className="shrink-0 text-right">/g)?.length, 3, "Harga paket, Diskon, Total");
    assert.match(dialog, /min-w-0 flex-col gap-1\.5 rounded-\[14px\][^"]*break-words/);
    assert.match(dialog, /<span className="min-w-0 break-words">\{TEKS_PERSETUJUAN_PAKET_LATIHAN\}/);
    assert.equal(dialog.match(/flex flex-col-reverse gap-2 sm:flex-row sm:justify-end/g)?.length, 2, "tombol vertikal di layar sempit");
  });

  it("teks dan logika tidak berubah: judul, ringkasan refund, persetujuan, tombol", () => {
    for (const t of ["Konfirmasi pembelian", "Tagihan sebelumnya", "Kode promo (opsional)", "Harga paket", "Baca ketentuan lengkap", "Bayar sekarang", "RINGKASAN_REFUND_PAKET_LATIHAN", "TEKS_PERSETUJUAN_PAKET_LATIHAN", "onClick={bayar}"]) {
      assert.ok(dialog.includes(t), t);
    }
  });
});
