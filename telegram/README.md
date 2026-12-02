# Conectar o Telegram

Para cada produto vale a menor oferta das últimas 48 horas. Só há novo aviso quando surge um preço menor
(ou quando a anterior vence ou é ocultada). Preço suspeito ou mensagem com vários valores não entra nessa disputa.
A execução manual faz uma busca completa das últimas 48 horas.

A cada 30 minutos, se a chave do GitHub estiver salva no site (sem ela, a agenda do GitHub roda a cada 40 a 55 minutos), o radar lê as mensagens recentes **somente dos grupos escolhidos**,
compara com os produtos ativos e avisa no Discord com o nome do produto, o valor e o link da mensagem (quando houver).
As ofertas avisadas também aparecem no site por 48 horas, no cartão do produto (guarda uma linha de título, preço, grupo e link). A comparação usa regras fixas, sem IA, e lê apenas texto (não lê imagens).

**Atenção:** o `TG_SESSION` dá acesso completo à sua conta. Guarde apenas nos Secrets do GitHub.
O Telegram coloca sob observação contas que usam programas não oficiais. Ative a verificação em duas etapas no Telegram e no GitHub.

1. Em https://my.telegram.org → **API development tools**, crie um app e copie `api_id` e `api_hash`.
2. Neste repositório no GitHub: **Code → Codespaces → Create codespace on main**. No terminal:
   ```
   pip install -r telegram/requirements.txt
   python telegram/conectar.py
   ```
   Informe o telefone com +55 e DDD, e o código recebido. **Digite o código só nesse terminal.**
3. No repositório: **Settings → Secrets and variables → Actions → New repository secret**.
   Crie `TG_API_ID`, `TG_API_HASH`, `TG_CHATS`, `TG_SESSION` e `RADAR_CHAVE`.
4. No site, em **Ofertas do Telegram**, cole o `RADAR_CHAVE` e salve. O webhook do Discord também precisa estar salvo.
5. Em **Actions → Ofertas do Telegram → Run workflow**, faça o primeiro teste.
6. Exclua o codespace.

## Adicionar ou trocar grupos
Não precisa fazer login de novo. Em **Settings → Secrets and variables → Actions**, edite `TG_CHATS`
(o ícone de lápis) e escreva **a lista completa, um grupo por linha**: os antigos e os novos.
O GitHub não mostra o valor anterior. Use o nome do grupo como aparece no Telegram (emojis, acentos e
maiúsculas podem ser ignorados) ou `@usuario` / `https://t.me/usuario`, quando houver. Links de convite não funcionam.
Sua conta precisa participar do grupo. Depois, rode **Actions → Ofertas do Telegram → Run workflow**:
o registro mostra quantos foram encontrados e a posição dos que faltaram. Grupos com o mesmo nome são todos lidos.

Além do `TG_CHATS`, o radar lê uma lista extra guardada no banco (`promo_config.telegram_grupos`, um nome por linha;
`*` no fim aceita o começo de um nome longo). Quem controla o banco ou o `RADAR_CHAVE` tem acesso a essa lista.

**Desconectar:** no Telegram, Configurações → Dispositivos → encerre a sessão criada, e apague os Secrets no GitHub.

O GitHub pode desativar agendamentos de repositórios sem atividade por 60 dias; reative na aba Actions.

## Buscar agora e ler todos os grupos

O botão **Buscar no Telegram agora** (no site) inicia uma busca completa das últimas 48 horas e, no fim, envia ao Discord um resumo com a melhor oferta de cada produto (ou "nenhuma oferta encontrada"), mesmo quando não há novidade. Ele usa a chave do GitHub salva no site.
Uma linha `todos` na lista de grupos (TG_CHATS ou a lista extra) lê todos os grupos e canais da conta, nunca conversas privadas. As mensagens não são gravadas: só ficam as ofertas que combinam com seus produtos.

## Melhor momento para comprar

Quando uma oferta das últimas 12 horas fica bem abaixo do preço habitual (site e Telegram juntos, com pelo menos 3 dias anteriores) ou dentro do seu preço-alvo, o Discord recebe o aviso 🟢 **Melhor momento para comprar**. O mesmo preço só é repetido depois de 48 horas.
