import "server-only";
import { createHash } from "node:crypto";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Data layer "Undang Admin" — PRD Bagian 8 BR-3 (Akun Admin hanya lewat
 * undangan Admin lain), Bagian 13 (admin_invitations, user_roles).
 */

export type AdminInvitationStatus = "menunggu" | "sudah_dipakai" | "kadaluarsa";

export interface AdminInvitationItem {
  id: string;
  label: string | null;
  invitedByNama: string;
  usedByNama: string | null;
  status: AdminInvitationStatus;
  createdAt: string;
  expiredAt: string;
}

function firstOrNull<T>(value: T | T[] | null): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function computeStatus(usedAt: string | null, expiredAt: string): AdminInvitationStatus {
  if (usedAt) return "sudah_dipakai";
  if (new Date(expiredAt).getTime() <= Date.now()) return "kadaluarsa";
  return "menunggu";
}

/** Semua undangan (bukan cuma milik Admin yang login) — tim masih kecil, transparansi antar-Admin wajar. */
export async function getAdminInvitations(): Promise<AdminInvitationItem[]> {
  const { data, error } = await supabaseServer
    .from("admin_invitations")
    .select(
      "id, label, created_at, expired_at, used_at, invited_by:invited_by_id(nama), used_by:used_by_id(nama)",
    )
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[getAdminInvitations] query failed:", JSON.stringify(error, null, 2));
    return [];
  }

  type NamaJoin = { nama: string };
  type Row = {
    id: string;
    label: string | null;
    created_at: string;
    expired_at: string;
    used_at: string | null;
    invited_by: NamaJoin | NamaJoin[] | null;
    used_by: NamaJoin | NamaJoin[] | null;
  };

  return ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    label: row.label,
    invitedByNama: firstOrNull(row.invited_by)?.nama ?? "-",
    usedByNama: firstOrNull(row.used_by)?.nama ?? null,
    status: computeStatus(row.used_at, row.expired_at),
    createdAt: row.created_at,
    expiredAt: row.expired_at,
  }));
}

export interface ValidAdminInvitation {
  id: string;
  invitedById: string;
}

/** Hanya hash yang disimpan; token asli cuma ada di tautan yang dibagikan. */
export function hashTokenUndangan(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Pemeriksaan awal token undangan — dipakai halaman /daftar-admin (tampilkan
 * form atau tidak) dan route daftar-admin sebelum memproses isian. Valid HANYA
 * kalau hash token cocok, punya email target, belum dipakai, dan belum
 * kadaluarsa ("Batalkan" meng-set expired_at=now()). Penentu akhirnya tetap
 * klaimUndanganAdmin. Kolom belum ada di database = query galat = ditolak.
 */
export async function validateAdminInvitationToken(token: string): Promise<ValidAdminInvitation | null> {
  const { data, error } = await supabaseServer
    .from("admin_invitations")
    .select("id, invited_by_id, used_at, expired_at, email_target")
    .eq("token_hash", hashTokenUndangan(token))
    .maybeSingle();

  if (error) {
    console.error("[validateAdminInvitationToken] query failed:", JSON.stringify(error, null, 2));
    return null;
  }
  if (!data || !data.email_target || data.used_at) return null;
  if (new Date(data.expired_at as string).getTime() <= Date.now()) return null;

  return { id: data.id as string, invitedById: data.invited_by_id as string };
}

/**
 * Pakai undangan: SATU UPDATE bersyarat, jadi dari dua permintaan bersamaan
 * hanya satu yang mendapat baris. `email` harus sudah di-trim + lowercase.
 */
export async function klaimUndanganAdmin(token: string, email: string): Promise<ValidAdminInvitation | null> {
  const kini = new Date().toISOString();
  const { data, error } = await supabaseServer
    .from("admin_invitations")
    .update({ used_at: kini })
    .eq("token_hash", hashTokenUndangan(token))
    .eq("email_target", email)
    .is("used_at", null)
    .gt("expired_at", kini)
    .select("id, invited_by_id");

  if (error) {
    console.error("[klaimUndanganAdmin] update failed:", JSON.stringify(error, null, 2));
    return null;
  }
  const baris = data?.[0];
  return baris ? { id: baris.id as string, invitedById: baris.invited_by_id as string } : null;
}

/** Akun gagal dibuat: undangan dibuka lagi supaya bisa dicoba ulang. */
export async function lepasKlaimUndanganAdmin(id: string): Promise<void> {
  const { error } = await supabaseServer
    .from("admin_invitations")
    .update({ used_at: null })
    .eq("id", id)
    .is("used_by_id", null);
  if (error) console.error("[lepasKlaimUndanganAdmin] update failed:", JSON.stringify(error, null, 2));
}
