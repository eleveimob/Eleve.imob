# ELEVE — Gestão Imobiliária

Sistema interno de gestão da ELEVE. Identidade visual em prata, azul-marinho e preto.

## Módulos

| Menu | Rota |
|---|---|
| Dashboard | `/dashboard` |
| Roleta de atendimento (+ telas `/roleta-live` e `/roleta-tablet`) | `/roleta` |
| Controle de leads | `/controle-leads` |
| Busca em portais | `/busca-imoveis` |
| Certidões | `/certidoes` |
| Documentos | `/documentos` |
| Assinatura eletrônica (+ página pública `/assinar/$token` e `/verificar/$code`) | `/assinaturas` |
| Links úteis | `/links-uteis` |
| Financeiro | `/financeiro` |
| Corretores | `/corretores` |
| Configurações e ajuda | `/configuracoes`, `/ajuda` |

Tecnologia: TanStack Start (React 19, Vite, Tailwind 4) + Supabase (Postgres, Auth, Storage e Edge Functions).

## Rodar localmente

```bash
npm ci
cp .env.example .env.local   # preencha com o projeto Supabase da ELEVE
npm run dev
```

Sem `.env.local` o sistema abre só a tela de login, com o aviso de banco não configurado, e não acessa nenhum servidor.

## Banco de dados (Supabase)

1. Crie um projeto Supabase exclusivo da ELEVE e troque `project_id` em `supabase/config.toml`.
2. Aplique as migrações: `supabase link --project-ref <id>` e `supabase db push`.
3. Publique as funções: `supabase functions deploy`.
4. As migrações definem a conta de administrador (Gestor) pelo e-mail; confira esse e-mail antes de aplicar.

## Marca

- Logo, ícones do app, splash e logos dos PDFs: `node scripts/brand/gerar-marca.mjs` (fonte: `scripts/brand/eleve-icon.svg` + Montserrat).
- Modelos Word de `public/documentos`: `python scripts/brand/rebatizar-docx.py`.
- Cores: `src/styles.css` (a escala `orange-*` do Tailwind está redefinida como azul-marinho; `navy-*` e `prata-*` também existem).

### Dados da empresa a preencher

Os documentos e PDFs usam marcadores até os dados reais serem informados:

- `src/lib/pdfBrand.ts` e `supabase/functions/_shared/proposal/pdfBrand.ts` (`COMPANY`): CNPJ `00.000.000/0000-00`, CRECI `00000-J`, telefone, site e endereço.
- `src/lib/contractSheet/layout.ts` (`SHEET_COMPANY`) e `src/lib/contractSheet/config.ts` (`SIGNERS`): responsáveis que assinam a ficha de contrato.
- `public/documentos/*.docx` e `autorizacao-comercializacao-modelo.pdf`: mesmos marcadores.

## Testes

```bash
npm test        # testes unitários
npx tsc --noEmit
npm run build
```
