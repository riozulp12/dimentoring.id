import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { NAMA_AKUN_DIHAPUS } from "@/lib/shared/akunDihapus";
import {
  AKHIRAN_AKUN_UJI,
  BATAS_BELUM_LENGKAP,
  tautanWa,
  waktuLalu,
  waktuWib,
  type DataBelumLengkap,
} from "@/lib/shared/pendaftaranBelumLengkap";

/**
 * Akun di users yang TIDAK punya satu pun baris user_roles. Embed kosong +
 * `is null` = anti-join PostgREST; nama constraint wajib disebut karena
 * user_roles punya 2 FK ke users. Pemanggil WAJIB sudah memastikan peran Admin.
 */
const KOLOM =
  "nama, email, no_wa, created_at, utm_source, permintaan_hapus_akun, user_roles!user_roles_user_id_fkey()";

interface Baris {
  nama: string | null;
  email: string;
  no_wa: string | null;
  created_at: string;
  utm_source: string | null;
  permintaan_hapus_akun: boolean | null;
}

const tanpaPeran = () => supabaseServer.from("users").select(KOLOM, { count: "exact" }).is("user_roles", null);

export async function getPendaftaranBelumLengkap(): Promise<DataBelumLengkap> {
  const pola = `%${AKHIRAN_AKUN_UJI}`;
  const terbaru = { ascending: false };
  // Dua kueri supaya akun uji tidak mengurangi jatah akun asli.
  const [asli, uji] = await Promise.all([
    tanpaPeran().not("email", "ilike", pola).order("created_at", terbaru).limit(BATAS_BELUM_LENGKAP),
    tanpaPeran().ilike("email", pola).order("created_at", terbaru).limit(BATAS_BELUM_LENGKAP),
  ]);

  const galat = asli.error ?? uji.error;
  if (galat) {
    console.error("[getPendaftaranBelumLengkap] query failed:", JSON.stringify(galat, null, 2));
    return { ok: false };
  }

  const kini = new Date();
  const susun = (data: unknown, akunUji: boolean) =>
    ((data ?? []) as Baris[]).map((b) => ({ ...b, akunUji }));
  const items = [...susun(asli.data, false), ...susun(uji.data, true)]
    .filter((b) => b.nama !== NAMA_AKUN_DIHAPUS)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .map((b) => {
      const nama = b.nama?.trim() || null;
      return {
        nama,
        email: b.email,
        dibuatTeks: waktuWib(b.created_at),
        lalu: waktuLalu(b.created_at, kini),
        sumber: b.utm_source?.trim() || null,
        tautanWa: tautanWa(b.no_wa, nama),
        mintaHapus: b.permintaan_hapus_akun === true,
        akunUji: b.akunUji,
      };
    });

  return { ok: true, items, jumlah: asli.count ?? (asli.data ?? []).length };
}
