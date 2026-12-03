const $ = id => document.getElementById(id);
const form = $('filters');
const canvas = $('chart');
const ctx = canvas.getContext('2d');
const integer = new Intl.NumberFormat('en-US');
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const shortDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
});
const fullDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
const headings = {
  service: 'service name', requests: 'requests', errorRate: 'error rate',
  medianP95Ms: 'median daily p95', spendUsd: 'recorded spend',
};
let view;
let pending;
let sort = { key: 'errorRate', ascending: false };
let focusedDay = null;

const ratio = value => value === null ? '—' : percent.format(value);
const chartRate = day => day.complete ? day.errorRate : null;
const money = value => value === null ? '—' : usd.format(value);
const date = (value, formatter = shortDate) => formatter.format(new Date(value));
const period = ({ from, to }) => from === to ? date(to, fullDate) : `${date(from)} – ${date(to, fullDate)}`;
const countLabel = (count, noun) => `${integer.format(count)} ${noun}${count === 1 ? '' : 's'}`;

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content != null) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function setFilters({ bounds, services, filters }) {
  $('service').replaceChildren(new Option('All services', ''), ...services.map(name => new Option(name, name)));
  $('service').value = filters.service;
  for (const id of ['from', 'to']) {
    const input = $(id);
    input.min = bounds.from;
    input.max = bounds.to;
    input.value = filters[id];
  }
  $('search').value = filters.q;
}

async function load(params = new URLSearchParams()) {
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  $('status').hidden = true;
  form.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch(`/api/usage?${params}`, { signal: controller.signal });
    const next = await response.json();
    if (!response.ok) throw new Error(next.error || 'Could not load service usage.');
    if (controller.signal.aborted) return;
    view = next;
    focusedDay = null;
    setFilters(next);
    render();
  } catch (error) {
    if (controller.signal.aborted) return;
    $('status').textContent = view
      ? `${error.message} The dashboard still shows the last successful selection.`
      : `${error.message} Try applying the filters again.`;
    $('status').hidden = false;
    if (!view) $('scope').textContent = 'Service usage could not be loaded.';
  } finally {
    if (pending === controller) form.removeAttribute('aria-busy');
  }
}

function render() {
  const { metrics, bounds, filters, serviceSummary, daily, coverage } = view;
  $('scope').textContent = `${countLabel(serviceSummary.length, 'service')} · ${period(filters)}`;
  $('data-window').textContent = `Dataset: ${period(bounds)}`;
  $('requests').textContent = integer.format(metrics.requests);
  $('requests-note').textContent = coverage.incompleteDays
    ? `${countLabel(coverage.incompleteDays, 'day')} with incomplete coverage`
    : `Across ${countLabel(daily.length, 'selected day')}`;
  $('error-rate').textContent = ratio(metrics.errorRate);
  $('errors-note').textContent = `${countLabel(metrics.errors, 'error')} in the selected period`;
  $('spend').textContent = money(metrics.spendUsd);
  $('spend-note').textContent = metrics.excludedCosts
    ? `USD · ${countLabel(metrics.excludedCosts, 'negative entry')} excluded`
    : 'USD across the selected period';
  const notes = ['Service names are normalized and exact duplicate rows are removed.'];
  if (coverage.conflictsExcluded) {
    notes.push(`${countLabel(coverage.conflictsExcluded, 'conflicting record')} set aside. Where a unique row used the standard service spelling, that row was retained.`);
  }
  if (coverage.incompleteDays) {
    notes.push('Totals reflect available records. The daily trend leaves gaps when a selected service is missing.');
  }
  if (metrics.missingLatency) {
    notes.push(`The selection contains ${countLabel(metrics.missingLatency, 'missing latency reading')}. Service medians use available daily p95 readings.`);
  }
  if (metrics.excludedCosts) {
    notes.push('Recorded spend excludes negative entries pending confirmation that they are credits. Their requests and errors still count.');
  }
  $('data-notes').textContent = notes.join(' ');
  renderSignals();
  renderTable();
  $('daily-body').replaceChildren(...daily.map(day => {
    const row = element('tr');
    row.append(element('td', date(day.date)), element('td', day.serviceCount ? integer.format(day.requests) : '—'),
      element('td', day.complete ? ratio(day.errorRate) : 'Incomplete'));
    return row;
  }));
  drawChart();
}

function renderSignals() {
  const { comparison, filters, serviceSummary } = view;
  const { increases, recent, prior, comparableServices } = comparison;
  const signalList = $('signals');
  const hasTwoWeeks = prior.from >= filters.from;
  const coverage = `${comparableServices} of ${countLabel(serviceSummary.length, 'service')}`;
  const dates = `${date(recent.from)} – ${date(recent.to)} vs. ${date(prior.from)} – ${date(prior.to)}`;
  $('signal-period').textContent = hasTwoWeeks
    ? (increases.length ? `${dates} · ${coverage} checked` : dates)
    : '';

  if (!increases.length) {
    const message = !hasTwoWeeks ? 'Select at least 14 days to compare two weeks.'
      : comparableServices ? `No increase flagged across ${coverage}.`
      : 'There is too little data to compare these weeks.';
    signalList.replaceChildren(element('p', message, 'signal-empty'));
    return;
  }
  signalList.replaceChildren(...increases.map(item => {
    const block = element('article', null, 'signal-item');
    const title = element('h3');
    const delta = `+${(item.change * 100).toFixed(2)} pp`;
    const change = element('strong', delta);
    change.title = 'Percentage point increase';
    title.append(document.createTextNode(item.service), change);
    block.append(title, element('p', `${ratio(item.current)} error rate, up from ${ratio(item.previous)}`));
    return block;
  }));
}

function renderTable() {
  const { key, ascending } = sort;
  const rows = [...view.serviceSummary].sort((a, b) => {
    if (a[key] === null || b[key] === null) return Number(a[key] === null) - Number(b[key] === null);
    const comparison = typeof a[key] === 'string' ? a[key].localeCompare(b[key]) : a[key] - b[key];
    return (ascending ? comparison : -comparison) || a.service.localeCompare(b.service);
  });
  for (const heading of document.querySelectorAll('th[data-key]')) {
    if (heading.dataset.key === key) heading.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
    else heading.removeAttribute('aria-sort');
  }
  $('sort-description').textContent = `Sorted by ${headings[key]}`;
  $('table-count').textContent = countLabel(rows.length, 'service');
  if (!rows.length) {
    const row = element('tr');
    const cell = element('td', 'No services match these filters.', 'empty-row');
    cell.colSpan = 5;
    row.append(cell);
    $('service-body').replaceChildren(row);
    return;
  }
  $('service-body').replaceChildren(...rows.map(item => {
    const row = element('tr');
    const service = element('td');
    const name = element('button', item.service);
    name.type = 'button';
    name.dataset.service = item.service;
    name.setAttribute('aria-label', `Filter dashboard to ${item.service}`);
    const nameGroup = element('span', null, 'service-name');
    nameGroup.append(name, element('span', item.regions.join(', ')));
    service.append(nameGroup);
    row.append(service, element('td', integer.format(item.requests)),
      element('td', ratio(item.errorRate)),
      element('td', item.medianP95Ms === null ? '—' : `${decimal.format(item.medianP95Ms)} ms`),
      element('td', money(item.spendUsd)));
    return row;
  }));
}

function chartLayout() {
  return { left: 48, right: canvas.clientWidth - 15, top: 10, bottom: canvas.clientHeight - 26 };
}

function drawChart() {
  if (!view) return;
  const { daily } = view;
  const available = daily.some(day => chartRate(day) !== null);
  $('chart-empty').hidden = available;
  $('daily-values').hidden = !view.serviceSummary.length;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.scale(dpr, dpr);
  if (!available || width < 80) {
    $('day-value').textContent = '';
    return;
  }

  const { left, right, top, bottom } = chartLayout();
  const peak = Math.max(...daily.map(day => chartRate(day) ?? 0));
  const step = Math.max(.001, Math.ceil(peak / 4 / .001) * .001);
  const x = i => daily.length === 1 ? (left + right) / 2 : left + (right - left) * i / (daily.length - 1);
  const y = rate => bottom - (bottom - top) * rate / (step * 4);
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = '#585e75';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let tick = 0; tick <= 4; tick++) {
    const value = step * tick;
    ctx.strokeStyle = '#e8e8f1';
    ctx.beginPath();
    ctx.moveTo(left, y(value));
    ctx.lineTo(right, y(value));
    ctx.stroke();
    ctx.fillText(`${(value * 100).toFixed(1)}%`, left - 8, y(value));
  }
  const intervals = Math.max(1, Math.min(daily.length - 1, Math.floor((right - left) / 85)));
  ctx.textBaseline = 'top';
  for (let i = 0; i <= intervals && i < daily.length; i++) {
    const index = Math.round((daily.length - 1) * i / intervals);
    ctx.textAlign = daily.length === 1 ? 'center' : i === 0 ? 'left' : i === intervals ? 'right' : 'center';
    ctx.fillText(date(daily[index].date), x(index), bottom + 9);
  }

  const segments = [];
  let segment = [];
  daily.forEach((day, index) => {
    if (chartRate(day) === null) {
      if (segment.length) segments.push(segment);
      segment = [];
    } else segment.push([x(index), y(chartRate(day))]);
  });
  if (segment.length) segments.push(segment);

  const area = ctx.createLinearGradient(0, top, 0, bottom);
  area.addColorStop(0, '#684cdb32');
  area.addColorStop(1, '#684cdb06');
  ctx.strokeStyle = '#674cdb';
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const points of segments) {
    ctx.beginPath();
    if (points.length === 1) {
      ctx.arc(...points[0], 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#674cdb';
      ctx.fill();
      continue;
    }
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.stroke();
    ctx.lineTo(points.at(-1)[0], bottom);
    ctx.lineTo(points[0][0], bottom);
    ctx.closePath();
    ctx.fillStyle = area;
    ctx.fill();
  }

  const last = daily.findLastIndex(day => chartRate(day) !== null);
  const index = focusedDay ?? last;
  const day = daily[index];
  if (chartRate(day) !== null) {
    ctx.beginPath();
    ctx.arc(x(index), y(day.errorRate), 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#503ac1';
    ctx.fill();
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  $('day-value').textContent = chartRate(day) === null
    ? `${date(day.date)} · ${day.complete ? 'No error rate available' : 'Incomplete coverage'}`
    : `${date(day.date)} · ${ratio(day.errorRate)} · ${countLabel(day.errors, 'error')}`;
}

form.addEventListener('submit', event => {
  event.preventDefault();
  load(new URLSearchParams(new FormData(form)));
});
form.addEventListener('reset', event => {
  event.preventDefault();
  load();
});
$('service').addEventListener('change', () => form.requestSubmit());

$('service-body').addEventListener('click', event => {
  const button = event.target.closest('button[data-service]');
  if (!button) return;
  $('service').value = button.dataset.service;
  form.requestSubmit();
  $('service').focus();
});

for (const button of document.querySelectorAll('[data-sort]')) {
  button.addEventListener('click', () => {
    const key = button.dataset.sort;
    sort = { key, ascending: sort.key === key ? !sort.ascending : key === 'service' };
    if (view) renderTable();
  });
}

canvas.addEventListener('pointermove', event => {
  if (!view) return;
  const { left, right } = chartLayout();
  const x = event.clientX - canvas.getBoundingClientRect().left;
  const fraction = Math.min(1, Math.max(0, (x - left) / (right - left)));
  const index = Math.round(fraction * (view.daily.length - 1));
  if (Number.isFinite(index) && index !== focusedDay) {
    focusedDay = index;
    drawChart();
  }
});
canvas.addEventListener('pointerleave', () => {
  focusedDay = null;
  drawChart();
});
new ResizeObserver(drawChart).observe($('plot'));

load();
