import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Kebijakan Privasi & Refund digabung jadi satu halaman (/kebijakan).
  // Alamat lama diarahkan PERMANEN (308) ke bagiannya masing-masing.
  async redirects() {
    return [
      { source: "/kebijakan-privasi", destination: "/kebijakan#privasi", permanent: true },
      { source: "/kebijakan-refund", destination: "/kebijakan#refund", permanent: true },
    ];
  },
  async headers() {
    const privat = [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ];
    return [
      { source: "/ruang-mentor/:path*", headers: privat },
      { source: "/api/ruang-mentor/:path*", headers: privat },
      {
        // Halaman perantara OAuth Google — `code` di URL cuma sekali pakai
        // (PKCE), jadi respons ini tidak boleh pernah kena cache CDN/browser.
        // Kalau ke-cache, reload/navigasi ulang bisa balik ke `code` LAMA yang
        // sudah dipakai, memicu "invalid flow state" dari server Supabase.
        source: "/auth/callback",
        headers: [{ key: "Cache-Control", value: "no-store, no-cache, must-revalidate" }],
      },
      // Hasil Assessment siswa yang dibuka Admin/Mentor: jangan disimpan, jangan diindeks.
      ...["/manajemen-siswa/:siswaId/assessment", "/siswa-binaan/:userId/assessment"].map((source) => ({
        source,
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      })),
    ];
  },
  images: {
    // Avatar foto (app/api/profil/avatar/route.ts) disimpan di Supabase Storage
    // bucket "avatars" (public) dan dirender lewat next/image di components/ui/Avatar.tsx
    // — next/image menolak domain eksternal yang belum di-allowlist di sini.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
};

export default nextConfig;
