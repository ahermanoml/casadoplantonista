PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL UNIQUE,
  url_base TEXT,
  modelo_afiliado TEXT,
  contato TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  descricao_curta TEXT,
  descricao_longa TEXT,
  categoria TEXT NOT NULL,
  especialidade TEXT,
  marca TEXT,
  fabricante TEXT,
  fornecedor TEXT,
  custo_centavos INTEGER NOT NULL DEFAULT 0,
  estoque_atual INTEGER NOT NULL DEFAULT 0,
  margem_alvo_percent REAL NOT NULL DEFAULT 30,
  tipo_venda TEXT NOT NULL DEFAULT 'external' CHECK (tipo_venda IN ('external', 'internal', 'dropshipping')),
  imagem TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  partner_id INTEGER NOT NULL,
  url_compra TEXT NOT NULL,
  preco_centavos INTEGER,
  moeda TEXT NOT NULL DEFAULT 'BRL',
  disponibilidade_texto TEXT,
  prioridade INTEGER NOT NULL DEFAULT 100,
  ativo INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE CASCADE,
  UNIQUE (product_id, partner_id, url_compra)
);

CREATE TABLE IF NOT EXISTS outbound_clicks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  clicked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  referrer TEXT,
  user_agent TEXT,
  ip TEXT,
  FOREIGN KEY (offer_id) REFERENCES product_offers(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_products_categoria ON products (categoria);
CREATE INDEX IF NOT EXISTS idx_products_especialidade ON products (especialidade);
CREATE INDEX IF NOT EXISTS idx_products_tipo_venda ON products (tipo_venda);
CREATE INDEX IF NOT EXISTS idx_offers_product ON product_offers (product_id, ativo);
CREATE INDEX IF NOT EXISTS idx_clicks_offer ON outbound_clicks (offer_id);
CREATE INDEX IF NOT EXISTS idx_clicks_product ON outbound_clicks (product_id);

CREATE TABLE IF NOT EXISTS suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT NOT NULL,
  descricao TEXT NOT NULL,
  prioridade TEXT NOT NULL DEFAULT 'media' CHECK (prioridade IN ('alta', 'media', 'baixa')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

