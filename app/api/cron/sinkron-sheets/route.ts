import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { KOLOM_TAB, TAB_PER_SPREADSHEET, susunTab, type Sel, type TabSinkron } from "@/lib/shared/sinkronSheets";
import { bacaDataSinkron } from "@/lib/sinkron/bacaData";
import { ambilToken, tulisSpreadsheet } from "@/lib/sinkron/googleSheets";

/** Vercel Cron harian 02.00 UTC (09.00 WIB), vercel.json. */
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const VARIABEL = ["CRON_SECRET", "GOOGLE_SERVICE_ACCOUNT_JSON", "SHEETS_ID_LEADS", "SHEETS_ID_SISWA"] as const;

function cocok(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(request: NextRequest) {
  const rahasia = process.env.CRON_SECRET;
  // Tanpa CRON_SECRET tidak ada yang bisa diperiksa; selebihnya nama variabel hanya untuk pemanggil sah.
  if (rahasia && !cocok(request.headers.get("authorization") ?? "", `Bearer ${rahasia}`)) {
    return NextResponse.json({ error: "Tidak diizinkan." }, { status: 401 });
  }
  const kurang = VARIABEL.filter((v) => !process.env[v]);
  if (kurang.length > 0) {
    return NextResponse.json({ error: `Variabel lingkungan belum diisi: ${kurang.join(", ")}` }, { status: 500 });
  }

  try {
    // Seluruh pembacaan selesai sebelum Google disentuh.
    const { tab, tidakMasuk } = susunTab(await bacaDataSinkron(), new Date());
    const token = await ambilToken(process.env.GOOGLE_SERVICE_ACCOUNT_JSON!);
    for (const [variabel, daftar] of Object.entries(TAB_PER_SPREADSHEET)) {
      const isi: Partial<Record<TabSinkron, Sel[][]>> = {};
      for (const t of daftar) isi[t] = [KOLOM_TAB[t], ...tab[t]];
      await tulisSpreadsheet(token, process.env[variabel]!, isi);
    }
    const jumlah = { ...Object.fromEntries(Object.entries(tab).map(([nama, baris]) => [nama, baris.length])), tidakMasuk };
    console.log("[sinkron-sheets] berhasil:", JSON.stringify(jumlah));
    return NextResponse.json(jumlah);
  } catch (galat) {
    console.error("[sinkron-sheets] gagal:", galat instanceof Error ? galat.message : "galat tak dikenal");
    return NextResponse.json({ error: "Sinkron gagal. Lihat log server." }, { status: 500 });
  }
}
