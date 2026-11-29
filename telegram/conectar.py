"""Rode UMA vez, em um terminal só seu, para gerar os valores que vão nos Secrets do GitHub."""
import secrets
from getpass import getpass

from telethon.sessions import StringSession
from telethon.sync import TelegramClient

api_id = int(input("api_id: ").strip())
api_hash = getpass("api_hash (não aparece ao digitar): ").strip()

# O Telethon pede o telefone, o código recebido no Telegram e, se houver, a senha de duas etapas
with TelegramClient(StringSession(), api_id, api_hash) as client:
    grupos = [d for d in client.get_dialogs() if d.is_group or d.is_channel]
    for n, d in enumerate(grupos, 1):
        print(f"{n:3}. {d.name}")
    while True:
        try:
            escolhidos = {int(x) for x in input("\nNúmeros dos grupos de OFERTAS, separados por vírgula: ").split(",") if x.strip()}
            if escolhidos and all(1 <= n <= len(grupos) for n in escolhidos):
                break
        except ValueError:
            pass
        print("Use apenas números da lista.")
    print("\nSó estes serão lidos:", ", ".join(grupos[n - 1].name for n in sorted(escolhidos)))
    print("\nCrie estes Secrets no GitHub. NÃO envie esses valores a ninguém.\n")
    print("TG_API_ID   = o seu api_id")
    print("TG_API_HASH = o seu api_hash")
    print("TG_CHATS    =", ",".join(str(grupos[n - 1].id) for n in sorted(escolhidos)))
    print("TG_SESSION  =", client.session.save())
    print("RADAR_CHAVE =", secrets.token_hex(32))
    print("\nCole o mesmo RADAR_CHAVE no site, em 'Ofertas do Telegram'. Depois limpe o terminal.")
