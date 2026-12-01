// Road closures from the bodies that close the roads: each country's own open feed, read at most once
// every FRESH_MS however many riders are there, and kept as one small file a country in the public
// storage bucket the speed-limit map uses (`closures/<country>.json`), which every phone reads straight
// from the CDN. A phone only says which country it wants: where its rider is going is worked out on
// the phone (src/features/map/lib/closures.ts).
//
// Only roads closed outright are kept (no lane closures, speed limits or narrow lanes), open data that
// allows this use, read with no key: the Netherlands (NDW), France (Bison Futé, national roads), Spain
// (DGT), Finland (Fintraffic), New Zealand (NZTA), British Columbia (DriveBC), and for Great Britain
// National Highways' planned overnight closures on England's main roads plus TfL's in London. Elsewhere
// riders' own "Road closed" reports do the job.

import { fetchWithTimeout } from '../_shared/upstream.ts'

type LngLat = [number, number]

export interface Closure {
  id: string
  /** One or more lines (or a single point), [lng, lat] to 5 places. */
  lines: LngLat[][]
  /** The road's name or number, as the source gives it. */
  road: string
  /** A short reason in the source's own words, where it has one. */
  why?: string
  /** When it's shut (ms); no end where none is given. */
  from: number
  to: number | null
  /** Only shut at certain hours in that time (nights, weekdays): shown, never routed round by itself. */
  times?: boolean
}

export interface ClosureFile {
  v: 1
  at: number
  country: string
  credit: string
  closures: Closure[]
}

export const FRESH_MS = 10 * 60_000
/** Ones starting later than this aren't kept: a route is set for today or the next few days. */
const AHEAD_MS = 10 * 86_400_000
const BUCKET = 'speed-cells'
const MAX = 4000

const round = (v: number) => Math.round(v * 1e5) / 1e5
const ms = (v: unknown) => {
  const t = Date.parse(String(v ?? ''))
  return Number.isFinite(t) ? t : null
}
const inWindow = (from: number, to: number | null, now: number) => from < now + AHEAD_MS && (to == null || to > now)
const clean = (s: string, n = 90) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&#x?[0-9a-f]+;/gi, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, n)

/** A line thinned to what's needed to match a road to it: 150 points at most. */
function thin(line: LngLat[]): LngLat[] {
  const step = Math.max(1, Math.ceil(line.length / 150))
  const out = line.filter((_, i) => i % step === 0 || i === line.length - 1)
  return out.map(([x, y]) => [round(x), round(y)] as LngLat)
}
const real = ([x, y]: LngLat) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90 && !(x === 0 && y === 0)

async function text(url: string, timeoutMs = 20_000): Promise<string> {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Blacktop/1.0 (+https://blacktoplive.com)', Accept: '*/*' } }, timeoutMs)
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`)
  if (!url.endsWith('.gz') || !res.body) return res.text()
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text()
}
const json = async (url: string) => JSON.parse(await text(url))

// ---- DATEX II (the Netherlands, France, Spain): the same standard, each with its own prefixes -----------

/** The text of the first `<…name>` in a piece of XML, whatever its prefix. */
function tag(xml: string, name: string): string {
  const m = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([^<]*)<`).exec(xml)
  return m ? clean(m[1]) : ''
}

const SHUT = new Set(['roadClosed', 'carriagewayClosures', 'closedPermanentlyForTheWinter'])

export function datexClosures(xml: string, now: number, o: { carriageway?: boolean; textTag?: string } = {}): Closure[] {
  const out: Closure[] = []
  // Found by what they say first, so the thousands of other records are never taken apart.
  const find = /ManagementType>([A-Za-z]+)</g
  let m: RegExpExecArray | null
  while ((m = find.exec(xml)) && out.length < MAX) {
    if (!SHUT.has(m[1]) || (m[1] === 'carriagewayClosures' && o.carriageway === false)) continue
    const start = xml.lastIndexOf('situationRecord ', m.index)
    const endTag = xml.indexOf('situationRecord>', m.index)
    if (start < 0 || endTag < 0) continue
    const rec = xml.slice(start, endTag)
    if (rec.length > 60_000) continue
    const from = ms(tag(rec, 'overallStartTime')) ?? now
    const to = ms(tag(rec, 'overallEndTime'))
    if (!inWindow(from, to, now)) continue
    const lines: LngLat[][] = []
    for (const p of rec.matchAll(/posList[^>]*>([^<]+)</g)) {
      const n = p[1].trim().split(/\s+/).map(Number)
      const line: LngLat[] = []
      for (let i = 0; i + 1 < n.length; i += 2) line.push([n[i + 1], n[i]])
      if (line.length && line.every(real)) lines.push(thin(line))
    }
    if (!lines.length) {
      // Two ends (to / from) or a point.
      const lat = [...rec.matchAll(/latitude>([^<]+)</g)].map((x) => Number(x[1]))
      const lng = [...rec.matchAll(/longitude>([^<]+)</g)].map((x) => Number(x[1]))
      const pts = lat.map((v, i) => [lng[i], v] as LngLat).filter(real).slice(0, 2)
      if (!pts.length) continue
      lines.push(thin(pts))
    }
    const id = /id="([^"]+)"/.exec(rec)?.[1] ?? `${out.length}`
    out.push({
      id: id.slice(0, 80),
      lines,
      road: tag(rec, 'roadName') || tag(rec, 'roadNumber').replace(/^([A-Z])0+(?=\d)/, '$1'),
      ...(tag(rec, 'causeType') ? { why: tag(rec, 'causeType') } : {}),
      from,
      to,
      ...(/recurringTimePeriod|recurringDayWeekMonth/i.test(rec) ? { times: true } : {}),
    })
  }
  return out
}

// ---- Each country ------------------------------------------------------------------------------------------

async function netherlands(now: number) {
  return datexClosures(await text('https://opendata.ndw.nu/tijdelijke_verkeersmaatregelen_afsluitingen.xml.gz', 30_000), now)
}
async function france(now: number) {
  return datexClosures(await text('https://tipi.bison-fute.gouv.fr/bison-fute-ouvert/publicationsDIR/Evenementiel-DIR/grt/RRN/content.xml'), now)
}
async function spain(now: number) {
  // "carriagewayClosures" is one side of a dual carriageway there, often with the other shared: only whole roads.
  return datexClosures(await text('https://nap.dgt.es/datex2/v3/dgt/SituationPublication/datex2_v37.xml'), now, { carriageway: false })
}

function geoLines(g: any): LngLat[][] {
  if (!g) return []
  const all: LngLat[][] = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : g.type === 'Point' ? [[g.coordinates]] : g.type === 'MultiPoint' ? g.coordinates.map((c: LngLat) => [c]) : []
  return all
    .map((l) => l.map((c) => [Number(c[0]), Number(c[1])] as LngLat).filter(real))
    .filter((l) => l.length)
    .slice(0, 20)
    .map(thin)
}

export function finlandClosures(files: any[], now: number): Closure[] {
  const out: Closure[] = []
  for (const f of files.flatMap((x) => x?.features ?? [])) {
    const a = f?.properties?.announcements?.[0]
    if (!a) continue
    const phases = a.roadWorkPhases ?? []
    const shut = phases.filter((p: any) => (p.restrictions ?? []).some((r: any) => r.type === 'ROAD_CLOSED'))
    const all = (a.features ?? []).some((x: any) => /^(Tie on suljettu liikenteelt|Road closed)/i.test(x?.name ?? ''))
    const spans = shut.length ? shut : all ? [a] : []
    const lines = geoLines(f.geometry)
    if (!lines.length) continue
    for (const p of spans) {
      const from = ms(p.timeAndDuration?.startTime) ?? now
      const to = ms(p.timeAndDuration?.endTime)
      if (!inWindow(from, to, now)) continue
      const addr = p.locationDetails?.roadAddressLocation?.primaryPoint
      out.push({
        id: String(p.id ?? f.properties.situationId),
        lines,
        road: clean(addr?.roadName || (addr?.roadAddress?.road ? `Tie ${addr.roadAddress.road}` : '')),
        ...(p.workTypes?.[0]?.description ? { why: clean(p.workTypes[0].description) } : {}),
        from,
        to,
        ...((p.workingHours ?? []).length ? { times: true } : {}),
      })
    }
  }
  return out
}
async function finland(now: number) {
  const base = 'https://tie.digitraffic.fi/api/traffic-message/v1/messages?inactiveHours=0&includeAreaGeometry=false&situationType='
  return finlandClosures(await Promise.all([json(`${base}ROAD_WORK`), json(`${base}TRAFFIC_ANNOUNCEMENT`)]), now)
}

export function newZealandClosures(j: any, now: number): Closure[] {
  const out: Closure[] = []
  const list = j?.response?.roadevent
  for (const e of Array.isArray(list) ? list : list ? [list] : []) {
    if (!/^Road Closed/i.test(String(e?.impact ?? '')) || /resolved/i.test(String(e?.status ?? ''))) continue
    const from = ms(e.startDate) ?? now
    const to = ms(e.endDate)
    if (!inWindow(from, to, now)) continue
    const lines = String(e.geometry ?? '')
      .split(')')
      .map((part) => (part.match(/-?\d+\.\d+ -?\d+\.\d+/g) ?? []).map((p) => p.split(' ').map(Number) as LngLat).filter(real))
      .filter((l) => l.length)
      .map(thin)
    if (!lines.length) continue
    out.push({ id: String(e.id), lines, road: clean(String(e.journey?.name ?? e.way?.name ?? '')), why: clean(String(e.eventDescription ?? '')), from, to, ...(/intervals/i.test(String(e.impact)) ? { times: true } : {}) })
  }
  return out
}
async function newZealand(now: number) {
  return newZealandClosures(await json('https://trafficnz.info/service/traffic/rest/4/events/all/10'), now)
}

export function britishColumbiaClosures(pages: any[], now: number): Closure[] {
  const out: Closure[] = []
  for (const e of pages.flatMap((p) => p?.events ?? [])) {
    const road = (e.roads ?? []).find((r: any) => r.state === 'CLOSED')
    if (!road) continue
    const spans: string[] = e.schedule?.intervals ?? []
    const [a, b] = String(spans[0] ?? '').split('/')
    const from = ms(a && `${a}Z`) ?? now
    const to = ms(b && `${b}Z`)
    if (!inWindow(from, to, now)) continue
    const lines = geoLines(e.geography)
    if (!lines.length) continue
    out.push({
      id: String(e.id),
      lines,
      road: clean(String(road.name ?? '')),
      why: clean(String((e.event_subtypes ?? [])[0] ?? e.event_type ?? '').replace(/_/g, ' ').toLowerCase()),
      from,
      to,
      ...(/From \d+:\d+ [AP]M to/.test(String(e.description ?? '')) ? { times: true } : {}),
    })
  }
  return out
}
async function britishColumbia(now: number) {
  return britishColumbiaClosures([await json('https://api.open511.gov.bc.ca/events?status=ACTIVE&limit=500')], now)
}

/** Ordnance Survey easting / northing (Airy, OSGB36) to WGS84, good to about 5 m. */
export function osgb(E: number, N: number): LngLat {
  const a = 6377563.396, b = 6356256.909, F0 = 0.9996012717, lat0 = (49 * Math.PI) / 180, lon0 = (-2 * Math.PI) / 180, N0 = -100000, E0 = 400000
  const e2 = 1 - (b * b) / (a * a), n = (a - b) / (a + b)
  let lat = lat0, M = 0
  do {
    lat = (N - N0 - M) / (a * F0) + lat
    const Ma = (1 + n + (5 / 4) * n * n + (5 / 4) * n ** 3) * (lat - lat0)
    const Mb = (3 * n + 3 * n * n + (21 / 8) * n ** 3) * Math.sin(lat - lat0) * Math.cos(lat + lat0)
    const Mc = ((15 / 8) * n * n + (15 / 8) * n ** 3) * Math.sin(2 * (lat - lat0)) * Math.cos(2 * (lat + lat0))
    const Md = (35 / 24) * n ** 3 * Math.sin(3 * (lat - lat0)) * Math.cos(3 * (lat + lat0))
    M = b * F0 * (Ma - Mb + Mc - Md)
  } while (Math.abs(N - N0 - M) >= 0.00001)
  const s = Math.sin(lat), c = Math.cos(lat), t = Math.tan(lat)
  const nu = (a * F0) / Math.sqrt(1 - e2 * s * s), rho = (a * F0 * (1 - e2)) / (1 - e2 * s * s) ** 1.5, eta2 = nu / rho - 1
  const d = E - E0
  const la = lat - (t / (2 * rho * nu)) * d ** 2 + (t / (24 * rho * nu ** 3)) * (5 + 3 * t * t + eta2 - 9 * t * t * eta2) * d ** 4
  const lo = lon0 + d / (c * nu) - (d ** 3 / (6 * c * nu ** 3)) * (nu / rho + 2 * t * t) + (d ** 5 / (120 * c * nu ** 5)) * (5 + 28 * t * t + 24 * t ** 4)
  // Airy to WGS84 (Helmert).
  const sl = Math.sin(la), cl = Math.cos(la), nu2 = a / Math.sqrt(1 - e2 * sl * sl)
  const x = nu2 * cl * Math.cos(lo), y = nu2 * cl * Math.sin(lo), z = (1 - e2) * nu2 * sl
  const sec = Math.PI / 648000, rx = 0.1502 * sec, ry = 0.247 * sec, rz = 0.8421 * sec, k = 1 - 20.4894e-6
  const X = 446.448 + x * k - y * rz + z * ry, Y = -125.157 + x * rz + y * k - z * rx, Z = 542.06 - x * ry + y * rx + z * k
  const A = 6378137, B = 6356752.3142, E2 = 1 - (B * B) / (A * A), p = Math.hypot(X, Y)
  let phi = Math.atan2(Z, p * (1 - E2))
  for (let i = 0; i < 6; i++) phi = Math.atan2(Z + E2 * (A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2)) * Math.sin(phi), p)
  return [(Math.atan2(Y, X) * 180) / Math.PI, (phi * 180) / Math.PI]
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** "30-NOV-2026 21:00", UK time, as ms (British Summer Time from the last Sunday in March to the last in October). */
export function ukTime(s: string): number | null {
  const m = /^(\d{1,2})-([A-Z]{3})-(\d{4}) (\d{2}):(\d{2})/.exec(s)
  if (!m) return null
  const month = MONTHS.indexOf(m[2])
  if (month < 0) return null
  const t = Date.UTC(+m[3], month, +m[1], +m[4], +m[5])
  const lastSunday = (mo: number) => {
    const d = new Date(Date.UTC(+m[3], mo + 1, 0, 1))
    return d.getTime() - d.getUTCDay() * 86_400_000
  }
  return t >= lastSunday(2) && t < lastSunday(9) ? t - 3_600_000 : t
}

/** National Highways' planned works: only whole carriageways, shut for a night or a weekend (a scheme listed for months is only ever shut some nights of it, and doesn't say which). */
export function englandClosures(xml: string, now: number): Closure[] {
  const out: Closure[] = []
  for (const m of xml.matchAll(/<HE_PLANNED_WORKS ([^>]*)>([\s\S]*?)<\/HE_PLANNED_WORKS>/g)) {
    const attr = (k: string) => clean(new RegExp(`${k}="([^"]*)"`).exec(m[1])?.[1] ?? '', 300)
    const what = attr('DESCRIPTION')
    if (!/carriageway closure|full closure|road closure|total closure/i.test(what) || /lay-?by|slip road|entry slip|exit slip/i.test(what)) continue
    const from = ukTime(attr('SDATE'))
    const to = ukTime(attr('EDATE'))
    if (from == null || to == null || to - from > 60 * 3_600_000 || !inWindow(from, to, now)) continue
    const E = Number(/CENTRE_EASTING="([\d.]+)"/.exec(m[2])?.[1])
    const N = Number(/CENTRE_NORTHING="([\d.]+)"/.exec(m[2])?.[1])
    if (!(E > 0) || !(N > 0)) continue
    out.push({ id: `nh${attr('NEW_EVENT_NUMBER')}`, lines: [thin([osgb(E, N)])], road: clean(/ROAD_NUMBER="([^"]*)"/.exec(m[2])?.[1] ?? ''), why: what.slice(0, 90), from, to })
  }
  return out
}

/** The newest weekly file: they're named by the Monday they came out. */
async function england(now: number) {
  for (let back = 0; back < 2; back++) {
    const d = new Date(now - back * 7 * 86_400_000)
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
    const name = `nh_roadworks_${d.getUTCFullYear()}_${d.getUTCDate()}_${d.getUTCMonth() + 1}.xml`
    try {
      return englandClosures(await text(`https://s3.eu-west-2.amazonaws.com/webdata.nationalhighways.co.uk/ha-roadworks/${name}`), now)
    } catch {
      /* last week's */
    }
  }
  return []
}

export function londonClosures(list: any[], now: number): Closure[] {
  const out: Closure[] = []
  for (const d of Array.isArray(list) ? list : []) {
    const says = `${d?.comments ?? ''} ${d?.currentUpdate ?? ''}`
    if (!(d?.hasClosures === true || /\b(road|is|fully) closed\b/i.test(says))) continue
    const from = ms(d.startDateTime) ?? now
    const to = ms(d.endDateTime)
    if (!inWindow(from, to, now)) continue
    const lines = geoLines(d.geography)
    if (!lines.length) continue
    out.push({ id: String(d.id), lines, road: clean(String(d.location ?? '').replace(/\(.*$/, '')), why: clean(String(d.subCategory ?? d.category ?? '')), from, to, ...((d.recurringSchedules ?? []).length ? { times: true } : {}) })
  }
  return out
}
async function london(now: number) {
  return londonClosures(await json('https://api.tfl.gov.uk/Road/all/Disruption?stripContent=false'), now)
}

const SOURCES: Record<string, { credit: string; read: (now: number) => Promise<Closure[]> }> = {
  gb: {
    credit: 'National Highways (OGL v3.0), Powered by TfL Open Data',
    // Either alone is better than neither.
    read: async (now) => {
      const [a, b] = await Promise.allSettled([england(now), london(now)])
      if (a.status === 'rejected' && b.status === 'rejected') throw new Error('no UK source')
      return [...(a.status === 'fulfilled' ? a.value : []), ...(b.status === 'fulfilled' ? b.value : [])]
    },
  },
  nl: { credit: 'NDW', read: netherlands },
  fr: { credit: 'Bison Futé, Licence Ouverte 2.0', read: france },
  es: { credit: 'DGT', read: spain },
  fi: { credit: 'Fintraffic / digitraffic.fi, CC BY 4.0', read: finland },
  nz: { credit: 'NZ Transport Agency Waka Kotahi, CC BY 4.0', read: newZealand },
  ca: { credit: 'DriveBC, Open Government Licence – British Columbia', read: britishColumbia },
}
export const hasClosures = (country: string) => country in SOURCES

/** Reads a country's feeds now. */
export async function readClosures(country: string, now = Date.now()): Promise<ClosureFile> {
  const s = SOURCES[country]
  const closures = (await s.read(now)).slice(0, MAX)
  return { v: 1, at: now, country, credit: s.credit, closures }
}

// ---- The stored file -----------------------------------------------------------------------------------------

const env = (k: string): string => {
  const g = globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } } }
  return (g.Deno?.env.get(k) ?? '').trim()
}
const path = (country: string) => `closures/${country}.json`

async function stored(country: string): Promise<ClosureFile | null> {
  const base = env('SUPABASE_URL')
  if (!base) return null
  try {
    const res = await fetch(`${base}/storage/v1/object/public/${BUCKET}/${path(country)}?t=${Math.floor(Date.now() / 60_000)}`)
    if (!res.ok) return null
    const f = (await res.json()) as ClosureFile
    return f?.v === 1 && Array.isArray(f.closures) ? f : null
  } catch {
    return null
  }
}

async function store(f: ClosureFile): Promise<void> {
  const base = env('SUPABASE_URL')
  const key = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!base || !key) return
  try {
    const res = await fetch(`${base}/storage/v1/object/${BUCKET}/${path(f.country)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json', 'x-upsert': 'true', 'Cache-Control': 'max-age=300' },
      body: JSON.stringify(f),
    })
    if (!res.ok) console.warn('[closures] store', res.status)
  } catch (e) {
    console.warn('[closures] store failed', e instanceof Error ? e.message : e)
  }
}

/** A country's closures: the stored file while it's fresh, else read again and stored. An old copy beats none for a day. */
export async function closuresFor(country: string): Promise<ClosureFile | null> {
  if (!hasClosures(country)) return null
  const had = await stored(country)
  if (had && Date.now() - had.at < FRESH_MS) return had
  try {
    const f = await readClosures(country)
    await store(f)
    return f
  } catch (e) {
    console.warn('[closures]', country, e instanceof Error ? e.message : e)
    return had && Date.now() - had.at < 86_400_000 ? had : null
  }
}
