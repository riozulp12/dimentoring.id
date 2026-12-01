import type { Terhalang as DataTerhalang } from "@/lib/latihan/halaman";

export default function Terhalang({ status }: DataTerhalang) {
  return (
    <p role="alert" className="rounded-[16px] border border-danger-line bg-danger-soft p-4 text-sm text-danger">
      {status === "terlalu_sering"
        ? "Kamu membuka halaman ini terlalu sering. Coba lagi dalam satu jam, ya."
        : "Latihan belum bisa dimuat. Coba muat ulang halaman sebentar lagi."}
    </p>
  );
}
