import { redirect } from "next/navigation";

/** Rute lama. Leads sekarang tab di Analytics (yang memeriksa peran Admin). */
export default function LeadsPage() {
  redirect("/analytics?tab=leads");
}
