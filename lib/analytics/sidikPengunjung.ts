import "server-only";
import { createHmac } from "node:crypto";

/**
 * Sidik anonim harian: kunci turunan per tanggal WIB (terpisah domain dari
 * pemakaian SESSION_SECRET lain), jadi sidik orang yang sama berbeda tiap hari.
 * IP dan user agent mentah tidak pernah disimpan atau dicatat.
 */
export function sidikPengunjung(rahasia: string, tanggal: string, ip: string, agen: string): string {
  const kunci = createHmac("sha256", rahasia).update(`pengunjung:${tanggal}`).digest();
  return createHmac("sha256", kunci).update(`${ip}|${agen}`).digest("hex");
}
