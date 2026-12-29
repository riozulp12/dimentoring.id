import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, requireAdminAktif } from "@/lib/admin/enrollmentManual";
import { daftarTemplat } from "@/lib/admin/crmLead";
import { supabaseServer } from "@/lib/supabase/server";
import { TEMPLAT_ISI_MAX, TEMPLAT_KODE_RE, TEMPLAT_NAMA_MAX } from "@/lib/shared/crmLead";

/** Templat WhatsApp: GET daftar, POST buat/ubah/nonaktifkan. Khusus Admin aktif. */

const galat = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });

export async function GET(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);
  try {
    return NextResponse.json({ success: true, templat: await daftarTemplat() });
  } catch (e) {
    console.error("[crm] templat gagal dimuat:", e);
    return galat("Gagal memuat templat.", 500);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);

  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const nama = typeof b?.nama === "string" ? b.nama.trim() : "";
  const isi = typeof b?.isi === "string" ? b.isi.trim() : "";
  const kode = typeof b?.kode === "string" ? b.kode : "";
  const urutan = Number(b?.urutan ?? 0);
  if (!TEMPLAT_KODE_RE.test(kode)) return galat("Kode: 2-40 huruf kecil, angka, atau garis bawah.", 400);
  if (!nama || [...nama].length > TEMPLAT_NAMA_MAX) return galat(`Nama wajib, maksimal ${TEMPLAT_NAMA_MAX} karakter.`, 400);
  if (!isi || [...isi].length > TEMPLAT_ISI_MAX) return galat(`Isi wajib, maksimal ${TEMPLAT_ISI_MAX} karakter.`, 400);
  if (!Number.isInteger(urutan) || urutan < 0 || urutan > 999) return galat("Urutan 0-999.", 400);

  const { error } = await supabaseServer.rpc("templat_wa_simpan", {
    p_admin: auth.adminId,
    p_kode: kode,
    p_nama: nama,
    p_isi: isi,
    p_aktif: b?.aktif !== false,
    p_urutan: urutan,
  });
  if (error) {
    console.error("[crm] templat_wa_simpan gagal:", error);
    return galat("Gagal menyimpan templat.", error.code === "42501" ? 403 : 500);
  }
  return NextResponse.json({ success: true });
}
