/**
 * Basis URL untuk tautan yang dikirim/dibagikan (email reset, undangan Admin,
 * referral). HANYA dari konfigurasi server — tidak pernah dari header
 * Host/Origin/Forwarded atau URL permintaan, yang bisa dipalsukan pengirim.
 */

export const DOMAIN_KANONIK = "https://dimentoring.id";

const DIIZINKAN = new Set([DOMAIN_KANONIK, "https://www.dimentoring.id"]);
const LOKAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const HOST_VERCEL = /^[a-z0-9-]+\.vercel\.app$/i;

function asal(nilai: string | undefined): string {
  const teks = nilai?.trim() ?? "";
  return URL.canParse(teks) ? new URL(teks).origin : "";
}

export function basisUrlTautan(env: Record<string, string | undefined> = process.env): string {
  const diatur = asal(env.APP_BASE_URL);
  const resmi = DIIZINKAN.has(diatur) ? diatur : null;

  if (env.VERCEL_ENV === "production") return resmi ?? DOMAIN_KANONIK;
  if (env.VERCEL_ENV === "preview") {
    // VERCEL_URL diisi platform: host deployment ini sendiri.
    const host = env.VERCEL_URL?.trim() ?? "";
    return HOST_VERCEL.test(host) ? `https://${host}` : (resmi ?? DOMAIN_KANONIK);
  }
  // Di luar Vercel Production/Preview: mesin lokal.
  if (LOKAL.test(diatur)) return diatur;
  if (env.NODE_ENV === "production") return resmi ?? DOMAIN_KANONIK;
  return resmi ?? `http://localhost:${/^\d+$/.test(env.PORT ?? "") ? env.PORT : "3000"}`;
}
