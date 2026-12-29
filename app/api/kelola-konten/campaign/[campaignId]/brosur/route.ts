import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import { BUCKET_BROSUR, MAKS_BYTE_BROSUR, periksaBrosur } from "@/lib/shared/campaignBrosur";
import { hapusBrosur } from "@/lib/admin/brosurCampaign";

/** Unggah/ganti (POST) dan hapus (DELETE) brosur pop-up campaign. Khusus Admin. */

type Konteks = { params: Promise<{ campaignId: string }> };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

async function siapkan(request: NextRequest, { params }: Konteks) {
  const session = await bacaSesi(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return { error: errorResponse("Belum login.", 401) };
  if (session.role !== "admin") return { error: errorResponse("Cuma Admin yang bisa mengelola campaign.", 403) };

  const { campaignId } = await params;
  const { data, error } = await supabaseServer
    .from("landing_campaign")
    .select("id, brosur_path")
    .eq("id", campaignId)
    .maybeSingle();
  if (error) {
    console.error("[campaign/brosur] baca campaign gagal:", error);
    return { error: errorResponse("Gagal memuat campaign. Coba lagi nanti.", 500) };
  }
  if (!data) return { error: errorResponse("Campaign tidak ditemukan.", 404) };
  return { id: campaignId, lama: data.brosur_path as string | null };
}

export async function POST(request: NextRequest, konteks: Konteks) {
  const s = await siapkan(request, konteks);
  if (s.error) return s.error;

  // Tolak badan raksasa sebelum dibaca (64 KB = ruang pembungkus multipart).
  if (Number(request.headers.get("content-length") ?? 0) > MAKS_BYTE_BROSUR + 64 * 1024) {
    return errorResponse("Ukuran brosur maksimal 2 MB. Perkecil gambar lalu unggah lagi.", 413);
  }
  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return errorResponse("Request harus multipart/form-data.", 400);
  }
  if (!(file instanceof File)) return errorResponse("Berkas brosur tidak ditemukan.", 400);

  const isi = new Uint8Array(await file.arrayBuffer());
  const hasil = periksaBrosur(isi, file.type);
  if (!hasil.ok) return errorResponse(hasil.error, 400);

  const path = `${randomUUID()}.${hasil.ext}`;
  const bucket = supabaseServer.storage.from(BUCKET_BROSUR);
  const unggah = await bucket.upload(path, isi, { contentType: hasil.mime, upsert: false });
  if (unggah.error) {
    console.error("[campaign/brosur] unggah gagal:", unggah.error);
    return errorResponse("Gagal mengunggah brosur. Coba lagi nanti.", 500);
  }

  const { error } = await supabaseServer.from("landing_campaign").update({ brosur_path: path }).eq("id", s.id);
  if (error) {
    console.error("[campaign/brosur] simpan path gagal:", error);
    await hapusBrosur(path);
    return errorResponse("Brosur gagal disimpan ke campaign. Coba lagi nanti.", 500);
  }
  await hapusBrosur(s.lama);

  return NextResponse.json({ success: true, brosurUrl: bucket.getPublicUrl(path).data.publicUrl });
}

export async function DELETE(request: NextRequest, konteks: Konteks) {
  const s = await siapkan(request, konteks);
  if (s.error) return s.error;

  const { error } = await supabaseServer.from("landing_campaign").update({ brosur_path: null }).eq("id", s.id);
  if (error) {
    console.error("[campaign/brosur] hapus path gagal:", error);
    return errorResponse("Gagal menghapus brosur. Coba lagi nanti.", 500);
  }
  await hapusBrosur(s.lama);
  return NextResponse.json({ success: true });
}
