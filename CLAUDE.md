# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Casa do Plantonista — MVP e-commerce catalog for emergency-room doctors. Currently in **catalog mode with partner redirection**: products are listed and clicks redirect to partner sites (no direct checkout). Built with zero external dependencies using only Node.js 24+ native modules.

## Commands

```bash
npm start              # Start server on http://localhost:3000
npm run db:init        # Create SQLite tables from db/schema.sql
npm run db:seed        # Populate with sample data (partners, products, offers)
```

Setup: `npm run db:init && npm run db:seed && npm start`

No build step, no linter, no test runner configured.

## Architecture

**Single-file server** (`src/server.js`, ~1170 lines) using native `node:http` and `node:sqlite`. All HTML is server-rendered — no client-side JavaScript framework.

### Routes

| Route | Method | Purpose |
|-------|--------|---------|
| `/` | GET | Product catalog with search, category & specialty filters |
| `/produto/:slug` | GET | Product detail page with partner offers |
| `/sair/:offerId` | GET | Tracks click then 302-redirects to partner URL |
| `/admin` | GET | Admin dashboard (no auth) |
| `/admin/parceiros` | POST | Create partner |
| `/admin/produtos` | POST | Create product |
| `/admin/ofertas` | POST | Create/upsert offer |
| `/admin/importar-csv` | POST | Bulk CSV import with transaction rollback |

### Database (SQLite at `data/catalogo.db`)

Four tables: `partners`, `products`, `product_offers`, `outbound_clicks`. Schema in `db/schema.sql`. Foreign keys are enforced. Offers use composite unique key `(product_id, partner_id, url_compra)` with upsert-on-conflict.

### Domain Model

- **Category system** follows ABCDE emergency medicine triage: Airway, Breathing, Circulation, Disability, Exposure.
- **Sale types**: `external` (partner redirect, current MVP), `internal` and `dropshipping` (future).
- Prices stored as integers in centavos (BRL). Currency formatting uses `Intl.NumberFormat` for pt-BR.

### Key Patterns

- POST/Redirect/GET for all form submissions
- `escapeHtml()` for XSS prevention; prepared statements for SQL injection prevention
- `ensurePartnerByName()` auto-creates partners during CSV import
- CSV import is wrapped in a transaction with full rollback on error
- Slugs are auto-generated with uniqueness guarantee via `uniqueSlug()`
- Number parsing handles Brazilian format (comma as decimal separator)

## Language Conventions

Domain terms (table/column names, UI labels) are in **Portuguese**. Technical patterns and function names use **English**.
