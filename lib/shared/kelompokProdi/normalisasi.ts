/** Normalisasi nama prodi SNBP jadi kunci pemetaan_prodi_kelompok. Fungsi murni dan idempoten. */

// Urutan penting: singkatan berkonteks dulu, baru singkatan satu kata.
const EJAAN: [RegExp, string][] = [
  [/\bplb p kh\b/g, "pendidikan luar biasa"],
  [/\bp (guru|seni)\b/g, "pendidikan $1"],
  [/\b(pendd|pend|pendidikaan|pendidkan)\b/g, "pendidikan"],
  [/\bpg ?paud\b/g, "pendidikan guru pendidikan anak usia dini"],
  [/\bpendidikan guru paud\b/g, "pendidikan guru pendidikan anak usia dini"],
  [/\bpendidikan guru anak usia dini\b/g, "pendidikan guru pendidikan anak usia dini"],
  [/\bpaud\b/g, "pendidikan anak usia dini"],
  [/\bpgsd\b/g, "pendidikan guru sekolah dasar"],
  [/\bguru sd\b/g, "guru sekolah dasar"],
  [/^(ppkn|pkn)$/g, "pendidikan pancasila dan kewarganegaraan"],
  [/^pls$/g, "pendidikan luar sekolah"],
  [/\bpenjaskesrek\b/g, "pendidikan jasmani kesehatan dan rekreasi"],
  [/\bpenjaskes\b/g, "pendidikan jasmani kesehatan"],
  [/\btek(?= hasil\b)/g, "teknologi"],
  [/\btek\b/g, "teknik"],
  [/\bkepelatihan or\b/g, "kepelatihan olahraga"],
  [/\bilmu kom\b/g, "ilmu komunikasi"],
  [/\bkes rek\b/g, "kesehatan rekreasi"],
  [/\bkes kel\b/g, "kesejahteraan keluarga"],
  [/\bsd perikanan\b/g, "sumber daya perikanan"],
  [/\b(akutansi)\b/g, "akuntansi"],
  [/\b(managemen|majemen|manajamen)\b/g, "manajemen"],
  [/\badm\b/g, "administrasi"],
  [/\bil\b/g, "ilmu"],
  [/\beko\b/g, "ekonomi"],
  [/\bbimb\b/g, "bimbingan"],
  [/\bkonsel\b/g, "konseling"],
  [/\b(bhs|bah)\b/g, "bahasa"],
  [/\bpendidikan b\b/g, "pendidikan bahasa"],
  [/\bsatra\b/g, "sastra"],
  [/\b(ind|indo)\b/g, "indonesia"],
  [/\bsek\b/g, "sekolah"],
  [/\b(sist|sistim)\b/g, "sistem"],
  [/\bsumb\b/g, "sumber"],
  [/\bsumberdaya\b/g, "sumber daya"],
  [/\bkewarganeg\b/g, "kewarganegaraan"],
  [/\bpancasla\b/g, "pancasila"],
  [/\bpembang(nan|uan)\b/g, "pembangunan"],
  [/\betno musikologi\b/g, "etnomusikologi"],
];

export function normalisasiNamaProdi(nama: string): string {
  let s = nama.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  s = s.replace(/\([^)]*\)?/g, " "); // keterangan dalam kurung: kampus, PSDKU, singkatan, kelas
  s = s.trim();
  if (s.startsWith("psdku ")) s = s.slice(6).replace(/\s+kab\b.*$/, "");
  s = s.replace(/(?:^|[\s,-]+)(?:unesa\s+)?(?:psdku|pdsku|kampus|k[.,]\s*kab)\b.*$/, "");
  s = s.replace(/&/g, " dan ").replace(/[^a-z0-9]+/g, " ").trim();
  s = s.replace(/\bprogram studi\b/g, " ").replace(/\bk(e)?ls internas(ional)?\b/g, " ");
  s = s.replace(/\b(d ?(3|4|iii|iv)|s ?1|diploma( (3|4|iii|iv|tiga|empat))?|sarjana|terapan)\b/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  for (const [pola, ganti] of EJAAN) s = s.replace(pola, ganti);
  // Nama kota yang menempel tanpa kata "kampus" pada PGSD.
  return s.replace(/(sekolah dasar) (kebumen|surakarta)$/, "$1").replace(/\s+/g, " ").trim();
}
