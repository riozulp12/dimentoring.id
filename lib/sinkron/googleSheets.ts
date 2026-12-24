import "server-only";
import { createSign } from "node:crypto";
import { pastikanTabSinkron, type Sel, type TabSinkron } from "@/lib/shared/sinkronSheets";

/**
 * Google Sheets API lewat service account tanpa dependensi tambahan: yang dibutuhkan hanya satu JWT RS256
 * (node:crypto) dan beberapa panggilan fetch. Pesan galat tidak memuat isi sel, kunci, atau token.
 */

const URL_API = "https://sheets.googleapis.com/v4/spreadsheets";
const URL_TOKEN = "https://oauth2.googleapis.com/token";

const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");

export async function ambilToken(kredensialJson: string): Promise<string> {
  let kred: { client_email?: string; private_key?: string };
  try {
    kred = JSON.parse(kredensialJson);
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON bukan JSON.");
  }
  if (!kred.client_email || !kred.private_key) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON tidak memuat client_email dan private_key.");
  }
  const kini = Math.floor(Date.now() / 1000);
  const isi = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: kred.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: URL_TOKEN,
    iat: kini,
    exp: kini + 3600,
  })}`;
  const tanda = createSign("RSA-SHA256").update(isi).sign(kred.private_key, "base64url");
  const res = await fetch(URL_TOKEN, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${isi}.${tanda}`,
    }),
  });
  if (!res.ok) throw new Error(`Token Google ditolak (HTTP ${res.status}).`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/** Nama tab diperiksa di sini: tidak ada jalur menulis/menghapus yang tidak lewat fungsi ini. */
const rentang = (tab: string, a1: string) => `'${pastikanTabSinkron(tab)}'!${a1}`;

export function hurufKolom(n: number): string {
  return n <= 26 ? String.fromCharCode(64 + n) : hurufKolom(Math.floor((n - 1) / 26)) + hurufKolom(((n - 1) % 26) + 1);
}

interface Lembar {
  properties: { title: string; gridProperties: { rowCount: number; columnCount: number } };
}

/**
 * Timpa isi tab sinkron (`baris` termasuk header). Urutannya tulis dulu, baru bersihkan sisa di bawah/kanan,
 * supaya kegagalan di tengah tidak meninggalkan tab kosong.
 */
export async function tulisSpreadsheet(
  token: string,
  spreadsheetId: string,
  isi: Partial<Record<TabSinkron, Sel[][]>>,
): Promise<void> {
  const tab = Object.keys(isi).map(pastikanTabSinkron);
  const dasar = `${URL_API}/${encodeURIComponent(spreadsheetId)}`;
  const panggil = async (jalur: string, method = "GET", body?: object) => {
    const res = await fetch(`${dasar}${jalur}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`Google Sheets ${method} gagal (HTTP ${res.status}).`);
    return res.json();
  };
  const daftar = async () =>
    ((await panggil("?fields=sheets.properties(title,gridProperties)")) as { sheets: Lembar[] }).sheets;

  let lembar = await daftar();
  const belumAda = tab.filter((t) => !lembar.some((l) => l.properties.title === t));
  if (belumAda.length > 0) {
    await panggil(":batchUpdate", "POST", {
      requests: belumAda.map((title) => ({ addSheet: { properties: { title } } })),
    });
    lembar = await daftar();
  }

  for (const t of tab) {
    const baris = isi[t]!;
    const lebar = baris[0].length;
    await panggil(`/values/${encodeURIComponent(rentang(t, "A1"))}?valueInputOption=RAW`, "PUT", { values: baris });

    const grid = lembar.find((l) => l.properties.title === t)!.properties.gridProperties;
    const sisa: string[] = [];
    if (grid.rowCount > baris.length) {
      sisa.push(rentang(t, `A${baris.length + 1}:${hurufKolom(grid.columnCount)}${grid.rowCount}`));
    }
    if (grid.columnCount > lebar) {
      sisa.push(rentang(t, `${hurufKolom(lebar + 1)}1:${hurufKolom(grid.columnCount)}${baris.length}`));
    }
    if (sisa.length > 0) await panggil("/values:batchClear", "POST", { ranges: sisa });
  }
}
