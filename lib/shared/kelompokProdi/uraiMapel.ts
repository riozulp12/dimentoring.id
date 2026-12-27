/** Urai teks mapel pendukung Kepmendikdasmen 102/M/2025 jadi daftar calon. Fungsi murni. */
export interface HasilUrai {
  calon: string[];
  /** Grup eksklusif: paling banyak 1 mapel boleh dipilih dari tiap grup. Kosong untuk sel bebas penuh. */
  grup: string[][];
  maks: 1 | 2;
  bebas: boolean;
  perluTinjau: boolean;
}

const ALIAS: [string, string][] = [
  ["Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)", "PJOK"],
  ["Pendidikan Pancasila", "PPKn / Pendidikan Pancasila"],
  ["PPKn", "PPKn / Pendidikan Pancasila"],
  ["Bahasa Asing lainnya", "Bahasa Asing lainnya / bahasa asing yang relevan"],
  ["bahasa asing yang relevan", "Bahasa Asing lainnya / bahasa asing yang relevan"],
];

const lolos = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function uraiMapelKelompok(teks: string, mapelUnik: readonly string[]): HasilUrai {
  if (/paling banyak 1\b/i.test(teks)) return { calon: [], grup: [], maks: 1, bebas: true, perluTinjau: false };

  const kamus = new Map<string, string>();
  for (const m of mapelUnik) kamus.set(m.toLowerCase(), m);
  for (const [a, m] of ALIAS) if (mapelUnik.includes(m)) kamus.set(a.toLowerCase(), m);
  // Nama mapel diganti penanda dulu (nama terpanjang menang), supaya "/" dan koma di dalam nama tidak ikut dipecah.
  const daftar: string[] = [];
  const pola = new RegExp(
    `(?<![A-Za-z])(${[...kamus.keys()].sort((a, b) => b.length - a.length).map(lolos).join("|")})(?![A-Za-z])`,
    "gi",
  );
  const bertanda = teks.replace(pola, (m) => `#${daftar.push(kamus.get(m.toLowerCase())!) - 1}#`);

  const calon: string[] = [];
  const grup: string[][] = [];
  let tidakDikenal = false;
  let eksklusif = false;
  const bagian = bertanda.split(/\s*\bdan\/atau\b\s*/i);
  for (const b of bagian) {
    const pilihan = b.split(/\s*\/\s*|\s+atau\s+/i);
    if (pilihan.length > 1) eksklusif = true;
    const isiGrup: string[] = [];
    for (const p of pilihan) {
      const m = /^#(\d+)#$/.exec(p.trim());
      if (!m) tidakDikenal = true;
      else if (!calon.includes(daftar[Number(m[1])])) {
        calon.push(daftar[Number(m[1])]);
        isiGrup.push(daftar[Number(m[1])]);
      }
    }
    if (isiGrup.length) grup.push(isiGrup);
  }
  const adaDan = bagian.length > 1;
  return {
    calon,
    grup,
    maks: eksklusif && !adaDan ? 1 : 2,
    bebas: /yang relevan/i.test(teks),
    // Alternatif eksklusif bercampur "dan/atau" (mis. "Fisika/Kimia dan/atau ...") tidak bisa diwakili daftar datar.
    perluTinjau: tidakDikenal || (eksklusif && adaDan),
  };
}
