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

const badan = (ids: string[], ubah: Row = {}) => ({
  statusPeserta: "siswa_akhir",
  pernahSnbp: false,
  sedangSnbp: false,
  daftarKip: false,
  pilihan: ids.map((ptnJurusanId) => ({ ptnJurusanId })),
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

describe("gerbang SNBP", () => {
  const rows = [prodi(1)];

  it("dua jawaban wajib dan tersimpan terpisah", () => {
    assert.equal(susunPengajuan(badan([rows[0].id], { sedangSnbp: undefined }), cfg(), rows).ok, false);
    const d = ajukan(rows, { sedangSnbp: true });
    assert.equal(d.snbt.pernah_snbp, false);
    assert.equal(d.snbt.sedang_snbp, true);
  });

  it("penjelasan muncul sekali di hasil bila salah satu jawabannya ya", () => {
    const jumlah = (ubah: Row) => {
      const d = ajukan(rows, ubah);
      return susunTampilanHasil(d.snbt, d.pilihan, d.skor)?.peringatan.filter((p) => /lulusan SNBP/.test(p)).length;
    };
    assert.equal(jumlah({}), 0);
    assert.equal(jumlah({ pernahSnbp: true }), 1);
    assert.equal(jumlah({ sedangSnbp: true }), 1);
    assert.equal(jumlah({ pernahSnbp: true, sedangSnbp: true }), 1);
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
    const html = renderHasil(rows, { pernahSnbp: true, daftarKip: true, skor: [{ subtes: "pu", sumber: "target", skor: 700 }] });
    assert.doesNotMatch(html, TERLARANG);
    assert.match(html, /Perkiraan tingkat persaingan/);
    assert.match(html, /Peminat 2025[\s\S]*300/);
    assert.match(html, /Daya tampung 2026[\s\S]*100/);
    assert.match(html, /data belum tersedia/i);
    assert.match(html, /Tidak dipublikasikan panitia/);
    assert.match(html, /aturan 2027 belum diumumkan/);
    assert.match(html, /bukan istilah resmi SNPMB/);
    assert.match(html, /lulusan SNBP tidak boleh ikut SNBT/);
    assert.match(html, /Kementerian Agama/);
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

describe("rute dan gerbang", () => {
  let db: Db;
  let fake: ReturnType<typeof buatFakeSupabase>;
  let rute: typeof import("@/app/api/assessment/snbt/route");
  let leads: typeof import("@/app/api/leads/route");
  let akses: typeof import("@/lib/assessment/aksesHasil");

  before(async () => {
    process.env.NEXT_PUBLIC_LEAD_CAPTURE_ENABLED = "true";
    const { supabaseServer } = await import("@/lib/supabase/server");
    Object.assign(supabaseServer as unknown as Record<string, unknown>, {
      from: (t: string) => fake.from(t),
      rpc: (n: string, a: Record<string, unknown>) => fake.rpc(n, a),
    });
    rute = await import("@/app/api/assessment/snbt/route");
    leads = await import("@/app/api/leads/route");
    akses = await import("@/lib/assessment/aksesHasil");
  });

  beforeEach(() => {
    db = { snbt_konfigurasi: [barisKonfigurasi()], ptn_jurusan: [{ ...prodi(1), jalur: "snbt" }], assessments: [] };
    fake = buatFakeSupabase(db);
    let nomor = 0;
    fake.rpcHandlers.simpan_assessment_snbt = (a) => {
      const id = uuid(100 + ++nomor);
      db.assessments.push({ ...(a.p_assessment as Row), id, created_at: `2026-12-0${nomor}T00:00:00Z` });
      return { data: id, error: null };
    };
  });

  const kirim = (body: unknown) =>
    rute.POST(
      new NextRequest("http://localhost/api/assessment/snbt", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `${TRIAL_COOKIE_NAME}=${TRIAL}` },
        body: JSON.stringify(body),
      }),
    );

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
    const [panggil] = fake.rpcLog;
    assert.equal(panggil.nama, "simpan_assessment_snbt");
    assert.equal((panggil.args.p_assessment as Row).jalur, "snbt");
    assert.ok(!("nilai_akhir" in (panggil.args.p_assessment as Row)));
    assert.equal((panggil.args.p_pilihan as Row[]).length, 1);
  });

  it("tanpa konfigurasi aktif ditolak 503; body salah 400; tidak ada yang disimpan", async () => {
    assert.equal((await kirim(badan([]))).status, 400);
    db.snbt_konfigurasi = [];
    assert.equal((await kirim(badan([uuid(1)]))).status, 503);
    assert.equal(fake.rpcLog.length, 0);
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
