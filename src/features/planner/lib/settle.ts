/**
 * Who owes who on a route of several days: every cost split between the people it was for, then the fewest payments that
 * square it. Whole pennies throughout, so nothing is lost to rounding. Imports nothing (npm run planner:check).
 */
export interface SplitCost {
  /** In the route's currency. */
  amount: number;
  /** Who paid (an index into the people). */
  by: number;
  /** Who it was for; everyone when empty. */
  for: number[];
}

/** What each person is up (+) or down (-), in pennies. Always adds up to nothing. */
export function balances(people: number, costs: SplitCost[]): number[] {
  const out = new Array<number>(people).fill(0);
  costs.forEach((c, k) => {
    const pennies = Math.round(c.amount * 100);
    const among = (c.for.length ? c.for : Array.from({ length: people }, (_, i) => i)).filter((i) => i >= 0 && i < people);
    if (!among.length || c.by < 0 || c.by >= people || !Number.isFinite(pennies)) return;
    out[c.by] += pennies;
    const each = Math.trunc(pennies / among.length);
    let over = pennies - each * among.length;
    // The odd pennies go round, starting with someone else each time.
    among.forEach((_, n) => {
      const i = among[(n + k) % among.length];
      const extra = over > 0 ? 1 : over < 0 ? -1 : 0;
      over -= extra;
      out[i] -= each + extra;
    });
  });
  return out;
}

export interface Payment {
  from: number;
  to: number;
  amount: number;
}

/** The payments that settle it: the one who owes most pays the one owed most, until it's square. */
export function settle(people: number, costs: SplitCost[]): Payment[] {
  const b = balances(people, costs);
  const out: Payment[] = [];
  for (let guard = 0; guard < people * 2; guard++) {
    const from = b.indexOf(Math.min(...b));
    const to = b.indexOf(Math.max(...b));
    const pennies = Math.min(-b[from], b[to]);
    if (!(pennies > 0)) break;
    b[from] += pennies;
    b[to] -= pennies;
    out.push({ from, to, amount: pennies / 100 });
  }
  return out;
}
