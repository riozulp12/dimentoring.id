import KirimUlang from "@/components/auth/KirimUlang";
import { JEDA_KIRIM_ULANG_DETIK, MASA_TAUTAN_JAM } from "@/lib/shared/verifikasiEmail";

/** Kondisi sesudah daftar saat verifikasi email aktif. Bukan layar galat. */
export default function CekEmail({
  email,
  terkirim,
  lanjut,
  onGantiEmail,
}: {
  email: string;
  terkirim: boolean;
  lanjut?: string;
  onGantiEmail?: () => void;
}) {
  return (
    <section className="flex w-full flex-col items-center gap-4 text-center">
      <h1 className="text-xl font-semibold text-black sm:text-2xl">Cek emailmu</h1>
      <p className="text-sm text-black">
        {terkirim ? "Kami kirim tautan verifikasi ke" : "Akunmu sudah dibuat, tapi email ke alamat ini belum terkirim:"}{" "}
        <span className="font-semibold break-all">{email}</span>
      </p>
      <p className="text-sm text-muted">
        {terkirim
          ? `Klik tombol di email itu untuk melanjutkan. Belum ada? Cek folder spam atau promosi. Tautannya berlaku ${MASA_TAUTAN_JAM} jam.`
          : "Tekan tombol di bawah untuk mengirimnya lagi, ya."}
      </p>
      <KirimUlang email={email} lanjut={lanjut} jedaAwal={terkirim ? JEDA_KIRIM_ULANG_DETIK : 0} />
      <button type="button" onClick={onGantiEmail} className="min-h-11 text-sm font-medium text-primary hover:underline">
        Salah email? Daftar ulang
      </button>
    </section>
  );
}
