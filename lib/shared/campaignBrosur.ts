/**
 * Pop-up brosur campaign (landing_campaign): aturan tautan, berkas, dan tampil.
 * Murni, dipakai server dan browser. PRD 7.5.7.
 */
import { TAUTAN_INSTAGRAM, TAUTAN_WA } from "@/lib/email/layoutEmail";
import { bacaInfoGambar } from "@/lib/shared/studio-soal/gambar";

export const BUCKET_BROSUR = "campaign-brosur";
export const MAKS_BYTE_BROSUR = 2 * 1024 * 1024;
export const MIME_BROSUR = ["image/jpeg", "image/png", "image/webp"];
export const ALT_BAWAAN = "Brosur kampanye Dimentoring";

/**
 * DAFTAR PUTIH tautan tujuan. DOMAIN_SENDIRI berlaku beserta semua subdomainnya.
 * WhatsApp dan Instagram HANYA nomor/akun resmi Dimentoring: diambil dari
 * TAUTAN_WA dan TAUTAN_INSTAGRAM (lib/email/layoutEmail.ts), ubah di sana.
 */
export const DOMAIN_SENDIRI = "dimentoring.id";
const JALUR_WA = new URL(TAUTAN_WA).pathname;
const JALUR_IG = new URL(TAUTAN_INSTAGRAM).pathname;

/**
 * Sisa URL sesudah host dibandingkan mentah (tanpa normalisasi/dekode), jadi
 * "//", "%2F", "../", huruf besar, dan nomor/akun berawalan sama tidak lolos.
 */
const akunResmi = (jalur: string, ekor: RegExp) => (sisa: string) => sisa.startsWith(jalur) && ekor.test(sisa.slice(jalur.length));
const instagram = akunResmi(JALUR_IG, /^\/?(\?[^#]*)?$/);
export const HOST_RESMI: Record<string, (sisa: string) => boolean> = {
  "wa.me": akunResmi(JALUR_WA, /^(\?text=[^&#]*)?$/),
  "instagram.com": instagram,
  "www.instagram.com": instagram,
};

/**
 * Tautan yang boleh disimpan dan dirender: jalur internal "/..." atau https ke
 * daftar putih. Selain itu null. Host wajib huruf kecil ASCII, tanpa user:pass@
 * dan tanpa port.
 */
export function tautanAman(nilai: unknown): string | null {
  // Spasi, karakter kontrol, dan "\" (dibaca browser sebagai "/") ditolak.
  if (typeof nilai !== "string" || !nilai || /[\s\u0000-\u001f\u007f-\u009f\\]/.test(nilai)) return null;
  if (nilai.startsWith("/")) return nilai.startsWith("//") ? null : nilai;

  const cocok = /^https:\/\/([^/?#]*)(.*)$/.exec(nilai);
  if (!cocok) return null;
  const [, host, sisa] = cocok;
  if (!/^([a-z0-9-]+\.)+[a-z]+$/.test(host) || host.split(".").some((l) => l.startsWith("xn--"))) return null;
  const sendiri = host === DOMAIN_SENDIRI || host.endsWith(`.${DOMAIN_SENDIRI}`);
  if (!sendiri && !(Object.hasOwn(HOST_RESMI, host) && HOST_RESMI[host](sisa))) return null;
  try {
    return new URL(nilai).hostname === host ? nilai : null;
  } catch {
    return null;
  }
}

export type HasilBrosur =
  | { ok: true; mime: string; ext: string }
  | { ok: false; error: string };

/** Ukuran, MIME yang diklaim, dan magic bytes. MIME hasil dibaca dari isi berkas. */
export function periksaBrosur(isi: Uint8Array, mimeKlaim: string): HasilBrosur {
  const salahFormat: HasilBrosur = { ok: false, error: "Brosur harus berupa gambar JPG, PNG, atau WebP." };
  if (isi.length > MAKS_BYTE_BROSUR) return { ok: false, error: "Ukuran brosur maksimal 2 MB. Perkecil gambar lalu unggah lagi." };
  if (mimeKlaim && !MIME_BROSUR.includes(mimeKlaim)) return salahFormat;
  const info = bacaInfoGambar(isi);
  if (!info.ok) return info.alasan === "rusak" ? { ok: false, error: "Berkas gambar rusak. Simpan ulang lalu unggah lagi." } : salahFormat;
  return { ok: true, mime: info.mime, ext: info.ext };
}

/** Pop-up hanya di beranda dan halaman program/kelas publik. */
export function bolehPopup(pathname: string): boolean {
  return pathname === "/" || pathname === "/program" || pathname.startsWith("/program/");
}

/** Kunci sessionStorage: brosur baru (path baru) otomatis tampil lagi. */
export const kunciPopup = (id: string, versi: string) => `campaign_brosur_ditutup:${id}:${versi}`;

export function perluPopup(
  campaign: { id: string; brosurUrl: string | null; versi: string } | null,
  pathname: string,
  sudahDitutup: (kunci: string) => boolean,
): boolean {
  return !!campaign?.brosurUrl && bolehPopup(pathname) && !sudahDitutup(kunciPopup(campaign.id, campaign.versi));
}
