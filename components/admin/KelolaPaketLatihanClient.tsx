"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import Toggle from "@/components/ui/Toggle";
import type { DataPaketLatihan, PemegangAkses, SubtesPaket } from "@/lib/admin/paketLatihan";
import {
  cekPenjagaHarga,
  JUMLAH_SOAL_BAWAAN,
  jalankanLangkah,
  langkahSimpanKartu,
  muatIsianKartu,
  nilaiDariKartu,
  periksaIsian,
  periksaJumlahSoal,
  ringkasanProduk,
  selaraskanIsian,
  susunPesanSimpan,
  keteranganAkhirAkses,
  tanggalPendek,
  type HasilLangkah,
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

async function kirimKeServer(isi: Record<string, unknown>): Promise<string | null> {
  try {
    const r = await fetch("/api/admin/paket-latihan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isi),
    });
    const json = await r.json();
    return r.ok && json.success ? null : (json.error ?? "Gagal menyimpan.");
  } catch {
    return "Gagal terhubung ke server.";
  }
}

function useSimpan() {
  const router = useRouter();
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState<StatusPesan>(null);
  /** Satu atau beberapa langkah berurutan; muat ulang bila ada yang tersimpan. */
  async function simpanLangkah(langkah: { nama: string; isi: Record<string, unknown> }[]): Promise<HasilLangkah[]> {
    setSibuk(true);
    setPesan(null);
    const hasil = await jalankanLangkah(langkah, kirimKeServer);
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

function Lencana({ aktif }: { aktif: boolean }) {
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${aktif ? "bg-[#E8F6EC] text-success" : "bg-surface-muted text-muted"}`}
    >
      {aktif ? "Aktif" : "Nonaktif"}
    </span>
  );
}

function KartuProduk({
  produk,
  semua,
  subtes,
  adaHots,
  terbuka,
  onBuka,
}: {
  produk: Produk;
  semua: Produk[];
  subtes: SubtesPaket | null;
  adaHots: boolean;
  terbuka: boolean;
  onBuka: (v: boolean) => void;
}) {
  const punyaJumlah = produk.cakupan === "subtes" && subtes !== null;
  const jumlahDimuat = subtes?.jumlahSoalPaket ?? null;
  const dimuat = { ...muatIsianKartu(produk), jumlahSoal: teks(jumlahDimuat) };
  const kunciDimuat = JSON.stringify(dimuat);
  const [isi, setIsi] = useState(dimuat);
  const [dimuatTerakhir, setDimuatTerakhir] = useState(dimuat);
  // Data baru (sesudah simpan + muat ulang): isian yang belum disentuh mengikuti data itu; pesan ada di useSimpan.
  if (kunciDimuat !== JSON.stringify(dimuatTerakhir)) {
    setDimuatTerakhir(dimuat);
    setIsi(selaraskanIsian(isi, dimuatTerakhir, dimuat));
  }
  const { sibuk, pesan, simpanLangkah } = useSimpan();
  const ubah = (bagian: Partial<typeof isi>) => setIsi((lama) => ({ ...lama, ...bagian }));
  // Tanggal berakhir akses tidak diisi dari kartu dan tidak ikut terkirim, sehingga nilai tersimpan tetap. Satu-satunya
  // pengecualian: produk lama yang MASIH bertanggal boleh dijadikan tanpa batas waktu (kirim null) lewat kotak centang.
  const [lepasTanggal, setLepasTanggal] = useState(false);
  const lepas = lepasTanggal && produk.berlakuSampai !== null;

  const nilai = { ...nilaiDariKartu(isi), ...(lepas ? { berlakuSampai: null } : {}) };
  const jumlahBaru = angka(isi.jumlahSoal);
  const langkah = langkahSimpanKartu({
    produkId: produk.id,
    subtesId: produk.subtesId,
    dimuat: produk,
    sekarang: nilai,
    punyaJumlah,
    jumlahDimuat,
    jumlahBaru,
  });
  const produkBerubah = langkah.some((l) => l.isi.aksi === "simpan_produk");
  const jumlahBerubah = langkah.some((l) => l.isi.aksi === "jumlah_soal");
  const adaPerubahan = langkah.length > 0;

  const cek = periksaIsian(nilai, produk);
  const halanganProduk = !produkBerubah
    ? null
    : "pesan" in cek
      ? cek.pesan
      : cekPenjagaHarga(semua.map((p) => (p.id === produk.id ? { ...p, ...nilai } : p)));
  const halanganJumlah = jumlahBerubah ? periksaJumlahSoal(jumlahBaru) : null;
  const halangan = halanganProduk ?? halanganJumlah;

  const minimal = 2 * (jumlahBaru ?? JUMLAH_SOAL_BAWAAN);
  const reguler = subtes ? subtes.terbit.mudah + subtes.terbit.sedang : 0;
  const kurang = !punyaJumlah
    ? []
    : [
        reguler < minimal ? `Soal mudah + sedang baru ${reguler}, sebaiknya minimal ${minimal}.` : "",
        adaHots && subtes && subtes.terbit.hots < minimal ? `Soal HOTS baru ${subtes.terbit.hots}, sebaiknya minimal ${minimal}.` : "",
      ].filter(Boolean);

  return (
    <Lipat
      id={`produk-${produk.id}`}
      terbuka={terbuka}
      onUbah={onBuka}
      kelas="rounded-xl border border-line bg-white"
      judul={
        <span className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-3">
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold text-black">{namaProduk(produk)}</span>
            <Lencana aktif={produk.aktif} />
          </span>
          <span className="truncate text-xs text-muted sm:text-sm">{ringkasanProduk(produk, jumlahDimuat)}</span>
        </span>
      }
    >
      <form
        className="flex flex-col gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (halangan || !adaPerubahan) return;
          // Hanya yang berubah dikirim; hasil tiap langkah dilaporkan terpisah.
          simpanLangkah(langkah);
        }}
      >
        <div className="flex items-center gap-2 text-sm text-black">
          <Toggle checked={isi.aktif} onChange={() => ubah({ aktif: !isi.aktif })} label={`Aktifkan ${namaProduk(produk)}`} />
          {isi.aktif ? "Aktif" : "Nonaktif"}
          <span className="text-xs text-muted">Aktif cukup dengan harga normal. Akses yang dibeli berlaku tanpa batas waktu.</span>
        </div>
        {produk.berlakuSampai !== null ? (
          <label className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={lepasTanggal} onChange={(e) => setLepasTanggal(e.target.checked)} />
            <span>
              Produk ini masih dibatasi sampai {tanggalPendek(produk.berlakuSampai)} (pengaturan lama).{" "}
              <span className="text-black">Jadikan tanpa batas waktu.</span>
            </span>
          </label>
        ) : null}
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          <Angka label="Harga normal (Rp)" nilai={isi.hargaNormal} onUbah={(v) => ubah({ hargaNormal: v })} />
          <Angka
            label="Harga setelah diskon (Rp)"
            bantu="Kosong = tanpa diskon."
            nilai={isi.hargaDiskon}
            onUbah={(v) => ubah({ hargaDiskon: v })}
          />
          {punyaJumlah ? (
            <Angka
              label="Jumlah soal per latihan"
              bantu="Jumlah soal yang diterima pembeli tiap kali memulai latihan di subtes ini."
              nilai={isi.jumlahSoal}
              onUbah={(v) => ubah({ jumlahSoal: v })}
              contoh={`Bawaan ${JUMLAH_SOAL_BAWAAN}`}
            />
          ) : (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted">Jumlah soal per latihan</span>
              <span className="text-xs text-muted">Memakai jumlah soal tiap subtes.</span>
            </div>
          )}
          <Tanggal
            label="Penjualan ditutup (opsional)"
            bantu="Setelah tanggal ini paket tidak bisa dibeli. Kosong = dijual selama aktif."
            nilai={isi.dijualSampai}
            onUbah={(v) => ubah({ dijualSampai: v })}
          />
        </div>
        {halangan ? <p className="text-sm text-danger">{halangan}</p> : null}
        {kurang.map((k) => (
          <p key={k} className="text-sm text-danger">
            {k}
          </p>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" className={TOMBOL} disabled={sibuk || halangan !== null || !adaPerubahan}>
            {sibuk ? "Menyimpan…" : "Simpan"}
          </Button>
          <Pesan pesan={pesan} />
        </div>
      </form>
    </Lipat>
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
                {namaProduk(p)}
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

/** `bukaAwal`: keadaan buka/tutup awal (bawaan: Produk dan harga terbuka, sisanya tertutup). Keadaannya disimpan di sini, bukan di kartu. */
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
  const adaHots = data.produk.some((p) => p.tingkat === "hots" && p.aktif);
  const dibuka = (k: string) => buka[k] ?? false;
  const atur = (k: string) => (v: boolean) => setBuka((l) => ({ ...l, [k]: v }));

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
        <p className="text-xs text-muted">Siswa belum bisa membeli sampai halaman pembayaran paket tersedia.</p>
        <Pesan pesan={penjualan.pesan} />
      </section>

      <Lipat
        id="bagian-produk"
        terbuka={dibuka("produk")}
        onUbah={atur("produk")}
        kelas={BUNGKUS}
        judul={<h2 className="text-base font-semibold text-black">Produk dan harga</h2>}
      >
        <div className="flex flex-col gap-2 p-4">
          <p className="text-xs text-muted">
            Aktifkan paket per subtes dulu, baru paket semua subtes. Harganya harus lebih murah daripada totalnya.
          </p>
          {data.produk.map((p) => (
            <KartuProduk
              key={p.id}
              produk={p}
              semua={data.produk}
              subtes={data.subtes.find((s) => s.id === p.subtesId) ?? null}
              adaHots={adaHots}
              terbuka={dibuka(`produk-${p.id}`)}
              onBuka={atur(`produk-${p.id}`)}
            />
          ))}
        </div>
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
    </>
  );
}
