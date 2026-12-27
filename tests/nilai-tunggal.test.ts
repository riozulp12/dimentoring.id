/** Nilai Akhir tunggal dengan popover (bagian A) dan bonus prestasi v4 (bagian B). */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, test } from "node:test";
import {
  bacaNilaiPilihan,
  bacaRumus,
  BONUS_PRESTASI,
  bonusPrestasi,
  hitungNilaiAkhirV4,
  JUARA_BERAPA_OPTIONS,
  KALIMAT_ASUMSI_NILAI,
  KALIMAT_MAPEL_PENDUKUNG,
  TINGKAT_KEJUARAAN_OPTIONS,
} from "@/lib/assessment/calculatePeluang";
import { KALIMAT_BONUS, susunKeterangan } from "@/lib/assessment/keteranganNilai";
import { harusTutup } from "@/lib/assessment/tutupPopover";

const n = (r: number, bonus: number, w = 0.5) => hitungNilaiAkhirV4(r, bonus, { w });

describe("bonus prestasi v4", () => {
  test("contoh", () => {
    const b = bonusPrestasi("kabupaten_kota", "juara_2");
    assert.deepEqual([n(93.66, b), n(93.66, b, 0.7)], [94.41, 94.41]);
    assert.equal(n(89.73, bonusPrestasi("nasional", "partisipasi")), 90.23);
    assert.equal(n(89.73, 0), 89.73);
    assert.equal(n(99, bonusPrestasi("internasional", "juara_1")), 100);
    assert.equal(n(80, 10), 83);
    assert.equal(hitungNilaiAkhirV4(80, 1, { w: 0.5, p: 90 }), 86);
  });

  test("tabel lengkap dan tidak pernah di atas 3", () => {
    for (const t of TINGKAT_KEJUARAAN_OPTIONS) {
      for (const j of JUARA_BERAPA_OPTIONS) {
        const b = bonusPrestasi(t.value, j.value);
        assert.ok(b > 0 && b <= 3, `${t.value} ${j.value}`);
        assert.equal(b, BONUS_PRESTASI[t.value][j.value]);
      }
    }
  });

  test("tingkat/juara berbahaya tidak memberi bonus", () => {
    for (const buruk of ["toString", "__proto__", "constructor", "hasOwnProperty"]) {
      assert.equal(bonusPrestasi(buruk, "juara_1"), 0);
      assert.equal(bonusPrestasi("nasional", buruk), 0);
    }
  });

  test("acak 200 kasus: prestasi tidak pernah menurunkan, maksimal 100", () => {
    let benih = 7;
    const acak = () => (benih = (benih * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 200; i++) {
      const [r, p, w, bonus] = [acak() * 100, acak() * 100, i % 2 ? 0.5 : 0.7, acak() * 3];
      const ada = hitungNilaiAkhirV4(r, bonus, { w, p });
      assert.ok(ada >= hitungNilaiAkhirV4(r, 0, { w, p }) && ada <= 100, `${r} ${p} ${w} ${bonus}`);
    }
  });
});

const header = { nilaiAkhir: 88, label: "Tinggi" };
const baris = (urutan: number, kolom: Record<string, unknown> = {}) => ({ urutan, nilai: bacaNilaiPilihan(kolom, header) });
const mapel = { nilai_akhir: 88, p_nilai: 96, p_sumber: "mapel_pendukung", p_mapel: [{ mapel: "Biologi", nilai: 96 }] };
const smk = { nilai_akhir: 85, p_nilai: 90, p_sumber: "smk", p_mapel: [] };
const v4 = (rentang: number | null = null, bonus = 0) =>
  bacaRumus({ rumus_versi: "v4", nilai_w70: rentang ?? 88, bonus_prestasi: bonus }, 88);

describe("isi popover", () => {
  test("v1 dan v2 tanpa popover", () => {
    assert.equal(susunKeterangan(bacaRumus({}, 88), [baris(1)]), null);
    assert.equal(susunKeterangan(bacaRumus({ rumus_versi: "v2" }, 88), [baris(1)]), null);
  });

  test("asumsi, satu pilihan, tanpa rentang dan bonus", () => {
    assert.deepEqual(susunKeterangan(v4(), [baris(1)]), [
      "Pilihan 1: Memakai nilai rapor sebagai pendekatan",
      KALIMAT_ASUMSI_NILAI,
    ]);
  });

  test("mapel pendukung, dua pilihan, rentang dan bonus, urut", () => {
    const hasil = susunKeterangan(v4(86, 1.5), [baris(1, mapel), baris(2)])!;
    assert.match(hasil[0], /mapel pendukung prodi Pilihan 1/);
    assert.deepEqual(hasil.slice(1), [
      "Rentang: 86,00 sampai 88,00",
      "Pilihan 1: Biologi 96",
      "Pilihan 2: Memakai nilai rapor sebagai pendekatan",
      "Bonus prestasi: +1,5",
      `${KALIMAT_MAPEL_PENDUKUNG} ${KALIMAT_BONUS}`,
    ]);
  });

  test("SMK, hasil v3, dan N_i hanya untuk staf", () => {
    const rumus = bacaRumus({ rumus_versi: "v3", nilai_w70: 88 }, 88);
    const siswa = susunKeterangan(rumus, [baris(1, smk)])!;
    assert.deepEqual(siswa, ["Pilihan 1: Nilai dasar program keahlian / projek kreatif: 90,00", KALIMAT_MAPEL_PENDUKUNG]);
    assert.match(susunKeterangan(rumus, [baris(1, smk)], { staf: true })![0], /\(nilai akhir 85,00\)$/);
  });
});

/** react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah. */
function render(berkas: string, props: object): string {
  const kode = `
    const React = (await import("react")).default;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const modul = await import(process.argv[1]);
    const Komponen = modul.default.default ?? modul.default;
    process.stdout.write(renderToStaticMarkup(React.createElement(Komponen, JSON.parse(process.argv[2]))));
  `;
  return execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", kode, berkas, JSON.stringify(props)], {
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

describe("komponen", () => {
  const popover = "./components/assessment/KeteranganNilai.tsx";

  test("KeteranganNilai tertutup dan terbuka", () => {
    const tutup = render(popover, { baris: ["Satu baris"] });
    assert.match(tutup, /<button[^>]*type="button"[^>]*aria-label="Keterangan nilai akhir"[^>]*aria-expanded="false"/);
    assert.match(tutup, /h-8 w-8/);
    assert.doesNotMatch(tutup, /role="note"|Satu baris|title=/);
    const buka = render(popover, { baris: ["Satu baris"], bukaAwal: true });
    assert.match(buka, /aria-expanded="true"/);
    assert.match(buka, /role="note"[\s\S]*<p>Satu baris<\/p>/);
  });

  test("Esc dan tekan di luar menutup; tombol lain dan tekan di dalam tidak", () => {
    assert.equal(harusTutup({ type: "keydown", key: "Escape" }, true), true);
    assert.equal(harusTutup({ type: "keydown", key: "Tab" }, false), false);
    assert.equal(harusTutup({ type: "pointerdown" }, false), true);
    assert.equal(harusTutup({ type: "pointerdown" }, true), false);
  });

  const data = {
    rataRataRapor: 80, nilaiPrestasi: null, nilaiAkhir: 88, nilaiAkhirLabel: "Tinggi", noteAi: "Catatan.",
    hasilPrediksi: [{
      urutanPilihan: 1, jenjang: "S1", namaJurusan: "Kedokteran", namaUniversitas: "Universitas Uji",
      keketatanScore: 10, keketatanLabel: "Ketat", peluangScore: 56.8, peluangLabel: "Sedang",
      kuotaTahunBerjalan: 40, jumlahPeminatTahunLalu: 400,
    }],
    rekomendasiJurusan: [], kelasRekomendasi: [], kelasPersonal: false, tryoutAksi: { href: "/tryout", label: "Try Out" },
    isGuest: false, showDaftarCta: false, assessmentId: "x", showLeadCapture: false, leadSudahTerkirim: false,
  };
  const halaman = "./app/assessment/hasil/[id]/AssessmentHasilAccordions.tsx";
  const TERLARANG = /Nilai akhir untuk prodi ini|Rentang|Mapel pendukung|Memakai nilai rapor|Estimasi dengan asumsi/;

  test("v3/v4: satu nilai dengan ikon, kartu tanpa nilai per pilihan", () => {
    const rumus = v4(86, 1.5);
    const html = render(halaman, { data: { ...data, rumus, keterangan: susunKeterangan(rumus, [baris(1, mapel)]) } });
    assert.match(html, /Keterangan nilai akhir/);
    assert.doesNotMatch(html, TERLARANG);
    assert.equal(html.match(/88,00/g)?.length, 1);
  });

  test("v2 dan v1 tampil seperti sebelumnya", () => {
    const v2 = render(halaman, { data: { ...data, rumus: bacaRumus({ rumus_versi: "v2", nilai_w70: 86 }, 88), keterangan: null } });
    assert.match(v2, /Rentang (<!-- -->)?86,00/);
    assert.ok(v2.includes("nilai mapel pendukung setara rapor"));
    assert.doesNotMatch(v2, /Keterangan nilai akhir/);
    const v1 = render(halaman, { data: { ...data, rumus: null, keterangan: null } });
    assert.doesNotMatch(v1, /Keterangan nilai akhir|Estimasi dengan asumsi|Rentang/);
  });
});
