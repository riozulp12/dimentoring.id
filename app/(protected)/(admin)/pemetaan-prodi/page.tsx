import { redirect } from "next/navigation";

/** Alamat lama; akses dijaga di /prodi. */
export default function PemetaanProdiPage() {
  redirect("/prodi?tab=pemetaan");
}
