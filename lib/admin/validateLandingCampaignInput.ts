/**
 * Validasi body request Tambah/Edit Banner Campaign — dipakai bersama oleh
 * app/api/kelola-konten/campaign/route.ts (POST) dan
 * app/api/kelola-konten/campaign/[campaignId]/route.ts (PATCH), pola sama
 * dengan lib/admin/validateKontenInfoInput.ts. Tanpa "server-only" — validasi
 * murni (tidak ada query DB).
 */

import { tautanAman } from "@/lib/shared/campaignBrosur";

const VALID_STATUS = ["aktif", "nonaktif"];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export interface LandingCampaignInputBody {
  judul?: string;
  linkTujuan?: string;
  brosurAlt?: string;
  tanggalMulai?: string;
  tanggalSelesai?: string;
  status?: string;
}

export interface ValidatedLandingCampaignInput {
  judul: string;
  /** "" = pop-up tanpa tautan (kolomnya NOT NULL). */
  link_tujuan: string;
  brosur_alt: string | null;
  tanggal_mulai: string | null;
  tanggal_selesai: string | null;
  status: string;
}

export type ValidateLandingCampaignResult =
  | { ok: true; data: ValidatedLandingCampaignInput }
  | { ok: false; error: string };

export function validateLandingCampaignInput(body: LandingCampaignInputBody): ValidateLandingCampaignResult {
  const judul = typeof body.judul === "string" ? body.judul.trim() : "";
  if (!judul) return { ok: false, error: "Judul wajib diisi." };

  const linkTujuan = typeof body.linkTujuan === "string" ? body.linkTujuan.trim() : "";
  if (linkTujuan && !tautanAman(linkTujuan)) {
    return {
      ok: false,
      error: "Tautan tujuan ditolak. Pakai jalur internal (/...) atau https ke dimentoring.id, WhatsApp resmi, atau Instagram resmi Dimentoring.",
    };
  }
  const brosurAlt = typeof body.brosurAlt === "string" ? body.brosurAlt.trim().slice(0, 200) : "";

  if (!body.status || !VALID_STATUS.includes(body.status)) {
    return { ok: false, error: "Status tidak valid." };
  }

  let tanggalMulai: string | null = null;
  if (typeof body.tanggalMulai === "string" && body.tanggalMulai.trim()) {
    const trimmed = body.tanggalMulai.trim();
    if (!DATE_REGEX.test(trimmed)) {
      return { ok: false, error: "Tanggal Mulai tidak valid." };
    }
    tanggalMulai = trimmed;
  }

  let tanggalSelesai: string | null = null;
  if (typeof body.tanggalSelesai === "string" && body.tanggalSelesai.trim()) {
    const trimmed = body.tanggalSelesai.trim();
    if (!DATE_REGEX.test(trimmed)) {
      return { ok: false, error: "Tanggal Selesai tidak valid." };
    }
    tanggalSelesai = trimmed;
  }

  if (tanggalMulai && tanggalSelesai && tanggalSelesai < tanggalMulai) {
    return { ok: false, error: "Tanggal Selesai tidak boleh sebelum Tanggal Mulai." };
  }

  return {
    ok: true,
    data: {
      judul,
      link_tujuan: linkTujuan,
      brosur_alt: brosurAlt || null,
      tanggal_mulai: tanggalMulai,
      tanggal_selesai: tanggalSelesai,
      status: body.status,
    },
  };
}
