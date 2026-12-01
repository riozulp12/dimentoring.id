import KirimUlang from "@/components/auth/KirimUlang";

/** Ditampilkan di halaman Login untuk akun baru yang belum mengklik tautan verifikasi. */
export default function BelumTerverifikasi({ email, lanjut }: { email: string; lanjut?: string }) {
  return (
    <div role="status" className="flex w-full flex-col gap-3 rounded-[16px] border border-primary-line bg-primary-soft p-4">
      <p className="text-sm font-semibold text-black">Emailmu belum diverifikasi</p>
      <p className="text-sm text-black">Buka email dari kami lalu klik tombolnya. Cek juga folder spam, ya.</p>
      <KirimUlang email={email} lanjut={lanjut} />
    </div>
  );
}
