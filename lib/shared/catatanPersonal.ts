/**
 * Catatan personal hasil Assessment (PRD 7.4.3): data masukan, prompt, pemeriksa aturan isi, dan
 * templat cadangan. Modul murni; panggilan AI ada di lib/ai/generateNote.ts.
 * Jalur SNBT tidak punya nilai maupun label peluang, dan tidak boleh memakai kata "peluang".
 */

import type { SumberNilaiPendukung } from "@/lib/assessment/calculatePeluang";
import { rapikanCatatan } from "@/lib/shared/catatanAssessment";

export interface PilihanCatatan {
  jurusan: string;
  ptn: string;
  keketatanLabel: string | null;
  peluangLabel?: string;
}

export interface DataCatatan {
  jalur: "snbp" | "snbt";
  rataRataRapor?: number;
  /** Nilai Akhir pilihan pertama (angka yang tampil di layar). */
  nilaiAkhir?: number;
  nilaiAkhirLabel?: string;
  /** Sumber nilai mapel pendukung pilihan pertama. */
  pSumber?: SumberNilaiPendukung;
  /** Kategori saja; jenis prestasi (teks bebas) tidak pernah diteruskan (BR-30). */
  prestasi?: { tingkat: string; juara: string } | null;
  pilihan: PilihanCatatan[];
}

export const angkaCatatan = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const KATA_KECIL = new Set(["dan", "di", "untuk"]);
const SINGKATAN = new Set(["IPA", "IPS", "IPC", "PAUD", "PGSD", "PGPAUD", "PG"]);
const SINGKATAN_PTN = new Set(["UI", "UIN", "IAIN", "ITB", "ITS", "IPB", "UPI", "UPN", "UGM", "UB", "UNS"]);
const judul = (teks: string, singkatan = SINGKATAN) =>
  teks
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\p{L}+(?:['’]\p{L}+)*/gu, (kata, posisi) => {
      const kecil = kata.toLowerCase();
      if (posisi > 0 && KATA_KECIL.has(kecil)) return kecil;
      return singkatan.has(kata.toUpperCase()) ? kata.toUpperCase() : kecil[0].toUpperCase() + kecil.slice(1);
    });

/** Nama prodi atau fakultas utuh dalam Title Case; hanya kelompok di ujung yang dipindah ke dalam kurung. */
function namaProdi(jurusan: string): string {
  const kelompok = /^(.*\S)\s*,\s*(IPA|IPS|IPC|SAINTEK|SOSHUM|CAMPURAN)\s*$/i.exec(jurusan);
  return kelompok ? `${judul(kelompok[1])} (${judul(kelompok[2])})` : judul(jurusan);
}

const PTN_PENDEK: Record<string, string> = {
  "UNIVERSITAS INDONESIA": "UI",
  "INSTITUT TEKNOLOGI BANDUNG": "ITB",
  "UNIVERSITAS GADJAH MADA": "UGM",
  "INSTITUT TEKNOLOGI SEPULUH NOPEMBER": "ITS",
  "INSTITUT PERTANIAN BOGOR": "IPB",
  "IPB UNIVERSITY": "IPB",
  "UNIVERSITAS BRAWIJAYA": "UB",
  "UNIVERSITAS DIPONEGORO": "Undip",
  UNDIP: "Undip",
  "UNIVERSITAS PADJADJARAN": "Unpad",
  UNPAD: "Unpad",
  "UNIVERSITAS AIRLANGGA": "Unair",
  UNAIR: "Unair",
  "UNIVERSITAS SEBELAS MARET": "UNS",
  "UNIVERSITAS HASANUDDIN": "Unhas",
  UNHAS: "Unhas",
  "UNIVERSITAS NEGERI SEMARANG": "Unnes",
  UNNES: "Unnes",
  "UNIVERSITAS NEGERI YOGYAKARTA": "UNY",
  "UNIVERSITAS PENDIDIKAN INDONESIA": "UPI",
};

/** Singkatan PTN bila dikenal; selain itu namanya apa adanya (Title Case bila kapital semua). */
function namaPtn(ptn: string): string {
  const nama = ptn.replace(/\s+/g, " ").trim();
  const pendek = PTN_PENDEK[nama.toUpperCase()];
  if (pendek) return pendek;
  if (nama !== nama.toUpperCase() || /^\S{1,5}$/.test(nama)) return nama;
  return judul(nama, SINGKATAN_PTN);
}

/** Sebutan satu pilihan di catatan: "{nama} di {PTN}". */
export function namaPilihan(jurusan: string, ptn: string): string {
  return ptn.trim() ? `${namaProdi(jurusan)} di ${namaPtn(ptn)}` : namaProdi(jurusan);
}

/** Semua bentuk nama dari data, terpanjang dulu, supaya bisa dikecualikan dari aturan isi dan tanda baca. */
const namaDariData = (data: DataCatatan) =>
  data.pilihan.flatMap((p) => [namaPilihan(p.jurusan, p.ptn), namaProdi(p.jurusan)]).sort((a, b) => b.length - a.length);

const tingkatTeks = (t: string) => (t === "kabupaten_kota" ? "kabupaten atau kota" : t);

/** Butuh nada semangat dan alternatif: ada Peluang Kecil (SNBP) atau pilihan pertama ketat (SNBT). */
export function perluAlternatif(data: DataCatatan): boolean {
  return data.jalur === "snbp"
    ? data.pilihan.some((p) => p.peluangLabel === "Peluang Kecil")
    : (data.pilihan[0]?.keketatanLabel?.endsWith("Ketat") ?? false);
}

/** Ditulis kode, bukan AI, supaya penjelasan selisih nilai selalu sama dan tidak membuka rumus. */
export const KALIMAT_PENDUKUNG = {
  sedikit:
    "Angka ini sedikit di bawah rata-rata rapormu karena nilai mata pelajaran pendukung yang kamu isi lebih rendah dari rapormu, dan itu masih bisa kamu perkuat.",
  jauh: "Angka ini lebih rendah dari rata-rata rapormu karena nilai mata pelajaran pendukung yang kamu isi lebih rendah dari rapormu, dan bagian itu layak kamu perkuat lebih dulu.",
};

/**
 * Kalimat yang harus disisipkan, atau null. Berlaku bila nilai pendukung diisi siswa dan Nilai
 * Akhir di bawah rata-rata rapor 0,5 poin atau lebih; mulai 3 poin memakai varian `jauh`.
 */
function kalimatPenjelasan(data: DataCatatan): string | null {
  const { jalur, pSumber, rataRataRapor, nilaiAkhir } = data;
  if (jalur !== "snbp" || !pSumber || pSumber === "asumsi_sama_dengan_rapor") return null;
  if (rataRataRapor === undefined || nilaiAkhir === undefined) return null;
  const selisih = Math.round((rataRataRapor - nilaiAkhir) * 100); // perseratus: hindari galat desimal
  if (selisih < 50) return null;
  return selisih < 300 ? KALIMAT_PENDUKUNG.sedikit : KALIMAT_PENDUKUNG.jauh;
}

/** Sisipkan kalimat tetap di paragraf 2, tepat sesudah kalimat yang menyebut Nilai Akhir. */
export function sisipkanPenjelasan(teks: string, data: DataCatatan): string {
  const tetap = kalimatPenjelasan(data);
  if (!tetap || teks.includes(tetap)) return teks;
  const paragraf = teks.split(/\n\s*\n/);
  const kalimat = (paragraf[1] ?? "").split(/(?<=[.!?])\s+/);
  const posisi = kalimat.findIndex((k) => k.includes(angkaCatatan(data.nilaiAkhir ?? 0)));
  if (posisi < 0) return teks; // periksaCatatan menolaknya, lalu templat dipakai
  kalimat.splice(posisi + 1, 0, tetap);
  paragraf[1] = kalimat.join(" ");
  return paragraf.join("\n\n");
}

export const FRASA_TERLARANG: RegExp[] = [
  /\bpasti\b/i, /dijamin|jaminan/i, /aman banget/i, /\bgagal\b/i, /\bsaingan|pesaing/i,
  /(tidak|nggak|gak) ikut/i, /buruan|segera daftar|terlambat|terbatas|hari terakhir|sisa (kursi|tempat)/i,
  /kuota|diskon|promo|testimoni|alumni|terbukti|ribuan/i, /orang ?tua|keluarga|miskin|biaya|mahal/i,
  /siswa lain|orang lain|teman(-teman)?mu/i, /rentang|bonus|rumus|bobot|komponen|mapel pendukung/i,
];
const TERLARANG_SNBT = /peluang|lolos|passing\s*grade|skor\s+(aman|minimum)/i;

const DAFTAR = /^\s*(\d+[.)]|[-–—•*+])\s/m;
const TANDA_TERLARANG: [string, RegExp][] = [
  ["titik dua", /:/],
  ["titik koma", /;/],
  ["elipsis", /…|\.{2,}/],
  ["garis miring", /[/\\]/],
  ["tanda pisah", /[—–]|\s-+\s/],
  ["kurung", /[()[\]{}]/],
  ["tanda kutip", /["“”«»‘]|(^|\s)['’]/],
  ["panah atau simbol", /[→←⇒<>=&+|~]/],
  ["markdown", /[*#_`]/],
  ["emoji", /\p{Extended_Pictographic}/u],
];

/**
 * Perbaikan sepele jawaban AI: buang markdown, ganti tanda pisah jadi koma. Nama pilihan tidak
 * disentuh. Jawaban berbentuk daftar dibiarkan supaya ditolak periksaCatatan.
 */
export function perbaikiCatatan(teks: string, data: DataCatatan): string {
  if (DAFTAR.test(teks)) return teks.trim();
  const tanpaMarkdown = teks.replace(/^\s*#{1,6}\s+/gm, "").replace(/\*+|`+|(?<!\p{L})_+|_+(?!\p{L})/gu, "");
  return rapikanCatatan(tanpaMarkdown, namaDariData(data));
}

/** Daftar pelanggaran aturan isi; kosong = layak disimpan. */
export function periksaCatatan(teks: string, data: DataCatatan): string[] {
  const salah: string[] = [];
  const paragraf = teks.split(/\n\s*\n/).filter((p) => p.trim());
  if (paragraf.length !== 3) salah.push("bukan 3 paragraf");
  const kata = teks.split(/\s+/).filter(Boolean).length;
  const tetap = kalimatPenjelasan(data);
  const kataSisipan = tetap ? tetap.split(" ").length : 0;
  if (kata - kataSisipan < 120 || kata > (tetap ? 195 : 180)) salah.push(`jumlah kata ${kata}`);
  if (tetap && !(paragraf[1] ?? "").includes(tetap)) salah.push("tanpa kalimat penjelasan nilai");
  if (DAFTAR.test(teks)) salah.push("memakai daftar");

  // Nama prodi dikeluarkan dulu supaya "Ilmu Keluarga" atau "Bisnis dan Biaya" tidak dianggap pelanggaran.
  const tanpaProdi = namaDariData(data).reduce((t, nama) => t.split(nama).join(" "), teks);
  const tulisan = tetap ? tanpaProdi.replace(tetap, " ") : tanpaProdi;
  if (/mata pelajaran pendukung/i.test(tulisan)) salah.push("menjelaskan selisih nilai sendiri");
  for (const [nama, pola] of TANDA_TERLARANG) if (pola.test(tanpaProdi)) salah.push(`tanda baca terlarang ${nama}`);
  for (const pola of FRASA_TERLARANG) if (pola.test(tanpaProdi)) salah.push(`frasa terlarang ${pola.source}`);
  if (data.jalur === "snbt" && TERLARANG_SNBT.test(tanpaProdi)) salah.push("kata terlarang SNBT");

  const boleh = [data.nilaiAkhir, data.rataRataRapor].flatMap((n) => (n === undefined ? [] : [angkaCatatan(n)]));
  for (const angka of tanpaProdi.match(/\d+(?:[.,]\d+)*/g) ?? []) {
    if (!boleh.includes(angka)) salah.push(`angka ${angka}`);
  }
  if (data.nilaiAkhir !== undefined && !teks.includes(angkaCatatan(data.nilaiAkhir))) salah.push("tanpa Nilai Akhir");

  const ajakan = tanpaProdi.split(/(?<=[.!?])\s+/).filter((k) => /\bkelas\b/i.test(k));
  if (ajakan.length !== 1 || !/\bkelas\b/i.test(paragraf[2] ?? "")) salah.push("ajakan kelas harus tepat satu, di akhir");
  const latihan = tanpaProdi.search(/latihan gratis/i);
  if (latihan < 0 || latihan > tanpaProdi.search(/\bkelas\b/i)) salah.push("latihan gratis harus disebut sebelum kelas");

  if ((teks.match(/!/g)?.length ?? 0) > 1) salah.push("tanda seru berlebihan");
  if (perluAlternatif(data) && !(/cadangan|jalur lain/i.test(teks) && /semangat/i.test(teks))) {
    salah.push("tanpa alternatif atau semangat");
  }
  return salah;
}

/** Pemilih variasi: hasil sama untuk data sama (bukan acak). */
function pilihVariasi<T>(data: DataCatatan, variasi: T[], geser: number): T {
  let h = 0;
  for (const c of promptCatatan(data)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return variasi[Math.floor(h / geser) % variasi.length];
}

/** Pilihan berbeda (paling banyak `maks`), digabung dengan "dan". */
function sebutProdi(data: DataCatatan, maks: number): string {
  return [...new Set(data.pilihan.map((p) => namaPilihan(p.jurusan, p.ptn)))].slice(0, maks).join(" dan ");
}

function paragrafApresiasi(data: DataCatatan, maks: number): string {
  const prodi = sebutProdi(data, maks);
  if (data.jalur === "snbt") {
    return pilihVariasi(
      data,
      [
        `Kamu sudah mengambil langkah yang penting, yaitu melihat seberapa ramai prodi incaranmu sebelum benar-benar mendaftar. Banyak keputusan jadi lebih tenang kalau dimulai dari gambaran yang jujur seperti ini. Pilihanmu di ${prodi} memberi arah yang jelas untuk persiapanmu, jadi belajarmu bisa lebih terarah mulai sekarang.`,
        `Bagus sekali kamu mau mengecek tingkat persaingan lebih dulu, bukan sekadar menebak. Kebiasaan mencari tahu seperti ini akan banyak membantumu saat menyusun pilihan nanti. Dengan memilih ${prodi}, kamu sudah punya tujuan yang jelas, dan persiapanmu bisa disusun dari sana sedikit demi sedikit.`,
        `Kamu sudah mulai memikirkan pilihanmu dengan serius, dan itu awal yang baik. Melihat gambaran persaingan sejak sekarang memberimu ruang untuk bersiap dengan lebih tenang. Ketertarikanmu pada ${prodi} bisa jadi pegangan saat menentukan materi mana yang perlu kamu dahulukan dalam belajar.`,
      ],
      1,
    );
  }
  const rapor = data.rataRataRapor === undefined ? "" : ` Rata-rata rapor ${angkaCatatan(data.rataRataRapor)} adalah bekal nyata yang sudah kamu kumpulkan dari semester ke semester.`;
  const prestasi = !data.prestasi
    ? ""
    : data.prestasi.juara === "partisipasi"
      ? ` Kamu juga sudah berani ikut ajang tingkat ${tingkatTeks(data.prestasi.tingkat)}, dan pengalaman itu berharga.`
      : ` Prestasi yang kamu raih di tingkat ${tingkatTeks(data.prestasi.tingkat)} juga patut kamu hargai.`;
  const [awal, akhir] = pilihVariasi(
    data,
    [
      ["Kamu sudah mengambil langkah yang penting, yaitu melihat posisimu dengan jujur sebelum mendaftar.", `Pilihanmu di ${prodi} memberi arah yang jelas untuk persiapan berikutnya.`],
      ["Bagus sekali kamu mau mengecek posisimu lebih dulu, bukan sekadar menebak.", `Dengan memilih ${prodi}, kamu sudah punya tujuan yang bisa dipersiapkan mulai sekarang.`],
      ["Kamu sudah mulai memikirkan pilihanmu dengan serius, dan itu awal yang baik.", `Ketertarikanmu pada ${prodi} bisa jadi pegangan saat menyusun persiapan selanjutnya.`],
    ],
    1,
  );
  return `${awal}${rapor}${prestasi} ${akhir}`;
}

function maknaLabel(label: string | null | undefined): string {
  if (!label) return "Jadi, pakai dulu hasil ini sebagai titik awal untuk mencari tahu lebih banyak.";
  if (label.endsWith("Ketat")) return "Label itu menandakan peminatnya ramai dibanding daya tampung, bukan ukuran kemampuanmu.";
  if (label.endsWith("Longgar")) return "Label itu menandakan persaingannya relatif lebih lapang, tetapi persiapanmu tetap berarti.";
  return "Label itu menandakan persaingannya ada di tengah, jadi persiapan yang rapi bisa sangat membantu.";
}

function paragrafPosisi(data: DataCatatan): string {
  const [utama, kedua] = data.pilihan;
  const alternatif =
    "Tetap semangat, karena ini bukan vonis. Yang bisa kamu garap sekarang adalah menyiapkan prodi cadangan yang persaingannya lebih longgar dan mengenali jalur lain yang terbuka untukmu.";
  if (data.jalur === "snbt") {
    const posisi = utama?.keketatanLabel
      ? `Dilihat dari peminat dan daya tampung, pilihan pertamamu tergolong ${utama.keketatanLabel}.`
      : "Data persaingan untuk pilihan pertamamu belum tersedia, jadi belum bisa dibandingkan.";
    const saran = perluAlternatif(data)
      ? alternatif
      : "Meski begitu, jangan lengah, sebab persiapan ujianmu tetap yang menentukan. Sisihkan waktu rutin untuk materi yang paling sering kamu lewati.";
    return `${posisi} ${maknaLabel(utama?.keketatanLabel)} ${saran}`;
  }
  const golongan = data.nilaiAkhirLabel ? ` dan tergolong ${data.nilaiAkhirLabel}` : "";
  const posisi = `Nilai Akhir kamu ${angkaCatatan(data.nilaiAkhir ?? 0)}${golongan}. Untuk saat ini, pilihan pertama masuk ${utama?.peluangLabel}.${kedua ? ` Pilihan kedua masuk ${kedua.peluangLabel}.` : ""}`;
  const saran = perluAlternatif(data)
    ? alternatif
    : utama?.peluangLabel === "Peluang Besar"
      ? "Modalmu sedang bagus, tapi ini masih perkiraan, jadi jangan kendur dulu. Yang bisa kamu garap adalah mengenal prodinya lebih dalam dan tetap menyiapkan rencana cadangan."
      : "Jalannya masih terbuka. Yang bisa kamu garap adalah mengenal prodinya lebih dalam, menyiapkan satu prodi cadangan, dan mulai menyicil persiapan ujian supaya kamu punya lebih dari satu jalan.";
  return `${posisi} ${saran}`;
}

/** Belum ada data subtes atau masalah umum per prodi, jadi ajakan dikaitkan ke pilihan pertama dan kondisinya. */
function paragrafLangkah(data: DataCatatan, sebutNama: boolean): string {
  const prodi = sebutNama && data.pilihan[0] ? namaPilihan(data.pilihan[0].jurusan, data.pilihan[0].ptn) : "pilihan pertamamu";
  const bingung = perluAlternatif(data);
  const mentor = "kelas bersama mentor Dimentoring bisa jadi pilihan untuk menemanimu.";
  return pilihVariasi(
    data,
    [
      `Minggu ini, coba tiga langkah kecil. Pertama tulis alasanmu memilih ${prodi}, lalu baca daftar mata kuliahnya, dan terakhir kerjakan satu latihan gratis untuk mencari materi yang masih goyah. Catat hasilnya supaya kamu tahu harus mulai dari mana. ${bingung ? "Kalau kamu masih bingung menentukan prodi cadangan," : "Kalau sesudah itu masih ada materi yang terasa berat,"} ${mentor}`,
      `Untuk minggu ini, ada tiga hal ringan yang bisa kamu lakukan. Pertama cari tahu apa saja yang dipelajari di ${prodi}, lalu kerjakan satu latihan gratis tanpa terburu-buru, dan terakhir tandai soal yang membuatmu ragu. Dari situ kamu bisa menyusun jadwal belajar sederhana. ${bingung ? "Kalau kamu ingin teman diskusi soal prodi cadangan," : "Kalau kamu ingin dibantu menyusun persiapanmu,"} ${mentor}`,
      `Coba mulai dari dua langkah minggu ini. Pertama kerjakan satu latihan gratis dan lihat bagian mana yang paling sering membuatmu berhenti lama, lalu sisihkan sedikit waktu untuk mengulang bagian itu sambil membaca gambaran kuliah ${prodi}. Langkah kecil yang rutin akan terasa hasilnya. ${bingung ? "Kalau prodi cadangan masih sulit kamu tentukan," : "Kalau bagian itu masih sulit kamu pecahkan sendiri,"} ${mentor}`,
    ],
    3,
  );
}

export function templatCatatan(data: DataCatatan): string {
  const susun = (maks: number, sebutNama: boolean) =>
    sisipkanPenjelasan([paragrafApresiasi(data, maks), paragrafPosisi(data), paragrafLangkah(data, sebutNama)].join("\n\n"), data);
  // Nama fakultas bisa sangat panjang: agar tetap dalam batas kata, pengulangan nama dipangkas dulu.
  const pendek = (t: string) => t.split(/\s+/).length <= (kalimatPenjelasan(data) ? 195 : 180);
  return [susun(2, true), susun(2, false)].find(pendek) ?? susun(1, false);
}

/** BR-30: hanya angka dan kategori anonim, tidak pernah nama/email/WA. */
export function promptCatatan(data: DataCatatan): string {
  return [
    `Jalur: ${data.jalur.toUpperCase()}`,
    data.rataRataRapor !== undefined && `Rata-rata rapor: ${angkaCatatan(data.rataRataRapor)}`,
    data.prestasi && `Prestasi: tingkat ${tingkatTeks(data.prestasi.tingkat)}, ${data.prestasi.juara.replace("_", " ke ")}`,
    data.nilaiAkhir !== undefined && `Nilai Akhir (pilihan pertama): ${angkaCatatan(data.nilaiAkhir)} (${data.nilaiAkhirLabel})`,
    ...data.pilihan.map((p, i) =>
      [`Pilihan ${i + 1}: ${namaPilihan(p.jurusan, p.ptn)}`, p.keketatanLabel && `Keketatan: ${p.keketatanLabel}`, p.peluangLabel && `Peluang: ${p.peluangLabel}`]
        .filter(Boolean)
        .join(". "),
    ),
    kalimatPenjelasan(data) !== null &&
      "Satu kalimat tentang Nilai Akhir yang di bawah rata-rata rapor akan disisipkan oleh sistem di paragraf 2. Jangan jelaskan selisih itu sendiri. Sebut Nilai Akhir di paragraf 2 dan tulis paling banyak 165 kata.",
  ]
    .filter(Boolean)
    .join("\n");
}
