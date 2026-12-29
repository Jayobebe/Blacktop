/** Follow my ride: what a family's page keeps of what arrives, and how a link moves through a made-up ride. `npm run follow:check`. */
import { cleanUpdate, isGoing, nextLink, type FollowLink } from '../src/features/follow/lib/followMaths';

let bad = 0;
const ok = (name: string, pass: boolean, got: unknown = '') => {
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}`, pass ? '' : got);
  if (!pass) bad++;
};
const T = 1_800_000_000_000;
const MIN = 60_000;
const good = { lat: 53.3, lng: -1.7, heading: 90, paused: false, color: 'blue', distance: 12.3, to: 'Bakewell', eta: T + 20 * MIN, riders: 3, mates: [{ i: 1, name: 'Sam', color: 'red', lat: 53.31, lng: -1.71, heading: null }] };

ok('a whole update comes through', JSON.stringify(cleanUpdate(good, T)) === JSON.stringify(good), cleanUpdate(good, T));
ok('no place, no update', [null, 3, {}, { lat: 91, lng: 0 }, { lat: NaN, lng: 0 }, { lat: '53', lng: 1 }].every((x) => cleanUpdate(x, T) === null));
const odd = cleanUpdate({ ...good, speed: 140, topSpeed: 160, distance: -4, eta: T + 90 * 86_400_000, riders: 1e9, to: 'x'.repeat(500), mates: [{ i: 1, name: 'No place' }, 'x', null, { i: 2, name: 'y'.repeat(99), lat: 1, lng: 2, userId: 'account', speed: 99 }] }, T)!;
ok('nothing about speed or accounts gets through', !/speed|account|userId/i.test(JSON.stringify(odd)), odd);
ok('out of range is dropped, long is cut', odd.distance === 0 && odd.eta === null && odd.riders === 1 && odd.to!.length === 80 && odd.mates.length === 1 && odd.mates[0].name.length === 40, odd);
ok('forty mates at most', cleanUpdate({ ...good, mates: Array(500).fill(good.mates[0]) }, T)!.mates.length === 40);

const link: FollowLink = { id: 'a', expiresAt: T + 1440 * MIN, status: 'live', at: T, told: 'live', rode: false };
const on = { active: true, rescue: false };
const off = { active: false, rescue: false };
const call = (active: boolean) => ({ active, rescue: true });
ok('made in the lobby, it waits', nextLink(link, T + 50 * MIN, off) === link);
const riding = nextLink(link, T, on);
ok('setting off', riding.status === 'live' && riding.rode && nextLink(riding, T, on) === riding);
const ended = nextLink(riding, T + 60 * MIN, off);
ok('the end is only the end, never "arrived safe"', ended.status === 'ended' && ended.at === T + 60 * MIN && nextLink(ended, T + 70 * MIN, off) === ended);
ok('a ride after it does not wake it', nextLink(ended, T + 80 * MIN, on) === ended);
const help = nextLink(riding, T + 9 * MIN, call(true));
ok('a rescue call says help, and keeps saying it', help.status === 'help' && nextLink(help, T + 10 * MIN, call(true)) === help);
ok('taken back while riding: live again', nextLink(help, T + 12 * MIN, on).status === 'live');
ok('taken back with the ride over: ended', nextLink(help, T + 12 * MIN, off).status === 'ended');
ok('a crash check that ended the ride first still says help', nextLink(ended, T + 61 * MIN, call(false)).status === 'help');
const reopened = { ...help, heardRescue: false };
ok('the app closed and opened again does not call it off', nextLink(reopened, T + 12 * MIN, on) === reopened && nextLink(reopened, T + 12 * MIN, off) === reopened);
ok('a call that has only run out does not call it off', nextLink(help, T + 9 * MIN + 115 * MIN, off).status === 'help');
ok('"arrived" is the last word', nextLink({ ...ended, status: 'arrived' }, T, call(false)).status === 'arrived');
ok('going until it ends or runs out', isGoing(riding, T) && isGoing(help, T) && !isGoing(ended, T) && !isGoing(null) && !isGoing(riding, T + 1441 * MIN));
process.exit(bad ? 1 : 0);
