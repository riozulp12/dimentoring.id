/**
 * Pop-up brosur campaign (landing_campaign): aturan tautan, berkas, dan tampil.
 * Murni, dipakai server dan browser. PRD 7.5.7.
 */
import { bacaInfoGambar } from "@/lib/shared/studio-soal/gambar";

export const BUCKET_BROSUR = "campaign-brosur";
export const MAKS_BYTE_BROSUR = 2 * 1024 * 1024;
export const MIME_BROSUR = ["image/jpeg", "image/png", "image/webp"];
export const ALT_BAWAAN = "Brosur kampanye Dimentoring";

/**
 * DAFTAR PUTIH tautan tujuan. Ubah di sini saja.
 * DOMAIN_SENDIRI berlaku beserta semua subdomainnya; HOST_RESMI harus sama persis
 * (WhatsApp dan Instagram resmi yang dipakai di footer situs dan layout email).
 */
export const DOMAIN_SENDIRI = "dimentoring.id";
export const HOST_RESMI = ["wa.me", "instagram.com", "www.instagram.com"];

/**
 * Tautan yang boleh disimpan dan dirender: jalur internal "/..." atau https ke
 * host daftar putih. Selain itu null. Host wajib huruf kecil ASCII, tanpa
 * user:pass@ dan tanpa port.
 */
export function tautanAman(nilai: unknown): string | null {
  // Spasi, karakter kontrol, dan "\" (dibaca browser sebagai "/") ditolak.
  if (typeof nilai !== "string" || !nilai || /[\s\u0000-\u001f\u007f-\u009f\\]/.test(nilai)) return null;
  if (nilai.startsWith("/")) return nilai.startsWith("//") ? null : nilai;

  const host = /^https:\/\/([^/?#]*)/.exec(nilai)?.[1];
  if (!host || !/^([a-z0-9-]+\.)+[a-z]+$/.test(host) || host.split(".").some((l) => l.startsWith("xn--"))) return null;
  const diizinkan = host === DOMAIN_SENDIRI || host.endsWith(`.${DOMAIN_SENDIRI}`) || HOST_RESMI.includes(host);
  if (!diizinkan) return null;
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
