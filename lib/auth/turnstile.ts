import "server-only";

/**
 * Pemeriksaan token Cloudflare Turnstile di server. Aktif HANYA bila kunci situs
 * DAN kunci rahasia terpasang: salah satu saja tidak boleh memutus pendaftaran.
 */

const ALAMAT = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const PANJANG_MAKS = 2048;

export const turnstileAktif = (): boolean =>
  !!process.env.TURNSTILE_SECRET_KEY && !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

/** "gagal" = Cloudflare tidak bisa dihubungi; pemanggil wajib menolak. */
export async function periksaTurnstile(token: unknown, ip: string | null): Promise<"sah" | "ditolak" | "gagal"> {
  if (typeof token !== "string" || token === "" || token.length > PANJANG_MAKS) return "ditolak";
  const isi = new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY ?? "", response: token });
  if (ip) isi.set("remoteip", ip);
  try {
    const r = await fetch(ALAMAT, { method: "POST", body: isi, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const hasil = (await r.json()) as { success?: unknown; "error-codes"?: unknown };
    if (hasil.success === true) return "sah";
    console.warn("[turnstile] token ditolak:", hasil["error-codes"]);
    return "ditolak";
  } catch (galat) {
    console.error("[turnstile] siteverify gagal:", galat);
    return "gagal";
  }
}
