/**
 * npm run vehicle:check — the vehicle registers' answers turned into what the Garage shows
 * (`-- --live` also asks the ones that need no key, with plates from their own public listings).
 */
import { blank, cleanPlate, countriesAvailable, day, fromIl, fromMot, fromRdw, fromVegvesen, fromVes, fromVpic, lookUp } from '../supabase/functions/vehicle-check/providers';

let failed = 0;
const ok = (label: string, cond: boolean, extra: unknown = '') => {
  if (!cond) failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${extra ? `  (${typeof extra === 'string' ? extra : JSON.stringify(extra)})` : ''}`);
};
const none = () => undefined;

ok('plates are tidied', cleanPlate('GB', 'ab12 cde') === 'AB12CDE' && cleanPlate('NL', '00-mdb-8') === '00MDB8' && cleanPlate('NO', 'ek 12345') === 'EK12345' && cleanPlate('IL', '538-39-604') === '53839604');
ok('what cannot be one is refused', cleanPlate('US', 'JH2PC3') === null && cleanPlate('GB', '') === null && cleanPlate('NL', "x' or 1=1") === null && cleanPlate('GB', 'A'.repeat(50)) === null && cleanPlate('IL', 7 as unknown) === null);
ok('dates in every form', day('20271128') === '2027-11-28' && day('2027-11-28T00:00:00.000') === '2027-11-28' && day('2027.11.28') === '2027-11-28' && day('28/11/2027') === null && day('20271399') === null);
ok('without secrets only the open registers', countriesAvailable(none).join() === 'NL,IL,US');
ok('each secret adds its own', countriesAvailable((n) => (n === 'DVLA_VES_KEY' || n === 'VEGVESEN_API_KEY' ? 'x' : undefined)).join() === 'GB,NL,IL,US,NO');

const g = blank('GB', 'DVLA, DVSA');
fromVes({ make: 'TRIUMPH', colour: 'BLACK', yearOfManufacture: 2018, fuelType: 'PETROL', engineCapacity: 765, taxStatus: 'Taxed', taxDueDate: '2027-03-01', motStatus: 'Valid', motExpiryDate: '2027-02-02', monthOfFirstRegistration: '2018-04', markedForExport: false }, g);
fromMot({ model: 'STREET TRIPLE', hasOutstandingRecall: 'No', registrationDate: '2018-04-12', motTests: [
  { completedDate: '2025-02-01T10:00:00.000Z', testResult: 'FAILED', odometerValue: '9000', odometerUnit: 'MI', odometerResultType: 'READ', defects: [{ text: 'Front tyre', type: 'MAJOR', dangerous: true }] },
  { completedDate: '2026-02-02T10:00:00.000Z', testResult: 'PASSED', expiryDate: '2027-02-02', odometerValue: '12345', odometerUnit: 'MI', odometerResultType: 'READ', defects: [{ text: 'Chain worn', type: 'ADVISORY', dangerous: false }] },
] }, g);
ok('GB: tax, MOT, model and tests together', g.tax?.due === '2027-03-01' && g.inspection?.expires === '2027-02-02' && g.model === 'STREET TRIPLE' && g.firstRegistered === '2018-04-12' && g.recalls?.open === false);
ok('GB: tests newest first, with what they said', g.tests.length === 2 && g.tests[0].passed && g.tests[0].odometer === 12345 && g.tests[0].notes[0].kind === 'advisory' && g.tests[1].notes[0].kind === 'dangerous');
const fresh = blank('GB', '');
fromMot({ make: 'HONDA', model: 'CBR', motTestDueDate: '2099-01-01' }, fresh);
ok('GB: too new for an MOT has the date of its first', fresh.inspection?.status === 'valid' && fresh.inspection.expires === '2099-01-01');
const nl = fromRdw({ merk: 'KAWASAKI', handelsbenaming: 'NINJA ZX-4R', eerste_kleur: 'N.v.t.', cilinderinhoud: '399', datum_eerste_toelating: '20240122', wam_verzekerd: 'Ja', export_indicator: 'Nee', openstaande_terugroepactie_indicator: 'Ja' }, { brandstof_omschrijving: 'Benzine' });
ok('NL: a motorcycle has no APK', nl.inspection?.status === 'none' && nl.insured === true && nl.recalls?.open === true && nl.colour === null && nl.engineCc === 399);
const no = fromVegvesen({ forstegangsregistrering: { registrertForstegangNorgeDato: '2020-05-01' }, periodiskKjoretoyKontroll: { kontrollfrist: '2020-06-01' }, godkjenning: { tekniskGodkjenning: { tekniskeData: { generelt: { merke: [{ merke: 'YAMAHA' }], handelsbetegnelse: ['MT-07'] } } } } });
ok('NO: make, model and an inspection overdue', no.make === 'YAMAHA' && no.model === 'MT-07' && no.inspection?.status === 'expired');
ok('NO: nothing known is nothing', fromVegvesen({}).make === null);
ok('IL: a month becomes a day', fromIl({ tozeret_nm: 'x', moed_aliya_lakvish: '2025-12', nefach_manoa: 0 }).firstRegistered === '2025-12-01');
const us = fromVpic({ Make: 'HONDA', Model: 'Accord', ModelYear: '2003' }, [{ Component: 'AIR BAGS', NHTSACampaignNumber: '19V182000', ReportReceivedDate: '07/03/2019' }]);
ok('US: the recalls of the model', us.recalls?.items[0].date === '2019-03-07' && us.recalls.open === null);

if (process.argv.includes('--live')) {
  for (const [c, p] of [['NL', 'G145TH'], ['NL', '00MDB8'], ['NL', 'ZZZZZ9'], ['IL', '53839604'], ['US', '1HGCM82633A004352']] as const) {
    const r = await lookUp(c, p, none);
    console.log(c, p, JSON.stringify(r).slice(0, 420));
  }
}
console.log(failed ? `${failed} failed` : 'all good');
process.exit(failed ? 1 : 0);
