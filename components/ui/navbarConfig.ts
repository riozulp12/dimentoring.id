/** Menu navigasi publik. Modul biasa (bukan "use client") supaya server juga bisa membacanya. */
export type NavItemKey = "home" | "program" | "cek-peluang" | "mentor" | "testimonial" | "faq";

export interface NavItemConfig {
  key: NavItemKey;
  label: string;
  href: string;
  activeColor?: string;
}

// Home → landing page. Cek Peluang PTN → /assessment langsung (fitur publik
// yang sudah jalan, sengaja diberi tempat menonjol di navbar — PRD 4.3/7.4).
// Mentor/Testimonial/FAQ → anchor scroll ke section landing page yang sama
// (pakai prefix "/#" supaya tetap benar dipanggil dari halaman lain, mis.
// /assessment, bukan cuma dari "/" itu sendiri).
export const NAV_ITEMS: NavItemConfig[] = [
  { key: "home", label: "Home", href: "/" },
  { key: "cek-peluang", label: "Cek Peluang PTN", href: "/assessment" },
  { key: "testimonial", label: "Testimonial", href: "/#testimonial" },
  { key: "mentor", label: "Mentor", href: "/#mentor" },
  { key: "faq", label: "FAQ", href: "/#faq", activeColor: "#051185" },
];
