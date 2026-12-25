import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { SESSION_COOKIE_NAME, requireAdminAktif } from "@/lib/admin/enrollmentManual";
import { bacaBody, tolakLintasSitus } from "@/lib/latihan/http";
import { isUuid, json, pathSah, periksaPermintaanUnggah, rapikanDeskripsi, rapikanJudul, rapikanUrutan, simpanUnggahan } from "@/lib/ruangMentor/inti";
import { BUCKET_MATERI, depsRuang } from "@/lib/ruangMentor/data";

export const runtime = "nodejs";

async function masuk(request: NextRequest) {
  const lintas = tolakLintasSitus(request);
  if (lintas) return { tolak: lintas };
  const auth = await requireAdminAktif(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!auth.ok) return { tolak: json({ error: auth.error }, auth.status) };
  const body = await bacaBody(request);
  if (!body || body === "terlalu_besar") return { tolak: json({ error: "Permintaan tidak valid." }, 400) };
  return { adminId: auth.adminId, body };
}

/**
 * aksi "siapkan": { subtesId, namaBerkas, ukuran } -> { path, url }. Browser mengunggah LANGSUNG ke bucket
 * privat lewat signed upload (body fungsi Vercel dibatasi 4,5 MB); path acak buatan server.
 * aksi "simpan": { subtesId, path, judul, deskripsi, urutan } -> berkasnya diperiksa (ukuran, %PDF) lalu dicatat.
 */
export async function POST(request: NextRequest) {
  const m = await masuk(request);
  if (m.tolak) return m.tolak;
  const { body, adminId } = m;
  const subtesId = body.subtesId;
  if (!isUuid(subtesId)) return json({ error: "Pilih subtes dulu." }, 400);
  const storage = supabaseServer.storage.from(BUCKET_MATERI);

  if (body.aksi === "siapkan") {
    const p = periksaPermintaanUnggah(body.namaBerkas, body.ukuran);
    if (!p.ok) return json({ error: p.error }, p.status);
    const { data, error } = await storage.createSignedUploadUrl(`${subtesId}/${randomUUID()}.pdf`);
    if (error || !data) {
      console.error("[materi-subtes] siapkan unggahan gagal:", error);
      return json({ error: "Unggahan belum bisa disiapkan. Coba lagi." }, 500);
    }
    return json({ path: data.path, url: data.signedUrl, namaBerkas: p.nama });
  }

  const judul = rapikanJudul(body.judul);
  if (body.aksi !== "simpan" || !judul || !pathSah(body.path, subtesId)) return json({ error: "Permintaan tidak valid." }, 400);
  return simpanUnggahan(
    adminId,
    { subtesId, path: body.path, judul, deskripsi: rapikanDeskripsi(body.deskripsi), urutan: rapikanUrutan(body.urutan) },
    {
      unduh: depsRuang.unduh,
      async hapus(path) {
        const { error } = await storage.remove([path]);
        if (error) console.error("[materi-subtes] hapus berkas gagal:", error);
      },
      async sisip(baris) {
        const { error } = await supabaseServer.from("materi_subtes").insert(baris);
        if (error) console.error("[materi-subtes] simpan gagal:", error);
        // 23505 = path_storage sudah ada di tabel.
        return !error ? "ok" : error.code === "23505" ? "ganda" : "gagal";
      },
    },
  );
}

/** { id, judul?, deskripsi?, urutan?, status?, arsipkan? } */
export async function PATCH(request: NextRequest) {
  const m = await masuk(request);
  if (m.tolak) return m.tolak;
  const { body } = m;
  if (!isUuid(body.id)) return json({ error: "Permintaan tidak valid." }, 400);
  const ubah: Record<string, unknown> = { diperbarui_pada: new Date().toISOString() };
  if (body.judul !== undefined) {
    const judul = rapikanJudul(body.judul);
    if (!judul) return json({ error: "Judul wajib diisi." }, 400);
    ubah.judul = judul;
  }
  if (body.deskripsi !== undefined) ubah.deskripsi = rapikanDeskripsi(body.deskripsi);
  if (body.urutan !== undefined) ubah.urutan = rapikanUrutan(body.urutan);
  if (body.status === "draft" || body.status === "terbit") ubah.status = body.status;
  if (body.arsipkan === true) ubah.diarsipkan_pada = ubah.diperbarui_pada;
  const { error } = await supabaseServer.from("materi_subtes").update(ubah).eq("id", body.id);
  if (error) {
    console.error("[materi-subtes] ubah gagal:", error);
    return json({ error: "Gagal menyimpan perubahan." }, 500);
  }
  return json({});
}
