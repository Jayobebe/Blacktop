/**
 * A sale pack: what a buyer is shown about a vehicle the rider is selling, put
 * together on the phone from the Logbook, the Garage's Maintenance, the
 * ledger's parts (and costs, when ticked) and the Binder's document dates
 * (when ticked), with the rider's own photos, price and words. It never holds
 * the seller's name, where they live, their rides, routes or speeds: a ride
 * total and the odometer are the only figures from riding.
 */
import { tr } from '@/lib/i18n';
import type { VehicleType } from '@/features/experience/lib/vehicles';
import type { CostCategory, PartKind } from '@/features/garage/lib/ledger';
import type { DocKind } from '@/features/binder/lib/binderStore';

export interface SalePackData {
  v: 1;
  /** The vehicle's name in the garage. */
  title: string;
  makeModel?: string;
  kind?: VehicleType;
  year?: number;
  price?: { amount: number; currency: string };
  /** The seller's own words. */
  description?: string;
  /** The garage's own picture of it (the cut-out), when ticked. */
  picture?: string;
  /** JPEG data URLs, shrunk and re-drawn on the phone (no EXIF, no location). */
  photos: string[];
  /** The seller's units, which the page reads in. */
  unit: 'mi' | 'km';
  odometerKm?: number;
  /** When it came to the seller. */
  ownedSince?: number;
  /** Keepers the logbook knows of, the seller included. */
  keepers?: number;
  /** Logged in Blacktop on this vehicle, every keeper. */
  loggedKm?: number;
  loggedRides?: number;
  passport?: string;
  services?: Array<{ name: string; lastAt?: number; lastKm?: number; intervalKm?: number; intervalMonths?: number; tone: 'ok' | 'warn' | 'over' }>;
  jobs?: Array<{ title: string; at: number; km: number }>;
  parts?: Array<{ kind: PartKind; name: string; fittedAt: number; fittedKm: number; replacedAt?: number; replacedKm?: number }>;
  costs?: { currency: string; total: number; byCategory: Array<{ key: CostCategory; amount: number }> };
  documents?: Array<{ kind: DocKind; name: string; expires?: string }>;
  /** Where its official record is kept, and its plate when the seller showed it. */
  official?: { country: string; plate?: string };
  madeAt: number;
}

export interface PublicSalePack {
  data: SalePackData;
  status: 'live' | 'sold';
  views: number;
  createdAt: string;
  updatedAt: string;
  soldAt: string | null;
  expiresAt: string;
}

/** What the seller ticks, kept per vehicle so a pack updated later asks the same. */
export interface SaleChoices {
  garagePicture: boolean;
  services: boolean;
  jobs: boolean;
  parts: boolean;
  costs: boolean;
  documents: boolean;
  plate: boolean;
  price: string;
  description: string;
}

export const DEFAULT_CHOICES: SaleChoices = {
  garagePicture: true,
  services: true,
  jobs: true,
  parts: true,
  costs: false,
  documents: false,
  plate: false,
  price: '',
  description: '',
};

export const MAX_PHOTOS = 6;
export const MAX_DESCRIPTION = 1000;
/** The server refuses a pack over 1.5 MB; photos are squeezed to fit under this. */
export const PACK_BUDGET = 1_350_000;

/** Where a buyer can look the vehicle up for themselves, by its register's country. */
export function officialCheckUrl(country: string): string | null {
  switch (country) {
    case 'GB':
      return 'https://www.gov.uk/check-mot-history';
    case 'NL':
      return 'https://ovi.rdw.nl/';
    case 'NO':
      return 'https://www.vegvesen.no/kjoretoy/kjop-og-salg/kjoretoyopplysninger/';
    case 'US':
      return 'https://www.nhtsa.gov/recalls';
    default:
      return null;
  }
}

/** A register's own name, for the official record's line. */
export function registerName(country: string): string | null {
  switch (country) {
    case 'GB':
      return tr("GOV.UK's MOT history check");
    case 'NL':
      return tr("RDW's vehicle information");
    case 'NO':
      return tr("Statens vegvesen's vehicle information");
    case 'US':
      return tr("NHTSA's recall check (by VIN)");
    default:
      return null;
  }
}
