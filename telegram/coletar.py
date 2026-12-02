"""Lê as mensagens recentes SOMENTE dos grupos escolhidos e envia ao radar.

O repositório é público, e os registros do GitHub Actions também: nunca imprima
mensagens, nomes de grupos, identificadores ou textos de erro.
"""
import asyncio
import json
import os
import re
import sys
import unicodedata
import urllib.request
from datetime import datetime, timedelta, timezone

from telethon import TelegramClient
from telethon.sessions import StringSession

URL = "https://fjlbefddoimogeyssydd.supabase.co/functions/v1/promo-telegram"
URL_GRUPOS = "https://fjlbefddoimogeyssydd.supabase.co/rest/v1/rpc/promo_tg_grupos"
CHAVE_PUBLICA = "sb_publishable_mtYJbQ5uUC-XqibBjtkY5Q_kr-aExN0"  # a mesma que o site usa; sozinha não dá acesso à lista
# Execução agendada olha 6 horas (folga para atrasos). Execução manual ou após atualização olha 48 horas.
# O disparo automático do radar (a cada 30 minutos) pede a busca curta
COMPLETA = os.environ.get("GITHUB_EVENT_NAME") in ("push", "workflow_dispatch") and os.environ.get("BUSCA_COMPLETA") != "false"
JANELA = timedelta(hours=48 if COMPLETA else 6)
# Busca pedida pelo botão do site: no fim, o Discord recebe um resumo mesmo sem oferta nova
MANUAL = COMPLETA and os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
LIMITE_POR_GRUPO = 1500 if COMPLETA else 400


def link(chat, msg_id):
    if getattr(chat, "username", None):
        return f"https://t.me/{chat.username}/{msg_id}"
    if getattr(chat, "broadcast", False) or getattr(chat, "megagroup", False):
        return f"https://t.me/c/{chat.id}/{msg_id}"
    return None


def simples(texto):
    """Só letras e números, sem acentos, emojis, espaços ou maiúsculas."""
    return "".join(c for c in unicodedata.normalize("NFKD", texto or "").casefold() if c.isalnum())


def ler_escolhas(valor):
    """TG_CHATS: um grupo por linha (nome, @usuário, link t.me ou número). Aceita a lista antiga com vírgulas."""
    if re.fullmatch(r"[-\d,\s]+", valor):
        return [x for x in re.split(r"[,\s]+", valor) if x]
    return [x.strip() for x in valor.splitlines() if x.strip()]


def corresponde(escolha, d):
    if escolha.strip().lower() in ("*", "todos"):  # todos os grupos e canais da conta (nunca conversas privadas)
        return bool(d.is_group or d.is_channel)
    if re.fullmatch(r"-?\d+", escolha):
        return d.id == int(escolha)
    if not (d.is_group or d.is_channel):  # nomes nunca selecionam conversas privadas
        return False
    usuario = re.fullmatch(r"(?:@|(?:https?://)?t\.me/)([A-Za-z0-9_]+)/?", escolha)
    if usuario:
        return (getattr(d.entity, "username", None) or "").lower() == usuario.group(1).lower()
    # o nome precisa ser igual (não basta conter), para não ler grupo que não foi escolhido.
    # Um * no fim aceita nomes que começam assim, para nomes longos cortados na tela
    inicio = escolha.endswith("*")
    procurado, nome = simples(escolha), simples(d.name)
    if inicio:
        return len(procurado) >= 12 and nome.startswith(procurado)
    return bool(procurado) and procurado == nome


def enviar(mensagens, chave, fim, lidas=0):
    pedido = urllib.request.Request(
        URL, data=json.dumps({"mensagens": mensagens, "fim": fim, "manual": MANUAL, "lidas": lidas}).encode(),
        headers={"Content-Type": "application/json", "x-telegram-chave": chave},
    )
    with urllib.request.urlopen(pedido, timeout=120) as resposta:
        return json.load(resposta)


def grupos_extras(chave):
    """Grupos guardados no banco do radar, somados aos do TG_CHATS."""
    pedido = urllib.request.Request(
        URL_GRUPOS, data=json.dumps({"chave": chave}).encode(),
        headers={"Content-Type": "application/json", "apikey": CHAVE_PUBLICA},
    )
    try:
        with urllib.request.urlopen(pedido, timeout=30) as resposta:
            return [x for x in json.load(resposta) if isinstance(x, str)]
    except Exception:
        print("Não consegui ler a lista extra de grupos; usando só o TG_CHATS.")
        return []


async def coletar(extras=()):
    # os extras vêm depois, para a posição informada continuar valendo para o TG_CHATS
    escolhas = ler_escolhas(os.environ["TG_CHATS"]) + list(extras)
    client = TelegramClient(StringSession(os.environ["TG_SESSION"]), int(os.environ["TG_API_ID"]),
                            os.environ["TG_API_HASH"], receive_updates=False)
    await client.connect()
    try:
        if not await client.is_user_authorized():
            sys.exit("A sessão do Telegram expirou ou foi encerrada. Rode conectar.py de novo.")
        limite = datetime.now(timezone.utc) - JANELA
        mensagens, lidos, achadas = [], 0, set()
        for d in await client.get_dialogs():
            iguais = {n for n, escolha in enumerate(escolhas) if corresponde(escolha, d)}
            if not iguais:
                continue
            achadas |= iguais
            lidos += 1
            async for m in client.iter_messages(d.entity, limit=LIMITE_POR_GRUPO):
                if m.date < limite:
                    break
                if m.message:
                    mensagens.append({"chat_id": str(d.id), "chat_nome": d.name, "msg_id": m.id,
                                      "texto": m.message[:4000], "link": link(d.entity, m.id), "data": m.date.timestamp()})
        faltando = [n + 1 for n in range(len(escolhas)) if n not in achadas]
        return mensagens, lidos, len(escolhas), faltando
    finally:
        await client.disconnect()


def main():
    extras = grupos_extras(os.environ["RADAR_CHAVE"])
    print(f"Grupos na lista extra: {len(extras)}.")
    mensagens, lidos, total, faltando = asyncio.run(coletar(extras))
    novas = avisos = falhas = 0
    lotes = [mensagens[i:i + 200] for i in range(0, len(mensagens), 200)] or [[]]
    for n, lote in enumerate(lotes, 1):  # o aviso sai só no último lote, com o menor preço de cada produto
        r = enviar(lote, os.environ["RADAR_CHAVE"], fim=n == len(lotes), lidas=len(mensagens))
        novas += r["novas"]
        avisos += r["avisos"]
        falhas += r["falhas"]
    print(f"Grupos lidos: {lidos}. Escolhidos encontrados: {total - len(faltando)}/{total}. "
          f"Mensagens: {len(mensagens)}. Ofertas melhores: {novas}. Avisos: {avisos}. Falhas: {falhas}.")
    if faltando:  # só a posição na lista: o nome não pode aparecer no registro público
        print("Não encontrados, pela posição (TG_CHATS e depois a lista extra):", ", ".join(map(str, faltando)))
    if lidos == 0:
        sys.exit("Nenhum dos grupos escolhidos foi encontrado.")


if __name__ == "__main__":
    try:
        main()
    except Exception as erro:  # só o tipo do erro: o texto pode ter dados pessoais
        sys.exit(f"Falha na coleta: {type(erro).__name__}")
