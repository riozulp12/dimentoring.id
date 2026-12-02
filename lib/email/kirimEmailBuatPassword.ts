import "server-only";
import { Resend } from "resend";
import { buatEmailBuatPassword } from "@/lib/email/templateEmail";

/**
 * Email "Buat password" untuk akun Google lewat Resend. Tautannya tautan reset
 * password yang sudah ada; pengirim mencatat sendiri alasan kegagalannya.
 */

const FROM_ADDRESS = "Dimentoring <noreply@dimentoring.id>";

export type KirimEmailBuatPasswordResult = { success: true } | { success: false; error: string };

export async function kirimEmailBuatPassword({
  email,
  nama,
  resetLink,
}: {
  email: string;
  nama: string;
  resetLink: string;
}): Promise<KirimEmailBuatPasswordResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("[kirimEmailBuatPassword] RESEND_API_KEY belum diset.");
    return { success: false, error: "Layanan email belum dikonfigurasi." };
  }

  try {
    const isi = buatEmailBuatPassword({ nama, resetLink });
    const { error } = await new Resend(apiKey).emails.send({
      from: FROM_ADDRESS,
      to: [email],
      subject: isi.subjek,
      html: isi.html,
      text: isi.teks,
    });
    if (error) {
      console.error("[kirimEmailBuatPassword] Resend menolak pengiriman:", error);
      return { success: false, error: "Gagal mengirim email." };
    }
    return { success: true };
  } catch (error) {
    console.error("[kirimEmailBuatPassword] Gagal terhubung ke Resend:", error);
    return { success: false, error: "Gagal mengirim email." };
  }
}
