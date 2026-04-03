const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const querystring = require("node:querystring");
const { DatabaseSync } = require("node:sqlite");

const ROOT = path.join(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "catalogo.db");
const SCHEMA_FILE = path.join(ROOT, "db", "schema.sql");
const CSS_FILE = path.join(__dirname, "styles.css");
const IMAGES_DIR = path.join(ROOT, "public", "images");
const PORT = Number(process.env.PORT || 3000);
const TRIAGE_CATEGORIES = [
  "A - Airway",
  "B - Breathing",
  "C - Circulation",
  "D - Disability",
  "E - Exposure"
];

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const db = new DatabaseSync(DB_FILE);
db.exec("PRAGMA foreign_keys = ON;");
db.exec(fs.readFileSync(SCHEMA_FILE, "utf8"));

const cssContent = fs.readFileSync(CSS_FILE, "utf8");

const CURRENCY = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL"
});

function sendHtml(res, statusCode, html) {
  res.writeHead(statusCode, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
}

function sendCss(res, statusCode, css) {
  res.writeHead(statusCode, { "Content-Type": "text/css; charset=utf-8" });
  res.end(css);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugify(text) {
  return String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function uniqueSlug(baseSlug, excludeId = null) {
  const cleanBase = slugify(baseSlug) || `produto-${Date.now()}`;
  let current = cleanBase;
  let idx = 2;
  const stmt = excludeId
    ? db.prepare("SELECT id FROM products WHERE slug = ? AND id <> ?")
    : db.prepare("SELECT id FROM products WHERE slug = ?");

  while (excludeId ? stmt.get(current, excludeId) : stmt.get(current)) {
    current = `${cleanBase}-${idx}`;
    idx += 1;
  }
  return current;
}

function formatCurrency(cents) {
  if (cents === null || cents === undefined || Number.isNaN(Number(cents))) {
    return "Preço não informado";
  }
  return CURRENCY.format(Number(cents) / 100);
}

function parseInteger(value, defaultValue = 0) {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return defaultValue;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

function parseFloatNumber(value, defaultValue = 0) {
  const raw = String(value ?? "").trim().replace(",", ".");
  if (!raw) {
    return defaultValue;
  }
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

function parseMoneyToCents(value) {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return null;
  }
  const normalized = raw.replace(/\./g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return Math.round(parsed * 100);
}

function normalizeHeader(name) {
  return slugify(name).replace(/-/g, "_");
}

function parseCsvLine(line, delimiter) {
  const out = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (char === delimiter && !inQuotes) {
      out.push(field.trim());
      field = "";
      continue;
    }
    field += char;
  }
  out.push(field.trim());
  return out;
}

function parseCsv(text) {
  const cleanText = String(text ?? "").replace(/^\uFEFF/, "").trim();
  if (!cleanText) {
    return [];
  }

  const lines = cleanText.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) {
    return [];
  }

  const headerLine = lines[0];
  const delimiter = headerLine.split(";").length > headerLine.split(",").length ? ";" : ",";
  const headers = parseCsvLine(headerLine, delimiter).map((h) => normalizeHeader(h));

  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const values = parseCsvLine(lines[i], delimiter);
    const row = {};
    headers.forEach((header, index) => {
      row[header] = values[index] ? values[index].trim() : "";
    });
    rows.push(row);
  }
  return rows;
}

function readBody(req, maxBytes = 1_500_000) {
  return new Promise((resolve, reject) => {
    let total = 0;
    let body = "";
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload excedeu o limite permitido."));
        req.destroy();
        return;
      }
      body += chunk.toString("utf8");
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function readRawBody(req, maxBytes = 10_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload excedeu o limite permitido."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function parseMultipart(buffer, contentType) {
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^\s;]+))/);
  if (!match) {
    throw new Error("Boundary não encontrado no Content-Type");
  }
  const boundary = match[1] || match[2];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const fields = {};
  const files = {};

  let start = bufferIndexOf(buffer, boundaryBuf, 0);
  if (start === -1) return { fields, files };
  start += boundaryBuf.length;

  while (start < buffer.length) {
    if (buffer[start] === 0x2d && buffer[start + 1] === 0x2d) break; // --
    if (buffer[start] === 0x0d) start += 2; // skip \r\n
    else if (buffer[start] === 0x0a) start += 1;

    const headerEnd = bufferIndexOf(buffer, Buffer.from("\r\n\r\n"), start);
    if (headerEnd === -1) break;
    const headerStr = buffer.slice(start, headerEnd).toString("utf8");
    const bodyStart = headerEnd + 4;

    const nextBoundary = bufferIndexOf(buffer, boundaryBuf, bodyStart);
    if (nextBoundary === -1) break;
    let bodyEnd = nextBoundary - 2; // strip trailing \r\n
    if (bodyEnd < bodyStart) bodyEnd = bodyStart;

    const nameMatch = headerStr.match(/name="([^"]+)"/);
    const filenameMatch = headerStr.match(/filename="([^"]*)"/);
    const name = nameMatch ? nameMatch[1] : "";

    if (filenameMatch) {
      const filename = filenameMatch[1];
      if (filename) {
        const ctMatch = headerStr.match(/Content-Type:\s*(.+)/i);
        files[name] = {
          filename,
          contentType: ctMatch ? ctMatch[1].trim() : "application/octet-stream",
          data: buffer.slice(bodyStart, bodyEnd)
        };
      }
    } else {
      fields[name] = buffer.slice(bodyStart, bodyEnd).toString("utf8");
    }

    start = nextBoundary + boundaryBuf.length;
  }

  return { fields, files };
}

function bufferIndexOf(buf, search, fromIndex) {
  for (let i = fromIndex; i <= buf.length - search.length; i++) {
    let found = true;
    for (let j = 0; j < search.length; j++) {
      if (buf[i + j] !== search[j]) { found = false; break; }
    }
    if (found) return i;
  }
  return -1;
}

const IMAGE_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml"
};

function getFormValue(form, key) {
  const value = form[key];
  if (Array.isArray(value)) {
    return String(value[0] ?? "");
  }
  return String(value ?? "");
}

function resolveSaleType(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "internal" || raw === "dropshipping" || raw === "external") {
    return raw;
  }
  return "external";
}

function saleTypeLabel(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "internal") {
    return "Compra direta";
  }
  if (raw === "dropshipping") {
    return "Envio do distribuidor";
  }
  return "Compra com parceiro";
}

function categoryThemeClass(category) {
  const first = String(category || "").trim().charAt(0).toUpperCase();
  if (first === "A") {
    return "theme-airway";
  }
  if (first === "B") {
    return "theme-breathing";
  }
  if (first === "C") {
    return "theme-circulation";
  }
  if (first === "D") {
    return "theme-disability";
  }
  if (first === "E") {
    return "theme-exposure";
  }
  return "theme-default";
}

function ensurePartnerByName(name, defaults = {}) {
  const cleanedName = String(name ?? "").trim();
  if (!cleanedName) {
    return null;
  }

  const found = db.prepare("SELECT id FROM partners WHERE nome = ?").get(cleanedName);
  if (found) {
    return found.id;
  }

  db.prepare(
    `
      INSERT INTO partners (nome, url_base, modelo_afiliado, contato)
      VALUES (?, ?, ?, ?)
    `
  ).run(
    cleanedName,
    defaults.url_base || null,
    defaults.modelo_afiliado || null,
    defaults.contato || null
  );

  const created = db.prepare("SELECT id FROM partners WHERE nome = ?").get(cleanedName);
  return created ? created.id : null;
}

function buildBaseLayout({ title, content, banner }) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} | Casa do Plantonista</title>
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header class="site-header">
    <div class="wrap header-shell">
      <a href="/" class="brand">
        <span class="brand-icon">&#43;</span>
        <span class="brand-main">Casa do Plantonista</span>
        <small>Catálogo Médico</small>
      </a>
      <nav class="main-nav">
        <a href="/">Início</a>
        <a href="/#categorias">Categorias</a>
        <a href="/#produtos">Produtos</a>
        <a href="/admin">Admin</a>
      </nav>
    </div>
  </header>
  <main class="wrap">
    ${
      banner
        ? `<div class="banner banner-${escapeHtml(banner.type)}">${escapeHtml(banner.message)}</div>`
        : ""
    }
    ${content}
  </main>
  <footer class="site-footer">
    <div class="wrap footer-shell">
      <span class="footer-brand">&#43; Casa do Plantonista</span>
      <span class="footer-text">Equipamentos para urgência e emergência &mdash; Compras finalizadas em parceiros especializados</span>
    </div>
  </footer>
</body>
</html>`;
}

function renderCatalogPage(urlObj) {
  const q = String(urlObj.searchParams.get("q") || "").trim();
  const categoria = String(urlObj.searchParams.get("categoria") || "").trim();
  const contexto = String(urlObj.searchParams.get("contexto") || urlObj.searchParams.get("especialidade") || "").trim();

  let sql = `
    SELECT
      p.*,
      (SELECT COUNT(*) FROM product_offers o WHERE o.product_id = p.id AND o.ativo = 1) AS total_ofertas,
      (SELECT MIN(o.preco_centavos) FROM product_offers o WHERE o.product_id = p.id AND o.ativo = 1) AS menor_preco
    FROM products p
    WHERE p.ativo = 1
  `;
  const params = [];

  if (q) {
    sql += " AND (p.nome LIKE ? OR p.descricao_curta LIKE ? OR p.marca LIKE ? OR p.sku LIKE ?)";
    const search = `%${q}%`;
    params.push(search, search, search, search);
  }
  if (categoria) {
    sql += " AND p.categoria = ?";
    params.push(categoria);
  }
  if (contexto) {
    sql += " AND p.especialidade = ?";
    params.push(contexto);
  }
  sql += " ORDER BY p.nome ASC, p.id DESC";

  const products = db.prepare(sql).all(...params);
  const categoriasRaw = db
    .prepare(
      `
        SELECT categoria, COUNT(*) AS total
        FROM products
        WHERE ativo = 1
        GROUP BY categoria
        ORDER BY categoria
      `
    )
    .all();
  const categoriaCount = new Map(categoriasRaw.map((row) => [row.categoria, row.total]));
  const categorias = [
    ...TRIAGE_CATEGORIES.map((cat) => ({
      categoria: cat,
      total: categoriaCount.get(cat) || 0
    })),
    ...categoriasRaw.filter((row) => !TRIAGE_CATEGORIES.includes(row.categoria))
  ];
  const especialidades = db
    .prepare("SELECT DISTINCT especialidade FROM products WHERE ativo = 1 AND especialidade IS NOT NULL AND especialidade <> '' ORDER BY especialidade")
    .all();
  const filters = ``;

  const categorySection = categorias.length
    ? `
    <section id="categorias" class="card category-nav">
      <div class="section-head">
        <h2>Categorias ABCDE</h2>
      </div>
      <div class="category-links">
        <a class="category-link ${!categoria ? "active" : ""}" href="/">Todas</a>
        ${categorias
          .map(
            (row) =>
              `<a class="category-link ${row.categoria === categoria ? "active" : ""}" href="/?categoria=${encodeURIComponent(
                row.categoria
              )}" data-cat="${escapeHtml(row.categoria.charAt(0))}"><span class="cat-letter">${escapeHtml(row.categoria.charAt(0))}</span> ${escapeHtml(row.categoria.includes(' - ') ? row.categoria.split(' - ').slice(1).join(' - ') : row.categoria)} <small>${row.total}</small></a>`
          )
          .join("")}
      </div>
    </section>
  `
    : "";

  const cards = products.length
    ? products
        .map(
          (product) => {
            const catLetter = (product.categoria || "").charAt(0).toUpperCase();
            return `
            <article class="product-item ${categoryThemeClass(product.categoria)}">
              <a href="/produto/${encodeURIComponent(product.slug)}" class="product-thumb-link">
                ${product.imagem
                  ? `<img class="product-thumb" src="/images/${escapeHtml(product.imagem)}" alt="${escapeHtml(product.nome)}" loading="lazy" />`
                  : `<div class="product-thumb-placeholder"><span>&#43;</span></div>`}
              </a>
              <div class="pill-row">
                <span class="pill cat-pill" data-cat="${escapeHtml(catLetter)}">${escapeHtml(product.categoria)}</span>
                <span class="pill muted-pill">${escapeHtml(product.especialidade || "Plantão geral")}</span>
              </div>
              <h2><a href="/produto/${encodeURIComponent(product.slug)}">${escapeHtml(product.nome)}</a></h2>
              <p class="product-description">${escapeHtml(product.descricao_curta || "")}</p>
              <div class="price-line">
                <span>${product.total_ofertas} oferta(s)</span>
                <strong>${formatCurrency(product.menor_preco)}</strong>
              </div>
            </article>
          `;
          }
        )
        .join("")
    : `<div class="empty">Nenhum produto encontrado com os filtros selecionados.</div>`;

  return buildBaseLayout({
    title: "Catálogo",
    content: `
      <section class="hero">
        <h1>Equipamentos para o <em>plantonista</em></h1>
        <p>Compare preços de equipamentos essenciais para urgência e emergência, organizados pelo protocolo ABCDE.</p>
      </section>
      ${categorySection}${filters}<section id="produtos" class="catalog-listing">${cards}</section>`
  });
}

function renderProductPage(slug) {
  const product = db
    .prepare(
      `
        SELECT
          p.*
        FROM products p
        WHERE p.slug = ? AND p.ativo = 1
      `
    )
    .get(slug);

  if (!product) {
    return { statusCode: 404, html: buildBaseLayout({ title: "Produto não encontrado", content: "<h1>Produto não encontrado</h1>" }) };
  }

  const offers = db
    .prepare(
      `
        SELECT
          o.id,
          o.url_compra,
          o.preco_centavos,
          o.disponibilidade_texto,
          o.prioridade,
          pr.nome AS partner_nome,
          pr.modelo_afiliado
        FROM product_offers o
        JOIN partners pr ON pr.id = o.partner_id
        WHERE o.product_id = ? AND o.ativo = 1 AND pr.ativo = 1
        ORDER BY o.prioridade ASC, o.preco_centavos ASC
      `
    )
    .all(product.id);

  const offersHtml = offers.length
    ? offers
        .map(
          (offer) => `
            <article class="partner-offer">
              <header>
                <h3>${escapeHtml(offer.partner_nome)}</h3>
                <span class="pill">${escapeHtml(offer.modelo_afiliado || "parceiro")}</span>
              </header>
              <p class="partner-price">${formatCurrency(offer.preco_centavos)}</p>
              <p class="muted">${escapeHtml(offer.disponibilidade_texto || "Disponibilidade não informada")}</p>
              <a class="btn" href="/sair/${offer.id}" rel="nofollow">Ir para a loja parceira</a>
            </article>
          `
        )
        .join("")
    : `<p class="empty">Sem ofertas externas cadastradas no momento.</p>`;

  const lowestOffer = offers.reduce((acc, offer) => {
    if (offer.preco_centavos === null || offer.preco_centavos === undefined) {
      return acc;
    }
    if (acc === null || offer.preco_centavos < acc) {
      return offer.preco_centavos;
    }
    return acc;
  }, null);

  const content = `
    <section class="card product-header">
      <a href="/" class="back">&larr; Voltar ao catálogo</a>
      ${product.imagem
        ? `<div class="product-detail-image"><img src="/images/${escapeHtml(product.imagem)}" alt="${escapeHtml(product.nome)}" /></div>`
        : ""}
      <div class="product-top">
        <div>
          <div class="pill-row">
            <span class="pill">${escapeHtml(product.categoria)}</span>
            <span class="pill muted-pill">${escapeHtml(product.especialidade || "Plantão geral")}</span>
          </div>
          <h1>${escapeHtml(product.nome)}</h1>
          <p class="muted">${escapeHtml(product.descricao_curta || "")}</p>
        </div>
        <aside class="product-summary">
          <span>Menor preço encontrado</span>
          <strong>${formatCurrency(lowestOffer)}</strong>
          <p>${offers.length} parceiro(s) com oferta ativa</p>
          <a class="btn" href="#ofertas">Ver parceiros</a>
        </aside>
      </div>
    </section>

    <section class="product-columns">
      <article class="card tech-sheet">
        <h2>Ficha técnica</h2>
        <dl class="meta-grid">
          <div><dt>SKU</dt><dd>${escapeHtml(product.sku)}</dd></div>
          <div><dt>Categoria</dt><dd>${escapeHtml(product.categoria)}</dd></div>
          <div><dt>Contexto de uso</dt><dd>${escapeHtml(product.especialidade || "Plantão geral")}</dd></div>
          <div><dt>Marca</dt><dd>${escapeHtml(product.marca || "-")}</dd></div>
          <div><dt>Fabricante</dt><dd>${escapeHtml(product.fabricante || "-")}</dd></div>
          <div><dt>Modalidade</dt><dd>${escapeHtml(saleTypeLabel(product.tipo_venda))}</dd></div>
        </dl>
        ${
          product.descricao_longa
            ? `<section class="long-description"><h2>Descrição detalhada</h2><p>${escapeHtml(product.descricao_longa)}</p></section>`
            : ""
        }
      </article>
      <aside id="ofertas" class="card partner-offers">
        <h2>Ofertas de parceiros</h2>
        <p class="muted">Valores e prazos podem variar entre os fornecedores.</p>
        <div class="offers-list">${offersHtml}</div>
      </aside>
    </section>
  `;

  return { statusCode: 200, html: buildBaseLayout({ title: product.nome, content }) };
}

function renderAdminPage(urlObj) {
  const ok = String(urlObj.searchParams.get("ok") || "").trim();
  const erro = String(urlObj.searchParams.get("erro") || "").trim();
  const banner = ok ? { type: "ok", message: ok } : erro ? { type: "error", message: erro } : null;

  const products = db.prepare("SELECT id, sku, nome, categoria, tipo_venda FROM products ORDER BY nome LIMIT 100").all();
  const partners = db.prepare("SELECT id, nome, modelo_afiliado, ativo FROM partners ORDER BY nome").all();

  const content = `
    <section class="card">
      <h1>Admin</h1>
      <p class="muted">Gerencie produtos, parceiros e ofertas.</p>
      <p><a href="/admin/sugestoes">Sugestões</a></p>
      <div class="kpis">
        <div><strong>${db.prepare("SELECT COUNT(*) AS n FROM products WHERE ativo = 1").get().n}</strong><span>Produtos ativos</span></div>
        <div><strong>${db.prepare("SELECT COUNT(*) AS n FROM product_offers WHERE ativo = 1").get().n}</strong><span>Ofertas ativas</span></div>
        <div><strong>${db.prepare("SELECT COUNT(*) AS n FROM outbound_clicks").get().n}</strong><span>Cliques totais</span></div>
      </div>
    </section>
    <section class="admin-grid">
      <article class="card">
        <h2>Novo parceiro</h2>
        <form method="POST" action="/admin/parceiros" class="stack">
          <label>Nome <input name="nome" required /></label>
          <label>URL base <input name="url_base" placeholder="https://..." /></label>
          <label>Modelo afiliado <input name="modelo_afiliado" placeholder="revshare, cupom..." /></label>
          <label>Contato <input name="contato" /></label>
          <button type="submit">Salvar parceiro</button>
        </form>
      </article>

      <article class="card">
        <h2>Novo produto</h2>
        <form method="POST" action="/admin/produtos" enctype="multipart/form-data" class="stack">
          <label>SKU <input name="sku" required /></label>
          <label>Nome <input name="nome" required /></label>
          <label>Categoria (ABCDE) <input name="categoria" required placeholder="ex: A - Airway" /></label>
          <label>Contexto de uso no plantão <input name="especialidade" placeholder="ex: Triagem de pacientes" /></label>
          <label>Marca <input name="marca" /></label>
          <label>Fabricante <input name="fabricante" /></label>
          <label>Fornecedor <input name="fornecedor" /></label>
          <label>Descrição curta <input name="descricao_curta" /></label>
          <label>Descrição longa <textarea name="descricao_longa" rows="4"></textarea></label>
          <label>Custo (R$) <input name="custo_reais" placeholder="0,00" /></label>
          <label>Estoque atual <input name="estoque_atual" value="0" /></label>
          <label>Margem alvo (%) <input name="margem_alvo_percent" value="30" /></label>
          <label>Tipo de venda
            <select name="tipo_venda">
              <option value="external">external</option>
              <option value="dropshipping">dropshipping</option>
              <option value="internal">internal</option>
            </select>
          </label>
          <label>Imagem do produto <input type="file" name="imagem" accept="image/*" /></label>
          <button type="submit">Salvar produto</button>
        </form>
      </article>

      <article class="card">
        <h2>Nova oferta externa</h2>
        <form method="POST" action="/admin/ofertas" class="stack">
          <label>Produto
            <select name="product_id" required>
              <option value="">Selecione...</option>
              ${products
                .map((p) => `<option value="${p.id}">${escapeHtml(`${p.nome} (${p.sku})`)}</option>`)
                .join("")}
            </select>
          </label>
          <label>Parceiro
            <select name="partner_id" required>
              <option value="">Selecione...</option>
              ${partners.map((p) => `<option value="${p.id}">${escapeHtml(p.nome)}</option>`).join("")}
            </select>
          </label>
          <label>URL de compra <input name="url_compra" required placeholder="https://..." /></label>
          <label>Preço (R$) <input name="preco_reais" placeholder="0,00" /></label>
          <label>Disponibilidade <input name="disponibilidade_texto" /></label>
          <label>Prioridade (1 = maior destaque) <input name="prioridade" value="1" /></label>
          <button type="submit">Salvar oferta</button>
        </form>
      </article>

      <article class="card">
        <h2>Importar CSV</h2>
        <p class="muted">Cole o CSV com cabeçalhos como: sku,nome,categoria,especialidade(contexto),marca,fornecedor,custo_reais,estoque_atual,margem_alvo_percent,tipo_venda,descricao_curta,parceiro,url_compra,preco_reais</p>
        <form method="POST" action="/admin/importar-csv" class="stack">
          <label>CSV
            <textarea name="csv_data" rows="12" required placeholder="sku,nome,categoria..."></textarea>
          </label>
          <button type="submit">Importar</button>
        </form>
      </article>

      <article class="card">
        <h2>Upload de imagem</h2>
        <p class="muted">Envie ou atualize a imagem de um produto existente.</p>
        <form method="POST" action="/admin/imagem" enctype="multipart/form-data" class="stack">
          <label>Produto
            <select name="product_id" required>
              <option value="">Selecione...</option>
              ${products
                .map((p) => `<option value="${p.id}">${escapeHtml(`${p.nome} (${p.sku})`)}</option>`)
                .join("")}
            </select>
          </label>
          <label>Imagem <input type="file" name="imagem" accept="image/*" required /></label>
          <button type="submit">Enviar imagem</button>
        </form>
      </article>
    </section>

    <section class="card">
      <h2>Produtos cadastrados</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>SKU</th><th>Nome</th><th>Categoria</th><th>Tipo</th></tr></thead>
          <tbody>
            ${products
              .map(
                (p) =>
                  `<tr><td>${escapeHtml(p.sku)}</td><td>${escapeHtml(p.nome)}</td><td>${escapeHtml(
                    p.categoria
                  )}</td><td>${escapeHtml(p.tipo_venda)}</td></tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;

  return buildBaseLayout({ title: "Admin", content, banner });
}

function handleCreatePartner(form, res) {
  const nome = getFormValue(form, "nome").trim();
  if (!nome) {
    return redirect(res, "/admin?erro=Nome+do+parceiro+%C3%A9+obrigat%C3%B3rio");
  }

  try {
    db.prepare(
      `
        INSERT INTO partners (nome, url_base, modelo_afiliado, contato)
        VALUES (?, ?, ?, ?)
      `
    ).run(
      nome,
      getFormValue(form, "url_base").trim() || null,
      getFormValue(form, "modelo_afiliado").trim() || null,
      getFormValue(form, "contato").trim() || null
    );
    return redirect(res, "/admin?ok=Parceiro+cadastrado+com+sucesso");
  } catch (err) {
    return redirect(res, `/admin?erro=${encodeURIComponent(`Erro ao salvar parceiro: ${err.message}`)}`);
  }
}

function saveImageFile(file, sku) {
  if (!file || !file.filename || !file.data.length) return null;
  const ext = path.extname(file.filename).toLowerCase() || ".jpg";
  const allowed = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
  if (!allowed.includes(ext)) return null;
  const safeSku = slugify(sku) || "produto";
  const filename = `${safeSku}${ext}`;
  if (!fs.existsSync(IMAGES_DIR)) {
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
  }
  fs.writeFileSync(path.join(IMAGES_DIR, filename), file.data);
  return filename;
}

function handleCreateProduct(form, res, imageFile) {
  const sku = getFormValue(form, "sku").trim();
  const nome = getFormValue(form, "nome").trim();
  const categoria = getFormValue(form, "categoria").trim();

  if (!sku || !nome || !categoria) {
    return redirect(res, "/admin?erro=SKU%2C+nome+e+categoria+s%C3%A3o+obrigat%C3%B3rios");
  }

  const existingSku = db.prepare("SELECT id FROM products WHERE sku = ?").get(sku);
  if (existingSku) {
    return redirect(res, "/admin?erro=SKU+j%C3%A1+cadastrado");
  }

  const slug = uniqueSlug(`${nome}-${sku}`);
  const custoCentavos = parseMoneyToCents(getFormValue(form, "custo_reais")) ?? 0;
  const estoque = parseInteger(getFormValue(form, "estoque_atual"), 0);
  const margem = parseFloatNumber(getFormValue(form, "margem_alvo_percent"), 30);
  const tipoVenda = resolveSaleType(getFormValue(form, "tipo_venda"));
  const imagem = saveImageFile(imageFile, sku);

  try {
    db.prepare(
      `
        INSERT INTO products (
          sku, slug, nome, descricao_curta, descricao_longa, categoria, especialidade, marca, fabricante,
          fornecedor, custo_centavos, estoque_atual, margem_alvo_percent, tipo_venda, imagem
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      sku,
      slug,
      nome,
      getFormValue(form, "descricao_curta").trim() || null,
      getFormValue(form, "descricao_longa").trim() || null,
      categoria,
      getFormValue(form, "especialidade").trim() || null,
      getFormValue(form, "marca").trim() || null,
      getFormValue(form, "fabricante").trim() || null,
      getFormValue(form, "fornecedor").trim() || null,
      custoCentavos,
      estoque,
      margem,
      tipoVenda,
      imagem
    );
    return redirect(res, "/admin?ok=Produto+cadastrado+com+sucesso");
  } catch (err) {
    return redirect(res, `/admin?erro=${encodeURIComponent(`Erro ao salvar produto: ${err.message}`)}`);
  }
}

function handleCreateOffer(form, res) {
  const productId = parseInteger(getFormValue(form, "product_id"), 0);
  const partnerId = parseInteger(getFormValue(form, "partner_id"), 0);
  const urlCompra = getFormValue(form, "url_compra").trim();

  if (!productId || !partnerId || !urlCompra) {
    return redirect(res, "/admin?erro=Produto%2C+parceiro+e+URL+s%C3%A3o+obrigat%C3%B3rios");
  }

  try {
    db.prepare(
      `
        INSERT INTO product_offers (
          product_id, partner_id, url_compra, preco_centavos, disponibilidade_texto, prioridade
        )
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(product_id, partner_id, url_compra) DO UPDATE SET
          preco_centavos=excluded.preco_centavos,
          disponibilidade_texto=excluded.disponibilidade_texto,
          prioridade=excluded.prioridade,
          updated_at=CURRENT_TIMESTAMP
      `
    ).run(
      productId,
      partnerId,
      urlCompra,
      parseMoneyToCents(getFormValue(form, "preco_reais")),
      getFormValue(form, "disponibilidade_texto").trim() || null,
      parseInteger(getFormValue(form, "prioridade"), 1)
    );
    return redirect(res, "/admin?ok=Oferta+salva+com+sucesso");
  } catch (err) {
    return redirect(res, `/admin?erro=${encodeURIComponent(`Erro ao salvar oferta: ${err.message}`)}`);
  }
}

function handleUploadImage(form, res, imageFile) {
  const productId = parseInteger(getFormValue(form, "product_id"), 0);
  if (!productId) {
    return redirect(res, "/admin?erro=Selecione+um+produto");
  }
  const product = db.prepare("SELECT sku FROM products WHERE id = ?").get(productId);
  if (!product) {
    return redirect(res, "/admin?erro=Produto+n%C3%A3o+encontrado");
  }
  const filename = saveImageFile(imageFile, product.sku);
  if (!filename) {
    return redirect(res, "/admin?erro=Imagem+inv%C3%A1lida+ou+n%C3%A3o+enviada");
  }
  try {
    db.prepare("UPDATE products SET imagem = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(filename, productId);
    return redirect(res, "/admin?ok=Imagem+atualizada+com+sucesso");
  } catch (err) {
    return redirect(res, `/admin?erro=${encodeURIComponent(`Erro ao salvar imagem: ${err.message}`)}`);
  }
}

function importCsvRows(rows) {
  let created = 0;
  let updated = 0;
  let offers = 0;
  let skipped = 0;

  const selectBySku = db.prepare("SELECT id, slug FROM products WHERE sku = ?");
  const insertProduct = db.prepare(
    `
      INSERT INTO products (
        sku, slug, nome, descricao_curta, descricao_longa, categoria, especialidade, marca, fabricante, fornecedor,
        custo_centavos, estoque_atual, margem_alvo_percent, tipo_venda, imagem
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
  );
  const updateProduct = db.prepare(
    `
      UPDATE products
      SET nome = ?, descricao_curta = ?, descricao_longa = ?, categoria = ?, especialidade = ?, marca = ?,
          fabricante = ?, fornecedor = ?, custo_centavos = ?, estoque_atual = ?, margem_alvo_percent = ?,
          tipo_venda = ?, imagem = COALESCE(?, imagem), updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `
  );
  const upsertOffer = db.prepare(
    `
      INSERT INTO product_offers (
        product_id, partner_id, url_compra, preco_centavos, disponibilidade_texto, prioridade
      )
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(product_id, partner_id, url_compra) DO UPDATE SET
        preco_centavos=excluded.preco_centavos,
        disponibilidade_texto=excluded.disponibilidade_texto,
        prioridade=excluded.prioridade,
        updated_at=CURRENT_TIMESTAMP
    `
  );

  db.exec("BEGIN");
  try {
    for (const row of rows) {
      const sku = String(row.sku || "").trim();
      const nome = String(row.nome || "").trim();
      const categoria = String(row.categoria || "").trim();

      if (!sku || !nome || !categoria) {
        skipped += 1;
        continue;
      }

      const descCurta = String(row.descricao_curta || "").trim() || null;
      const descLonga = String(row.descricao_longa || "").trim() || null;
      const especialidade = String(row.especialidade || "").trim() || null;
      const marca = String(row.marca || "").trim() || null;
      const fabricante = String(row.fabricante || "").trim() || null;
      const fornecedor = String(row.fornecedor || "").trim() || null;
      const custoCentavos =
        parseInteger(row.custo_centavos, Number.NaN) ||
        parseMoneyToCents(row.custo_reais) ||
        0;
      const estoque = parseInteger(row.estoque_atual, 0);
      const margem = parseFloatNumber(row.margem_alvo_percent, 30);
      const tipoVenda = resolveSaleType(row.tipo_venda);

      const imagem = String(row.imagem || "").trim() || null;

      const found = selectBySku.get(sku);
      let productId;
      if (found) {
        updateProduct.run(
          nome,
          descCurta,
          descLonga,
          categoria,
          especialidade,
          marca,
          fabricante,
          fornecedor,
          custoCentavos,
          estoque,
          margem,
          tipoVenda,
          imagem,
          found.id
        );
        productId = found.id;
        updated += 1;
      } else {
        const desiredSlug = row.slug ? String(row.slug).trim() : `${nome}-${sku}`;
        const slug = uniqueSlug(desiredSlug);
        const createdRow = insertProduct.run(
          sku,
          slug,
          nome,
          descCurta,
          descLonga,
          categoria,
          especialidade,
          marca,
          fabricante,
          fornecedor,
          custoCentavos,
          estoque,
          margem,
          tipoVenda,
          imagem
        );
        productId = Number(createdRow.lastInsertRowid);
        created += 1;
      }

      const partnerName = String(row.parceiro || row.partner || "").trim();
      const buyUrl = String(row.url_compra || row.buy_url || "").trim();
      if (partnerName && buyUrl) {
        const partnerId = ensurePartnerByName(partnerName);
        if (partnerId) {
          upsertOffer.run(
            productId,
            partnerId,
            buyUrl,
            parseInteger(row.preco_centavos, Number.NaN) || parseMoneyToCents(row.preco_reais),
            String(row.disponibilidade_texto || "").trim() || null,
            parseInteger(row.prioridade, 1)
          );
          offers += 1;
        }
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return { created, updated, offers, skipped };
}

function handleImportCsv(form, res) {
  const csvData = getFormValue(form, "csv_data");
  if (!csvData.trim()) {
    return redirect(res, "/admin?erro=CSV+vazio");
  }

  try {
    const rows = parseCsv(csvData);
    if (!rows.length) {
      return redirect(res, "/admin?erro=CSV+sem+linhas+v%C3%A1lidas");
    }
    const result = importCsvRows(rows);
    return redirect(
      res,
      `/admin?ok=${encodeURIComponent(
        `Importação concluída: ${result.created} criados, ${result.updated} atualizados, ${result.offers} ofertas, ${result.skipped} ignorados.`
      )}`
    );
  } catch (err) {
    return redirect(res, `/admin?erro=${encodeURIComponent(`Erro na importação: ${err.message}`)}`);
  }
}

function handleOutboundClick(req, res, offerId) {
  const offer = db
    .prepare(
      `
        SELECT o.id, o.url_compra, o.product_id
        FROM product_offers o
        JOIN products p ON p.id = o.product_id
        WHERE o.id = ? AND o.ativo = 1 AND p.ativo = 1
      `
    )
    .get(offerId);

  if (!offer) {
    return sendHtml(
      res,
      404,
      buildBaseLayout({
        title: "Oferta não encontrada",
        content: "<h1>Oferta não encontrada ou inativa.</h1>"
      })
    );
  }

  const ipHeader = req.headers["x-forwarded-for"];
  const ip = Array.isArray(ipHeader) ? ipHeader[0] : String(ipHeader || req.socket.remoteAddress || "");
  db.prepare(
    `
      INSERT INTO outbound_clicks (offer_id, product_id, referrer, user_agent, ip)
      VALUES (?, ?, ?, ?, ?)
    `
  ).run(
    offer.id,
    offer.product_id,
    String(req.headers.referer || ""),
    String(req.headers["user-agent"] || ""),
    ip.slice(0, 100)
  );

  return redirect(res, offer.url_compra);
}

async function handlePost(req, res, pathname) {
  try {
    const contentType = req.headers["content-type"] || "";
    const isMultipart = contentType.includes("multipart/form-data");

    if (isMultipart) {
      const rawBuffer = await readRawBody(req);
      const { fields, files } = parseMultipart(rawBuffer, contentType);
      const form = fields;

      if (pathname === "/admin/produtos") {
        return handleCreateProduct(form, res, files.imagem || null);
      }
      if (pathname === "/admin/imagem") {
        return handleUploadImage(form, res, files.imagem || null);
      }
    }

    const bodyRaw = await readBody(req);
    const form = querystring.parse(bodyRaw);

    if (pathname === "/admin/parceiros") {
      return handleCreatePartner(form, res);
    }
    if (pathname === "/admin/produtos") {
      return handleCreateProduct(form, res, null);
    }
    if (pathname === "/admin/ofertas") {
      return handleCreateOffer(form, res);
    }
    if (pathname === "/admin/importar-csv") {
      return handleImportCsv(form, res);
    }

    return sendHtml(
      res,
      404,
      buildBaseLayout({
        title: "Rota não encontrada",
        content: "<h1>Rota POST não encontrada.</h1>"
      })
    );
  } catch (err) {
    return sendHtml(
      res,
      500,
      buildBaseLayout({
        title: "Erro",
        content: `<h1>Erro ao processar requisição</h1><p>${escapeHtml(err.message)}</p>`
      })
    );
  }
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = urlObj.pathname;

  if (req.method === "GET" && pathname === "/styles.css") {
    return sendCss(res, 200, cssContent);
  }

  if (req.method === "GET" && pathname.startsWith("/images/")) {
    const filename = path.basename(pathname);
    const ext = path.extname(filename).toLowerCase();
    const mime = IMAGE_MIME[ext];
    if (!mime) {
      res.writeHead(404);
      return res.end("Not found");
    }
    const filePath = path.join(IMAGES_DIR, filename);
    try {
      const data = fs.readFileSync(filePath);
      res.writeHead(200, {
        "Content-Type": mime,
        "Cache-Control": "public, max-age=86400"
      });
      return res.end(data);
    } catch (_) {
      res.writeHead(404);
      return res.end("Not found");
    }
  }

  if (req.method === "GET" && pathname === "/") {
    return sendHtml(res, 200, renderCatalogPage(urlObj));
  }

  if (req.method === "GET" && pathname.startsWith("/produto/")) {
    const slug = decodeURIComponent(pathname.replace("/produto/", "").trim());
    const page = renderProductPage(slug);
    return sendHtml(res, page.statusCode, page.html);
  }

  if (req.method === "GET" && pathname.startsWith("/sair/")) {
    const offerId = parseInteger(pathname.replace("/sair/", ""), 0);
    if (!offerId) {
      return sendHtml(
        res,
        400,
        buildBaseLayout({ title: "Parâmetro inválido", content: "<h1>ID de oferta inválido.</h1>" })
      );
    }
    return handleOutboundClick(req, res, offerId);
  }

  if (req.method === "GET" && pathname === "/admin") {
    return sendHtml(res, 200, renderAdminPage(urlObj));
  }

  if (req.method === "GET" && pathname === "/admin/sugestoes") {
    const rows = db.prepare("SELECT titulo, descricao, prioridade, created_at FROM suggestions ORDER BY id DESC").all();
    const prioLabel = { alta: "Alta", media: "Média", baixa: "Baixa" };
    const prioClass = { alta: "theme-airway", media: "theme-breathing", baixa: "theme-disability" };
    const list = rows.length
      ? rows.map(r => `
          <article class="card" style="margin-bottom:1rem;">
            <h3>${escapeHtml(r.titulo)} <span class="badge ${prioClass[r.prioridade] || ""}">${prioLabel[r.prioridade] || r.prioridade}</span></h3>
            <p>${escapeHtml(r.descricao)}</p>
            <p class="muted" style="font-size:0.85rem;">${escapeHtml(r.created_at)}</p>
          </article>`).join("")
      : "<p class='muted'>Nenhuma sugestão ainda.</p>";
    return sendHtml(res, 200, buildBaseLayout({
      title: "Sugestões",
      content: `<section class="card"><h1>Sugestões</h1><p class="muted">Ideias para próximas melhorias do projeto.</p></section>${list}`
    }));
  }

  if (req.method === "POST" && pathname.startsWith("/admin/")) {
    return handlePost(req, res, pathname);
  }

  return sendHtml(
    res,
    404,
    buildBaseLayout({
      title: "Página não encontrada",
      content: "<h1>Página não encontrada.</h1>"
    })
  );
});

server.on("error", (err) => {
  console.error("Erro ao iniciar servidor:", err.message);
  process.exit(1);
});

if (require.main === module) {
  const host = process.env.HOST || "0.0.0.0";
  server.listen(PORT, host, () => {
    console.log(`Servidor iniciado em http://${host === "0.0.0.0" ? "localhost" : host}:${PORT}`);
  });

  process.on("SIGINT", () => {
    db.close();
    process.exit(0);
  });
}

module.exports = {
  db,
  server,
  parseCsv,
  importCsvRows
};
