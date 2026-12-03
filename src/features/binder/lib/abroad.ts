/**
 * What you need abroad: for a country, the documents to carry (ticked off
 * against what's in the Binder) and what that country asks of a visiting
 * vehicle and rider. Every line names where it came from, and only what those
 * pages say is here: where an official page says nothing (a warning triangle, a
 * motorcycle rule), nothing is said, and where two of its pages disagree the
 * stricter is kept. Read on 2026-12-02 from GOV.UK's foreign travel advice
 * (each country's safety-and-security page), its international driving permit
 * table, green card and UK sticker pages; the EU's Your Europe pages; the
 * Canadian government's IDP page. GOV.UK writes for UK drivers, so the permit,
 * green card and sticker lines show to riders who live in the UK
 * (`homeCountry`), EU and EEA riders get the EU's own line inside the EU, and
 * Canadian riders theirs. Recheck the pages before changing a line, and keep a
 * new country's notes to what its page says.
 */
import { tr } from '@/lib/i18n';
import type { DocKind } from './binderStore';

export const SOURCES = {
  driving: 'https://www.gov.uk/driving-abroad',
  idp: 'https://www.gov.uk/driving-abroad/international-driving-permit',
  insurance: 'https://www.gov.uk/vehicle-insurance/driving-abroad',
  sticker: 'https://www.gov.uk/displaying-number-plates/flags-identifiers-and-stickers',
  advice: (slug: string) => `https://www.gov.uk/foreign-travel-advice/${slug}/safety-and-security`,
  austriaVignette: 'https://www.austria.info/en/service-and-facts/getting-there-around/by-car/vignette',
  euLicence: 'https://europa.eu/youreurope/citizens/vehicles/driving-licence/driving-licence-recognition-validity/index_en.htm',
  euInsurance: 'https://europa.eu/youreurope/citizens/vehicles/insurance/validity/index_en.htm',
  canadaIdp: 'https://travel.gc.ca/travelling/documents/international-driving-permit',
} as const;

type For = 'car' | 'motorcycle';
type MD = [number, number];
/** A country's rule, as a template where many countries share it. */
type Note =
  | { k: 'vignette'; for?: For }
  | { k: 'tolls' }
  | { k: 'lights' }
  | { k: 'lightsOutside' }
  | { k: 'winter'; from: MD; to: MD; for?: For }
  | { k: 'drink'; level: 'zero' | 'strict' }
  | { k: 'helmet' }
  | { k: 'left' }
  | { k: 'carry' }
  | { k: 'id' }
  | { k: 'stay' }
  | { k: 'kit' }
  | { k: 'text'; t: () => string; for?: For; uk?: boolean; source?: string };

interface Country {
  slug: string;
  region: 'europe' | 'world';
  /** A UK photocard holder's permit: none (with a limit in days, when there is one), or the type to carry. */
  idp: { none: true; days?: number } | { type: '1926' | '1949' | '1968'; varies?: true };
  /** GOV.UK's green card page: 'no' (named, or the EU), 'must' (its country page says carry one). */
  greenCard?: 'no' | 'must';
  /** UK sticker: 'always' (whatever the plate), 'none' (Ireland), else Europe's rule. */
  sticker?: 'always' | 'none';
  eu?: true;
  notes: Note[];
}

const N = (days?: number) => ({ none: true as const, days });
const T = (type: '1926' | '1949' | '1968', varies?: true) => ({ type, varies });

const COUNTRIES: Record<string, Country> = {
  // ── Europe ──
  AD: { slug: 'andorra', region: 'europe', idp: N(), greenCard: 'no', notes: [{ k: 'winter', from: [11, 1], to: [5, 15] }, { k: 'drink', level: 'strict' }] },
  AL: { slug: 'albania', region: 'europe', idp: T('1968'), greenCard: 'must', notes: [{ k: 'stay' }] },
  AT: {
    slug: 'austria', region: 'europe', idp: N(), greenCard: 'no', eu: true,
    notes: [
      { k: 'text', t: () => tr("Motorways and expressways need a vignette, for motorbikes too. It's digital only from 1 December 2026 (2026 stickers last until 31 January 2027)."), source: SOURCES.austriaVignette },
      { k: 'text', t: () => tr("Carry your insurance and the vehicle's ownership documents.") },
      { k: 'text', t: () => tr("Some tunnels and passes have their own tolls (Arlberg, Tauern, Brenner)."), source: SOURCES.austriaVignette },
    ],
  },
  BA: {
    slug: 'bosnia-and-herzegovina', region: 'europe', idp: N(), greenCard: 'no',
    notes: [
      { k: 'text', t: () => tr("Carry printed proof of insurance: border police can ask for it. Insurance is sold at the main crossings if yours isn't valid here.") },
      { k: 'text', t: () => tr("November to April: tyres marked M+S with the snowflake and at least 4 mm of tread, and snow chains to fit where signed.") },
    ],
  },
  BE: {
    slug: 'belgium', region: 'europe', idp: N(180), greenCard: 'no', eu: true,
    notes: [
      { k: 'text', t: () => tr("Always carry your licence, registration, insurance, inspection certificate and passport (passengers' passports too).") },
      { k: 'text', t: () => tr("Brussels, Ghent and Antwerp have low-emission zones: register a foreign vehicle on each city's site first.") },
    ],
  },
  BG: { slug: 'bulgaria', region: 'europe', idp: N(), greenCard: 'no', eu: true, notes: [{ k: 'vignette' }, { k: 'lights' }, { k: 'carry' }] },
  CH: {
    slug: 'switzerland', region: 'europe', idp: N(), greenCard: 'no',
    notes: [{ k: 'vignette' }, { k: 'text', t: () => tr("In the Alps in winter, fit winter tyres and carry snow chains."), for: 'car' }],
  },
  CY: {
    slug: 'cyprus', region: 'europe', idp: N(30), greenCard: 'no', sticker: 'always', eu: true,
    notes: [{ k: 'helmet' }, { k: 'text', t: () => tr("Insurance from the Republic often doesn't cover the north: get the right cover before you cross.") }],
  },
  CZ: { slug: 'czech-republic', region: 'europe', idp: N(), greenCard: 'no', eu: true, notes: [{ k: 'text', t: () => tr("Police can breath-test any driver on the spot; fines go up to 50,000 koruna.") }] },
  DE: {
    slug: 'germany', region: 'europe', idp: N(180), greenCard: 'no', eu: true,
    notes: [
      { k: 'text', t: () => tr("Low-emission zones (Umweltzone) only let in vehicles that meet their exhaust standard.") },
      { k: 'text', t: () => tr("Riding a vehicle you don't own? Carry the owner's written permission.") },
    ],
  },
  DK: { slug: 'denmark', region: 'europe', idp: N(90), greenCard: 'no', eu: true, notes: [] },
  EE: { slug: 'estonia', region: 'europe', idp: N(90), greenCard: 'no', eu: true, notes: [{ k: 'carry' }, { k: 'drink', level: 'strict' }] },
  ES: {
    slug: 'spain', region: 'europe', idp: N(), greenCard: 'no', sticker: 'always', eu: true,
    notes: [{ k: 'carry' }, { k: 'text', t: () => tr("Some cities' low-emission zones need foreign vehicles registered first (Barcelona among them).") }],
  },
  FI: { slug: 'finland', region: 'europe', idp: N(), greenCard: 'no', eu: true, notes: [{ k: 'drink', level: 'strict' }] },
  FR: {
    slug: 'france', region: 'europe', idp: N(), greenCard: 'no', eu: true,
    notes: [
      { k: 'text', t: () => tr("Central Paris, Lyon and Grenoble need an air-quality sticker on weekdays, 8am to 8pm. Order it from the official Crit'Air site before you go.") },
      { k: 'text', t: () => tr("Some mountain areas need winter tyres or chains from 1 November to 31 March."), for: 'car' },
    ],
  },
  GR: { slug: 'greece', region: 'europe', idp: N(), greenCard: 'no', eu: true, notes: [{ k: 'text', t: () => tr("Hiring a moped needs at least an A1 licence: a UK P category isn't valid."), uk: true }] },
  HR: {
    slug: 'croatia', region: 'europe', idp: N(365), greenCard: 'no', eu: true,
    notes: [
      { k: 'text', t: () => tr("Motorcycles and scooters ride on dipped headlights all year."), for: 'motorcycle' },
      { k: 'text', t: () => tr("Dipped headlights from 1 November to 31 March, day and night. Winter tyres from 15 November to 15 April."), for: 'car' },
      { k: 'text', t: () => tr("Keep a hi-vis vest inside the car, not the boot, and wear it if you break down."), for: 'car' },
    ],
  },
  HU: { slug: 'hungary', region: 'europe', idp: N(), greenCard: 'no', eu: true, notes: [{ k: 'vignette' }, { k: 'lightsOutside' }, { k: 'drink', level: 'zero' }] },
  IE: { slug: 'ireland', region: 'europe', idp: N(), greenCard: 'no', sticker: 'none', eu: true, notes: [] },
  IS: {
    slug: 'iceland', region: 'europe', idp: N(30), greenCard: 'no',
    notes: [{ k: 'lights' }, { k: 'drink', level: 'strict' }, { k: 'text', t: () => tr("Highland and interior roads need four-wheel drive and open only briefly in summer. Driving off the road is strictly controlled.") }],
  },
  IT: {
    slug: 'italy', region: 'europe', idp: N(), greenCard: 'no', eu: true,
    notes: [
      { k: 'id' },
      { k: 'text', t: () => tr("Historic centres are restricted traffic zones (ZTL, marked in yellow). Riding in without a pass is fined.") },
      { k: 'text', t: () => tr("Milan has a congestion charge.") },
    ],
  },
  LI: {
    slug: 'liechtenstein', region: 'europe', idp: N(), greenCard: 'no',
    notes: [{ k: 'text', t: () => tr("In the Alps in winter, fit winter tyres and carry snow chains."), for: 'car' }, { k: 'text', t: () => tr("Motorways in Switzerland or Austria on the way need their own vignette.") }],
  },
  LT: { slug: 'lithuania', region: 'europe', idp: N(), greenCard: 'no', eu: true, notes: [{ k: 'drink', level: 'strict' }, { k: 'text', t: () => tr("Your photocard licence must show your current name and address."), uk: true }] },
  LU: {
    slug: 'luxembourg', region: 'europe', idp: N(365), greenCard: 'no', eu: true,
    notes: [
      { k: 'text', t: () => tr("Carry your licence, registration document, insurance certificate, tax and inspection certificate, or risk a fine.") },
      { k: 'text', t: () => tr("In winter conditions every wheel needs winter or M+S tyres, whatever country the vehicle is from.") },
      { k: 'drink', level: 'strict' },
    ],
  },
  LV: {
    slug: 'latvia', region: 'europe', idp: N(), greenCard: 'no', eu: true,
    notes: [
      { k: 'text', t: () => tr("Carry the original registration document: without it you can't take the vehicle back out of Latvia.") },
      { k: 'text', t: () => tr("Within 2 km of the Belarus border you need a permit from the border guard.") },
    ],
  },
  MC: { slug: 'monaco', region: 'europe', idp: T('1968'), notes: [] },
  ME: { slug: 'montenegro', region: 'europe', idp: T('1968'), greenCard: 'no', notes: [{ k: 'drink', level: 'strict' }, { k: 'id' }] },
  MK: { slug: 'north-macedonia', region: 'europe', idp: T('1968'), notes: [{ k: 'lights' }, { k: 'drink', level: 'strict' }] },
  MT: { slug: 'malta', region: 'europe', idp: N(), greenCard: 'no', sticker: 'always', eu: true, notes: [] },
  NL: { slug: 'netherlands', region: 'europe', idp: N(), greenCard: 'no', eu: true, notes: [{ k: 'carry' }, { k: 'id' }] },
  NO: {
    slug: 'norway', region: 'europe', idp: N(90), greenCard: 'no',
    notes: [{ k: 'lights' }, { k: 'text', t: () => tr("Winter tyres with at least 3 mm of tread on snow or ice; studs or chains may be needed."), for: 'car' }],
  },
  PL: { slug: 'poland', region: 'europe', idp: N(180), greenCard: 'no', eu: true, notes: [{ k: 'carry' }, { k: 'id' }, { k: 'tolls' }] },
  PT: {
    slug: 'portugal', region: 'europe', idp: N(185), greenCard: 'no', eu: true,
    notes: [{ k: 'id' }, { k: 'text', t: () => tr("Many motorways are tolled electronically: work out how you'll pay before you use them.") }],
  },
  RO: { slug: 'romania', region: 'europe', idp: N(), greenCard: 'no', eu: true, notes: [{ k: 'vignette' }, { k: 'drink', level: 'zero' }, { k: 'text', t: () => tr("Winter tyres (or chains) whenever there's snow, ice or sleet on the road, usually November to March.") }] },
  RS: { slug: 'serbia', region: 'europe', idp: N(180), greenCard: 'no', notes: [{ k: 'text', t: () => tr("Bringing a vehicle in: carry its registration and ownership documents and insurance valid in Serbia.") }] },
  SE: { slug: 'sweden', region: 'europe', idp: N(), greenCard: 'no', eu: true, notes: [{ k: 'winter', from: [12, 1], to: [3, 31] }] },
  SI: {
    slug: 'slovenia', region: 'europe', idp: N(), greenCard: 'no', eu: true,
    notes: [{ k: 'vignette' }, { k: 'lights' }, { k: 'kit' }, { k: 'winter', from: [11, 15], to: [3, 15], for: 'car' }, { k: 'drink', level: 'strict' }],
  },
  SK: { slug: 'slovakia', region: 'europe', idp: N(180), greenCard: 'no', eu: true, notes: [{ k: 'vignette', for: 'car' }, { k: 'drink', level: 'zero' }] },
  SM: { slug: 'san-marino', region: 'europe', idp: T('1968'), notes: [] },
  TR: { slug: 'turkey', region: 'europe', idp: T('1968'), greenCard: 'must', notes: [{ k: 'helmet' }, { k: 'id' }] },

  // ── Elsewhere ──
  AE: { slug: 'united-arab-emirates', region: 'world', idp: N(), notes: [{ k: 'drink', level: 'zero' }, { k: 'stay' }] },
  AR: { slug: 'argentina', region: 'world', idp: T('1949'), notes: [] },
  AU: {
    slug: 'australia', region: 'world', idp: N(), notes: [{ k: 'id' }, { k: 'text', t: () => tr("Outback and unsealed roads: take a sound vehicle, extra water, food and fuel, and leave your route with someone.") }],
  },
  BR: { slug: 'brazil', region: 'world', idp: N(180), notes: [] },
  CA: {
    slug: 'canada', region: 'world', idp: T('1949', true),
    notes: [{ k: 'text', t: () => tr("Rules vary by province and territory, including right turns on red.") }, { k: 'text', t: () => tr("In winter, fit snow tyres and carry emergency supplies: highways can close in storms.") }],
  },
  CL: { slug: 'chile', region: 'world', idp: N(90), notes: [{ k: 'text', t: () => tr("Carry your passport and proof of tourist status in the vehicle.") }, { k: 'tolls' }] },
  CR: {
    slug: 'costa-rica', region: 'world', idp: N(180),
    notes: [
      { k: 'text', t: () => tr("Right-hand-drive vehicles may be refused entry."), for: 'car' },
      { k: 'text', t: () => tr("Private cars are kept out of San José on certain weekdays, by the last digit of the plate."), for: 'car' },
      { k: 'stay' },
    ],
  },
  GE: { slug: 'georgia', region: 'world', idp: N(90), notes: [{ k: 'drink', level: 'strict' }] },
  ID: { slug: 'indonesia', region: 'world', idp: T('1968'), notes: [{ k: 'helmet' }, { k: 'stay' }] },
  IN: {
    slug: 'india', region: 'world', idp: T('1949'),
    notes: [{ k: 'helmet' }, { k: 'text', t: () => tr("GPS devices, handheld ones included, need a licence: carrying one without it can mean a fine or arrest.") }],
  },
  JP: { slug: 'japan', region: 'world', idp: T('1949'), notes: [{ k: 'left' }, { k: 'drink', level: 'strict' }] },
  KE: { slug: 'kenya', region: 'world', idp: N(90), notes: [] },
  KR: { slug: 'south-korea', region: 'world', idp: T('1949'), notes: [{ k: 'drink', level: 'strict' }] },
  MA: {
    slug: 'morocco', region: 'world', idp: T('1968'), greenCard: 'must',
    notes: [
      { k: 'text', t: () => tr("Carry your insurance, licence and registration: insurance is checked on the way in and out.") },
      { k: 'text', t: () => tr("Your plate is recorded at the border: leave in the same vehicle you came in.") },
      { k: 'drink', level: 'zero' },
    ],
  },
  MX: { slug: 'mexico', region: 'world', idp: N(), notes: [{ k: 'text', t: () => tr("Hoy No Circula keeps cars out of parts of Mexico City on certain days, by plate."), for: 'car' }] },
  MY: { slug: 'malaysia', region: 'world', idp: T('1949'), notes: [{ k: 'helmet' }, { k: 'stay' }] },
  NA: { slug: 'namibia', region: 'world', idp: N(), notes: [{ k: 'text', t: () => tr("Gravel roads cause many crashes: most policies don't cover a crash with no other vehicle, so take comprehensive cover.") }] },
  NZ: { slug: 'new-zealand', region: 'world', idp: N(540), notes: [] },
  PE: { slug: 'peru', region: 'world', idp: N(180), notes: [{ k: 'id' }] },
  PH: { slug: 'philippines', region: 'world', idp: N(90), notes: [] },
  TH: {
    slug: 'thailand', region: 'world', idp: T('1968'),
    notes: [{ k: 'helmet' }, { k: 'text', t: () => tr("Hire bikes in tourist areas are often unregistered and can't legally be ridden on public roads."), for: 'motorcycle' }],
  },
  TN: { slug: 'tunisia', region: 'world', idp: T('1968'), greenCard: 'must', notes: [{ k: 'drink', level: 'strict' }, { k: 'id' }] },
  US: { slug: 'usa', region: 'world', idp: T('1949', true), notes: [{ k: 'text', t: () => tr("Rules vary by state: check the state's motor vehicle authority.") }] },
  VN: { slug: 'vietnam', region: 'world', idp: T('1968'), notes: [{ k: 'helmet' }, { k: 'text', t: () => tr("Riding without third-party insurance is illegal.") }] },
  ZA: { slug: 'south-africa', region: 'world', idp: N(365), notes: [{ k: 'text', t: () => tr("At a four-way stop the first to arrive goes first.") }] },
};

export const ABROAD_COUNTRIES = Object.keys(COUNTRIES);
export const abroadRegion = (c: string) => COUNTRIES[c]?.region;

/** EU and EEA members, for the EU's own licence and insurance line. */
const EEA = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE']);

export interface AbroadLine {
  text: string;
  /** Ticked when the Binder holds one in date. */
  doc?: DocKind;
  /** For the rider's vehicle rather than the rider. */
  vehicle?: boolean;
  /** A warning rather than a document (bought or done before going). */
  todo?: boolean;
  /** Where it came from (none: plain advice, said as such). */
  source?: string;
}

function monthDay([m, d]: MD, lang: string) {
  return new Date(2026, m - 1, d).toLocaleDateString(lang, { day: 'numeric', month: 'long' });
}

function noteText(n: Note, lang: string): string {
  switch (n.k) {
    case 'vignette': return tr("Motorways need a vignette (a sticker or an e-vignette), bought before you use them.");
    case 'tolls': return tr("Some motorways and main roads are tolled: check how to pay before you go.");
    case 'lights': return tr("Dipped headlights on at all times, day and night.");
    case 'lightsOutside': return tr("Dipped headlights on outside towns, day and night.");
    case 'winter': return tr("Winter tyres required from {0} to {1}.", [monthDay(n.from, lang), monthDay(n.to, lang)]);
    case 'drink': return n.level === 'zero' ? tr("Zero alcohol: any at all in your system is an offence.") : tr("A strict drink-drive limit, lower than many countries': don't drink if you're riding.");
    case 'helmet': return tr("Helmets required on motorcycles and mopeds.");
    case 'left': return tr("Traffic drives on the left.");
    case 'carry': return tr("Always carry your licence, registration document and insurance: police can ask for them.");
    case 'id': return tr("Carry photo ID while riding: police can ask for your passport.");
    case 'stay': return tr("After any crash, stay at the scene until the police arrive.");
    case 'kit': return tr("Carry a warning triangle, a reflective vest and a first aid kit.");
    case 'text': return n.t();
  }
}

/**
 * The list for a country. `home`: the rider's own country (who issued their
 * licence and insurance). `vehicle`: car or motorcycle lines (null: both).
 */
export function abroadList(country: string, home: string | null, vehicle: For | null, lang: string): AbroadLine[] {
  const c = COUNTRIES[country];
  if (!c) return [];
  const advice = SOURCES.advice(c.slug);
  const out: AbroadLine[] = [
    { text: tr("Your driving licence"), doc: 'licence', source: SOURCES.driving },
    { text: tr("Passport or photo ID"), doc: 'id', source: advice },
    { text: tr("The vehicle's registration document"), doc: 'registration', vehicle: true, source: SOURCES.driving },
    { text: tr("Your insurance certificate"), doc: 'insurance', vehicle: true, source: SOURCES.driving },
  ];
  if (home === 'GB') {
    const i = c.idp;
    if ('none' in i) {
      out.push({
        text: i.days ? tr("No international driving permit needed with a photocard licence, for up to {0} days. A paper licence may need one.", [i.days]) : tr("No international driving permit needed with a photocard licence. A paper licence may need one."),
        source: SOURCES.idp,
      });
    } else {
      out.push({
        doc: 'idp',
        text: i.varies ? tr("You may need a {0} international driving permit: it depends on where you ride. Get it in the UK before you go.", [i.type]) : tr("Carry a {0} international driving permit with your licence. Get it in the UK before you go.", [i.type]),
        source: SOURCES.idp,
      });
    }
    if (c.greenCard === 'no') out.push({ text: tr("No green card needed: valid insurance is enough."), source: SOURCES.insurance });
    if (c.greenCard === 'must') out.push({ text: tr("Carry a green card from your insurer: ask early, it can take up to six weeks."), todo: true, source: advice });
    if (c.sticker === 'always') out.push({ text: tr("A UK sticker is required, whatever your number plate shows."), todo: true, source: SOURCES.sticker });
    else if (c.region === 'europe' && c.sticker !== 'none') out.push({ text: tr("A UK sticker, unless your number plate shows the UK identifier."), source: SOURCES.sticker });
  } else if (home && EEA.has(home) && c.eu) {
    out.push({ text: tr("Your EU licence is valid here, and your compulsory insurance covers you in every EU country."), source: SOURCES.euInsurance });
  } else if (home === 'CA' && country === 'US') {
    out.push({ text: tr("No international driving permit needed with a Canadian licence."), source: SOURCES.canadaIdp });
  } else if (home === 'CA') {
    out.push({ text: tr("Check with the country's embassy whether you need an international driving permit. It only covers the classes on your licence."), source: SOURCES.canadaIdp });
  } else {
    out.push({ text: tr("Check with the country's embassy whether your licence needs an international driving permit.") });
  }
  for (const n of c.notes) {
    const only = 'for' in n ? n.for : n.k === 'helmet' ? 'motorcycle' : undefined;
    if (only && vehicle && only !== vehicle) continue;
    if (n.k === 'text' && n.uk && home !== 'GB') continue;
    out.push({ text: noteText(n, lang), todo: n.k === 'vignette' || n.k === 'tolls', source: n.k === 'text' && n.source ? n.source : advice });
  }
  return out;
}

/**
 * Whether a country wants winter tyres on a day (`YYYY-MM-DD`), for this
 * vehicle (null: either): the planner's dated days say so.
 */
export function winterTyresOn(country: string, day: string, vehicle: For | null): boolean {
  const c = COUNTRIES[country];
  const [, m, d] = day.split('-').map(Number);
  if (!c || !m || !d) return false;
  const at = m * 100 + d;
  return c.notes.some((n) => {
    if (n.k !== 'winter' || (n.for && vehicle && n.for !== vehicle)) return false;
    const from = n.from[0] * 100 + n.from[1];
    const to = n.to[0] * 100 + n.to[1];
    return from <= to ? at >= from && at <= to : at >= from || at <= to;
  });
}

/** The country's name in the app's language. */
export function countryName(code: string, lang: string): string {
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}
