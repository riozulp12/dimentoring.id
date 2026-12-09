"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Button from "@/components/ui/Button";
import InputField from "@/components/ui/InputField";
import Modal from "@/components/ui/Modal";
import SelectField from "@/components/ui/SelectField";
import Toggle from "@/components/ui/Toggle";
import { FIELD_BASE, FIELD_SIZES, fieldTone } from "@/components/ui/inputFieldStyles";
import type { DataPaketLatihan, PemegangAkses, SubtesPaket } from "@/lib/admin/paketLatihan";
import {
  cekPenjagaHarga,
  isianBerubah,
  JUMLAH_SOAL_BAWAAN,
  muatIsianKartu,
  nilaiDariKartu,
  periksaIsian,
  tanggalAkhirAkses,
  type Produk,
} from "@/lib/shared/latihan/paket";

const KARTU = "rounded-[20px] border-[0.8px] border-[#E3E3E3] bg-white px-5 py-4 sm:px-6";
const LABEL_SUMBER: Record<string, string> = { bayar: "Pembelian", bonus_kelas: "Bonus kelas", admin: "Diberikan Admin" };
const LABEL_STATUS: Record<PemegangAkses["status"], string> = {
  aktif: "Aktif",
  berakhir: "Berakhir",
  dicabut: "Dicabut",
  tidak_berlaku: "Tidak berlaku",
};

type StatusPesan = { teks: string; gagal: boolean } | null;

function useSimpan() {
  const router = useRouter();
  const [sibuk, setSibuk] = useState(false);
  const [pesan, setPesan] = useState<StatusPesan>(null);
  async function simpan(isi: Record<string, unknown>): Promise<boolean> {
    setSibuk(true);
    setPesan(null);
    let galat: string | null = "Gagal terhubung ke server.";
    try {
      const r = await fetch("/api/admin/paket-latihan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isi),
      });
      const json = await r.json();
      galat = r.ok && json.success ? null : (json.error ?? "Gagal menyimpan.");
    } catch {
      // pesan bawaan di atas
    }
    setSibuk(false);
    setPesan({ teks: galat ?? "Tersimpan.", gagal: galat !== null });
    if (galat === null) router.refresh();
    return galat === null;
  }
  return { sibuk, pesan, simpan };
}

function Pesan({ pesan }: { pesan: StatusPesan }) {
  return (
    <p role="status" className={`text-sm empty:hidden ${pesan?.gagal ? "text-danger" : "text-success"}`}>
      {pesan?.teks}
    </p>
  );
}

function Tanggal({ label, nilai, onUbah }: { label: string; nilai: string; onUbah: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm text-muted">
      {label}
      <input
        type="date"
        value={nilai}
        onChange={(e) => onUbah(e.target.value)}
        className={`${FIELD_BASE} ${FIELD_SIZES.md} ${fieldTone("default")}`}
      />
    </label>
  );
}

function Angka({ label, nilai, onUbah, contoh }: { label: string; nilai: string; onUbah: (v: string) => void; contoh?: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm text-muted">
      {label}
      <InputField
        type="text"
        inputMode="numeric"
        value={nilai}
        placeholder={contoh}
        onChange={(e) => onUbah(e.target.value.replace(/\D/g, ""))}
      />
    </label>
  );
}

const teks = (v: number | string | null) => (v === null ? "" : String(v));
const angka = (v: string) => (v === "" ? null : Number(v));
const namaProduk = (p: Produk) => (p.tingkat === "hots" ? `${p.nama} (HOTS)` : p.nama);

function KartuProduk({ produk, semua }: { produk: Produk; semua: Produk[] }) {
  // Nilai yang dimuat = patokan "berubah atau tidak". Data baru (sesudah simpan + muat ulang) menyetel ulang isian
  // dari data itu; pesan "Tersimpan." ada di useSimpan, jadi tidak ikut hilang.
  const dimuat = muatIsianKartu(produk);
  const kunciDimuat = JSON.stringify(dimuat);
  const [isi, setIsi] = useState(dimuat);
  const [kunciIsi, setKunciIsi] = useState(kunciDimuat);
  if (kunciIsi !== kunciDimuat) {
    setKunciIsi(kunciDimuat);
    setIsi(dimuat);
  }
  const { sibuk, pesan, simpan } = useSimpan();
  const ubah = (bagian: Partial<typeof isi>) => setIsi((lama) => ({ ...lama, ...bagian }));
  const nilai = nilaiDariKartu(isi);
  const berubah = isianBerubah(nilaiDariKartu(dimuat), nilai);
  const adaPerubahan = Object.keys(berubah).length > 0;
  const cek = periksaIsian(nilai);
  const halangan = "pesan" in cek ? cek.pesan : cekPenjagaHarga(semua.map((p) => (p.id === produk.id ? { ...p, ...nilai } : p)));

  return (
    <form
      className={`${KARTU} flex flex-col gap-3`}
      onSubmit={(e) => {
        e.preventDefault();
        // Hanya isian yang diubah dikirim: kolom lain dipertahankan database (aman bila Admin lain baru menyimpan).
        if (!halangan && adaPerubahan) simpan({ aksi: "simpan_produk", produkId: produk.id, ...berubah });
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-black">{namaProduk(produk)}</h3>
        <span className="flex items-center gap-2 text-sm text-black">
          {isi.aktif ? "Aktif" : "Nonaktif"}
          <Toggle checked={isi.aktif} onChange={() => ubah({ aktif: !isi.aktif })} label={`Aktifkan ${namaProduk(produk)}`} />
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Angka label="Harga normal (Rp)" nilai={isi.hargaNormal} onUbah={(v) => ubah({ hargaNormal: v })} />
        <Angka
          label="Harga setelah diskon (Rp)"
          nilai={isi.hargaDiskon}
          onUbah={(v) => ubah({ hargaDiskon: v })}
          contoh="Kosong = tanpa diskon"
        />
        <Angka
          label="Durasi minimum (hari)"
          nilai={isi.durasiMinimumHari}
          onUbah={(v) => ubah({ durasiMinimumHari: v })}
          contoh="Opsional"
        />
        <Tanggal label="Akses berakhir" nilai={isi.berlakuSampai} onUbah={(v) => ubah({ berlakuSampai: v })} />
        <Tanggal label="Penjualan ditutup (opsional)" nilai={isi.dijualSampai} onUbah={(v) => ubah({ dijualSampai: v })} />
      </div>
      {halangan ? <p className="text-sm text-danger">{halangan}</p> : null}
      <Pesan pesan={pesan} />
      <Button type="submit" size="sm" className="w-full sm:w-fit" disabled={sibuk || halangan !== null || !adaPerubahan}>
        {sibuk ? "Menyimpan…" : "Simpan"}
      </Button>
    </form>
  );
}

function BarisSubtes({ subtes, adaHots }: { subtes: SubtesPaket; adaHots: boolean }) {
  const [jumlah, setJumlah] = useState(teks(subtes.jumlahSoalPaket));
  const { sibuk, pesan, simpan } = useSimpan();
  const minimal = 2 * (angka(jumlah) ?? JUMLAH_SOAL_BAWAAN);
  const reguler = subtes.terbit.mudah + subtes.terbit.sedang;
  const kurang = [
    reguler < minimal ? `Soal mudah + sedang baru ${reguler}, sebaiknya minimal ${minimal}.` : "",
    adaHots && subtes.terbit.hots < minimal ? `Soal HOTS baru ${subtes.terbit.hots}, sebaiknya minimal ${minimal}.` : "",
  ].filter(Boolean);

  return (
    <form
      className={`${KARTU} flex flex-col gap-2`}
      onSubmit={(e) => {
        e.preventDefault();
        simpan({ aksi: "jumlah_soal", subtesId: subtes.id, jumlah: angka(jumlah) });
      }}
    >
      <h3 className="font-semibold text-black">{subtes.nama}</h3>
      <p className="text-sm text-muted">{`Soal terbit: mudah ${subtes.terbit.mudah}, sedang ${subtes.terbit.sedang}, HOTS ${subtes.terbit.hots}`}</p>
      <div className="flex flex-wrap items-end gap-3">
        <Angka label="Soal per latihan berbayar" nilai={jumlah} onUbah={setJumlah} contoh={`Bawaan ${JUMLAH_SOAL_BAWAAN}`} />
        <Button type="submit" size="sm" variant="secondary" disabled={sibuk}>
          Simpan
        </Button>
      </div>
      {kurang.map((k) => (
        <p key={k} className="text-sm text-danger">
          {k}
        </p>
      ))}
      <Pesan pesan={pesan} />
    </form>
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
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await simpan({ aksi: "beri_akses", userId: siswa?.id, produkId, berakhir, alasan })) selesai();
      }}
    >
      <h2 id="judul-beri-akses" className="text-lg font-semibold text-black">
        Beri akses
      </h2>
      {siswa ? (
        <div className="flex items-center justify-between gap-2 text-sm text-black">
          <span className="min-w-0 break-all">{`${siswa.nama} (${siswa.email})`}</span>
          <Button type="button" size="sm" variant="secondary" onClick={() => setSiswa(null)}>
            Ganti
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <InputField
            type="text"
            value={kata}
            onChange={(e) => setKata(e.target.value)}
            placeholder="Cari nama atau email siswa"
            aria-label="Cari siswa"
          />
          {kata.trim().length >= 2
            ? hasil.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSiswa(s)}
                  className="rounded-[12px] px-3 py-2 text-left text-sm text-black hover:bg-surface"
                >
                  {`${s.nama} (${s.email})`}
                </button>
              ))
            : null}
        </div>
      )}
      <SelectField
        value={produkId}
        onChange={(e) => setProdukId(e.target.value)}
        placeholder="Pilih produk"
        aria-label="Produk"
        options={produk.map((p) => ({ value: p.id, label: namaProduk(p) }))}
      />
      <Tanggal label="Akses berakhir" nilai={berakhir} onUbah={setBerakhir} />
      <InputField
        type="text"
        value={alasan}
        onChange={(e) => setAlasan(e.target.value)}
        placeholder="Alasan (wajib)"
        aria-label="Alasan"
      />
      <Pesan pesan={pesan} />
      <Button type="submit" disabled={sibuk || !siswa || !produkId || !berakhir || !alasan.trim()}>
        {sibuk ? "Menyimpan…" : "Beri akses"}
      </Button>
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
      <InputField
        type="text"
        value={alasan}
        onChange={(e) => setAlasan(e.target.value)}
        placeholder="Alasan (wajib)"
        aria-label="Alasan"
      />
      <Pesan pesan={pesan} />
      <Button type="submit" disabled={sibuk || !alasan.trim()}>
        {sibuk ? "Mencabut…" : "Cabut akses"}
      </Button>
    </form>
  );
}

export default function KelolaPaketLatihanClient({ data }: { data: DataPaketLatihan }) {
  const penjualan = useSimpan();
  const [beri, setBeri] = useState(false);
  const [cabut, setCabut] = useState<PemegangAkses | null>(null);
  const adaHots = data.produk.some((p) => p.tingkat === "hots" && p.aktif);

  return (
    <>
      <section className={`${KARTU} flex flex-col gap-2`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-black">Penjualan aktif</h2>
          <Toggle
            checked={data.penjualanAktif}
            disabled={penjualan.sibuk}
            onChange={() => penjualan.simpan({ aksi: "penjualan", aktif: !data.penjualanAktif })}
            label="Penjualan aktif"
          />
        </div>
        <p className="text-sm text-muted">Siswa belum bisa membeli sampai halaman pembayaran paket tersedia.</p>
        <Pesan pesan={penjualan.pesan} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-black">Produk dan harga</h2>
        <p className="text-sm text-muted">
          Aktifkan paket per subtes dulu, baru paket semua subtes. Harganya harus lebih murah daripada totalnya.
        </p>
        {data.produk.map((p) => (
          <KartuProduk key={p.id} produk={p} semua={data.produk} />
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-black">Jumlah soal per paket</h2>
        {data.subtes.map((s) => (
          <BarisSubtes key={s.id} subtes={s} adaHots={adaHots} />
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-black">Pemegang akses</h2>
          <Button type="button" size="sm" onClick={() => setBeri(true)}>
            Beri akses
          </Button>
        </div>
        {data.akses.length === 0 ? <p className={`${KARTU} text-center text-muted`}>Belum ada pemegang akses.</p> : null}
        {data.akses.map((a) => (
          <div key={a.id} className={`${KARTU} flex flex-wrap items-center justify-between gap-3`}>
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-black">{a.nama}</p>
              <p className="break-all text-muted">{a.email}</p>
              <p className="text-black">{`${a.cakupan}${a.tingkat === "hots" ? " (HOTS)" : ""} · ${LABEL_SUMBER[a.sumber] ?? a.sumber}`}</p>
              <p className="text-muted">
                {`${LABEL_STATUS[a.status]} · ${a.berakhirPada ? `sampai ${tanggalAkhirAkses(a.berakhirPada)}` : "mengikuti kelas"}`}
                {a.alasanCabut ? ` · ${a.alasanCabut}` : ""}
              </p>
            </div>
            {a.status !== "dicabut" ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => setCabut(a)}>
                Cabut
              </Button>
            ) : null}
          </div>
        ))}
      </section>

      <Modal open={beri} onClose={() => setBeri(false)} labelledBy="judul-beri-akses">
        <FormBeriAkses produk={data.produk} selesai={() => setBeri(false)} />
      </Modal>
      <Modal open={cabut !== null} onClose={() => setCabut(null)} labelledBy="judul-cabut">
        {cabut ? <FormCabut akses={cabut} selesai={() => setCabut(null)} /> : null}
      </Modal>
    </>
  );
}
