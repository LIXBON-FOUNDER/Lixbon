import hashlib
from concurrent.futures import ThreadPoolExecutor

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from core.gateway.routers import runtime_relay


def bearer(name):
    return {"Authorization": f"Bearer lixbon_at_{name}"}


@pytest.fixture
def relay(monkeypatch):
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
    with TestClient(app) as client:
        yield client, path, key, fingerprint, devices


def accept_host(ws, key, fingerprint):
    nonce = ws.receive_json()["challenge"]
    message = f"lixbon-runtime-relay-v1\nhost-a\n{fingerprint}\n{nonce}".encode("ascii")
    ws.send_bytes(key.public_key().public_bytes_raw() + key.sign(message))
    assert ws.receive_json() == {"v": 1, "ready": True}


def test_reenvia_sobres_al_host_y_correlaciona_respuestas_sin_guardarlas(relay):
    client, path, key, fingerprint, _devices = relay
    assert client.post(f"{path}/rpc", content=b"hello", headers=bearer("mobile")).status_code == 409
    with client.websocket_connect(f"{path}/host", headers=bearer("desktop")) as host:
        accept_host(host, key, fingerprint)
        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(client.post, f"{path}/rpc", content=b"hello", headers=bearer("mobile"))
            hello = host.receive_bytes()
            second = pool.submit(client.post, f"{path}/rpc", content=b"events", headers=bearer("cli"))
            events = host.receive_bytes()
            assert hello[16:] == b"hello" and events[16:] == b"events"
            host.send_bytes(events[:16] + b"cursor")
            host.send_bytes(hello[:16] + b"session")
            assert first.result(5).content == b"session"
            assert second.result(5).content == b"cursor"
            assert second.result().headers["Cache-Control"] == "no-store"
    assert not runtime_relay._hosts


def test_verifica_clave_del_host_y_aisla_cuentas_y_credenciales_revocadas(relay):
    client, path, key, fingerprint, devices = relay
    with client.websocket_connect(f"{path}/host", headers=bearer("desktop")) as wrong:
        wrong.receive_json()
        wrong.send_bytes(key.public_key().public_bytes_raw() + b"0" * 64)
        with pytest.raises(WebSocketDisconnect) as error:
            wrong.receive_json()
        assert error.value.code == 4403

    with client.websocket_connect(f"{path}/host", headers=bearer("desktop")) as host:
        accept_host(host, key, fingerprint)
        assert client.post(f"{path}/rpc", content=b"hello", headers=bearer("other")).status_code == 409
        assert client.post(f"{path}/rpc", content=b"hello").status_code == 401
        del devices["mobile"]
        assert client.post(f"{path}/rpc", content=b"hello", headers=bearer("mobile")).status_code == 401
        del devices["desktop"]
        assert client.post(f"{path}/rpc", content=b"hello", headers=bearer("cli")).status_code == 409


def test_acota_la_cola_y_resuelve_solicitudes_cuando_se_desconecta_el_host(relay, monkeypatch):
    client, path, key, fingerprint, _devices = relay
    monkeypatch.setattr(runtime_relay, "MAX_IN_FLIGHT", 1)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with client.websocket_connect(f"{path}/host", headers=bearer("desktop")) as host:
            accept_host(host, key, fingerprint)
            allocated = pool.submit(client.post, f"{path}/rpc", content=b"hello", headers=bearer("mobile"))
            assert host.receive_bytes()[16:] == b"hello"
            response = client.post(f"{path}/rpc", content=b"events", headers=bearer("cli"))
            assert response.status_code == 429
            assert response.json()["detail"] == "runtime_backpressure"
        assert allocated.result(5).json()["detail"] == "host_offline"

    with client.websocket_connect(f"{path}/host", headers=bearer("desktop")) as host:
        accept_host(host, key, fingerprint)
        response = client.post(f"{path}/rpc", content=b"z" * (runtime_relay.MAX_REQUEST_BYTES + 1), headers=bearer("mobile"))
        assert response.status_code == 413
