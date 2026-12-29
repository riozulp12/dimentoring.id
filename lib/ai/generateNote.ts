import "server-only";
import { GoogleGenAI } from "@google/genai";
import { ringkasGalatAi } from "@/lib/ai/logGalatAi";
import {
  hanyaTerlaluPendek,
  hitungKata,
  periksaCatatan,
  perbaikiCatatan,
  promptCatatan,
  sisipkanNilai,
  templatCatatan,
  type DataCatatan,
} from "@/lib/shared/catatanPersonal";

/**
 * Generate section "Note" — PRD Bagian 7.4.3 accordion #4 (direvisi), BR-30.
 *
 * Dipanggil dari app/api/assessment/{snbp,snbt}/route.ts setelah Keketatan &
 * posisi bersaing selesai dihitung, SEBELUM response dikirim ke frontend. Hasilnya
 * disimpan ke assessments.note_ai supaya konsisten & tidak digenerate ulang
 * tiap halaman hasil dibuka.
 *
 * BR-30 (WAJIB, bukan opsional): prompt yang dikirim ke Gemini hanya berisi
 * data numerik/kategorikal anonim, TIDAK PERNAH nama/email/no. WA siswa.
 *
 * Terburuk 25 detik (BATAS_TOTAL_MS) untuk semua percobaan, karena tiap panggilan dipotong
 * sesuai sisa waktu. Caller WAJIB pastikan UI submit tetap punya indikator loading selama itu.
 */

const MODEL = "gemini-3.5-flash-lite";
const GENERATE_TIMEOUT_MS = 12000;
const RETRY_DELAY_MS = 900;
const BATAS_TOTAL_MS = 25000;
/** Di bawah sisa ini percobaan tambahan tidak dimulai. */
const SISA_MINIMUM_MS = 5000;

const TAMBAHAN_PENDEK =
  "Jawaban sebelumnya terlalu pendek. Tulis ulang tiga paragraf dengan panjang 140 sampai 170 kata, tetap mengikuti semua aturan.";

// Aturan isi ditegakkan dua kali: lewat prompt ini, lalu periksaCatatan. Jawaban AI yang melanggar
// dibuang dan diganti templat (lib/shared/catatanPersonal.ts) yang dijamin memenuhi aturan.
const SYSTEM_PROMPT = `Kamu menulis catatan untuk siswa SMA Indonesia di Dimentoring, platform bimbingan masuk PTN, berdasarkan hasil Assessment mereka.

BENTUK:
- Bahasa Indonesia santai-sopan, sapaan "kamu", hangat, tanpa jargon, tanpa salam.
- Target 140 sampai 170 kata. Jawaban di bawah 120 kata akan dibuang.
- Tepat 3 paragraf yang dipisah satu baris kosong. Paragraf 1 sekitar 3 kalimat, paragraf 2 sekitar 4 kalimat, paragraf 3 sekitar 4 kalimat. Tanpa daftar, tanpa format tebal.
- Jangan membuka dengan "Halo" atau "Hai", jangan memakai seruan "yuk".
- Sebut pilihan persis seperti di data, termasuk "di {PTN}" dan tanda di dalam namanya. Sebut paling banyak dua, digabung dengan "dan", tanpa koma di antaranya. Jangan menyebut nama pilihan yang tidak ada di data.

TANDA BACA (harus terbaca seperti tulisan manusia):
- Hanya titik, koma, dan tanda tanya. Tanda seru paling banyak satu.
- Dilarang: titik dua, titik koma, tanda pisah atau strip sebagai jeda, elipsis, garis miring, kurung untuk keterangan, tanda kutip, tanda panah, markdown, daftar berpoin atau bernomor, dan emoji. Hanya nama pilihan dari data yang boleh memuat tanda di dalamnya.
- Ganti titik dua dengan kata seperti "yaitu" atau "misalnya", atau susun ulang kalimatnya.
- Contoh BENAR: Minggu ini, pertama tulis alasanmu, lalu baca mata kuliahnya, dan terakhir kerjakan satu latihan gratis.
- Contoh SALAH: Langkah minggu ini: tulis alasanmu; baca mata kuliahnya - lalu latihan...

ISI JALUR SNBP:
- Paragraf 1: apresiasi spesifik dari rata-rata rapor dan prestasi bila ada, tanpa dilebih-lebihkan, lalu sebut SEMUA pilihan (satu atau dua) dengan nama dan PTN.
- Paragraf 2: sistem yang menulis kalimat Nilai Akhir di awal paragraf ini, jadi jangan tulis angka Nilai Akhir dan jangan menyebut Nilai Akhir. Tulis sisanya, yaitu posisi bersaing SETIAP pilihan, urut dari pilihan pertama, memakai frasa "posisi bersaing" dan label persis seperti di data dengan huruf awal kapital (Besar, Sedang, Tantangan, Kecil). Jangan menulis label lain dan jangan memakai kata itu berkapital untuk hal lain. Bila labelnya berbeda, jangan disimpulkan jadi satu. Jangan memakai kata "peluang". Posisi bersaing adalah perkiraan, bukan hasil seleksi. Bila data menyebut belum tersedia, katakan data keketatannya belum tersedia.
- Arti label: Tantangan berarti nilaimu bagus dan tidak menghalangi, tetapi prodinya menerima sedikit pendaftar, jadi sarankan memadukannya dengan satu pilihan yang lebih longgar. Kecil berarti ajak mempertimbangkan pilihan lain yang lebih longgar, pakai kata "semangat", tanpa nada putus asa. Sedang dan Besar bernada positif tetapi tetap disebut perkiraan. Untuk Tantangan dan Kecil wajib ada frasa "lebih longgar".

ISI JALUR SNBT (jangan memakai kata "peluang" atau "lolos", tanpa angka apa pun, jumlah ditulis dengan kata):
- Paragraf 1: apresiasi, jumlah pilihan, dan nama paling ketat serta paling longgar dari data.
- Paragraf 2: rangkum semua label sesuai hitungan, misalnya "dua pilihan sangat ketat, satu ketat, dan satu sedang". Jangan menyebut semuanya ketat bila tidak begitu. Bila ada yang lebih longgar, tunjuk sebagai pegangan dan sarankan prodi cadangan.

KEDUA JALUR:
- Jalur SNBT: bila ada pilihan yang ketat, pakai kata "semangat" dan sebut prodi cadangan atau jalur lain.
- Paragraf 3: 2 sampai 3 langkah konkret minggu ini dalam kalimat mengalir (sebut "latihan gratis"), lalu SATU ajakan lembut ke kelas bersama mentor Dimentoring dengan kata "bisa jadi pilihan" atau setara, bukan ajakan langsung. Kata "kelas" hanya muncul di satu kalimat itu.

DILARANG:
- Angka lain selain rata-rata rapor yang diberikan, ditulis persis seperti diberikan.
- Menyebut nilai per pilihan, rentang, bonus, bobot, komponen nilai, mapel pendukung, atau rumus.
- Menulis angka Nilai Akhir atau menjelaskan sendiri selisihnya dengan rata-rata rapor. Sistem yang menyisipkan keduanya.
- Klaim yang tidak bisa dibuktikan, misalnya "materi yang sering keluar" atau "terbukti".
- Kata "pasti", "aman", "dijamin", "gagal", "saingan", "terbatas", "kuota", "diskon", atau janji hasil.
- Menakut-nakuti, membandingkan dengan orang lain, menyebut orang tua, keluarga, ekonomi, atau fisik, kelangkaan atau batas waktu, testimoni.`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface OpsiCatatan {
  /** Pengganti panggilan Gemini (tes). */
  panggil?: (isi: string, batasMs: number) => Promise<string>;
  sekarang?: () => number;
  jeda?: (ms: number) => Promise<void>;
}

function pemanggilGemini(apiKey: string): NonNullable<OpsiCatatan["panggil"]> {
  const ai = new GoogleGenAI({ apiKey });
  return async (isi, batasMs) => {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: isi,
      config: { systemInstruction: SYSTEM_PROMPT, abortSignal: AbortSignal.timeout(batasMs) },
    });
    return response.text?.trim() ?? "";
  };
}

export async function generateAssessmentNote(data: DataCatatan, opsi: OpsiCatatan = {}): Promise<string> {
  const { sekarang = Date.now, jeda = sleep } = opsi;
  const apiKey = process.env.GEMINI_API_KEY;
  let percobaan = 0;

  // Satu baris per catatan, tanpa isi catatan dan tanpa data siswa.
  const selesai = (hasil: "ai" | "templat", teks: string, alasan?: string) => {
    console.info(
      `[generateAssessmentNote] hasil=${hasil} jalur=${data.jalur} pilihan=${data.pilihan.length} kata=${hitungKata(teks)} percobaan=${percobaan}${alasan ? ` alasan=${alasan}` : ""}`,
    );
    return teks;
  };
  const templat = (alasan: string) => selesai("templat", templatCatatan(data), alasan);

  const panggil = opsi.panggil ?? (apiKey ? pemanggilGemini(apiKey) : null);
  if (!panggil) {
    console.error("[generateAssessmentNote] GEMINI_API_KEY belum diset di .env.local.");
    return templat("tanpa kunci");
  }

  const tenggat = sekarang() + BATAS_TOTAL_MS;
  let tambahan = "";
  let galatDiulang = false;
  let pendekDiulang = false;
  let alasan = "waktu habis";

  while (percobaan === 0 || tenggat - sekarang() >= SISA_MINIMUM_MS) {
    percobaan++;
    try {
      const jawaban = await panggil(promptCatatan(data) + tambahan, Math.min(GENERATE_TIMEOUT_MS, tenggat - sekarang()));
      // Penyaring pasca-proses: perbaiki yang sepele (markdown, tanda pisah), lalu periksa aturan isi.
      const teks = sisipkanNilai(perbaikiCatatan(jawaban, data), data);
      const salah = teks ? periksaCatatan(teks, data) : ["jawaban kosong"];
      if (!salah.length) return selesai("ai", teks);
      alasan = salah.join("; ");
      console.warn(`[generateAssessmentNote] jawaban AI ditolak percobaan=${percobaan} alasan=${alasan}`);
      if (pendekDiulang || !hanyaTerlaluPendek(salah)) break;
      pendekDiulang = true;
      tambahan = `\n\n${TAMBAHAN_PENDEK}`;
    } catch (error) {
      // Kegagalan didominasi AbortError (timeout) dan ApiError 503: satu kali ulang setelah jeda.
      alasan = "galat AI";
      console.error(`[generateAssessmentNote] panggilan AI gagal percobaan=${percobaan} ${ringkasGalatAi(error, apiKey)}`);
      if (galatDiulang) break;
      galatDiulang = true;
      await jeda(RETRY_DELAY_MS);
    }
  }

  return templat(alasan);
}
