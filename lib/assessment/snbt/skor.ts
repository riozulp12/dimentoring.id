/**
 * Skor subtes OPSIONAL. Tidak memengaruhi kategori persaingan, tidak dijumlah atau
 * dirata-rata, dan tidak dibandingkan dengan apa pun. Tiap baris membawa jenis
 * sumbernya sehingga skor resmi, tryout, dan target tidak tercampur. Modul murni.
 */
import type { KonfigurasiSnbt } from "./konfigurasi";

export const JENIS_SUMBER = ["utbk_resmi", "tryout", "target"] as const;
export type JenisSumber = (typeof JENIS_SUMBER)[number];

export const LABEL_SUMBER: Record<JenisSumber, string> = {
  utbk_resmi: "Skor UTBK resmi",
  tryout: "Skor tryout",
  target: "Target",
};

export interface BarisSkor {
  subtes: string;
  jenis_sumber: JenisSumber;
  skor: number;
}

export function validasiSkor(mentah: unknown, cfg: KonfigurasiSnbt): { ok: true; skor: BarisSkor[] } | { ok: false; error: string } {
  if (mentah === undefined || mentah === null) return { ok: true, skor: [] };
  const maks = cfg.subtes.length * JENIS_SUMBER.length;
  if (!Array.isArray(mentah) || mentah.length > maks) return { ok: false, error: "Data skor tidak valid." };
  const sudah = new Set<string>();
  const skor: BarisSkor[] = [];
  for (const butir of mentah as { subtes?: unknown; sumber?: unknown; skor?: unknown }[]) {
    const subtes = cfg.subtes.find((s) => s.kode === butir?.subtes);
    if (!subtes) return { ok: false, error: "Subtes pada data skor tidak dikenal." };
    if (!(JENIS_SUMBER as readonly unknown[]).includes(butir.sumber)) {
      return { ok: false, error: `Pilih jenis sumber skor untuk ${subtes.nama}.` };
    }
    const nilai = butir.skor;
    if (typeof nilai !== "number" || !Number.isFinite(nilai) || nilai < cfg.skorMin || nilai > cfg.skorMaks) {
      return { ok: false, error: `Skor ${subtes.nama} harus angka ${cfg.skorMin} sampai ${cfg.skorMaks}.` };
    }
    const kunci = `${subtes.kode}:${butir.sumber}`;
    if (sudah.has(kunci)) return { ok: false, error: `Skor ${subtes.nama} dari sumber yang sama diisi dua kali.` };
    sudah.add(kunci);
    skor.push({ subtes: subtes.kode, jenis_sumber: butir.sumber as JenisSumber, skor: Math.round(nilai * 100) / 100 });
  }
  return { ok: true, skor };
}
