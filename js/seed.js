// Initial data built from the CSV files in datos/. Shared by the browser
// (local demo) and the Node server (empty database).
// Fields cannot contain commas; decimals use a dot.

function parseCsv(text) {
  if (!text || !text.trim()) return [];
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const cols = header.split(',').map(c => c.trim().toLowerCase());
  return lines
    .filter(line => line.trim())
    .map(line => {
      const cells = line.split(',').map(c => c.trim());
      return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? '']));
    });
}

const yes = (v, fallback = true) => (v ? /^(si|sí|s|yes|y|1|true)$/i.test(v) : fallback);
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const round2 = n => Math.round(n * 100) / 100;
const DAY = { nochebuena: 'nb', navidad: 'nav', ambos: 'both' };
const STATUS = { pendiente: 'pending', comprado: 'bought', casa: 'home', 'en casa': 'home' };

// texts: { comensales, productos, partidas, cuota } with the raw CSV contents.
export function buildSeed(texts) {
  const guestRows = parseCsv(texts.comensales);
  const itemRows = parseCsv(texts.productos);
  const catRows = parseCsv(texts.partidas);
  const quotaRows = parseCsv(texts.cuota);
  const now = Date.now();

  // comensales.csv: nombre,nochebuena,navidad,mayor_18
  const guests = guestRows.filter(r => r.nombre).map((r, n) => ({
    id: `g${n + 1}`,
    name: r.nombre,
    days: [yes(r.nochebuena) && 'nb', yes(r.navidad) && 'nav'].filter(Boolean),
    adult: yes(r.mayor_18),
    createdAt: now,
  }));

  // productos.csv: producto,formato,unidades,precio_unidad,total,partida,dia,estado
  // "total" is optional: fill it only when an offer changes the line total.
  const items = itemRows.filter(r => r.producto).map((r, n) => {
    const units = Math.max(1, Math.round(num(r.unidades) || 1));
    const unitPrice = num(r.precio_unidad);
    const total = num(r.total);
    const auto = unitPrice == null ? null : round2(units * unitPrice);
    const manualPrice = total != null && (auto == null || Math.abs(total - auto) > 0.004);
    const status = STATUS[(r.estado || '').toLowerCase()] || 'pending';
    return {
      id: `p${n + 1}`,
      name: r.producto,
      qty: r.formato,
      units,
      unitPrice,
      manualPrice,
      price: status === 'home' ? null : manualPrice ? total : auto,
      category: r.partida,
      day: DAY[(r.dia || '').toLowerCase()] || 'both',
      status,
      from: '',
      createdAt: now,
    };
  });

  // partidas.csv: partida,presupuesto,nochebuena,navidad
  // "presupuesto" is a global amount for both days; use nochebuena/navidad to split it instead.
  const categories = catRows.filter(r => r.partida).map((r, n) => {
    const nb = num(r.nochebuena) || 0;
    const nav = num(r.navidad) || 0;
    return {
      id: `c${n + 1}`,
      name: r.partida,
      order: n,
      est: nb || nav ? { nb, nav, both: 0 } : { nb: 0, nav: 0, both: num(r.presupuesto) || 0 },
      createdAt: now,
    };
  });

  // cuota.csv: nochebuena,navidad (euros per adult and day)
  const q = quotaRows[0];
  const settings = q ? [{ id: 'main', quota: { nb: num(q.nochebuena) || 0, nav: num(q.navidad) || 0 } }] : [];

  return { guests, items, categories, settings, dishes: [], suggestions: [] };
}
