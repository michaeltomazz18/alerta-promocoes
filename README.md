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

## Modelos parecidos e compras do exterior

- Se o nome tem um número de modelo (ex.: RTX 5070), anúncios da versão Ti, Super, XT, XTX ou GRE só valem se você escreveu isso no nome.
- Lojas do exterior (AliExpress, eBay, Amazon.com, Temu, Shein, Newegg e semelhantes) têm o imposto estimado somado ao preço e aparecem como "importado, com imposto estimado". A conta usa o dólar do dia, imposto federal de 60% menos US$ 20 acima de US$ 50 (sem imposto federal até esse valor) e ICMS de 20%. É uma estimativa: não inclui frete e as regras mudaram em 2026.
