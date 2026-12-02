-- Estrutura do Radar de Promoções (já aplicada no Supabase). O usuário de login não está incluído.
create table public.promo_donos (user_id uuid primary key references auth.users(id) on delete cascade);

create table public.promo_itens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (char_length(nome) between 1 and 150),
  url text not null check (url ~* '^https://' and char_length(url) <= 2000),
  preco_alvo numeric(12,2) check (preco_alvo > 0),
  queda_minima numeric(5,2) not null default 5 check (queda_minima between 1 and 90),
  ativo boolean not null default true,
  preco_referencia numeric(12,2),
  preco_atual numeric(12,2),
  preco_avisado numeric(12,2),
  verificado_em timestamptz,
  erro text,
  criado_em timestamptz not null default now()
);
create table public.promo_precos (
  id bigint generated always as identity primary key,
  item_id uuid not null references public.promo_itens(id) on delete cascade,
  preco numeric(12,2) not null,
  em timestamptz not null default now()
);
create index on public.promo_precos (item_id, em desc);
create table public.promo_config (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  discord_webhook text check (discord_webhook ~ '^https://(discord\.com|discordapp\.com)/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$')
);
create table public.promo_segredo (id int primary key default 1 check (id = 1), valor text not null);
insert into public.promo_segredo (valor) values (encode(extensions.gen_random_bytes(32),'hex'));

alter table public.promo_donos enable row level security;
alter table public.promo_itens enable row level security;
alter table public.promo_precos enable row level security;
alter table public.promo_config enable row level security;
alter table public.promo_segredo enable row level security;
revoke all on public.promo_segredo, public.promo_donos, public.promo_itens, public.promo_precos, public.promo_config from anon;
revoke all on public.promo_segredo from authenticated;

create policy "promo ve proprio dono" on public.promo_donos for select to authenticated using (user_id = (select auth.uid()));
create policy "promo itens do dono" on public.promo_itens for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.promo_donos d where d.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.promo_donos d where d.user_id = (select auth.uid())));
create policy "promo historico do dono" on public.promo_precos for select to authenticated
  using (exists (select 1 from public.promo_itens i where i.id = item_id and i.user_id = (select auth.uid())));
create policy "promo config do dono" on public.promo_config for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.promo_donos d where d.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.promo_donos d where d.user_id = (select auth.uid())));

-- Agendamento (pg_cron + pg_net). Troque o endereço se mudar de projeto.
select cron.schedule('promo-verificar-precos', '17 */3 * * *', $$
  select net.http_post(
    url := 'https://fjlbefddoimogeyssydd.supabase.co/functions/v1/promo-verificar',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select valor from public.promo_segredo where id = 1)),
    body := '{}'::jsonb, timeout_milliseconds := 120000);
$$);

-- Busca por nome
alter table public.promo_itens alter column url drop not null;
alter table public.promo_itens add column oferta_loja text, add column oferta_titulo text, add column oferta_url text;
alter table public.promo_itens add constraint promo_busca_exige_alvo check (url is not null or preco_alvo is not null);
alter table public.promo_config add column serpapi_key text check (serpapi_key ~ '^[A-Za-z0-9]{20,128}$');

-- Preço-alvo passa a ser opcional também na busca por nome (comparação com o histórico)
alter table public.promo_itens drop constraint promo_busca_exige_alvo;

-- Análise automática (a coluna queda_minima deixou de ser usada)
alter table public.promo_itens add column analise text;

-- Duas abas de pesquisa no mesmo acesso
alter table public.promo_itens add column lista text not null default 'minhas' check (lista in ('minhas','sarah'));

-- Resumo diário no Discord às 08:00 (America/Fortaleza)
alter table public.promo_itens add column preco_em timestamptz, add column veredito text;
create table public.promo_resumo (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mensagens text[] not null default '{}',
  enviado_em timestamptz
);
alter table public.promo_resumo enable row level security;
revoke all on public.promo_resumo from anon, authenticated;
select cron.schedule('promo-resumo-diario', '0 11 * * *', $$
  select net.http_post(
    url := 'https://fjlbefddoimogeyssydd.supabase.co/functions/v1/promo-verificar',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select valor from public.promo_segredo where id = 1)),
    body := '{"resumo":true}'::jsonb, timeout_milliseconds := 150000);
$$);

-- Termo de busca que funcionou por último (economiza cota)
alter table public.promo_itens add column termo_busca text;

-- Ofertas do Telegram
alter table public.promo_config add column telegram_chave text unique check (telegram_chave ~ '^[a-f0-9]{64}$');
create table public.promo_tg_vistos (
  user_id uuid not null references auth.users(id) on delete cascade,
  chat_id text not null,
  msg_id bigint not null,
  item_id uuid not null references public.promo_itens(id) on delete cascade,
  preco numeric not null,
  criado_em timestamptz not null default now(),
  primary key (user_id, chat_id, msg_id, item_id)
);
alter table public.promo_tg_vistos enable row level security;
revoke all on public.promo_tg_vistos from anon, authenticated;

-- Ofertas do Telegram no site
alter table public.promo_tg_vistos
  add column chat_nome text, add column link text, add column titulo text,
  add column veredito text, add column avisos text, add column oculto boolean not null default false;
create policy promo_tg_ler on public.promo_tg_vistos for select to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.promo_donos d where d.user_id = auth.uid()));
create policy promo_tg_ocultar on public.promo_tg_vistos for update to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.promo_donos d where d.user_id = auth.uid()))
  with check (user_id = auth.uid());
grant select on public.promo_tg_vistos to authenticated;
grant update (oculto) on public.promo_tg_vistos to authenticated;

-- Lista extra de grupos do Telegram
alter table public.promo_config add column telegram_grupos text;
create function public.promo_tg_grupos(chave text) returns setof text
language sql stable security definer set search_path = '' as $$
  select btrim(g) from public.promo_config c, regexp_split_to_table(c.telegram_grupos, E'\n') g
  where chave ~ '^[a-f0-9]{64}$' and c.telegram_chave = chave and btrim(g) <> ''
$$;
revoke all on function public.promo_tg_grupos(text) from public;
grant execute on function public.promo_tg_grupos(text) to anon;

-- Aviso do Telegram só para a melhor oferta
alter table public.promo_tg_vistos add column notificado boolean not null default true;

-- Pesquisas separadas por pessoa
alter table public.promo_itens drop constraint promo_itens_lista_check;
update public.promo_itens set lista = case lista when 'minhas' then 'Keven' when 'sarah' then 'Sarah' else lista end;
alter table public.promo_itens alter column lista set default 'Keven';
alter table public.promo_itens add constraint promo_itens_lista_check
  check (char_length(lista) between 1 and 40 and lista = btrim(lista) and lista !~ '[[:cntrl:]]');

-- Melhor momento para comprar e busca no Telegram a cada 30 minutos
alter table public.promo_itens add column momento_preco numeric, add column momento_em timestamptz;
alter table public.promo_config add column github_token text
  check (github_token is null or github_token ~ '^(github_pat_|ghp_)[A-Za-z0-9_]{20,250}$');
create function public.promo_disparar_telegram() returns void
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://api.github.com/repos/michaeltomazz18/alerta-promocoes/actions/workflows/telegram.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || c.github_token, 'Accept', 'application/vnd.github+json',
      'Content-Type', 'application/json', 'User-Agent', 'radar-de-promocoes'),
    body := '{"ref":"main","inputs":{"completa":"false"}}'::jsonb)
  from public.promo_config c join public.promo_donos d on d.user_id = c.user_id
  where c.github_token is not null limit 1
$$;
revoke all on function public.promo_disparar_telegram() from public, anon, authenticated;
select cron.schedule('promo-telegram-30min', '2,32 * * * *', 'select public.promo_disparar_telegram()');

-- Botão "Buscar no Telegram agora": o envio ocorre depois do commit, por isso o status é lido em outra chamada
create function public.promo_buscar_telegram() returns text
language plpgsql security definer set search_path = '' as $$
declare t text; pedido bigint;
begin
  if not exists (select 1 from public.promo_donos where user_id = auth.uid()) then raise exception 'não autorizado'; end if;
  select github_token into t from public.promo_config where user_id = auth.uid();
  if t is null then return 'sem_chave'; end if;
  pedido := net.http_post(
    url := 'https://api.github.com/repos/michaeltomazz18/alerta-promocoes/actions/workflows/telegram.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || t, 'Accept', 'application/vnd.github+json',
      'Content-Type', 'application/json', 'User-Agent', 'radar-de-promocoes'),
    body := '{"ref":"main","inputs":{"completa":"true"}}'::jsonb);
  return pedido::text;
end $$;
revoke all on function public.promo_buscar_telegram() from public, anon;
grant execute on function public.promo_buscar_telegram() to authenticated;
create function public.promo_buscar_status(pedido bigint) returns int
language sql security definer set search_path = '' as $$
  select status_code from net._http_response r
  where r.id = pedido and exists (select 1 from public.promo_donos where user_id = auth.uid())
$$;
revoke all on function public.promo_buscar_status(bigint) from public, anon;
grant execute on function public.promo_buscar_status(bigint) to authenticated;
