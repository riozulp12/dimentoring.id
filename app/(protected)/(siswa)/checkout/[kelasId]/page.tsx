import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLE_DASHBOARD_PATH, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { bacaSesi } from "@/lib/auth/sesiAktif";
import PendaftaranDitutupNotice from "@/components/siswa/PendaftaranDitutupNotice";
import { getKelasForCheckout, getKelasSubtesOptions, isKelasSudahLunas } from "@/lib/payment/getKelasForCheckout";
import { getKetersediaanSubtes } from "@/lib/kelas/subtesTersedia";
import PageTitle from "@/components/dashboard/PageTitle";
import CheckoutForm from "@/components/siswa/CheckoutForm";
import CheckoutHeaderHarga from "@/components/siswa/CheckoutHeaderHarga";
import { getCheckoutBlockReason, isCheckoutInternalReady } from "@/lib/shared/checkoutGuard";
import { parseJadwalSlots, perluPilihJadwal } from "@/lib/shared/jadwalPilihan";
import { opsiJadwalCheckout, semuaSlotPenuh } from "@/lib/shared/slotTerisi";
import { getKetersediaanKelas } from "@/lib/jadwal/slotTerisi";
import BadgeKapasitas from "@/components/ui/BadgeKapasitas";
import { sesiPilihanAktif } from "@/lib/shared/sesiPilihanFlag";
import { kelasPrivateOnline } from "@/lib/shared/marginKelas";

/**
 * Halaman Checkout — PRD Bagian 7.5/Bagian 13 (payments, kode_promo,
 * enrollments). Wajib login (guard di sini + (protected)/layout.tsx sudah
 * memastikan session ada). Harga kelas SELALU dibaca dari server di sini,
 * bukan dikirim dari client.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CheckoutPage({ params }: { params: Promise<{ kelasId: string }> }) {
  const { kelasId } = await params;

  const cookieStore = await cookies();
  const session = await bacaSesi(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return null;
  if (session.role !== "student") {
    redirect(ROLE_DASHBOARD_PATH[session.role]);
  }

  if (!UUID_RE.test(kelasId)) {
    redirect(`/kelas?error=${encodeURIComponent("Kelas tidak ditemukan.")}`);
  }

  const kelas = await getKelasForCheckout(kelasId);
  if (!kelas) {
    redirect(`/kelas?error=${encodeURIComponent("Kelas tidak ditemukan.")}`);
  }

  // Guard server-side (fail-closed) — URL /checkout bisa diketik langsung,
  // jadi jangan cuma andalkan tombol "Daftar Sekarang". Dialihkan ke detail
  // kelas publik, yang tombolnya sudah tahu tujuan yang benar.
  if (getCheckoutBlockReason({ isReady: isCheckoutInternalReady(), linkPendaftaran: kelas.linkPendaftaran })) {
    redirect(`/program/kelas/${kelasId}`);
  }

  if (await isKelasSudahLunas(session.userId, kelasId)) {
    redirect(`/kelas/${kelasId}`);
  }

  // Pendaftaran ditutup Admin: tampilkan pesan, form TIDAK dirender (dicek setelah cek "sudah lunas" di atas supaya siswa
  // yang sudah terdaftar tetap diarahkan ke kelasnya). Server (payment/create) tetap penjaga utamanya (409).
  if (kelas.pendaftaranDitutup) {
    return (
      <>
        <PageTitle value="Checkout" />
        <PendaftaranDitutupNotice namaKelas={kelas.nama} />
      </>
    );
  }

  const subtesPool = await getKelasSubtesOptions(kelasId);
  // Kelas paket (siswa memilih subtes): tandai subtes yang belum punya mentor aktif.
  // Kalau pembacaan gagal, tampilkan semua — payment/create tetap pengaman utamanya.
  const ketersediaanSubtes =
    kelas.modePembelajaran !== "offline" && subtesPool.length > 1
      ? await getKetersediaanSubtes(kelasId, subtesPool)
      : null;
  const subtesOptions = subtesPool.map((subtes) => ({
    ...subtes,
    tersedia: ketersediaanSubtes?.subtes.find((s) => s.id === subtes.id)?.tersedia ?? true,
  }));
  // Opsi jadwal cuma dikirim kalau siswa memang perlu memilih (PRD 7.5.8).
  // Slot penuh (kelas private-online-saklar-1subtes, lib/shared/slotTerisi.ts) dinonaktifkan di dropdown.
  // Galat baca (null) → semua slot tampil terbuka; server (payment/create) tetap penjaga utama.
  const ketersediaan = await getKetersediaanKelas(kelasId);
  const statusSlot = ketersediaan?.memakaiSlot ? ketersediaan.slot : null;
  const jadwalOptions = perluPilihJadwal(kelas) ? opsiJadwalCheckout(parseJadwalSlots(kelas.jadwal), statusSlot) : [];
  const semuaJadwalPenuh = semuaSlotPenuh(statusSlot);
  // Kelas penuh (SATU aturan, lib/shared/kapasitasKelas.ts) — termasuk kapasitas manual. Galat baca = tidak
  // ditandai penuh di sini; server (payment/create) tetap penjaga utama.
  const kapasitasInfo = ketersediaan?.kapasitas ?? null;
  const kelasPenuh = kapasitasInfo?.penuh === true;

  return (
    <>
      <PageTitle value="Checkout" />
      <div className="mx-auto flex w-full max-w-[700px] flex-col gap-6 p-4 sm:gap-8 sm:p-6 lg:p-10">
        <div className="flex flex-col gap-1 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 sm:px-8 sm:py-6">
          <h1 className="text-xl font-semibold tracking-[-0.02em] text-black sm:text-2xl">{kelas.nama}</h1>
          <BadgeKapasitas info={kapasitasInfo} />
          <CheckoutHeaderHarga
            aktif={sesiPilihanAktif()}
            tipeKelas={kelas.tipeKelas}
            modePembelajaran={kelas.modePembelajaran}
            jumlahSesi={kelas.jumlahSesi}
            harga={kelas.harga}
            hargaAktif={kelas.hargaAktif}
          />
        </div>

        <CheckoutForm
          kelasId={kelas.id}
          harga={kelas.hargaAktif}
          hargaAsli={kelas.harga}
          subtesOptions={subtesOptions}
          modePembelajaran={kelas.modePembelajaran}
          jadwalOptions={jadwalOptions}
          semuaJadwalPenuh={semuaJadwalPenuh}
          kelasPenuh={kelasPenuh}
          sesiPilihan={
            // Saklar dibaca DI SERVER lalu diteruskan lewat prop; null = tampilan lama persis.
            sesiPilihanAktif() && kelasPrivateOnline(kelas.tipeKelas, kelas.modePembelajaran) && kelas.jumlahSesi
              ? { hargaNormal: kelas.harga, jumlahSesiKelas: kelas.jumlahSesi }
              : null
          }
        />
      </div>
    </>
  );
}
