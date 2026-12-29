import type { Metadata } from "next";
// Font dibundel lewat paket (tanpa unduhan ke Google Fonts saat build). Variabel CSS --font-geist-* didefinisikan di globals.css.
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "./globals.css";
import MetaPixel from "@/components/analytics/MetaPixel";
import PencatatKlik from "@/components/analytics/PencatatKlik";
import PencatatKunjungan from "@/components/analytics/PencatatKunjungan";

export const metadata: Metadata = {
  title: "Dimentoring.id - Bertumbuh Bersama Menuju PTN Impian",
  description:
    "Platform bimbingan belajar untuk siswa SMA dan gap year, membantu persiapan SNBP, SNBT, TKA, dan Ujian Mandiri menuju PTN impian.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col">
        {children}
        <MetaPixel />
        <PencatatKlik />
        <PencatatKunjungan />
      </body>
    </html>
  );
}
