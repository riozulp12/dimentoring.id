import "server-only";
import { Resend } from "resend";
import { buatEmailVerifikasi, SUBJEK_VERIFIKASI } from "@/lib/email/templateEmail";
import { resolveAppBaseUrl } from "@/lib/payment/mayarLogic";
import { safeInternalPath } from "@/lib/auth/safeInternalPath";

/** Pengirim sama dengan email Reset Password (domain sudah terverifikasi di Resend). */
const FROM_ADDRESS = "Dimentoring <noreply@dimentoring.id>";

/** Kirim tautan /verifikasi?token=...&lanjut=<path internal>. false = tidak terkirim. */
export async function kirimTautanVerifikasi(isi: {
  email: string;
  nama: string;
  token: string;
  lanjut: unknown;
  asal: string;
}): Promise<boolean> {
  const url = new URL("/verifikasi", resolveAppBaseUrl(process.env.APP_BASE_URL, isi.asal));
  url.searchParams.set("token", isi.token);
  const lanjut = typeof isi.lanjut === "string" ? safeInternalPath(isi.lanjut) : null;
  if (lanjut) url.searchParams.set("lanjut", lanjut);

  const surat = buatEmailVerifikasi({ nama: isi.nama, tautan: url.toString() });
  try {
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: FROM_ADDRESS,
      to: [isi.email],
      subject: SUBJEK_VERIFIKASI,
      html: surat.html,
      text: surat.teks,
    });
    if (error) console.error("[kirimTautanVerifikasi] Resend menolak pengiriman:", error);
    return !error;
  } catch (galat) {
    console.error("[kirimTautanVerifikasi] Gagal terhubung ke Resend:", galat);
    return false;
  }
}
