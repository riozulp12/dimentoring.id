import "server-only";
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { ambilIp, hashIp } from "@/lib/shared/rateLimit";

/**
 * ID perangkat (cookie dm_dev) untuk mencegah akun ganda di program referral.
 * Database hanya menerima HMAC-nya (dan HMAC IP); nilai mentah tidak disimpan maupun dicatat di log.
 */
export const COOKIE_PERANGKAT = "dm_dev";
const UMUR_DETIK = 365 * 24 * 60 * 60;
const POLA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Jejak {
  deviceHash: string;
  ipHash: string | null;
  /** Diisi bila cookie belum ada: harus dipasang di respons. */
  cookieBaru: string | null;
}

export function bacaJejak(request: NextRequest): Jejak {
  const lama = request.cookies.get(COOKIE_PERANGKAT)?.value;
  const nilai = lama && POLA.test(lama) ? lama : randomUUID();
  const ip = ambilIp(request);
  return {
    deviceHash: hashIp(`perangkat:${nilai}`),
    ipHash: ip ? hashIp(ip) : null,
    cookieBaru: nilai === lama ? null : nilai,
  };
}

export function pasangCookiePerangkat(response: NextResponse, jejak: Jejak): void {
  if (!jejak.cookieBaru) return;
  response.cookies.set(COOKIE_PERANGKAT, jejak.cookieBaru, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: UMUR_DETIK,
  });
}

/** Best-effort: kegagalan mencatat tidak pernah menggagalkan login atau pendaftaran. */
export async function catatJejakLogin(userId: string, jejak: Jejak): Promise<void> {
  const terakhir_terlihat = new Date().toISOString();
  const tulis = async (tabel: string, kolom: string, hash: string) => {
    try {
      const { error } = await supabaseServer
        .from(tabel)
        .upsert({ user_id: userId, [kolom]: hash, terakhir_terlihat }, { onConflict: `user_id,${kolom}` });
      // Hanya kode galat: detail Postgres bisa memuat isi baris.
      if (error) console.error(`[perangkat] catat ${tabel} gagal (${error.code ?? "tanpa kode"}).`);
    } catch {
      console.error(`[perangkat] catat ${tabel} gagal.`);
    }
  };
  await tulis("user_devices", "device_hash", jejak.deviceHash);
  if (jejak.ipHash) await tulis("user_login_ips", "ip_hash", jejak.ipHash);
}
