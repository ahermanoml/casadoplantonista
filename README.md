# Casa do Plantonista (MVP Catálogo)

MVP de e-commerce médico em **português**, iniciado como **catálogo com redirecionamento para parceiros**.

Objetivo desta fase:
- Validar demanda por produto e categoria.
- Medir cliques de saída por produto/parceiro.
- Estruturar dados para migrar depois para venda própria (`internal`) ou `dropshipping`.
- Focar no público de **médicos plantonistas em situações de urgência**.

## Stack
- Node.js 24+
- HTTP nativo (`node:http`)
- SQLite nativo (`node:sqlite`)
- Sem dependências externas

## Como rodar
```bash
npm run db:init
npm run db:seed
npm start
```

Aplicação:
- Catálogo: `http://localhost:3000/`
- Admin: `http://localhost:3000/admin`

## O que já está implementado
- Catálogo público com filtros por busca, categoria e contexto de plantão.
- Página de produto com detalhes e ofertas externas.
- Rota de saída `/sair/:offerId` que:
  - registra clique em `outbound_clicks`
  - redireciona para o parceiro
- Admin MVP:
  - cadastro de parceiros
  - cadastro de produtos
  - cadastro de ofertas externas
  - importação CSV via textarea
- Banco com campos de operação futura:
  - `sku`, `fornecedor`, `custo_centavos`, `estoque_atual`, `margem_alvo_percent`, `tipo_venda`

## Estrutura de categorias
- O catálogo público usa categorias no padrão **ABCDE**:
- `A - Airway`
- `B - Breathing`
- `C - Circulation`
- `D - Disability`
- `E - Exposure`

## Produtos anunciados (fase catálogo)
- Ultrassom portátil
- Tesoura para cortar roupas (tesoura de trauma)
- Esfigmomanômetro
- Termômetro

## Modelo de dados (resumo)
- `products`: catálogo principal
- `partners`: sites parceiros
- `product_offers`: links de compra externos por parceiro
- `outbound_clicks`: tracking de tráfego enviado

Schema completo: `db/schema.sql`

## CSV de importação
No admin, cole CSV com cabeçalho. Exemplo:

```csv
sku,nome,categoria,especialidade,marca,fornecedor,custo_reais,estoque_atual,margem_alvo_percent,tipo_venda,descricao_curta,parceiro,url_compra,preco_reais,disponibilidade_texto,prioridade
USG-ABC-001,Ultrassom Portátil Point-of-Care,B - Breathing,Avaliação inicial no plantão,Marca X,Fornecedor Y,"2890,00",0,30,external,Descrição curta,MedShop Brasil,https://parceiro.com/produto-a,"3990,00",Sob consulta,1
```

Colunas aceitas pelo importador:
- `sku` (obrigatório)
- `nome` (obrigatório)
- `categoria` (obrigatório)
- `especialidade`
- `marca`
- `fabricante`
- `fornecedor`
- `descricao_curta`
- `descricao_longa`
- `custo_centavos` ou `custo_reais`
- `estoque_atual`
- `margem_alvo_percent`
- `tipo_venda` (`external`, `internal`, `dropshipping`)
- `slug` (opcional)
- `parceiro` ou `partner`
- `url_compra` ou `buy_url`
- `preco_centavos` ou `preco_reais`
- `disponibilidade_texto`
- `prioridade`

## Próximos passos sugeridos
1. Adicionar autenticação no `/admin`.
2. Expor painel com métricas de clique por produto/parceiro e taxa por categoria.
3. Incluir módulo de estoque real e checkout para produtos selecionados.
