"use client";

import InputField from "@/components/ui/InputField";
import { bolehDiisi, mapelTerisi, selBlok, type BlokMapel, type IsianMapel } from "@/lib/assessment/formMapel";
import { DAFTAR_MAPEL, pelanggaranBatas, type SelMapel } from "@/lib/assessment/nilaiMapelPendukung";

const LABEL = "text-base font-medium tracking-[-0.02em] text-black sm:text-lg";
const BANTU = "text-sm text-[#7E7C7C] sm:text-base";
const bersihkan = (v: string) => v.replace(/[^0-9.]/g, "").replace(/^([^.]*\.)|\./g, "$1");

function Isian({
  id,
  label,
  nilai,
  onUbah,
  disabled,
}: {
  id: string;
  label: string;
  nilai: string;
  onUbah: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-base text-black">
        {label}
      </label>
      <InputField
        id={id}
        type="text"
        size="md"
        inputMode="decimal"
        placeholder="0-100"
        value={nilai}
        disabled={disabled}
        status={nilai !== "" && !(Number(nilai) >= 0 && Number(nilai) <= 100) ? "error" : "default"}
        onChange={(e) => onUbah(bersihkan(e.target.value))}
      />
    </div>
  );
}

function kalimatBatas(sel: SelMapel): string {
  const salahSatu = sel.grup.filter((g) => g.length > 1).map((g) => g.join(" atau "));
  return `Paling banyak ${sel.maks} mapel${salahSatu.length ? `, dan hanya satu dari ${salahSatu.join("; ")}` : ""}. Isian yang melewati batas dinonaktifkan.`;
}

export default function IsianMapelPendukung({
  isian,
  onUbah,
  blok,
}: {
  isian: IsianMapel;
  onUbah: (isian: IsianMapel) => void;
  blok: BlokMapel[];
}) {
  const ubahNilai = (mapel: string) => (v: string) => onUbah({ ...isian, nilai: { ...isian.nilai, [mapel]: v } });
  const inputMapel = (mapel: string, id: string) => (
    <Isian
      key={mapel}
      id={id}
      label={`Rata-rata nilai rapor ${mapel} (semester 1-5)`}
      nilai={isian.nilai[mapel] ?? ""}
      disabled={!bolehDiisi(isian, blok, mapel)}
      onUbah={ubahNilai(mapel)}
    />
  );
  const terisi = mapelTerisi(isian, blok);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-x-16">
        <div className="flex flex-col gap-3">
          <label htmlFor="jenis-sekolah" className={LABEL}>
            Jenis Sekolah
          </label>
          <InputField
            id="jenis-sekolah"
            type="dropdown"
            size="md"
            placeholder="Pilih salah satu"
            options={[
              { value: "sma", label: "SMA/MA" },
              { value: "smk", label: "SMK/MAK" },
            ]}
            value={isian.jenisSekolah}
            onChange={(e) => onUbah({ ...isian, jenisSekolah: e.target.value as IsianMapel["jenisSekolah"] })}
          />
        </div>
        {isian.jenisSekolah === "sma" ? (
          <div className="flex flex-col gap-3">
            <label htmlFor="kurikulum" className={LABEL}>
              Kurikulum
            </label>
            <InputField
              id="kurikulum"
              type="dropdown"
              size="md"
              options={[
                { value: "merdeka", label: "Kurikulum Merdeka" },
                { value: "k13", label: "Kurikulum 2013" },
              ]}
              value={isian.kurikulum}
              onChange={(e) => onUbah({ ...isian, kurikulum: e.target.value as IsianMapel["kurikulum"] })}
            />
          </div>
        ) : null}
        {isian.jenisSekolah === "sma" && isian.kurikulum === "k13" ? (
          <div className="flex flex-col gap-3">
            <label htmlFor="peminatan" className={LABEL}>
              Peminatan
            </label>
            <InputField
              id="peminatan"
              type="dropdown"
              size="md"
              placeholder="Pilih salah satu"
              options={[
                { value: "IPA", label: "IPA" },
                { value: "IPS", label: "IPS" },
                { value: "BAHASA", label: "Bahasa" },
              ]}
              value={isian.peminatanK13}
              onChange={(e) => onUbah({ ...isian, peminatanK13: e.target.value as IsianMapel["peminatanK13"] })}
            />
          </div>
        ) : null}
      </div>

      {isian.jenisSekolah === "smk" ? (
        <>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-x-16">
            <Isian
              id="smk-dasar"
              label="Rata-rata nilai mapel dasar-dasar program keahlian (opsional)"
              nilai={isian.smkDasar}
              onUbah={(v) => onUbah({ ...isian, smkDasar: v })}
            />
            <Isian
              id="smk-produk"
              label="Nilai produk/projek kreatif dan kewirausahaan (opsional)"
              nilai={isian.smkProduk}
              onUbah={(v) => onUbah({ ...isian, smkProduk: v })}
            />
          </div>
          <p className={BANTU}>
            Mapel pendukung dan bobot ditentukan tiap PTN. Cek kesesuaian program keahlianmu dengan prodi di PTN tujuan.
          </p>
        </>
      ) : null}

      {isian.jenisSekolah === "sma" ? (
        <>
          <p className={BANTU}>Nilai yang kamu isi hanya untuk estimasi.</p>
          {blok.length === 0 ? <p className={BANTU}>Pilih program studi dulu untuk melihat mapel pendukungnya.</p> : null}
          {blok.map((b, i) => {
            const sel = selBlok(isian, b);
            const pilihanBebas = isian.bebas[i] ?? "";
            const pesan = sel ? pelanggaranBatas(terisi, sel) : null;
            return (
              <div key={i} className="flex flex-col gap-3">
                <h3 className={LABEL}>Mapel pendukung untuk {b.namaProdi}</h3>
                {!b.kelompok ? (
                  <p className={BANTU}>
                    Mapel pendukung belum tersedia untuk prodi ini, memakai nilai rapor sebagai pendekatan.
                  </p>
                ) : !sel ? (
                  <p className={BANTU}>
                    {isian.kurikulum === "k13" && !isian.peminatanK13
                      ? "Pilih peminatan dulu."
                      : "Mapel pendukung belum tersedia untuk prodi ini, memakai nilai rapor sebagai pendekatan."}
                  </p>
                ) : sel.bebas ? (
                  <>
                    <p className={BANTU}>
                      Prodi ini membolehkan mapel apa saja. Dipakai satu nilai tertinggi dari semua mapel yang kamu isi.
                    </p>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-x-16">
                      <InputField
                        id={`mapel-bebas-${i}`}
                        aria-label={`Pilih mapel pendukung untuk ${b.namaProdi}`}
                        type="dropdown"
                        size="md"
                        placeholder="Pilih mapel"
                        options={DAFTAR_MAPEL.map((m) => ({ value: m, label: m }))}
                        value={pilihanBebas}
                        onChange={(e) => onUbah({ ...isian, bebas: { ...isian.bebas, [i]: e.target.value } })}
                      />
                      {pilihanBebas ? inputMapel(pilihanBebas, `mapel-${i}-bebas-nilai`) : null}
                    </div>
                  </>
                ) : (
                  <>
                    <p className={BANTU}>{kalimatBatas(sel)}</p>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-x-16">
                      {sel.grup.flat().map((m) => inputMapel(m, `mapel-${i}-${m}`))}
                    </div>
                    {pesan ? <p className="text-base text-[#E70A0A]">{pesan}</p> : null}
                  </>
                )}
              </div>
            );
          })}
        </>
      ) : null}
    </div>
  );
}
