/**
 * Assessment SNBT tahap 1: aturan komposisi, keketatan dan labelnya,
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
import { calculateKeketatan } from "@/lib/assessment/calculatePeluang";
import { diBawahKemenag, penandaPortofolio, validasiKomposisi } from "@/lib/assessment/snbt/aturan";
import { bacaKonfigurasi, catatanKebijakan, VERSI_MODEL, type KonfigurasiSnbt } from "@/lib/assessment/snbt/konfigurasi";
import { susunPengajuan, type ProdiRow } from "@/lib/assessment/snbt/pengajuan";
import { artiKeketatan, hitungRasio, keketatanSnbt, peminatPerKursi, ringkasanPortofolio } from "@/lib/assessment/snbt/persaingan";
import { susunTampilanHasil } from "@/lib/assessment/snbt/tampilan";
import { TRIAL_COOKIE_NAME } from "@/lib/assessment/trial";

const TRIAL = "11111111-1111-4111-8111-111111111111";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DISCLAIMER_SNBT = (peminat: number, daya: number) =>
  `Estimasi dari data keketatan historis (peminat ${peminat}, daya tampung ${daya}), bukan jaminan kelulusan.`;
/** Isi kartu berlabel: dari label sampai paragraf ditutup. */
const isiKartu = (html: string, label: string) => [...html.matchAll(new RegExp(`${label}: </span>([\\s\\S]*?)</p>`, "g"))].map((m) => m[1]);
const isiDisclaimer = (html: string) => isiKartu(html, "Disclaimer")[0];
const NOTE_BELUM = "Memakai aturan 2026 (aturan 2027 belum diumumkan). Prodi dipilih saat daftar UTBK, sebelum tes.";
const NOTE_RESMI = "Memakai aturan 2026. Prodi dipilih saat daftar UTBK, sebelum tes.";
const TERLARANG = /passing\s*grade|peluang|skor\s+aman|skor\s+minimum/i;
/** Isi kolom disclaimer di SQL; kolom itu tidak ditampilkan. */
const DISCLAIMER_SQL = "Keketatan dihitung dari peminat tahun lalu dibanding daya tampung. Ini perkiraan Dimentoring, bukan jaminan hasil seleksi.";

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
      { kode: "lbi", nama: "Literasi Ilmu Pengetahuan", urutan: 5 },
      { kode: "lbe", nama: "Literasi Bahasa Inggris", urutan: 6 },
      { kode: "pm", nama: "Penalaran Matematika", urutan: 7 },
    ],
    skor_min: "0",
    skor_maks: "1000",
    aturan: {
      info_pendaftaran: "Prodi dipilih saat pendaftaran UTBK, sebelum tes.",
      penjelasan_snbp: "Lulusan SNBP tidak boleh ikut SNBT (aturan resmi 2026).",
      syarat_peserta: "Siswa tahun terakhir atau lulusan paling lama 3 tahun terakhir.",
      kip: { pesan: "Pendaftar KIP Kuliah tidak boleh memilih PTN atau prodi di bawah Kementerian Agama, misalnya UIN." },
      pola_uin: "^(UIN|IAIN|STAIN)\\b",
      maks_sarjana: 2,
      pola_portofolio: { seni: "\\b(seni|musik|tari|teater|kriya)\\b", olahraga: "olahraga|jasmani" },
    },
    disclaimer: DISCLAIMER_SQL,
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
/** Isian yang sudah tidak ditanyakan: diabaikan sekalipun dikirim klien lama. */
const JAWABAN_KLIEN = {
  pernahSnbp: true,
  sedangSnbp: true,
  daftarKip: true,
  statusPeserta: "di_luar",
  skor: [{ subtes: "pu", sumber: "target", skor: 700 }],
};

const badan = (ids: string[], ubah: Row = {}) => ({
  pilihan: ids.map((ptnJurusanId) => ({ ptnJurusanId })),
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
      assert.match(h.peringatan[0], /tidak termasuk komposisi sah aturan 2026\. Yang sah: /);
      assert.doesNotMatch(h.peringatan[0], /cek /i);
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

  it("dua prodi di satu PTN tidak diberi peringatan", () => {
    const p = pilihanJenjang("S1", "S1");
    p[1].namaUniversitas = p[0].namaUniversitas;
    assert.deepEqual(validasiKomposisi(p, cfg()), { galat: [], peringatan: [] });
  });

  it("indikasi UIN dan penanda portofolio dibaca dari pola di konfigurasi", () => {
    assert.equal(diBawahKemenag("UIN Walisongo", cfg()), true);
    assert.equal(diBawahKemenag("Universitas Indonesia", cfg()), false);
    assert.equal(penandaPortofolio("PENDIDIKAN SENI TARI", cfg()), "seni");
    assert.equal(penandaPortofolio("PENDIDIKAN JASMANI", cfg()), "olahraga");
    assert.equal(penandaPortofolio("KESEKRETARIATAN", cfg()), null);
  });
});

describe("keketatan SNBT = SNBP", () => {
  /** [daya tampung per 10.000 peminat, label]: tepat di bawah, tepat di batas, dan di atas tiap batas. */
  const BATAS: [number, string][] = [
    [899, "Sangat Ketat"], [900, "Sangat Ketat"], [901, "Ketat"],
    [1699, "Ketat"], [1700, "Ketat"], [1701, "Sedang"],
    [2499, "Sedang"], [2500, "Sedang"], [2501, "Longgar"],
    [2999, "Longgar"], [3000, "Longgar"], [3001, "Sangat Longgar"],
  ];

  it("label identik dengan SNBP di tiap batas", () => {
    for (const [daya, label] of BATAS) {
      assert.equal(keketatanSnbt(10000, daya)?.label, label, String(daya));
      assert.deepEqual(keketatanSnbt(10000, daya), calculateKeketatan(daya, 10000), String(daya));
    }
  });

  it("arti angka: dari 100 peminat, di atas 100%, dan sangat kecil", () => {
    assert.equal(artiKeketatan(33.33), "Kira-kira 33 dari 100 peminat tahun lalu tertampung");
    assert.equal(artiKeketatan(100), "Kira-kira 100 dari 100 peminat tahun lalu tertampung");
    assert.equal(artiKeketatan(100.01), "Daya tampung lebih besar dari peminat tahun lalu");
    assert.equal(artiKeketatan(0.1), "Kurang dari 1 dari 100 peminat tahun lalu tertampung");
  });

  it("data kosong tidak memunculkan rasio maupun label", () => {
    for (const [p, d] of [[0, 100], [null, 100], [100, 0], [100, null]] as const) {
      assert.equal(hitungRasio(p, d), null);
      assert.equal(keketatanSnbt(p, d), null);
    }
    assert.equal(hitungRasio(300, 100), 3);
  });

  it("ringkasan portofolio: campuran dari paling ketat dan saran urutan", () => {
    const r = ringkasanPortofolio([
      { urutan: 1, label: "A", rasio: 1, tingkat: "Sangat Longgar" },
      { urutan: 2, label: "B", rasio: 20, tingkat: "Sangat Ketat" },
      { urutan: 3, label: "C", rasio: null, tingkat: null },
    ]);
    assert.deepEqual(r.campuran, [{ tingkat: "Sangat Ketat", jumlah: 1 }, { tingkat: "Sangat Longgar", jumlah: 1 }]);
    assert.deepEqual(r.saranUrutan, ["B", "A", "C"]);
  });
});

describe("pengajuan", () => {
  const rows = [prodi(1), prodi(2, { jumlah_peminat_tahun_lalu: 2000 })];

  it("hanya pilihan yang disimpan: tanpa status peserta, skor, KIP, atau riwayat SNBP", () => {
    const d = ajukan(rows, JAWABAN_KLIEN);
    assert.deepEqual(d, ajukan(rows));
    assert.deepEqual(Object.keys(d).sort(), ["inputData", "pilihan", "snbt"]);
    assert.deepEqual(d.inputData, { pilihan: [uuid(1), uuid(2)] });
    assert.ok(!("status_peserta" in d.snbt));
    assert.doesNotMatch(JSON.stringify(d), DATA_ANAK);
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

describe("formulir SNBT", () => {
  it("hanya berisi pemilihan prodi dan tombol kirim", () => {
    const html = render("./app/assessment/FormSnbt.tsx", { konfigurasi: cfg(), options: [] });
    assert.match(html, /Pilihan program studi \(urutan = prioritas\)/);
    assert.match(html, /Lihat Perkiraan Persaingan/);
    assert.doesNotMatch(html, /Tentang kamu|Status peserta|SNBP|KIP|Skor|subtes|type="radio"|sama dengan/i);
    assert.equal(isiDisclaimer(html), DISCLAIMER_SNBT(2025, 2026));
    assert.deepEqual(isiKartu(html, "Note"), [NOTE_BELUM]);
    assert.match(html, />Susun portofolio 1 sampai 4 pilihan sebelum mendaftar\.</);
    assert.doesNotMatch(html, /ambisius|realistis|\baman\b|simpan permanen|Berdasarkan aturan|Prodi dipilih saat pendaftaran/i);
    assert.doesNotMatch(readFileSync("app/assessment/FormSnbt.tsx", "utf8"), /statusPeserta|skor|kip/i);
  });
});

describe("data anak diminimalkan", () => {
  it("migrasi dan schema tidak punya kolomnya", () => {
    for (const berkas of ["db/add_assessment_snbt_a1.sql", "db/add_assessment_snbt_a1_patch1.sql", "db/schema.sql"]) {
      assert.doesNotMatch(readFileSync(berkas, "utf8"), DATA_ANAK, berkas);
    }
  });
});

describe("rasio per kursi", () => {
  it("dibulatkan tanpa menjadi nol, dengan tahun peminat dan daya tampung", () => {
    const k = (r: number) => peminatPerKursi(r, 2025, 2026);
    assert.equal(k(22.5), "sekitar 23 peminat tahun 2025 untuk tiap 1 kursi (daya tampung 2026)");
    assert.equal(k(3), "sekitar 3 peminat tahun 2025 untuk tiap 1 kursi (daya tampung 2026)");
    assert.equal(k(1.82), "sekitar 1,8 peminat tahun 2025 untuk tiap 1 kursi (daya tampung 2026)");
    assert.equal(k(0.01), "kurang dari 0,1 peminat tahun 2025 untuk tiap 1 kursi (daya tampung 2026)");
  });
});

describe("note kebijakan", () => {
  it("belum resmi menyebut aturan yang belum diumumkan; resmi hanya tahun berjalan", () => {
    assert.equal(catatanKebijakan(cfg()), NOTE_BELUM);
    assert.equal(catatanKebijakan(cfg({ status_kebijakan: "resmi", tahun_seleksi: 2026 })), NOTE_RESMI);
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
  const tampilan = susunTampilanHasil(d.snbt, d.pilihan, []);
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

  const persen = (daya: number, peminat: number) =>
    calculateKeketatan(daya, peminat).score.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const jumlah = (html: string, pola: RegExp) => html.match(pola)?.length ?? 0;

  it("keketatan memakai rumus SNBP (daya tampung / peminat x 100) dan keterangan rasio", () => {
    assert.equal(persen(100, 300), "33,33");
    assert.equal(persen(37, 1234), "3,00");
    const html = renderHasil([prodi(1), prodi(2, { kuota_tahun_berjalan: 37, jumlah_peminat_tahun_lalu: 1234 })]);
    assert.match(html, /Keketatan 33,33% - Sangat Longgar/);
    assert.match(html, /Keketatan 3,00% - Sangat Ketat/);
    assert.match(html, /Kira-kira 33 dari 100 peminat tahun lalu tertampung[\s\S]*Rasio: sekitar 3 /);
    assert.match(html, /Rasio: sekitar 3 peminat tahun 2025 untuk tiap 1 kursi \(daya tampung 2026\)/);
    assert.match(html, /Rasio: sekitar 33 peminat tahun 2025 untuk tiap 1 kursi/);
    assert.doesNotMatch(html, TERLARANG);
  });

  it("disclaimer satu kalimat dengan tahun dari konfigurasi", () => {
    const html = renderHasil(rows);
    assert.deepEqual(isiKartu(html, "Disclaimer"), [DISCLAIMER_SNBT(2025, 2026)]);
    assert.doesNotMatch(html, /sama dengan|Data: peminat|Kebijakan kampus/i);
  });

  it("disclaimer SNBP tidak berubah", () => {
    const kartu = readFileSync("app/assessment/hasil/[id]/KartuHasil.tsx", "utf8").replace(/\s+/g, " ");
    assert.ok(kartu.includes("Hasil ini adalah estimasi berbasis data keketatan historis (tahun data: {tahunData}), bukan jaminan kelulusan. Kebijakan kampus & jumlah peminat tahun berjalan bisa berubah."));
    assert.ok(readFileSync("app/assessment/hasil/[id]/page.tsx", "utf8").includes('disclaimer={<DisclaimerEstimasi tahunData={tahunData ?? "-"} />}'));
  });

  it("note: kartu yang sama dengan disclaimer berwarna biru, tanpa maskot, di bawah disclaimer", () => {
    const html = renderHasil(rows);
    const kartu = [...html.matchAll(/<div class="([^"]*)"><p class="([^"]*)"><span class="font-semibold">(Disclaimer|Note): <\/span>/g)];
    assert.deepEqual(kartu.map((k) => k[3]), ["Disclaimer", "Note"]);
    const [kuning, biru] = kartu;
    const bentuk = (kelas: string) => kelas.split(" ").filter((c) => !c.includes("#"));
    assert.deepEqual(bentuk(biru[1]), bentuk(kuning[1]));
    assert.deepEqual(bentuk(biru[2]), bentuk(kuning[2]));
    for (const c of ["border-[#081EEA]", "bg-[#EEF0FF]"]) assert.ok(biru[1].includes(c), c);
    assert.ok(biru[2].includes("text-[#081EEA]"));
    assert.deepEqual(isiKartu(html, "Note"), [NOTE_BELUM]);
    assert.match(html, /Note: <\/span>[^<]*<\/p><\/div>/, "tanpa maskot atau tombol tutup");
    assert.doesNotMatch(html, /simpan permanen|Berdasarkan aturan/i);
    const resmi = renderHasil(rows, {}, { status_kebijakan: "resmi", tahun_seleksi: 2026 });
    assert.deepEqual(isiKartu(resmi, "Note"), [NOTE_RESMI]);
  });

  it("teks berwarna sama dengan hasil SNBP", () => {
    const empat = [800, 1500, 2000, 4000].map((daya, i) => prodi(i + 1, { jenjang: "D4", kuota_tahun_berjalan: daya, jumlah_peminat_tahun_lalu: 10000 }));
    const html = renderHasil(empat);
    for (const [label, warna] of [["Sangat Ketat", "E70A0A"], ["Ketat", "E70A0A"], ["Sedang", "0CBA00"], ["Sangat Longgar", "006ABD"]]) {
      assert.match(html, new RegExp(`text-\\[#${warna}\\]">Keketatan [\\d,]+% - ${label}<`), label);
    }
    const accordions = readFileSync("app/assessment/hasil/[id]/AssessmentHasilAccordions.tsx", "utf8");
    assert.match(accordions, /import \{[^}]*labelColorClass[^}]*\} from "\.\/KartuHasil"/);
  });

  it("di atas 100%: teks khusus dan label Sangat Longgar", () => {
    const html = renderHasil([prodi(1, { kuota_tahun_berjalan: 150, jumlah_peminat_tahun_lalu: 100 })]);
    assert.match(html, /Keketatan Lebih dari 100% - Sangat Longgar/);
    assert.match(html, /Daya tampung lebih besar dari peminat tahun lalu/);
    assert.doesNotMatch(html, /150,00|dari 100 peminat/);
    assert.doesNotMatch(html, TERLARANG);
  });

  it("prodi tanpa data: Data belum tersedia, tanpa angka", () => {
    const html = renderHasil([prodi(1, { jumlah_peminat_tahun_lalu: 0, kuota_tahun_berjalan: 4321 })]);
    assert.match(html, /Data belum tersedia/);
    assert.doesNotMatch(html, /Keketatan \d|%<|Rasio:|4\.321/);
  });

  it("kartu, kelas, lead, dan daftar", () => {
    const html = renderHasil(rows);
    assert.match(html, /Pilihan 1[\s\S]*S1 Jurusan 1[\s\S]*UIN Walisongo/);
    assert.match(html, /Peminat 2025[\s\S]*300/);
    assert.match(html, /Daya tampung 2026[\s\S]*100/);
    assert.match(html, /Kemungkinan perlu portofolio seni/);
    assert.match(html, /Intensif UTBK/);
    assert.match(html, /Kirim ke WhatsApp/);
    assert.match(html, /\/daftar\?pending_assessment=/);
    assert.doesNotMatch(html, TERLARANG);
    assert.doesNotMatch(html, /laman|panduan resmi|cek /i, "tidak menyuruh siswa mencari tahu");
  });

  it("info: aturan SNBP dan KIP dari konfigurasi, pilihan terdampak ditandai", () => {
    const html = renderHasil(rows);
    assert.match(html, /Lulusan SNBP tidak boleh ikut SNBT/);
    assert.match(html, /misalnya UIN\. Terdampak: Pilihan 1\./);
    assert.equal(jumlah(html, /data-terdampak-kip/g), 1);
    const tanpa = renderHasil([prodi(1)]);
    assert.match(tanpa, /misalnya UIN\./);
    assert.doesNotMatch(tanpa, /Terdampak|data-terdampak-kip|Komposisi \d/);
  });

  it("info komposisi: sah atau tidak sah hanya bila relevan", () => {
    const sah = renderHasil([prodi(1), prodi(2, { jenjang: "D4" }), prodi(3, { jenjang: "D3" })]);
    assert.match(sah, /Komposisi 3 pilihanmu sah menurut aturan 2026\./);
    const tidak = renderHasil([1, 2, 3, 4].map((n) => prodi(n, { jenjang: "D4" })));
    assert.match(tidak, /Komposisi 4 pilihanmu tidak termasuk komposisi sah aturan 2026\. Yang sah: 2 Sarjana \+ 2 vokasi \(minimal 1 D3\); 1 Sarjana \+ 3 vokasi \(minimal 1 D3\)\./);
    assert.doesNotMatch(tidak, TERLARANG);
    assert.doesNotMatch(renderHasil([prodi(1), prodi(2)]), /Komposisi \d/);
  });

  it("tanpa nama kategori lama maupun penanda ambang; catatan peminat tetap", () => {
    const LAMA = /Tingkat persaingan:|Rendah|Sangat tinggi|data-kategori|klasifikasi Dimentoring|persentil|belum ditampilkan|masih kami tinjau|disetujui/;
    for (const disetujui of [true, false]) {
      const html = renderHasil(rows, {}, { ambang: { disetujui, catatan: "BELUM DISETUJUI Rio", batas: [2, 5, 10] } });
      assert.doesNotMatch(html, LAMA);
      assert.doesNotMatch(html, /BELUM DISETUJUI/);
      assert.doesNotMatch(html, TERLARANG);
      assert.match(html, /Keketatan 33,33% - Sangat Longgar/);
      assert.match(html, /Campuran keketatan: Sangat Longgar 1\./);
      assert.equal(jumlah(html, /Peminat dihitung dari semua pilihan siswa, bukan siswa unik\./g), 1);
    }
  });

  it("hasil lama dengan status peserta dan skor tetap tampil", () => {
    const d = ajukan(rows, {}, cfg({ disclaimer: "Disclaimer lama." }));
    const lama = { ...d.snbt, status_peserta: "di_luar" };
    const berkategori = d.pilihan.map((p) => ({ ...p, kategori: "rendah" }));
    const tampilan = susunTampilanHasil(lama, berkategori, [{ subtes: "pu", jenis_sumber: "target", skor: 700 }]);
    assert.ok(tampilan);
    const html = render("./app/assessment/hasil/[id]/HasilSnbt.tsx", {
      data: tampilan,
      cta: { assessmentId: uuid(500), kelasRekomendasi: [], kelasPersonal: false, isGuest: false, showDaftarCta: false, showLeadCapture: false, leadSudahTerkirim: false },
    });
    assert.doesNotMatch(html, /Disclaimer lama|Rendah|sama dengan/);
    assert.equal(isiDisclaimer(html), DISCLAIMER_SNBT(2025, 2026));
    assert.match(html, /Keketatan 33,33% - Sangat Longgar/);
    assert.match(html, /Penalaran Umum[\s\S]*700/);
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

describe("SQL", () => {
  const baca = (f: string) => readFileSync(f, "utf8").replaceAll("\r\n", "\n");
  const UTAMA = ["db/add_assessment_snbt_a1.sql", "db/schema.sql"];
  const PATCH = "db/add_assessment_snbt_a1_patch1.sql";
  const fungsi = (sql: string) => sql.match(/CREATE OR REPLACE FUNCTION simpan_assessment_snbt[\s\S]*?TO service_role;/)?.[0];

  it("disclaimer baru di migrasi, schema, dan patch", () => {
    for (const berkas of [...UTAMA, PATCH]) {
      assert.ok(baca(berkas).includes(DISCLAIMER_SQL), berkas);
    }
    for (const berkas of UTAMA) assert.doesNotMatch(baca(berkas), /tahun berjalan; skormu|daya tampung tahun berjalan|skormu tidak ikut/, berkas);
  });

  it("status peserta boleh kosong; fungsi sama di migrasi, schema, dan patch; EXECUTE hanya service_role", () => {
    const patch = baca(PATCH);
    assert.match(patch, /ALTER TABLE assessment_snbt ALTER COLUMN status_peserta DROP NOT NULL;/);
    assert.ok(fungsi(patch));
    assert.match(fungsi(patch)!, /REVOKE ALL ON FUNCTION[^;]*FROM PUBLIC, anon, authenticated;/);
    for (const berkas of UTAMA) {
      assert.equal(fungsi(baca(berkas)), fungsi(patch), berkas);
      assert.doesNotMatch(baca(berkas), /status_peserta TEXT NOT NULL/, berkas);
    }
    assert.match(baca("db/add_assessment_snbt_a1_patch1_rollback.sql"), /ALTER COLUMN status_peserta SET NOT NULL/);
    assert.match(baca("db/add_assessment_snbt_a1_verify.sql"), /is_nullable/);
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
    assert.equal(isiDisclaimer(html), DISCLAIMER_SNBT(2024, 2026));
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

      // Tulisan langsung hanya catatan dari pengajuan yang lolos.
      const tulisan = fake.log.length;
      // Rute SNBP memakai jatah yang sama dan pesan yang sama.
      const snbp = await ruteSnbp.POST(permintaan("snbp", {}, "10.0.0.9"));
      assert.equal(snbp.status, 429);
      assert.equal(snbp.headers.get("set-cookie"), null);
      assert.deepEqual(await snbp.json(), await res.json());
      assert.equal(fake.log.length, tulisan);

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
        "aturan", "aturanDariTahun", "jadwal", "komposisi", "maksPilihan",
        "snapshotData", "statusKebijakan", "tahunSeleksi",
      ]);
      assert.deepEqual(Object.keys(json.konfigurasi.aturan).sort(), ["maks_sarjana", "pola_portofolio"]);
      assert.doesNotMatch(JSON.stringify(await halaman.muatDataHalamanAssessment()), INTERNAL);
      // Yang dikirim ke klien tetap cukup untuk merender formulir.
      const html = render("./app/assessment/FormSnbt.tsx", { konfigurasi: json.konfigurasi, options: json.options });
      assert.equal(isiDisclaimer(html), DISCLAIMER_SNBT(2025, 2026));
    });

    it("submit menyimpan rasio hitungan server tanpa kategori", async () => {
      assert.equal((await kirim(badan([uuid(2)]))).status, 201);
      const [baris] = rpc("simpan_assessment_snbt")[0].args.p_pilihan as Row[];
      assert.equal(baris.rasio, 3);
      assert.ok(!("kategori" in baris));
      assert.ok(!("ambang" in ((rpc("simpan_assessment_snbt")[0].args.p_snbt as Row).konfigurasi_snapshot as Row)));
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

  it("payload simpan tanpa status peserta, skor, KIP, atau riwayat SNBP", async () => {
    assert.equal((await kirim(badan([uuid(1)], JAWABAN_KLIEN))).status, 201);
    const [panggil] = rpc("simpan_assessment_snbt");
    assert.doesNotMatch(JSON.stringify(panggil.args), DATA_ANAK);
    assert.ok(!("status_peserta" in (panggil.args.p_snbt as Row)));
    assert.deepEqual(panggil.args.p_skor, []);
    assert.deepEqual((panggil.args.p_assessment as Row).input_data, { pilihan: [uuid(1)] });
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
