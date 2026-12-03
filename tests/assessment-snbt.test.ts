/**
 * Assessment SNBT tahap 1: aturan komposisi, kategori persaingan, skor opsional,
 * banner kebijakan, kata terlarang di hasil, rute simpan, dan gerbang hasil tamu.
 * Supabase TIRUAN di memori; migrasi diuji terpisah di db/add_assessment_snbt_a1*.sql.
 */
import "./helpers/envSupabaseUji";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { buatFakeSupabase, type Db, type Row } from "./_fakeSupabase";
import { diBawahKemenag, penandaPortofolio, validasiKomposisi } from "@/lib/assessment/snbt/aturan";
import { bacaKonfigurasi, bannerKebijakan, VERSI_MODEL, type KonfigurasiSnbt } from "@/lib/assessment/snbt/konfigurasi";
import { susunPengajuan, type ProdiRow } from "@/lib/assessment/snbt/pengajuan";
import { kategoriPersaingan, peminatPerKursi, ringkasanPortofolio } from "@/lib/assessment/snbt/persaingan";
import { susunTampilanHasil } from "@/lib/assessment/snbt/tampilan";
import { TRIAL_COOKIE_NAME } from "@/lib/assessment/trial";

const TRIAL = "11111111-1111-4111-8111-111111111111";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TERLARANG = /passing\s*grade|peluang|skor\s+aman|skor\s+minimum/i;

function barisKonfigurasi(ubah: Row = {}): Row {
  return {
    id: uuid(900),
    tahun_seleksi: 2027,
    versi: 1,
    status_kebijakan: "belum_diumumkan",
    diverifikasi_pada: null,
    aturan_dari_tahun: 2026,
    jadwal: { pendaftaran_utbk_buka: null, pendaftaran_utbk_tutup: null, utbk_mulai: null, utbk_selesai: null, pengumuman: null },
    maks_pilihan: 4,
    komposisi: [
      { jumlah: 1, bebas: true },
      { jumlah: 2, bebas: true },
      { jumlah: 3, sarjana: 2, vokasi: 1, min_d3: 0 },
      { jumlah: 3, sarjana: 1, vokasi: 2, min_d3: 0 },
      { jumlah: 3, sarjana: 0, vokasi: 3, min_d3: 1 },
      { jumlah: 4, sarjana: 2, vokasi: 2, min_d3: 1 },
      { jumlah: 4, sarjana: 1, vokasi: 3, min_d3: 1 },
    ],
    subtes: [
      { kode: "pu", nama: "Penalaran Umum", urutan: 1 },
      { kode: "ppu", nama: "Pengetahuan dan Pemahaman Umum", urutan: 2 },
      { kode: "pbm", nama: "Pemahaman Bacaan dan Menulis", urutan: 3 },
      { kode: "pk", nama: "Pengetahuan Kuantitatif", urutan: 4 },
      { kode: "lbi", nama: "Literasi Bahasa Indonesia", urutan: 5 },
      { kode: "lbe", nama: "Literasi Bahasa Inggris", urutan: 6 },
      { kode: "pm", nama: "Penalaran Matematika", urutan: 7 },
    ],
    skor_min: "0",
    skor_maks: "1000",
    aturan: {
      info_pendaftaran: "Prodi dipilih saat pendaftaran UTBK, sebelum tes.",
      penjelasan_snbp: "Aturan lulusan SNBP tidak boleh ikut SNBT resmi untuk 2026; tahun berikutnya belum diverifikasi.",
      syarat_peserta: "Siswa tahun terakhir atau lulusan paling lama 3 tahun terakhir.",
      kip: { pesan: "KIP Kuliah tidak bisa dipakai di PTN Kementerian Agama (UIN)." },
      pola_uin: "^(UIN|IAIN|STAIN)\\b",
      maks_sarjana: 2,
      pola_portofolio: { seni: "\\b(seni|musik|tari|teater|kriya)\\b", olahraga: "olahraga|jasmani" },
    },
    disclaimer: "Klasifikasi Dimentoring, bukan istilah resmi SNPMB.",
    snapshot_data: {
      tahun_daya_tampung: 2026,
      tahun_peminat: 2025,
      definisi_peminat: "Jumlah pilihan, bukan siswa unik.",
      sumber: "sidatagrun",
      tanggal_ambil: "2026-09-05",
    },
    ambang: { disetujui: true, catatan: "uji", batas: [2, 5, 10] },
    aktif: true,
    ...ubah,
  };
}

const cfg = (ubah: Row = {}): KonfigurasiSnbt => {
  const k = bacaKonfigurasi(barisKonfigurasi(ubah));
  assert.ok(k, "konfigurasi uji harus terbaca");
  return k;
};

const prodi = (n: number, ubah: Partial<ProdiRow> = {}): ProdiRow => ({
  id: uuid(n),
  nama_universitas: `Universitas ${n}`,
  nama_jurusan: `Jurusan ${n}`,
  jenjang: "S1",
  rumpun: "saintek",
  kuota_tahun_berjalan: 100,
  jumlah_peminat_tahun_lalu: 300,
  tahun_data: 2026,
  rata_rata_nilai_diterima: null,
  ...ubah,
});

/** Pilihan dari daftar jenjang, tiap prodi di PTN berbeda. */
const pilihanJenjang = (...jenjang: string[]) =>
  jenjang.map((j, i) => ({ id: uuid(i + 1), jenjang: j, namaUniversitas: `U${i}`, namaJurusan: `J${i}` }));

/** Nama kolom/field jawaban yang tidak boleh tersimpan. */
const DATA_ANAK = /daftar_?kip|pernah_?snbp|sedang_?snbp/i;
const JAWABAN_KLIEN = { pernahSnbp: true, sedangSnbp: true, daftarKip: true };

const badan = (ids: string[], ubah: Row = {}) => ({
  statusPeserta: "siswa_akhir",
  pilihan:ids.map((ptnJurusanId) => ({ ptnJurusanId })),
  skor: [],
  ...ubah,
});

function ajukan(rows: ProdiRow[], ubah: Row = {}, konfig = cfg()) {
  const hasil = susunPengajuan(badan(rows.map((r) => r.id), ubah), konfig, rows);
  assert.ok(hasil.ok, hasil.ok ? "" : hasil.error);
  return hasil.data;
}

describe("komposisi pilihan", () => {
  const periksa = (...jenjang: string[]) => validasiKomposisi(pilihanJenjang(...jenjang), cfg());
  const galat = (...jenjang: string[]) => periksa(...jenjang).galat;

  it("1-2 pilihan bebas", () => {
    for (const j of [["S1"], ["D3"], ["S1", "S1"], ["D4", "D4"], ["S1", "D3"]]) assert.deepEqual(galat(...j), [], j.join());
  });

  it("3 atau 4 Sarjana ditolak", () => {
    for (const j of [["S1", "S1", "S1"], ["S1", "S1", "S1", "S1"], ["S1", "S1", "S1", "D3"]]) {
      assert.equal(galat(...j).length, 1, j.join());
    }
  });

  it("4 vokasi tanpa Sarjana dan kombinasi belum terverifikasi hanya peringatan", () => {
    for (const j of [
      ["D4", "D4", "D4", "D4"],
      ["D4", "D4", "D4", "D3"],
      ["S1", "S1", "D4", "D4"],
      ["D4", "D4", "D4"],
    ]) {
      const h = periksa(...j);
      assert.deepEqual(h.galat, [], j.join());
      assert.equal(h.peringatan.length, 1, j.join());
      assert.match(h.peringatan[0], /tampaknya tidak sesuai aturan 2026, cek panduan resmi SNPMB/i);
    }
  });

  it("kombinasi sah lolos", () => {
    for (const j of [
      ["S1", "S1", "D4"],
      ["S1", "D4", "D4"],
      ["D4", "D4", "D3"],
      ["S1", "S1", "D4", "D3"],
      ["S1", "D4", "D4", "D3"],
    ]) {
      assert.deepEqual(periksa(...j), { galat: [], peringatan: [] }, j.join());
    }
  });

  it("komposisi hanya melihat jenjang, bukan nama PTN", () => {
    const p = pilihanJenjang("S1", "S1", "S1").map((x, i) => ({ ...x, namaUniversitas: `Politeknik ${i}` }));
    assert.equal(validasiKomposisi(p, cfg()).galat.length, 1);
  });

  it("nol, lebih dari maksimum, dan prodi kembar ditolak", () => {
    assert.ok(galat().length > 0);
    assert.ok(galat("S1", "D3", "D3", "D3", "D3").length > 0);
    const kembar = pilihanJenjang("S1", "S1");
    kembar[1].id = kembar[0].id;
    assert.ok(validasiKomposisi(kembar, cfg()).galat.length > 0);
  });

  it("dua prodi di PTN yang sama hanya peringatan", () => {
    const p = pilihanJenjang("S1", "S1");
    p[1].namaUniversitas = p[0].namaUniversitas;
    const h = validasiKomposisi(p, cfg());
    assert.deepEqual(h.galat, []);
    assert.equal(h.peringatan.length, 1);
  });

  it("indikasi UIN dan penanda portofolio dibaca dari pola di konfigurasi", () => {
    assert.equal(diBawahKemenag("UIN Walisongo", cfg()), true);
    assert.equal(diBawahKemenag("Universitas Indonesia", cfg()), false);
    assert.equal(penandaPortofolio("PENDIDIKAN SENI TARI", cfg()), "seni");
    assert.equal(penandaPortofolio("PENDIDIKAN JASMANI", cfg()), "olahraga");
    assert.equal(penandaPortofolio("KESEKRETARIATAN", cfg()), null);
  });
});

describe("kategori persaingan", () => {
  const k = (peminat: number | null, daya: number | null, ambang = cfg().ambang) => kategoriPersaingan(peminat, daya, ambang).kategori;

  it("mengikuti ambang dari konfigurasi", () => {
    assert.equal(k(200, 100), "rendah");
    assert.equal(k(201, 100), "sedang");
    assert.equal(k(500, 100), "sedang");
    assert.equal(k(1000, 100), "tinggi");
    assert.equal(k(1001, 100), "sangat_tinggi");
    assert.equal(k(201, 100, { disetujui: true, catatan: "", batas: [3, 6, 12] }), "rendah");
  });

  it("data kosong tidak memunculkan kategori", () => {
    for (const [p, d] of [[0, 100], [null, 100], [100, 0], [100, null]] as const) {
      assert.deepEqual(kategoriPersaingan(p, d, cfg().ambang), { rasio: null, kategori: null });
    }
  });

  it("ambang belum disetujui: rasio ada, kategori tidak", () => {
    assert.deepEqual(kategoriPersaingan(300, 100, { disetujui: false, catatan: "", batas: [2, 5, 10] }), { rasio: 3, kategori: null });
  });

  it("ringkasan portofolio: campuran dan saran urutan dari persaingan tertinggi", () => {
    const r = ringkasanPortofolio([
      { urutan: 1, label: "A", rasio: 1, kategori: "rendah" },
      { urutan: 2, label: "B", rasio: 20, kategori: "sangat_tinggi" },
      { urutan: 3, label: "C", rasio: null, kategori: null },
    ]);
    assert.deepEqual(r.campuran, [{ kategori: "sangat_tinggi", jumlah: 1 }, { kategori: "rendah", jumlah: 1 }]);
    assert.deepEqual(r.saranUrutan, ["B", "A", "C"]);
  });
});

describe("skor opsional", () => {
  const rows = [prodi(1), prodi(2, { jumlah_peminat_tahun_lalu: 2000 })];

  it("tidak mengubah kategori", () => {
    const tanpa = ajukan(rows);
    const dengan = ajukan(rows, { skor: [{ subtes: "pu", sumber: "utbk_resmi", skor: 819.85 }] });
    assert.deepEqual(dengan.pilihan, tanpa.pilihan);
    assert.deepEqual(tanpa.skor, []);
    assert.deepEqual(tanpa.pilihan.map((p) => p.kategori), ["sedang", "sangat_tinggi"]);
  });

  it("jenis sumber tersimpan terpisah per baris", () => {
    const d = ajukan(rows, {
      skor: [
        { subtes: "pu", sumber: "utbk_resmi", skor: 600 },
        { subtes: "pu", sumber: "target", skor: 750 },
      ],
    });
    assert.deepEqual(d.skor, [
      { subtes: "pu", jenis_sumber: "utbk_resmi", skor: 600 },
      { subtes: "pu", jenis_sumber: "target", skor: 750 },
    ]);
  });

  it("menolak sumber asing, subtes asing, di luar batas konfigurasi, dan dobel", () => {
    const satu = { subtes: "pu", sumber: "tryout", skor: 500 };
    for (const skor of [
      [{ ...satu, sumber: "campuran" }],
      [{ ...satu, subtes: "xx" }],
      [{ ...satu, skor: -1 }],
      [{ ...satu, skor: 1000.5 }],
      [{ ...satu, skor: "500" }],
      [satu, satu],
    ]) {
      assert.equal(susunPengajuan(badan([rows[0].id], { skor }), cfg(), rows).ok, false, JSON.stringify(skor));
    }
  });

  it("menyimpan versi model, versi konfigurasi, dan tidak memakai kolom nilai_akhir", () => {
    const d = ajukan(rows);
    assert.equal(d.snbt.versi_model, VERSI_MODEL);
    assert.equal(d.snbt.versi_konfigurasi, 1);
    assert.ok(!JSON.stringify(d).includes("nilai_akhir"));
  });

  it("prodi di luar data SNBT dan komposisi terlarang diblokir", () => {
    assert.equal(susunPengajuan(badan([uuid(77)]), cfg(), []).ok, false);
    const tiga = [prodi(1), prodi(2), prodi(3)];
    assert.equal(susunPengajuan(badan(tiga.map((r) => r.id)), cfg(), tiga).ok, false);
  });
});

describe("data anak diminimalkan", () => {
  const rows = [prodi(1, { nama_universitas: "UIN Walisongo" })];

  it("jawaban KIP dan riwayat SNBP tidak masuk data simpan, sekalipun dikirim", () => {
    const d = ajukan(rows, JAWABAN_KLIEN);
    assert.doesNotMatch(JSON.stringify(d), DATA_ANAK);
    assert.deepEqual(Object.keys(d.inputData).sort(), ["pilihan", "skor", "statusPeserta"]);
  });

  it("hasil tidak memuat peringatan yang berasal dari jawaban itu", () => {
    const html = renderHasil(rows, JAWABAN_KLIEN);
    assert.doesNotMatch(html, /lulusan SNBP|Kementerian Agama|KIP/);
  });

  it("form tetap memberi peringatan, tapi tidak mengirim jawabannya", () => {
    const html = render("./app/assessment/FormSnbt.tsx", { konfigurasi: cfg(), options: [] });
    assert.match(html, /Akan mendaftar KIP Kuliah\?/);
    assert.match(html, /Kementerian Agama/);
    const sumber = readFileSync("app/assessment/FormSnbt.tsx", "utf8");
    assert.doesNotMatch(sumber, /pernahSnbp|sedangSnbp|daftarKip/);
    assert.match(sumber, /cfg\.aturan\.penjelasan_snbp/);
    assert.match(sumber, /diBawahKemenag\(/);
  });

  it("migrasi dan schema tidak punya kolomnya", () => {
    for (const berkas of ["db/add_assessment_snbt_a1.sql", "db/schema.sql"]) {
      assert.doesNotMatch(readFileSync(berkas, "utf8"), DATA_ANAK, berkas);
    }
  });

  it("form menanyakan tanpa rentang tahun", () => {
    const html = render("./app/assessment/FormSnbt.tsx", { konfigurasi: cfg(), options: [] });
    assert.match(html, /Pernah lolos SNBP \(tahun berapa pun\)\?/);
    assert.match(html, /Sedang mengikuti SNBP tahun ini\?/);
    assert.doesNotMatch(html, /SNBP 20\d\d/);
  });
});

describe("rasio per kursi", () => {
  it("dibulatkan tanpa menjadi nol", () => {
    assert.equal(peminatPerKursi(22.5), "sekitar 23 peminat per 1 kursi");
    assert.equal(peminatPerKursi(3), "sekitar 3 peminat per 1 kursi");
    assert.equal(peminatPerKursi(1.82), "sekitar 1,8 peminat per 1 kursi");
    assert.equal(peminatPerKursi(0.01), "kurang dari 0,1 peminat per 1 kursi");
  });
});

describe("banner kebijakan", () => {
  it("muncul saat status belum diumumkan", () => {
    assert.match(bannerKebijakan(cfg()) ?? "", /berdasarkan aturan 2026; aturan 2027 belum diumumkan/i);
  });

  it("tidak muncul saat resmi", () => {
    assert.equal(bannerKebijakan(cfg({ status_kebijakan: "resmi", tahun_seleksi: 2026 })), null);
  });
});

/** react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah. */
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
    env: { ...process.env, NODE_OPTIONS: "", NEXT_PUBLIC_LEAD_CAPTURE_ENABLED: "true" },
  });
}

function renderHasil(rows: ProdiRow[], ubahBadan: Row = {}, ubahCfg: Row = {}): string {
  const d = ajukan(rows, ubahBadan, cfg(ubahCfg));
  const tampilan = susunTampilanHasil(d.snbt, d.pilihan, d.skor);
  assert.ok(tampilan);
  return render("./app/assessment/hasil/[id]/HasilSnbt.tsx", {
    data: tampilan,
    cta: {
      assessmentId: uuid(500),
      kelasRekomendasi: [{ id: uuid(600), nama: "Intensif UTBK", harga: 100000, href: "/program", labelAksi: "Lihat Kelas", status: null }],
      kelasPersonal: false,
      isGuest: true,
      showDaftarCta: true,
      showLeadCapture: true,
      leadSudahTerkirim: false,
    },
  });
}

describe("halaman hasil SNBT", () => {
  const rows = [
    prodi(1, { nama_universitas: "UIN Walisongo" }),
    prodi(2, { jumlah_peminat_tahun_lalu: 0, nama_jurusan: "Pendidikan Seni Tari" }),
  ];

  it("angka mentah, data kosong, banner, CTA; tanpa kata terlarang", () => {
    const html = renderHasil(rows, { skor: [{ subtes: "pu", sumber: "target", skor: 700 }] });
    assert.doesNotMatch(html, TERLARANG);
    assert.match(html, /Perkiraan tingkat persaingan/);
    assert.match(html, /Peminat 2025[\s\S]*300/);
    assert.match(html, /Daya tampung 2026[\s\S]*100/);
    assert.match(html, /data belum tersedia/i);
    assert.match(html, /Tidak dipublikasikan panitia/);
    assert.match(html, /aturan 2027 belum diumumkan/);
    assert.match(html, /bukan istilah resmi SNPMB/);
    assert.match(html, /Intensif UTBK/);
    assert.match(html, /Kirim ke WhatsApp/);
    assert.match(html, /\/daftar\?pending_assessment=/);
    assert.match(html, /Target/);
  });

  it("klasifikasi dibanding seluruh prodi, rasio per kursi, dan catatan peminat", () => {
    for (const disetujui of [true, false]) {
      const html = renderHasil(rows, {}, { ambang: { disetujui, catatan: "", batas: [2, 5, 10] } });
      assert.doesNotMatch(html, TERLARANG);
      assert.match(html, /klasifikasi Dimentoring dibanding seluruh prodi SNBT \(persentil rasio/);
      assert.equal(html.match(/sekitar 3 peminat per 1 kursi/g)?.length, 1);
      assert.equal(html.match(/Peminat dihitung dari semua pilihan siswa, bukan siswa unik\./g)?.length, 1);
    }
  });

  it("komposisi belum terverifikasi tampil sebagai peringatan di hasil, tanpa jenis PTN", () => {
    const html = renderHasil([1, 2, 3, 4].map((n) => prodi(n, { jenjang: "D4" })));
    assert.match(html, /tampaknya tidak sesuai aturan 2026/);
    assert.doesNotMatch(html, TERLARANG);
    assert.doesNotMatch(html, /PTN (Akademik|Vokasi|PTKIN)/);
  });

  it("ambang belum disetujui: tidak ada kategori yang tampil", () => {
    const html = renderHasil(rows, {}, { ambang: { disetujui: false, catatan: "BELUM DISETUJUI Rio", batas: [2, 5, 10] } });
    assert.doesNotMatch(html, TERLARANG);
    assert.doesNotMatch(html, /data-kategori=/);
    assert.doesNotMatch(html, /BELUM DISETUJUI/);
    assert.match(html, /Kategori belum ditampilkan/);
  });

  it("ambang disetujui: kategori tampil hanya untuk prodi yang datanya ada", () => {
    const html = renderHasil(rows);
    assert.equal(html.match(/data-kategori="sedang"/g)?.length, 1);
    assert.equal(html.match(/data-kategori=/g)?.length, 1);
  });
});

describe("kalimat urutan", () => {
  const KALIMAT = /Urutanmu sudah tersusun dari persaingan tertinggi ke terendah/;

  it("tampil hanya bila minimal dua pilihan dan semuanya punya rasio", () => {
    const kosong = { jumlah_peminat_tahun_lalu: 0 };
    assert.match(renderHasil([prodi(1, { jumlah_peminat_tahun_lalu: 900 }), prodi(2)]), KALIMAT);
    assert.doesNotMatch(renderHasil([prodi(1, kosong), prodi(2, kosong)]), KALIMAT);
    assert.doesNotMatch(renderHasil([prodi(1), prodi(2, kosong)]), KALIMAT);
    assert.doesNotMatch(renderHasil([prodi(1)]), KALIMAT);
  });
});

describe("teks disclaimer", () => {
  it("migrasi dan schema menyebut tahun data yang tertera, bukan tahun berjalan", () => {
    for (const berkas of ["db/add_assessment_snbt_a1.sql", "db/schema.sql"]) {
      const sql = readFileSync(berkas, "utf8");
      assert.match(sql, /daya tampung pada tahun data yang tertera/, berkas);
      assert.doesNotMatch(sql, /tahun berjalan; skormu/, berkas);
      assert.doesNotMatch(sql, /daya tampung tahun berjalan/, berkas);
    }
  });
});

/**
 * Tanpa DOM: jalankan fungsi AssessmentSNBPForm dengan hook tiruan, klik tombol tab, lalu catat
 * letak TabSnbt di pohon elemen. React mempertahankan state selama jenis dan letaknya sama.
 */
function klikTab(snbtDibuka: boolean, urutan: string[]): ({ letak: string; tersembunyi: boolean } | null)[] {
  const kode = `
    (await import("node:module")).default._extensions[".css"] = () => {};
    const React = (await import("react")).default;
    const mod = await import("./app/assessment/AssessmentSNBPForm.tsx");
    const Form = typeof mod.default === "function" ? mod.default : mod.default.default;
    const slot = [];
    let i = 0;
    React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H = {
      useState(awal) {
        const n = i++;
        if (!(n in slot)) slot[n] = typeof awal === "function" ? awal() : awal;
        return [slot[n], (v) => { slot[n] = typeof v === "function" ? v(slot[n]) : v; }];
      },
      useMemo: (f) => f(),
      useContext: () => ({ push() {} }),
    };
    let temuan, tombol;
    function telusuri(node, letak, tersembunyi) {
      if (Array.isArray(node)) return node.forEach((n, j) => telusuri(n, letak + "." + j, tersembunyi));
      if (!node || typeof node !== "object" || !node.props) return;
      const jenis = typeof node.type === "function" ? node.type.name : String(node.type);
      if (jenis === "TabSnbt") temuan = { letak: letak + ">" + jenis, tersembunyi };
      if (jenis === "button" && "aria-pressed" in node.props) tombol[node.key] = node.props.onClick;
      telusuri(node.props.children, letak + ">" + jenis, tersembunyi || node.props.hidden === true);
    }
    function gambar() {
      i = 0; temuan = null; tombol = {};
      telusuri(Form({ ptnJurusanOptions: [], tahunData: 2026, snbtDibuka: process.argv[1] === "true" }), "", false);
      return temuan;
    }
    const hasil = [gambar()];
    for (const tab of JSON.parse(process.argv[2])) { tombol[tab](); hasil.push(gambar()); }
    process.stdout.write(JSON.stringify(hasil));
  `;
  return JSON.parse(
    execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, String(snbtDibuka), JSON.stringify(urutan)], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "" },
    }),
  );
}

describe("pindah tab", () => {
  it("TabSnbt baru ada setelah tabnya dibuka, lalu tetap terpasang dan hanya disembunyikan", () => {
    const [awal, mandiri, snbp, snbt, keSnbp, keMandiri, kembali] = klikTab(true, ["mandiri", "snbp", "snbt", "snbp", "mandiri", "snbt"]);
    assert.deepEqual([awal, mandiri, snbp], [null, null, null], "tab lain tidak memasang TabSnbt, jadi data SNBT tidak dimuat");
    assert.ok(snbt);
    assert.equal(snbt.tersembunyi, false);
    assert.deepEqual(keSnbp, { letak: snbt.letak, tersembunyi: true });
    assert.deepEqual(keMandiri, { letak: snbt.letak, tersembunyi: true });
    assert.deepEqual(kembali, snbt);
  });

  it("SNBT belum dibuka: TabSnbt tidak pernah dipasang", () => {
    assert.deepEqual(klikTab(false, ["snbt", "snbp"]), [null, null, null]);
  });
});

describe("tahun data", () => {
  const konfig = { snapshot_data: { ...(barisKonfigurasi().snapshot_data as Row), tahun_daya_tampung: 2026, tahun_peminat: 2024 } };

  it("header dan kartu hasil memakai tahun yang sama, dari konfigurasi", () => {
    const html = renderHasil([prodi(1)], {}, konfig);
    assert.match(html, /Data: peminat 2024, daya tampung 2026\./);
    assert.match(html, /Peminat 2024/);
    assert.match(html, /Daya tampung 2026/);
    assert.doesNotMatch(html, /2025/);
  });

  it("baris prodi tahun lain ditolak", () => {
    const rows = [prodi(1, { tahun_data: 2027 })];
    assert.equal(susunPengajuan(badan([uuid(1)]), cfg(), rows).ok, false);
  });

  it("konfigurasi tanpa tahun data tidak dipakai", () => {
    for (const snapshot_data of [{}, { tahun_daya_tampung: 2026 }, { tahun_peminat: "2025", tahun_daya_tampung: 2026 }]) {
      assert.equal(bacaKonfigurasi(barisKonfigurasi({ snapshot_data })), null);
    }
  });
});

describe("rute dan gerbang", () => {
  let db: Db;
  let fake: ReturnType<typeof buatFakeSupabase>;
  let rute: typeof import("@/app/api/assessment/snbt/route");
  let leads: typeof import("@/app/api/leads/route");
  let ruteSnbp: typeof import("@/app/api/assessment/snbp/route");
  let akses: typeof import("@/lib/assessment/aksesHasil");
  let halaman: typeof import("@/lib/assessment/dataHalaman");
  let dasbor: typeof import("@/lib/dashboard/getSiswaDashboardData");
  let sesi: typeof import("@/lib/auth/session");
  /** Saringan eq tiap query ptn_jurusan, satu daftar per query. */
  let bacaPtn: string[][] = [];

  before(async () => {
    process.env.NEXT_PUBLIC_LEAD_CAPTURE_ENABLED = "true";
    const { supabaseServer } = await import("@/lib/supabase/server");
    Object.assign(supabaseServer as unknown as Record<string, unknown>, {
      from: (t: string) => {
        const q = fake.from(t);
        if (t === "ptn_jurusan") {
          const saringan: string[] = [];
          bacaPtn.push(saringan);
          const eq = q.eq.bind(q);
          q.eq = (kolom: string, nilai: unknown) => {
            saringan.push(`${kolom}=${nilai}`);
            return eq(kolom, nilai);
          };
        }
        return q;
      },
      rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
    });
    rute = await import("@/app/api/assessment/snbt/route");
    ruteSnbp = await import("@/app/api/assessment/snbp/route");
    leads = await import("@/app/api/leads/route");
    akses = await import("@/lib/assessment/aksesHasil");
    halaman = await import("@/lib/assessment/dataHalaman");
    dasbor = await import("@/lib/dashboard/getSiswaDashboardData");
    sesi = await import("@/lib/auth/session");
  });

  beforeEach(() => {
    halaman.kosongkanCacheOpsi();
    bacaPtn = [];
    db = { snbt_konfigurasi: [barisKonfigurasi()], ptn_jurusan: [{ ...prodi(1), jalur: "snbt" }], assessments: [] };
    fake = buatFakeSupabase(db);
    let nomor = 0;
    fake.rpcHandlers.simpan_assessment_snbt = (a) => {
      const id = uuid(100 + ++nomor);
      db.assessments.push({ ...(a.p_assessment as Row), id, created_at: `2026-12-0${nomor}T00:00:00Z` });
      return { data: id, error: null };
    };
    const hitungan = new Map<string, number>();
    fake.rpcHandlers.latihan_batas_laju = (a) => {
      const n = (hitungan.get(a.p_kunci as string) ?? 0) + 1;
      hitungan.set(a.p_kunci as string, n);
      return { data: n <= (a.p_batas as number), error: null };
    };
  });

  const permintaan = (jalur: "snbp" | "snbt", body: unknown, ip: string, cookie?: string) =>
    new NextRequest(`http://localhost/api/assessment/${jalur}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-real-ip": ip, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  const kirim = (body: unknown, ip = "10.0.0.1", cookie: string | undefined = `${TRIAL_COOKIE_NAME}=${TRIAL}`) =>
    rute.POST(permintaan("snbt", body, ip, cookie));
  const rpc = (nama: string) => fake.rpcLog.filter((r) => r.nama === nama);

  /** Kirim tanpa cookie sampai ditolak; hasil: jumlah yang lolos dan respons penolaknya. */
  async function sampaiTertahan(ip: string) {
    for (let lolos = 0; lolos < 500; lolos++) {
      const res = await rute.POST(permintaan("snbt", badan([uuid(1)]), ip));
      if (res.status !== 201) return { lolos, res };
    }
    throw new Error("tidak pernah tertahan");
  }

  describe("batas laju tamu", () => {
    it("permintaan berulang dari IP sama kena 429 tanpa trial baru dan tanpa simpan", async () => {
      const { lolos, res } = await sampaiTertahan("10.0.0.9");
      assert.equal(res.status, 429);
      assert.ok(lolos >= 30, "batas harus longgar untuk jaringan sekolah");
      assert.equal(res.headers.get("set-cookie"), null);
      assert.equal(rpc("simpan_assessment_snbt").length, lolos);
      assert.equal(db.assessments.length, lolos);
      assert.ok(rpc("latihan_batas_laju").every((r) => !String(r.args.p_kunci).includes("10.0.0.9")), "IP tidak disimpan mentah");

      // Rute SNBP memakai jatah yang sama dan pesan yang sama.
      const snbp = await ruteSnbp.POST(permintaan("snbp", {}, "10.0.0.9"));
      assert.equal(snbp.status, 429);
      assert.equal(snbp.headers.get("set-cookie"), null);
      assert.deepEqual(await snbp.json(), await res.json());
      assert.equal(fake.log.length, 0);

      assert.equal((await rute.POST(permintaan("snbt", badan([uuid(1)]), "10.0.0.10"))).status, 201);
    });

    it("pengguna login tidak dibatasi", async () => {
      db.users = [{ id: uuid(7), sesi_valid_sejak: null }];
      fake.rpcHandlers.latihan_batas_laju = () => ({ data: false, error: null });
      const cookie = `${sesi.SESSION_COOKIE_NAME}=${sesi.createSessionToken({ userId: uuid(7), role: "student" })}`;
      assert.equal((await kirim(badan([uuid(1)]), "10.0.0.1", cookie)).status, 201);
      assert.equal(rpc("latihan_batas_laju").length, 0);
    });

    it("pencatat laju galat: tidak diloloskan", async () => {
      delete fake.rpcHandlers.latihan_batas_laju;
      assert.equal((await kirim(badan([uuid(1)]))).status, 500);
      assert.equal((await ruteSnbp.POST(permintaan("snbp", {}, "10.0.0.1"))).status, 500);
      assert.equal(rpc("simpan_assessment_snbt").length, 0);
      assert.equal(fake.log.length, 0);
    });
  });

  describe("data SNBT dimuat terpisah", () => {
    beforeEach(() => {
      db.ptn_jurusan = [
        { ...prodi(1, { nama_jurusan: "PRODI_SNBP" }), jalur: "snbp" },
        { ...prodi(2, { nama_jurusan: "PRODI_SNBT" }), jalur: "snbt" },
        { ...prodi(3, { nama_jurusan: "PRODI_LAMA", tahun_data: 2025 }), jalur: "snbt" },
      ];
    });

    it("data halaman /assessment tidak membawa opsi maupun konfigurasi SNBT", async () => {
      const props = await halaman.muatDataHalamanAssessment();
      assert.equal(props.snbtDibuka, true);
      assert.match(JSON.stringify(props), /PRODI_SNBP/);
      assert.doesNotMatch(JSON.stringify(props), /PRODI_SNBT|PRODI_LAMA|komposisi|disclaimer/);
      db.snbt_konfigurasi = [];
      assert.equal((await halaman.muatDataHalamanAssessment()).snbtDibuka, false);
      assert.match(readFileSync("app/assessment/page.tsx", "utf8"), /muatDataHalamanAssessment\(\)/);
      assert.doesNotMatch(readFileSync("app/assessment/page.tsx", "utf8"), /muatKonfigurasiAktif|getPtnJurusanOptions/);
    });

    it("GET memberi opsi SNBT tahun konfigurasi saja, tanpa catatan internal", async () => {
      const res = await rute.GET();
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.deepEqual(json.options.map((o: { jurusan: string }) => o.jurusan), ["PRODI_SNBT"]);
      db.snbt_konfigurasi = [];
      assert.equal((await rute.GET()).status, 503);
    });

    it("GET dan data halaman tidak memuat ambang, batas, maupun catatan internal", async () => {
      const dasar = barisKonfigurasi();
      db.snbt_konfigurasi = [
        barisKonfigurasi({
          aturan: { ...(dasar.aturan as Row), catatan_internal: "RAHASIA" },
          komposisi: (dasar.komposisi as Row[]).map((k) => ({ ...k, catatan: "RAHASIA" })),
          subtes: (dasar.subtes as Row[]).map((k) => ({ ...k, catatan: "RAHASIA" })),
          snapshot_data: { ...(dasar.snapshot_data as Row), catatan_daya_tampung: "RAHASIA" },
          ambang: { disetujui: false, catatan: "RAHASIA", batas: [1.82, 5.03, 12.69] },
        }),
      ];
      const INTERNAL = /RAHASIA|ambang|"batas"|disetujui|12\.69|catatan|definisi_peminat|sumber|tanggal_ambil|diverifikasi_?pada/i;
      const json = await (await rute.GET()).json();
      assert.doesNotMatch(JSON.stringify(json), INTERNAL);
      assert.deepEqual(json.konfigurasi.snapshotData, { tahun_peminat: 2025, tahun_daya_tampung: 2026 });
      assert.deepEqual(Object.keys(json.konfigurasi).sort(), [
        "aturan", "aturanDariTahun", "disclaimer", "jadwal", "komposisi", "maksPilihan",
        "skorMaks", "skorMin", "snapshotData", "statusKebijakan", "subtes", "tahunSeleksi",
      ]);
      assert.doesNotMatch(JSON.stringify(await halaman.muatDataHalamanAssessment()), INTERNAL);
      // Yang dikirim ke klien tetap cukup untuk merender formulir.
      const html = render("./app/assessment/FormSnbt.tsx", { konfigurasi: json.konfigurasi, options: json.options });
      assert.match(html, /Data: peminat 2025, daya tampung 2026\./);
    });

    it("submit tetap menghitung kategori di server", async () => {
      assert.equal((await kirim(badan([uuid(2)]))).status, 201);
      assert.equal((rpc("simpan_assessment_snbt")[0].args.p_pilihan as Row[])[0].kategori, "sedang");
    });

    it("query disaring jalur dan tahun; GET kedua dalam jendela cache tidak membaca ulang ptn_jurusan", async (t) => {
      let kini = Date.parse("2026-12-03T00:00:00Z");
      t.mock.method(Date, "now", () => kini);
      const ambil = async () => (await (await rute.GET()).json()).options.map((o: { jurusan: string }) => o.jurusan);

      assert.deepEqual(await ambil(), ["PRODI_SNBT"]);
      assert.ok(bacaPtn.length > 0);
      assert.ok(bacaPtn.every((s) => s.includes("jalur=snbt") && s.includes("tahun_data=2026")));
      const pertama = bacaPtn.length;
      kini += 9 * 60 * 1000;
      assert.deepEqual(await ambil(), ["PRODI_SNBT"]);
      assert.equal(bacaPtn.length, pertama);
      kini += 2 * 60 * 1000;
      await ambil();
      assert.equal(bacaPtn.length, pertama * 2, "lewat 10 menit dibaca ulang");

      // Cache per tahun data: konfigurasi pindah tahun tidak memakai isi tahun lain.
      const dasar = barisKonfigurasi();
      db.snbt_konfigurasi = [barisKonfigurasi({ snapshot_data: { ...(dasar.snapshot_data as Row), tahun_daya_tampung: 2025, tahun_peminat: 2024 } })];
      assert.deepEqual(await ambil(), ["PRODI_LAMA"]);
    });

    it("halaman /assessment menyaring jalur SNBP di query dan memakai cache", async () => {
      await halaman.muatDataHalamanAssessment();
      assert.ok(bacaPtn.length > 0);
      assert.ok(bacaPtn.every((s) => s.includes("jalur=snbp")));
      const pertama = bacaPtn.length;
      assert.match(JSON.stringify(await halaman.muatDataHalamanAssessment()), /PRODI_SNBP/);
      assert.equal(bacaPtn.length, pertama);
    });

    it("bacaan gagal atau kosong tidak disimpan di cache", async () => {
      fake.gagal.add("ptn_jurusan");
      assert.equal((await rute.GET()).status, 503);
      fake.gagal.delete("ptn_jurusan");
      const isi = db.ptn_jurusan;
      db.ptn_jurusan = [];
      assert.equal((await rute.GET()).status, 503);
      db.ptn_jurusan = isi;
      assert.equal((await rute.GET()).status, 200);
    });

    it("submit prodi tahun lain ditolak dan tidak disimpan", async () => {
      assert.equal((await kirim(badan([uuid(3)]))).status, 400);
      assert.equal(rpc("simpan_assessment_snbt").length, 0);
      assert.equal((await kirim(badan([uuid(2)]))).status, 201);
    });
  });

  it("jawaban KIP dan riwayat SNBP tidak ikut ke payload simpan", async () => {
    assert.equal((await kirim(badan([uuid(1)], JAWABAN_KLIEN))).status, 201);
    const [panggil] = rpc("simpan_assessment_snbt");
    assert.doesNotMatch(JSON.stringify(panggil.args), DATA_ANAK);
    assert.equal((panggil.args.p_snbt as Row).status_peserta, "siswa_akhir");
  });

  it("kartu dasbor hanya untuk siswa yang punya hasil SNBT", async () => {
    db.assessments = [
      { id: uuid(41), user_id: "s1", jalur: "snbt", created_at: "2026-12-01T03:00:00Z" },
      { id: uuid(42), user_id: "s2", jalur: "snbp", created_at: "2026-12-01T03:00:00Z" },
      { id: uuid(43), user_id: null, anonymous_trial_id: TRIAL, jalur: "snbt", created_at: "2026-12-01T03:00:00Z" },
    ];
    db.assessment_snbt_pilihan = [
      { assessment_id: uuid(41), urutan: 1, jenjang: "S1", nama_jurusan: "Statistika", nama_universitas: "Universitas A" },
    ];
    const s1 = await dasbor.getSiswaDashboardData("s1");
    assert.deepEqual(s1.hasilSnbt, {
      href: `/assessment/hasil/${uuid(41)}`,
      pilihanUtama: "S1 Statistika, Universitas A",
      tanggal: "1 Desember 2026",
    });
    assert.equal(s1.targetPtn, null);
    assert.equal((await dasbor.getSiswaDashboardData("s2")).hasilSnbt, null);
    assert.equal((await dasbor.getSiswaDashboardData("s3")).hasilSnbt, null);

    const html = render("./components/dashboard/KartuHasilSnbt.tsx", s1.hasilSnbt);
    assert.match(html, /Hasil assessment SNBT terakhir/);
    assert.match(html, /S1 Statistika, Universitas A/);
    assert.match(html, new RegExp(`href="/assessment/hasil/${uuid(41)}"`));
    assert.match(readFileSync("components/dashboard/DashboardOverview.tsx", "utf8"), /\{hasilSnbt \? <KartuHasilSnbt \{\.\.\.hasilSnbt\} \/> : null\}/);
  });

  it("submit ke-3 tamu diarahkan ke daftar, dan hasilnya juga ditolak lewat URL langsung", async () => {
    const tujuan: { id: string; ke: string }[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await kirim(badan([uuid(1)]));
      assert.equal(res.status, 201);
      const json = await res.json();
      tujuan.push({ id: json.assessmentId, ke: json.redirectTo });
    }
    assert.equal(tujuan[1].ke, `/assessment/hasil/${tujuan[1].id}`);
    assert.equal(tujuan[2].ke, `/daftar?pending_assessment=${tujuan[2].id}`);
    assert.equal(await akses.hasilTamuTerkunci(TRIAL, tujuan[0].id), false);
    assert.equal(await akses.hasilTamuTerkunci(TRIAL, tujuan[1].id), false);
    assert.equal(await akses.hasilTamuTerkunci(TRIAL, tujuan[2].id), true);
  });

  it("urutan ditentukan waktu submit, bukan urutan baris; gagal baca tidak membuka hasil", async () => {
    db.assessments.push(
      { id: uuid(3), anonymous_trial_id: TRIAL, created_at: "2026-12-03T00:00:00Z" },
      { id: uuid(1), anonymous_trial_id: TRIAL, created_at: "2026-12-01T00:00:00Z" },
      { id: uuid(2), anonymous_trial_id: TRIAL, created_at: "2026-12-02T00:00:00Z" },
    );
    assert.equal(await akses.hasilTamuTerkunci(TRIAL, uuid(1)), false);
    assert.equal(await akses.hasilTamuTerkunci(TRIAL, uuid(3)), true);
    fake.gagal.add("assessments");
    assert.equal(await akses.hasilTamuTerkunci(TRIAL, uuid(1)), "gagal");
  });

  it("halaman hasil memakai gerbang yang sama sebelum memuat isi hasil", () => {
    const sumber = readFileSync("app/assessment/hasil/[id]/page.tsx", "utf8");
    const gerbang = sumber.indexOf("hasilTamuTerkunci(");
    assert.ok(gerbang > 0);
    assert.ok(gerbang < sumber.indexOf('.from("assessment_pilihan")'));
    assert.ok(gerbang < sumber.indexOf("muatHasilSnbt("));
  });

  it("disimpan lewat satu RPC dengan jalur snbt tanpa nilai_akhir", async () => {
    await kirim(badan([uuid(1)]));
    const [panggil] = rpc("simpan_assessment_snbt");
    assert.equal((panggil.args.p_assessment as Row).jalur, "snbt");
    assert.ok(!("nilai_akhir" in (panggil.args.p_assessment as Row)));
    assert.equal((panggil.args.p_pilihan as Row[]).length, 1);
  });

  it("tanpa konfigurasi aktif ditolak 503; body salah 400; tidak ada yang disimpan", async () => {
    assert.equal((await kirim(badan([]))).status, 400);
    db.snbt_konfigurasi = [];
    assert.equal((await kirim(badan([uuid(1)]))).status, 503);
    assert.equal(rpc("simpan_assessment_snbt").length, 0);
  });

  it("lead dari hasil SNBT bersumber assessment_snbt", async () => {
    db.assessments.push({ id: uuid(42), user_id: null, anonymous_trial_id: TRIAL, jalur: "snbt" });
    fake.rpcHandlers.simpan_lead = () => ({ data: { baru: true }, error: null });
    db.lead_rate_limit = [];
    const res = await leads.POST(
      new NextRequest("http://localhost/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `${TRIAL_COOKIE_NAME}=${TRIAL}` },
        body: JSON.stringify({ noWa: "081234567890", consent: true, assessmentId: uuid(42) }),
      }),
    );
    assert.equal(res.status, 200);
    assert.equal(fake.rpcLog.find((r) => r.nama === "simpan_lead")?.args.p_sumber, "assessment_snbt");
  });
});
