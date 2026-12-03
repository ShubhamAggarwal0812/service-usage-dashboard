# Ops Monitor

A daily operations dashboard for eight services over October 1–30, 2026. Start with the error-rate flag, then filter to the affected service to see the daily trend, traffic, and spend.

[Open the public demo](https://ops-monitor-service-usage.classynashi2.chatgpt.site/)

## Run locally

With Node.js 20 or later, run:

```sh
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). There are no runtime dependencies to install. Use `PORT=3001 npm start` if port 3000 is occupied. Run `npm test` for the data-handling and HTTP tests.

The default view shows 44,229,319 requests, a request-weighted error rate of 0.38%, and $16,713.25 in recorded spend. Search is the service to check first. Its error rate rose from 0.84% to 2.70% in the last full week, up 1.85 percentage points before rounding.

## API

`GET /api/usage` returns dataset bounds and services, filtered records, summary metrics, daily coverage, per-service totals, and week-over-week flags. Query parameters are optional.

| Parameter | Meaning |
| --- | --- |
| `service` | Exact service name from the response's service list |
| `from`, `to` | Inclusive date bounds in YYYY-MM-DD format |
| `q` | Case-insensitive substring of a service name or region |

The server reads the committed [source dataset](https://hiring.safeai.global/datasets/service-usage.json) once at startup. The browser calls the same API for each filter change. Error rate divides summed errors by summed requests. The latency column is the median of the available daily p95 readings for each service. The weekly flag requires all seven days and at least 1,000 requests in each window, and fires on increases of at least 0.20 percentage points.

## Data handling

| Finding | Handling |
| --- | --- |
| Exact Payments API duplicate on October 12 | Counted once, using a normalized record fingerprint. |
| Conflicting October 19 Payments API rows after case normalization | Retained the row with the dataset’s standard spelling, `payments-api`, and excluded the distinct `Payments-API` row from all metrics. Its traffic and latency resemble Web Gateway, whose record is missing that day. The service assignment requires confirmation from the source. |
| Incomplete Web Gateway coverage on October 19 | Left October 19 unplotted in the all-service trend and the Web Gateway trend. Period totals use available rows, and the dashboard surfaces the gap. |
| Two missing p95 readings | Kept traffic and spend. Service latency medians use available readings. |
| Search cost of −$130.28 on October 9 | Excluded it from recorded spend pending confirmation that it is a credit. Kept the traffic and error counts. |

## One thing I’d change

Use stable upstream service IDs and enforce one daily row per service and region at ingest. The October 19 conflict could then be sent to the source owner for correction before it ever reaches the dashboard.

## Deployment build

Run `npm ci` and `npm run build` to bundle the dashboard, dataset, and API into a single Worker module at `dist/server/index.js`. The Worker and the local server share the same API handler.
