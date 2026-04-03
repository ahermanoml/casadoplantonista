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

Environment variables: `PORT` (default 3000), `HOST` (default 0.0.0.0).

No build step, no linter, no test runner configured.

## Architecture

**Single-file server** (`src/server.js`, ~1270 lines) using native `node:http` and `node:sqlite`. All HTML is server-rendered — no client-side JavaScript framework. Styling in `src/styles.css` (~1040 lines), served at `/styles.css` (read once at startup, cached in memory).

On startup, the server auto-creates `data/` if missing, opens (or creates) the SQLite DB, and runs the full schema DDL (all `CREATE IF NOT EXISTS`). The database file (`data/catalogo.db`) is gitignored.

The server exports `{ db, server, parseCsv, importCsvRows }` via `module.exports` for potential testing. It only starts listening when run directly (`require.main === module`).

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
| `/admin/imagem` | POST | Upload product image (multipart/form-data) |
| `/admin/importar-csv` | POST | Bulk CSV import with transaction rollback |
| `/images/:filename` | GET | Static file serving from `public/images/` (24h cache) |

Routing is a flat `if/else` chain in the `http.createServer` callback — no router library. URL parsing uses the native `URL` constructor. Multipart form parsing (for image uploads and product creation) is handled with a custom `parseMultipartBody()` — no external library.

### Database (SQLite at `data/catalogo.db`)

Four tables: `partners`, `products`, `product_offers`, `outbound_clicks`. Schema in `db/schema.sql`. Foreign keys are enforced. Offers use composite unique key `(product_id, partner_id, url_compra)` with upsert-on-conflict.

Scripts: `scripts/init-db.js` creates tables; `scripts/seed.js` populates sample data (upserts, deactivates non-seed products, resets offers then re-upserts).

### Domain Model

- **Category system** follows ABCDE emergency medicine triage: Airway, Breathing, Circulation, Disability, Exposure.
- **Sale types**: `external` (partner redirect, current MVP), `internal` and `dropshipping` (future).
- Prices stored as integers in centavos (BRL). Currency formatting uses `Intl.NumberFormat` for pt-BR.
- Money input from forms/CSV uses `parseMoneyToCents()` which handles Brazilian format (`1.234,56` → `123456`).

### Key Patterns

- POST/Redirect/GET for all form submissions
- `escapeHtml()` for XSS prevention; prepared statements for SQL injection prevention
- `ensurePartnerByName()` auto-creates partners during CSV import
- CSV import is wrapped in a transaction with full rollback on error; auto-detects `,` vs `;` delimiter
- Slugs are auto-generated with uniqueness guarantee via `uniqueSlug()`
- `buildBaseLayout()` wraps all pages with shared header/nav/footer

### CSV Import Columns

The CSV importer (`/admin/importar-csv`) accepts headers normalized via `slugify` → underscores. Key columns: `sku` (required), `nome` (required), `categoria` (required). Optional: `especialidade`, `marca`, `fabricante`, `fornecedor`, `descricao_curta`, `descricao_longa`, `custo_centavos` or `custo_reais`, `estoque_atual`, `margem_alvo_percent`, `tipo_venda`, `slug`, `parceiro`/`partner`, `url_compra`/`buy_url`, `preco_centavos`/`preco_reais`, `disponibilidade_texto`, `prioridade`.

## Language Conventions

Domain terms (table/column names, UI labels) are in **Portuguese**. Technical patterns and function names use **English**.
