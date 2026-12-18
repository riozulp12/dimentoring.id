import KirimUlang from "@/components/auth/KirimUlang";
import { PESAN_PERLU_VERIFIKASI } from "@/lib/shared/verifikasiEmail";

/** Ajakan verifikasi di Latihan untuk akun yang emailnya belum terbukti. */
export default function BannerVerifikasi() {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-black">{PESAN_PERLU_VERIFIKASI}</h2>
      <p className="text-sm text-black">
        Kami kirim tautannya ke email akunmu. Sesudah diklik, muat ulang halaman ini. Cek juga folder spam.
      </p>
      <KirimUlang lanjut="/latihan/subtes" label="Kirim email verifikasi" />
    </section>
  );
}
