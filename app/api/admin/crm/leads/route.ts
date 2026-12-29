import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, requireAdminAktif } from "@/lib/admin/enrollmentManual";
import { daftarCrm, hubungi, ubahKontak } from "@/lib/admin/crmLead";
import { CATATAN_KONTAK_MAX, SEGMEN, STATUS_KONTAK, type Segmen, type StatusKontak } from "@/lib/shared/crmLead";

/** Analytics > Leads: GET daftar, POST hubungi / ubah status & catatan. Khusus Admin aktif. */

const jawab = (isi: object, status = 200) => NextResponse.json(isi, { status, headers: { "Cache-Control": "no-store" } });
const galat = (error: string, status: number) => jawab({ success: false, error }, status);
const statusSah = (v: unknown): v is StatusKontak => (STATUS_KONTAK as readonly unknown[]).includes(v);
const KUNCI_RE = /^([ul]):([0-9a-f-]{36})$/i;

export async function GET(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);

  const p = request.nextUrl.searchParams;
  const segmen = p.get("segmen");
  const status = p.get("status");
  try {
    const hasil = await daftarCrm({
      segmen: (SEGMEN as readonly unknown[]).includes(segmen) ? (segmen as Segmen) : "semua",
      status: statusSah(status) ? status : null,
      q: (p.get("q") ?? "").slice(0, 100),
      halaman: Number.parseInt(p.get("halaman") ?? "1", 10) || 1,
    });
    return jawab({ success: true, ...hasil });
  } catch (e) {
    console.error("[crm] daftar gagal:", e);
    return galat("Gagal memuat leads. Coba lagi nanti.", 500);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return galat(auth.error, auth.status);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const cocok = typeof body?.kunci === "string" ? KUNCI_RE.exec(body.kunci) : null;
  if (!body || !cocok) return galat("Permintaan tidak valid.", 400);
  const [, jenis, id] = cocok;

  try {
    if (body.aksi === "hubungi") {
      const r = await hubungi(auth.adminId, body.kunci as string, String(body.templat ?? ""));
      return r.ok ? jawab({ success: true, url: r.url, status: r.statusKontak }) : galat(r.error, r.status);
    }
    if (body.aksi !== "ubah") return galat("Permintaan tidak valid.", 400);
    const { status, catatan } = body;
    if (status !== undefined && !statusSah(status)) return galat("Status tidak valid.", 400);
    if (catatan !== undefined && (typeof catatan !== "string" || [...catatan].length > CATATAN_KONTAK_MAX)) {
      return galat(`Catatan maksimal ${CATATAN_KONTAK_MAX} karakter.`, 400);
    }
    if (status === undefined && catatan === undefined) return galat("Tidak ada perubahan yang dikirim.", 400);
    const r = await ubahKontak(
      auth.adminId,
      "ubah",
      { userId: jenis === "u" ? id : null, leadId: jenis === "l" ? id : null },
      { status, catatan },
    );
    return r.ok ? jawab({ success: true, status: r.statusKontak }) : galat(r.error, r.status);
  } catch (e) {
    console.error("[crm] aksi gagal:", e);
    return galat("Gagal menyimpan. Coba lagi nanti.", 500);
  }
}
