/**
 * The Manuals' jobs: the everyday checks and services a rider can do at home,
 * for every kind of vehicle. Steps are general and conservative; the rider's
 * handbook wins wherever it differs, every figure comes from their own
 * Specifications page, and each job names where its steps come from.
 *
 * Never here (agreed): brake hydraulics, forks and suspension internals,
 * airbags, anything structural. Those say "a job for a garage".
 * Read against the sources 2026-12-02: check them again before changing a step.
 */
import type { VehicleType } from '@/features/experience';
import type { MaintPartKey } from '@/features/garage/types';
import { tr } from '@/lib/i18n';
import type { SpecKey } from './specs';

/** 1 easy (no tools), 2 needs tools, 3 takes time. */
export type Spanners = 1 | 2 | 3;

export interface Step {
  text: string;
  /** The rider's own figures this step needs, shown highlighted. */
  spec?: SpecKey[];
  /** A safety point, set apart. */
  warn?: boolean;
  /** Shows the legal tread limit where the rider lives. */
  limit?: boolean;
}

export interface Source {
  name: string;
  url?: string;
}

export interface Job {
  id: string;
  title: string;
  kinds: VehicleType[];
  spanners: Spanners;
  minutes: number;
  tools: string[];
  steps: Step[];
  /** The service it counts as, when the Garage tracks one (finishing offers to reset it). */
  resets?: MaintPartKey[];
  /** Tracked services it helps with without being them (a look at the pads before they're due): tapping one in the Garage opens this job. */
  covers?: MaintPartKey[];
  /** How often to do it when it's tracked from the manual and isn't one of the presets: a starting point the rider can change. */
  every?: { km?: number; months?: number };
  sources: Source[];
}

const MOTOR: VehicleType[] = ['motorcycle', 'car'];
const CYCLES: VehicleType[] = ['bicycle', 'ebike'];

const HANDBOOK = (): Source => ({ name: tr("Your owner's handbook") });
const HIGHWAY_CODE: Source = { name: 'GOV.UK: The Highway Code, Annex 6', url: 'https://www.gov.uk/vehicle-maintenance-safety-security' };
const CHECK_SAFE: Source = { name: 'GOV.UK: Check your vehicle is safe to drive', url: 'https://www.gov.uk/check-vehicle-safe' };
const MOT_BIKES: Source = { name: 'GOV.UK: MOT inspection manual for motorcycles', url: 'https://www.gov.uk/guidance/mot-inspection-manual-for-motorcycles' };
const MOT_CARS: Source = { name: 'GOV.UK: MOT inspection manual for cars', url: 'https://www.gov.uk/guidance/mot-inspection-manual-for-private-passenger-and-light-commercial-vehicles' };
const CYCLING_UK: Source = { name: 'Cycling UK: before you set off (the M-check)', url: 'https://www.cyclinguk.org/article/video-guide-what-do-setting' };

// Steps several jobs share, written once.
const S = {
  level: () => ({ text: tr("Park on firm, level ground with the engine off and the key out.") }),
  cold: () => ({ text: tr("Check tyres cold: before riding, or after it's stood for a few hours.") }),
  gauge: () => ({ text: tr("Take each valve cap off and press a tyre gauge squarely on the valve.") }),
  setPress: () => ({ text: tr("Set each tyre to your handbook's pressure, adding air or letting a little out, then check again."), spec: ['pressF', 'pressR'] as SpecKey[] }),
  loaded: () => ({ text: tr("Carrying a passenger or luggage? Use the loaded pressures."), spec: ['pressF2', 'pressR2'] as SpecKey[] }),
  caps: () => ({ text: tr("Put the valve caps back on.") }),
  tread: () => ({ text: tr("Look at the tread all the way round each tyre: measure it with a tread gauge, or look for the wear bars in the grooves.") , limit: true }),
  damage: () => ({ text: tr("Look for cuts, bulges, cracks or anything stuck in the tyre. Any bulge or cord showing: don't ride on it.") , warn: true }),
  garage: () => ({ text: tr("Anything wrong that isn't on this page is a job for a garage.") , warn: true }),
};

export function allJobs(): Job[] {
  return [
    {
      id: 'tyres',
      every: { months: 1 },
      covers: ['tyres'],
      title: tr("Tyre pressures and tread"),
      kinds: ['motorcycle', 'car', 'bicycle', 'ebike', 'escooter'],
      spanners: 1,
      minutes: 10,
      tools: [tr("Tyre gauge"), tr("Pump or compressor"), tr("Tread depth gauge")],
      steps: [S.cold(), S.gauge(), S.setPress(), S.loaded(), S.caps(), S.tread(), S.damage()],
      sources: [HIGHWAY_CODE, MOT_BIKES, MOT_CARS, HANDBOOK()],
    },
    {
      id: 'lights',
      every: { months: 1 },
      title: tr("Lights, indicators and horn"),
      kinds: MOTOR,
      spanners: 1,
      minutes: 5,
      tools: [],
      steps: [
        { text: tr("With the ignition on, try the dipped and main beam, the sidelights and the rear light.") },
        { text: tr("Try each indicator and the hazard lights, front and back.") },
        { text: tr("Press each brake on its own and check the brake light comes on (a shop window or a friend helps).") },
        { text: tr("Sound the horn.") },
        { text: tr("Clean every lens and the number plate.") },
        { text: tr("A bulb out? Your handbook says which one it takes."), spec: ['headBulb'] },
      ],
      sources: [HIGHWAY_CODE, CHECK_SAFE],
    },
    {
      id: 'oil-level',
      every: { months: 1 },
      title: tr("Engine oil level"),
      kinds: MOTOR,
      spanners: 1,
      minutes: 10,
      tools: [tr("A clean rag")],
      steps: [
        S.level(),
        { text: tr("Let the engine stand a few minutes so the oil settles, or check it cold, as your handbook says.") },
        { text: tr("A motorcycle stands upright for this, off its side stand, unless your handbook says otherwise.") },
        { text: tr("Read the sight glass, or pull the dipstick, wipe it, push it fully back in and pull it again.") },
        { text: tr("The level should be between the two marks. Low? Top up a little at a time with the right oil and check again."), spec: ['oilGrade'] },
        { text: tr("Never fill above the top mark.") , warn: true },
        { text: tr("Oil getting low quickly, or milky? Have it looked at.") },
      ],
      sources: [HIGHWAY_CODE, HANDBOOK()],
    },
    {
      id: 'oil-change',
      title: tr("Engine oil and filter change"),
      kinds: MOTOR,
      spanners: 3,
      minutes: 60,
      tools: [tr("Socket set"), tr("Oil filter wrench"), tr("Drain tray"), tr("Funnel"), tr("Torque wrench"), tr("Gloves")],
      resets: ['engine-oil'],
      steps: [
        { text: tr("Have the right oil, a new filter and a new drain plug washer ready."), spec: ['oilGrade', 'oilCapacity'] },
        { text: tr("Run the engine a few minutes so the oil flows, then switch it off and park it level.") },
        { text: tr("Hot oil and exhausts burn: wear gloves and keep clear of the exhaust.") , warn: true },
        { text: tr("Put the tray under the drain plug, undo the plug and let the oil drain fully.") },
        { text: tr("Undo the old filter (it holds oil too). Smear a little clean oil on the new filter's seal and fit it hand-tight, then as your handbook says.") },
        { text: tr("Fit the drain plug with a new washer and tighten it to your figure with a torque wrench."), spec: ['drainTorque'] },
        { text: tr("Fill with the oil, a little under the full amount, then check the level and top up to the upper mark."), spec: ['oilCapacity'] },
        { text: tr("Start the engine for a minute, look for leaks around the plug and filter, switch off and check the level again.") },
        { text: tr("Take the old oil and filter to a recycling centre. Never pour oil down a drain.") },
      ],
      sources: [HANDBOOK(), HIGHWAY_CODE],
    },
    {
      id: 'coolant',
      every: { months: 1 },
      covers: ['coolant'],
      title: tr("Coolant level"),
      kinds: MOTOR,
      spanners: 1,
      minutes: 5,
      tools: [],
      steps: [
        S.level(),
        { text: tr("Only with the engine cold. Never open the cap on a hot engine: the coolant is under pressure and scalds.") , warn: true },
        { text: tr("Find the expansion tank and read the level against its min and max marks.") },
        { text: tr("Low? Top up with the coolant your handbook names, to the max mark."), spec: ['coolant'] },
        { text: tr("Needing it often, or a sweet smell? Have it looked at.") },
      ],
      sources: [HIGHWAY_CODE, HANDBOOK()],
    },
    {
      id: 'brakes-look',
      every: { months: 3 },
      covers: ['brake-pads'],
      title: tr("Brake pads and fluid: a look"),
      kinds: MOTOR,
      spanners: 1,
      minutes: 10,
      tools: [tr("Torch")],
      steps: [
        { text: tr("Look into each caliper with a torch: you should see pad material on both sides of the disc.") },
        { text: tr("Most pads have a wear groove or line: at it, they're due.") },
        { text: tr("Read the brake fluid against the reservoir's marks. The level drops a little as pads wear.") },
        { text: tr("Fluid near the low mark, a spongy lever or pedal, or a leak: don't ride; have the brakes checked.") , warn: true },
        { text: tr("Changing pads and anything in the hydraulics is a job for a garage.") , warn: true },
      ],
      sources: [HIGHWAY_CODE, MOT_BIKES, MOT_CARS],
    },
    {
      id: 'chain-lube',
      title: tr("Chain clean and lube"),
      kinds: ['motorcycle', 'bicycle', 'ebike'],
      spanners: 2,
      minutes: 20,
      tools: [tr("Chain cleaner"), tr("Soft brush"), tr("Chain lube"), tr("Rags")],
      resets: ['chain-lube'],
      steps: [
        { text: tr("Lift the back wheel off the ground (centre stand, paddock stand or a bike stand) with the engine off.") },
        { text: tr("Never turn the wheel with the engine running or in gear: fingers go into the sprocket.") , warn: true },
        { text: tr("Spray a chain cleaner on and work it in with a soft brush, turning the wheel by hand. No petrol or wire brush: they harm the chain's seals.") },
        { text: tr("Wipe it dry.") },
        { text: tr("Put the lube on the inside of the chain's lower run, a little at a time, as you turn the wheel.") },
        { text: tr("Let it soak in, then wipe off the excess.") },
        { text: tr("Keep cleaner and lube off the tyre and the brake discs. If any gets on, clean it off before riding.") , warn: true },
      ],
      sources: [HANDBOOK(), CYCLING_UK],
    },
    {
      id: 'chain-slack',
      every: { km: 1000 },
      covers: ['chain-replace'],
      title: tr("Chain slack and wear check"),
      kinds: ['motorcycle'],
      spanners: 1,
      minutes: 10,
      tools: [tr("Ruler")],
      steps: [
        { text: tr("Stand the bike as your handbook says to measure (on its side stand or a stand), gearbox in neutral.") },
        { text: tr("Halfway between the sprockets, push the lower run up and down and measure how far it moves."), spec: ['chainSlack'] },
        { text: tr("Turn the wheel a little and measure again in a few places: use the tightest place.") },
        { text: tr("Look for tight links, rust and hooked sprocket teeth. Pull the chain off the back of the rear sprocket: if it comes away far, it's worn.") },
        { text: tr("Outside your figure? Adjust it as your handbook shows, axle nut to its torque, or have it done.") , warn: true },
      ],
      sources: [HANDBOOK(), MOT_BIKES],
    },
    {
      id: 'battery',
      every: { months: 3 },
      title: tr("Battery terminals and charge"),
      kinds: ['motorcycle'],
      spanners: 2,
      minutes: 20,
      tools: [tr("Screwdriver or spanner"), tr("Battery charger for its type")],
      steps: [
        { text: tr("Ignition off. To take the battery out, undo the negative (−) lead first and refit it last.") , warn: true },
        { text: tr("Clean white or green fur off the terminals and make them tight.") },
        { text: tr("Laid up for weeks? Keep it on a charger made for its type."), spec: ['battery'] },
        { text: tr("Never let the spanner touch both terminals, or the terminal and the frame, at once.") , warn: true },
      ],
      sources: [HIGHWAY_CODE, HANDBOOK()],
    },
    {
      id: 'screenwash',
      title: tr("Screen wash and wipers"),
      kinds: ['car'],
      spanners: 1,
      minutes: 10,
      tools: [],
      resets: ['wipers'],
      steps: [
        { text: tr("Top up the screen wash bottle with screen wash, with antifreeze in it before winter.") },
        { text: tr("Run the wipers: they should clear the screen without smearing or juddering.") },
        { text: tr("Split or worn blades? Fit new ones of the right size: lift the arm, press the clip and slide the blade off."), spec: ['wipers'] },
        { text: tr("Lower the arm gently: on its own it can crack the screen.") , warn: true },
      ],
      sources: [HIGHWAY_CODE, CHECK_SAFE],
    },
    {
      id: 'm-check',
      every: { months: 1 },
      covers: ['brake-pads', 'gear-cables'],
      title: tr("The M-check"),
      kinds: CYCLES,
      spanners: 1,
      minutes: 5,
      tools: [],
      steps: [
        { text: tr("Start at the front wheel: tyres firm, no damage, the wheel spins straight and the quick release or nuts are tight.") },
        { text: tr("Hold the front brake and rock the bike: nothing should knock in the headset.") },
        { text: tr("Handlebars and stem tight and in line with the wheel.") },
        { text: tr("Down to the pedals and cranks: no play, the chain runs smoothly and isn't dry.") },
        { text: tr("Up to the saddle: tight and at the right height.") },
        { text: tr("Down to the back wheel: as the front, and the gears change cleanly.") },
        { text: tr("Both brakes stop the wheel firmly, and the levers don't touch the bars.") },
        S.garage(),
      ],
      sources: [CYCLING_UK],
    },
    {
      id: 'puncture',
      covers: ['tubeless-sealant'],
      title: tr("Fix a puncture"),
      kinds: CYCLES,
      spanners: 2,
      minutes: 20,
      tools: [tr("Tyre levers"), tr("Spare tube or patch kit"), tr("Pump")],
      steps: [
        { text: tr("Take the wheel out (open the brake first if it's a rim brake)."), },
        { text: tr("Let all the air out and push the tyre's beads into the middle of the rim.") },
        { text: tr("Lever one side of the tyre off the rim and pull out the tube.") },
        { text: tr("Run your fingers carefully round the inside of the tyre to find what caused it, and take it out.") , warn: true },
        { text: tr("Put a little air in the new or patched tube, fit it inside the tyre, valve first."), spec: ['valve'] },
        { text: tr("Push the tyre back on with your thumbs, not levers, so the tube isn't pinched.") },
        { text: tr("Pump it to your pressure, check the tyre sits evenly, and refit the wheel and brake."), spec: ['pressF', 'pressR'] },
        { text: tr("Before riding, check the brake works.") , warn: true },
      ],
      sources: [CYCLING_UK],
    },
    {
      id: 'e-battery',
      title: tr("Battery care"),
      kinds: ['ebike', 'escooter'],
      spanners: 1,
      minutes: 5,
      tools: [],
      resets: ['battery-check'],
      steps: [
        { text: tr("Charge only with its own charger, on a hard surface, away from anything that burns, and not while you sleep."), spec: ['charger'] , warn: true },
        { text: tr("Charge at room temperature, not straight after a ride in the cold or heat.") },
        { text: tr("A swollen, damaged or hot battery: stop using it and take it to the maker or a recycling point.") , warn: true },
        { text: tr("Keep the contacts clean and dry. Laid up? Store it part-charged, as the maker says.") },
      ],
      sources: [HANDBOOK()],
    },
    {
      id: 'scooter-check',
      title: tr("E-scooter check"),
      kinds: ['escooter'],
      spanners: 1,
      minutes: 5,
      tools: [tr("Hex keys")],
      resets: ['bolt-check'],
      steps: [
        { text: tr("Unfolded, the stem must lock with no play: push and pull the bars.") , warn: true },
        { text: tr("Check the stem clamp and the bolts you can see are tight.") },
        { text: tr("Tyres: firm (or undamaged, if solid) and the right pressure."), spec: ['pressF', 'pressR'] },
        { text: tr("Both brakes stop it firmly.") },
        { text: tr("Lights work, front and back.") },
        S.garage(),
      ],
      sources: [HANDBOOK()],
    },
  ];
}

export const jobsFor = (kind: VehicleType): Job[] => allJobs().filter((j) => j.kinds.includes(kind));
export const jobById = (id: string): Job | undefined => allJobs().find((j) => j.id === id);

export function spannerText(n: Spanners): string {
  return n === 1 ? tr("Easy: no tools") : n === 2 ? tr("Needs tools") : tr("Takes time");
}
