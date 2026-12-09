/**
 * Menu Kelola Paket Latihan (Admin): struktur dropdown, jumlah soal di kartu produk, dan simpan hanya yang berubah.
 * Tampilan dirender di proses terpisah (react-dom/server menolak kondisi "react-server" runner tes).
 *
 * Jalankan: npm test
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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
const data = (p: Produk[] = [produkSubtes, produkSemua]) => ({
  produk: p,
  penjualanAktif: false,
  subtes: [{ id: S1, nama: "Penalaran Umum", jumlahSoalPaket: 30, terbit: { mudah: 40, sedang: 40, hots: 40 } }],
  akses: [],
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

  it("kartu subtes memuat isian jumlah soal (nilai tersimpan); kartu semua subtes tidak, hanya teks bantu", () => {
    const html = render({ data: data() });
    const subtes = isiBagian(html, `produk-${P_SUBTES}`);
    const semua = isiBagian(html, `produk-${P_SEMUA}`);
    assert.match(subtes, /Jumlah soal per latihan[\s\S]*?value="30"/);
    assert.match(subtes, /Jumlah soal yang diterima pembeli tiap kali memulai latihan di subtes ini\./);
    assert.equal(subtes.match(/inputMode="numeric"/g)?.length, 4);
    assert.doesNotMatch(semua, /Jumlah soal yang diterima pembeli/);
    assert.match(semua, /Memakai jumlah soal tiap subtes\./);
    assert.equal(semua.match(/inputMode="numeric"/g)?.length, 3);
  });

  it("bagian 'Jumlah soal per paket' terpisah sudah tidak ada", () => {
    const html = render({ data: data() });
    assert.doesNotMatch(html, /Jumlah soal per paket/);
    assert.equal(html.match(/Jumlah soal per latihan/g)?.length, 2, "sekali di kartu subtes, sekali di kartu semua (teks bantu)");
  });

  it("label dan teks bantu sesuai perilaku nyata (jaminan minimum = minimal N hari sejak beli)", () => {
    const html = render({ data: data() });
    assert.match(html, /Akses berakhir pada/);
    assert.match(html, /Tanggal terakhir pembeli bisa berlatih \(sama untuk semua pembeli\)\./);
    assert.match(html, /Setelah tanggal ini paket tidak bisa dibeli\. Kosong = dijual selama aktif\./);
    assert.match(html, /Jaminan akses minimum \(hari\)/);
    assert.match(html, /minimal mendapat akses sekian hari sejak membeli, walau tanggal berakhir lebih dekat/);
    assert.match(html, /Kosong = tanpa diskon\./);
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
