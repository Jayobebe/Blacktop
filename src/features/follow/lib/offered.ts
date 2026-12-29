import { isGuest } from '@/features/guest/lib/guest';
import { useServerCap } from '@/lib/serverCaps';

/** Whether this rider can make a link: once the server has it, and never on a guest's borrowed ride. */
export const useFollowOffered = () => useServerCap('followRide') && !isGuest();
