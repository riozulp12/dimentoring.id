"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Button from "@/components/ui/Button";
import InputField from "@/components/ui/InputField";
import Mascot from "@/components/ui/Mascot";
import CekEmail from "@/components/auth/CekEmail";
import GoogleSignInButton from "@/components/auth/GoogleSignInButton";
import { PESAN_KODE_TIDAK_DIKENALI } from "@/lib/shared/referral";
import Turnstile from "@/components/auth/Turnstile";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { signInWithGoogleIdToken } from "@/lib/auth/signInWithGoogleIdToken";
import { safeInternalPath } from "@/lib/auth/safeInternalPath";
import { HREF_KEBIJAKAN_PRIVASI } from "@/lib/shared/kebijakan";

/**
 * Register — SEKARANG cuma 1 langkah (PRD Bagian 7.0.2 DIREVISI TOTAL, Agustus
 * 2026): Email, Nama Lengkap, Password, Kode Referral (opsional), atau "Daftar
 * dengan Google". Wizard profiling (role/kelas/mapel/PTN/dst) PINDAH ke
 * /lengkapi-profil, dikerjakan SETELAH auto-login di sini, bukan di halaman ini.
 */

/** Kosong = tanpa widget, form berjalan seperti biasa. */
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function RegisterPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // PRD Bagian 7.4.1b: kalau register dipicu dari alur "submit ke-3+ assessment
  // anonim" (redirect dari /assessment ke /daftar?pending_assessment=[id]),
  // teruskan id ini ke API supaya assessment ditautkan ke akun baru.
  const pendingAssessmentId = searchParams.get("pending_assessment") ?? undefined;
  // FR-R2/PRD 7.1: klik link referral (/r/[kode]) redirect ke sini dengan
  // ?ref=[kode] — pre-fill field Kode Referral, tetap bisa diedit/dihapus user.
  // PRD Bagian 13 (BARU): ?utm_source=.../?utm_campaign=... dari link iklan
  // (Meta/TikTok/dst) — ditangkap di sini, TIDAK ditampilkan ke user, cuma
  // diteruskan apa adanya ke API saat akun dibuat. Tidak ada = tetap undefined
  // (biarkan NULL di database, jangan dipaksa "organic").
  const utmSource = searchParams.get("utm_source")?.trim() || undefined;
  const utmCampaign = searchParams.get("utm_campaign")?.trim() || undefined;
  // Alur "Daftar Sekarang" kelas (lewat link "Buat Akun Sekarang" di /login):
  // tujuan akhir setelah onboarding. Dikirim ke API, dititipkan server ke cookie
  // berumur pendek (lib/auth/returnToCookie.ts) dan dipakai di akhir
  // /lengkapi-profil HANYA kalau user memilih role Siswa.
  const returnTo = safeInternalPath(searchParams.get("returnTo")) ?? undefined;
  const loginHref = returnTo ? `/login?returnTo=${encodeURIComponent(returnTo)}` : "/login";
  const [email, setEmail] = useState("");
  const [namaLengkap, setNamaLengkap] = useState("");
  const [password, setPassword] = useState("");
  const [kodeReferral, setKodeReferral] = useState(() => searchParams.get("ref")?.trim() ?? "");
  const [kodeTidakDikenal, setKodeTidakDikenal] = useState(false);
  // Akun sudah dibuat tetapi ada pesan yang perlu dibaca sebelum pindah halaman.
  const [pesanSelesai, setPesanSelesai] = useState<{ pesan: string[]; tujuan: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [putaranCaptcha, setPutaranCaptcha] = useState(0);
  // Terisi = verifikasi email aktif: akun dibuat, menunggu tautan di email diklik.
  const [cekEmail, setCekEmail] = useState<{ email: string; terkirim: boolean } | null>(null);

  /** Token Turnstile sekali pakai: sesudah dikirim, minta yang baru. */
  function mintaCaptchaBaru() {
    setCaptchaToken(null);
    setPutaranCaptcha((n) => n + 1);
  }

  /** Memberi tahu SEBELUM mendaftar; galat jaringan diabaikan (server tetap memeriksa lagi). */
  async function periksaKode() {
    const kode = kodeReferral.trim();
    if (!kode) return setKodeTidakDikenal(false);
    try {
      const response = await fetch(`/api/referral/cek?kode=${encodeURIComponent(kode)}`);
      const json = await response.json();
      setKodeTidakDikenal(response.ok && json.dikenal === false);
    } catch {
      setKodeTidakDikenal(false);
    }
  }

  function lanjutkan(tujuan: string, pesan?: string[]) {
    if (pesan?.length) return setPesanSelesai({ pesan, tujuan });
    router.push(tujuan);
  }

  useEffect(() => {
    document.title = "Daftar | Dimentoring.id";
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);

    if (!isValidEmail(email)) {
      setSubmitError("Email tidak valid.");
      return;
    }
    if (!namaLengkap.trim()) {
      setSubmitError("Nama lengkap wajib diisi.");
      return;
    }
    if (password.length < 8) {
      setSubmitError("Password minimal 8 karakter.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          namaLengkap,
          password,
          kodeReferral: kodeReferral.trim() || undefined,
          pendingAssessmentId,
          utmSource,
          utmCampaign,
          returnTo,
          captchaToken: captchaToken ?? undefined,
        }),
      });
      const json = await response.json();

      if (!response.ok || !json.success) {
        setSubmitError(json.error ?? "Gagal mendaftar. Coba lagi nanti.");
        setIsSubmitting(false);
        mintaCaptchaBaru();
        return;
      }

      if (json.perluVerifikasi) {
        if (json.warnings?.length) setPesanSelesai({ pesan: json.warnings, tujuan: "" });
        setCekEmail({ email: json.email, terkirim: json.emailTerkirim === true });
        setIsSubmitting(false);
        mintaCaptchaBaru();
        return;
      }

      // Auto-login (PRD 7.0.2) — session sudah aktif dari respons di atas,
      // langsung lanjut ke wizard profiling, TIDAK perlu login manual lagi.
      lanjutkan(json.redirectTo ?? "/lengkapi-profil", json.warnings);
    } catch {
      setSubmitError("Gagal terhubung ke server. Periksa koneksi internet kamu.");
      setIsSubmitting(false);
      mintaCaptchaBaru();
    }
  }

  // Alur ID token (GoogleSignInButton + signInWithGoogleIdToken) — TIDAK ADA
  // redirect ke Google/auth/callback di jalur ini, jadi pendingAssessmentId &
  // UTM tinggal dikirim langsung dari state yang sudah ada di komponen ini,
  // tidak perlu dititipkan lewat query string redirectTo seperti alur lama.
  async function handleGoogleCredential(idToken: string) {
    setSubmitError(null);
    setIsGoogleLoading(true);
    const supabase = getSupabaseBrowserClient();
    const result = await signInWithGoogleIdToken({
      supabase,
      idToken,
      pendingAssessmentId,
      utmSource,
      utmCampaign,
      kodeReferral: kodeReferral.trim() || undefined,
      dariDaftar: true,
      returnTo,
    });
    if (!result.success || !result.redirectTo) {
      setSubmitError(result.error ?? "Gagal login dengan Google. Coba lagi nanti.");
      setIsGoogleLoading(false);
      return;
    }
    // Email Google ternyata akun LAMA yang sudah Siswa -> langsung ke tujuan,
    // aturan sama dengan resolvePostLoginTarget() di halaman Login. Akun baru
    // ("unassigned") tetap ke /lengkapi-profil; returnTo-nya sudah dititip di cookie.
    lanjutkan(!pendingAssessmentId && result.role === "student" && returnTo ? returnTo : result.redirectTo, result.warnings);
  }

  return (
    <main className="flex min-h-dvh w-full items-center justify-center bg-[#F9FAFF] px-5 py-6 sm:px-8 md:px-10 lg:px-16 lg:py-8">
      <div className="flex w-full max-w-[1150px] items-center justify-center gap-10 xl:justify-between xl:gap-14">
        <div className="relative hidden shrink-0 items-center justify-center xl:flex xl:h-[560px] xl:w-[560px]">
          <div className="absolute inset-0 rounded-full border-[3px] border-dashed border-[#081EEA]/50" />
          <div className="absolute inset-[9%] rounded-full border-[3px] border-dashed border-[#081EEA]/50" />
          <div className="absolute inset-[18%] rounded-full border-[3px] border-dashed border-[#081EEA]/50" />
          <div className="absolute inset-[27%] rounded-full border-[3px] border-dashed border-[#081EEA]/50" />

          <div className="absolute top-[1%] right-[4%] z-10 w-[300px] xl:w-[340px]">
            <p className="w-full text-center text-[28px] leading-tight font-bold text-[#081EEA] xl:text-[32px]">
              Yuk, mulai belajar!
            </p>
          </div>

          <Mascot
            variant="Happy1"
            alt="Maskot Dimentoring menyambut Anda"
            className="relative h-[440px] w-auto -translate-x-12"
            priority
          />
        </div>

        <div className="flex w-full max-w-[500px] flex-col items-center gap-4 rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-5 shadow-[1px_2px_4px_0px_rgba(0,0,0,0.1)] sm:gap-5 sm:rounded-[24px] sm:px-8 sm:py-7 lg:gap-6 lg:rounded-[28px] lg:px-10 lg:py-8">
          {pesanSelesai ? (
            <div role="status" className="flex w-full flex-col items-center gap-2 rounded-[16px] bg-amber-50 p-4 text-center">
              {pesanSelesai.pesan.map((pesan) => (
                <p key={pesan} className="text-sm text-amber-700">
                  {pesan}
                </p>
              ))}
              {pesanSelesai.tujuan ? (
                <Button type="button" size="md" className="w-full" onClick={() => router.push(pesanSelesai.tujuan)}>
                  Lanjutkan
                </Button>
              ) : null}
            </div>
          ) : null}
          {pesanSelesai?.tujuan ? null : cekEmail ? (
            <CekEmail
              email={cekEmail.email}
              terkirim={cekEmail.terkirim}
              lanjut={returnTo}
              onGantiEmail={() => {
                setCekEmail(null);
                setPesanSelesai(null);
                setEmail("");
              }}
            />
          ) : (
            <>
              <div className="flex w-full flex-col items-center gap-1 text-center">
                <h1 className="w-full text-lg leading-[1.5] font-semibold tracking-[-0.36px] text-black sm:text-xl lg:text-2xl">
                  Buat Akun Dimentoring
                </h1>
                <p className="text-xs leading-[1.5] tracking-[-0.24px] text-[#7E7C7C] sm:text-sm sm:tracking-[-0.28px]">
                  Cuma butuh email & password — sisanya nanti aja
                </p>
              </div>

              {/* Google paling atas: tercepat, tanpa password dan tanpa verifikasi tambahan. */}
              <div className="flex w-full flex-col items-center gap-3 rounded-[16px] border-2 border-primary-line bg-primary-soft p-4">
                <p className="text-center text-sm font-semibold text-black sm:text-base">
                  Cara tercepat: Daftar dengan Google, tanpa password
                </p>
                <GoogleSignInButton
                  text="signup_with"
                  onCredential={handleGoogleCredential}
                  disabled={isSubmitting || isGoogleLoading}
                />
                {isGoogleLoading ? (
                  <p className="w-full text-center text-xs leading-[1.5] tracking-[-0.24px] text-[#7E7C7C] sm:text-sm">
                    Memproses login Google...
                  </p>
                ) : null}
              </div>

              <div className="flex w-full items-center justify-center gap-3 sm:gap-4">
                <div className="h-px flex-1 bg-[#E3E3E3]" />
                <p className="text-sm leading-[1.5] tracking-[-0.28px] text-[#7E7C7C]">atau daftar pakai email</p>
                <div className="h-px flex-1 bg-[#E3E3E3]" />
              </div>

              <form className="flex w-full flex-col items-center gap-3 sm:gap-4" onSubmit={handleSubmit}>
                <div className="flex w-full flex-col gap-2.5 sm:gap-3 lg:gap-4">
                  <div className="flex w-full flex-col gap-1.5">
                    <label htmlFor="daftar-email" className="w-full text-xs leading-[1.5] font-medium tracking-[-0.24px] text-black sm:text-sm">
                      Email
                    </label>
                    <InputField
                      type="text"
                      size="md"
                      id="daftar-email"
                      inputMode="email"
                      placeholder="Email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                    />
                  </div>
                  <div className="flex w-full flex-col gap-1.5">
                    <label htmlFor="daftar-nama" className="w-full text-xs leading-[1.5] font-medium tracking-[-0.24px] text-black sm:text-sm">
                      Nama Lengkap
                    </label>
                    <InputField
                      type="text"
                      size="md"
                      id="daftar-nama"
                      placeholder="Nama Lengkap"
                      value={namaLengkap}
                      onChange={(event) => setNamaLengkap(event.target.value)}
                    />
                  </div>
                  <div className="flex w-full flex-col gap-1.5">
                    <label htmlFor="daftar-password" className="w-full text-xs leading-[1.5] font-medium tracking-[-0.24px] text-black sm:text-sm">
                      Password
                    </label>
                    <InputField
                      type="password"
                      size="md"
                      id="daftar-password"
                      placeholder="Password (min. 8 karakter)"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </div>
                  <div className="flex w-full flex-col gap-1.5">
                    <label htmlFor="daftar-referral" className="w-full text-xs leading-[1.5] font-medium tracking-[-0.24px] text-black sm:text-sm">
                      Kode Referral (Opsional)
                    </label>
                    <InputField
                      type="text"
                      size="md"
                      id="daftar-referral"
                      placeholder="Masukkan kode referral temenmu kalo punya"
                      value={kodeReferral}
                      onChange={(event) => {
                        setKodeReferral(event.target.value);
                        setKodeTidakDikenal(false);
                      }}
                      onBlur={periksaKode}
                    />
                    {kodeTidakDikenal ? (
                      <p role="status" className="text-xs text-amber-700 sm:text-sm">
                        {PESAN_KODE_TIDAK_DIKENALI}
                      </p>
                    ) : null}
                  </div>
                </div>

                {submitError ? (
                  <p className="w-full text-center text-xs leading-[1.5] tracking-[-0.24px] text-[#E70A0A] sm:text-sm sm:tracking-[-0.28px]">
                    {submitError}
                  </p>
                ) : null}

                {TURNSTILE_SITE_KEY ? (
                  <Turnstile siteKey={TURNSTILE_SITE_KEY} putaran={putaranCaptcha} onToken={setCaptchaToken} />
                ) : null}

                <Button
                  type="submit"
                  variant="secondary"
                  size="md"
                  className="w-full"
                  disabled={isSubmitting || isGoogleLoading || (!!TURNSTILE_SITE_KEY && !captchaToken)}
                >
                  {isSubmitting ? "Memproses..." : "Daftar"}
                </Button>

                <p className="w-full text-center text-xs leading-[1.5] tracking-[-0.24px] text-[#7E7C7C] sm:text-sm sm:tracking-[-0.28px]">
                  Dengan mendaftar, kamu menyetujui{" "}
                  <Link
                    href={HREF_KEBIJAKAN_PRIVASI}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-[#081EEA]"
                  >
                    Kebijakan Privasi
                  </Link>{" "}
                  kami
                </p>

                <p className="flex w-full flex-wrap items-center justify-center gap-1.5 text-center text-xs leading-[1.5] tracking-[-0.24px] sm:text-sm sm:tracking-[-0.28px]">
                  <span className="text-black">Sudah Punya Akun?</span>
                  <Link href={loginHref} className="font-medium text-[#081EEA]">
                    Login
                  </Link>
                </p>
              </form>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterPageInner />
    </Suspense>
  );
}
