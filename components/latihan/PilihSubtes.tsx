"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import KartuBatasAkun from "@/components/latihan/KartuBatasAkun";
import BannerVerifikasi from "@/components/latihan/BannerVerifikasi";
import Turnstile from "@/components/auth/Turnstile";
import KartuMasuk from "@/components/latihan/KartuMasuk";
import { buttonClassName } from "@/components/ui/buttonClassName";
import type { SisaKuota } from "@/lib/latihan/server";
import {
  buatAlurLatihan,
  kondisiKartu,
  labelAkses,
  teksBonus,
  type AksesKartu,
  type KondisiKartu,
  type SesiBerjalan,
  type SubtesPilihan,
} from "@/lib/shared/latihan/klien";
import { SOAL_PER_LATIHAN } from "@/lib/shared/latihan/kuota";
import { formatRupiah } from "@/lib/shared/kelasDiskon";
import { tampilBarisPaketKartu, tampilKolomAksesPenuh, teksSisaGratis } from "@/lib/shared/latihan/titikMasuk";
import { isLatihanBerbayarAktif } from "@/lib/shared/latihanBerbayarFlag";

function labelKartu(kondisi: KondisiKartu, sisa: number): string {
  if (kondisi === "lanjutkan") return "Lanjutkan →";
  if (kondisi === "sudah_beli") return "Mulai latihan →";
  if (kondisi === "bonus_habis") return "Lihat akses penuh →";
  if (kondisi === "jatah_gratis") return `Latihan gratis (sisa ${sisa}) →`;
  if (kondisi === "habis") return "Buka semua soal →";
  if (kondisi === "sisa_kuota") return `Latihan gratis lagi (sisa ${sisa}) →`;
  return `Coba gratis (${SOAL_PER_LATIHAN} soal) →`;
}

const KELAS_KARTU = "flex min-h-20 w-full flex-1 gap-3 rounded-[16px] border border-line bg-white px-4 py-4 text-left transition-colors";

export default function PilihSubtes({
  subtes,
  kuota,
  siswa,
  perluKlaim,
  berjalan,
  adaJawaban,
  perluVerifikasi,
  perluCaptcha,
  dashboard,
  tampilPaket = false,
  hargaMulai = null,
}: {
  subtes: SubtesPilihan[];
  kuota: SisaKuota;
  siswa: boolean;
  perluKlaim: boolean;
  berjalan: SesiBerjalan[];
  adaJawaban: boolean;
  perluVerifikasi: boolean;
  /** Pengunjung tanpa cookie anon sah: Turnstile dulu sebelum latihan pertama. */
  perluCaptcha: boolean;
  /** Versi bersidebar: kartu mengikuti kondisi siswa dan latihan berjalan tampil di atas. */
  dashboard?: { subtesPernah: string[]; akses?: AksesKartu };
  /** Ajakan ke Paket Latihan boleh tampil (penjualan aktif atau admin); diputuskan server. */
  tampilPaket?: boolean;
  /** Harga paket termurah dari data (rupiah); null = tidak ada paket yang dijual, kolom Akses Penuh tidak tampil. */
  hargaMulai?: number | null;
}) {
  const router = useRouter();
  const [alur] = useState(() => buatAlurLatihan({ ambil: (url, init) => fetch(url, init), perluKlaim }));
  const [ditolakVerifikasi, setDitolakVerifikasi] = useState(false);
  const [batasAkun, setBatasAkun] = useState<string | null>(null);
  const [kosong, setKosong] = useState<{ id: string; teks: string; paket?: boolean } | null>(null);
  const [memuatId, setMemuatId] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [mintaMasuk, setMintaMasuk] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  /** Token Turnstile sekali pakai: sesudah dikirim, minta yang baru. */
  const [putaranCaptcha, setPutaranCaptcha] = useState(0);
  const kunciSitus = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
  const pakaiCaptcha = perluCaptcha && kunciSitus !== "";
  const kotakMasuk = useRef<HTMLDivElement>(null);

  // Baru masuk: pindahkan latihan anonim ke akun, lalu minta server mengirim jatah & latihan terbaru.
  useEffect(() => {
    if (!perluKlaim) return;
    let batal = false;
    alur.klaim().then((hasil) => {
      if (batal) return;
      if (hasil === true) router.refresh();
      else if (hasil.aksi === "batas_akun") setBatasAkun(hasil.teks);
      else if (hasil.aksi === "verifikasi") setDitolakVerifikasi(true);
    });
    return () => {
      batal = true;
    };
  }, [alur, perluKlaim, router]);

  const adaBerjalan = berjalan.length > 0;
  const akses = dashboard?.akses ?? {};
  const punyaAkses = Object.keys(akses).length > 0;
  /** Semua subtes yang bisa dikerjakan sudah terbuka: jatah gratis tidak relevan lagi. */
  const semuaTerbuka = punyaAkses && subtes.every((s) => !s.tersedia || akses[s.id]);
  const tampilMasuk = !siswa && !adaBerjalan && (mintaMasuk || kuota.sisa === 0);

  useEffect(() => {
    if (mintaMasuk) kotakMasuk.current?.focus();
  }, [mintaMasuk]);

  async function pilih(s: SubtesPilihan) {
    setMemuatId(s.id);
    setPesan(null);
    setKosong(null);
    const r = await alur.pilih(s, berjalan, pakaiCaptcha ? (captchaToken ?? undefined) : undefined);
    if (pakaiCaptcha) {
      setCaptchaToken(null);
      setPutaranCaptcha((n) => n + 1);
    }
    if (r.aksi === "buka") return router.push(`/latihan/${r.sesiId}${r.stokMenipis ? "?stok=menipis" : ""}`);
    if (r.aksi === "paket") return router.push("/latihan/paket");
    if (r.aksi === "masuk") setMintaMasuk(true);
    else if (r.aksi === "kosong") setKosong({ id: s.id, teks: r.teks });
    else if (r.aksi === "bonus_habis") setKosong({ id: s.id, teks: r.teks, paket: r.paket });
    else if (r.aksi === "batas_akun") setBatasAkun(r.teks);
    else if (r.aksi === "verifikasi") setDitolakVerifikasi(true);
    else setPesan(r.teks); // termasuk "captcha": pesan ramah, widget sudah diminta ulang di atas
    setMemuatId(null);
  }

  const sisaJatah = semuaTerbuka ? null : (
      <p className="w-fit rounded-full bg-primary-soft px-4 py-2 text-sm font-semibold text-primary" aria-live="polite">
        {`Sisa ${kuota.sisa} dari ${kuota.batas} latihan${adaBerjalan ? `, ${berjalan.length} sedang berjalan` : ""}`}
      </p>
  );
  const latihanBerjalan = (
    <>
      {berjalan.map((s) => (
        <section
          key={s.sesiId}
          className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
        >
          <p className="text-sm font-medium text-black">
            {`Latihanmu belum selesai: ${s.subtes.nama}, ${s.dijawab} dari ${s.jumlahSoal} soal dijawab`}
          </p>
          <Link href={`/latihan/${s.sesiId}`} className={buttonClassName({ size: "lg", className: "w-full shrink-0 sm:w-auto" })}>
            Lanjutkan
          </Link>
        </section>
      ))}
    </>
  );
  const pemberitahuan = (
    <>
      <div ref={kotakMasuk} tabIndex={-1} className="outline-none empty:hidden">
        {tampilMasuk ? <KartuMasuk adaJawaban={adaJawaban} /> : null}
      </div>

      {siswa && !punyaAkses && !adaBerjalan && kuota.sisa === 0 ? (
        <p className="rounded-[16px] border border-primary-line bg-primary-soft p-4 text-sm text-black">
          Jatah latihan gratismu sudah habis.{" "}
          <Link href="/latihan/paket" className="font-semibold text-primary underline">
            Lihat pilihan lanjut belajar
          </Link>
        </p>
      ) : null}

      {perluVerifikasi || ditolakVerifikasi ? <BannerVerifikasi /> : null}

      {batasAkun ? <KartuBatasAkun teks={batasAkun} /> : null}

      <p role="alert" className="rounded-[12px] border border-danger-line bg-danger-soft p-3 text-sm text-danger empty:hidden">
        {pesan}
      </p>

      {pakaiCaptcha && !tampilMasuk ? (
        <section aria-labelledby="cek-keamanan" className="flex flex-col gap-2">
          <p id="cek-keamanan" className="text-sm text-muted">
            Satu langkah cek keamanan sebelum latihan pertamamu.
          </p>
          <Turnstile siteKey={kunciSitus} putaran={putaranCaptcha} onToken={setCaptchaToken} />
        </section>
      ) : null}
    </>
  );
  const daftarSubtes = (
    <>
      <ul id="daftar-subtes" className="grid scroll-mt-6 gap-3 sm:grid-cols-2">
        {subtes.map((s) => {
          const sesi = berjalan.find((b) => b.subtes.id === s.id);
          const lanjutan = sesi !== undefined;
          const milik = akses[s.id];
          const kondisi = kondisiKartu({
            tersedia: s.tersedia,
            berjalan: lanjutan,
            // Halaman publik tidak membedakan kondisi kartu: selalu "Mulai".
            pernah: dashboard?.subtesPernah.includes(s.id) ?? false,
            sisa: dashboard ? kuota.sisa : 1,
            sudahBeli: milik !== undefined,
            bonusHabis: milik?.bonus !== undefined && milik.bonus.sisa <= 0,
            aksesLain: milik?.bonus?.aksesLain === true,
          });
          const label = milik && sesi ? `Lanjutkan di soal ke-${sesi.dijawab + 1} →` : labelKartu(kondisi, kuota.sisa);
          const belumAda = kondisi === "belum_tersedia";
          const susunan = dashboard ? "flex-col items-start justify-between" : "items-center justify-between";
          const nama = <span className={`text-base font-semibold ${belumAda ? "text-muted" : "text-black"}`}>{s.nama}</span>;
          return (
            <li key={s.id} className="flex flex-col">
              {kondisi === "bonus_habis" ? (
                // Kuota bonus subtes ini habis dan tidak ada akses lain: tombol beli hanya bila penjualan dibuka.
                <div className={`${KELAS_KARTU} ${susunan}`}>
                  {nama}
                  {isLatihanBerbayarAktif() ? (
                    <Link href="/latihan/paket" className="text-sm font-medium text-primary">
                      {labelKartu(kondisi, kuota.sisa)}
                    </Link>
                  ) : null}
                  {milik?.bonus ? <span className="text-xs text-muted">{teksBonus(milik.bonus)}</span> : null}
                </div>
              ) : kondisi === "habis" ? (
                <Link href="/latihan/paket" className={`${KELAS_KARTU} ${susunan} hover:border-primary`}>
                  {nama}
                  <span className="text-sm font-medium text-primary">{labelKartu(kondisi, kuota.sisa)}</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => pilih(s)}
                  disabled={memuatId !== null || (pakaiCaptcha && !lanjutan && !captchaToken)}
                  aria-busy={memuatId === s.id}
                  className={`${KELAS_KARTU} ${susunan} enabled:hover:border-primary disabled:opacity-60`}
                >
                  {nama}
                  {belumAda ? (
                    <span className="shrink-0 rounded-full bg-chip px-2 py-0.5 text-xs font-medium whitespace-nowrap text-muted">
                      Belum tersedia
                    </span>
                  ) : (
                    <span className="shrink-0 text-sm font-medium text-primary">
                      {memuatId === s.id ? "Menyiapkan…" : dashboard ? label : lanjutan ? "Lanjutkan →" : "Mulai →"}
                    </span>
                  )}
                  {milik && !belumAda && kondisi !== "jatah_gratis" ? (
                    <span className="text-xs text-muted">{labelAkses(milik.sampai, milik.tanpaBatas)}</span>
                  ) : null}
                  {kondisi === "jatah_gratis" ? (
                    <span className="text-xs text-muted">Jatah gratis</span>
                  ) : milik?.bonus && !belumAda ? (
                    <span className="text-xs text-muted">{teksBonus(milik.bonus)}</span>
                  ) : null}
                </button>
              )}
              {dashboard && tampilBarisPaketKartu({ tampilPaket, tersedia: s.tersedia, punyaAkses: milik !== undefined, sisaGratis: kuota.sisa }) ? (
                <p className="mt-1 px-1 text-xs text-muted">
                  {`${teksSisaGratis(kuota.sisa)} · `}
                  <Link href="/latihan/paket" className="font-semibold text-primary underline">
                    Buka semua soal
                  </Link>
                </p>
              ) : null}
              {/* Wadah selalu ada supaya pesannya dibacakan pembaca layar. */}
              <div aria-live="polite">
                {kosong?.id === s.id ? (
                  <p className="mt-2 rounded-[12px] bg-chip p-3 text-sm text-black">
                    {kosong.teks}
                    {kosong.paket ? (
                      <>
                        {" "}
                        <Link href="/latihan/paket" className="font-semibold text-primary underline">
                          Lihat akses penuh
                        </Link>
                      </>
                    ) : null}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {subtes.length === 0 ? <p className="text-sm text-muted">Belum ada subtes yang bisa dipilih.</p> : null}
    </>
  );

  // "Pilih cara latihanmu": dua pilihan berdampingan. Hanya yang benar-benar beda di kode: jatah gratis (KUOTA_LATIHAN,
  // SOAL_PER_LATIHAN) dan akses penuh tanpa kuota (pemegang akses tidak memakai jatah gratis; harga dari data paket).
  const aksesPenuh = tampilKolomAksesPenuh({ tampilPaket, hargaMulai, semuaTerbuka });
  const pilihCara = aksesPenuh ? (
    <section aria-labelledby="pilih-cara" className="flex flex-col gap-3">
      <h2 id="pilih-cara" className="text-lg font-semibold text-black">
        Pilih cara latihanmu
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-3 rounded-[20px] border border-line bg-white p-4 sm:p-5">
          <h3 className="text-base font-semibold text-black">Coba Gratis</h3>
          <ul className="flex flex-col gap-1 text-sm text-black">
            <li>{`${kuota.batas} latihan, ${kuota.batas * SOAL_PER_LATIHAN} soal`}</li>
            <li>Dibagi untuk semua subtes</li>
          </ul>
          {kuota.sisa > 0 ? (
            <a href="#daftar-subtes" className={buttonClassName({ variant: "secondary", size: "lg", className: "mt-auto w-full" })}>
              Mulai latihan gratis
            </a>
          ) : (
            <p className="mt-auto text-sm text-muted">Jatah latihan gratismu sudah habis.</p>
          )}
        </div>
        <div className="flex flex-col gap-3 rounded-[20px] border border-primary-line bg-primary-soft p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-black">Akses Penuh</h3>
            <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-white">Paling lengkap</span>
          </div>
          <ul className="flex flex-col gap-1 text-sm text-black">
            <li>Semua soal per subtes, tanpa kuota</li>
            <li>Pilih per subtes atau gabungan</li>
            <li className="font-semibold">{`Mulai dari ${formatRupiah(hargaMulai as number)}`}</li>
          </ul>
          <Link href="/latihan/paket" className={buttonClassName({ size: "lg", className: "mt-auto w-full" })}>
            Lihat Akses Penuh
          </Link>
        </div>
      </div>
    </section>
  ) : null;

  if (!dashboard) {
    return (
      <div className="flex flex-col gap-4">
        {sisaJatah}
        {latihanBerjalan}
        {pemberitahuan}
        {pilihCara}
        {daftarSubtes}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      {berjalan.length > 0 ? <div className="flex flex-col gap-3">{latihanBerjalan}</div> : null}
      {pilihCara}
      <section aria-labelledby="pilih-subtes" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="pilih-subtes" className="text-lg font-semibold text-black">
            Pilih subtes
          </h2>
          <p className="text-sm text-muted">
            {punyaAkses ? "Tiap latihan dilengkapi pembahasan." : `Tiap latihan berisi ${SOAL_PER_LATIHAN} soal, lengkap dengan pembahasan.`}
          </p>
        </div>
        {sisaJatah}
        {pemberitahuan}
        {daftarSubtes}
      </section>
    </div>
  );
}
