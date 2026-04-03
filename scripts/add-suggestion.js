const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const DB_FILE = path.join(__dirname, "..", "data", "catalogo.db");
const db = new DatabaseSync(DB_FILE);

const suggestions = [
  { titulo: "Implementar autenticação com token no /admin", descricao: "Adicionar autenticação de acesso ao painel administrativo usando token simples ou sessão para proteger formulários de cadastro, ofertas e importação CSV contra acessos não autorizados.", prioridade: "alta" },
  { titulo: "Dashboard com métricas de cliques e conversão", descricao: "Criar painel analítico exibindo total de cliques por produto/parceiro/categoria, taxa de conversão estimada e tendências ao longo do tempo usando dados de outbound_clicks.", prioridade: "alta" },
  { titulo: "Otimização SEO: meta tags dinâmicas e sitemap.xml", descricao: "Gerar meta description, Open Graph tags por produto e sitemap.xml automático para melhorar indexação em buscadores e compartilhamento em redes sociais.", prioridade: "alta" },
  { titulo: "Mobile-first redesign da página de produto", descricao: "Otimizar layout móvel da página /produto/:slug com touch-friendly buttons, stack vertical de ofertas e ícones ABCDE maiores para leitura rápida.", prioridade: "alta" },
  { titulo: "Importar histórico de cliques e analisar tendências", descricao: "Criar relatório visual de top produtos/categorias/parceiros por volume de cliques, com filtros de período (últimos 7, 30, 90 dias) para guiar decisões de estoque.", prioridade: "alta" },
  { titulo: "Busca full-text com autocomplete", descricao: "Melhorar a busca atual (texto simples) com indexação full-text e sugestões em tempo real enquanto o usuário digita para encontrar produtos com mais rapidez.", prioridade: "media" },
  { titulo: "Sistema de avaliações e resenhas de produtos", descricao: "Adicionar tabela de resenhas onde usuários podem avaliar sem login e exibir nota média do produto no catálogo para aumentar confiança de médicos.", prioridade: "media" },
  { titulo: "Filtros avançados na página de catálogo", descricao: "Estender os filtros atuais com faixa de preço, disponibilidade, marca, tipo de venda (internal/external) e múltiplos contextos de especialidade.", prioridade: "media" },
  { titulo: "Notificações de mudança de preço e disponibilidade", descricao: "Implementar sistema de alertas por email quando um produto monitorado tem queda de preço ou volta à disponibilidade em um parceiro específico.", prioridade: "media" },
  { titulo: "API REST aberta para parceiros consultarem ofertas", descricao: "Criar endpoints REST simples (GET /api/products, /api/offers) para parceiros consultarem catálogo e construírem integrações sem acessar admin.", prioridade: "media" },
  { titulo: "Bulk actions no admin (editar/ativar múltiplos produtos)", descricao: "Adicionar checkboxes na tabela de produtos do admin para aplicar ações em lote (ativar, desativar, deletar) em vez de um por um.", prioridade: "media" },
  { titulo: "Validação rigorosa ao importar CSV", descricao: "Adicionar validação no importador CSV (SKU duplicado, categoria inválida, preço negativo) com relatório detalhado de erros antes de confirmar inserção.", prioridade: "media" },
  { titulo: "Logging e auditoria de alterações no admin", descricao: "Registrar quem criou/editou/deletou cada produto, parceiro e oferta com timestamp para rastreabilidade e resolução de conflitos.", prioridade: "media" },
  { titulo: "Exportar relatórios em PDF/CSV (métricas e catálogo)", descricao: "Adicionar botão de export no admin para gerar CSV com catálogo completo ou relatório de cliques para análise em Excel.", prioridade: "media" },
  { titulo: "Carrinho persistente com sincronização de preço", descricao: "Implementar carrinho de compra client-side (localStorage) onde médicos adicionam produtos e veem agregação de preços/parceiros antes de sair.", prioridade: "media" },
  { titulo: "Página de comparação de produtos lado-a-lado", descricao: "Permitir que médicos selecionem múltiplos produtos do mesmo tipo e comparem preços, ofertas e especificações lado a lado.", prioridade: "baixa" },
  { titulo: "Suporte a imagens múltiplas por produto", descricao: "Expandir sistema de imagem (atual é 1 só) para galeria de fotos do produto, com upload múltiplo e prévia antes de salvar.", prioridade: "baixa" },
  { titulo: "Expiração automática de ofertas obsoletas", descricao: "Criar job que marca ofertas como inativas se não forem atualizadas há 60+ dias e arquiva cliques antigos para manter banco limpo.", prioridade: "baixa" },
  { titulo: "Página de detalhes de parceiros com histórico", descricao: "Adicionar rota /parceiro/:id mostrando todas as ofertas ativas de um parceiro, taxa média de cliques e modelo de afiliação.", prioridade: "baixa" },
  { titulo: "Gerador de slug customizável para SEO", descricao: "Permitir que admin customize slug do produto (ex: tesoura-de-trauma-best) para melhor SEO ao invés de depender apenas do auto-gerado.", prioridade: "baixa" }
];

// Find how many suggestions already exist to know which one to add next
const count = db.prepare("SELECT COUNT(*) AS n FROM suggestions").get().n;

if (count >= suggestions.length) {
  console.log("Todas as sugestões já foram adicionadas.");
  db.close();
  process.exit(0);
}

const next = suggestions[count];
db.prepare("INSERT INTO suggestions (titulo, descricao, prioridade) VALUES (?, ?, ?)").run(next.titulo, next.descricao, next.prioridade);
console.log(`[${count + 1}/${suggestions.length}] Adicionada: ${next.titulo}`);

db.close();
