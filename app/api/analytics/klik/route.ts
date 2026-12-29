import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { bacaBody, catatLaju, tolakLintasSitus } from "@/lib/latihan/http";
import { ambilIp, hashIp } from "@/lib/shared/rateLimit";
import { DAFTAR_KUNCI, MAKS_KUNCI, MAKS_PER_KUNCI } from "@/lib/analytics/kunciMenu";

/**
 * Terima kiriman klik menu. Yang disimpan hanya penghitung harian per kunci dan
 * peran ('siswa' | 'pengunjung', ditentukan di sini dari sesi); Admin dan Mentor
 * tidak dihitung. Apa pun hasilnya balas 204. User agent hanya dibaca untuk
 * menyaring bot, IP hanya untuk batas laju (HMAC, seperti rute lain).
 */

// Tinggi: satu sekolah bisa berbagi satu IP; satu perangkat paling banyak ~4 kiriman/menit.
const BATAS_PER_IP = 300;
const JENDELA_DETIK = 10 * 60;
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|curl|wget|python|httpclient|monitor/i;

export async function POST(request: NextRequest) {
  const selesai = () => new NextResponse(null, { status: 204 });
  try {
    if (tolakLintasSitus(request)) return selesai();
    const agen = request.headers.get("user-agent");
    if (!agen || BOT.test(agen)) return selesai();

    const body = await bacaBody(request);
    if (!body || body === "terlalu_besar") return selesai();
    const klik = body.klik;
    if (typeof klik !== "object" || klik === null || Array.isArray(klik)) return selesai();
    const entri = Object.entries(klik);
    if (entri.length > MAKS_KUNCI) return selesai();
    const sah = Object.fromEntries(
      entri
        .filter(([k, n]) => DAFTAR_KUNCI.has(k) && Number.isInteger(n) && (n as number) > 0)
        .map(([k, n]) => [k, Math.min(n as number, MAKS_PER_KUNCI)]),
    );
    if (Object.keys(sah).length === 0) return selesai();

    const sesi = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    if (sesi && sesi.role !== "student") return selesai();

    if ((await catatLaju(`klik:ip:${hashIp(ambilIp(request) ?? "tidak-diketahui")}`, BATAS_PER_IP, JENDELA_DETIK)) !== true) {
      return selesai();
    }
    const { error } = await supabaseServer.rpc("klik_menu_tambah", { p_peran: sesi ? "siswa" : "pengunjung", p_klik: sah });
    if (error) console.error("[analytics/klik] simpan gagal:", error.message);
  } catch (galat) {
    console.error("[analytics/klik] gagal:", galat instanceof Error ? galat.message : "tidak dikenal");
  }
  return selesai();
}
