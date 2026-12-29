/**
 * Catatan personal hasil Assessment (PRD 7.4.3): data masukan, prompt, pemeriksa aturan isi, dan
 * templat cadangan. Modul murni; panggilan AI ada di lib/ai/generateNote.ts.
 * Jalur SNBP memakai label posisi bersaing; SNBT tidak punya nilai maupun label. Keduanya tanpa kata "peluang".
 */

import type { SumberNilaiPendukung } from "@/lib/assessment/calculatePeluang";
import { LABEL_POSISI, type Posisi } from "@/lib/assessment/posisiBersaing";
import { URUTAN_TINGKAT } from "@/lib/shared/saranJurusan";
import { rapikanCatatan } from "@/lib/shared/catatanAssessment";

export interface PilihanCatatan {
  jurusan: string;
  ptn: string;
  keketatanLabel: string | null;
  /** Skor keketatan (kecil = lebih ketat); hanya untuk memilih di antara label yang sama. */
  keketatanSkor?: number | null;
  /** SNBP: sama dengan label di kartu; null = data keketatan tidak ada. */
  posisi?: Posisi | null;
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
    // Isi kurung (mis. FMIPA-IPA) dipertahankan persis seperti di data.
    .replace(/\([^)]*\)|\p{L}+(?:['’]\p{L}+)*/gu, (kata, posisi) => {
      if (kata.startsWith("(")) return kata;
      const kecil = kata.toLowerCase();
      if (posisi > 0 && KATA_KECIL.has(kecil)) return kecil;
      return singkatan.has(kata.toUpperCase()) ? kata.toUpperCase() : kecil[0].toUpperCase() + kecil.slice(1);
    });

/** Nama prodi atau fakultas utuh dalam Title Case; hanya kelompok di ujung yang dipindah ke dalam kurung. Isi kurung asli tidak diubah. */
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

const adaPosisi = (data: DataCatatan, posisi: Posisi) => data.pilihan.some((p) => p.posisi === posisi);

/** Butuh alternatif: posisi Kecil atau Tantangan (SNBP), atau pilihan ketat (SNBT). */
export function perluAlternatif(data: DataCatatan): boolean {
  return data.jalur === "snbp"
    ? adaPosisi(data, "KECIL") || adaPosisi(data, "TANTANGAN")
    : data.pilihan.some((p) => p.keketatanLabel?.endsWith("Ketat"));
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

const angkaBoleh = (data: DataCatatan) =>
  [data.nilaiAkhir, data.rataRataRapor].flatMap((n) => (n === undefined ? [] : [angkaCatatan(n)]));
const ANGKA = /\d+(?:[.,]\d+)*/g;

/** Kalimat Nilai Akhir buatan AI dibuang, kecuali memuat pelanggaran yang harus tetap ditolak. */
function bolehDibuang(kalimat: string, data: DataCatatan): boolean {
  if (!/nilai\s+akhir/i.test(kalimat) || /rumus|bobot|komponen/i.test(kalimat)) return false;
  const tanpaNama = namaDariData(data).reduce((t, nama) => t.split(nama).join(" "), kalimat);
  return (tanpaNama.match(ANGKA) ?? []).every((angka) => angkaBoleh(data).includes(angka));
}

/**
 * SNBP: kalimat Nilai Akhir (dan penjelasan selisih bila perlu) ditulis kode di awal paragraf 2,
 * menggantikan kalimat AI yang menyebut Nilai Akhir. SNBT dan jawaban berbentuk daftar tidak diubah.
 */
export function sisipkanNilai(teks: string, data: DataCatatan): string {
  if (data.jalur !== "snbp" || data.nilaiAkhir === undefined || DAFTAR.test(teks)) return teks;
  const paragraf = teks.split(/\n\s*\n/).filter((p) => p.trim());
  if (paragraf.length < 2) return teks;
  const tetap = kalimatPenjelasan(data);
  const bersih = paragraf.map((p) =>
    (tetap ? p.split(tetap).join("") : p)
      .trim()
      .split(/(?<=[.!?])\s+/)
      .filter((k) => k && !bolehDibuang(k, data))
      .join(" "),
  );
  const golongan = data.nilaiAkhirLabel ? ` dan tergolong ${data.nilaiAkhirLabel}` : "";
  const nilai = `Nilai Akhir kamu ${angkaCatatan(data.nilaiAkhir)}${golongan}.`;
  bersih[1] = [nilai, tetap, bersih[1]].filter(Boolean).join(" ");
  return bersih.filter(Boolean).join("\n\n");
}

export const FRASA_TERLARANG: RegExp[] = [
  /\bpasti\b/i, /dijamin|jaminan/i, /\baman\b/i, /\bgagal\b/i, /\bsaingan|pesaing/i,
  /(tidak|nggak|gak) ikut/i, /buruan|segera daftar|terlambat|terbatas|hari terakhir|sisa (kursi|tempat)/i,
  /kuota|diskon|promo|testimoni|alumni|terbukti|ribuan/i, /orang ?tua|keluarga|miskin|biaya|mahal/i,
  /siswa lain|orang lain|teman(-teman)?mu/i, /\b(halo|hai|yuk)\b/i, /sering (keluar|muncul)/i, /rentang|bonus|rumus|bobot|komponen|mapel pendukung/i,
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

export const BATAS_BAWAH_KATA = 105;
export const hitungKata = (teks: string) => teks.split(/\s+/).filter(Boolean).length;
const ALASAN_PENDEK = "terlalu pendek";

/** Satu-satunya pelanggaran adalah jumlah kata di bawah batas: layak dicoba ulang. */
export const hanyaTerlaluPendek = (salah: string[]) => salah.length === 1 && salah[0].startsWith(ALASAN_PENDEK);

/**
 * Label di catatan harus sama dengan label di kartu, urut pilihan. Label ditulis berkapital;
 * kalimat Nilai Akhir dilewati karena labelnya memakai kata yang sama.
 */
function periksaPosisi(teks: string, data: DataCatatan): string[] {
  const isi = teks
    .split(/(?<=[.!?])\s+/)
    .filter((k) => !/nilai\s+akhir/i.test(k))
    .join(" ");
  const disebut = [...new Set(isi.match(/\b(Besar|Sedang|Tantangan|Kecil)\b/g) ?? [])];
  const kartu = [...new Set(data.pilihan.flatMap((p) => (p.posisi ? [LABEL_POSISI[p.posisi]] : [])))];
  const salah: string[] = [];
  if (disebut.join() !== kartu.join() || (kartu.length > 0 && !/posisi bersaing/i.test(isi))) {
    salah.push("label posisi tidak sama dengan kartu");
  }
  if (/peluang/i.test(isi)) salah.push("memakai kata peluang");
  return salah;
}

/**
 * Catatan tersimpan dari sebelum posisi bersaing masih memakai "peluang" dan bisa bertentangan
 * dengan kartu: saat tampil diganti templat dari data yang sama. Data tersimpan tidak diubah.
 */
export function catatanTampil(tersimpan: string, data: DataCatatan): string {
  return data.jalur === "snbp" && /peluang/i.test(tersimpan) ? templatCatatan(data) : tersimpan;
}

/** Daftar pelanggaran aturan isi; kosong = layak disimpan. */
export function periksaCatatan(teks: string, data: DataCatatan): string[] {
  const salah: string[] = [];
  const paragraf = teks.split(/\n\s*\n/).filter((p) => p.trim());
  if (paragraf.length !== 3) salah.push("bukan 3 paragraf");
  const kata = hitungKata(teks);
  const tetap = kalimatPenjelasan(data);
  if (kata < BATAS_BAWAH_KATA) salah.push(`${ALASAN_PENDEK}, jumlah kata ${kata}`);
  if (kata > (tetap ? 195 : 180)) salah.push(`jumlah kata ${kata}`);
  if (tetap && !(paragraf[1] ?? "").includes(tetap)) salah.push("tanpa kalimat penjelasan nilai");
  if (DAFTAR.test(teks)) salah.push("memakai daftar");

  // Nama prodi dikeluarkan dulu supaya "Ilmu Keluarga" atau "Bisnis dan Biaya" tidak dianggap pelanggaran.
  const tanpaProdi = namaDariData(data).reduce((t, nama) => t.split(nama).join(" "), teks);
  const tulisan = tetap ? tanpaProdi.replace(tetap, " ") : tanpaProdi;
  if (/mata pelajaran pendukung/i.test(tulisan)) salah.push("menjelaskan selisih nilai sendiri");
  for (const [nama, pola] of TANDA_TERLARANG) if (pola.test(tanpaProdi)) salah.push(`tanda baca terlarang ${nama}`);
  for (const pola of FRASA_TERLARANG) if (pola.test(tanpaProdi)) salah.push(`frasa terlarang ${pola.source}`);
  if (data.jalur === "snbt" && TERLARANG_SNBT.test(tanpaProdi)) salah.push("kata terlarang SNBT");
  if (data.jalur === "snbp") salah.push(...periksaPosisi(tanpaProdi, data));

  const boleh = angkaBoleh(data);
  for (const angka of tanpaProdi.match(ANGKA) ?? []) {
    if (!boleh.includes(angka)) salah.push("angka tidak diizinkan"); // angkanya tidak ikut ke log
  }

  const ajakan = tanpaProdi.split(/(?<=[.!?])\s+/).filter((k) => /\bkelas\b/i.test(k));
  if (ajakan.length !== 1 || !/\bkelas\b/i.test(paragraf[2] ?? "")) salah.push("ajakan kelas harus tepat satu, di akhir");
  const latihan = tanpaProdi.search(/latihan gratis/i);
  if (latihan < 0 || latihan > tanpaProdi.search(/\bkelas\b/i)) salah.push("latihan gratis harus disebut sebelum kelas");

  if ((teks.match(/!/g)?.length ?? 0) > 1) salah.push("tanda seru berlebihan");
  if (data.jalur === "snbt" && perluAlternatif(data) && !(/cadangan|jalur lain/i.test(teks) && /semangat/i.test(teks))) {
    salah.push("tanpa alternatif atau semangat");
  }
  if (data.jalur === "snbp") {
    if (perluAlternatif(data) && !/lebih longgar/i.test(teks)) salah.push("tanpa pilihan yang lebih longgar");
    if (adaPosisi(data, "KECIL") && !/semangat/i.test(teks)) salah.push("tanpa semangat");
  }
  return salah;
}

/** Pemilih variasi: hasil sama untuk data sama (bukan acak). */
function pilihVariasi<T>(data: DataCatatan, variasi: T[], geser: number): T {
  let h = 0;
  for (const c of promptCatatan(data)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return variasi[Math.floor(h / geser) % variasi.length];
}

const KATA_BILANGAN = ["nol", "satu", "dua", "tiga", "empat"];
const bilangan = (n: number) => KATA_BILANGAN[n] ?? "beberapa";

/** Pilihan berbeda (paling banyak dua), digabung dengan "dan". Untuk SNBP. */
function sebutProdi(data: DataCatatan): string {
  return [...new Set(data.pilihan.map((p) => namaPilihan(p.jurusan, p.ptn)))].slice(0, 2).join(" dan ");
}

const peringkat = (label: string | null) => (URUTAN_TINGKAT as readonly string[]).indexOf(label ?? "");

/** Gambaran semua pilihan SNBT: paling ketat dan paling longgar dipilih dari data keketatan, bukan urutan. */
function ringkasSnbt(data: DataCatatan) {
  const berlabel = data.pilihan
    .filter((p) => peringkat(p.keketatanLabel) >= 0)
    .sort((a, b) => peringkat(a.keketatanLabel) - peringkat(b.keketatanLabel) || (a.keketatanSkor ?? 0) - (b.keketatanSkor ?? 0));
  const ketat = berlabel[0] ?? data.pilihan[0];
  const akhir = berlabel.at(-1);
  const longgar = akhir && akhir.keketatanLabel !== ketat.keketatanLabel ? akhir : null;
  const distribusi = URUTAN_TINGKAT.map((tingkat) => ({
    tingkat,
    jumlah: data.pilihan.filter((p) => p.keketatanLabel === tingkat).length,
  })).filter((d) => d.jumlah > 0);
  return { jumlah: data.pilihan.length, ketat, longgar, distribusi, tanpaData: data.pilihan.length - berlabel.length };
}

const gabungKalimat = (butir: string[]) =>
  butir.length < 3 ? butir.join(" dan ") : `${butir.slice(0, -1).join(", ")}, dan ${butir.at(-1)}`;

function paragrafApresiasi(data: DataCatatan): string {
  if (data.jalur === "snbt") {
    const { jumlah, ketat, longgar } = ringkasSnbt(data);
    const nama = namaPilihan(ketat.jurusan, ketat.ptn);
    const pilihan = longgar
      ? `Kamu menuliskan ${bilangan(jumlah)} pilihan, dengan ${nama} sebagai yang paling ketat dan ${namaPilihan(longgar.jurusan, longgar.ptn)} sebagai yang paling longgar.`
      : jumlah === 1
        ? `Kamu menuliskan satu pilihan, yaitu ${nama}.`
        : `Kamu menuliskan ${bilangan(jumlah)} pilihan, salah satunya ${nama}.`;
    const [awal, akhir] = pilihVariasi(
      data,
      [
        ["Kamu sudah mengambil langkah yang penting, yaitu melihat seberapa ramai prodi incaranmu sebelum benar-benar mendaftar.", "Gambaran yang jujur seperti ini membuat persiapanmu bisa lebih terarah mulai sekarang."],
        ["Bagus sekali kamu mau mengecek tingkat persaingan lebih dulu, bukan sekadar menebak.", "Dengan bekal itu, persiapanmu bisa disusun sedikit demi sedikit dari sekarang."],
        ["Kamu sudah mulai memikirkan pilihanmu dengan serius, dan itu awal yang baik.", "Dari sini kamu bisa menentukan materi mana yang perlu didahulukan dalam belajar."],
      ],
      1,
    );
    return `${awal} ${pilihan} ${akhir}`;
  }
  const prodi = sebutProdi(data);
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

function posisiSnbt(data: DataCatatan): string {
  const { jumlah, ketat, longgar, distribusi, tanpaData } = ringkasSnbt(data);
  if (!distribusi.length) {
    return `Data persaingan untuk pilihanmu belum tersedia, jadi belum bisa dibandingkan. ${maknaLabel(null)}`;
  }
  const label = distribusi[0].tingkat.toLowerCase();
  if (jumlah === 1) {
    return `Dilihat dari peminat dan daya tampung, pilihanmu tergolong ${distribusi[0].tingkat}. ${maknaLabel(distribusi[0].tingkat)}`;
  }
  if (distribusi.length === 1 && !tanpaData) {
    return `Dilihat dari peminat dan daya tampung, ${bilangan(jumlah)} pilihanmu sama-sama tergolong ${label}. ${maknaLabel(distribusi[0].tingkat)}`;
  }
  const butir = distribusi.map((d, i) => `${bilangan(d.jumlah)}${i === 0 ? " pilihan" : ""} ${d.tingkat.toLowerCase()}`);
  if (tanpaData) butir.push(`${bilangan(tanpaData)} belum ada datanya`);
  const pegangan = longgar
    ? `Pilihan yang paling longgar tadi bisa kamu jadikan pegangan${perluAlternatif(data) ? "" : ", sambil tetap menyiapkan prodi cadangan"}.`
    : maknaLabel(ketat.keketatanLabel);
  return `Dilihat dari peminat dan daya tampung, ada ${gabungKalimat(butir)}. ${pegangan}`;
}

function paragrafPosisi(data: DataCatatan): string {
  const [utama, kedua] = data.pilihan;
  const alternatif =
    "Tetap semangat, karena ini bukan vonis. Yang bisa kamu garap sekarang adalah menyiapkan prodi cadangan yang persaingannya lebih longgar dan mengenali jalur lain yang terbuka untukmu.";
  if (data.jalur === "snbt") {
    const saran = perluAlternatif(data)
      ? alternatif
      : "Meski begitu, jangan lengah, sebab persiapan ujianmu tetap yang menentukan. Sisihkan waktu rutin untuk materi yang paling sering kamu lewati.";
    return `${posisiSnbt(data)} ${saran}`;
  }
  // Kalimat Nilai Akhir ditambahkan sisipkanNilai.
  const posisi = [
    utama?.posisi
      ? `Untuk saat ini, posisi bersaing pilihan pertama termasuk ${LABEL_POSISI[utama.posisi]}.`
      : "Untuk saat ini, data keketatan pilihan pertama belum tersedia.",
    kedua && (kedua.posisi ? `${utama?.posisi ? "Pilihan" : "Posisi bersaing pilihan"} kedua termasuk ${LABEL_POSISI[kedua.posisi]}.` : "Data keketatan pilihan kedua belum tersedia."),
  ]
    .filter(Boolean)
    .join(" ");
  return `${posisi} ${saranSnbp(data)}`;
}

/** Tantangan didahulukan: nilainya kuat, jadi nadanya positif walau pilihan lain Kecil. */
function saranSnbp(data: DataCatatan): string {
  if (adaPosisi(data, "TANTANGAN")) {
    return "Nilaimu bagus dan tidak menghalangi, hanya saja prodinya menerima sedikit pendaftar. Coba padukan pilihan itu dengan satu pilihan yang lebih longgar, lalu tetap semangat menyiapkan diri.";
  }
  if (adaPosisi(data, "KECIL")) {
    return "Tetap semangat, karena ini perkiraan dan bukan vonis. Coba pertimbangkan pilihan lain yang lebih longgar, lalu bandingkan dengan yang sudah kamu tulis supaya jalanmu lebih banyak.";
  }
  if (data.pilihan.some((p) => p.posisi)) {
    return "Itu pijakan yang baik, tetapi masih perkiraan, jadi jangan kendur dulu. Yang bisa kamu garap adalah mengenal prodinya lebih dalam dan mulai menyicil persiapan sedikit demi sedikit.";
  }
  return "Jalannya masih terbuka. Yang bisa kamu garap adalah mengenal prodinya lebih dalam, mencari informasi daya tampungnya, dan mulai menyicil persiapan sedikit demi sedikit.";
}

/** Belum ada data subtes atau masalah umum per prodi, jadi ajakan dikaitkan ke pilihan pertama dan kondisinya. */
function paragrafLangkah(data: DataCatatan, sebutNama: boolean): string {
  const utama = data.jalur === "snbt" ? ringkasSnbt(data).ketat : data.pilihan[0];
  const prodi = sebutNama && utama ? namaPilihan(utama.jurusan, utama.ptn) : "prodi incaranmu";
  const bingung = perluAlternatif(data);
  const lain = data.jalur === "snbt" ? "prodi cadangan" : "pilihan yang lebih longgar";
  const mentor = "kelas bersama mentor Dimentoring bisa jadi pilihan untuk menemanimu.";
  return pilihVariasi(
    data,
    [
      `Minggu ini, coba tiga langkah kecil. Pertama tulis alasanmu memilih ${prodi}, lalu baca daftar mata kuliahnya, dan terakhir kerjakan satu latihan gratis untuk mencari materi yang masih goyah. Catat hasilnya supaya kamu tahu harus mulai dari mana. ${bingung ? `Kalau kamu masih bingung menentukan ${lain},` : "Kalau sesudah itu masih ada materi yang terasa berat,"} ${mentor}`,
      `Untuk minggu ini, ada tiga hal ringan yang bisa kamu lakukan. Pertama cari tahu apa saja yang dipelajari di ${prodi}, lalu kerjakan satu latihan gratis tanpa terburu-buru, dan terakhir tandai soal yang membuatmu ragu. Dari situ kamu bisa menyusun jadwal belajar sederhana. ${bingung ? `Kalau kamu ingin teman diskusi soal ${lain},` : "Kalau kamu ingin dibantu menyusun persiapanmu,"} ${mentor}`,
      `Coba mulai dari dua langkah minggu ini. Pertama kerjakan satu latihan gratis dan lihat bagian mana yang paling sering membuatmu berhenti lama, lalu sisihkan sedikit waktu untuk mengulang bagian itu sambil membaca gambaran kuliah ${prodi}. Langkah kecil yang rutin akan terasa hasilnya. ${bingung ? (data.jalur === "snbt" ? "Kalau prodi cadangan masih sulit kamu tentukan," : "Kalau pilihan yang lebih longgar masih sulit kamu tentukan,") : "Kalau bagian itu masih sulit kamu pecahkan sendiri,"} ${mentor}`,
    ],
    3,
  );
}

export function templatCatatan(data: DataCatatan): string {
  const susun = (sebutNama: boolean) =>
    sisipkanNilai([paragrafApresiasi(data), paragrafPosisi(data), paragrafLangkah(data, sebutNama)].join("\n\n"), data);
  // Nama fakultas bisa sangat panjang: agar tetap dalam batas kata, nama tidak diulang di paragraf 3.
  const lengkap = susun(true);
  return hitungKata(lengkap) <= (kalimatPenjelasan(data) ? 195 : 180) ? lengkap : susun(false);
}

function dataSnbp(data: DataCatatan): string[] {
  return data.pilihan.map((p, i) =>
    [`Pilihan ${i + 1}: ${namaPilihan(p.jurusan, p.ptn)}`, p.keketatanLabel && `Persaingan: ${p.keketatanLabel}`, `Posisi bersaing: ${p.posisi ? LABEL_POSISI[p.posisi] : "belum tersedia"}`]
      .filter(Boolean)
      .join(". "),
  );
}

/** Jumlah ditulis dengan kata (catatan SNBT tanpa angka); hanya dua nama yang dikirim. */
function dataSnbt(data: DataCatatan): string[] {
  const { jumlah, ketat, longgar, distribusi, tanpaData } = ringkasSnbt(data);
  const hitungan = distribusi.map((d) => `${bilangan(d.jumlah)} ${d.tingkat}`);
  if (tanpaData) hitungan.push(`${bilangan(tanpaData)} belum ada data`);
  const sebut = (p: PilihanCatatan) => `${namaPilihan(p.jurusan, p.ptn)} (${p.keketatanLabel ?? "belum ada data"})`;
  return [
    `Jumlah pilihan: ${bilangan(jumlah)}`,
    `Hitungan label keketatan: ${hitungan.join(", ")}`,
    longgar ? `Paling ketat: ${sebut(ketat)}` : `Sebut satu nama saja: ${sebut(ketat)}`,
    ...(longgar ? [`Paling longgar: ${sebut(longgar)}`] : []),
  ];
}

/** BR-30: hanya angka dan kategori anonim, tidak pernah nama/email/WA. */
export function promptCatatan(data: DataCatatan): string {
  return [
    `Jalur: ${data.jalur.toUpperCase()}`,
    data.rataRataRapor !== undefined && `Rata-rata rapor: ${angkaCatatan(data.rataRataRapor)}`,
    data.prestasi && `Prestasi: tingkat ${tingkatTeks(data.prestasi.tingkat)}, ${data.prestasi.juara.replace("_", " ke ")}`,
    data.nilaiAkhirLabel && `Kategori Nilai Akhir (pilihan pertama): ${data.nilaiAkhirLabel}`,
    ...(data.jalur === "snbt" ? dataSnbt(data) : dataSnbp(data)),
    data.jalur === "snbp" &&
      "Sistem menyisipkan kalimat Nilai Akhir (dan penjelasan selisihnya bila ada) di awal paragraf 2. Jangan tulis angka Nilai Akhir atau penjelasan selisih. Tulis hanya sisa paragraf 2.",
    kalimatPenjelasan(data) !== null && "Karena ada sisipan penjelasan, tulis 140 sampai 160 kata.",
  ]
    .filter(Boolean)
    .join("\n");
}
