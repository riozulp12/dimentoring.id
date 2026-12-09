/**
 * Menu Kelola Paket Latihan (Admin): struktur dropdown, jumlah soal di kartu produk, dan simpan hanya yang berubah.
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

function render(props: unknown): string {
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
  return execFileSync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", kode, "./components/admin/KelolaPaketLatihanClient.tsx", JSON.stringify(props)],
    { cwd: process.cwd(), encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } },
  );
}

const S1 = "11111111-1111-4111-8111-111111111111";
const P_SUBTES = "22222222-2222-4222-8222-222222222222";
const P_SEMUA = "33333333-3333-4333-8333-333333333333";
const isian: IsianProduk = { hargaNormal: 50000, hargaDiskon: null, berlakuSampai: "2099-12-31", dijualSampai: null, durasiMinimumHari: null, aktif: true };
const produkSubtes: Produk = { ...isian, id: P_SUBTES, nama: "Latihan Penalaran Umum", cakupan: "subtes", subtesId: S1, tingkat: "reguler" };
const produkSemua: Produk = { ...isian, id: P_SEMUA, nama: "Latihan Semua Subtes", cakupan: "semua", subtesId: null, tingkat: "reguler", hargaNormal: 89000, aktif: false };
// Produk tanpa tanggal berakhir: akses yang dibeli tanpa batas waktu.
const tanpaTanggal = (p: Produk): Produk => ({ ...p, berlakuSampai: null });
const data = (p: Produk[] = [produkSubtes, produkSemua], akses: unknown[] = []) => ({
  produk: p,
  penjualanAktif: false,
  subtes: [{ id: S1, nama: "Penalaran Umum", jumlahSoalPaket: 30, terbit: { mudah: 40, sedang: 40, hots: 40 } }],
  akses,
});

/** Potongan HTML isi satu bagian dropdown. */
const isiBagian = (html: string, id: string) => {
  const m = new RegExp(`id="${id}-isi"[^>]*>([\\s\\S]*?)</form></div>`).exec(html);
  assert.ok(m, `bagian ${id} ada`);
  return m[1];
};
const diperluas = (html: string, id: string) => new RegExp(`id="${id}-tombol"[^>]*aria-expanded="(true|false)"|aria-expanded="(true|false)"[^>]*id="${id}-tombol"`).exec(html);
const buka = (html: string, id: string) => {
  const m = diperluas(html, id);
  assert.ok(m, `tombol ${id} ada`);
  return (m[1] ?? m[2]) === "true";
};

describe("menu paket latihan: dropdown dan isi kartu", () => {
  it("awal: Produk dan harga terbuka; Pemegang akses (dengan jumlah) dan tiap kartu produk tertutup", () => {
    const html = render({ data: data() });
    assert.equal(buka(html, "bagian-produk"), true);
    assert.equal(buka(html, "bagian-akses"), false);
    assert.equal(buka(html, `produk-${P_SUBTES}`), false);
    assert.equal(buka(html, `produk-${P_SEMUA}`), false);
    assert.match(html, /Pemegang akses \(0\)/);
    assert.match(html, /<button[^>]*aria-controls="bagian-produk-isi"/);
  });

  it("judul kartu memuat nama, lencana, dan ringkasan satu baris", () => {
    const html = render({ data: data() });
    assert.match(html, /Latihan Penalaran Umum[\s\S]{0,200}Aktif[\s\S]{0,200}Rp50\.000 \| akses s\.d\. 31 Des 2099 \| 30 soal/);
    assert.match(html, /Latihan Semua Subtes[\s\S]{0,200}Nonaktif[\s\S]{0,200}Rp89\.000 \| akses s\.d\. 31 Des 2099/);
    const kosong: Produk = { ...produkSemua, hargaNormal: null, berlakuSampai: null, aktif: false };
    assert.equal(ringkasanProduk(kosong, null), "Belum diatur");
    assert.equal(ringkasanProduk({ ...produkSubtes, hargaDiskon: 40000 }, null), "Rp40.000 | akses s.d. 31 Des 2099 | 20 soal");
  });

  it("produk tanpa tanggal berakhir: ringkasan 'tanpa batas waktu' (juga di judul kartu)", () => {
    const p = tanpaTanggal({ ...produkSubtes, hargaNormal: 15000 });
    assert.equal(ringkasanProduk(p, 20), "Rp15.000 | tanpa batas waktu | 20 soal");
    assert.equal(ringkasanProduk(tanpaTanggal(produkSemua), null), "Rp89.000 | tanpa batas waktu");
    const html = render({ data: data([p, tanpaTanggal(produkSemua)]) });
    assert.match(html, /Latihan Penalaran Umum[\s\S]{0,200}Aktif[\s\S]{0,200}Rp15\.000 \| tanpa batas waktu \| 30 soal/);
    assert.doesNotMatch(html, /akses s\.d\./);
  });

  it("kartu subtes memuat isian jumlah soal (nilai tersimpan); kartu semua subtes tidak, hanya teks bantu", () => {
    const html = render({ data: data() });
    const subtes = isiBagian(html, `produk-${P_SUBTES}`);
    const semua = isiBagian(html, `produk-${P_SEMUA}`);
    assert.match(subtes, /Jumlah soal per latihan[\s\S]*?value="30"/);
    assert.match(subtes, /Jumlah soal yang diterima pembeli tiap kali memulai latihan di subtes ini\./);
    assert.equal(subtes.match(/inputMode="numeric"/g)?.length, 3, "harga normal, harga diskon, jumlah soal");
    assert.doesNotMatch(semua, /Jumlah soal yang diterima pembeli/);
    assert.match(semua, /Memakai jumlah soal tiap subtes\./);
    assert.equal(semua.match(/inputMode="numeric"/g)?.length, 2, "harga normal, harga diskon");
  });

  it("bagian 'Jumlah soal per paket' terpisah sudah tidak ada", () => {
    const html = render({ data: data() });
    assert.doesNotMatch(html, /Jumlah soal per paket/);
    assert.equal(html.match(/Jumlah soal per latihan/g)?.length, 2, "sekali di kartu subtes, sekali di kartu semua (teks bantu)");
  });

  it("isian 'Akses berakhir pada' dan 'Jaminan akses minimum' dihapus; 'Penjualan ditutup (opsional)' dipertahankan", () => {
    const html = render({ data: data() });
    // (Formulir "Beri akses" memang memakai "Akses berakhir pada": itu akses manual Admin yang tetap bertanggal.)
    assert.doesNotMatch(html, /Jaminan akses minimum/);
    assert.doesNotMatch(html, /minimal mendapat akses sekian hari/);
    for (const id of [P_SUBTES, P_SEMUA]) {
      const kartu = isiBagian(html, `produk-${id}`);
      assert.doesNotMatch(kartu, /Akses berakhir pada|Jaminan akses minimum/);
      assert.match(kartu, /Penjualan ditutup \(opsional\)/);
      assert.equal(kartu.match(/type="date"/g)?.length, 1, "hanya satu isian tanggal: penjualan ditutup");
      assert.match(kartu, /Aktif cukup dengan harga normal\. Akses yang dibeli berlaku tanpa batas waktu\./);
    }
    assert.match(html, /Setelah tanggal ini paket tidak bisa dibeli\. Kosong = dijual selama aktif\./);
    assert.match(html, /Kosong = tanpa diskon\./);
  });

  it("produk lama yang masih bertanggal: ada kotak centang 'jadikan tanpa batas waktu'; produk tanpa tanggal tidak", () => {
    const html = render({ data: data([produkSubtes, tanpaTanggal(produkSemua)]) });
    const bertanggal = isiBagian(html, `produk-${P_SUBTES}`);
    assert.match(bertanggal, /masih dibatasi sampai 31 Des 2099 \(pengaturan lama\)/);
    assert.match(bertanggal, /type="checkbox"/);
    assert.match(bertanggal, /Jadikan tanpa batas waktu\./);
    assert.doesNotMatch(isiBagian(html, `produk-${P_SEMUA}`), /masih dibatasi|type="checkbox"/);
  });

  it("daftar pemegang akses sadar-sumber: bayar NULL = tanpa batas waktu, bonus NULL = mengikuti kelas, admin = tanggal", () => {
    const akses = (id: string, sumber: string, berakhirPada: string | null) => ({
      id, nama: "Siswa Uji", email: "siswa@contoh.test", cakupan: "Penalaran Umum", tingkat: "reguler", sumber, berakhirPada,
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

  it("kartu subtes siswa memakai teks sadar-sumber", () => {
    const sumber = readFileSync("components/latihan/PilihSubtes.tsx", "utf8");
    assert.match(sumber, /labelAkses\(milik\.sampai, milik\.tanpaBatas\)/);
  });

  it("Simpan nonaktif tanpa perubahan", () => {
    const subtes = isiBagian(render({ data: data() }), `produk-${P_SUBTES}`);
    assert.match(subtes, /<button[^>]*disabled=""[^>]*>Simpan<\/button>/);
  });

  it("buka/tutup tidak hilang saat data dimuat ulang sesudah simpan: kartu yang terbuka tetap terbuka dengan ringkasan baru", () => {
    const buka0 = { produk: true, [`produk-${P_SUBTES}`]: true };
    const sebelum = render({ data: data(), bukaAwal: buka0 });
    const baru = data([{ ...produkSubtes, hargaNormal: 65000 }, produkSemua]);
    const sesudah = render({ data: baru, bukaAwal: buka0 });
    for (const html of [sebelum, sesudah]) {
      assert.equal(buka(html, `produk-${P_SUBTES}`), true);
      assert.equal(buka(html, `produk-${P_SEMUA}`), false);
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
