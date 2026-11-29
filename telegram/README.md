# Conectar o Telegram

A cada 15 minutos (o GitHub pode atrasar), o radar lê as mensagens recentes **somente dos grupos escolhidos**,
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

**Desconectar:** no Telegram, Configurações → Dispositivos → encerre a sessão criada, e apague os Secrets no GitHub.

O GitHub pode desativar agendamentos de repositórios sem atividade por 60 dias; reative na aba Actions.
