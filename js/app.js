import { createStore } from './store.js';
import { computeBudget } from './calc.js';
import { EVENT_TITLE, DEFAULT_CATEGORIES } from './config.js';
import { icon } from './icons.js';

// ---------- Constants & helpers ----------

const DAY_LABEL = { nb: 'Nochebuena', nav: 'Navidad', both: 'Ambos días' };
const DAY_OPTIONS = Object.entries(DAY_LABEL).map(([value, label]) => ({ value, label }));
const ATTEND_OPTIONS = [{ value: 'nb', label: 'Nochebuena' }, { value: 'nav', label: 'Navidad' }];
const COURSES = ['Aperitivos y pinchos', 'Entrantes', 'Principal', 'Postres', 'Bebidas', 'Otros'];
const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pendiente de comprar' },
  { value: 'bought', label: 'Comprado' },
  { value: 'home', label: 'Lo tenemos en casa' },
];
const NAV = {
  guest: [['menu', 'utensils', 'Menú'], ['shop', 'cart', 'Compra'], ['ideas', 'bulb', 'Ideas'], ['money', 'wallet', 'Cuentas']],
  org: [['shop', 'cart', 'Compra'], ['money', 'wallet', 'Cuentas'], ['people', 'users', 'Gente'], ['menu', 'utensils', 'Menú'], ['ideas', 'bulb', 'Ideas']],
};

const currency = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const money = n => currency.format(n || 0);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ts = v => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : Date.now());
const byName = (a, b) => a.name.localeCompare(b.name, 'es');
const dayBadge = d => `<span class="badge day day-${esc(d)}"><i></i>${esc(DAY_LABEL[d] || d)}</span>`;
const avatar = name => `<span class="avatar">${esc((name || '?').trim().charAt(0).toUpperCase())}</span>`;

// ---------- State ----------

const app = document.getElementById('app');
const state = {
  role: localStorage.getItem('role'), // 'guest' | 'org' | null
  guestId: localStorage.getItem('guestId'), // guest doc id, 'anon' or null
  screen: null, // 'password' while logging in
  pwError: '',
  isOrg: false,
  authReady: false,
  view: null,
  shopTab: 'pending',
  dayFilter: 'all',
  moneyTab: 'cuadre',
  collapsed: new Set(JSON.parse(localStorage.getItem('collapsedGroups') || '[]')),
  data: { guests: [], items: [], categories: [], dishes: [], suggestions: [], settings: [] },
};
let store;
let unsubs = [];

const currentGuest = () => state.data.guests.find(g => g.id === state.guestId);
const sortedGuests = () => [...state.data.guests].sort(byName);
const categoryNames = () =>
  [...state.data.categories].sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || byName(a, b)).map(c => c.name);

function persist(key, value) {
  state[key] = value;
  value ? localStorage.setItem(key, value) : localStorage.removeItem(key);
}

// ---------- Init ----------

async function init() {
  try {
    store = await createStore();
  } catch (err) {
    app.innerHTML = `<p class="loading">No se pudo conectar: ${esc(err.message)}</p>`;
    return;
  }
  store.pendingImport?.().then(data => { state.importData = data; render(); });
  // signedIn is false only in Firebase before entering a password: nothing is readable then.
  store.onAuth((isOrg, signedIn = true) => {
    state.isOrg = isOrg;
    state.signedIn = signedIn;
    state.authReady = true;
    if (state.role === 'org' && !isOrg) persist('role', null);
    unsubs.forEach(unsub => unsub());
    unsubs = [];
    if (!signedIn) {
      for (const col of Object.keys(state.data)) state.data[col] = [];
    } else {
      for (const col of ['guests', 'items', 'categories', 'suggestions', 'settings']) {
        unsubs.push(store.subscribe(col, docs => { state.data[col] = docs; render(); }));
      }
      // Guests may only read confirmed dishes (enforced by Firestore rules).
      unsubs.push(store.subscribe('dishes', docs => { state.data.dishes = docs; render(); }, { onlyConfirmed: !isOrg }));
    }
    render();
  });
}

// ---------- Rendering ----------

function render() {
  // The main view scrolls inside .content (app shell); keep its position and
  // the horizontal scroll of carousels across re-renders.
  const y = app.querySelector('.content')?.scrollTop || 0;
  const kept = Object.fromEntries([...app.querySelectorAll('[data-keep-scroll]')].map(el => [el.dataset.keepScroll, el.scrollLeft]));
  app.innerHTML = screen();
  for (const el of app.querySelectorAll('[data-keep-scroll]')) el.scrollLeft = kept[el.dataset.keepScroll] || 0;
  const content = app.querySelector('.content');
  if (content) content.scrollTop = y;
}

function screen() {
  if (!state.authReady) return '<p class="loading">Cargando…</p>';
  if (state.role === 'org' && state.isOrg) return main('org');
  if (state.role === 'guest') {
    if (!state.signedIn) return passwordScreen('guest');
    return state.guestId ? main('guest') : pickGuestScreen();
  }
  if (state.screen === 'password') return passwordScreen('org');
  return welcomeScreen();
}

function welcomeScreen() {
  return `<main class="welcome">
    <div class="logo">${icon('star')}</div>
    <h1>${esc(EVENT_TITLE)}</h1>
    <p class="muted">Nochebuena y Navidad en familia: menú, compra y cuentas.</p>
    <div class="stack">
      <button class="btn big primary" data-action="as-guest">Soy comensal</button>
      <button class="btn big" data-action="as-org">Soy organizador</button>
    </div>
    ${store.demo ? `<p class="demo-note">Modo demo: los datos se guardan solo en este navegador. Contraseña de organizador: <b>demo</b></p>
      <button class="btn ghost small" data-action="reset-demo">Borrar datos y recargar desde los CSV</button>` : ''}
  </main>`;
}

function passwordScreen(kind) {
  const org = kind === 'org';
  return `<main class="welcome">
    <div class="logo soft">${icon('lock')}</div>
    <h1>${org ? 'Organización' : 'Comensales'}</h1>
    <p class="muted">${org ? 'Introduce la contraseña para gestionar la cena.' : 'Introduce la contraseña que te han pasado los organizadores.'}</p>
    <form id="login" class="stack" data-kind="${kind}">
      <div class="pw-field">
        <input type="password" name="pw" placeholder="Contraseña" autocomplete="current-password" required autofocus>
        <button type="button" class="pw-toggle" data-action="toggle-pw" aria-label="Mostrar contraseña">${icon('eye')}</button>
      </div>
      ${state.pwError ? `<p class="error">${esc(state.pwError)}</p>` : ''}
      <button class="btn big primary">Entrar</button>
      <button type="button" class="btn ghost" data-action="back">Volver</button>
    </form>
  </main>`;
}

function pickGuestScreen() {
  const guests = sortedGuests();
  return `<main class="welcome">
    <h1>¿Quién eres?</h1>
    <p class="muted">Elige tu nombre para ver tu parte y votar ideas.</p>
    <ul class="list picker">
      ${guests.map(g => `<li class="row" data-action="pick-guest" data-id="${esc(g.id)}">${avatar(g.name)}<div class="row-main"><div class="row-title">${esc(g.name)}</div></div>${icon('chevron', 'muted')}</li>`).join('')
        || '<li class="row muted">Todavía no hay comensales apuntados.</li>'}
      <li class="row" data-action="pick-guest" data-id="anon"><span class="avatar soft">${icon('eye')}</span><div class="row-main"><div class="row-title">Solo quiero mirar</div></div>${icon('chevron', 'muted')}</li>
    </ul>
    <button class="btn ghost" data-action="back">Volver</button>
  </main>`;
}

function main(role) {
  const tabs = NAV[role];
  if (!tabs.some(([id]) => id === state.view)) state.view = tabs[0][0];
  const org = role === 'org';
  const who = org ? 'Organización' : currentGuest()?.name ?? 'Invitado';
  const views = { shop: shopView, money: moneyView, people: peopleView, menu: menuView, ideas: ideasView };
  return `<div class="shell">
    <header class="top">
      <div class="brand">${icon('star')}<h1>${esc(EVENT_TITLE)}</h1></div>
      <button class="who" data-action="logout" aria-label="Salir">${avatar(who)}<span>${esc(who)}</span>${icon('logout')}</button>
    </header>
    ${store.demo ? '<div class="demo-bar">Modo demo · datos solo en este navegador</div>' : ''}
    <main class="content">${views[state.view](org)}</main>
    <nav class="tabs">${tabs.map(([id, ico, label]) =>
      `<button class="tab ${state.view === id ? 'on' : ''}" data-action="nav" data-id="${id}">${icon(ico)}<span>${label}</span></button>`).join('')}
    </nav>
  </div>`;
}

const fab = (action, label) => `<button class="fab" data-action="${action}">${icon('plus')}${esc(label)}</button>`;
const empty = text => `<p class="empty">${text}</p>`;

// ----- Shopping list -----

function groupByCategory(items) {
  const order = categoryNames();
  const rank = name => { const i = order.indexOf(name); return i < 0 ? 999 : i; };
  const groups = new Map();
  for (const i of items) {
    const key = i.category || 'Sin partida';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, 'es'));
}

function localDataBanner() {
  if (store.mode === 'firebase') return firebaseImportBanner();
  if (store.mode !== 'api' || !store.localDemoData()) return '';
  return `<div class="card warn import-card">${icon('alert')}<div>
      <p><b>Este navegador tiene datos de la demo local.</b> ¿Los subes al servidor? Sustituirán a los que hay ahora en el servidor.</p>
      <div class="row-actions">
        <button class="btn small primary" data-action="import-local">Subir al servidor</button>
        <button class="btn small" data-action="discard-local">Descartar</button>
      </div>
    </div></div>`;
}

function shopView(org) {
  // Day filters only make sense when the current tab has single-day items.
  const inTab = i => (state.shopTab === 'pending') === (i.status === 'pending');
  const canFilter = state.data.items.some(i => inTab(i) && (i.day === 'nb' || i.day === 'nav'));
  if (!canFilter) state.dayFilter = 'all';
  const items = state.data.items.filter(i => state.dayFilter === 'all' || i.day === state.dayFilter || i.day === 'both');
  const pending = items.filter(i => i.status === 'pending');
  const have = items.filter(i => i.status !== 'pending');
  const list = state.shopTab === 'pending' ? pending : have;

  const segmented = `<div class="segmented">${[['pending', `Por comprar (${pending.length})`], ['have', `Ya tenemos (${have.length})`]]
    .map(([k, l]) => `<button class="${state.shopTab === k ? 'on' : ''}" data-action="shop-tab" data-id="${k}">${l}</button>`).join('')}</div>`;
  const pendingTotal = pending.reduce((acc, i) => acc + (Number(i.price) || 0), 0);
  const sum = state.shopTab === 'pending' && pendingTotal > 0 ? `<span class="chips-sum">≈ ${money(pendingTotal)}</span>` : '';
  const dayChips = canFilter ? [['all', 'Todos'], ['nb', 'Nochebuena'], ['nav', 'Navidad']]
    .map(([k, l]) => `<button class="chip ${state.dayFilter === k ? 'on' : ''}" data-action="day-filter" data-id="${k}">${l}</button>`).join('') : '';
  const chips = dayChips || sum ? `<div class="chips compact">${dayChips}${sum}</div>` : '';
  const groups = groupByCategory(list).map(([cat, its]) => {
    const key = `${state.shopTab}:${cat}`;
    const open = !state.collapsed.has(key);
    const subtotal = its.reduce((acc, i) => acc + (i.status === 'home' ? 0 : Number(i.price) || 0), 0);
    return `<section class="cgroup">
      <button class="cgroup-head" data-action="toggle-group" data-id="${esc(key)}" aria-expanded="${open}">
        <span class="cgroup-name">${esc(cat)}</span>
        <span class="cgroup-sum">${its.length} · ${money(subtotal)}</span>
        ${icon('chevron', open ? 'open' : '')}
      </button>
      ${open ? `<ul class="clist">${its.sort(byName).map(i => itemRow(i, org)).join('')}</ul>` : ''}
    </section>`;
  }).join('');

  return `${org ? localDataBanner() : ''}${segmented}${chips}
    ${groups || empty(state.shopTab === 'pending' ? '¡Nada pendiente! Todo está comprado.' : 'Todavía no hay nada comprado.')}
    ${org ? fab('add-item', 'Añadir') : `<p class="hint">¿Echas algo en falta? <button class="link" data-action="nav" data-id="ideas">Sugiérelo en Ideas</button></p>`}`;
}

// Units and prices: price is the line total; it equals units x unitPrice
// unless the organizer typed it by hand (manualPrice), e.g. for offers.
const round2 = n => Math.round(n * 100) / 100;
const itemUnits = i => Math.max(1, Number(i.units) || 1);
const autoPrice = (units, unitPrice) => (unitPrice == null ? null : round2(units * unitPrice));

const dayTag = d => (d === 'nb' ? '<span class="daytag nb">NB</span>' : d === 'nav' ? '<span class="daytag nav">NAV</span>' : '');

function itemRow(i, org) {
  const id = esc(i.id);
  const units = itemUnits(i);
  const done = i.status !== 'pending';
  const price = i.status === 'home' ? ''
    : i.price != null ? `${money(i.price)}${i.manualPrice ? '<sup title="Precio ajustado">*</sup>' : ''}` : '<span class="muted">—</span>';
  const stepper = org
    ? `<div class="mini-stepper">
        <button data-action="unit-minus" data-id="${id}" ${units <= 1 ? 'disabled' : ''} aria-label="Quitar una unidad">−</button>
        <span>${units}</span>
        <button data-action="unit-plus" data-id="${id}" aria-label="Añadir una unidad">+</button>
      </div>`
    : units > 1 ? `<span class="crow-units">×${units}</span>` : '';
  const check = org
    ? `<button class="check-btn ${done ? 'on' : ''} ${i.status === 'home' ? 'home' : ''}" data-action="toggle-bought" data-id="${id}"
        aria-label="${done ? 'Volver a pendiente' : 'Marcar comprado'}">${i.status === 'home' ? icon('house') : icon('check')}</button>`
    : '';
  // Guests (read-only): a single line with name, format, day, units and price.
  if (!org) {
    return `<li class="crow readonly ${done ? 'done' : ''}">
      <span class="crow-line"><span class="crow-name">${esc(i.name)}</span>${i.qty ? `<span class="crow-qty">${esc(i.qty)}</span>` : ''}${dayTag(i.day)}</span>
      ${stepper}
      <span class="crow-price">${price}</span>
    </li>`;
  }
  // Organizer: two short lines (name + price, then format/day + units); check on the left.
  const edit = org ? `data-action="edit-item" data-id="${id}"` : '';
  return `<li class="crow ${done ? 'done' : ''} ${org ? '' : 'readonly'}">
    <span class="crow-name" ${edit}>${esc(i.name)}</span>
    <span class="crow-price">${price}</span>
    <span class="crow-meta" ${edit}>${dayTag(i.day)}${i.qty ? `<span class="crow-qty">${esc(i.qty)}</span>` : ''}</span>
    ${stepper}
    ${check}
  </li>`;
}

function changeUnits(id, delta) {
  const i = find('items', id);
  const units = itemUnits(i) + delta;
  if (units < 1) return;
  let price = i.price;
  if (i.status !== 'home' && i.unitPrice != null) {
    // A hand-typed total keeps its discount; each extra unit adds the unit price.
    price = i.manualPrice && price != null ? round2(price + delta * i.unitPrice) : autoPrice(units, i.unitPrice);
  }
  return store.update('items', id, { units, price });
}

// ----- Money -----

const signed = n => `${n > 0 ? '+' : ''}${money(n)}`;
const balanceText = diff => Math.abs(diff) < 0.005
  ? '<span class="ok-text">Cuadra</span>'
  : diff > 0 ? `<span class="ok-text">Sobran ${money(diff)}</span>` : `<span class="bad-text">Faltan ${money(-diff)}</span>`;
const settings = () => state.data.settings.find(s => s.id === 'main') || {};
const budget = () => computeBudget({ ...state.data, quota: settings().quota });

function moneyView(org) {
  const tabs = [['cuadre', 'Cuadre'], ['partidas', 'Partidas'], ['personas', 'Personas']];
  const b = budget();
  const views = { cuadre: cuadreView, partidas: partidasView, personas: personasView };
  return `<div class="segmented">${tabs.map(([k, l]) =>
      `<button class="${state.moneyTab === k ? 'on' : ''}" data-action="money-tab" data-id="${k}">${l}</button>`).join('')}</div>
    ${b.orphan.length ? `<div class="card warn">${icon('alert')}<p>Hay importes en <b>${b.orphan.map(d => DAY_LABEL[d]).join(' y ')}</b> pero ningún adulto apuntado ese día: nadie los pagaría.</p></div>` : ''}
    ${views[state.moneyTab](b, org)}
    ${!org ? '' : state.moneyTab === 'personas' ? fab('add-guest', 'Comensal') : fab('add-cat', 'Partida')}`;
}

function myQuotaCard(b) {
  const me = currentGuest();
  if (!me) return '';
  if (me.adult === false) {
    return `<div class="card highlight minor">${icon('gift')}<p><b>Eres menor: tú no pagas.</b><br><span class="muted">Disfruta de la cena.</span></p></div>`;
  }
  const days = (me.days || []).map(d => DAY_LABEL[d]).join(' y ');
  return `<div class="card highlight">
    <p class="label">Tu cuota</p>
    <p class="big-num">${b.hasQuota ? money(b.shareOf(me, 'quota')) : '—'}</p>
    <p class="muted">${b.hasQuota ? `Por venir ${days || 'ningún día'}. Se paga al final, cuando cerremos las cuentas.` : 'La organización aún no ha fijado la cuota.'}</p>
  </div>`;
}

// Top-down budget: quota x adults = pot; the pot is split into budget lines.
function potRows(p) {
  const unassigned = p.collected - p.budget;
  const remaining = p.collected - p.spent - p.listed;
  return `<dl class="kv">
      <dt>Bote (${money(p.quota)} × ${p.adults} adultos)</dt><dd>${money(p.collected)}</dd>
      <dt>Repartido en partidas</dt><dd>${money(p.budget)}</dd>
      <dt>Sin repartir</dt><dd>${unassigned < -0.005 ? `<span class="bad-text">${money(unassigned)}</span>` : money(unassigned)}</dd>
      <dt>Comprado</dt><dd>${money(p.spent)}</dd>
      <dt>En la lista de la compra</dt><dd>${money(p.listed)}</dd>
      <dt class="strong">Queda</dt><dd class="strong ${remaining < -0.005 ? 'bad-text' : 'ok-text'}">${money(remaining)}</dd>
    </dl>
    ${progress(p.spent, p.listed, p.collected, 'del bote')}
    ${unassigned < -0.005 ? `<p class="small bad-text">Has repartido ${money(-unassigned)} más de lo que hay en el bote.</p>` : ''}`;
}

function cuadreView(b, org) {
  if (!b.hasQuota) {
    return `${org ? '' : myQuotaCard(b)}
      <div class="card start">
        <h3 class="card-title">Empieza por la cuota</h3>
        <p class="muted">Decide cuánto pone cada adulto por día (por ejemplo, 15 €). Con eso sale el bote de cada día, que luego repartes en partidas.</p>
        ${org ? '<button class="btn big primary" data-action="edit-quota">Fijar cuota por día</button>' : ''}
      </div>`;
  }
  const dayCard = d => {
    const p = b.perDay[d];
    return `<div class="card day-card">
      <div class="day-card-head"><h3>${dayBadge(d)}</h3><span class="muted small">${money(p.quota)} por adulto</span></div>
      ${potRows(p)}
    </div>`;
  };
  const t = { ...b.total, quota: 0, adults: 0 };
  const unassigned = t.collected - t.budget;
  const remaining = t.collected - t.spent - t.listed;
  return `${org ? '' : myQuotaCard(b)}
    <div class="card highlight">
      <p class="label">Queda en el bote</p>
      <p class="big-num ${remaining < -0.005 ? 'bad-text' : ''}">${money(remaining)}</p>
      <p class="muted">de ${money(t.collected)} · sin repartir ${money(unassigned)}</p>
      ${progress(t.spent, t.listed, t.collected, 'del bote')}
    </div>
    ${dayCard('nb')}
    ${dayCard('nav')}
    ${org ? '<button class="btn big" data-action="edit-quota">Cambiar cuota por día</button>' : ''}
    <p class="muted small">Cada adulto pone la cuota de cada día al que viene. Lo de las partidas globales y lo comprado para ambos días se reparte entre los dos días según los adultos de cada uno.</p>`;
}

// Two-segment bar: bought (dark) + pending items with a price (light).
function progress(spent, listed, est, of = '') {
  const pct = v => (est > 0 ? Math.min(100, (v / est) * 100) : v > 0 ? 100 : 0);
  const used = spent + listed;
  const over = used > est + 0.005;
  const spentPct = pct(spent);
  const listedPct = Math.min(100 - spentPct, pct(listed));
  return `<div class="progress ${over ? 'over' : ''}"><span style="width:${spentPct.toFixed(1)}%"></span><span class="listed" style="width:${listedPct.toFixed(1)}%"></span></div>
    <p class="small ${over ? 'bad-text' : 'muted'}">Comprado ${money(spent)} · En la lista ${money(listed)} · ${over ? `<b>Te pasas ${money(used - est)}</b>` : `<b class="ink">Quedan ${money(est - used)}</b>${of ? ` ${of}` : ''}`}</p>`;
}

// Palette for budget jars: [fill, stroke].
const JAR_COLORS = [
  ['#a5d8ff', '#1971c2'], ['#ffec99', '#e67700'], ['#b2f2bb', '#2f9e44'], ['#ffc9c9', '#e03131'],
  ['#d0bfff', '#7048e8'], ['#96f2d7', '#0c8599'], ['#ffd8a8', '#e8590c'], ['#fcc2d7', '#c2255c'],
];
const JAR_STEP = 5;
const JAR_MIN = 132;
const JAR_RANGE = 120;

function potHeader(b) {
  if (!b.hasQuota) return `<div class="card warn">${icon('alert')}<p>Fija primero la cuota por día en «Cuadre» para saber cuánto bote hay que repartir.</p></div>`;
  const { nb, nav } = b.quota;
  const quotaText = nb === nav ? `${money(nb)} por persona y día` : `${money(nb)} Nochebuena · ${money(nav)} Navidad`;
  const unassigned = b.total.collected - b.total.budget;
  const over = unassigned < -0.005;
  return `<div class="card pot-card ${over ? 'over' : ''}">
      <p class="pot-quota">${quotaText}</p>
      <p class="pot-total">${money(b.total.collected)} <span>de bote</span></p>
      <p class="pot-free">${over ? `Te pasas ${money(-unassigned)}` : `Sin repartir: <b>${money(unassigned)}</b>`}</p>
    </div>`;
}

function jar(l, i, max, org) {
  const [fill, stroke] = JAR_COLORS[i % JAR_COLORS.length];
  const height = Math.round(JAR_MIN + (max > 0 ? (l.estTotal / max) * JAR_RANGE : 0));
  const pct = v => (l.estTotal > 0 ? Math.min(100, (v / l.estTotal) * 100) : v > 0 ? 100 : 0);
  const spentPct = pct(l.spentTotal);
  const listedPct = Math.min(100 - spentPct, pct(l.listedTotal));
  const over = l.spentTotal + l.listedTotal > l.estTotal + 0.005;
  const id = l.cat ? esc(l.cat.id) : '';
  const left = l.estTotal - l.spentTotal - l.listedTotal;
  return `<div class="jar-col" style="--fill:${fill};--stroke:${stroke}">
    <div class="jar-area">
      <div class="jar ${over ? 'over' : ''}" style="height:${height}px" ${org && l.cat ? `data-action="edit-cat" data-id="${id}"` : ''}>
        <div class="jar-fills">
          <div class="jar-spent" style="height:${spentPct.toFixed(1)}%"></div>
          <div class="jar-listed" style="bottom:${spentPct.toFixed(1)}%;height:${listedPct.toFixed(1)}%"></div>
        </div>
        <div class="jar-content">
          ${org && l.cat ? `<button class="jar-btn" data-action="jar-plus" data-id="${id}" aria-label="Sumar ${JAR_STEP} €">${icon('plus')}</button>` : ''}
          <b class="jar-amount">${money(l.estTotal).replace(',00', '')}</b>
          ${org && l.cat ? `<button class="jar-btn" data-action="jar-minus" data-id="${id}" aria-label="Restar ${JAR_STEP} €"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg></button>` : ''}
        </div>
      </div>
    </div>
    <div class="jar-name">${esc(l.name)}</div>
    <div class="jar-sub ${over ? 'bad-text' : ''}">${over ? `+${money(-left)}` : `queda ${money(left)}`}</div>
  </div>`;
}

function partidasView(b, org) {
  const order = categoryNames();
  const rank = n => { const i = order.indexOf(n); return i < 0 ? 999 : i; };
  const lines = [...b.lines].sort((x, y) => rank(x.name) - rank(y.name));
  const max = Math.max(0, ...lines.map(l => l.estTotal));
  const jars = lines.map((l, i) => jar(l, i, max, org)).join('');
  const addJar = org ? `<div class="jar-col"><div class="jar-area">
      <button class="jar jar-new" style="height:${JAR_MIN}px" data-action="add-cat" aria-label="Nueva partida">${icon('plus')}</button>
    </div><div class="jar-name muted">Nueva</div><div class="jar-sub">&nbsp;</div></div>` : '';

  const details = lines.map(l => `
    <li class="row partida" ${org && l.cat ? `data-action="edit-cat" data-id="${esc(l.cat.id)}"` : ''}>
      <div class="row-main">
        <div class="partida-head"><div class="row-title">${esc(l.name)}</div><b>${money(l.estTotal)}</b></div>
        <div class="row-meta">${l.cat ? (l.split ? 'Dividida por día' : 'Global') : 'Sin presupuesto'} · Nochebuena ${money(l.estDay.nb)} · Navidad ${money(l.estDay.nav)}</div>
        ${progress(l.spentTotal, l.listedTotal, l.estTotal)}
      </div>
    </li>`).join('');

  return `${potHeader(b)}
    <div class="jars" data-keep-scroll="jars">${jars}${addJar}</div>
    <p class="legend center"><span class="sw spent"></span>Comprado <span class="sw listed"></span>En la lista</p>
    ${org ? `<p class="muted small center">Usa + y − para mover ${JAR_STEP} € entre partidas. Toca un bote para ajustar el importe exacto o repartirlo por día.</p>` : ''}
    ${org && !state.data.categories.length ? '<p class="center"><button class="btn" data-action="seed-cats">Crear partidas por defecto</button></p>' : ''}
    ${lines.length ? `<section class="group"><h3>Detalle</h3><ul class="list">${details}</ul></section>` : ''}`;
}

// +/- on a jar: change its total by one step, keeping its per-day proportions.
function adjustCategory(id, direction) {
  const c = find('categories', id);
  const est = { nb: 0, nav: 0, both: 0, ...c.est };
  const total = est.nb + est.nav + est.both;
  const next = Math.max(0, direction > 0
    ? Math.floor(total / JAR_STEP + 1e-9) * JAR_STEP + JAR_STEP
    : Math.ceil(total / JAR_STEP - 1e-9) * JAR_STEP - JAR_STEP);
  const round = n => Math.round(n * 100) / 100;
  const scale = total > 0 ? next / total : 0;
  const nextEst = total > 0 && est.both !== total
    ? { nb: round(est.nb * scale), nav: round(est.nav * scale), both: round(est.both * scale) }
    : { nb: 0, nav: 0, both: next };
  return store.update('categories', id, { est: nextEst });
}

function personasView(b) {
  const guests = sortedGuests();
  const kind = 'quota';
  const groups = [
    ['Vienen los dos días', g => g.days?.includes('nb') && g.days?.includes('nav')],
    ['Solo Nochebuena', g => g.days?.includes('nb') && !g.days?.includes('nav')],
    ['Solo Navidad', g => !g.days?.includes('nb') && g.days?.includes('nav')],
  ];
  const adults = guests.filter(g => g.adult !== false);
  const minors = guests.filter(g => g.adult === false);
  const sections = groups.map(([title, test]) => {
    const list = adults.filter(test);
    if (!list.length) return '';
    const each = b.shareOf(list[0], kind);
    return `<li class="row group-row">
      <div class="row-main">
        <div class="partida-head"><div class="row-title">${title} · ${list.length}</div><b>${money(each)} c/u</b></div>
        <div class="row-meta">${list.map(g => esc(g.name)).join(', ')}</div>
        <p class="small muted gasto">Aportan ${money(each * list.length)} al bote</p>
      </div>
    </li>`;
  }).join('');
  return `<ul class="list">${sections || '<li class="row muted">Aún no hay adultos apuntados.</li>'}
    ${minors.length ? `<li class="row group-row"><div class="row-main"><div class="partida-head"><div class="row-title">Menores · ${minors.length}</div><span class="muted">no pagan</span></div>
      <div class="row-meta">${minors.map(g => esc(g.name)).join(', ')}</div></div></li>` : ''}</ul>
    <p class="muted small">${b.hasQuota ? 'Importes según la cuota por día.' : 'Aún no hay cuota fijada.'}</p>`;
}

// ----- People -----

function peopleView() {
  const guests = sortedGuests();
  const count = (d, adult) => guests.filter(g => g.days?.includes(d) && (g.adult !== false) === adult).length;
  return `<div class="stats">
      ${['nb', 'nav'].map(d => `<div class="stat"><span class="label">${DAY_LABEL[d]}</span><b>${count(d, true) + count(d, false)}</b><span class="muted small">${count(d, true)} adultos · ${count(d, false)} menores</span></div>`).join('')}
    </div>
    <ul class="list">${guests.map(g => `<li class="row">${avatar(g.name)}
      <div class="row-main" data-action="edit-guest" data-id="${esc(g.id)}">
        <div class="row-title">${esc(g.name)}${g.adult === false ? ' <span class="badge">menor</span>' : ''}</div>
        <div class="row-meta">${(g.days || []).map(dayBadge).join(' ') || '<span class="muted">sin días</span>'}</div>
      </div></li>`).join('') || '<li class="row muted">Añade a los comensales con el botón «Comensal».</li>'}</ul>
    ${fab('add-guest', 'Comensal')}`;
}

// ----- Menu -----

function dishRow(d, org) {
  return `<li class="row">
    <div class="row-main" ${org ? `data-action="edit-dish" data-id="${esc(d.id)}"` : ''}>
      <div class="row-title">${esc(d.name)}</div>
      <div class="row-meta">${org ? `${esc(d.course)}${d.day === 'both' ? ' · Ambos días' : ''} · ${d.confirmed ? '<span class="badge ok">Público</span>' : '<span class="badge idea">Idea</span>'}` : ''}${d.notes ? ` <span class="muted">${esc(d.notes)}</span>` : ''}</div>
    </div>
    ${org ? `<button class="btn small" data-action="toggle-dish" data-id="${esc(d.id)}">${d.confirmed ? 'Ocultar' : 'Publicar'}</button>` : ''}
  </li>`;
}

function menuView(org) {
  const dishes = [...state.data.dishes].sort(byName);
  if (org) {
    return `<p class="muted small">Apunta ideas de platos. Cuando estén decididos, publícalos y los verán todos.</p>
      ${['nb', 'nav'].map(day => {
        const list = dishes.filter(d => d.day === day || d.day === 'both')
          .sort((a, b) => COURSES.indexOf(a.course) - COURSES.indexOf(b.course));
        return `<section class="group"><h3>${DAY_LABEL[day]}</h3>
          <ul class="list">${list.map(d => dishRow(d, true)).join('') || '<li class="row muted">Nada todavía</li>'}</ul></section>`;
      }).join('')}
      ${fab('add-dish', 'Plato')}`;
  }
  const published = dishes.filter(d => d.confirmed);
  return ['nb', 'nav'].map(day => {
    const ofDay = published.filter(d => d.day === day || d.day === 'both');
    const courses = COURSES.map(course => {
      const list = ofDay.filter(d => (d.course || 'Otros') === course);
      return list.length ? `<h4>${course}</h4><ul class="list menu">${list.map(d => dishRow(d, false)).join('')}</ul>` : '';
    }).join('');
    return `<section class="group menu-day"><h3>${DAY_LABEL[day]}</h3>${courses || empty('El menú aún se está cocinando.')}</section>`;
  }).join('');
}

// ----- Suggestions -----

function ideasView(org) {
  const rank = { open: 0, accepted: 1, rejected: 2 };
  const list = [...state.data.suggestions].sort((a, b) =>
    rank[a.status] - rank[b.status] || (b.votes?.length || 0) - (a.votes?.length || 0) || ts(b.createdAt) - ts(a.createdAt));
  const canVote = !org && state.guestId && state.guestId !== 'anon';
  const statusBadge = { accepted: '<span class="badge ok">Añadida a la compra</span>', rejected: '<span class="badge no">Descartada</span>', open: '' };

  const rows = list.map(s => {
    const votes = s.votes || [];
    const voted = canVote && votes.includes(state.guestId);
    const id = esc(s.id);
    const vote = canVote && s.status === 'open'
      ? `<button class="vote ${voted ? 'on' : ''}" data-action="vote" data-id="${id}" aria-pressed="${voted}">${icon('heart')}${votes.length}</button>`
      : `<span class="vote static">${icon('heart')}${votes.length}</span>`;
    const actions = org ? `<div class="row-actions">
        ${s.status === 'open'
          ? `<button class="btn small primary" data-action="accept-idea" data-id="${id}">A la compra</button>
             <button class="btn small" data-action="reject-idea" data-id="${id}">Descartar</button>`
          : `<button class="btn small" data-action="reopen-idea" data-id="${id}">Reabrir</button>`}
        <button class="btn small ghost" data-action="delete-idea" data-id="${id}">Borrar</button>
      </div>` : '';
    return `<li class="row idea ${s.status !== 'open' ? 'closed' : ''}">
      <div class="row-main">
        <div class="row-title">${esc(s.text)}</div>
        <div class="row-meta muted">${esc(s.author || 'Anónimo')} ${statusBadge[s.status] || ''}</div>
        ${actions}
      </div>
      ${vote}
    </li>`;
  }).join('');

  return `<p class="muted small">¿Falta algo? Sugiere qué comprar y vota las ideas de los demás. ${!org && !canVote ? 'Elige tu nombre (Salir → Soy comensal) para poder votar.' : ''}</p>
    <ul class="list">${rows || '<li class="row muted">Aún no hay sugerencias.</li>'}</ul>
    ${fab('add-idea', 'Sugerir')}`;
}

// ---------- Forms (bottom sheet) ----------

const sheet = document.getElementById('sheet');
const sheetForm = document.getElementById('sheet-form');
let sheetCtx = null;

function fieldHtml(f, v) {
  if (f.showIf) {
    const [dep, val] = f.showIf;
    return `<div data-show-if="${esc(dep)}=${esc(val)}">${fieldHtml({ ...f, showIf: null }, v)}</div>`;
  }
  const name = esc(f.name);
  const label = esc(f.label);
  const attrs = `name="${name}" ${f.required ? 'required' : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} ${f.maxlength ? `maxlength="${f.maxlength}"` : ''}`;
  switch (f.type) {
    case 'select':
      return `<label class="field"><span>${label}</span><select ${attrs}>${f.options.map(o =>
        `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>`;
    case 'checks':
      return `<fieldset class="field"><legend>${label}</legend><div class="checks">${f.options.map(o =>
        `<label class="check"><input type="checkbox" name="${name}" value="${esc(o.value)}" ${(v || []).includes(o.value) ? 'checked' : ''}> ${esc(o.label)}</label>`).join('')}</div></fieldset>`;
    case 'checkbox':
      return `<label class="check field"><input type="checkbox" name="${name}" ${v ? 'checked' : ''}> ${label}</label>`;
    case 'textarea':
      return `<label class="field"><span>${label}</span><textarea rows="3" ${attrs}>${esc(v)}</textarea></label>`;
    case 'number':
      return `<label class="field"><span>${label}</span><input type="text" inputmode="decimal" ${attrs} value="${v == null ? '' : esc(String(v).replace('.', ','))}"></label>`;
    default:
      return `<label class="field"><span>${label}</span><input type="text" ${attrs} value="${esc(v)}"></label>`;
  }
}

function readFields(fields) {
  const fd = new FormData(sheetForm);
  const out = {};
  for (const f of fields) {
    if (f.type === 'checks') out[f.name] = fd.getAll(f.name);
    else if (f.type === 'checkbox') out[f.name] = fd.has(f.name);
    else if (f.type === 'number') {
      const raw = String(fd.get(f.name) ?? '').replace(',', '.').trim();
      const n = raw === '' ? null : Number(raw);
      if (n !== null && (!Number.isFinite(n) || n < 0)) throw new Error(`«${f.label}» no es un número válido`);
      out[f.name] = n;
    } else out[f.name] = String(fd.get(f.name) ?? '').trim();
  }
  return out;
}

function openForm({ title, intro = '', fields, values = {}, submitLabel = 'Guardar', onSubmit, onDelete }) {
  sheetForm.innerHTML = `<h2>${esc(title)}</h2>${intro ? `<p class="sheet-intro">${intro}</p>` : ''}
    ${fields.map(f => fieldHtml(f, values[f.name])).join('')}
    <div class="sheet-actions">
      ${onDelete ? '<button type="button" class="btn danger" data-sheet="delete">Eliminar</button>' : ''}
      <span class="spacer"></span>
      <button type="button" class="btn ghost" data-sheet="cancel">Cancelar</button>
      <button type="submit" class="btn primary">${esc(submitLabel)}</button>
    </div>`;
  sheetCtx = { fields, onSubmit, onDelete };
  updateConditionalFields();
  sheet.showModal();
  sheetForm.querySelector('input:not([type=checkbox]), textarea')?.focus();
}

function updateConditionalFields() {
  for (const el of sheetForm.querySelectorAll('[data-show-if]')) {
    const [dep, val] = el.dataset.showIf.split('=');
    el.hidden = sheetForm.elements[dep]?.value !== val;
  }
}
sheetForm.addEventListener('change', updateConditionalFields);

sheetForm.addEventListener('submit', async e => {
  e.preventDefault();
  try {
    await sheetCtx.onSubmit(readFields(sheetCtx.fields));
    sheet.close();
  } catch (err) {
    toast(err.message);
  }
});

sheetForm.addEventListener('click', async e => {
  const btn = e.target.closest('[data-sheet]');
  if (!btn) return;
  if (btn.dataset.sheet === 'cancel') return sheet.close();
  if (btn.dataset.sheet === 'delete') {
    if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = '¿Seguro? Toca otra vez'; return; }
    try { await sheetCtx.onDelete(); sheet.close(); } catch (err) { toast(err.message); }
  }
});

sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });

// ----- Specific forms -----

function itemForm(item = {}, { title, onSaved } = {}) {
  const cats = categoryNames();
  if (item.category && !cats.includes(item.category)) cats.push(item.category);
  if (!cats.length) cats.push('Sin partida');
  openForm({
    title: title || (item.id ? 'Editar producto' : 'Nuevo producto'),
    values: { day: 'both', status: 'pending', ...item, units: itemUnits(item), price: item.manualPrice ? item.price : null },
    fields: [
      { name: 'name', label: 'Producto', required: true, placeholder: 'Turrón de chocolate' },
      { name: 'qty', label: 'Formato', placeholder: '230 g, pack 6 × 25 cl…' },
      { name: 'units', label: 'Unidades', type: 'number', placeholder: '1' },
      { name: 'unitPrice', label: 'Precio por unidad (€)', type: 'number', placeholder: '0,00' },
      { name: 'price', label: 'Total a mano (€) · opcional, para ofertas', type: 'number', placeholder: 'Vacío = unidades × precio' },
      { name: 'category', label: 'Partida', type: 'select', options: cats.map(c => ({ value: c, label: c })) },
      { name: 'day', label: 'Para', type: 'select', options: DAY_OPTIONS },
      { name: 'status', label: 'Estado', type: 'select', options: STATUS_OPTIONS },
    ],
    async onSubmit(v) {
      const units = Math.max(1, Math.round(v.units || 1));
      const auto = autoPrice(units, v.unitPrice);
      const manual = v.price != null && (auto == null || Math.abs(v.price - auto) > 0.004);
      const data = {
        ...v,
        units,
        manualPrice: manual,
        price: v.status === 'home' ? null : manual ? v.price : auto,
      };
      if (item.id) await store.update('items', item.id, data);
      else await store.add('items', { ...data, from: item.from || '' });
      await onSaved?.();
    },
    onDelete: item.id ? () => store.remove('items', item.id) : null,
  });
}

function categoryForm(cat = {}) {
  const est = cat.est || {};
  const split = (est.nb || 0) > 0 || (est.nav || 0) > 0;
  // For a global line, prefill the per-day fields with its proportional allocation.
  const line = cat.id ? budget().lines.find(l => l.cat?.id === cat.id) : null;
  const round = n => Math.round(n * 100) / 100;
  openForm({
    title: cat.id ? `Partida: ${cat.name}` : 'Nueva partida',
    intro: unassignedText(cat),
    values: {
      name: cat.name,
      mode: split ? 'split' : 'global',
      total: split ? null : est.both,
      nb: line && line.estTotal ? round(line.estDay.nb) : null,
      nav: line && line.estTotal ? round(line.estDay.nav) : null,
    },
    fields: [
      { name: 'name', label: 'Nombre', required: true, placeholder: 'Bebidas, pinchos…' },
      { name: 'mode', label: 'Presupuesto', type: 'select', options: [
        { value: 'global', label: 'Global para los dos días' },
        { value: 'split', label: 'Dividido por día' },
      ] },
      { name: 'total', label: 'Presupuesto total (€)', type: 'number', placeholder: '0,00', showIf: ['mode', 'global'] },
      { name: 'nb', label: 'Nochebuena (€)', type: 'number', placeholder: '0,00', showIf: ['mode', 'split'] },
      { name: 'nav', label: 'Navidad (€)', type: 'number', placeholder: '0,00', showIf: ['mode', 'split'] },
    ],
    async onSubmit(v) {
      const est = v.mode === 'split'
        ? { nb: v.nb || 0, nav: v.nav || 0, both: 0 }
        : { nb: 0, nav: 0, both: v.total || 0 };
      const data = { name: v.name, est };
      if (!cat.id) return store.add('categories', { ...data, order: state.data.categories.length });
      await store.update('categories', cat.id, data);
      if (v.name !== cat.name) {
        // Keep shopping items linked to the renamed budget line.
        await Promise.all(state.data.items.filter(i => i.category === cat.name)
          .map(i => store.update('items', i.id, { category: v.name })));
      }
    },
    onDelete: cat.id ? () => store.remove('categories', cat.id) : null,
  });
}

// Pot left to assign, not counting the budget line being edited.
function unassignedText(cat) {
  const b = budget();
  if (!b.hasQuota) return 'Aún no hay cuota fijada, así que no hay bote que repartir.';
  const line = b.lines.find(l => l.cat && l.cat.id === cat.id);
  const free = d => b.perDay[d].collected - b.perDay[d].budget + (line ? line.estDay[d] : 0);
  return `Disponible para repartir: <b>${money(free('nb') + free('nav'))}</b> (Nochebuena ${money(free('nb'))} · Navidad ${money(free('nav'))})`;
}

function quotaForm() {
  const b = budget();
  openForm({
    title: 'Cuota por adulto y día',
    values: b.hasQuota ? b.quota : {},
    fields: [
      { name: 'nb', label: `Nochebuena (€) · ${b.attendees.nb} adultos`, type: 'number', placeholder: '15' },
      { name: 'nav', label: `Navidad (€) · ${b.attendees.nav} adultos`, type: 'number', placeholder: '15' },
    ],
    onSubmit: v => store.set('settings', 'main', { quota: { nb: v.nb || 0, nav: v.nav || 0 } }),
  });
}

function dishForm(dish = {}) {
  openForm({
    title: dish.id ? 'Editar plato' : 'Nueva idea de plato',
    values: { day: 'nb', course: 'Principal', confirmed: false, ...dish },
    fields: [
      { name: 'name', label: 'Plato', required: true, placeholder: 'Cordero asado' },
      { name: 'day', label: 'Día', type: 'select', options: DAY_OPTIONS },
      { name: 'course', label: 'Tipo', type: 'select', options: COURSES.map(c => ({ value: c, label: c })) },
      { name: 'notes', label: 'Notas', type: 'textarea', placeholder: 'Ideas, receta, quién lo hace…' },
      { name: 'confirmed', label: 'Visible en el menú público', type: 'checkbox' },
    ],
    onSubmit: v => (dish.id ? store.update('dishes', dish.id, v) : store.add('dishes', v)),
    onDelete: dish.id ? () => store.remove('dishes', dish.id) : null,
  });
}

function guestForm(guest = {}) {
  openForm({
    title: guest.id ? 'Editar comensal' : 'Nuevo comensal',
    values: { adult: true, days: ['nb', 'nav'], ...guest },
    fields: [
      { name: 'name', label: 'Nombre', required: true },
      { name: 'adult', label: 'Mayor de 18 (paga)', type: 'checkbox' },
      { name: 'days', label: 'Viene a', type: 'checks', options: ATTEND_OPTIONS },
    ],
    onSubmit: v => (guest.id ? store.update('guests', guest.id, v) : store.add('guests', v)),
    onDelete: guest.id ? () => store.remove('guests', guest.id) : null,
  });
}

// Shown to the organizer while Firebase is empty and the local server's export exists.
function firebaseImportBanner() {
  const data = state.importData;
  if (!data || state.data.guests.length) return '';
  const count = col => (data[col] || []).length;
  return `<div class="card warn import-card">${icon('alert')}<div>
      <p><b>Firebase está vacío.</b> ¿Subes los datos del servidor local? ${count('guests')} comensales, ${count('items')} productos, ${count('categories')} partidas, ${count('dishes')} platos y ${count('suggestions')} ideas.</p>
      <div class="row-actions"><button class="btn small primary" data-action="import-firebase">Subir a Firebase</button></div>
    </div></div>`;
}

// ---------- Actions ----------

const find = (col, id) => state.data[col].find(x => x.id === id);

const ACTIONS = {
  'import-firebase': async (_, el) => {
    el.disabled = true; el.textContent = 'Subiendo…';
    await store.importData(state.importData);
    state.importData = null;
    toast('Datos subidos a Firebase');
    render();
  },
  'import-local': async (_, el) => {
    if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = '¿Seguro? Toca otra vez'; return; }
    await store.importLocalDemo();
    toast('Datos subidos al servidor');
    render();
  },
  'discard-local': (_, el) => {
    if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = '¿Borrar del navegador? Toca otra vez'; return; }
    store.discardLocalDemo();
    render();
  },
  'reset-demo': (_, el) => {
    if (!el.dataset.armed) { el.dataset.armed = '1'; el.textContent = '¿Seguro? Se perderá lo que hayas metido. Toca otra vez'; return; }
    store.resetDemo();
  },
  'as-guest': () => { state.pwError = ''; persist('role', 'guest'); render(); },
  'as-org': () => { state.screen = 'password'; state.pwError = ''; render(); },
  back: () => { state.screen = null; persist('role', null); persist('guestId', null); render(); },
  'pick-guest': id => { persist('guestId', id); state.view = null; render(); },
  logout: async () => {
    if (state.role === 'org') await store.logout();
    persist('role', null);
    persist('guestId', null);
    state.screen = null;
    state.view = null;
    render();
  },
  nav: id => { state.view = id; render(); app.querySelector('.content')?.scrollTo(0, 0); },
  'shop-tab': id => { state.shopTab = id; render(); },
  'day-filter': id => { state.dayFilter = id; render(); },

  'add-item': () => itemForm({ day: state.dayFilter === 'all' ? 'both' : state.dayFilter }),
  'edit-item': id => itemForm(find('items', id)),
  buy: id => {
    const item = find('items', id);
    openForm({
      title: `Comprado: ${item.name}`,
      submitLabel: 'Marcar comprado',
      values: { price: item.price ?? autoPrice(itemUnits(item), item.unitPrice) },
      fields: [{ name: 'price', label: `Total pagado (€) · ${itemUnits(item)} ud${itemUnits(item) > 1 ? 's' : ''}`, type: 'number', placeholder: '0,00' }],
      onSubmit: v => {
        const auto = autoPrice(itemUnits(item), item.unitPrice);
        const manual = v.price != null && (auto == null || Math.abs(v.price - auto) > 0.004);
        return store.update('items', id, { status: 'bought', price: v.price, manualPrice: manual });
      },
    });
  },
  home: id => store.update('items', id, { status: 'home', price: null }),
  unbuy: id => {
    const i = find('items', id);
    const price = i.price ?? autoPrice(itemUnits(i), i.unitPrice);
    return store.update('items', id, { status: 'pending', price });
  },
  'toggle-group': id => {
    state.collapsed.has(id) ? state.collapsed.delete(id) : state.collapsed.add(id);
    localStorage.setItem('collapsedGroups', JSON.stringify([...state.collapsed]));
    render();
  },
  // One tap: pending -> bought at its current price (asks only if it has none); done -> pending.
  'toggle-bought': id => {
    const i = find('items', id);
    if (i.status !== 'pending') return ACTIONS.unbuy(id);
    const price = i.price ?? autoPrice(itemUnits(i), i.unitPrice);
    if (price == null) return ACTIONS.buy(id);
    return store.update('items', id, { status: 'bought', price });
  },
  'unit-plus': id => changeUnits(id, 1),
  'unit-minus': id => changeUnits(id, -1),

  'money-tab': id => { state.moneyTab = id; render(); },
  'edit-quota': () => quotaForm(),
  'jar-plus': id => adjustCategory(id, 1),
  'jar-minus': id => adjustCategory(id, -1),
  'add-cat': () => categoryForm(),
  'edit-cat': id => categoryForm(find('categories', id)),
  'seed-cats': () => Promise.all(DEFAULT_CATEGORIES.map((name, order) =>
    store.add('categories', { name, order, est: { nb: 0, nav: 0, both: 0 } }))),

  'add-guest': () => guestForm(),
  'edit-guest': id => guestForm(find('guests', id)),

  'add-dish': () => dishForm(),
  'edit-dish': id => dishForm(find('dishes', id)),
  'toggle-dish': id => store.update('dishes', id, { confirmed: !find('dishes', id).confirmed }),

  'add-idea': () => openForm({
    title: 'Sugerir algo',
    submitLabel: 'Enviar',
    fields: [{ name: 'text', label: '¿Qué propones?', type: 'textarea', required: true, maxlength: 300, placeholder: 'Más hielo, turrón de chocolate…' }],
    onSubmit: v => {
      const guest = state.role === 'guest' ? currentGuest() : null;
      return store.add('suggestions', {
        text: v.text,
        author: state.role === 'org' ? 'Organización' : guest?.name || 'Anónimo',
        authorId: guest?.id || null,
        votes: guest ? [guest.id] : [],
        status: 'open',
      });
    },
  }),
  vote: id => {
    const voted = (find('suggestions', id).votes || []).includes(state.guestId);
    return store.vote(id, state.guestId, !voted);
  },
  'accept-idea': id => {
    const s = find('suggestions', id);
    itemForm({ name: s.text, from: s.author }, {
      title: 'Añadir a la compra',
      onSaved: () => store.update('suggestions', id, { status: 'accepted' }),
    });
  },
  'reject-idea': id => store.update('suggestions', id, { status: 'rejected' }),
  'reopen-idea': id => store.update('suggestions', id, { status: 'open' }),
  'delete-idea': id => store.remove('suggestions', id),
  // Show or hide the password without re-rendering (keeps what was typed).
  'toggle-pw': (_, el) => {
    const input = el.parentElement.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    el.innerHTML = icon(show ? 'eye-off' : 'eye');
    el.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
    input.focus();
  },
};

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el || !app.contains(el)) return;
  const fn = ACTIONS[el.dataset.action];
  if (!fn) return;
  try {
    await fn(el.dataset.id, el);
  } catch (err) {
    console.error(err);
    toast(`Error: ${err.message}`);
  }
});

document.addEventListener('submit', async e => {
  if (e.target.id !== 'login') return;
  e.preventDefault();
  try {
    const password = new FormData(e.target).get('pw');
    const org = e.target.dataset.kind === 'org';
    await (org ? store.login(password) : store.loginGuest(password));
    state.screen = null;
    state.pwError = '';
    state.view = null;
    persist('role', org ? 'org' : 'guest');
  } catch {
    state.pwError = 'Contraseña incorrecta';
  }
  render();
});

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

init();
