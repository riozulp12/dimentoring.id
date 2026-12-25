import type { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { layaniBerkas } from "@/lib/ruangMentor/inti";
import { depsRuang } from "@/lib/ruangMentor/data";

export const runtime = "nodejs";

/** Bytes PDF untuk penampil (dialirkan). Tidak pernah memberi URL Storage ke browser. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sesi = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  return layaniBerkas(sesi, (await params).id, request.headers.get("x-buka-materi"), depsRuang);
}
