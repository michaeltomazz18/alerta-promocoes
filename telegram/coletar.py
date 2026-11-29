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
JANELA = timedelta(hours=6)  # folga para atrasos do agendamento; o radar ignora o que já avisou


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
    if re.fullmatch(r"-?\d+", escolha):
        return d.id == int(escolha)
    if not (d.is_group or d.is_channel):  # nomes nunca selecionam conversas privadas
        return False
    usuario = re.fullmatch(r"(?:@|(?:https?://)?t\.me/)([A-Za-z0-9_]+)/?", escolha)
    if usuario:
        return (getattr(d.entity, "username", None) or "").lower() == usuario.group(1).lower()
    # o nome precisa ser igual (não basta conter), para não ler grupo que não foi escolhido
    return bool(simples(escolha)) and simples(escolha) == simples(d.name)


def enviar(mensagens, chave):
    pedido = urllib.request.Request(
        URL, data=json.dumps({"mensagens": mensagens}).encode(),
        headers={"Content-Type": "application/json", "x-telegram-chave": chave},
    )
    with urllib.request.urlopen(pedido, timeout=120) as resposta:
        return json.load(resposta)


async def coletar():
    escolhas = ler_escolhas(os.environ["TG_CHATS"])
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
            async for m in client.iter_messages(d.entity, limit=200):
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
    mensagens, lidos, total, faltando = asyncio.run(coletar())
    mensagens.sort(key=lambda m: m.pop("data"), reverse=True)  # mais novas primeiro
    avisos = falhas = 0
    for i in range(0, len(mensagens), 200):
        r = enviar(mensagens[i:i + 200], os.environ["RADAR_CHAVE"])
        avisos += r["avisos"]
        falhas += r["falhas"]
        if r["avisos"] or r["falhas"]:
            break  # o restante fica para a próxima execução, para não inundar o Discord
    print(f"Grupos lidos: {lidos}. Escolhidos encontrados: {total - len(faltando)}/{total}. "
          f"Mensagens: {len(mensagens)}. Avisos: {avisos}. Falhas: {falhas}.")
    if faltando:  # só a posição na lista: o nome não pode aparecer no registro público
        print("Não encontrados, pela posição no TG_CHATS:", ", ".join(map(str, faltando)))
    if lidos == 0:
        sys.exit("Nenhum dos grupos escolhidos foi encontrado.")


if __name__ == "__main__":
    try:
        main()
    except Exception as erro:  # só o tipo do erro: o texto pode ter dados pessoais
        sys.exit(f"Falha na coleta: {type(erro).__name__}")
