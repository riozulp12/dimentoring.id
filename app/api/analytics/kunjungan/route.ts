import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { catatLaju, tolakLintasSitus } from "@/lib/latihan/http";
import { ambilIp } from "@/lib/shared/rateLimit";
import { tanggalWib } from "@/lib/shared/hariWib";
import { agenBot } from "@/lib/analytics/bot";
import { sidikPengunjung } from "@/lib/analytics/sidikPengunjung";

/**
 * Satu kunjungan per sesi browser. Peran ditentukan dari sesi; Admin, Mentor,
 * bot, prefetch, dan pengirim sinyal GPC/DNT tidak dihitung. Selalu 204.
 * Yang ditulis hanya sidik harian; IP/user agent mentah tidak disimpan/dicatat.
 */
const BATAS_PER_IP = 600;
const JENDELA_DETIK = 10 * 60;

export async function POST(request: NextRequest) {
  const selesai = () => new NextResponse(null, { status: 204 });
  try {
    const h = request.headers;
    if (tolakLintasSitus(request)) return selesai();
    if (h.get("sec-gpc") === "1" || h.get("dnt") === "1") return selesai();
    if (/prefetch/i.test(`${h.get("sec-purpose")} ${h.get("purpose")}`) || h.has("next-router-prefetch")) return selesai();
    const agen = h.get("user-agent");
    const rahasia = process.env.SESSION_SECRET;
    if (agenBot(agen) || !rahasia) return selesai();

    const sesi = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    if (sesi && sesi.role !== "student") return selesai();

    const tanggal = tanggalWib();
    const ip = ambilIp(request) ?? "tidak-diketahui";
    // Kunci batas laju juga berganti tiap hari (sidik IP saja).
    if ((await catatLaju(`kunjungan:ip:${sidikPengunjung(rahasia, tanggal, ip, "")}`, BATAS_PER_IP, JENDELA_DETIK)) !== true) {
      return selesai();
    }
    const { error } = await supabaseServer.rpc("pengunjung_catat", {
      p_tanggal: tanggal,
      p_sidik: sidikPengunjung(rahasia, tanggal, ip, agen as string),
      p_peran: sesi ? "siswa" : "pengunjung",
    });
    // Hanya kode galat: detail Postgres bisa memuat isi baris.
    if (error) console.error(`[analytics/kunjungan] simpan gagal (${error.code ?? "tanpa kode"}).`);
  } catch {
    console.error("[analytics/kunjungan] gagal.");
  }
  return selesai();
}
