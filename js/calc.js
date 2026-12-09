// Budget model:
// - Each budget line ("partida") has an amount for Nochebuena, Navidad and/or
//   both days ("global"). Global amounts are allocated to each day in
//   proportion to the adults attending that day, so every adult pays the same
//   per attended day.
// - Only adults (18+) pay. The organizer sets one quota per day per adult.
// - Balance per day: collected (quota x adults) vs budget. Committed money is
//   what was bought ("spent") plus pending items with a price ("listed").

export const DAY_KEYS = ['nb', 'nav', 'both'];
const DAYS = ['nb', 'nav'];
const empty = () => ({ nb: 0, nav: 0, both: 0 });
const round2 = n => Math.round(n * 100) / 100;

export function computeBudget({ guests, items, categories, quota }) {
  const adults = guests.filter(g => g.adult !== false);
  const attendees = {
    nb: adults.filter(g => g.days?.includes('nb')).length,
    nav: adults.filter(g => g.days?.includes('nav')).length,
  };
  const attendanceDays = attendees.nb + attendees.nav;
  const weight = {
    nb: attendanceDays ? attendees.nb / attendanceDays : 0.5,
    nav: attendanceDays ? attendees.nav / attendanceDays : 0.5,
  };
  // Raw {nb, nav, both} -> amount per real day.
  const allocate = o => ({ nb: o.nb + o.both * weight.nb, nav: o.nav + o.both * weight.nav });

  const rows = new Map();
  const row = (name, cat = null) => {
    if (!rows.has(name)) rows.set(name, { name, cat, est: empty(), spent: empty(), listed: empty() });
    return rows.get(name);
  };
  for (const c of categories) {
    const r = row(c.name, c);
    for (const k of DAY_KEYS) r.est[k] = Number(c.est?.[k]) || 0;
  }
  for (const i of items) {
    const price = Number(i.price);
    if (!(price > 0) || i.status === 'home') continue;
    const kind = i.status === 'bought' ? 'spent' : 'listed';
    row(i.category || 'Sin partida')[kind][DAY_KEYS.includes(i.day) ? i.day : 'both'] += price;
  }

  const totals = { est: { nb: 0, nav: 0 }, spent: { nb: 0, nav: 0 }, listed: { nb: 0, nav: 0 } };
  const lines = [...rows.values()].map(r => {
    const est = allocate(r.est);
    const spent = allocate(r.spent);
    const listed = allocate(r.listed);
    for (const d of DAYS) { totals.est[d] += est[d]; totals.spent[d] += spent[d]; totals.listed[d] += listed[d]; }
    return {
      ...r,
      split: r.est.nb > 0 || r.est.nav > 0,
      estDay: est,
      spentDay: spent,
      listedDay: listed,
      estTotal: est.nb + est.nav,
      spentTotal: spent.nb + spent.nav,
      listedTotal: listed.nb + listed.nav,
    };
  });

  const q = { nb: Number(quota?.nb) || 0, nav: Number(quota?.nav) || 0 };
  const perDay = {};
  for (const d of DAYS) {
    const n = attendees[d];
    const collected = q[d] * n;
    perDay[d] = {
      adults: n,
      budget: totals.est[d],
      spent: totals.spent[d],
      listed: totals.listed[d],
      quota: q[d],
      collected,
      diff: collected - totals.est[d], // > 0 surplus, < 0 shortfall
      suggested: n ? round2(totals.est[d] / n) : 0,
      realPerAdult: n ? round2(totals.spent[d] / n) : 0,
    };
  }
  const sum = key => perDay.nb[key] + perDay.nav[key];
  const total = { budget: sum('budget'), spent: sum('spent'), listed: sum('listed'), collected: sum('collected'), diff: sum('diff') };

  // What an adult pays: quota, suggested quota or real cost, per attended day.
  const KEY = { quota: 'quota', suggested: 'suggested', real: 'realPerAdult' };
  const shareOf = (guest, kind) => (guest.adult === false ? 0
    : (guest.days || []).filter(d => DAYS.includes(d)).reduce((acc, d) => acc + perDay[d][KEY[kind]], 0));

  const orphan = DAYS.filter(d => !attendees[d] && (totals.est[d] > 0 || totals.spent[d] > 0));

  return { lines, perDay, total, attendees, quota: q, hasQuota: q.nb > 0 || q.nav > 0, shareOf, orphan };
}
