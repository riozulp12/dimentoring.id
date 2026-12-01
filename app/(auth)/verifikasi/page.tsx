import type { Metadata } from "next";
import { safeInternalPath } from "@/lib/auth/safeInternalPath";
import { verifikasiEmailAktif } from "@/lib/auth/verifikasiEmail";
import KonfirmasiEmail from "./KonfirmasiEmail";
import VerifikasiClient from "./VerifikasiClient";

export const metadata: Metadata = {
  title: "Verifikasi Akun | Dimentoring.id",
  robots: { index: false },
  // Token ada di alamat halaman: jangan ikut terkirim sebagai referrer.
  referrer: "no-referrer",
};

export default async function VerifikasiPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; token?: string; lanjut?: string }>;
}) {
  const params = await searchParams;

  // Tautan dari email (saklar nyala). Selain itu halaman lama, tanpa perubahan.
  if (verifikasiEmailAktif() && params.token) {
    return <KonfirmasiEmail token={params.token} lanjut={safeInternalPath(params.lanjut)} />;
  }

  return <VerifikasiClient email={params.email ?? ""} />;
}
