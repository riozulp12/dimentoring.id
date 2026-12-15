"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import Toggle from "@/components/ui/Toggle";
import type { DataPaketLatihan, PemegangAkses, SubtesPaket } from "@/lib/admin/paketLatihan";
import {
  cekBentrok,
  hitungSaranHarga,
  JUMLAH_SOAL_BAWAAN,
  jalankanLangkah,
  keteranganAkhirAkses,
  LABEL_CAKUPAN,
  langkahBuatPaket,
  langkahSimpanKartu,
  MAKS_GABUNGAN,
  MAKS_NAMA,
  MIN_GABUNGAN,
  muatIsianKartu,
  nilaiDariKartu,
  periksaIsian,
  peringatanHarga,
  peringatanStokHots,
  periksaJumlahSoal,
  periksaPaketBaru,
  ringkasanProduk,
  selaraskanIsian,
  susunPesanSimpan,
  tanggalPendek,
  teksSaranHarga,
  type Cakupan,
  type HasilLangkah,
  type IsianKartu,
  type Produk,
} from "@/lib/shared/latihan/paket";

// Pola isian yang sama dengan form Admin lain (AnalyticsClient, KelolaKelasForm), dipadatkan: h-9, text-sm, rounded-md.
const ISIAN =
  "h-9 w-full rounded-md border border-[#AFAFAF] bg-white px-3 text-sm text-black outline-none transition-colors hover:border-[#081EEA] focus:border-black disabled:cursor-not-allowed disabled:bg-[#F9F9F9]";
const BUNGKUS = "rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white";
const TOMBOL = "rounded-md! px-4! py-1.5!";
const LABEL_SUMBER: Record<string, string> = { bayar: "Pembelian", bonus_kelas: "Bonus kelas", admin: "Diberikan Admin" };
const LABEL_STATUS: Record<PemegangAkses["status"], string> = {
  aktif: "Aktif",
  berakhir: "Berakhir",
  dicabut: "Dicabut",
  tidak_berlaku: "Tidak berlaku",
};

type StatusPesan = { teks: string; gagal: boolean } | null;

async function kirimDetail(isi: Record<string, unknown>): Promise<{ galat: string | null; hasil?: string }> {
  try {
    const r = await fetch("/api/admin/paket-latihan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isi),
    });
    const json = await r.json();
    return r.ok && json.success ? { galat: null, hasil: json.hasil } : { galat: json.error ?? "Gagal menyimpan." };
  } catch {
    return { galat: "Gagal terhubung ke server." };
  }
}

const kirimKeServer = async (isi: Record<string, unknown>): Promise<string | null> => (await kirimDetail(isi)).galat;

function useSimpan() {
  const router = useRouter();
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState<StatusPesan>(null);
  /** Satu atau beberapa langkah berurutan; muat ulang bila ada yang tersimpan. */
  async function simpanLangkah(
    langkah: { nama: string; isi: Record<string, unknown> }[],
    berhentiBilaGagal = false,
  ): Promise<HasilLangkah[]> {
    setSibuk(true);
    setPesan(null);
    const hasil = await jalankanLangkah(langkah, kirimKeServer, berhentiBilaGagal);
    setSibuk(false);
    setPesan(susunPesanSimpan(hasil));
    if (hasil.some((h) => h.galat === null)) router.refresh();
    return hasil;
  }
  async function simpan(isi: Record<string, unknown>): Promise<boolean> {
    const hasil = await simpanLangkah([{ nama: "Perubahan", isi }]);
    return hasil[0].galat === null;
  }
  return { sibuk, pesan, simpan, simpanLangkah };
}

function Pesan({ pesan }: { pesan: StatusPesan }) {
  return (
    <p role="status" className={`text-sm empty:hidden ${pesan?.gagal ? "text-danger" : "text-success"}`}>
      {pesan?.teks}
    </p>
  );
}

function Panah({ terbuka }: { terbuka: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={`size-4 shrink-0 text-muted transition-transform ${terbuka ? "rotate-180" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m5 7.5 5 5 5-5" />
    </svg>
  );
}

/** Dropdown (accordion): tombol ber-aria-expanded; isi tetap ter-render (hidden) supaya isian tidak hilang saat ditutup. */
function Lipat({
  id,
  terbuka,
  onUbah,
  judul,
  kelas = "",
  children,
}: {
  id: string;
  terbuka: boolean;
  onUbah: (v: boolean) => void;
  judul: ReactNode;
  kelas?: string;
  children: ReactNode;
}) {
  return (
    <div className={kelas}>
      <button
        type="button"
        id={`${id}-tombol`}
        aria-expanded={terbuka}
        aria-controls={`${id}-isi`}
        onClick={() => onUbah(!terbuka)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span className="min-w-0 flex-1">{judul}</span>
        <Panah terbuka={terbuka} />
      </button>
      <div id={`${id}-isi`} role="region" aria-labelledby={`${id}-tombol`} hidden={!terbuka} className="border-t border-line">
        {children}
      </div>
    </div>
  );
}

function Kolom({ label, bantu, children }: { label: string; bantu?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
      {bantu ? <span className="text-xs text-muted">{bantu}</span> : null}
    </label>
  );
}

const Tanggal = ({ label, bantu, nilai, onUbah }: { label: string; bantu?: string; nilai: string; onUbah: (v: string) => void }) => (
  <Kolom label={label} bantu={bantu}>
    <input type="date" value={nilai} onChange={(e) => onUbah(e.target.value)} className={ISIAN} />
  </Kolom>
);

const Angka = ({
  label,
  bantu,
  nilai,
  onUbah,
  contoh,
}: {
  label: string;
  bantu?: string;
  nilai: string;
  onUbah: (v: string) => void;
  contoh?: string;
}) => (
  <Kolom label={label} bantu={bantu}>
    <input
      type="text"
      inputMode="numeric"
      value={nilai}
      placeholder={contoh}
      onChange={(e) => onUbah(e.target.value.replace(/\D/g, ""))}
      className={ISIAN}
    />
  </Kolom>
);

const teks = (v: number | string | null) => (v === null ? "" : String(v));
const angka = (v: string) => (v === "" ? null : Number(v));
const namaProduk = (p: Produk) => (p.tingkat === "hots" ? `${p.nama} (HOTS)` : p.nama);
const namaPilihan = (p: Produk) => (p.cakupan === "pilihan" ? `${namaProduk(p)} · gabungan` : namaProduk(p));
const LABEL_TINGKAT = { reguler: "Reguler", hots: "HOTS" } as const;
const URUTAN_CAKUPAN: Cakupan[] = ["subtes", "pilihan", "semua"];

function Lencana({ aktif }: { aktif: boolean }) {
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${aktif ? "bg-[#E8F6EC] text-success" : "bg-surface-muted text-muted"}`}
    >
      {aktif ? "Aktif" : "Nonaktif"}
    </span>
  );
}

function LencanaNetral({ children }: { children: ReactNode }) {
  return <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-muted">{children}</span>;
}

// Alias objek (bukan interface) supaya cocok dengan selaraskanIsian<Record<string, string | boolean>>.
type IsiForm = { [K in keyof IsianKartu]: IsianKartu[K] } & { jumlahSoal: string };
const FORM_BARU: IsiForm = { nama: "", hargaNormal: "", hargaDiskon: "", dijualMulai: "", dijualSampai: "", aktif: false, jumlahSoal: "" };

/**
 * Formulir tambah (produk NULL) dan ubah paket, di dalam Modal. Mengubah: hanya isian yang BERUBAH dikirim, isian yang
 * belum disentuh mengikuti data baru sesudah muat ulang (kartu usang tidak menimpa perubahan Admin lain). Cakupan,
 * subtes, dan tingkat paket yang sudah ada tidak bisa diubah.
 */
export function FormPaket({
  produk,
  semua,
  subtes,
  onSelesai,
  onTutup,
}: {
  produk: Produk | null;
  semua: Produk[];
  subtes: SubtesPaket[];
  onSelesai: (pesan: string) => void;
  onTutup: () => void;
}) {
  const edit = produk !== null;
  const namaSubtes = new Map(subtes.map((s) => [s.id, s.nama]));
  const [cakupanBaru, setCakupanBaru] = useState<Cakupan>("subtes");
  const [tingkatBaru, setTingkatBaru] = useState<"reguler" | "hots">("reguler");
  const [subtesBaru, setSubtesBaru] = useState("");
  const [subtesPilihan, setSubtesPilihan] = useState<string[]>([]);
  const cakupan = produk?.cakupan ?? cakupanBaru;
  const tingkat = produk?.tingkat ?? tingkatBaru;
  const subtesId = produk?.subtesId ?? (subtesBaru || null);
  const terpilih = subtes.find((s) => s.id === subtesId) ?? null;
  const punyaJumlah = cakupan === "subtes" && terpilih !== null;
  const jumlahDimuat = terpilih?.jumlahSoalPaket ?? null;

  const dimuat: IsiForm = produk ? { ...muatIsianKartu(produk), jumlahSoal: teks(jumlahDimuat) } : FORM_BARU;
  const kunciDimuat = JSON.stringify(dimuat);
  const [isi, setIsi] = useState(dimuat);
  const [dimuatTerakhir, setDimuatTerakhir] = useState(dimuat);
  // Data baru (sesudah simpan + muat ulang): isian yang belum disentuh mengikuti data itu.
  if (kunciDimuat !== JSON.stringify(dimuatTerakhir)) {
    setDimuatTerakhir(dimuat);
    setIsi(selaraskanIsian(isi, dimuatTerakhir, dimuat));
  }
  const [disentuh, setDisentuh] = useState(false);
  const { sibuk, pesan, simpanLangkah } = useSimpan();
  const ubah = (bagian: Partial<IsiForm>) => {
    setDisentuh(true);
    setIsi((lama) => ({ ...lama, ...bagian }));
  };
  // Tanggal berakhir akses tidak diisi dari form dan tidak ikut terkirim, sehingga nilai tersimpan tetap. Satu-satunya
  // pengecualian: produk lama yang MASIH bertanggal boleh dijadikan tanpa batas waktu (kirim null) lewat kotak centang.
  const [lepasTanggal, setLepasTanggal] = useState(false);
  const lepas = lepasTanggal && produk !== null && produk.berlakuSampai !== null;

  const nilai = { ...nilaiDariKartu(isi), ...(lepas ? { berlakuSampai: null } : {}) };
  const jumlahBaru = angka(isi.jumlahSoal);
  const calon = periksaPaketBaru(
    { ...nilai, cakupan, tingkat, subtesId: cakupan === "subtes" ? subtesId : null, subtesIds: cakupan === "pilihan" ? subtesPilihan : [] },
    new Set(subtes.map((s) => s.id)),
  );

  let langkah: { nama: string; isi: Record<string, unknown> }[] = [];
  let halangan: string | null;
  if (produk) {
    langkah = langkahSimpanKartu({ produkId: produk.id, subtesId: produk.subtesId, dimuat: produk, sekarang: nilai, punyaJumlah, jumlahDimuat, jumlahBaru });
    const produkBerubah = langkah.some((l) => l.isi.aksi === "simpan_produk");
    const jumlahBerubah = langkah.some((l) => l.isi.aksi === "jumlah_soal");
    const cek = periksaIsian(nilai, produk);
    const halanganProduk = !produkBerubah
      ? null
      : "pesan" in cek
        ? cek.pesan
        : cekBentrok(semua.map((p) => (p.id === produk.id ? { ...p, ...nilai } : p)));
    halangan = halanganProduk ?? (jumlahBerubah ? periksaJumlahSoal(jumlahBaru) : null);
  } else if ("pesan" in calon) {
    halangan = disentuh ? calon.pesan : null;
    langkah = [];
  } else {
    halangan = cekBentrok([...semua, { ...calon.data, id: "baru" }]) ?? periksaJumlahSoal(jumlahBaru);
    langkah = langkahBuatPaket({ paket: calon.data, punyaJumlah, jumlahDimuat, jumlahBaru });
  }
  const dapatDisimpan = produk ? langkah.length > 0 && halangan === null : !("pesan" in calon) && halangan === null;

  const minimal = 2 * (jumlahBaru ?? JUMLAH_SOAL_BAWAAN);
  const reguler = terpilih ? terpilih.terbit.mudah + terpilih.terbit.sedang : 0;
  const kurangReguler = punyaJumlah && tingkat === "reguler" && reguler < minimal ? [`Soal mudah + sedang baru ${reguler}, sebaiknya minimal ${minimal}.`] : [];

  // Himpunan subtes paket ini (tunggal, gabungan, atau semua) untuk saran harga dan peringatan stok HOTS.
  const himpunan =
    cakupan === "semua" ? subtes.map((s) => s.id) : cakupan === "pilihan" ? (produk ? produk.subtesIds : subtesPilihan) : subtesId ? [subtesId] : [];
  // Saran harga hanya untuk paket gabungan / semua subtes; Admin tetap mengisi harga sendiri.
  const saran = cakupan === "subtes" ? null : hitungSaranHarga(semua, tingkat, himpunan);
  const barisSaran = saran ? teksSaranHarga(saran, (id) => namaSubtes.get(id) ?? "Subtes") : [];
  const lebihMahal = saran ? peringatanHarga({ hargaNormal: angka(isi.hargaNormal), hargaDiskon: angka(isi.hargaDiskon) }, saran) : null;
  // Peringatan stok HOTS (tidak memblokir): stok terbit tiap subtes di himpunan vs 2x jumlah soal per latihan.
  const kurangHots =
    tingkat === "hots" && himpunan.length > 0
      ? peringatanStokHots(
          himpunan,
          subtes.map((s) => ({ id: s.id, nama: s.nama, terbit: s.terbit, jumlahSoalPaket: s.id === subtesId && jumlahBaru !== null ? jumlahBaru : s.jumlahSoalPaket })),
        )
      : [];
  // Stok reguler tetap merah seperti semula; peringatan baru (stok HOTS, harga di atas saran) berwarna amber dan tidak memblokir.
  const saranan = [...kurangHots, ...(lebihMahal ? [lebihMahal] : [])];

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!dapatDisimpan) return;
        // Hanya yang berubah dikirim; paket baru dulu (langkah berikutnya bergantung padanya).
        const hasil = await simpanLangkah(langkah, !edit);
        if (hasil.every((h) => h.galat === null)) onSelesai(edit ? "Tersimpan." : "Paket ditambahkan.");
      }}
    >
      <h2 id="judul-paket" className="text-lg font-semibold text-black">
        {edit ? "Edit paket" : "Tambah paket"}
      </h2>
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Kolom label="Nama paket" bantu="Bebas, mis. Early Bird Penalaran Umum.">
            <input
              type="text"
              value={isi.nama}
              maxLength={MAKS_NAMA}
              onChange={(e) => ubah({ nama: e.target.value })}
              aria-label="Nama paket"
              className={ISIAN}
            />
          </Kolom>
        </div>
        {edit ? (
          <div className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-xs font-medium text-muted">Cakupan</span>
            <span className="text-sm text-black">
              {`${LABEL_CAKUPAN[produk.cakupan]} · ${LABEL_TINGKAT[produk.tingkat]}`}
              {produk.cakupan === "subtes" ? ` · ${namaSubtes.get(produk.subtesId ?? "") ?? "Subtes"}` : ""}
              {produk.cakupan === "pilihan" ? ` · ${produk.subtesIds.map((id) => namaSubtes.get(id) ?? "Subtes").join(", ")}` : ""}
            </span>
            <span className="text-xs text-muted">Jenis, subtes, dan tingkat paket tidak bisa diubah. Buat paket baru bila perlu.</span>
          </div>
        ) : (
          <>
            <Kolom label="Jenis cakupan">
              <select value={cakupanBaru} onChange={(e) => { setDisentuh(true); setCakupanBaru(e.target.value as Cakupan); }} aria-label="Jenis cakupan" className={ISIAN}>
                {URUTAN_CAKUPAN.map((c) => (
                  <option key={c} value={c}>
                    {c === "pilihan" ? "Gabungan beberapa subtes" : LABEL_CAKUPAN[c]}
                  </option>
                ))}
              </select>
            </Kolom>
            <Kolom label="Tingkat">
              <select value={tingkatBaru} onChange={(e) => { setDisentuh(true); setTingkatBaru(e.target.value as "reguler" | "hots"); }} aria-label="Tingkat" className={ISIAN}>
                <option value="reguler">Reguler</option>
                <option value="hots">HOTS</option>
              </select>
            </Kolom>
            {cakupanBaru === "subtes" ? (
              <Kolom label="Subtes">
                <select
                  value={subtesBaru}
                  onChange={(e) => {
                    setSubtesBaru(e.target.value);
                    ubah({ jumlahSoal: teks(subtes.find((s) => s.id === e.target.value)?.jumlahSoalPaket ?? null) });
                  }}
                  aria-label="Subtes"
                  className={ISIAN}
                >
                  <option value="">Pilih subtes</option>
                  {subtes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nama}
                    </option>
                  ))}
                </select>
              </Kolom>
            ) : null}
            {cakupanBaru === "pilihan" ? (
              <fieldset className="flex flex-col gap-1 sm:col-span-2">
                <legend className="text-xs font-medium text-muted">{`Subtes dalam paket (pilih ${MIN_GABUNGAN} sampai ${MAKS_GABUNGAN})`}</legend>
                <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                  {subtes.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-sm text-black">
                      <input
                        type="checkbox"
                        checked={subtesPilihan.includes(s.id)}
                        onChange={(e) => {
                          setDisentuh(true);
                          setSubtesPilihan((lama) => (e.target.checked ? [...lama, s.id] : lama.filter((x) => x !== s.id)));
                        }}
                      />
                      {s.nama}
                    </label>
                  ))}
                </div>
                <span className="text-xs text-muted">{`Dipilih ${subtesPilihan.length} subtes.`}</span>
              </fieldset>
            ) : null}
            {cakupanBaru === "semua" ? (
              <span className="text-xs text-muted sm:col-span-2">Paket ini mencakup semua subtes latihan.</span>
            ) : null}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-black">
        <Toggle checked={isi.aktif} onChange={() => ubah({ aktif: !isi.aktif })} label="Aktifkan paket" />
        {isi.aktif ? "Aktif" : "Nonaktif"}
        <span className="text-xs text-muted">Aktif cukup dengan harga normal. Akses yang dibeli berlaku tanpa batas waktu.</span>
      </div>
      {produk && produk.berlakuSampai !== null ? (
        <label className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={lepasTanggal} onChange={(e) => setLepasTanggal(e.target.checked)} />
          <span>
            Produk ini masih dibatasi sampai {tanggalPendek(produk.berlakuSampai)} (pengaturan lama).{" "}
            <span className="text-black">Jadikan tanpa batas waktu.</span>
          </span>
        </label>
      ) : null}
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
        <Angka label="Harga normal (Rp)" nilai={isi.hargaNormal} onUbah={(v) => ubah({ hargaNormal: v })} />
        <Angka
          label="Harga setelah diskon (Rp)"
          bantu="Kosong = tanpa diskon."
          nilai={isi.hargaDiskon}
          onUbah={(v) => ubah({ hargaDiskon: v })}
        />
        {barisSaran.length > 0 ? (
          <div className="flex flex-col gap-0.5 text-xs text-muted sm:col-span-2">
            {barisSaran.map((b) => (
              <span key={b}>{b}</span>
            ))}
            <span>Hanya saran, harga diisi sendiri.</span>
          </div>
        ) : null}
        <Tanggal
          label="Penjualan dibuka (opsional)"
          bantu="Paket baru bisa dibeli mulai tanggal ini. Kosong = langsung dijual selama aktif."
          nilai={isi.dijualMulai}
          onUbah={(v) => ubah({ dijualMulai: v })}
        />
        <Tanggal
          label="Penjualan ditutup (opsional)"
          bantu="Setelah tanggal ini paket tidak bisa dibeli. Kosong = dijual selama aktif."
          nilai={isi.dijualSampai}
          onUbah={(v) => ubah({ dijualSampai: v })}
        />
        {cakupan === "subtes" ? (
          punyaJumlah ? (
            <Angka
              label="Jumlah soal per latihan"
              bantu="Berlaku untuk semua paket subtes ini."
              nilai={isi.jumlahSoal}
              onUbah={(v) => ubah({ jumlahSoal: v })}
              contoh={`Bawaan ${JUMLAH_SOAL_BAWAAN}`}
            />
          ) : (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">Jumlah soal per latihan</span>
              <span className="text-xs text-muted">Pilih subtes dulu.</span>
            </div>
          )
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">Jumlah soal per latihan</span>
            <span className="text-xs text-muted">Memakai jumlah soal tiap subtes.</span>
          </div>
        )}
      </div>
      <p className="text-xs text-muted">
        Paket aktif dengan cakupan, subtes, dan tingkat yang sama boleh lebih dari satu (mis. Early Bird, Reguler, Last Chance),
        asal jendela penjualannya tidak tumpang tindih.
      </p>
      {halangan ? <p className="text-sm text-danger">{halangan}</p> : null}
      {kurangReguler.map((k) => (
        <p key={k} className="text-sm text-danger">
          {k}
        </p>
      ))}
      {saranan.map((k) => (
        <p key={k} className="text-sm text-amber-700">
          {k}
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" className={TOMBOL} disabled={sibuk || !dapatDisimpan}>
          {sibuk ? "Menyimpan…" : "Simpan"}
        </Button>
        <Button type="button" size="sm" variant="secondary" className={TOMBOL} onClick={onTutup}>
          Tutup
        </Button>
        <Pesan pesan={pesan} />
      </div>
    </form>
  );
}

function KonfirmasiHapus({
  produk,
  onSelesai,
  onBatal,
}: {
  produk: Produk;
  onSelesai: (pesan: string) => void;
  onBatal: () => void;
}) {
  const router = useRouter();
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  async function hapus() {
    setSibuk(true);
    setGalat(null);
    const hasil = await kirimDetail({ aksi: "hapus_produk", produkId: produk.id });
    setSibuk(false);
    if (hasil.galat !== null) {
      setGalat(hasil.galat);
      return;
    }
    router.refresh();
    onSelesai(hasil.hasil === "diarsipkan" ? "Diarsipkan karena sudah pernah dipakai." : "Dihapus.");
  }
  return (
    <div className="flex flex-col gap-4">
      <p id="judul-hapus" className="text-lg font-semibold text-black">
        Yakin hapus paket &quot;{produk.nama}&quot;?
      </p>
      <p className="text-sm text-muted">
        Paket yang belum pernah dipakai dihapus permanen. Paket yang sudah punya akses, pembayaran, atau riwayat penggunaan
        diarsipkan: hilang dari daftar dan tidak dijual lagi, riwayatnya tetap utuh dan akses siswa tidak berubah.
      </p>
      {galat ? <p className="text-sm text-danger">{galat}</p> : null}
      <div className="flex gap-3">
        <Button type="button" variant="secondary" size="sm" className={`${TOMBOL} flex-1`} onClick={onBatal}>
          Batal
        </Button>
        <Button type="button" size="sm" className={`${TOMBOL} flex-1`} disabled={sibuk} onClick={hapus}>
          {sibuk ? "Menghapus…" : "Hapus Paket"}
        </Button>
      </div>
    </div>
  );
}

function DaftarProduk({
  data,
  onTambah,
  onEdit,
  onHapus,
  pesan,
}: {
  data: DataPaketLatihan;
  onTambah: () => void;
  onEdit: (p: Produk) => void;
  onHapus: (p: Produk) => void;
  pesan: StatusPesan;
}) {
  const [saring, setSaring] = useState<"semua" | Cakupan>("semua");
  const jumlahDi = (c: Cakupan) => data.produk.filter((p) => p.cakupan === c).length;
  const kelompok = URUTAN_CAKUPAN.filter((c) => (saring === "semua" || saring === c) && jumlahDi(c) > 0);
  const filter: { nilai: "semua" | Cakupan; label: string; n: number }[] = [
    { nilai: "semua", label: "Semua", n: data.produk.length },
    ...URUTAN_CAKUPAN.map((c) => ({ nilai: c, label: LABEL_CAKUPAN[c], n: jumlahDi(c) })),
  ];
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Saring jenis paket">
          {filter.map((f) => (
            <button
              key={f.nilai}
              type="button"
              aria-pressed={saring === f.nilai}
              onClick={() => setSaring(f.nilai)}
              className={`h-9 rounded-md border px-3 text-sm transition-colors ${
                saring === f.nilai ? "border-black bg-black text-white" : "border-[#AFAFAF] bg-white text-black hover:border-[#081EEA]"
              }`}
            >
              {`${f.label} (${f.n})`}
            </button>
          ))}
        </div>
        <Button type="button" size="sm" className={TOMBOL} onClick={onTambah}>
          + Tambah paket
        </Button>
      </div>
      <p className="text-xs text-muted">
        Paket gabungan dan semua subtes boleh aktif tanpa paket satuan; harganya diisi sendiri (ada saran harga di formulir).
      </p>
      <Pesan pesan={pesan} />
      {data.produk.length === 0 ? (
        <p className="py-2 text-center text-sm text-muted">Belum ada paket. Klik &quot;Tambah paket&quot; untuk mulai.</p>
      ) : (
        kelompok.map((c) => (
          <section key={c} className="flex flex-col gap-1">
            <h3 className="text-xs font-medium text-muted">{`${LABEL_CAKUPAN[c]} (${jumlahDi(c)})`}</h3>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {data.produk
                .filter((p) => p.cakupan === c)
                .map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-black">
                        <span className="truncate font-semibold">{p.nama}</span>
                        <LencanaNetral>{LABEL_CAKUPAN[p.cakupan]}</LencanaNetral>
                        <LencanaNetral>{LABEL_TINGKAT[p.tingkat]}</LencanaNetral>
                        <Lencana aktif={p.aktif} />
                      </p>
                      <p className="truncate text-xs text-muted">
                        {ringkasanProduk(p, data.subtes.find((s) => s.id === p.subtesId)?.jumlahSoalPaket ?? null)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="secondary" className={TOMBOL} aria-label={`Edit ${p.nama}`} onClick={() => onEdit(p)}>
                        Edit
                      </Button>
                      <Button type="button" size="sm" variant="secondary" className={TOMBOL} aria-label={`Hapus ${p.nama}`} onClick={() => onHapus(p)}>
                        Hapus
                      </Button>
                    </div>
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

type Siswa = { id: string; nama: string; email: string };

function FormBeriAkses({ produk, selesai }: { produk: Produk[]; selesai: () => void }) {
  const [kata, setKata] = useState("");
  const [hasil, setHasil] = useState<Siswa[]>([]);
  const [siswa, setSiswa] = useState<Siswa | null>(null);
  const [produkId, setProdukId] = useState("");
  const [berakhir, setBerakhir] = useState("");
  const [alasan, setAlasan] = useState("");
  const { sibuk, pesan, simpan } = useSimpan();

  useEffect(() => {
    if (siswa || kata.trim().length < 2) return;
    const tunda = setTimeout(async () => {
      try {
        const r = await fetch(`/api/admin/enrollment-manual/siswa?q=${encodeURIComponent(kata.trim())}`);
        const json = await r.json();
        setHasil(json.success ? json.siswa : []);
      } catch {
        setHasil([]);
      }
    }, 300);
    return () => clearTimeout(tunda);
  }, [kata, siswa]);

  return (
    <form
      className="flex flex-col gap-3 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await simpan({ aksi: "beri_akses", userId: siswa?.id, produkId, berakhir, alasan })) selesai();
      }}
    >
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
        <Kolom label="Siswa">
          {siswa ? (
            <span className="flex h-9 items-center justify-between gap-2 text-sm text-black">
              <span className="min-w-0 truncate">{`${siswa.nama} (${siswa.email})`}</span>
              <Button type="button" size="sm" variant="secondary" className={TOMBOL} onClick={() => setSiswa(null)}>
                Ganti
              </Button>
            </span>
          ) : (
            <input
              type="text"
              value={kata}
              onChange={(e) => setKata(e.target.value)}
              placeholder="Cari nama atau email siswa"
              aria-label="Cari siswa"
              className={ISIAN}
            />
          )}
        </Kolom>
        <Kolom label="Produk">
          <select value={produkId} onChange={(e) => setProdukId(e.target.value)} aria-label="Produk" className={ISIAN}>
            <option value="">Pilih produk</option>
            {produk.map((p) => (
              <option key={p.id} value={p.id}>
                {namaPilihan(p)}
              </option>
            ))}
          </select>
        </Kolom>
        <Tanggal label="Akses berakhir pada" nilai={berakhir} onUbah={setBerakhir} />
        <Kolom label="Alasan (wajib)">
          <input type="text" value={alasan} onChange={(e) => setAlasan(e.target.value)} aria-label="Alasan" className={ISIAN} />
        </Kolom>
      </div>
      {!siswa && kata.trim().length >= 2 && hasil.length > 0 ? (
        <div className="flex flex-col">
          {hasil.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSiswa(s)}
              className="rounded-md px-3 py-1.5 text-left text-sm text-black hover:bg-surface"
            >
              {`${s.nama} (${s.email})`}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" className={TOMBOL} disabled={sibuk || !siswa || !produkId || !berakhir || !alasan.trim()}>
          {sibuk ? "Menyimpan…" : "Beri akses"}
        </Button>
        <Pesan pesan={pesan} />
      </div>
    </form>
  );
}

function FormCabut({ akses, selesai }: { akses: PemegangAkses; selesai: () => void }) {
  const [alasan, setAlasan] = useState("");
  const { sibuk, pesan, simpan } = useSimpan();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await simpan({ aksi: "cabut_akses", aksesId: akses.id, alasan })) selesai();
      }}
    >
      <h2 id="judul-cabut" className="text-lg font-semibold text-black">
        Cabut akses
      </h2>
      <p className="text-sm text-black">{`${akses.nama}: ${akses.cakupan}`}</p>
      {akses.subtesNama.length > 1 ? (
        <p className="text-xs text-muted">{`Diberikan bersama: seluruh ${akses.subtesNama.length} subtes dicabut sekaligus.`}</p>
      ) : null}
      <input
        type="text"
        value={alasan}
        onChange={(e) => setAlasan(e.target.value)}
        placeholder="Alasan (wajib)"
        aria-label="Alasan"
        className={ISIAN}
      />
      <Pesan pesan={pesan} />
      <Button type="submit" size="sm" className={TOMBOL} disabled={sibuk || !alasan.trim()}>
        {sibuk ? "Mencabut…" : "Cabut akses"}
      </Button>
    </form>
  );
}

/** Pengaturan pembayaran: harga minimum, pembatasan metode murah, batas tagihan menunggu. Validasi di server dan SQL. */
function PengaturanBayar({ awal }: { awal: DataPaketLatihan["pengaturanBayar"] }) {
  const simpan = useSimpan();
  const [minimum, setMinimum] = useState(String(awal.hargaBayarMinimum));
  const [ambang, setAmbang] = useState(String(awal.ambangMetodeMurah));
  const [maks, setMaks] = useState(String(awal.maksTagihanMenunggu));
  const [batasi, setBatasi] = useState(awal.batasiMetodeMurah);
  const [galat, setGalat] = useState<string | null>(null);
  const bulat = (teks: string) => (/^\d{1,9}$/.test(teks.trim()) ? Number(teks.trim()) : null);

  async function kirim() {
    const a = bulat(minimum);
    const b = bulat(ambang);
    const c = bulat(maks);
    if (a === null || a < 1 || a > 10_000_000) return setGalat("Harga minimum diisi 1 sampai 10.000.000.");
    if (b === null || b > 100_000_000) return setGalat("Ambang metode murah diisi 0 sampai 100.000.000.");
    if (c === null || c < 1 || c > 20) return setGalat("Batas tagihan menunggu diisi 1 sampai 20.");
    setGalat(null);
    await simpan.simpan({ aksi: "pengaturan_bayar", hargaBayarMinimum: a, ambangMetodeMurah: b, maksTagihanMenunggu: c, batasiMetodeMurah: batasi });
  }

  return (
    <section className={`${BUNGKUS} flex flex-col gap-3 px-4 py-3`}>
      <h2 className="text-base font-semibold text-black">Pengaturan pembayaran</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm text-black">
          Harga minimum (Rp)
          <input inputMode="numeric" value={minimum} onChange={(e) => setMinimum(e.target.value)} className="rounded-[12px] border border-[#E3E3E3] px-3 py-2" />
          <span className="text-xs text-muted">Harga akhir setelah diskon tidak boleh di bawah ini.</span>
        </label>
        <label className="flex flex-col gap-1 text-sm text-black">
          Ambang metode murah (Rp)
          <input inputMode="numeric" value={ambang} onChange={(e) => setAmbang(e.target.value)} className="rounded-[12px] border border-[#E3E3E3] px-3 py-2" />
          <span className="text-xs text-muted">Tagihan di bawah ini dibatasi ke QRIS dan e-wallet bila pembatasan menyala.</span>
        </label>
        <label className="flex flex-col gap-1 text-sm text-black">
          Maks. tagihan menunggu
          <input inputMode="numeric" value={maks} onChange={(e) => setMaks(e.target.value)} className="rounded-[12px] border border-[#E3E3E3] px-3 py-2" />
          <span className="text-xs text-muted">Per siswa, belum dibayar dan belum kedaluwarsa.</span>
        </label>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-medium text-black">Batasi metode untuk tagihan kecil</h3>
          <Toggle checked={batasi} disabled={simpan.sibuk} onChange={() => setBatasi((v) => !v)} label="Batasi metode untuk tagihan kecil" />
        </div>
        <p className="text-xs text-danger">Aktifkan hanya setelah pembelian kecil sungguhan terbukti. Bila penyedia pembayaran menolak, tagihan dibatalkan dan tidak diulang tanpa pembatasan.</p>
      </div>
      {galat ? <p role="alert" className="text-sm text-danger">{galat}</p> : null}
      <Pesan pesan={simpan.pesan} />
      <div>
        <Button size="sm" onClick={kirim} disabled={simpan.sibuk}>
          {simpan.sibuk ? "Menyimpan..." : "Simpan pengaturan"}
        </Button>
      </div>
    </section>
  );
}

/** `bukaAwal`: keadaan buka/tutup awal bagian (bawaan: Produk dan harga terbuka, sisanya tertutup). Keadaannya disimpan di sini. */
export default function KelolaPaketLatihanClient({
  data,
  bukaAwal,
}: {
  data: DataPaketLatihan;
  bukaAwal?: Record<string, boolean>;
}) {
  const penjualan = useSimpan();
  const [buka, setBuka] = useState<Record<string, boolean>>(bukaAwal ?? { produk: true });
  const [cabut, setCabut] = useState<PemegangAkses | null>(null);
  // Formulir: id = paket yang diedit (dicari dari data terbaru, jadi tidak usang); null = paket baru; undefined = tertutup.
  const [form, setForm] = useState<{ id: string | null } | undefined>(undefined);
  const [hapus, setHapus] = useState<Produk | null>(null);
  const [pesanDaftar, setPesanDaftar] = useState<StatusPesan>(null);
  const dibuka = (k: string) => buka[k] ?? false;
  const atur = (k: string) => (v: boolean) => setBuka((l) => ({ ...l, [k]: v }));
  const diedit = form?.id ? (data.produk.find((p) => p.id === form.id) ?? null) : null;
  const formTerbuka = form !== undefined && (form.id === null || diedit !== null);

  return (
    <>
      <section className={`${BUNGKUS} flex flex-col gap-1 px-4 py-3`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-black">Penjualan aktif</h2>
          <Toggle
            checked={data.penjualanAktif}
            disabled={penjualan.sibuk}
            onChange={() => penjualan.simpan({ aksi: "penjualan", aktif: !data.penjualanAktif })}
            label="Penjualan aktif"
          />
        </div>
        <p className="text-xs text-muted">
          Mati: siswa hanya melihat &quot;Segera hadir&quot; di halaman paket. Admin tetap bisa menguji pembelian dari halaman itu.
        </p>
        <Pesan pesan={penjualan.pesan} />
      </section>

      <PengaturanBayar awal={data.pengaturanBayar} />

      <Lipat
        id="bagian-produk"
        terbuka={dibuka("produk")}
        onUbah={atur("produk")}
        kelas={BUNGKUS}
        judul={<h2 className="text-base font-semibold text-black">Produk dan harga</h2>}
      >
        <DaftarProduk
          data={data}
          pesan={pesanDaftar}
          onTambah={() => {
            setPesanDaftar(null);
            setForm({ id: null });
          }}
          onEdit={(p) => {
            setPesanDaftar(null);
            setForm({ id: p.id });
          }}
          onHapus={(p) => {
            setPesanDaftar(null);
            setHapus(p);
          }}
        />
      </Lipat>

      <Lipat
        id="bagian-akses"
        terbuka={dibuka("akses")}
        onUbah={atur("akses")}
        kelas={BUNGKUS}
        judul={<h2 className="text-base font-semibold text-black">{`Pemegang akses (${data.akses.length})`}</h2>}
      >
        <div className="flex flex-col gap-3 p-4">
          <Lipat
            id="beri-akses"
            terbuka={dibuka("beri-akses")}
            onUbah={atur("beri-akses")}
            kelas="rounded-xl border border-line bg-white"
            judul={<span className="text-sm font-semibold text-black">Beri akses</span>}
          >
            <FormBeriAkses produk={data.produk} selesai={() => atur("beri-akses")(false)} />
          </Lipat>
          {data.akses.length === 0 ? (
            <p className="py-2 text-center text-sm text-muted">Belum ada pemegang akses.</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {data.akses.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-black">
                      <span className="font-semibold">{a.nama}</span> <span className="text-muted">{a.email}</span>
                    </p>
                    <p className="text-xs text-muted">
                      {`${a.cakupan}${a.tingkat === "hots" ? " (HOTS)" : ""} · ${LABEL_SUMBER[a.sumber] ?? a.sumber} · ${LABEL_STATUS[a.status]} · ${
                        keteranganAkhirAkses(a.sumber, a.berakhirPada)
                      }${a.alasanCabut ? ` · ${a.alasanCabut}` : ""}`}
                    </p>
                  </div>
                  {a.status !== "dicabut" ? (
                    <Button type="button" size="sm" variant="secondary" className={TOMBOL} onClick={() => setCabut(a)}>
                      Cabut
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Lipat>

      <Modal open={cabut !== null} onClose={() => setCabut(null)} labelledBy="judul-cabut">
        {cabut ? <FormCabut akses={cabut} selesai={() => setCabut(null)} /> : null}
      </Modal>

      <Modal open={formTerbuka} onClose={() => setForm(undefined)} labelledBy="judul-paket">
        {formTerbuka ? (
          <FormPaket
            key={form?.id ?? "baru"}
            produk={diedit}
            semua={data.produk}
            subtes={data.subtes}
            onSelesai={(teks) => {
              setForm(undefined);
              setPesanDaftar({ teks, gagal: false });
            }}
            onTutup={() => setForm(undefined)}
          />
        ) : null}
      </Modal>

      <Modal open={hapus !== null} onClose={() => setHapus(null)} labelledBy="judul-hapus">
        {hapus ? (
          <KonfirmasiHapus
            produk={hapus}
            onBatal={() => setHapus(null)}
            onSelesai={(teks) => {
              setHapus(null);
              setPesanDaftar({ teks, gagal: false });
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}
