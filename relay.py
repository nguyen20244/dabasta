"""Local AI Debate Relay. Run with Python 3.10+ and websockets 16."""
import asyncio
import json
import re
import secrets
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

clients = {}
code = secrets.token_urlsafe(18)


async def deliver(ws, data):
    try:
        await ws.send(json.dumps(data, ensure_ascii=False))
    except ConnectionClosed:
        pass


async def update():
    peers = {key: tabs for key, (_, tabs) in clients.items()}
    for key, (ws, _) in list(clients.items()):
        await deliver(ws, dict(peers=peers, me=key))


async def handle(ws):
    key = secrets.token_hex(6)
    try:
        if not secrets.compare_digest(await asyncio.wait_for(ws.recv(), 8), code):
            return
        clients[key] = (ws, [])
        await update()
        async for raw in ws:
            msg = json.loads(raw)
            if not isinstance(msg, dict):
                continue
            if "tabs" in msg:
                if not isinstance(msg["tabs"], list) or len(msg["tabs"]) > 20:
                    continue
                clients[key] = (ws, msg["tabs"])
                await update()
            elif msg.get("to") in clients:
                msg["source"] = key
                await deliver(clients[msg["to"]][0], msg)
            elif "request" in msg:
                await deliver(ws, dict(source=msg["to"], reply=msg["request"],
                                       result=dict(ok=False, error="Mất kết nối trình duyệt.")))
    except (ConnectionClosed, TimeoutError, ValueError, TypeError, KeyError):
        pass
    finally:
        if clients.pop(key, None):
            await update()


async def main():
    async with serve(handle, "127.0.0.1", 8767, max_size=256 * 1024,
                     origins=[re.compile(r"chrome-extension://[a-p]{32}")]):
        print("Mã ghép nối:", code, flush=True)
        await asyncio.Future()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
