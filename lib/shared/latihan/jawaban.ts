/**
 * Rapikan jawaban kiriman klien sebelum dinilai & disimpan — modul MURNI, bukan
 * penilaian (penilaian hanya di nilaiJawaban). Hanya bagian yang memang ada di
 * soal yang diambil; null = tidak ada isian yang sah, sehingga permintaan ditolak
 * tanpa mengunci soalnya.
 */
const PANJANG_ISIAN_MAKS = 200;
/** NUL dan surrogate tunggal tidak bisa disimpan di jsonb. (\p{Cs} dengan flag u tidak mengenai pasangan sah.) */
const KARAKTER_TERLARANG = /\p{Cs}/u;
const teksTerlarang = (v: string) => v.includes("\u0000") || KARAKTER_TERLARANG.test(v);

type Obj = Record<string, unknown>;
const objek = (v: unknown): Obj | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const daftar = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const idBagian = (v: unknown): string[] =>
  daftar(v).flatMap((x) => {
    const id = objek(x)?.id;
    return typeof id === "string" ? [id] : [];
  });

export function bersihkanJawaban(tipe: string, konten: unknown, mentah: unknown): Obj | null {
  const isi = objek(konten) ?? {};
  const jwb = objek(mentah);
  if (!jwb) return null;

  if (tipe === "pilihan_ganda") {
    const ada = daftar(isi.opsi).some((o) => objek(o)?.label === jwb.opsi);
    return typeof jwb.opsi === "string" && ada ? { opsi: jwb.opsi } : null;
  }

  if (tipe === "majemuk_kompleks") {
    const baris = objek(jwb.per_baris) ?? {};
    const pilih = idBagian(isi.pernyataan).flatMap((id) => (baris[id] === 0 || baris[id] === 1 ? [[id, baris[id]]] : []));
    return pilih.length > 0 ? { per_baris: Object.fromEntries(pilih) } : null;
  }

  if (tipe === "isian") {
    const rumpang = objek(jwb.rumpang) ?? {};
    const terisi: [string, string][] = [];
    for (const id of idBagian(isi.rumpang)) {
      const v = rumpang[id];
      if (typeof v !== "string") continue;
      if (v.length > PANJANG_ISIAN_MAKS || teksTerlarang(v)) return null;
      if (v.trim() === "") continue;
      terisi.push([id, v]);
    }
    return terisi.length > 0 ? { rumpang: Object.fromEntries(terisi) } : null;
  }

  return null;
}
