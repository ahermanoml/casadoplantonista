const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const DB_FILE = path.join(__dirname, "..", "data", "catalogo.db");
const db = new DatabaseSync(DB_FILE);

const partners = [
  { nome: "MedShop Brasil", url_base: "https://www.medshopbrasil.com.br", modelo: "revshare" },
  { nome: "Cirurgica Prime", url_base: "https://www.cirurgicaprime.com.br", modelo: "cupom" },
  { nome: "Hospitalar Online", url_base: "https://www.hospitalaronline.com.br", modelo: "afiliado" }
];

const products = [
  {
    sku: "USG-PORT-601",
    nome: "Ultrassom Portátil Point-of-Care",
    categoria: "B - Breathing",
    especialidade: "Avaliação inicial no plantão",
    marca: "Vscan",
    fabricante: "GE HealthCare",
    fornecedor: "Distribuidor Diagnóstico",
    custo: 289000,
    estoque: 0,
    margem: 24,
    tipo: "external",
    desc: "Ultrassom portátil para avaliação rápida à beira-leito em pacientes com quadro agudo."
  },
  {
    sku: "TES-TRA-602",
    nome: "Tesoura de Trauma para Corte de Roupas",
    categoria: "E - Exposure",
    especialidade: "Atendimento imediato",
    marca: "Raptor",
    fabricante: "Leatherman",
    fornecedor: "Distribuidor APH",
    custo: 6500,
    estoque: 0,
    margem: 40,
    tipo: "external",
    desc: "Tesoura resistente para acesso rápido ao paciente em situações de urgência e trauma."
  },
  {
    sku: "ESF-ANA-603",
    nome: "Esfigmomanômetro Aneroide Adulto",
    categoria: "C - Circulation",
    especialidade: "Triagem de pacientes",
    marca: "Premium",
    fabricante: "Accumed-Glicomed",
    fornecedor: "Distribuidor Clínico",
    custo: 8900,
    estoque: 0,
    margem: 35,
    tipo: "external",
    desc: "Aparelho de pressão aneroide para triagem e acompanhamento rápido no plantão."
  },
  {
    sku: "TER-INF-604",
    nome: "Termômetro Infravermelho Clínico",
    categoria: "D - Disability",
    especialidade: "Triagem de pacientes",
    marca: "G-Tech",
    fabricante: "G-Tech",
    fornecedor: "Distribuidor Clínico",
    custo: 7600,
    estoque: 0,
    margem: 36,
    tipo: "external",
    desc: "Termômetro infravermelho para leitura rápida de temperatura em fluxo alto de pacientes."
  }
];

const offers = [
  { sku: "USG-PORT-601", partner: "MedShop Brasil", url: "https://www.medshopbrasil.com.br/ultrassom-portatil-point-of-care", preco: 399000, disponibilidade: "Sob consulta", prioridade: 1 },
  { sku: "USG-PORT-601", partner: "Cirurgica Prime", url: "https://www.cirurgicaprime.com.br/ultrassom-portatil-plantao", preco: 414900, disponibilidade: "Entrega em 7 dias", prioridade: 2 },
  { sku: "TES-TRA-602", partner: "Hospitalar Online", url: "https://www.hospitalaronline.com.br/tesoura-trauma-corte-roupas", preco: 12900, disponibilidade: "Pronta entrega", prioridade: 1 },
  { sku: "ESF-ANA-603", partner: "MedShop Brasil", url: "https://www.medshopbrasil.com.br/esfigmomanometro-aneroide-adulto", preco: 16900, disponibilidade: "Pronta entrega", prioridade: 1 },
  { sku: "TER-INF-604", partner: "Cirurgica Prime", url: "https://www.cirurgicaprime.com.br/termometro-infravermelho-clinico", preco: 14900, disponibilidade: "Pronta entrega", prioridade: 1 }
];

const slugify = (text) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

db.exec("BEGIN");

try {
  const insertPartner = db.prepare(`
    INSERT INTO partners (nome, url_base, modelo_afiliado)
    VALUES (?, ?, ?)
    ON CONFLICT(nome) DO UPDATE SET
      url_base=excluded.url_base,
      modelo_afiliado=excluded.modelo_afiliado,
      updated_at=CURRENT_TIMESTAMP
  `);

  for (const p of partners) {
    insertPartner.run(p.nome, p.url_base, p.modelo);
  }

  const upsertProduct = db.prepare(`
    INSERT INTO products (
      sku, slug, nome, descricao_curta, categoria, especialidade, marca, fabricante, fornecedor,
      custo_centavos, estoque_atual, margem_alvo_percent, tipo_venda
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sku) DO UPDATE SET
      nome=excluded.nome,
      descricao_curta=excluded.descricao_curta,
      categoria=excluded.categoria,
      especialidade=excluded.especialidade,
      marca=excluded.marca,
      fabricante=excluded.fabricante,
      fornecedor=excluded.fornecedor,
      custo_centavos=excluded.custo_centavos,
      estoque_atual=excluded.estoque_atual,
      margem_alvo_percent=excluded.margem_alvo_percent,
      tipo_venda=excluded.tipo_venda,
      ativo=1,
      updated_at=CURRENT_TIMESTAMP
  `);

  for (const p of products) {
    upsertProduct.run(
      p.sku,
      slugify(`${p.nome}-${p.sku}`),
      p.nome,
      p.desc,
      p.categoria,
      p.especialidade,
      p.marca,
      p.fabricante,
      p.fornecedor,
      p.custo,
      p.estoque,
      p.margem,
      p.tipo
    );
  }

  const curatedSkus = products.map((p) => p.sku);
  db.prepare(
    `
      UPDATE products
      SET ativo = 0, updated_at = CURRENT_TIMESTAMP
      WHERE sku NOT IN (${curatedSkus.map(() => "?").join(",")})
    `
  ).run(...curatedSkus);

  db.exec("UPDATE product_offers SET ativo = 0, updated_at = CURRENT_TIMESTAMP");

  const findProduct = db.prepare("SELECT id FROM products WHERE sku = ?");
  const findPartner = db.prepare("SELECT id FROM partners WHERE nome = ?");
  const upsertOffer = db.prepare(`
    INSERT INTO product_offers (
      product_id, partner_id, url_compra, preco_centavos, disponibilidade_texto, prioridade
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(product_id, partner_id, url_compra) DO UPDATE SET
      preco_centavos=excluded.preco_centavos,
      disponibilidade_texto=excluded.disponibilidade_texto,
      prioridade=excluded.prioridade,
      ativo=1,
      updated_at=CURRENT_TIMESTAMP
  `);

  for (const o of offers) {
    const product = findProduct.get(o.sku);
    const partner = findPartner.get(o.partner);
    if (!product || !partner) {
      continue;
    }

    upsertOffer.run(
      product.id,
      partner.id,
      o.url,
      o.preco,
      o.disponibilidade,
      o.prioridade
    );
  }

  db.exec("COMMIT");
  console.log("Seed concluído com sucesso.");
} catch (err) {
  db.exec("ROLLBACK");
  console.error("Erro ao executar seed:", err.message);
  process.exitCode = 1;
}

db.close();
