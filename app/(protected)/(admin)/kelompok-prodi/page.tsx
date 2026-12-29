import { redirect } from "next/navigation";

/** Alamat lama; akses dijaga di /prodi. */
export default function KelompokProdiPage() {
  redirect("/prodi?tab=kelompok");
}
