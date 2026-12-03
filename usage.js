const DAY_MS = 86_400_000;

export function isDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && shiftDate(value, 0) === value;
}

function shiftDate(value, days) {
  return new Date(Date.parse(value) + DAY_MS * days).toISOString().slice(0, 10);
}

export function normalizeUsage(input) {
  const records = new Map();
  const conflicts = [];

  for (const [index, raw] of input.entries()) {
    if (!raw || !isDate(raw.date) || typeof raw.service !== 'string' || !raw.service.trim()
      || typeof raw.region !== 'string' || !raw.region.trim() || !Number.isSafeInteger(raw.requests) || raw.requests < 0
      || !Number.isSafeInteger(raw.errors) || raw.errors < 0 || raw.errors > raw.requests
      || !Number.isFinite(raw.cost_usd)
      || (raw.p95_ms != null && (!Number.isFinite(raw.p95_ms) || raw.p95_ms < 0))) {
      throw new Error(`Invalid usage data at row ${index + 1}`);
    }

    const row = {
      date: raw.date,
      service: raw.service.trim().toLowerCase(),
      region: raw.region.trim().toLowerCase(),
      requests: raw.requests,
      errors: raw.errors,
      p95Ms: raw.p95_ms ?? null,
      costCents: Math.round(raw.cost_usd * 100),
    };
    const key = JSON.stringify([row.date, row.service, row.region]);
    const fingerprint = JSON.stringify(row);
    const isCanonical = raw.service === row.service;
    if (!records.has(key)) records.set(key, new Map());
    const candidates = records.get(key);
    const existing = candidates.get(fingerprint);
    candidates.set(fingerprint, { row, isCanonical: isCanonical || existing?.isCanonical });
  }

  const rows = [];
  for (const candidates of records.values()) {
    const distinct = [...candidates.values()];
    if (distinct.length === 1) {
      rows.push(distinct[0].row);
      continue;
    }
    // Prefer the dataset's standard service spelling only when it identifies one row.
    const canonical = distinct.filter(candidate => candidate.isCanonical);
    const retained = canonical.length === 1 ? canonical[0] : null;
    if (retained) rows.push(retained.row);
    conflicts.push(...distinct.filter(candidate => candidate !== retained).map(candidate => candidate.row));
  }

  return { rows: rows.sort((a, b) => a.date.localeCompare(b.date)), conflicts };
}

function totals(rows) {
  let requests = 0;
  let errors = 0;
  let spendCents = 0;
  let excludedCosts = 0;
  let missingLatency = 0;

  for (const row of rows) {
    requests += row.requests;
    errors += row.errors;
    if (row.costCents < 0) excludedCosts++;
    else spendCents += row.costCents;
    if (row.p95Ms === null) missingLatency++;
  }

  return {
    requests, errors, errorRate: requests ? errors / requests : null,
    spendUsd: rows.length === excludedCosts ? null : spendCents / 100,
    excludedCosts, missingLatency,
  };
}

function medianLatency(rows) {
  const values = rows.flatMap(row => row.p95Ms === null ? [] : [row.p95Ms]).sort((a, b) => a - b);
  if (!values.length) return null;
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function groupBy(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(row);
  }
  return groups;
}

export function createUsageView({ rows, conflicts }, { service = '', from, to, q = '' } = {}) {
  const services = [...new Set(rows.map(row => row.service))].sort();
  const bounds = { from: rows[0].date, to: rows.at(-1).date };
  from ??= bounds.from;
  to ??= bounds.to;

  if (!isDate(from) || !isDate(to) || from > to || from < bounds.from || to > bounds.to) {
    throw new RangeError('Choose a start and end date within the dataset, in chronological order.');
  }
  if (service && !services.includes(service)) throw new RangeError('Unknown service.');
  q = q.trim().toLowerCase();

  const matchesFilter = row => (!service || service === row.service)
    && (!q || row.service.includes(q) || row.region.includes(q));
  const inRange = row => row.date >= from && row.date <= to;
  const matching = rows.filter(matchesFilter);
  const expectedServices = new Set(matching.map(row => row.service)).size;
  const selected = matching.filter(inRange);
  const byDate = groupBy(selected, 'date');
  const byService = groupBy(selected, 'service');
  const daily = [];
  for (let date = from; date <= to; date = shiftDate(date, 1)) {
    const day = byDate.get(date) ?? [];
    const serviceCount = new Set(day.map(row => row.service)).size;
    daily.push({ date, serviceCount, complete: serviceCount === expectedServices, ...totals(day) });
  }

  const comparison = {
    recent: { from: shiftDate(to, -6), to },
    prior: { from: shiftDate(to, -13), to: shiftDate(to, -7) },
  };
  let comparableServices = 0;
  const increases = [];
  const serviceSummary = [];

  for (const [name, items] of byService) {
    serviceSummary.push({
      service: name, regions: [...new Set(items.map(row => row.region))].sort(),
      ...totals(items), medianP95Ms: medianLatency(items),
    });
    if (comparison.prior.from < from) continue;
    const recent = items.filter(row => row.date >= comparison.recent.from);
    const prior = items.filter(row => row.date >= comparison.prior.from && row.date <= comparison.prior.to);
    if (new Set(recent.map(row => row.date)).size < 7 || new Set(prior.map(row => row.date)).size < 7) continue;
    const current = totals(recent);
    const previous = totals(prior);
    if (current.requests < 1000 || previous.requests < 1000) continue;
    comparableServices++;
    const change = current.errorRate - previous.errorRate;
    if (change >= 0.002) {
      increases.push({ service: name, current: current.errorRate, previous: previous.errorRate, change });
    }
  }

  return {
    bounds, services, filters: { from, to, service, q }, metrics: totals(selected), daily,
    coverage: {
      incompleteDays: daily.filter(day => !day.complete).length,
      conflictsExcluded: conflicts.filter(row => matchesFilter(row) && inRange(row)).length,
    },
    serviceSummary: serviceSummary.sort((a, b) => (b.errorRate ?? -1) - (a.errorRate ?? -1)),
    comparison: {
      ...comparison, comparableServices,
      increases: increases.sort((a, b) => b.change - a.change),
    },
    records: selected.map(({ costCents, ...row }) => ({
      ...row, recordedCostUsd: costCents >= 0 ? costCents / 100 : null,
    })),
  };
}
