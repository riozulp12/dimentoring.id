import "server-only";
import { Resend } from "resend";
import { buatEmailPasswordDiganti } from "@/lib/email/templateEmail";

/**
 * Pemberitahuan "Passwordmu baru saja diganti" lewat Resend. Tanpa tautan
 * sensitif. Kegagalan hanya dicatat dan dikembalikan sebagai hasil — pemanggil
 * tidak boleh menggagalkan penggantian password karenanya.
 */

const FROM_ADDRESS = "Dimentoring <noreply@dimentoring.id>";

export type KirimEmailPasswordDigantiResult = { success: true } | { success: false; error: string };

export async function kirimEmailPasswordDiganti({
  email,
  nama,
}: {
  email: string;
  nama: string;
}): Promise<KirimEmailPasswordDigantiResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("[kirimEmailPasswordDiganti] RESEND_API_KEY belum diset.");
    return { success: false, error: "Layanan email belum dikonfigurasi." };
  }

  try {
    const isi = buatEmailPasswordDiganti({ nama });
    const { error } = await new Resend(apiKey).emails.send({
      from: FROM_ADDRESS,
      to: [email],
      subject: isi.subjek,
      html: isi.html,
      text: isi.teks,
    });
    if (error) {
      console.error("[kirimEmailPasswordDiganti] Resend menolak pengiriman:", error);
      return { success: false, error: "Gagal mengirim email pemberitahuan." };
    }
    return { success: true };
  } catch (error) {
    console.error("[kirimEmailPasswordDiganti] Gagal terhubung ke Resend:", error);
    return { success: false, error: "Gagal mengirim email pemberitahuan." };
  }
}
