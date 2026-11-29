"""Lê as mensagens recentes SOMENTE dos grupos escolhidos e envia ao radar.

O repositório é público, e os registros do GitHub Actions também: nunca imprima
mensagens, nomes de grupos, identificadores ou textos de erro.
"""
import asyncio
import json
import os
import sys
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


def enviar(mensagens, chave):
    pedido = urllib.request.Request(
        URL, data=json.dumps({"mensagens": mensagens}).encode(),
        headers={"Content-Type": "application/json", "x-telegram-chave": chave},
    )
    with urllib.request.urlopen(pedido, timeout=120) as resposta:
        return json.load(resposta)


async def coletar():
    escolhidos = {int(x) for x in os.environ["TG_CHATS"].split(",") if x.strip()}
    client = TelegramClient(StringSession(os.environ["TG_SESSION"]), int(os.environ["TG_API_ID"]),
                            os.environ["TG_API_HASH"], receive_updates=False)
    await client.connect()
    try:
        if not await client.is_user_authorized():
            sys.exit("A sessão do Telegram expirou ou foi encerrada. Rode conectar.py de novo.")
        limite = datetime.now(timezone.utc) - JANELA
        mensagens, lidos = [], 0
        for d in await client.get_dialogs():
            if d.id not in escolhidos:
                continue
            lidos += 1
            async for m in client.iter_messages(d.entity, limit=200):
                if m.date < limite:
                    break
                if m.message:
                    mensagens.append({"chat_id": str(d.id), "chat_nome": d.name, "msg_id": m.id,
                                      "texto": m.message[:4000], "link": link(d.entity, m.id), "data": m.date.timestamp()})
        return mensagens, lidos, len(escolhidos)
    finally:
        await client.disconnect()


def main():
    mensagens, lidos, total = asyncio.run(coletar())
    mensagens.sort(key=lambda m: m.pop("data"), reverse=True)  # mais novas primeiro
    avisos = falhas = 0
    for i in range(0, len(mensagens), 200):
        r = enviar(mensagens[i:i + 200], os.environ["RADAR_CHAVE"])
        avisos += r["avisos"]
        falhas += r["falhas"]
        if r["avisos"] or r["falhas"]:
            break  # o restante fica para a próxima execução, para não inundar o Discord
    print(f"Grupos lidos: {lidos}/{total}. Mensagens: {len(mensagens)}. Avisos: {avisos}. Falhas: {falhas}.")
    if lidos == 0:
        sys.exit("Nenhum dos grupos escolhidos foi encontrado.")


if __name__ == "__main__":
    try:
        main()
    except Exception as erro:  # só o tipo do erro: o texto pode ter dados pessoais
        sys.exit(f"Falha na coleta: {type(erro).__name__}")
