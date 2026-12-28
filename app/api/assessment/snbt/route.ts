import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { hasilTamuTerkunci } from "@/lib/assessment/aksesHasil";
import { idPilihan, susunPengajuan, type ProdiRow } from "@/lib/assessment/snbt/pengajuan";
import { muatKonfigurasiAktif } from "@/lib/assessment/snbt/server";
import { generateAssessmentNote } from "@/lib/ai/generateNote";
import { keketatanSnbt } from "@/lib/assessment/snbt/persaingan";
import { muatDataFormSnbt } from "@/lib/assessment/dataHalaman";
import { TRIAL_COOKIE_MAX_AGE_SECONDS, TRIAL_COOKIE_NAME } from "@/lib/assessment/trial";
import { bacaAtribusi } from "@/lib/shared/atribusi";
import { tahanLajuAssessmentTamu } from "@/lib/latihan/http";

/**
 * Assessment SNBT tahap 1: perkiraan tingkat persaingan per pilihan prodi. Bisa
 * diakses tamu (BR-29), jatah gratis dihitung bersama jalur lain.
 */
function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

export const dynamic = "force-dynamic";

/** Data formulir, diambil saat tab SNBT dibuka. Isinya data publik, tanpa data pengguna. */
export async function GET() {
  const data = await muatDataFormSnbt();
  if (!data) return errorResponse("Assessment SNBT belum bisa dimuat. Coba lagi nanti.", 503);
  return NextResponse.json({ success: true, ...data });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Body request harus JSON yang valid.", 400);
  }
  const ids = idPilihan(body);
  if (!ids) return errorResponse("Pilihan program studi tidak valid.", 400);

  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    const tahan = await tahanLajuAssessmentTamu(request);
    if (tahan) return tahan;
  }

  const cfg = await muatKonfigurasiAktif();
  if (!cfg) return errorResponse("Assessment SNBT belum dibuka.", 503);

  const { data: prodi, error: prodiError } = await supabaseServer
    .from("ptn_jurusan")
    .select(
      "id, nama_universitas, nama_jurusan, jenjang, rumpun, kuota_tahun_berjalan, jumlah_peminat_tahun_lalu, tahun_data, rata_rata_nilai_diterima",
    )
    .in("id", ids)
    .eq("jalur", "snbt")
    .eq("tahun_data", cfg.snapshotData.tahun_daya_tampung);
  if (prodiError) {
    console.error("[assessment/snbt] query ptn_jurusan gagal:", prodiError);
    return errorResponse("Gagal memuat data program studi. Coba lagi nanti.", 500);
  }

  const hasil = susunPengajuan(body, cfg, (prodi ?? []) as ProdiRow[]);
  if (!hasil.ok) return errorResponse(hasil.error, 400);

  const userId = session?.userId ?? null;
  const trialLama = request.cookies.get(TRIAL_COOKIE_NAME)?.value ?? null;
  const trialId = userId ? null : (trialLama ?? randomUUID());
  const atribusi = bacaAtribusi(request.cookies);

  const { data: id, error: simpanError } = await supabaseServer.rpc("simpan_assessment_snbt", {
    p_assessment: {
      user_id: userId,
      anonymous_trial_id: trialId,
      jalur: "snbt",
      input_data: hasil.data.inputData,
      utm_source: atribusi?.utm_source ?? null,
      utm_medium: atribusi?.utm_medium ?? null,
      utm_campaign: atribusi?.utm_campaign ?? null,
    },
    p_snbt: hasil.data.snbt,
    p_pilihan: hasil.data.pilihan,
    p_skor: [], // diisi Tahap 2
  });
  if (simpanError || typeof id !== "string") {
    console.error("[assessment/snbt] simpan gagal:", simpanError);
    return errorResponse("Gagal menyimpan hasil Assessment. Coba lagi nanti.", 500);
  }

  // Catatan pelengkap (BR-30, prompt anonim): kegagalannya tidak menggagalkan submit.
  try {
    const noteAi = await generateAssessmentNote({
      jalur: "snbt",
      pilihan: hasil.data.pilihan.map((p) => ({
        jurusan: p.nama_jurusan,
        ptn: p.nama_universitas,
        keketatanLabel: keketatanSnbt(p.peminat, p.daya_tampung)?.label ?? null,
        keketatanSkor: keketatanSnbt(p.peminat, p.daya_tampung)?.score ?? null,
      })),
    });
    const { error } = await supabaseServer.from("assessments").update({ note_ai: noteAi }).eq("id", id);
    if (error) console.error("[assessment/snbt] update note_ai gagal:", error);
  } catch (error) {
    console.error("[assessment/snbt] generate/simpan note_ai gagal:", error);
  }

  let redirectTo = `/assessment/hasil/${id}`;
  if (trialId && (await hasilTamuTerkunci(trialId, id)) === true) redirectTo = `/daftar?pending_assessment=${id}`;

  const response = NextResponse.json({ success: true, assessmentId: id, redirectTo }, { status: 201 });
  if (trialId && !trialLama) {
    response.cookies.set(TRIAL_COOKIE_NAME, trialId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: TRIAL_COOKIE_MAX_AGE_SECONDS,
    });
  }
  return response;
}
