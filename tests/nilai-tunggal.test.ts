import "./helpers/envSupabaseUji";
/** Nilai Akhir tunggal (popover hanya Admin) dan bonus prestasi v4 (bagian B). */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, test } from "node:test";
import { buatFakeSupabase } from "./_fakeSupabase";
import {
  bacaNilaiPilihan,
  bacaRumus,
  BONUS_PRESTASI,
  bonusPrestasi,
  hitungNilaiAkhirV4,
  JUARA_BERAPA_OPTIONS,
  KALIMAT_ASUMSI_NILAI,
  KALIMAT_MAPEL_PENDUKUNG,
  type Rumus,
  TINGKAT_KEJUARAAN_OPTIONS,
} from "@/lib/assessment/calculatePeluang";
import { KETERANGAN_POSISI } from "@/lib/assessment/posisiBersaing";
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
      "Pilihan 1: Biologi 96 (nilai akhir 88,00)",
      "Pilihan 2: Memakai nilai rapor sebagai pendekatan",
      "Bonus prestasi: +1,5",
      `${KALIMAT_MAPEL_PENDUKUNG} ${KALIMAT_BONUS}`,
    ]);
  });

  test("SMK dan hasil v3", () => {
    const rumus = bacaRumus({ rumus_versi: "v3", nilai_w70: 88 }, 88);
    assert.deepEqual(susunKeterangan(rumus, [baris(1, smk)]), [
      "Pilihan 1: Nilai dasar program keahlian / projek kreatif: 90,00 (nilai akhir 85,00)",
      KALIMAT_MAPEL_PENDUKUNG,
    ]);
  });
});

/** react-dom/server menolak kondisi "react-server" runner tes: render di proses terpisah. */
function render(berkas: string, props: object, { bukaSemua = false } = {}): string {
  const kode = `
    const React = (await import("react")).default;
    // Markup statis tidak bisa diklik: state awal false (popover tertutup) dibalik jadi terbuka.
    if (${bukaSemua}) { const asli = React.useState; React.useState = (awal) => asli(awal === false ? true : awal); }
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
  const popover = "./components/assessment/IkonInfo.tsx";
  const props = { label: "Keterangan nilai akhir", teks: ["Satu baris"] };

  test("IkonInfo tertutup dan terbuka", () => {
    const tutup = render(popover, props);
    assert.match(tutup, /<button[^>]*type="button"[^>]*aria-label="Keterangan nilai akhir"[^>]*aria-expanded="false"/);
    assert.match(tutup, /h-8 w-8/);
    assert.doesNotMatch(tutup, /role="note"|Satu baris|title=/);
    const buka = render(popover, { ...props, bukaAwal: true });
    assert.match(buka, /aria-expanded="true"/);
    assert.match(buka, /role="note"[\s\S]*<p>Satu baris<\/p>/);
  });

  test("Esc dan tekan di luar menutup; tombol lain dan tekan di dalam tidak", () => {
    assert.equal(harusTutup({ type: "keydown", key: "Escape" }, true), true);
    assert.equal(harusTutup({ type: "keydown", key: "Tab" }, false), false);
    assert.equal(harusTutup({ type: "pointerdown" }, false), true);
    assert.equal(harusTutup({ type: "pointerdown" }, true), false);
  });

  const kartu = {
    urutanPilihan: 1, jenjang: "S1", namaJurusan: "Kedokteran", namaUniversitas: "Universitas Uji",
    keketatanScore: 10, keketatanLabel: "Ketat", posisi: "SEDANG",
    kuotaTahunBerjalan: 40, jumlahPeminatTahunLalu: 400,
  };

  const halamanSiswa = {
    data: {
      rataRataRapor: 80, nilaiPrestasi: null, nilaiAkhir: 88, nilaiAkhirLabel: "Tinggi", noteAi: "Catatan.",
      hasilPrediksi: [kartu],
      rekomendasiJurusan: [{ pilihanAsalUrutan: 1, rekomendasi: kartu, keterangan: "Saran." }],
      kelasRekomendasi: [], kelasPersonal: false, tryoutAksi: { href: "/tryout", label: "Try Out" },
      isGuest: false, showDaftarCta: false, assessmentId: "x", showLeadCapture: false, leadSudahTerkirim: false,
    },
  };
  const accordions = "./app/assessment/hasil/[id]/AssessmentHasilAccordions.tsx";

  test("popover Keketatan dan Posisi bersaing: teks persis, tanpa kalimat kecil di bawah angka", () => {
    const html = render(accordions, halamanSiswa, { bukaSemua: true });
    const isi = [...html.matchAll(/role="note"[^>]*>(.*?)<\/div>/g)].map((m) => m[1]);
    const keketatan = "<p>Seberapa ramai peminat prodi ini, sama untuk semua pendaftar.</p>";
    const posisi = `<p>${KETERANGAN_POSISI}</p>`;
    assert.deepEqual(isi, [keketatan, posisi, keketatan, posisi]);
    // Angka langsung ditutup kolomnya: tidak ada paragraf keterangan sesudahnya.
    assert.equal(html.match(/10,00(<!-- -->)?%<\/p><\/div>/g)?.length, 2);
    // Label skala lama tidak tampil; satu-satunya label keketatan ada di baris Persaingan.
    assert.doesNotMatch(html, /Sangat Ketat|% - |>Ketat</);
    assert.equal(html.match(/Persaingan: sedang,/g)?.length, 2);
    assert.equal(html.match(/>Sedang<\/span>/g)?.length, 2);
    assert.doesNotMatch(html, /text-\[10px\]/);
  });

  test("siswa: Nilai Akhir tanpa ikon; Keketatan dan Posisi bersaing (pilihan dan saran) pakai ikon", () => {
    const html = render(accordions, halamanSiswa);
    assert.equal(html.match(/aria-label="Keterangan keketatan"/g)?.length, 2);
    assert.equal(html.match(/aria-label="Keterangan posisi bersaing"/g)?.length, 2);
    assert.doesNotMatch(html, /Keterangan nilai akhir|Rentang|Mapel pendukung|Estimasi dengan asumsi|Bonus prestasi/);
    assert.doesNotMatch(html, /sama untuk semua pendaftar|Perkiraan kasar/);
  });
});

describe("tampilan staf menurut peran", () => {
  async function muat(peran: "admin" | "mentor", rumus_versi: Rumus["versi"]) {
    const fake = buatFakeSupabase({
      users: [{ id: "s", nama: "Siswa Uji" }],
      assessments: [{
        id: "a", nilai_akhir: 88, nilai_akhir_label: "Tinggi", nilai_prestasi: 65, rata_rata_rapor: 80,
        input_data: { rumus_versi, nilai_w70: 86, bonus_prestasi: 0.75 },
      }],
      assessment_pilihan: [{
        assessment_id: "a", is_rekomendasi: false, urutan_pilihan: 1, keketatan_score: 10, keketatan_label: "Ketat",
        peluang_score: 56.8, peluang_label: "Sedang", ...mapel,
      }],
    });
    const { supabaseServer } = await import("@/lib/supabase/server");
    Object.assign(supabaseServer as unknown as Record<string, unknown>, { from: (t: string) => fake.from(t) });
    const { depsAksesStaf } = await import("@/lib/assessment/aksesStafData");
    const isi = await depsAksesStaf.muatIsi("s", { id: "a", jalur: "snbp", dibuatPada: "2026-12-01T00:00:00Z" }, peran);
    return isi!.snbp!;
  }

  test("mentor: satu Nilai Akhir, rincian tidak ikut dikirim", async () => {
    for (const versi of ["v2", "v4"] as const) {
      const data = await muat("mentor", versi);
      assert.equal(data.nilaiAkhir, 88);
      assert.deepEqual([data.rumus, data.keterangan, "nilaiPrestasi" in data], [null, null, false]);
      assert.doesNotMatch(JSON.stringify(data), /Biologi|Bonus|Rentang|p_nilai|pMapel/);
    }
  });

  test("admin: popover lengkap dengan nilai per pilihan", async () => {
    const data = await muat("admin", "v4");
    assert.match(data.keterangan!.join("\n"), /Rentang: 86,00[\s\S]*Biologi 96 \(nilai akhir 88,00\)[\s\S]*Bonus prestasi: \+0,75/);
    assert.equal("nilaiPrestasi" in data, false);
    assert.equal((await muat("admin", "v2")).nilaiPrestasi, 65);
  });
});
