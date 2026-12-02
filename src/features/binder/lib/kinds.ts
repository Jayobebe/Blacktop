/** What each kind of document is called, its sleeve's colour and its icon. */
import { BadgeCheck, Car, CreditCard, FileText, Flag, Globe2, IdCard, LifeBuoy, Receipt, ShieldCheck, Wrench, type LucideIcon } from 'lucide-react';
import { tr } from '@/lib/i18n';
import type { DocKind } from './binderStore';

export interface KindInfo {
  kind: DocKind;
  name: string;
  /** The sleeve's tint (plastic sleeves come in a handful of colours). */
  color: string;
  icon: LucideIcon;
  /** Whether it usually has a date it runs out on. */
  dated: boolean;
  /** Whether a number to ring belongs on it. */
  phone?: boolean;
  /** What the "who issued it" line is asked as. */
  titleLabel?: string;
}

const BLUE = '#5b9cf5';
const GREEN = '#4cc38a';
const RED = '#f06a6a';
const AMBER = '#f5b14a';
const VIOLET = '#a98bf5';
const GREY = '#a4a9b3';

/** Kinds for a vehicle (`motorised` false: a bicycle has no registration, tax or inspection). */
export function vehicleKinds(motorised: boolean, country: string | null): KindInfo[] {
  const all: KindInfo[] = [
    { kind: 'registration', name: tr("Registration document"), color: BLUE, icon: Car, dated: false },
    { kind: 'insurance', name: tr("Insurance"), color: GREEN, icon: ShieldCheck, dated: true, phone: true, titleLabel: tr("Insurer") },
    { kind: 'inspection', name: inspectionCertificate(country), color: AMBER, icon: BadgeCheck, dated: true },
    { kind: 'tax', name: tr("Vehicle tax"), color: VIOLET, icon: Receipt, dated: true },
    { kind: 'warranty', name: tr("Warranty"), color: GREY, icon: Wrench, dated: true, phone: true, titleLabel: tr("Who gives it") },
    { kind: 'other', name: tr("Other document"), color: GREY, icon: FileText, dated: true },
  ];
  return motorised ? all : all.filter((k) => k.kind === 'insurance' || k.kind === 'warranty' || k.kind === 'other');
}

/** Kinds for the rider's own compartment. */
export function youKinds(motorised: boolean): KindInfo[] {
  const all: KindInfo[] = [
    { kind: 'licence', name: tr("Driving licence"), color: RED, icon: IdCard, dated: true },
    { kind: 'id', name: tr("Passport or ID card"), color: BLUE, icon: CreditCard, dated: true },
    { kind: 'idp', name: tr("International driving permit"), color: VIOLET, icon: Globe2, dated: true },
    { kind: 'breakdown', name: tr("Breakdown cover"), color: AMBER, icon: LifeBuoy, dated: true, phone: true, titleLabel: tr("Provider") },
    { kind: 'trackLicence', name: tr("Track licence"), color: GREEN, icon: Flag, dated: true, titleLabel: tr("Issued by") },
    { kind: 'other', name: tr("Other document"), color: GREY, icon: FileText, dated: true },
  ];
  return motorised ? all : all.filter((k) => k.kind === 'id' || k.kind === 'breakdown' || k.kind === 'other');
}

/** "MOT certificate" in Great Britain, a plain "Inspection certificate" elsewhere. */
function inspectionCertificate(country: string | null): string {
  if (country === 'GB') return tr("{0} certificate", ['MOT']);
  return tr("Inspection certificate");
}

/** One kind's look, whoever's it is. */
export function kindInfo(kind: DocKind, country: string | null): KindInfo {
  return [...youKinds(true), ...vehicleKinds(true, country)].find((k) => k.kind === kind) ?? vehicleKinds(true, country)[5];
}

/** A sleeve's label: the rider's own name for an `other`, else the kind's. */
export const docName = (d: { kind: DocKind; title?: string }, country: string | null) =>
  d.kind === 'other' && d.title ? d.title : kindInfo(d.kind, country).name;
