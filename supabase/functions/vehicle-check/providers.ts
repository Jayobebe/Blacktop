// Official vehicle records, country by country, each turned into the one shape the app shows.
// Only what a government publishes for anyone to look up: nothing about a keeper comes from any of them.
//
//   GB  DVLA Vehicle Enquiry Service (tax, MOT status, the vehicle; secret DVLA_VES_KEY) and DVSA's
//       MOT history API (tests, advisories, recalls; secrets DVSA_API_KEY, DVSA_CLIENT_ID,
//       DVSA_CLIENT_SECRET, DVSA_TOKEN_URL). Either alone works; both are free, by application.
//       Open Government Licence v3.0: the app carries the credit.
//   NL  RDW open data (no key): APK expiry, insurance, open recall, the vehicle.
//   NO  Statens vegvesen's enkeltoppslag (free key, secret VEGVESEN_API_KEY): inspection deadline, the vehicle.
//   IL  data.gov.il's registers (no key): the vehicle and, for cars, its licence date.
//   US  NHTSA, by VIN (no key): the vehicle, and the recalls its model has had.

export type Country = "GB" | "NL" | "NO" | "IL" | "US";

export interface VehicleRecord {
  country: Country;
  /** Where it came from, as it's credited. */
  source: string;
  make: string | null;
  model: string | null;
  colour: string | null;
  year: number | null;
  fuel: string | null;
  engineCc: number | null;
  /** YYYY-MM-DD */
  firstRegistered: string | null;
  tax: { status: string; due: string | null } | null;
  /** The periodic inspection (MOT, APK, EU-kontroll). */
  inspection: { status: "valid" | "expired" | "none" | "unknown"; expires: string | null } | null;
  insured: boolean | null;
  /** Off the road for good, or going abroad. */
  scrapped: boolean;
  exported: boolean;
  /** `open`: the register says this vehicle has one outstanding. `items`: recalls of the model (US). */
  recalls: { open: boolean | null; items: Array<{ id: string; title: string; date: string | null }> } | null;
  tests: VehicleTest[];
}
export interface VehicleTest {
  date: string;
  passed: boolean;
  odometer: number | null;
  unit: "mi" | "km" | null;
  notes: Array<{ text: string; kind: NoteKind }>;
}
type NoteKind = "advisory" | "minor" | "major" | "dangerous" | "other";

type Env = (name: string) => string | undefined;
type J = Record<string, unknown>;

const TIMEOUT = 10_000;
const str = (v: unknown, max = 60): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const num = (v: unknown): number | null => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isFinite(n) && n > 0 ? n : null;
};
/** 2027-11-28, 2027-11-28T..., 20271128, 2027.11.28 as 2027-11-28. */
export const day = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  const m = /^(\d{4})[-.]?(\d{2})[-.]?(\d{2})/.exec(s);
  return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `${m[1]}-${m[2]}-${m[3]}` : null;
};
const today = () => new Date().toISOString().slice(0, 10);
const until = (d: string) => ({ status: d >= today() ? ("valid" as const) : ("expired" as const), expires: d });
export const blank = (country: Country, source: string): VehicleRecord => ({
  country, source, make: null, model: null, colour: null, year: null, fuel: null, engineCc: null, firstRegistered: null,
  tax: null, inspection: null, insured: null, scrapped: false, exported: false, recalls: null, tests: [],
});

/** What's been found, nothing found, or the register couldn't be asked. */
export type Answer = { found: VehicleRecord | null } | { error: true };

async function get(url: string, init: RequestInit = {}): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* an empty answer */
  }
  return { status: res.status, body };
}

// ── Great Britain and Northern Ireland ───────────────────────────────────────

let token: { value: string; until: number } | null = null;
async function dvsaToken(env: Env): Promise<string | null> {
  if (token && token.until > Date.now()) return token.value;
  const { status, body } = await get(env("DVSA_TOKEN_URL")!, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: env("DVSA_CLIENT_ID")!,
      client_secret: env("DVSA_CLIENT_SECRET")!,
      scope: "https://tapi.dvsa.gov.uk/.default",
    }),
  });
  const t = str((body as J)?.access_token, 5000);
  if (status !== 200 || !t) return null;
  token = { value: t, until: Date.now() + (Number((body as J).expires_in) || 3600) * 1000 - 120_000 };
  return t;
}
const hasVes = (env: Env) => !!env("DVLA_VES_KEY");
const hasMot = (env: Env) => !!(env("DVSA_API_KEY") && env("DVSA_CLIENT_ID") && env("DVSA_CLIENT_SECRET") && env("DVSA_TOKEN_URL"));

export function fromVes(v: J, into: VehicleRecord) {
  into.make = str(v.make);
  into.colour = str(v.colour);
  into.year = num(v.yearOfManufacture);
  into.fuel = str(v.fuelType);
  into.engineCc = num(v.engineCapacity);
  const taxed = str(v.taxStatus);
  if (taxed) into.tax = { status: taxed, due: day(v.taxDueDate) };
  const mot = str(v.motStatus);
  const expires = day(v.motExpiryDate ?? v.motExpiry);
  into.inspection = { status: mot === "Valid" ? "valid" : mot === "Not valid" ? "expired" : /no details/i.test(mot ?? "") ? "none" : "unknown", expires };
  into.scrapped = v.markedAsScrapped === true;
  into.exported = v.markedForExport === true;
  const month = v.monthOfFirstRegistration;
  if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) into.firstRegistered = `${month}-01`;
  else if (num(v.yearOfFirstRegistration) && num(month)) into.firstRegistered = `${v.yearOfFirstRegistration}-${String(month).padStart(2, "0")}-01`;
}

function noteKind(d: J): NoteKind {
  const kind = String(d.type ?? "").toLowerCase();
  if (d.dangerous === true || kind === "dangerous") return "dangerous";
  if (kind === "advisory" || kind === "minor" || kind === "major") return kind;
  return kind === "prs" || kind === "fail" ? "major" : "other";
}

export function fromMot(v: J, into: VehicleRecord) {
  into.make ??= str(v.make);
  into.model = str(v.model);
  into.colour ??= str(v.primaryColour);
  into.fuel ??= str(v.fuelType);
  into.engineCc ??= num(v.engineSize);
  into.firstRegistered = day(v.registrationDate) ?? day(v.firstUsedDate) ?? into.firstRegistered;
  into.year ??= num(String(v.manufactureDate ?? "").slice(0, 4));
  const recall = str(v.hasOutstandingRecall);
  if (recall) into.recalls = { open: recall === "Yes" ? true : recall === "No" ? false : null, items: [] };
  const tests = Array.isArray(v.motTests) ? (v.motTests as J[]) : [];
  into.tests = tests
    .flatMap((t): VehicleTest[] => {
      const date = day(t.completedDate);
      if (!date) return [];
      const unit = String(t.odometerUnit ?? "").toLowerCase();
      const defects = Array.isArray(t.defects) ? (t.defects as J[]) : [];
      return [{
        date,
        passed: t.testResult === "PASSED",
        odometer: t.odometerResultType === "READ" || t.odometerResultType === undefined ? num(t.odometerValue) : null,
        unit: unit.startsWith("k") ? "km" : unit.startsWith("m") ? "mi" : null,
        notes: defects.slice(0, 25).flatMap((d) => {
          const text = str(d.text, 300);
          return text ? [{ text, kind: noteKind(d) }] : [];
        }),
      }];
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 12);
  // The newest pass says when the next is due; a vehicle too new for one carries its own date.
  const passes = tests.filter((t) => t.testResult === "PASSED").flatMap((t) => day(t.expiryDate) ?? []).sort();
  const expires = passes[passes.length - 1] ?? day(v.motTestDueDate);
  if (expires && !into.inspection?.expires) into.inspection = until(expires);
}

async function gb(reg: string, env: Env): Promise<Answer> {
  const out = blank("GB", "DVLA, DVSA");
  const asked: Array<{ status: number; body: unknown } | null> = [];
  if (hasVes(env)) {
    const ves = await get("https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": env("DVLA_VES_KEY")! },
      body: JSON.stringify({ registrationNumber: reg }),
    }).catch(() => null);
    asked.push(ves);
    if (ves?.status === 200) fromVes(ves.body as J, out);
  }
  if (hasMot(env)) {
    const t = await dvsaToken(env).catch(() => null);
    const mot = t
      ? await get(`https://history.mot.api.gov.uk/v1/trade/vehicles/registration/${encodeURIComponent(reg)}`, {
          headers: { Authorization: `Bearer ${t}`, "X-API-Key": env("DVSA_API_KEY")! },
        }).catch(() => null)
      : null;
    asked.push(mot);
    if (mot?.status === 200) fromMot(mot.body as J, out);
  }
  if (asked.some((x) => x?.status === 200)) return { found: out };
  return asked.length && asked.every((x) => x && (x.status === 404 || x.status === 400)) ? { found: null } : { error: true };
}

// ── The Netherlands ──────────────────────────────────────────────────────────

export function fromRdw(v: J, fuel: J | null): VehicleRecord {
  const out = blank("NL", "RDW");
  const clean = (x: unknown) => {
    const s = str(x);
    return s && !/^(n\.v\.t\.?|niet geregistreerd)$/i.test(s) ? s : null;
  };
  out.make = clean(v.merk);
  out.model = clean(v.handelsbenaming);
  out.colour = clean(v.eerste_kleur);
  out.engineCc = num(v.cilinderinhoud);
  out.firstRegistered = day(v.datum_eerste_toelating);
  out.year = num(out.firstRegistered?.slice(0, 4));
  out.fuel = clean(fuel?.brandstof_omschrijving);
  const apk = day(v.vervaldatum_apk);
  out.inspection = apk ? until(apk) : { status: "none", expires: null };
  out.insured = v.wam_verzekerd === "Ja" ? true : v.wam_verzekerd === "Nee" ? false : null;
  out.exported = v.export_indicator === "Ja";
  if (v.openstaande_terugroepactie_indicator) out.recalls = { open: v.openstaande_terugroepactie_indicator === "Ja", items: [] };
  return out;
}

async function nl(reg: string): Promise<Answer> {
  const q = encodeURIComponent(reg);
  const { status, body } = await get(`https://opendata.rdw.nl/resource/m9d7-ebf2.json?kenteken=${q}`);
  if (status !== 200 || !Array.isArray(body)) return { error: true };
  if (!body.length) return { found: null };
  const fuel = await get(`https://opendata.rdw.nl/resource/8ys7-d773.json?kenteken=${q}&$limit=1`).catch(() => null);
  const first = Array.isArray(fuel?.body) ? ((fuel!.body as J[])[0] ?? null) : null;
  return { found: fromRdw(body[0] as J, first) };
}

// ── Norway ───────────────────────────────────────────────────────────────────

export function fromVegvesen(v: J): VehicleRecord {
  const out = blank("NO", "Statens vegvesen");
  const at = (path: string): unknown => path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as J)[k] : undefined), v);
  const data = "godkjenning.tekniskGodkjenning.tekniskeData";
  out.make = str(at(`${data}.generelt.merke.0.merke`));
  out.model = str(at(`${data}.generelt.handelsbetegnelse.0`));
  out.colour = str(at(`${data}.karosseriOgLasteplan.rFarge.0.kodeNavn`));
  out.engineCc = num(at(`${data}.motorOgDrivverk.motor.0.slagvolum`));
  out.fuel = str(at(`${data}.motorOgDrivverk.motor.0.drivstoff.0.drivstoffKode.kodeNavn`));
  out.firstRegistered = day(at("forstegangsregistrering.registrertForstegangNorgeDato"));
  out.year = num(out.firstRegistered?.slice(0, 4));
  const due = day(at("periodiskKjoretoyKontroll.kontrollfrist"));
  out.inspection = due ? until(due) : { status: "none", expires: null };
  return out;
}

async function norway(reg: string, env: Env): Promise<Answer> {
  const base = "https://www.vegvesen.no/ws/no/vegvesen/kjoretoy/felles/datautlevering/enkeltoppslag/kjoretoydata";
  const { status, body } = await get(`${base}?kjennemerke=${encodeURIComponent(reg)}`, { headers: { "SVV-Authorization": `Apikey ${env("VEGVESEN_API_KEY")}` } });
  if (status === 204 || status === 404 || status === 400) return { found: null };
  const list = (body as J)?.kjoretoydataListe;
  if (status !== 200 || !Array.isArray(list)) return { error: true };
  return { found: list.length ? fromVegvesen(list[0] as J) : null };
}

// ── Israel ───────────────────────────────────────────────────────────────────

export function fromIl(v: J): VehicleRecord {
  const out = blank("IL", "data.gov.il");
  out.make = str(v.tozeret_nm);
  out.model = str(v.kinuy_mishari) ?? str(v.degem_nm);
  out.colour = str(v.tzeva_rechev);
  out.year = num(v.shnat_yitzur);
  out.fuel = str(v.sug_delek_nm);
  out.engineCc = num(v.nefach_manoa);
  const road = str(v.moed_aliya_lakvish);
  out.firstRegistered = day(road) ?? (road && /^\d{4}-\d{1,2}$/.test(road) ? `${road.slice(0, 4)}-${road.slice(5).padStart(2, "0")}-01` : null);
  const licence = day(v.tokef_dt);
  out.inspection = licence ? until(licence) : null;
  return out;
}

async function israel(reg: string): Promise<Answer> {
  let asked = false;
  // Private cars, then motorcycles.
  for (const id of ["053cea08-09bc-40ec-8f7a-156f0677aff3", "bf9df4e2-d90d-4c0a-a400-19e15af8e95f"]) {
    const filters = encodeURIComponent(JSON.stringify({ mispar_rechev: Number(reg) }));
    const { status, body } = await get(`https://data.gov.il/api/3/action/datastore_search?resource_id=${id}&limit=1&filters=${filters}`).catch(() => ({ status: 0, body: null }));
    const records = ((body as J)?.result as J)?.records;
    if (status !== 200 || !Array.isArray(records)) continue;
    asked = true;
    if (records.length) return { found: fromIl(records[0] as J) };
  }
  return asked ? { found: null } : { error: true };
}

// ── The United States ────────────────────────────────────────────────────────

export function fromVpic(v: J, recalls: J[] | null): VehicleRecord {
  const out = blank("US", "NHTSA");
  out.make = str(v.Make);
  out.model = str(v.Model);
  out.year = num(v.ModelYear);
  out.fuel = str(v.FuelTypePrimary);
  out.engineCc = num(v.DisplacementCC);
  if (recalls) {
    out.recalls = {
      open: null, // the model's recalls: whether this one has been put right isn't published
      items: recalls.slice(0, 20).flatMap((r) => {
        const title = str(r.Component, 120) ?? str(r.Summary, 120);
        // Given day first, as 14/03/2019.
        const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(r.ReportReceivedDate ?? ""));
        return title ? [{ id: str(r.NHTSACampaignNumber) ?? "", title, date: d ? `${d[3]}-${d[2]}-${d[1]}` : null }] : [];
      }),
    };
  }
  return out;
}

async function states(vin: string): Promise<Answer> {
  const { status, body } = await get(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${encodeURIComponent(vin)}?format=json`);
  const v = ((body as J)?.Results as J[] | undefined)?.[0];
  if (status !== 200 || !v) return { error: true };
  if (!str(v.Make)) return { found: null };
  let recalls: J[] | null = null;
  if (str(v.Model) && num(v.ModelYear)) {
    const query = new URLSearchParams({ make: String(v.Make), model: String(v.Model), modelYear: String(v.ModelYear) });
    const r = await get(`https://api.nhtsa.gov/recalls/recallsByVehicle?${query}`).catch(() => null);
    const list = (r?.body as J)?.results;
    // A refusal means it doesn't know the model by that name, which isn't "none".
    if (r?.status === 200 && Array.isArray(list)) recalls = list as J[];
  }
  return { found: fromVpic(v, recalls) };
}

// ─────────────────────────────────────────────────────────────────────────────

const PLATE: Record<Country, RegExp> = {
  GB: /^[A-Z0-9]{2,7}$/,
  NL: /^[A-Z0-9]{6}$/,
  NO: /^[A-Z]{2}[0-9]{4,5}$/,
  IL: /^[0-9]{5,8}$/,
  US: /^[A-HJ-NPR-Z0-9]{17}$/,
};
/** A plate (or VIN) as the register wants it, or null when it can't be one. */
export function cleanPlate(country: Country, raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 24) return null;
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return PLATE[country]?.test(s) ? s : null;
}

export function countriesAvailable(env: Env): Country[] {
  const out: Country[] = ["NL", "IL", "US"];
  if (hasVes(env) || hasMot(env)) out.unshift("GB");
  if (env("VEGVESEN_API_KEY")) out.push("NO");
  return out;
}

export async function lookUp(country: Country, plate: string, env: Env): Promise<Answer> {
  try {
    switch (country) {
      case "GB":
        return await gb(plate, env);
      case "NL":
        return await nl(plate);
      case "NO":
        return await norway(plate, env);
      case "IL":
        return await israel(plate);
      case "US":
        return await states(plate);
    }
  } catch {
    /* the register is down, or too slow */
  }
  return { error: true };
}
