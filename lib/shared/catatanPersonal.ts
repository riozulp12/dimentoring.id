/**
 * Catatan personal hasil Assessment (PRD 7.4.3): data masukan, prompt, pemeriksa aturan isi, dan
 * templat cadangan. Modul murni; panggilan AI ada di lib/ai/generateNote.ts.
 * Jalur SNBT tidak punya nilai maupun label peluang, dan tidak boleh memakai kata "peluang".
 */

export interface PilihanCatatan {
  jurusan: string;
  keketatanLabel: string | null;
  peluangLabel?: string;
}

export interface DataCatatan {
  jalur: "snbp" | "snbt";
  rataRataRapor?: number;
  /** Nilai Akhir pilihan pertama (angka yang tampil di layar). */
  nilaiAkhir?: number;
  nilaiAkhirLabel?: string;
  /** Kategori saja; jenis prestasi (teks bebas) tidak pernah diteruskan (BR-30). */
  prestasi?: { tingkat: string; juara: string } | null;
  pilihan: PilihanCatatan[];
}

export const angkaCatatan = (n: number) => n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const KATA_KECIL = new Set(["dan", "di", "untuk"]);
const SINGKATAN = new Set(["IPA", "IPS", "PAUD", "PGSD", "PGPAUD"]);
const judul = (teks: string) =>
  teks.replace(/[^\s/-]+/g, (kata, posisi) => {
    const kecil = kata.toLowerCase();
    if (posisi > 0 && KATA_KECIL.has(kecil)) return kecil;
    return SINGKATAN.has(kata.toUpperCase()) ? kata.toUpperCase() : kecil[0].toUpperCase() + kecil.slice(1);
  });

/** Nama prodi saja: buang keterangan kurung, kampus, fakultas/rumpun di depan, lalu Title Case. */
function namaProdi(jurusan: string): string {
  const bagian = jurusan
    .replace(/\([^)]*\)/g, " ")
    .split(/\s+[-–—]\s+|[/|:–—]/)
    .map((b) => b.replace(/\s+/g, " ").trim())
    .filter((b) => b && !/^(kampus|psdku|kab)\b/i.test(b));
  const nama = (bagian.at(-1) ?? jurusan)
    .replace(/^(fakultas matematika dan ilmu pengetahuan alam|fmipa|mipa)\s+(?=\S)/i, "")
    .replace(/^fakultas\s+(?=\S)/i, "");
  return judul(nama);
}
const tingkatTeks = (t: string) => (t === "kabupaten_kota" ? "kabupaten/kota" : t);

/** Butuh nada semangat dan alternatif: ada Peluang Kecil (SNBP) atau pilihan pertama ketat (SNBT). */
export function perluAlternatif(data: DataCatatan): boolean {
  return data.jalur === "snbp"
    ? data.pilihan.some((p) => p.peluangLabel === "Peluang Kecil")
    : (data.pilihan[0]?.keketatanLabel?.endsWith("Ketat") ?? false);
}

export const FRASA_TERLARANG: RegExp[] = [
  /\bpasti\b/i, /dijamin|jaminan/i, /aman banget/i, /\bgagal\b/i, /\bsaingan|pesaing/i,
  /(tidak|nggak|gak) ikut/i, /buruan|segera daftar|terlambat|terbatas|hari terakhir|sisa (kursi|tempat)/i,
  /kuota|diskon|promo|testimoni|alumni|terbukti|ribuan/i, /orang ?tua|keluarga|miskin|biaya|mahal/i,
  /siswa lain|orang lain|teman(-teman)?mu/i, /rentang|bonus|rumus|bobot|mapel pendukung/i,
];
const TERLARANG_SNBT = /peluang|lolos|passing\s*grade|skor\s+(aman|minimum)/i;

/** Daftar pelanggaran aturan isi; kosong = layak disimpan. */
export function periksaCatatan(teks: string, data: DataCatatan): string[] {
  const salah: string[] = [];
  const paragraf = teks.split(/\n\s*\n/).filter((p) => p.trim());
  if (paragraf.length !== 3) salah.push("bukan 3 paragraf");
  const kata = teks.split(/\s+/).filter(Boolean).length;
  if (kata < 120 || kata > 180) salah.push(`jumlah kata ${kata}`);
  if (/^\s*(\d+[.)]|[-•*])\s/m.test(teks)) salah.push("memakai daftar");

  // Nama prodi dikeluarkan dulu supaya "Ilmu Keluarga" atau "Bisnis dan Biaya" tidak dianggap pelanggaran.
  const tanpaProdi = data.pilihan.reduce((t, p) => t.split(namaProdi(p.jurusan)).join(" "), teks);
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

  if ((teks.match(/\p{Extended_Pictographic}/gu)?.length ?? 0) > 1) salah.push("emoji berlebihan");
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

/** Paling banyak dua nama prodi berbeda. */
function sebutProdi(data: DataCatatan): string {
  const nama = [...new Set(data.pilihan.map((p) => namaProdi(p.jurusan)))];
  return nama.slice(0, 2).join(" dan ") + (nama.length > 2 ? ", ditambah pilihan lainnya," : "");
}

function paragrafApresiasi(data: DataCatatan): string {
  const prodi = sebutProdi(data);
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
      : "Ini yang bisa kamu garap: jangan lengah, sebab persiapan ujianmu tetap yang menentukan. Sisihkan waktu rutin untuk materi yang paling sering kamu lewati.";
    return `${posisi} ${maknaLabel(utama?.keketatanLabel)} ${saran}`;
  }
  const posisi = `Nilai Akhir kamu ${angkaCatatan(data.nilaiAkhir ?? 0)} (${data.nilaiAkhirLabel}), dan pilihan pertama saat ini masuk ${utama?.peluangLabel}.${kedua ? ` Pilihan kedua masuk ${kedua.peluangLabel}.` : ""}`;
  const saran = perluAlternatif(data)
    ? alternatif
    : utama?.peluangLabel === "Peluang Besar"
      ? "Modalmu sedang bagus, tapi ini masih perkiraan, jadi jangan kendur dulu. Yang bisa kamu garap adalah mengenal prodinya lebih dalam dan tetap menyiapkan rencana cadangan."
      : "Jalannya masih terbuka. Yang bisa kamu garap adalah mengenal prodinya lebih dalam, menyiapkan satu prodi cadangan, dan mulai menyicil persiapan ujian supaya kamu punya lebih dari satu jalan.";
  return `${posisi} ${saran}`;
}

/** Belum ada data subtes atau masalah umum per prodi, jadi ajakan dikaitkan ke prodi pertama dan kondisinya. */
function paragrafLangkah(data: DataCatatan): string {
  const prodi = data.pilihan[0] ? namaProdi(data.pilihan[0].jurusan) : "pilihanmu";
  const bingung = perluAlternatif(data);
  const mentor = "kelas bersama mentor Dimentoring bisa jadi pilihan untuk menemanimu.";
  return pilihVariasi(
    data,
    [
      `Minggu ini, coba tiga langkah kecil. Tulis alasanmu memilih ${prodi}, baca daftar mata kuliahnya, lalu kerjakan satu latihan gratis untuk mencari materi yang masih goyah. Catat hasilnya supaya kamu tahu harus mulai dari mana. ${bingung ? "Kalau kamu masih bingung menentukan prodi cadangan," : `Kalau ada materi menuju ${prodi} yang masih terasa berat,`} ${mentor}`,
      `Untuk minggu ini, ada tiga hal ringan yang bisa kamu lakukan. Cari tahu apa saja yang dipelajari di ${prodi}, kerjakan satu latihan gratis tanpa terburu-buru, lalu tandai soal yang membuatmu ragu. Dari situ kamu bisa menyusun jadwal belajar sederhana. ${bingung ? "Kalau kamu ingin teman diskusi soal prodi cadangan," : `Kalau kamu ingin dibantu menyusun persiapan menuju ${prodi},`} ${mentor}`,
      `Coba mulai dari dua langkah minggu ini. Pertama, kerjakan satu latihan gratis dan lihat bagian mana yang paling sering membuatmu berhenti lama. Kedua, sisihkan sedikit waktu untuk mengulang bagian itu sambil membaca gambaran kuliah di ${prodi}. ${bingung ? "Kalau prodi cadangan masih sulit kamu tentukan," : "Kalau bagian itu masih sulit kamu pecahkan sendiri,"} ${mentor}`,
    ],
    3,
  );
}

export function templatCatatan(data: DataCatatan): string {
  return [paragrafApresiasi(data), paragrafPosisi(data), paragrafLangkah(data)].join("\n\n");
}

/** BR-30: hanya angka dan kategori anonim, tidak pernah nama/email/WA. */
export function promptCatatan(data: DataCatatan): string {
  return [
    `Jalur: ${data.jalur.toUpperCase()}`,
    data.rataRataRapor !== undefined && `Rata-rata rapor: ${angkaCatatan(data.rataRataRapor)}`,
    data.prestasi && `Prestasi: tingkat ${tingkatTeks(data.prestasi.tingkat)}, ${data.prestasi.juara.replace("_", " ke ")}`,
    data.nilaiAkhir !== undefined && `Nilai Akhir (pilihan pertama): ${angkaCatatan(data.nilaiAkhir)} (${data.nilaiAkhirLabel})`,
    ...data.pilihan.map((p, i) =>
      [`Pilihan ${i + 1}: ${namaProdi(p.jurusan)}`, p.keketatanLabel && `Keketatan: ${p.keketatanLabel}`, p.peluangLabel && `Peluang: ${p.peluangLabel}`]
        .filter(Boolean)
        .join(". "),
    ),
  ]
    .filter(Boolean)
    .join("\n");
}
