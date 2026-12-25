import type { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { bacaBody, tolakLintasSitus } from "@/lib/latihan/http";
import { layaniPembahasan } from "@/lib/ruangMentor/inti";
import { depsRuang } from "@/lib/ruangMentor/data";

/** POST { soalId } -> kunci + pembahasan SATU soal. Izin, batas laju, dan log diperiksa di layaniPembahasan. */
export async function POST(request: NextRequest) {
  const lintas = tolakLintasSitus(request);
  if (lintas) return lintas;
  const sesi = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const body = await bacaBody(request);
  return layaniPembahasan(sesi, typeof body === "object" ? body?.soalId : undefined, depsRuang);
}
