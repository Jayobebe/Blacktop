// Road closures: the feeds' parsers on made-up records, and the phone's matching of closures to routes.
//   npm run closures:check            (made-up only)
//   npm run closures:check -- --live  (also reads every country's real feed)
import { datexClosures, englandClosures, finlandClosures, hasClosures, londonClosures, newZealandClosures, osgb, readClosures, ukTime } from '../supabase/functions/place-search/closures.ts';
import { closuresOnRoute, detourPoint, shutAt } from '../src/features/map/lib/closureMatch.ts';

let bad = 0;
const ok = (what: string, yes: boolean, got?: unknown) => {
  if (!yes) bad++;
  console.log(yes ? 'ok  ' : 'FAIL', what, yes || got === undefined ? '' : JSON.stringify(got).slice(0, 300));
};
const now = Date.parse('2026-12-01T12:00:00Z');
const H = 3_600_000;

// ---- Parsers
const rec = (type: string, body: string) => `<s:situation id="x"><s:situationRecord xsi:type="q" id="R1" version="1">${body}<s:roadOrCarriagewayOrLaneManagementType>${type}</s:roadOrCarriagewayOrLaneManagementType></s:situationRecord></s:situation>`;
const when = '<c:overallStartTime>2026-12-01T08:00:00Z</c:overallStartTime><c:overallEndTime>2026-12-02T08:00:00Z</c:overallEndTime>';
const line = '<l:posList>52.1 5.1 52.2 5.2</l:posList>';
ok('a closed road is read, [lng, lat]', JSON.stringify(datexClosures(rec('roadClosed', when + line), now)[0]?.lines) === '[[[5.1,52.1],[5.2,52.2]]]');
ok('a lane closure is not', datexClosures(rec('laneClosures', when + line), now).length === 0);
ok('one that has ended is not', datexClosures(rec('roadClosed', when.replace('12-02T08', '12-01T09') + line), now).length === 0);
ok('one months away is not', datexClosures(rec('roadClosed', when.replace('2026-12-01T08', '2027-03-01T08') + line), now).length === 0);
ok('two ends make a line', datexClosures(rec('roadClosed', when + '<t:latitude>42.9</t:latitude><t:longitude>0.69</t:longitude><t:latitude>42.92</t:latitude><t:longitude>0.68</t:longitude>'), now)[0]?.lines[0].length === 2);
ok('set hours are marked', datexClosures(rec('roadClosed', when + line + '<c:recurringTimePeriodOfDay/>'), now)[0]?.times === true);
const [lng, lat] = osgb(530000, 180000);
ok('the OS grid lands in London', Math.abs(lng + 0.1276) < 0.004 && Math.abs(lat - 51.503) < 0.004, [lng, lat]);
ok('UK winter time', ukTime('01-DEC-2026 21:00') === Date.parse('2026-12-01T21:00:00Z'));
ok('UK summer time', ukTime('01-JUL-2026 21:00') === Date.parse('2026-07-01T20:00:00Z'));
const nh = (what: string, e = '02-DEC-2026 06:00') => `<HE_PLANNED_WORKS NEW_EVENT_NUMBER="1" SDATE="01-DEC-2026 21:00" EDATE="${e}" DESCRIPTION="${what}"><X CENTRE_EASTING="530000" CENTRE_NORTHING="180000" /><ROAD ROAD_NUMBER="A23" /></HE_PLANNED_WORKS>`;
ok('a night closure in England', englandClosures(nh('A23 northbound carriageway closure'), now)[0]?.road === 'A23');
ok('a scheme of months is left out', englandClosures(nh('A23 carriageway closure', '31-MAR-2027 06:00'), now).length === 0);
ok('a slip road is left out', englandClosures(nh('A23 exit slip carriageway closure'), now).length === 0);
ok('lane works are left out', englandClosures(nh('A23 lane 1 closed for drainage'), now).length === 0);
ok('New Zealand', newZealandClosures({ response: { roadevent: [{ id: 1, impact: 'Road Closed', startDate: '2026-12-01T00:00:00Z', endDate: null, geometry: 'MULTILINESTRING ((169.7 -46.2, 169.8 -46.3))', journey: { name: 'SH1' } }, { id: 2, impact: 'Caution', geometry: 'POINT (1.0 1.0)' }] } }, now).length === 1);
ok('Finland', finlandClosures([{ features: [{ geometry: { type: 'LineString', coordinates: [[25, 60], [25.1, 60.1]] }, properties: { situationId: 'a', announcements: [{ roadWorkPhases: [{ id: 'p', restrictions: [{ type: 'ROAD_CLOSED' }], timeAndDuration: { startTime: '2026-12-01T00:00:00Z', endTime: null } }, { id: 'q', restrictions: [{ type: 'SPEED_LIMIT' }] }] }] } }] }], now).length === 1);
ok('London', londonClosures([{ id: 'T', hasClosures: true, startDateTime: '2026-12-01T00:00:00Z', geography: { type: 'Point', coordinates: [-0.1, 51.5] } }, { id: 'U', hasClosures: false, comments: 'Lane one is blocked', geography: { type: 'Point', coordinates: [-0.1, 51.5] } }], now).length === 1);

// ---- Matching to a route: 20 km due north at one place, a point about every 100 m, 20 minutes.
const coords: [number, number][] = Array.from({ length: 201 }, (_, i) => [-2, 53 + i * 0.0009]);
const route = { coordinates: coords, seconds: 1200, startMs: now };
const c = (lines: [number, number][][], o = {}) => ({ id: 'c', lines, road: 'A1', from: now - H, to: now + H, ...o });
const along: [number, number][] = [[-2, 53.09], [-2, 53.1]];
ok('a closure on the route', closuresOnRoute([c([along])], route).length === 1);
ok('where along it is', Math.abs((closuresOnRoute([c([along])], route)[0]?.at ?? 0) - 10_000) < 400, closuresOnRoute([c([along])], route)[0]?.at);
ok('a road crossing over it is not on it', closuresOnRoute([c([[[-2.02, 53.09], [-1.98, 53.09]]])], route).length === 0);
ok('a road beside it is not', closuresOnRoute([c([[[-2.002, 53.09], [-2.002, 53.1]]])], route).length === 0);
ok('a point on it is', closuresOnRoute([c([[[-2.0001, 53.09]]])], route).length === 1);
ok('a point off it is not', closuresOnRoute([c([[[-2.002, 53.09]]])], route).length === 0);
ok('over before the rider gets there', closuresOnRoute([c([along], { to: now + 5 * 60_000 })], route).length === 0);
ok('shut by the time they get there', closuresOnRoute([c([along], { from: now + 8 * 60_000 })], route).length === 1);
ok('set hours only are still found', closuresOnRoute([c([along], { times: true })], route)[0]?.closure.times === true);
ok('two sparse ends of a closed stretch', closuresOnRoute([c([[[-2, 53.05], [-2, 53.12]]])], route).length === 1);
ok('behind the rider is not', closuresOnRoute([c([along])], route, 15_000).length === 0);
const hit = closuresOnRoute([c([along])], route)[0];
ok('the point to route round is on the closure', !!hit && Math.abs(detourPoint(hit).lat - 53.095) < 0.006 && Math.abs(detourPoint(hit).lng + 2) < 0.001, hit && detourPoint(hit));
ok('open now, shut later', !shutAt({ ...c([along]), from: now + H }, now) && shutAt({ ...c([along]), from: now - 1 }, now));

if (process.argv.includes('--live')) {
  for (const country of ['gb', 'nl', 'fr', 'es', 'fi', 'nz', 'ca']) {
    try {
      const t = performance.now();
      const f = await readClosures(country);
      const size = JSON.stringify(f).length;
      console.log(`     ${country}: ${f.closures.length} closures, ${Math.round(size / 1024)} KB, ${Math.round(performance.now() - t)} ms; e.g. ${JSON.stringify(f.closures[0] ?? null)?.slice(0, 260)}`);
      ok(`${country} under the bucket's 2 MB`, size < 2_000_000 && hasClosures(country));
    } catch (e) {
      console.log(`     ${country}: ${e instanceof Error ? e.message : e}`);
    }
  }
}
console.log(bad ? `${bad} failed` : 'all ok');
process.exit(bad ? 1 : 0);
