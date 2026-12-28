import "server-only";
import { GoogleGenAI } from "@google/genai";
import { periksaCatatan, perbaikiCatatan, promptCatatan, sisipkanPenjelasan, templatCatatan, type DataCatatan } from "@/lib/shared/catatanPersonal";

/**
 * Generate section "Note" — PRD Bagian 7.4.3 accordion #4 (direvisi), BR-30.
 *
 * Dipanggil dari app/api/assessment/{snbp,snbt}/route.ts setelah Keketatan &
 * Peluang selesai dihitung, SEBELUM response dikirim ke frontend. Hasilnya
 * disimpan ke assessments.note_ai supaya konsisten & tidak digenerate ulang
 * tiap halaman hasil dibuka.
 *
 * BR-30 (WAJIB, bukan opsional): prompt yang dikirim ke Gemini hanya berisi
 * data numerik/kategorikal anonim, TIDAK PERNAH nama/email/no. WA siswa.
 *
 * Worst-case ~25 detik (12s timeout + ~1s jeda + 12s timeout retry) kalau
 * kedua percobaan sama-sama timeout — caller (app/api/assessment/snbp)
 * WAJIB pastikan UI submit tetap ada loading indicator yang jelas selama
 * itu, jangan sampai terasa nge-hang.
 */

const MODEL = "gemini-3.5-flash-lite";
const GENERATE_TIMEOUT_MS = 12000;
const RETRY_DELAY_MS = 900;

// Aturan isi ditegakkan dua kali: lewat prompt ini, lalu periksaCatatan. Jawaban AI yang melanggar
// dibuang dan diganti templat (lib/shared/catatanPersonal.ts) yang dijamin memenuhi aturan.
const SYSTEM_PROMPT = `Kamu menulis catatan untuk siswa SMA Indonesia di Dimentoring, platform bimbingan masuk PTN, berdasarkan hasil Assessment mereka.

BENTUK:
- Bahasa Indonesia santai-sopan, sapaan "kamu", hangat, tanpa jargon, tanpa salam.
- 120 sampai 180 kata, tepat 3 paragraf pendek yang dipisah satu baris kosong. Tanpa daftar, tanpa format tebal.
- Sebut pilihan persis seperti di data, termasuk "di {PTN}" dan tanda di dalam namanya. Sebut paling banyak dua, digabung dengan "dan", tanpa koma di antaranya.

TANDA BACA (harus terbaca seperti tulisan manusia):
- Hanya titik, koma, dan tanda tanya. Tanda seru paling banyak satu.
- Dilarang: titik dua, titik koma, tanda pisah atau strip sebagai jeda, elipsis, garis miring, kurung untuk keterangan, tanda kutip, tanda panah, markdown, daftar berpoin atau bernomor, dan emoji. Hanya nama pilihan dari data yang boleh memuat tanda di dalamnya.
- Ganti titik dua dengan kata seperti "yaitu" atau "misalnya", atau susun ulang kalimatnya.
- Contoh BENAR: Minggu ini, pertama tulis alasanmu, lalu baca mata kuliahnya, dan terakhir kerjakan satu latihan gratis.
- Contoh SALAH: Langkah minggu ini: tulis alasanmu; baca mata kuliahnya - lalu latihan...

ISI:
- Paragraf 1: apresiasi spesifik dari data (rata-rata rapor, prestasi bila ada, pilihan prodi), tanpa dilebih-lebihkan.
- Paragraf 2: pembacaan jujur memakai Nilai Akhir dan label peluang, dibingkai sebagai hal yang bisa digarap. Peluang Kecil: semangat yang realistis plus alternatif (prodi cadangan, jalur lain). Peluang Besar: ingatkan jangan lengah. Untuk jalur SNBT hanya bahas tingkat persaingan; jangan memakai kata "peluang" atau "lolos".
- Bila ada Peluang Kecil atau pilihan SNBT yang ketat, pakai kata "semangat" dan sebut prodi cadangan atau jalur lain.
- Paragraf 3: 2 sampai 3 langkah konkret minggu ini dalam kalimat mengalir (sebut "latihan gratis"), lalu SATU ajakan lembut ke kelas bersama mentor Dimentoring sebagai pilihan. Kata "kelas" hanya muncul di satu kalimat itu.

DILARANG:
- Angka lain selain Nilai Akhir dan rata-rata rapor yang diberikan, ditulis persis seperti diberikan.
- Menyebut nilai per pilihan, rentang, bonus, bobot, komponen nilai, mapel pendukung, atau rumus.
- Menjelaskan sendiri mengapa Nilai Akhir berbeda dari rata-rata rapor. Bila perlu, sistem yang menyisipkan penjelasannya.
- Kata "pasti", "dijamin", "gagal", "saingan", "terbatas", "kuota", "diskon", atau janji hasil.
- Menakut-nakuti, membandingkan dengan orang lain, menyebut orang tua, keluarga, ekonomi, atau fisik, kelangkaan atau batas waktu, testimoni.`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGemini(ai: GoogleGenAI, data: DataCatatan): Promise<string | null> {
  const response = await ai.models.generateContent({
    model: MODEL,
    contents: promptCatatan(data),
    config: {
      systemInstruction: SYSTEM_PROMPT,
      abortSignal: AbortSignal.timeout(GENERATE_TIMEOUT_MS),
    },
  });

  // Penyaring pasca-proses: perbaiki yang sepele (markdown, tanda pisah), lalu periksa aturan isi.
  const text = sisipkanPenjelasan(perbaikiCatatan(response.text?.trim() ?? "", data), data);
  if (!text) return null;
  const salah = periksaCatatan(text, data);
  if (salah.length) console.warn("[generateAssessmentNote] jawaban AI ditolak, pakai templat:", salah.join("; "));
  return salah.length ? null : text;
}

export async function generateAssessmentNote(data: DataCatatan): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("[generateAssessmentNote] GEMINI_API_KEY belum diset di .env.local.");
    return templatCatatan(data);
  }

  const ai = new GoogleGenAI({ apiKey });

  // Ditemukan lewat testing (Agustus 2026): kegagalan didominasi AbortError
  // (timeout kena batas sebelum Gemini sempat jawab) dan ApiError 503
  // UNAVAILABLE (model lagi overload di sisi Google) — bukan rate limit/quota.
  // SATU retry setelah jeda singkat cukup buat model yang overload sempat
  // pulih, tanpa bikin percobaan berkali-kali yang justru menambah beban.
  try {
    const text = await callGemini(ai, data);
    if (text) return text;
  } catch (error) {
    console.error("[generateAssessmentNote] Percobaan pertama gagal, retry sekali setelah jeda:", error);
    await sleep(RETRY_DELAY_MS);
    try {
      const text = await callGemini(ai, data);
      if (text) return text;
    } catch (retryError) {
      console.error("[generateAssessmentNote] Percobaan retry juga gagal:", retryError);
    }
  }

  return templatCatatan(data);
}
