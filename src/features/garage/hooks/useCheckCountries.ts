import { useQuery } from '@tanstack/react-query';
import { useDemoMode } from '@/lib/demoMode';
import { useHomeCountry } from '@/lib/riderCountry';
import { checkCountries, type Country } from '../lib/officialChecks';

/** Every country with a register the server knows how to ask (whether it has the key is its own to say). */
const REGISTERS: readonly string[] = ['GB', 'NL', 'NO', 'IL', 'US'];

/**
 * The registers this rider's vehicles can be looked up in: their own country's,
 * when the server can ask it. Empty hides the tab (a record already looked up
 * shows by itself), and a rider anywhere else never asks the server at all.
 */
export function useCheckCountries(enabled: boolean): Country[] {
  const { enabled: demo } = useDemoMode();
  const home = useHomeCountry();
  const { data } = useQuery({
    queryKey: ['vehicle-check-countries', demo],
    queryFn: checkCountries,
    enabled: enabled && (demo || REGISTERS.includes(home ?? '')),
    staleTime: 6 * 3600_000,
  });
  // Demo mode's bike is in the UK.
  const mine = demo ? 'GB' : home;
  return (data ?? []).filter((c) => c === mine);
}
