# IT Asset Management

An IT asset management system for a group of companies. It tracks every device and accessory, who holds it, and the signed acknowledgement behind each handover.

> Portfolio demo. All companies, people and devices are invented. The production version runs for a real organisation and is not public.

**Live demo: [it-asset-management-demo.netlify.app](https://it-asset-management-demo.netlify.app)** (pick a role to enter)

![Overview](screenshots/overview.png)

## Features

- **Assignment lifecycle:** stock, on hold, assigned, pending return, maintenance and damaged. Every move is tied to a signed document and logged.
- **Documents:** acknowledgement, return and clearance forms generated as PDF and Word, in Arabic and English.
- **OCR intake:** reads serial numbers from scans and device photos and matches them to the inventory.
- **Dynamics 365 sync:** a scheduled job pulls employees, positions and departments from Dynamics 365.
- **Roles:** IT, viewer and procurement roles, enforced with row-level security in Postgres.
- **Maintenance:** repair cases, quotations, invoices, temporary devices and a spending report.
- Excel import, reports, a recovery bin, and Arabic and English with RTL.

![Inventory](screenshots/inventory.png)

![Employee page](screenshots/employee.png)

![Maintenance](screenshots/maintenance.png)

## Stack

- **Frontend:** React 19, TypeScript, Vite, TanStack Query
- **Backend:** Supabase (Postgres, Auth, Storage, Edge Functions, pg_cron)
- **Documents and OCR:** pdf-lib with HarfBuzz, docx, tesseract.js, pdf.js, SheetJS
- **Tests:** Vitest

## Run the demo

```bash
npm install
npm run demo
```

The demo runs in the browser on sample data, with no backend. Pick a role on the sign-in page to enter; the **Client view** button switches between roles.

© 2026 Quiet0wl. All rights reserved.
