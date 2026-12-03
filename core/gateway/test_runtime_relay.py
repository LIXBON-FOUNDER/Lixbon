import asyncio
import hashlib
import json
from contextlib import asynccontextmanager

import httpx
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi import FastAPI, HTTPException

from core.gateway.routers import runtime_relay

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


def bearer(name):
    return {"Authorization": f"Bearer lixbon_at_{name}"}


@pytest.fixture
async def relay(monkeypatch):
    devices = {"desktop": (7, "desktop"), "mobile": (7, "mobile"), "other": (8, "mobile"), "cli": (7, "cli")}

    def authenticate(_cookie, authorization, *, rate_limit):
        pair = devices.get(authorization.removeprefix("Bearer lixbon_at_"))
        if pair is None:
            raise HTTPException(status_code=401, detail="device_session_required")
        user, client = pair
        return {"id": user, "client": client, "auth_via": "session"}

    monkeypatch.setattr(runtime_relay, "authenticate", authenticate)
    monkeypatch.setattr(runtime_relay, "_hosts", {})
    app = FastAPI()
    app.include_router(runtime_relay.router)
    key = Ed25519PrivateKey.generate()
    fingerprint = hashlib.sha256(key.public_key().public_bytes_raw()).hexdigest()
    path = f"/api/remote/runtimes/host-a/{fingerprint}"
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://gateway.test") as client:
        yield app, client, path, key, fingerprint, devices


@asynccontextmanager
async def host_socket(app, path):
    # El HTTP y el WebSocket entran por ASGI en el mismo event loop. Se espera
    # el cierre del handler para comprobar que limpia el registro del relay.
    inbound = asyncio.Queue()
    outbound = asyncio.Queue()
    scope = {
        "type": "websocket", "scheme": "wss", "path": path, "query_string": b"",
        "headers": [(k.lower().encode("ascii"), v.encode("ascii")) for k, v in bearer("desktop").items()],
    }
    task = asyncio.create_task(app(scope, inbound.get, outbound.put))

    async def receive():
        return await asyncio.wait_for(outbound.get(), timeout=5)

    async def send(data):
        await inbound.put({"type": "websocket.receive", "bytes": data})

    try:
        await inbound.put({"type": "websocket.connect"})
        assert (await receive())["type"] == "websocket.accept"
        yield send, receive
    finally:
        await inbound.put({"type": "websocket.disconnect", "code": 1000})
        await asyncio.wait_for(task, timeout=5)


async def accept_host(send, receive, key, fingerprint):
    nonce = json.loads((await receive())["text"])["challenge"]
    message = f"lixbon-runtime-relay-v1\nhost-a\n{fingerprint}\n{nonce}".encode("ascii")
    await send(key.public_key().public_bytes_raw() + key.sign(message))
    assert json.loads((await receive())["text"]) == {"v": 1, "ready": True}


async def test_reenvia_sobres_al_host_y_correlaciona_respuestas_sin_guardarlas(relay):
    app, client, path, key, fingerprint, _devices = relay
    assert (await client.post(f"{path}/rpc", content=b"hello", headers=bearer("mobile"))).status_code == 409
    async with host_socket(app, f"{path}/host") as (send, receive):
        await accept_host(send, receive, key, fingerprint)
        first = asyncio.create_task(client.post(f"{path}/rpc", content=b"hello", headers=bearer("mobile")))
        hello = (await receive())["bytes"]
        second = asyncio.create_task(client.post(f"{path}/rpc", content=b"events", headers=bearer("cli")))
        events = (await receive())["bytes"]
        assert hello[16:] == b"hello" and events[16:] == b"events"
        await send(events[:16] + b"cursor")
        await send(hello[:16] + b"session")
        first, second = await asyncio.wait_for(asyncio.gather(first, second), timeout=5)
        assert first.content == b"session"
        assert second.content == b"cursor"
        assert second.headers["Cache-Control"] == "no-store"
    assert not runtime_relay._hosts


async def test_verifica_clave_del_host_y_aisla_cuentas_y_credenciales_revocadas(relay):
    app, client, path, key, fingerprint, devices = relay
    async with host_socket(app, f"{path}/host") as (send, receive):
        await receive()
        await send(key.public_key().public_bytes_raw() + b"0" * 64)
        assert (await receive())["code"] == 4403

    async with host_socket(app, f"{path}/host") as (send, receive):
        await accept_host(send, receive, key, fingerprint)
        assert (await client.post(f"{path}/rpc", content=b"hello", headers=bearer("other"))).status_code == 409
        assert (await client.post(f"{path}/rpc", content=b"hello")).status_code == 401
        del devices["mobile"]
        assert (await client.post(f"{path}/rpc", content=b"hello", headers=bearer("mobile"))).status_code == 401
        del devices["desktop"]
        assert (await client.post(f"{path}/rpc", content=b"hello", headers=bearer("cli"))).status_code == 409


async def test_acota_la_cola_y_resuelve_solicitudes_cuando_se_desconecta_el_host(relay, monkeypatch):
    app, client, path, key, fingerprint, _devices = relay
    monkeypatch.setattr(runtime_relay, "MAX_IN_FLIGHT", 1)
    async with host_socket(app, f"{path}/host") as (send, receive):
        await accept_host(send, receive, key, fingerprint)
        allocated = asyncio.create_task(client.post(f"{path}/rpc", content=b"hello", headers=bearer("mobile")))
        assert (await receive())["bytes"][16:] == b"hello"
        response = await client.post(f"{path}/rpc", content=b"events", headers=bearer("cli"))
        assert response.status_code == 429
        assert response.json()["detail"] == "runtime_backpressure"
    assert (await asyncio.wait_for(allocated, timeout=5)).json()["detail"] == "host_offline"

    async with host_socket(app, f"{path}/host") as (send, receive):
        await accept_host(send, receive, key, fingerprint)
        response = await client.post(f"{path}/rpc", content=b"z" * (runtime_relay.MAX_REQUEST_BYTES + 1), headers=bearer("mobile"))
        assert response.status_code == 413
