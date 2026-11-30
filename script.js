'use strict';

/* ---------- Settings ---------- */

const API_URL = 'https://open.er-api.com/v6/latest/USD';
const MAX_AMOUNT = 1e15;
const TABLE_AMOUNTS = [1, 5, 10, 50, 100, 500, 1000];
const POPULAR = ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'AED', 'AUD', 'CAD', 'SGD', 'CHF'];
const OTHERS_SHOWN = 8;

// Indian visitors see 1,00,000. Everyone else sees 100,000.
const LOCALE = /-IN$/i.test(navigator.language) ? 'en-IN' : 'en-US';

// Currencies that browsers have no built-in name for.
const EXTRA_NAMES = {
  CNH: 'Chinese Yuan (offshore)',
  FOK: 'Faroese Króna',
  GGP: 'Guernsey Pound',
  IMP: 'Isle of Man Pound',
  JEP: 'Jersey Pound',
  KID: 'Kiribati Dollar',
  TVD: 'Tuvaluan Dollar',
};

const $ = (id) => document.getElementById(id);

/* ---------- Saved data (the page still works if storage is blocked) ---------- */

const store = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  },
};

/* ---------- State ---------- */

const state = {
  rates: FALLBACK_RATES.rates, // value of 1 USD in each currency
  from: 'USD',
  to: 'INR',
  amount: 100,
  edited: 'from', // the side the visitor typed in; the other side is calculated
  turn: 0,
};

/* ---------- Currency details and number formatting ---------- */

const displayNames = new Intl.DisplayNames(['en'], { type: 'currency' });

function currencyName(code) {
  return EXTRA_NAMES[code] || displayNames.of(code) || code;
}

function currencySymbol(code) {
  return new Intl.NumberFormat('en', {
    style: 'currency', currency: code, currencyDisplay: 'narrowSymbol',
  }).formatToParts(0).find((part) => part.type === 'currency').value;
}

function formatAmount(value, code) {
  // Very small values need significant digits, or they would all round to 0.00.
  if (value > 0 && value < 1) {
    return new Intl.NumberFormat(LOCALE, { maximumSignificantDigits: 4 }).format(value);
  }
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency: code })
    .resolvedOptions().maximumFractionDigits;
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function formatTyped(value) {
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 8 }).format(value);
}

function formatRate(value) {
  return new Intl.NumberFormat(LOCALE, { maximumSignificantDigits: 6 }).format(value);
}

/** Turns typed text into a number. Returns null when it isn't a valid amount. */
function parseAmount(text) {
  let clean = text.replace(/\s/g, '');
  if (clean === '') return 0;

  // A single comma that isn't a thousands separator is a decimal comma: "12,5".
  if (/^\d*,\d*$/.test(clean) && !/^\d+,\d{3}$/.test(clean)) {
    clean = clean.replace(',', '.');
  }
  clean = clean.replace(/,/g, '');

  return /^(\d+\.?\d*|\.\d+)$/.test(clean) ? Number(clean) : null;
}

function convert(value, from, to) {
  return value * (state.rates[to] / state.rates[from]);
}

/* ---------- Drawing the engraving ---------- */

function svgPath(d, className) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  if (className) path.setAttribute('class', className);
  return path;
}

/** One closed wavy ring. Overlapping several of these makes the lace pattern. */
function wavyRing(radius, depth, petals, phase) {
  const steps = 360;
  let d = '';
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const r = radius + depth * Math.sin(petals * angle + phase);
    d += `${i ? 'L' : 'M'}${(r * Math.cos(angle)).toFixed(2)} ${(r * Math.sin(angle)).toFixed(2)}`;
  }
  return `${d}Z`;
}

/** The petal counts come from the currency codes, so each pair has its own pattern. */
function drawRosette() {
  const seed = (code) => [...code].reduce((sum, char, i) => sum + char.charCodeAt(0) * (i + 1), 0);
  const a = seed(state.from);
  const b = seed(state.to);
  const layers = [
    { radius: 88, depth: 16, petals: 10 + ((a + b) % 9), lines: 12 },
    { radius: 66, depth: 12, petals: 7 + ((a * b) % 8), lines: 10 },
    { radius: 47, depth: 7, petals: 9 + (Math.abs(a - b) % 7), lines: 6, className: 'inner' },
  ];

  const paths = layers.flatMap(({ radius, depth, petals, lines, className }) =>
    Array.from({ length: lines }, (_, i) =>
      svgPath(wavyRing(radius, depth, petals, (i / lines) * Math.PI * 2), className)));
  $('rosette').replaceChildren(...paths);
}

function drawBands() {
  document.querySelectorAll('[data-band]').forEach((band) => {
    const lines = 9;
    for (let line = 0; line < lines; line++) {
      const phase = (line / lines) * Math.PI * 2;
      let d = '';
      for (let x = 0; x <= 1200; x += 4) {
        const swell = 10 + 5 * Math.cos((x / 1200) * Math.PI * 8);
        const y = 20 + swell * Math.sin((x / 1200) * Math.PI * 32 + phase);
        d += `${x ? 'L' : 'M'}${x} ${y.toFixed(2)}`;
      }
      band.append(svgPath(d));
    }
  });
}

/* ---------- Updating the page ---------- */

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setField(input, text) {
  input.value = text;
  fitField(input);
}

function fitField(input) {
  input.style.setProperty('--len', Math.max(input.value.length, 4));
}

function showMessage(text) {
  $('message').textContent = text;
  const typedIn = $(`${state.edited}-amount`);
  $('from-amount').removeAttribute('aria-invalid');
  $('to-amount').removeAttribute('aria-invalid');
  if (text) typedIn.setAttribute('aria-invalid', 'true');
}

/** Fills in the side the visitor did not type in, then the list of other currencies. */
function renderAmounts() {
  const { from, to, amount, edited } = state;
  const fromValue = edited === 'from' ? amount : convert(amount, to, from);

  if (edited === 'from') {
    setField($('to-amount'), formatAmount(convert(amount, from, to), to));
  } else {
    setField($('from-amount'), formatAmount(fromValue, from));
  }
  renderOthers(fromValue);
}

function renderOthers(fromValue) {
  const { from, to, rates } = state;
  $('others-title').textContent = `${formatAmount(fromValue, from)} ${from} in other currencies`;

  const codes = POPULAR
    .filter((code) => code !== from && code !== to && rates[code])
    .slice(0, OTHERS_SHOWN);

  $('others').replaceChildren(...codes.map((code) => {
    const button = element('button');
    button.type = 'button';
    button.title = `Convert to ${currencyName(code)}`;
    button.append(
      element('span', 'code', code),
      element('span', 'name', currencyName(code)),
      element('span', 'value', formatAmount(convert(fromValue, from, code), code)),
    );
    button.addEventListener('click', () => {
      // Keep the source amount when only the target currency changes.
      if (state.edited === 'to') {
        state.amount = fromValue;
        state.edited = 'from';
      }
      setCurrency('to', code);
      $('to-currency').focus({ preventScroll: true });
    });
    const item = element('li');
    item.append(button);
    return item;
  }));
}

/** Updates everything that depends on the chosen pair or on the rates. */
function renderPair() {
  const { from, to } = state;

  for (const side of ['from', 'to']) {
    const code = state[side];
    const button = $(`${side}-currency`);
    button.replaceChildren(
      element('span', 'currency-code', code),
      element('span', 'currency-name', currencyName(code)),
    );
    button.title = 'Change currency';
  }

  $('rate-forward').textContent = `1 ${from} = ${formatRate(convert(1, from, to))} ${to}`;
  $('rate-reverse').textContent = `1 ${to} = ${formatRate(convert(1, to, from))} ${from}`;

  $('table-title').textContent = `Common amounts, ${from} to ${to}`;
  $('table-from').textContent = from;
  $('table-to').textContent = to;
  $('table-body').replaceChildren(...TABLE_AMOUNTS.map((value) => {
    const row = element('tr');
    const head = element('th', '', formatAmount(value, from));
    head.scope = 'row';
    row.append(head, element('td', '', formatAmount(convert(value, from, to), to)));
    return row;
  }));

  drawRosette();
  renderAmounts();
}

/* ---------- Actions ---------- */

function handleInput(side) {
  const input = $(`${side}-amount`);
  const value = parseAmount(input.value);
  state.edited = side;
  fitField(input);

  const isValid = value !== null && value <= MAX_AMOUNT;
  if (isValid) {
    showMessage('');
    state.amount = value;
    renderAmounts();
    return;
  }

  showMessage(value === null
    ? 'Enter a positive amount using numbers only, such as 1250.50.'
    : 'That amount is too large. Enter a smaller one.');
  // Don't leave an old result next to an amount that can't be converted.
  setField($(side === 'from' ? 'to-amount' : 'from-amount'), '');
}

/** Tidies up the typed amount, or restores the last valid one. */
function commitInput(side) {
  if (state.edited !== side) return;
  setField($(`${side}-amount`), formatTyped(state.amount));
  showMessage('');
  renderAmounts();
}

function setCurrency(side, code) {
  const other = side === 'from' ? 'to' : 'from';
  // Picking the currency already used on the other side swaps the two.
  if (state[other] === code) state[other] = state[side];
  state[side] = code;
  saveAndRender();
}

function swapCurrencies() {
  [state.from, state.to] = [state.to, state.from];
  // Keep the amount on the left: "100 USD to INR" becomes "100 INR to USD".
  if (state.edited === 'to') {
    state.amount = convert(state.amount, state.from, state.to);
    state.amount = Number(state.amount.toPrecision(12));
    state.edited = 'from';
  }
  state.turn += 180;
  $('rosette').style.setProperty('--turn', `${state.turn}deg`);
  saveAndRender();
}

function saveAndRender() {
  store.set('converter-pair', { from: state.from, to: state.to });
  showMessage('');
  setField($(`${state.edited}-amount`), formatTyped(state.amount));
  renderPair();
}

/* ---------- Currency picker ---------- */

let pickerSide = 'from';

function openPicker(side) {
  pickerSide = side;
  $('picker-title').textContent = side === 'from' ? 'Convert from' : 'Convert to';
  $('picker-search').value = '';
  renderPickerList();
  $('picker').showModal();
  $('picker-search').focus();
  $('picker-list').querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' });
}

function renderPickerList() {
  const query = $('picker-search').value.trim().toLowerCase();
  const matches = Object.keys(state.rates)
    .map((code) => ({ code, name: currencyName(code) }))
    .filter(({ code, name }) => `${code} ${name}`.toLowerCase().includes(query))
    // Codes that start with the search text come first, then alphabetical order by name.
    .sort((a, b) => {
      const rank = (item) => (query && item.code.toLowerCase().startsWith(query) ? 0 : 1);
      return rank(a) - rank(b) || a.name.localeCompare(b.name);
    });

  $('picker-list').replaceChildren(...matches.map(({ code, name }) => {
    const button = element('button');
    button.type = 'button';
    if (code === state[pickerSide]) button.setAttribute('aria-current', 'true');
    const symbol = currencySymbol(code);
    button.append(
      element('span', 'code', code),
      element('span', 'name', name),
      element('span', 'symbol', symbol === code ? '' : symbol),
    );
    button.addEventListener('click', () => {
      $('picker').close();
      setCurrency(pickerSide, code);
    });
    const item = element('li');
    item.append(button);
    return item;
  }));

  $('picker-list').scrollTop = 0;
  $('picker-list').hidden = matches.length === 0;
  $('picker-empty').hidden = matches.length > 0;
}

/* ---------- Exchange rates ---------- */

function isUsable(data) {
  return Boolean(data && data.rates && data.rates.USD && data.rates.INR && data.updated);
}

function formatDate(unixSeconds) {
  return new Date(unixSeconds * 1000)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function applyRates(data, statusText, canRetry) {
  state.rates = data.rates;
  if (!state.rates[state.from]) state.from = 'USD';
  if (!state.rates[state.to]) state.to = state.from === 'INR' ? 'USD' : 'INR';
  $('status-text').textContent = statusText;
  $('retry').hidden = !canRetry;
  renderPair();
  // Keep showing a blank result if the visitor is in the middle of fixing an amount.
  if ($('message').textContent) handleInput(state.edited);
}

async function loadRates() {
  const saved = store.get('converter-rates');
  const hasSaved = isUsable(saved);

  // Rates change once a day, so saved ones are fine until the next update is due.
  if (hasSaved && Date.now() < saved.nextUpdate * 1000) {
    applyRates(saved, `Rates updated ${formatDate(saved.updated)}.`, false);
    return;
  }

  $('status-text').textContent = 'Loading exchange rates…';
  $('retry').hidden = true;

  try {
    const response = await fetch(API_URL, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`Rate service returned ${response.status}`);
    const json = await response.json();
    const data = {
      rates: json.rates,
      updated: json.time_last_update_unix,
      nextUpdate: json.time_next_update_unix,
    };
    if (json.result !== 'success' || !isUsable(data)) throw new Error('Unexpected rate data');

    store.set('converter-rates', data);
    applyRates(data, `Rates updated ${formatDate(data.updated)}.`, false);
  } catch (error) {
    console.warn('Could not load the latest rates:', error);
    const backup = hasSaved ? saved : FALLBACK_RATES;
    applyRates(
      backup,
      `Couldn’t load the latest rates. Using rates from ${formatDate(backup.updated)}, which may be out of date.`,
      true,
    );
  }
}

/* ---------- Theme ---------- */

function labelThemeButton() {
  const isDark = document.documentElement.dataset.theme === 'dark';
  $('theme-toggle').textContent = isDark ? 'Light mode' : 'Dark mode';
}

function toggleTheme() {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('converter-theme', root.dataset.theme); } catch { /* storage unavailable */ }
  labelThemeButton();
}

/* ---------- Start ---------- */

for (const side of ['from', 'to']) {
  const input = $(`${side}-amount`);
  input.addEventListener('input', () => handleInput(side));
  input.addEventListener('blur', () => commitInput(side));
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') input.blur();
  });
  $(`${side}-currency`).addEventListener('click', () => openPicker(side));
}

$('swap').addEventListener('click', swapCurrencies);
$('retry').addEventListener('click', loadRates);
$('theme-toggle').addEventListener('click', toggleTheme);

$('picker-close').addEventListener('click', () => $('picker').close());
$('picker-search').addEventListener('input', renderPickerList);
$('picker-search').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    // Enter picks the top result, but only once something has been searched for.
    if (event.target.value.trim()) $('picker-list').querySelector('button')?.click();
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    $('picker-list').querySelector('button')?.focus();
  }
});
$('picker-list').addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const item = document.activeElement.closest('li');
  const next = event.key === 'ArrowDown' ? item?.nextElementSibling : item?.previousElementSibling;
  if (next) next.querySelector('button').focus();
  else if (event.key === 'ArrowUp') $('picker-search').focus();
});
$('picker').addEventListener('click', (event) => {
  // Padding clicks also target the dialog, so check the position as well.
  const box = $('picker').getBoundingClientRect();
  const isOutside = event.clientX < box.left || event.clientX > box.right
    || event.clientY < box.top || event.clientY > box.bottom;
  if (event.target === $('picker') && isOutside) $('picker').close();
});

const savedPair = store.get('converter-pair');
if (savedPair && savedPair.from !== savedPair.to
    && FALLBACK_RATES.rates[savedPair.from] && FALLBACK_RATES.rates[savedPair.to]) {
  state.from = savedPair.from;
  state.to = savedPair.to;
}

labelThemeButton();
drawBands();
setField($('from-amount'), formatTyped(state.amount));
renderPair();
loadRates();
