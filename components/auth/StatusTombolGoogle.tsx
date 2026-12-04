import type { StatusGis } from "@/lib/shared/googleGis";

/** Isi pengganti selama tombol Google asli belum ada, supaya areanya tidak pernah kosong. */
export default function StatusTombolGoogle({ status, onCobaLagi }: { status: StatusGis; onCobaLagi?: () => void }) {
  if (status === "siap") return null;
  if (status === "memuat") {
    return (
      <p role="status" className="flex min-h-10 w-full items-center justify-center text-center text-sm text-[#7E7C7C]">
        Memuat tombol Google...
      </p>
    );
  }
  return (
    <div role="status" className="flex w-full flex-col items-center gap-1 text-center">
      <p className="text-sm text-[#7E7C7C]">
        Tombol Google belum bisa dimuat. Cek koneksi atau pemblokir iklan, lalu coba lagi.
      </p>
      <button type="button" onClick={onCobaLagi} className="min-h-11 text-sm font-medium text-primary hover:underline">
        Coba lagi
      </button>
    </div>
  );
}
