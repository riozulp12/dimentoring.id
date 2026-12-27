/**
 * Pemetaan otomatis nama prodi (sudah dinormalisasi) ke kelompok Kepmen (id 1..59). PRESISI di atas jangkauan:
 * "otomatis" hanya bila SELURUH nama cocok dengan tepat satu aturan tegas; sekadar memuat kata kunci = "tinjau".
 */
export type HasilPetakan =
  | { status: "otomatis"; kelompokId: number }
  | { status: "tinjau"; kandidat: number[] }
  | null;

const ID_PENDIDIKAN = 32;

const TEKNIK = [
  "sipil", "sipil dan lingkungan", "mesin", "elektro", "elektronika", "kimia", "industri", "lingkungan", "perkapalan",
  "pertambangan", "perminyakan", "metalurgi", "metalurgi dan material", "material", "material dan metalurgi",
  "mekatronika", "otomotif", "listrik", "telekomunikasi", "nuklir", "aeronautika", "geodesi", "geomatika", "fisika",
  "pengairan", "sumber daya air", "konstruksi sipil", "perancangan irigasi dan pantai",
  "perancangan irigasi dan penanganan pantai",
].join("|");

// Selalu dicocokkan terhadap seluruh nama (^...$).
const TEGAS: [number, string][] = [
  [1, "seni (musik|tari|rupa|rupa murni|teater|karawitan|pedalangan|pertunjukan|kriya|murni)|etnomusikologi|karawitan|musik|tari|teater|kriya( seni)?"],
  [2, "(ilmu )?sejarah"],
  [3, "linguistik( indonesia)?"],
  [4, "(bahasa (dan )?)?sastra (indonesia|inggris|jawa|jawa kuno|sunda|bali|arab|belanda|cina|jepang|jerman|rusia|prancis|perancis|minangkabau|daerah.*)"],
  [5, "(ilmu )?filsafat"],
  [6, "sosiologi"],
  [7, "(ilmu )?ekonomi( (islam|syariah|pembangunan))?|(ilmu )?(ekonomi (dan )?)?studi pembangunan"],
  [8, "(ilmu )?pertahanan"],
  [9, "(ilmu )?psikologi"],
  [10, "(ilmu )?kimia"],
  [11, "geologi|geofisika|meteorologi"],
  [12, "(ilmu )?kelautan|oseanografi|oceanografi"],
  [13, "(ilmu )?biologi|mikrobiologi"],
  [14, "biofisika"],
  [15, "(ilmu )?fisika"],
  [16, "astronomi"],
  [17, "(ilmu )?komputer|informatika"],
  [19, "matematika"],
  [20, "(ilmu )?pertanian|agroteknologi|agroekoteknologi|agronomi|ilmu tanah|proteksi tanaman"],
  [21, "(ilmu )?(dan industri )?peternakan"],
  [22, "(ilmu )?perikanan|perikanan tangkap|budi ?daya (perairan|perikanan)|akuakultur|sumber daya akuatik|manajemen sumber daya perairan"],
  [23, "(teknik )?arsitektur|arsitektur lanskap"],
  [24, "(teknik )?perencanaan wilayah( dan)? kota"],
  [25, "desain (komunikasi visual|dan komunikasi visual|grafis|interior|produk|mode)"],
  [26, "akuntansi( (sektor publik|keuangan|keuangan publik|keuangan perusahaan|manajemen|manajerial|perpajakan))?"],
  [27, "manajemen( (keuangan|pemasaran))?"],
  [28, "logistik"],
  [29, "(ilmu )?administrasi (bisnis|niaga)( internasional)?|ilmu administrasi niaga bisnis"],
  [30, "bisnis( internasional)?"],
  [31, "(ilmu |sains )?komunikasi|jurnalistik|hubungan masyarakat"],
  [33, `(teknik|rekayasa|teknologi rekayasa) (${TEKNIK})`],
  [34, "(ilmu |sains )?lingkungan"],
  [35, "kehutanan"],
  [36, "(pendidikan )?(dokter|kedokteran)"],
  [37, "(pendidikan )?(dokter|kedokteran) gigi"],
  [38, "(pendidikan )?(dokter|kedokteran) hewan"],
  [39, "farmasi"],
  [40, "(ilmu )?gizi"],
  [41, "(ilmu )?kesehatan masyarakat"],
  [42, "kebidanan"],
  [43, "(ilmu )?keperawatan"],
  [45, "sains informasi|(ilmu )?perpustakaan( dan (sains|ilmu) informasi)?|ilmu informasi dan perpustakaan"],
  [46, "(ilmu )?hukum( (bisnis|bisnis syariah|administrasi negara))?"],
  [48, "(ilmu )?administrasi (negara|publik)"],
  [49, "(ilmu )?keolahragaan"],
  [50, "pariwisata|destinasi pariwisata|perhotelan|(usaha |industri )?perjalanan wisata"],
  [51, "transportasi( laut)?"],
  [52, "bioteknologi|bioinformatika"],
  [53, "(ilmu )?geografi|geografi lingkungan|sains informasi geografis?"],
  [54, "informatika (medis|kesehatan)"],
  [55, "konservasi (biologi|hutan|hewan liar( dan hutan)?|sumber daya alam)"],
  [56, "(ilmu (dan )?)?teknologi pangan( dan hasil pertanian)?|teknologi hasil (pertanian|peternakan|perikanan|ternak)"],
  [57, "(teknologi )?sains data"],
  [58, "sains perkopian"],
  [59, "(studi )?humanitas"],
];

// Kata kunci untuk saran "tinjau". Urutan = prioritas; `menang` menggugurkan kandidat yang lebih umum.
const KUNCI: { pola: RegExp; ids: number[]; menang?: number[] }[] = [
  { pola: /\bkedokteran gigi\b|\bdokter gigi\b/, ids: [37], menang: [36] },
  { pola: /\bkedokteran hewan\b|\bdokter hewan\b|\bveteriner\b/, ids: [38], menang: [36] },
  { pola: /\bkonservasi\b/, ids: [55], menang: [13] },
  { pola: /\bsains informasi geografi|\bsistem informasi geografi/, ids: [53], menang: [45, 17] },
  { pola: /\bkedokteran\b|\bbiomedi[sk]\b/, ids: [36] },
  { pola: /\b(seni|musik|tari|teater|kriya)\b/, ids: [1] },
  { pola: /\b(film|televisi|tv|animasi|fotografi)\b/, ids: [1, 31] },
  { pola: /\bsejarah\b|\barkeologi\b/, ids: [2] },
  { pola: /\bbahasa\b/, ids: [3, 4] },
  { pola: /\bsastra\b/, ids: [4] },
  { pola: /\b(sosial|sosiologi)\b/, ids: [6] },
  { pola: /\bantropologi\b/, ids: [6, 59] },
  { pola: /\b(ekonomi|perbankan|keuangan)\b/, ids: [7] },
  { pola: /\bpsikologi\b|\bkonseling\b/, ids: [9] },
  { pola: /\bkimia\b/, ids: [10] },
  { pola: /\b(geologi|geofisika|kebumian|meteorologi)\b/, ids: [11] },
  { pola: /\bkelautan\b/, ids: [12] },
  { pola: /\bbiologi\b/, ids: [13] },
  { pola: /\bfisika\b/, ids: [15] },
  { pola: /\b(komputer|informatika|perangkat lunak|siber|kecerdasan|multimedia)\b/, ids: [17] },
  { pola: /\bmatematika\b|\bstatistika?\b|\baktuaria\b/, ids: [19] },
  { pola: /\b(pertanian|agribisnis|agrobisnis|agroindustri|tanaman|perkebunan|hortikultura)\b/, ids: [20] },
  { pola: /\b(peternakan|ternak)\b/, ids: [21] },
  { pola: /\b(perikanan|perairan|ikan|akuakultur)\b/, ids: [22] },
  { pola: /\barsitektur\b/, ids: [23] },
  { pola: /\bperencanaan wilayah\b|\btata ruang\b/, ids: [24] },
  { pola: /\bdesain\b/, ids: [25] },
  { pola: /\bakuntansi\b/, ids: [26] },
  { pola: /\bmanajemen\b/, ids: [27] },
  { pola: /\blogistik\b/, ids: [28] },
  { pola: /\badministrasi bisnis\b/, ids: [29], menang: [30] },
  { pola: /\bbisnis\b|\bkewirausahaan\b|\bpemasaran\b/, ids: [30] },
  { pola: /\b(komunikasi|media|periklanan|penyiaran|humas)\b/, ids: [31] },
  { pola: /\b(teknik|rekayasa|konstruksi)\b|\bperancangan (bangunan|jalan|manufaktur)\b/, ids: [33] },
  { pola: /\blingkungan\b/, ids: [34] },
  { pola: /\b(kehutanan|hutan)\b/, ids: [35] },
  { pola: /\bfarmasi\b/, ids: [39] },
  { pola: /\bgizi\b/, ids: [40] },
  { pola: /\b(kesehatan|fisioterapi|terapi|medis|medik)\b|\bk3\b/, ids: [44] },
  { pola: /\bkeperawatan\b/, ids: [43] },
  { pola: /\b(informasi|perpustakaan|kearsipan|arsip)\b/, ids: [45] },
  { pola: /\bhukum\b/, ids: [46] },
  { pola: /\bhubungan internasional\b/, ids: [48, 6] },
  { pola: /\bperpajakan\b/, ids: [26] },
  { pola: /\b(pemerintahan|politik|publik)\b/, ids: [48] },
  { pola: /\bolahraga\b|\bkeolahragaan\b/, ids: [49] },
  { pola: /\b(pariwisata|wisata|ekowisata|perhotelan|konvensi)\b/, ids: [50] },
  { pola: /\b(transportasi|pelayaran|perkeretaapian)\b/, ids: [51] },
  { pola: /\bbiotek|\bbioinformatika\b/, ids: [52] },
  { pola: /\bgeografi\b/, ids: [53] },
  { pola: /\bpangan\b|\bteknologi hasil\b/, ids: [56] },
];

const TEGAS_RE = TEGAS.map(([id, pola]) => [id, new RegExp(`^(?:${pola})$`)] as const);

export function petakanOtomatis(namaNormal: string): HasilPetakan {
  const cocok = TEGAS_RE.filter(([, re]) => re.test(namaNormal)).map(([id]) => id);
  if (cocok.length === 1) return { status: "otomatis", kelompokId: cocok[0] };
  if (cocok.length > 1) return { status: "tinjau", kandidat: cocok };

  // Prodi kependidikan tidak pernah dipetakan ke kelompok bidang ilmunya.
  if (/^(pendidikan|keguruan)\b/.test(namaNormal)) {
    // Kependidikan teknik/vokasional tetap ditinjau Admin.
    return /^pendidikan (teknik|teknologi|vokasional)\b/.test(namaNormal)
      ? { status: "tinjau", kandidat: [ID_PENDIDIKAN] }
      : { status: "otomatis", kelompokId: ID_PENDIDIKAN };
  }
  if (/\bpendidikan\b|\bbimbingan\b/.test(namaNormal)) return { status: "tinjau", kandidat: [ID_PENDIDIKAN] };

  const kandidat: number[] = [];
  const gugur = new Set<number>();
  for (const k of KUNCI) {
    if (!k.pola.test(namaNormal)) continue;
    for (const id of k.ids) if (!gugur.has(id) && !kandidat.includes(id)) kandidat.push(id);
    for (const id of k.menang ?? []) gugur.add(id);
  }
  return kandidat.length ? { status: "tinjau", kandidat } : null;
}
