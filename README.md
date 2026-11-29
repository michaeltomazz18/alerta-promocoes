# Radar de Promoções

Cadastre o link ou o nome de um produto (busca no Google Shopping via SerpApi) e receba um aviso no Discord quando ele entrar em promoção.

## Resumo diário
Às 08:00 (America/Fortaleza) o radar atualiza os preços, envia o resumo das duas listas no Discord e apaga o resumo anterior.

## Ofertas do Telegram
Passo a passo em [telegram/README.md](telegram/README.md).

## Publicar (GitHub Pages)
Settings → Pages → Source: "Deploy from a branch" → `main` / `(root)`.

## Estrutura
- `index.html`: o site
- `supabase/functions/promo-verificar/`: verifica os preços e avisa no Discord
- `supabase/schema.sql`: tabelas, regras de acesso e agendamento (a cada 3 horas)

O banco divide um projeto Supabase com outro sistema; tudo daqui usa o prefixo `promo_`.
A senha de acesso não fica neste repositório. A chave presente no `index.html` é a chave pública do Supabase.
