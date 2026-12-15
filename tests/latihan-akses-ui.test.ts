/**
 * Menu Kelola Paket Latihan (Admin): daftar paket (tambah, edit, hapus), form di modal, dan simpan hanya yang berubah.
 * Tampilan dirender di proses terpisah (react-dom/server menolak kondisi "react-server" runner tes).
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  jalankanLangkah,
  langkahSimpanKartu,
  periksaJumlahSoal,
  ringkasanProduk,
  selaraskanIsian,
  susunPesanSimpan,
  type IsianProduk,
  type Produk,
} from "@/lib/shared/latihan/paket";

/** `komponen`: nama ekspor yang dirender ("default" = halaman menu; "FormPaket" = isi modal tambah/edit). */
function render(props: unknown, komponen = "default"): string {
  const kode = `
    (await import("node:module")).default._extensions[".css"] = () => {};
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const R = await import("next/dist/shared/lib/app-router-context.shared-runtime.js");
    const konteks = (R.default ?? R).AppRouterContext;
    const mod = await import(process.argv[1]);
    const modul = typeof mod.default === "function" || mod.default?.default === undefined ? mod : mod.default;
    const nama = process.argv[3];
    const K = nama === "default" ? (typeof mod.default === "function" ? mod.default : mod.default.default) : (mod[nama] ?? modul[nama]);
    process.stdout.write(renderToStaticMarkup(
      React.createElement(konteks.Provider, { value: {} }, React.createElement(K, JSON.parse(process.argv[2])))));
  `;
  return execFileSync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", kode, "./components/admin/KelolaPaketLatihanClient.tsx", JSON.stringify(props), komponen],
    { cwd: process.cwd(), encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } },
  );
}

const S1 = "11111111-1111-4111-8111-111111111111";
const P_SUBTES = "22222222-2222-4222-8222-222222222222";
const P_SEMUA = "33333333-3333-4333-8333-333333333333";
const S2 = "44444444-4444-4444-8444-444444444444";
const P_GAB = "55555555-5555-4555-8555-555555555555";
const isian: IsianProduk = {
  nama: "Latihan Penalaran Umum",
  hargaNormal: 50000,
  hargaDiskon: null,
  berlakuSampai: "2099-12-31",
  dijualMulai: null,
  dijualSampai: null,
  durasiMinimumHari: null,
  aktif: true,
};
const produkSubtes: Produk = { ...isian, id: P_SUBTES, cakupan: "subtes", subtesId: S1, subtesIds: [], tingkat: "reguler" };
const produkSemua: Produk = { ...isian, id: P_SEMUA, nama: "Latihan Semua Subtes", cakupan: "semua", subtesId: null, subtesIds: [], tingkat: "reguler", hargaNormal: 89000, aktif: false };
const produkGab: Produk = { ...isian, id: P_GAB, nama: "Paket PU dan PM", cakupan: "pilihan", subtesId: null, subtesIds: [S1, S2], tingkat: "hots", hargaNormal: 70000, berlakuSampai: null };
const data = (p: Produk[] = [produkSubtes, produkSemua], akses: unknown[] = []) => ({
  produk: p,
  penjualanAktif: false,
  pengaturanBayar: { hargaBayarMinimum: 10000, ambangMetodeMurah: 50000, batasiMetodeMurah: false, maksTagihanMenunggu: 3 },
  subtes: [
    { id: S1, nama: "Penalaran Umum", jumlahSoalPaket: 30, terbit: { mudah: 40, sedang: 40, hots: 40 } },
    { id: S2, nama: "Penalaran Matematika", jumlahSoalPaket: null, terbit: { mudah: 40, sedang: 40, hots: 40 } },
  ],
  akses,
});

const diperluas = (html: string, id: string) => new RegExp(`id="${id}-tombol"[^>]*aria-expanded="(true|false)"|aria-expanded="(true|false)"[^>]*id="${id}-tombol"`).exec(html);
const buka = (html: string, id: string) => {
  const m = diperluas(html, id);
  assert.ok(m, `tombol ${id} ada`);
  return (m[1] ?? m[2]) === "true";
};
/** Satu baris daftar paket (elemen <li>) menurut nama paket. */
const baris = (html: string, nama: string) => {
  const m = new RegExp(`<li[^>]*>(?:(?!</li>)[\\s\\S])*?${nama}(?:(?!</li>)[\\s\\S])*?</li>`).exec(html);
  assert.ok(m, `baris ${nama} ada`);
  return m[0];
};
const form = (produk: Produk | null, data0 = data()) =>
  render({ produk, semua: data0.produk, subtes: data0.subtes, onSelesai: null, onTutup: null }, "FormPaket");

describe("menu paket latihan: daftar paket", () => {
  it("awal: Produk dan harga terbuka (daftar); Pemegang akses tertutup; tombol Tambah paket", () => {
    const html = render({ data: data() });
    assert.equal(buka(html, "bagian-produk"), true);
    assert.equal(buka(html, "bagian-akses"), false);
    assert.match(html, /Pemegang akses \(0\)/);
    assert.match(html, /<button[^>]*aria-controls="bagian-produk-isi"/);
    assert.match(html, /\+ Tambah paket/);
    assert.doesNotMatch(html, /id="produk-[0-9a-f-]+-tombol"/, "kartu akordeon per produk sudah diganti daftar");
  });

  it("tiap baris: nama, lencana jenis dan tingkat, Aktif/Nonaktif, ringkasan satu baris, tombol Edit dan Hapus", () => {
    const html = render({ data: data([produkSubtes, produkSemua, produkGab]) });
    const subtes = baris(html, "Latihan Penalaran Umum");
    assert.match(subtes, /Satu subtes[\s\S]*Reguler[\s\S]*Aktif/);
    assert.match(subtes, /Rp50\.000 \| akses s\.d\. 31 Des 2099 \| 30 soal/);
    assert.match(subtes, /aria-label="Edit Latihan Penalaran Umum"/);
    assert.match(subtes, /aria-label="Hapus Latihan Penalaran Umum"/);
    const semua = baris(html, "Latihan Semua Subtes");
    assert.match(semua, /Semua subtes[\s\S]*Reguler[\s\S]*Nonaktif/);
    assert.match(semua, /Rp89\.000 \| akses s\.d\. 31 Des 2099/);
    const gab = baris(html, "Paket PU dan PM");
    assert.match(gab, /Gabungan[\s\S]*HOTS[\s\S]*Aktif/);
    assert.match(gab, /Rp70\.000 \| tanpa batas waktu \| 2 subtes/);
  });

  it("jendela jual tampil di ringkasan; tanpa tanggal berakhir = 'tanpa batas waktu'", () => {
    const p: Produk = { ...produkSubtes, hargaNormal: 15000, berlakuSampai: null, dijualMulai: "2099-01-01", dijualSampai: "2099-01-15" };
    const html = render({ data: data([p]) });
    assert.match(baris(html, "Latihan Penalaran Umum"), /Rp15\.000 \| dijual 1-15 Jan 2099 \| tanpa batas waktu \| 30 soal/);
    assert.doesNotMatch(html, /akses s\.d\./);
    assert.equal(ringkasanProduk({ ...produkSemua, hargaNormal: null, berlakuSampai: null }, null), "Belum diatur");
    assert.equal(ringkasanProduk({ ...produkSubtes, hargaDiskon: 40000 }, null), "Rp40.000 | akses s.d. 31 Des 2099 | 20 soal");
  });

  it("dikelompokkan menurut jenis dengan jumlahnya; filter jenis tersedia; daftar kosong punya petunjuk", () => {
    const html = render({ data: data([produkSubtes, produkSemua, produkGab]) });
    for (const t of ["Satu subtes \\(1\\)", "Gabungan \\(1\\)", "Semua subtes \\(1\\)"]) assert.match(html, new RegExp(`<h3[^>]*>${t}</h3>`));
    assert.ok(html.indexOf("Satu subtes (1)</h3>") < html.indexOf("Gabungan (1)</h3>") && html.indexOf("Gabungan (1)</h3>") < html.indexOf("Semua subtes (1)</h3>"));
    assert.match(html, /aria-label="Saring jenis paket"/);
    assert.match(html, /aria-pressed="true"[^>]*>Semua \(3\)</);
    assert.match(render({ data: data([]) }), /Belum ada paket\. Klik &quot;Tambah paket&quot; untuk mulai\./);
  });

  it("pengaturan hilang aman: halaman tetap tampil dengan daftar kosong, penjualan nonaktif", () => {
    const html = render({ data: data([]) });
    assert.match(html, /Penjualan aktif/);
    assert.match(html, /aria-label="Penjualan aktif"[^>]*aria-checked="false"|aria-checked="false"[^>]*aria-label="Penjualan aktif"/);
  });

  it("daftar pemegang akses sadar-sumber: bayar NULL = tanpa batas waktu, bonus NULL = mengikuti kelas, admin = tanggal", () => {
    const akses = (id: string, sumber: string, berakhirPada: string | null) => ({
      id, nama: "Siswa Uji", email: "siswa@contoh.test", cakupan: "Penalaran Umum", subtesNama: ["Penalaran Umum"], tingkat: "reguler", sumber, berakhirPada,
      status: "aktif", alasanCabut: null,
    });
    const html = render({
      data: data(undefined, [
        akses("a1", "bayar", null),
        akses("a2", "bonus_kelas", null),
        akses("a3", "admin", "2027-01-31T17:00:00+00:00"),
        akses("a4", "bayar", "2027-01-31T17:00:00+00:00"),
      ]),
      bukaAwal: { akses: true },
    });
    assert.match(html, /Pembelian · Aktif · tanpa batas waktu/);
    assert.match(html, /Bonus kelas · Aktif · mengikuti kelas/);
    assert.match(html, /Diberikan Admin · Aktif · sampai 31 Januari 2027/);
    assert.match(html, /Pembelian · Aktif · sampai 31 Januari 2027/);
    assert.equal(html.match(/mengikuti kelas/g)?.length, 1, "'mengikuti kelas' hanya untuk bonus kelas");
  });

  it("akses paket gabungan tampil SATU entri yang menyebut semua subtesnya", () => {
    const entri = {
      id: "g1", nama: "Siswa Uji", email: "siswa@contoh.test", cakupan: "Gabungan: Penalaran Umum, Penalaran Matematika",
      subtesNama: ["Penalaran Umum", "Penalaran Matematika"], tingkat: "reguler", sumber: "admin", berakhirPada: "2027-01-31T17:00:00+00:00",
      status: "aktif", alasanCabut: null,
    };
    const html = render({ data: data(undefined, [entri]), bukaAwal: { akses: true } });
    assert.match(html, /Pemegang akses \(1\)/);
    assert.equal(html.match(/Gabungan: Penalaran Umum, Penalaran Matematika/g)?.length, 1);
  });

  it("kartu subtes siswa memakai teks sadar-sumber", () => {
    const sumber = readFileSync("components/latihan/PilihSubtes.tsx", "utf8");
    assert.match(sumber, /labelAkses\(milik\.sampai, milik\.tanpaBatas\)/);
  });
});

describe("menu paket latihan: form tambah dan edit (modal)", () => {
  it("tambah: judul, nama, jenis cakupan (satu subtes, gabungan, semua), tingkat, subtes, dua tanggal jual, bantuan; Simpan nonaktif", () => {
    const html = form(null);
    assert.match(html, />Tambah paket</);
    assert.match(html, /aria-label="Nama paket"/);
    assert.match(html, /<option value="subtes"[^>]*>Satu subtes<\/option><option value="pilihan"[^>]*>Gabungan beberapa subtes<\/option><option value="semua"[^>]*>Semua subtes<\/option>/);
    assert.match(html, /<option value="reguler"[^>]*>Reguler<\/option><option value="hots"[^>]*>HOTS<\/option>/);
    assert.match(html, /aria-label="Subtes"/);
    assert.match(html, /Penjualan dibuka \(opsional\)/);
    assert.match(html, /Penjualan ditutup \(opsional\)/);
    assert.equal(html.match(/type="date"/g)?.length, 2);
    assert.match(html, /asal jendela penjualannya tidak tumpang tindih/);
    assert.match(html, /Setelah tanggal ini paket tidak bisa dibeli\. Kosong = dijual selama aktif\./);
    assert.match(html, /Kosong = tanpa diskon\./);
    assert.match(html, /<button[^>]*disabled=""[^>]*>Simpan<\/button>/);
    assert.doesNotMatch(html, /Jaminan akses minimum|Akses berakhir pada/);
  });

  it("saran harga hanya untuk gabungan dan semua subtes; satuan tanpa saran; tidak ada penolakan harga", () => {
    const satuan = (id: string, subtes: string, harga: number, lain: Partial<Produk> = {}): Produk => ({ ...produkSubtes, id, nama: id, subtesId: subtes, hargaNormal: harga, ...lain });
    const dasar = [satuan("pu", S1, 50000), satuan("pm", S2, 40000, { hargaDiskon: 30000 })];
    // Semua subtes (hanya dua subtes di data uji): saran = jumlah harga efektif satuan yang sedang dijual.
    const semuaBaru = form(null, { ...data(dasar) });
    assert.doesNotMatch(semuaBaru, /Saran harga/, "paket baru default satuan: tanpa saran");
    const edit = (p: Produk, lain: Produk[] = dasar) => form(p, data([...lain, p]));
    const gab = { ...produkGab, tingkat: "reguler" as const, hargaNormal: 80000, aktif: true };
    const html = edit(gab);
    assert.match(html, /Saran harga: Rp\s?80\.000/);
    assert.match(html, /Lebih mahal atau sama dengan membeli satuan\./, "80.000 >= 80.000");
    assert.doesNotMatch(html, /harus lebih murah|Aktifkan paket satuan/);
    const murah = edit({ ...gab, hargaNormal: 79999 });
    assert.match(murah, /Saran harga: Rp\s?80\.000/);
    assert.doesNotMatch(murah, /Lebih mahal atau sama/);
    // Satuan PM belum ada: saran dari yang ada + nama subtes yang belum punya harga; peringatan harga tidak muncul.
    const sebagian = edit(gab, [dasar[0]]);
    assert.match(sebagian, /Saran harga: Rp\s?50\.000/);
    assert.match(sebagian, /belum ada harga satuan untuk: Penalaran Matematika/);
    assert.doesNotMatch(sebagian, /Lebih mahal atau sama/);
    // Tanpa satuan sama sekali: hanya daftar subtes tanpa harga; tombol Simpan tidak diblokir oleh harga.
    const kosong = edit({ ...gab, hargaNormal: 999999 }, []);
    assert.doesNotMatch(kosong, /Saran harga/);
    assert.match(kosong, /belum ada harga satuan untuk: Penalaran Umum, Penalaran Matematika/);
    assert.doesNotMatch(kosong, /text-danger/);
    // Satuan sedang tidak dijual (nonaktif) tidak dihitung.
    assert.doesNotMatch(edit(gab, [satuan("pu", S1, 50000, { aktif: false }), dasar[1]]), /Saran harga: Rp\s?80\.000/);
  });

  it("stok HOTS: peringatan tidak memblokir di paket HOTS satuan, gabungan, dan semua; reguler tidak memunculkannya", () => {
    const sedikit = { ...data(), subtes: data().subtes.map((s) => ({ ...s, terbit: { ...s.terbit, hots: 5 } })) };
    const hots = (lain: Partial<Produk>): Produk => ({ ...produkSubtes, tingkat: "hots", ...lain });
    const satuan = form(hots({}), { ...sedikit, produk: [hots({})] });
    assert.match(satuan, /Stok HOTS subtes Penalaran Umum baru 5, sebaiknya minimal 60\./, "30 soal per latihan x 2");
    assert.doesNotMatch(satuan, /Penalaran Matematika baru/);
    const gabungan = hots({ id: "g", cakupan: "pilihan", subtesId: null, subtesIds: [S1, S2] });
    const htmlGab = form(gabungan, { ...sedikit, produk: [gabungan] });
    assert.match(htmlGab, /Stok HOTS subtes Penalaran Umum baru 5, sebaiknya minimal 60\./);
    assert.match(htmlGab, /Stok HOTS subtes Penalaran Matematika baru 5, sebaiknya minimal 40\./, "bawaan 20 soal x 2");
    const semua = hots({ id: "s", cakupan: "semua", subtesId: null });
    assert.match(form(semua, { ...sedikit, produk: [semua] }), /Penalaran Umum baru 5[\s\S]*Penalaran Matematika baru 5/);
    assert.doesNotMatch(form(produkSubtes, sedikit), /Stok HOTS/, "paket reguler tidak diperingatkan soal HOTS");
    const cukup = { ...data(), subtes: data().subtes.map((s) => ({ ...s, terbit: { ...s.terbit, hots: 60 } })) };
    assert.doesNotMatch(form(hots({}), { ...cukup, produk: [hots({})] }), /Stok HOTS/);
  });

  it("tambah paket satuan: jumlah soal baru muncul setelah subtes dipilih (sebelumnya 'Pilih subtes dulu.')", () => {
    const html = form(null);
    assert.match(html, /Pilih subtes dulu\./);
    assert.doesNotMatch(html, /Berlaku untuk semua paket subtes ini\./);
  });

  it("edit paket satuan: nama terisi, jenis/subtes/tingkat hanya teks, jumlah soal dengan bantuan 'Berlaku untuk semua paket subtes ini.'", () => {
    const html = form(produkSubtes);
    assert.match(html, />Edit paket</);
    assert.match(html, /value="Latihan Penalaran Umum"/);
    assert.match(html, /Satu subtes · Reguler · Penalaran Umum/);
    assert.match(html, /tidak bisa diubah/);
    assert.doesNotMatch(html, /aria-label="Jenis cakupan"/);
    assert.match(html, /Jumlah soal per latihan[\s\S]*?value="30"/);
    assert.match(html, /Berlaku untuk semua paket subtes ini\./);
    assert.equal(html.match(/inputMode="numeric"/g)?.length, 3, "harga normal, harga diskon, jumlah soal");
    assert.match(html, /<button[^>]*disabled=""[^>]*>Simpan<\/button>/, "Simpan nonaktif tanpa perubahan");
  });

  it("edit paket gabungan dan semua subtes: tanpa isian jumlah soal; gabungan menyebut subtesnya", () => {
    const gab = form(produkGab);
    assert.match(gab, /Gabungan · HOTS · Penalaran Umum, Penalaran Matematika/);
    assert.doesNotMatch(gab, /Berlaku untuk semua paket subtes ini\./);
    assert.match(gab, /Memakai jumlah soal tiap subtes\./);
    assert.equal(gab.match(/inputMode="numeric"/g)?.length, 2);
    const semua = form(produkSemua);
    assert.match(semua, /Memakai jumlah soal tiap subtes\./);
    assert.equal(semua.match(/inputMode="numeric"/g)?.length, 2);
  });

  it("produk lama yang masih bertanggal: ada kotak centang 'jadikan tanpa batas waktu'; produk tanpa tanggal tidak", () => {
    const bertanggal = form(produkSubtes);
    assert.match(bertanggal, /masih dibatasi sampai 31 Des 2099 \(pengaturan lama\)/);
    assert.match(bertanggal, /type="checkbox"/);
    assert.match(bertanggal, /Jadikan tanpa batas waktu\./);
    assert.doesNotMatch(form({ ...produkSubtes, berlakuSampai: null }), /masih dibatasi|type="checkbox"/);
    assert.match(bertanggal, /Aktif cukup dengan harga normal\. Akses yang dibeli berlaku tanpa batas waktu\./);
  });

  it("edit memuat jendela jual yang tersimpan", () => {
    const html = form({ ...produkSubtes, dijualMulai: "2099-01-01", dijualSampai: "2099-01-15" });
    assert.match(html, /value="2099-01-01"/);
    assert.match(html, /value="2099-01-15"/);
  });

  it("hapus memakai dialog konfirmasi; hasilnya 'Dihapus.' atau 'Diarsipkan karena sudah pernah dipakai.'; tanpa window.confirm", () => {
    const sumber = readFileSync("components/admin/KelolaPaketLatihanClient.tsx", "utf8");
    assert.match(sumber, /function KonfirmasiHapus/);
    assert.match(sumber, /aksi: "hapus_produk"/);
    assert.match(sumber, /Diarsipkan karena sudah pernah dipakai\./);
    assert.match(sumber, /"Dihapus\."/);
    assert.match(sumber, /Yakin hapus paket/);
    assert.doesNotMatch(sumber, /window\.confirm|\bconfirm\(/);
    assert.match(sumber, /<Modal open=\{hapus !== null\}/);
    assert.match(sumber, /<Modal open=\{formTerbuka\}/);
  });

  it("buka/tutup bagian tidak hilang saat data dimuat ulang sesudah simpan; ringkasan baris ikut data baru", () => {
    const buka0 = { produk: true, akses: false };
    const sebelum = render({ data: data(), bukaAwal: buka0 });
    const sesudah = render({ data: data([{ ...produkSubtes, hargaNormal: 65000 }, produkSemua]), bukaAwal: buka0 });
    for (const html of [sebelum, sesudah]) {
      assert.equal(buka(html, "bagian-produk"), true);
      assert.equal(buka(html, "bagian-akses"), false);
    }
    assert.match(sebelum, /Rp50\.000 \| akses/);
    assert.match(sesudah, /Rp65\.000 \| akses/);
  });
});

describe("menu paket latihan: simpan hanya yang berubah", () => {
  const dasar = { produkId: P_SUBTES, subtesId: S1, dimuat: isian, sekarang: isian, punyaJumlah: true, jumlahDimuat: 30, jumlahBaru: 30 };

  it("tanpa perubahan: tidak ada yang dikirim", () => {
    assert.deepEqual(langkahSimpanKartu(dasar), []);
  });

  it("kartu tidak mengirim tanggal berakhir/durasi; hanya 'jadikan tanpa batas waktu' yang mengirim berlakuSampai: null", () => {
    // Bentuk isian kartu (nilaiDariKartu) tidak memuat kunci tanggal berakhir: produk bertanggal tidak ikut berubah.
    const dariKartu = { hargaNormal: 65000, hargaDiskon: null, dijualSampai: null, aktif: true };
    assert.deepEqual(langkahSimpanKartu({ ...dasar, sekarang: dariKartu }).map((l) => l.isi), [
      { aksi: "simpan_produk", produkId: P_SUBTES, hargaNormal: 65000 },
    ]);
    assert.deepEqual(langkahSimpanKartu({ ...dasar, sekarang: { ...dariKartu, hargaNormal: 50000, berlakuSampai: null } }).map((l) => l.isi), [
      { aksi: "simpan_produk", produkId: P_SUBTES, berlakuSampai: null },
    ]);
    // Produk yang memang tanpa tanggal: tidak ada yang dikirim sama sekali.
    const polos = { ...isian, berlakuSampai: null };
    assert.deepEqual(langkahSimpanKartu({ ...dasar, dimuat: polos, sekarang: { ...dariKartu, hargaNormal: 50000 } }), []);
  });

  it("hanya produk berubah / hanya jumlah soal berubah / keduanya (produk dulu)", () => {
    assert.deepEqual(langkahSimpanKartu({ ...dasar, sekarang: { ...isian, hargaNormal: 65000 } }), [
      { nama: "Isian produk", isi: { aksi: "simpan_produk", produkId: P_SUBTES, hargaNormal: 65000 } },
    ]);
    assert.deepEqual(langkahSimpanKartu({ ...dasar, jumlahBaru: 25 }), [
      { nama: "Jumlah soal", isi: { aksi: "jumlah_soal", subtesId: S1, jumlah: 25 } },
    ]);
    assert.deepEqual(
      langkahSimpanKartu({ ...dasar, sekarang: { ...isian, aktif: false }, jumlahBaru: null }).map((l) => l.isi),
      [
        { aksi: "simpan_produk", produkId: P_SUBTES, aktif: false },
        { aksi: "jumlah_soal", subtesId: S1, jumlah: null },
      ],
    );
  });

  it("kartu semua subtes tidak pernah mengirim jumlah soal", () => {
    const langkah = langkahSimpanKartu({ ...dasar, punyaJumlah: false, jumlahBaru: 5, sekarang: { ...isian, hargaNormal: 1 } });
    assert.deepEqual(langkah.map((l) => l.nama), ["Isian produk"]);
  });

  it("jumlah soal memakai aturan lama: kosong = bawaan, selain itu 1-50", () => {
    assert.equal(periksaJumlahSoal(null), null);
    assert.equal(periksaJumlahSoal(1), null);
    assert.equal(periksaJumlahSoal(50), null);
    assert.match(periksaJumlahSoal(0)!, /1 sampai 50/);
    assert.match(periksaJumlahSoal(51)!, /1 sampai 50/);
  });

  it("simpan sebagian: pesan menyebut mana yang tersimpan dan mana yang gagal; semua langkah tetap dicoba", async () => {
    const langkah = langkahSimpanKartu({ ...dasar, sekarang: { ...isian, hargaNormal: 65000 }, jumlahBaru: 25 });
    const dipanggil: string[] = [];
    const kirimJumlahGagal = async (isi: Record<string, unknown>) => {
      dipanggil.push(String(isi.aksi));
      return isi.aksi === "jumlah_soal" ? "Jumlah soal diisi 1 sampai 50." : null;
    };
    const hasil = await jalankanLangkah(langkah, kirimJumlahGagal);
    assert.deepEqual(dipanggil, ["simpan_produk", "jumlah_soal"], "berurutan");
    const pesan = susunPesanSimpan(hasil);
    assert.equal(pesan.gagal, true);
    assert.equal(pesan.teks, "Isian produk tersimpan. Jumlah soal GAGAL: Jumlah soal diisi 1 sampai 50.");

    const produkGagal = susunPesanSimpan(
      await jalankanLangkah(langkah, async (isi) => (isi.aksi === "simpan_produk" ? "Harga melanggar." : null)),
    );
    assert.equal(produkGagal.teks, "Jumlah soal tersimpan. Isian produk GAGAL: Harga melanggar.");
    assert.equal(susunPesanSimpan(await jalankanLangkah(langkah, async () => null)).teks, "Tersimpan.");
    assert.equal(susunPesanSimpan(await jalankanLangkah(langkah, async () => "X")).teks, "Isian produk GAGAL: X Jumlah soal GAGAL: X");
    assert.deepEqual(susunPesanSimpan([{ nama: "Perubahan", galat: "Gagal." }]), { teks: "Gagal.", gagal: true });
  });

  it("sesudah muat ulang: isian yang belum disentuh mengikuti data baru, isian yang sedang diedit dipertahankan", () => {
    const lama = { harga: "50000", jumlah: "30", aktif: true };
    const baru = { harga: "65000", jumlah: "30", aktif: true };
    assert.deepEqual(selaraskanIsian({ ...lama, jumlah: "25" }, lama, baru), { harga: "65000", jumlah: "25", aktif: true });
    assert.deepEqual(selaraskanIsian(lama, lama, baru), baru);
  });
});
