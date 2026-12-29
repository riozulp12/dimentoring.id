import { MAKS_KUNCI, MAKS_PER_KUNCI } from "@/lib/analytics/kunciMenu";

/** Penampung klik di memori; dikirim berkelompok, tanpa cookie/penyimpanan. */
export function buatPenampung(kirim: (badan: string) => void) {
  let isi = new Map<string, number>();
  return {
    catat(kunci: string) {
      const n = isi.get(kunci) ?? 0;
      if (n >= MAKS_PER_KUNCI || (n === 0 && isi.size >= MAKS_KUNCI)) return;
      isi.set(kunci, n + 1);
    },
    kirim() {
      if (isi.size === 0) return;
      const badan = JSON.stringify({ klik: Object.fromEntries(isi) });
      isi = new Map();
      kirim(badan);
    },
  };
}
