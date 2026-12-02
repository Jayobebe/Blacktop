/**
 * The Specifications page: the rider's own figures from their handbook, never
 * guessed. A step that needs one shows the rider's value highlighted, or says
 * it isn't filled in yet.
 */
import type { VehicleType } from '@/features/experience';
import { tr } from '@/lib/i18n';

export type SpecKey =
  | 'tyreSizeF' | 'tyreSizeR'
  | 'pressF' | 'pressR' | 'pressF2' | 'pressR2'
  | 'oilGrade' | 'oilCapacity' | 'drainTorque'
  | 'chainSlack' | 'plug' | 'coolant' | 'battery' | 'headBulb'
  | 'wipers' | 'wheelNutTorque'
  | 'valve' | 'chainSpeed' | 'padType' | 'charger';

export function specLabel(k: SpecKey): string {
  switch (k) {
    case 'tyreSizeF': return tr("Front tyre size");
    case 'tyreSizeR': return tr("Rear tyre size");
    case 'pressF': return tr("Front tyre pressure");
    case 'pressR': return tr("Rear tyre pressure");
    case 'pressF2': return tr("Front tyre pressure, loaded");
    case 'pressR2': return tr("Rear tyre pressure, loaded");
    case 'oilGrade': return tr("Engine oil grade");
    case 'oilCapacity': return tr("Oil capacity with filter");
    case 'drainTorque': return tr("Drain plug torque");
    case 'chainSlack': return tr("Chain slack");
    case 'plug': return tr("Spark plug");
    case 'coolant': return tr("Coolant type");
    case 'battery': return tr("Battery");
    case 'headBulb': return tr("Headlight bulb");
    case 'wipers': return tr("Wiper blade sizes");
    case 'wheelNutTorque': return tr("Wheel nut torque");
    case 'valve': return tr("Valve type");
    case 'chainSpeed': return tr("Chain (speeds)");
    case 'padType': return tr("Brake pads");
    case 'charger': return tr("Charger");
  }
}

const BY_KIND: Record<VehicleType, SpecKey[]> = {
  motorcycle: ['tyreSizeF', 'tyreSizeR', 'pressF', 'pressR', 'pressF2', 'pressR2', 'oilGrade', 'oilCapacity', 'drainTorque', 'chainSlack', 'plug', 'coolant', 'battery', 'headBulb'],
  car: ['tyreSizeF', 'tyreSizeR', 'pressF', 'pressR', 'pressF2', 'pressR2', 'oilGrade', 'oilCapacity', 'coolant', 'wipers', 'wheelNutTorque', 'battery', 'headBulb'],
  bicycle: ['tyreSizeF', 'tyreSizeR', 'pressF', 'pressR', 'valve', 'chainSpeed', 'padType'],
  ebike: ['tyreSizeF', 'tyreSizeR', 'pressF', 'pressR', 'valve', 'chainSpeed', 'padType', 'charger'],
  escooter: ['tyreSizeF', 'tyreSizeR', 'pressF', 'pressR', 'padType', 'charger'],
};

export const specsFor = (kind: VehicleType): SpecKey[] => BY_KIND[kind];
