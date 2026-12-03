import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createApp } from '../server.js';
import { createUsageView, normalizeUsage } from '../usage.js';

const input = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));

test('the source anomalies stay out of the affected metrics', () => {
  const usage = normalizeUsage(input);
  const all = createUsageView(usage);
  const payments = createUsageView(usage, { service: 'payments-api' });
  const search = createUsageView(usage, { service: 'search', from: '2026-10-09', to: '2026-10-09' });

  assert.equal(all.services.length, 8);
  assert.equal(all.records.length, 239);
  assert.equal(all.coverage.conflictsExcluded, 1);
  assert.equal(payments.records.filter(row => row.date === '2026-10-12').length, 1);
  assert.equal(payments.records.find(row => row.date === '2026-10-19').requests, 95_398);
  assert.equal(all.daily.find(day => day.date === '2026-10-19').complete, false);
  assert.equal(all.metrics.missingLatency, 2);
  assert.equal(all.serviceSummary.find(row => row.service === 'media-resize').medianP95Ms, 425);
  assert.equal(search.metrics.spendUsd, null);
  assert.equal(search.metrics.errorRate, 1695 / 273809);
  assert.equal(all.metrics.errorRate, 167_518 / 44_229_319);
  assert.equal(all.metrics.spendUsd, 16_713.25);
  assert.deepEqual(all.comparison.increases.map(item => item.service), ['search']);
});

test('the page and filtered API are available from the same server', async t => {
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Service overview/);

  const response = await fetch(`${base}/api/usage?service=ledger&from=2026-10-01&to=2026-10-02&q=ap-south`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.records.length, 2);
  assert.equal(body.metrics.requests, 128_904);
  assert.ok(body.records.every(row => row.service === 'ledger'));
  assert.equal(body.comparison.comparableServices, 0);

  const invalid = await fetch(`${base}/api/usage?from=2026-10-28&to=2026-10-02`);
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /chronological order/);
});
