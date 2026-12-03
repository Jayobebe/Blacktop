/**
 * What to look at on a viewing, by the kind of vehicle: general checks anyone
 * can make on a driveway, drawn from the inspection standards and buying
 * guidance named as each list's source. No figures: every vehicle's own are in
 * its handbook. Paperwork follows GOV.UK's guidance on checking a used vehicle,
 * worded so it holds anywhere (a registration document, its numbers, the keys).
 */
import { tr } from '@/lib/i18n';
import type { VehicleType } from '@/features/experience/lib/vehicles';
import type { Source } from '@/features/manuals/lib/jobs';

export interface Check {
  id: string;
  title: string;
  /** What to look for. */
  look: string;
}

export interface Section {
  title: string;
  checks: Check[];
}

const MOT_BIKES: Source = { name: 'GOV.UK: MOT inspection manual for motorcycles', url: 'https://www.gov.uk/guidance/mot-inspection-manual-for-motorcycles' };
const MOT_CARS: Source = { name: 'GOV.UK: MOT inspection manual for cars', url: 'https://www.gov.uk/guidance/mot-inspection-manual-for-private-passenger-and-light-commercial-vehicles' };
const CYCLING_UK: Source = { name: 'Cycling UK: before you set off (the M-check)', url: 'https://www.cyclinguk.org/article/video-guide-what-do-setting' };
const GOV_BUY: Source = { name: 'GOV.UK: Check a used vehicle you’re buying', url: 'https://www.gov.uk/checks-when-buying-a-used-car' };

const c = (id: string, title: string, look: string): Check => ({ id, title, look });

function motorcycle(): Section[] {
  return [
    {
      title: tr("Before it starts"),
      checks: [
        c('m-cold', tr("Engine cold"), tr("Feel the engine when you arrive. Warm already can hide a hard start or a noise.")),
        c('m-leaks', tr("Leaks"), tr("Oil or coolant on the engine, under it or on the ground where it's parked.")),
        c('m-frame', tr("Frame and subframe"), tr("Cracks, bends, welds or fresh paint where damage might have been.")),
        c('m-crash', tr("Signs of a fall"), tr("Scuffed bar ends, levers, footpegs, engine covers or fairing; a bent lever or peg.")),
      ],
    },
    {
      title: tr("Wheels and brakes"),
      checks: [
        c('m-tyres', tr("Tyres"), tr("Tread all the way round, no cracks, cuts or bulges, and a matching pair.")),
        c('m-wheels', tr("Wheels"), tr("No cracks or dents in the rims, spokes all tight; each wheel spins straight.")),
        c('m-brakes', tr("Brakes"), tr("Pad material left, discs not deeply scored or lipped, levers firm.")),
        c('m-chain', tr("Chain and sprockets"), tr("No tight spots or rust, sprocket teeth not hooked; or the belt or shaft not leaking or cracked.")),
      ],
    },
    {
      title: tr("Steering and suspension"),
      checks: [
        c('m-steer', tr("Steering"), tr("Turns lock to lock smoothly with nothing notchy; nothing knocks when you rock it with the front brake on.")),
        c('m-forks', tr("Forks"), tr("No oil on the fork legs and no pitting where the seals run; they push down and come back smoothly.")),
        c('m-shock', tr("Rear shock"), tr("No oil on it; it settles back without bouncing.")),
      ],
    },
    {
      title: tr("Running"),
      checks: [
        c('m-start', tr("Starting"), tr("Starts easily from cold, the warning lights go out, no smoke or rattles.")),
        c('m-lights', tr("Lights and horn"), tr("Headlight, brake light, indicators and horn all work.")),
        c('m-controls', tr("Controls"), tr("The throttle snaps shut, the clutch is smooth, the cables aren't frayed.")),
        c('m-ride', tr("Test ride"), tr("Only with insurance. Gears go in cleanly, it doesn't slip, it runs straight and stops straight.")),
      ],
    },
  ];
}

function car(): Section[] {
  return [
    {
      title: tr("Outside"),
      checks: [
        c('c-body', tr("Bodywork"), tr("Even gaps between panels, paint that matches, rust on sills and arches.")),
        c('c-tyres', tr("Tyres"), tr("Tread all the way round, no cracks or bulges, even wear across each one, and the spare.")),
        c('c-glass', tr("Glass and lights"), tr("No chips in the driver's view; every light, indicator and the wipers work.")),
        c('c-leaks', tr("Underneath"), tr("Oil, coolant or other leaks on the ground and under the engine.")),
      ],
    },
    {
      title: tr("Under the bonnet"),
      checks: [
        c('c-cold', tr("Engine cold"), tr("Feel the bonnet when you arrive. Warm already can hide a hard start.")),
        c('c-oil', tr("Oil"), tr("At the right level, and no creamy residue under the filler cap.")),
        c('c-coolant', tr("Coolant"), tr("At the right level and clean, never oily.")),
      ],
    },
    {
      title: tr("Inside"),
      checks: [
        c('c-wear', tr("Wear"), tr("Steering wheel, pedals and seat worn about as much as the mileage says.")),
        c('c-lights', tr("Warning lights"), tr("All come on with the ignition and go out once it's running.")),
        c('c-belts', tr("Seat belts"), tr("Each one pulls out, locks with a sharp tug and goes back.")),
        c('c-damp', tr("Damp"), tr("A damp smell, wet carpets or water marks can mean leaks or a flood.")),
        c('c-kit', tr("Everything works"), tr("Windows, locks, heating and air conditioning.")),
      ],
    },
    {
      title: tr("Test drive"),
      checks: [
        c('c-drive', tr("Driving"), tr("Only with insurance. Gears change smoothly, the clutch doesn't slip, no knocks over bumps.")),
        c('c-brakes', tr("Brakes"), tr("Stops straight without pulling or noise; the handbrake holds on a slope.")),
        c('c-steer', tr("Steering"), tr("Runs straight with no play or vibration.")),
      ],
    },
  ];
}

function bicycle(electric: boolean): Section[] {
  const out: Section[] = [
    {
      title: tr("Frame and fork"),
      checks: [
        c('b-frame', tr("Frame"), tr("Cracks, dents or bends, most of all near the joints. On carbon, any crack is a no.")),
        c('b-fork', tr("Fork and headset"), tr("Fork straight; nothing knocks when you rock it with the front brake on.")),
        c('b-fit', tr("Size"), tr("It fits you: ride it, don't only look at it.")),
      ],
    },
    {
      title: tr("Wheels and brakes"),
      checks: [
        c('b-wheels', tr("Wheels"), tr("Spin straight, spokes tight, rims not worn hollow where rim brakes run.")),
        c('b-tyres', tr("Tyres"), tr("No cracks, cuts or bald patches.")),
        c('b-brakes', tr("Brakes"), tr("Both stop the wheel firmly; pads left; levers don't touch the bars.")),
      ],
    },
    {
      title: tr("Drive"),
      checks: [
        c('b-chain', tr("Chain and teeth"), tr("Chain runs smoothly without rust; the teeth on the rings and sprockets aren't hooked.")),
        c('b-gears', tr("Gears"), tr("Every gear goes in cleanly without jumping.")),
        c('b-bb', tr("Cranks"), tr("No play when you rock the cranks side to side.")),
      ],
    },
  ];
  if (electric) out.push(battery('e'));
  out.push({
    title: tr("Is it theirs?"),
    checks: [c('b-number', tr("Frame number"), tr("Find it (usually under the bottom bracket). Not scratched off, and look it up on a stolen bike register."))],
  });
  return out;
}

function battery(p: string): Section {
  return {
    title: tr("Battery and motor"),
    checks: [
      c(`${p}-battery`, tr("Battery"), tr("No swelling, cracks or damage; it charges and holds its charge.")),
      c(`${p}-charger`, tr("Charger"), tr("Its own charger comes with it, plus any battery keys.")),
      c(`${p}-motor`, tr("Motor and display"), tr("The motor runs smoothly without noises and the display shows no errors.")),
    ],
  };
}

function scooter(): Section[] {
  return [
    {
      title: tr("Frame"),
      checks: [
        c('s-stem', tr("Stem and fold"), tr("Unfolded, it locks with no play; push and pull the bars.")),
        c('s-deck', tr("Deck"), tr("No cracks, and no signs of water getting in.")),
      ],
    },
    {
      title: tr("Wheels and brakes"),
      checks: [
        c('s-tyres', tr("Tyres"), tr("Firm (or undamaged, if solid), no cuts.")),
        c('s-brakes', tr("Brakes"), tr("Stop it firmly.")),
        c('s-lights', tr("Lights"), tr("Front and back work.")),
      ],
    },
    battery('s'),
  ];
}

export function walkRound(kind: VehicleType): { sections: Section[]; source: Source } {
  switch (kind) {
    case 'car':
      return { sections: car(), source: MOT_CARS };
    case 'bicycle':
      return { sections: bicycle(false), source: CYCLING_UK };
    case 'ebike':
      return { sections: bicycle(true), source: CYCLING_UK };
    case 'escooter':
      return { sections: scooter(), source: CYCLING_UK };
    default:
      return { sections: motorcycle(), source: MOT_BIKES };
  }
}

export function paperwork(kind: VehicleType): { checks: Check[]; source: Source | null } {
  const motor = kind === 'car' || kind === 'motorcycle';
  const checks: Check[] = motor
    ? [
        c('doc', tr("Registration document"), tr("They have it, it's in their name and their address is where you're viewing it. Saying it's lost or with the authority can be a warning sign.")),
        c('vin', tr("Vehicle number (VIN)"), tr("The one on the vehicle matches the document.")),
        c('engine', tr("Engine number"), tr("Matches the document.")),
        c('history', tr("Service history"), tr("A service book or receipts, with dates and mileages that make sense.")),
        c('keys', tr("Keys"), tr("All of them, including any spare.")),
        c('finance', tr("History check"), tr("A paid history check can show money still owed on it, an insurance write-off, or that it's stolen.")),
      ]
    : [
        c('receipt', tr("Proof it's theirs"), tr("The receipt or other proof they bought it.")),
        c('keys', tr("Keys and charger"), tr("Any keys, and the charger if it has a battery.")),
      ];
  return { checks, source: motor ? GOV_BUY : null };
}

/** Every check id for a kind (the walk-round's count). */
export const allChecks = (kind: VehicleType) => walkRound(kind).sections.flatMap((s) => s.checks);
