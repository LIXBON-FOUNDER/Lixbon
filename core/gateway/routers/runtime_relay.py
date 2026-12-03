"""Relay efímero para el Core persistente. Solo el Core interpreta los sobres."""

from __future__ import annotations

import asyncio
import hashlib
import re
import secrets
from dataclasses import dataclass, field

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from fastapi import APIRouter, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import Response

from core.security.auth import ACCESS_TOKEN_PREFIX, authenticate, es_sesion, get_bearer_token

router = APIRouter(prefix="/api/remote/runtimes")

MAX_REQUEST_BYTES = 256 * 1024
MAX_RESPONSE_BYTES = 4 * 1024 * 1024
MAX_IN_FLIGHT = 8
MAX_HOSTS = 12
AUTH_SECONDS = 8
CALL_SECONDS = 25
HOST_SECONDS = 15 * 60
DOMAIN = "lixbon-runtime-relay-v1"
DEVICE_CLIENTS = {"desktop", "cli", "mobile"}
RESPONSE_HEADERS = {"Cache-Control": "no-store"}

_HOST_ID = re.compile(r"[a-zA-Z0-9._-]{1,200}")
_FINGERPRINT = re.compile(r"[0-9a-f]{64}")
_RID_BYTES = 16


@dataclass
class _Host:
    authorization: str = field(repr=False)
    outbound: asyncio.Queue[tuple[bytes, bytes]] = field(default_factory=lambda: asyncio.Queue(MAX_IN_FLIGHT), repr=False)
    pending: dict[bytes, asyncio.Future[bytes | None]] = field(default_factory=dict, repr=False)

    def disconnect(self) -> None:
        for item in self.pending.values():
            if not item.done():
                item.set_result(None)
        self.pending.clear()


# Identidad de la cuenta, identificador estable y huella de la clave verificada.
_hosts: dict[tuple[int, str, str], _Host] = {}


def _destination(host_id: str, fingerprint: str) -> None:
    if not _HOST_ID.fullmatch(host_id) or not _FINGERPRINT.fullmatch(fingerprint):
        raise HTTPException(status_code=404, detail="host_unknown")


def _device(authorization: str | None, *, host: bool = False) -> int:
    token = get_bearer_token(authorization)
    if not token or not token.startswith(ACCESS_TOKEN_PREFIX) or len(token) > 200:
        raise HTTPException(status_code=401, detail="device_session_required")
    auth = authenticate(None, authorization, rate_limit=not host)
    client = auth.get("client")
    if not es_sesion(auth) or client not in ({"desktop"} if host else DEVICE_CLIENTS):
        raise HTTPException(status_code=403, detail="device_session_forbidden")
    return auth["id"]


def _verify(host_id: str, fingerprint: str, nonce: str, data: bytes) -> bool:
    # La respuesta binaria contiene exclusivamente clave pública de 32 bytes y firma de 64.
    if len(data) != 96:
        return False
    public_key, signature = data[:32], data[32:]
    if hashlib.sha256(public_key).hexdigest() != fingerprint:
        return False
    message = f"{DOMAIN}\n{host_id}\n{fingerprint}\n{nonce}".encode("ascii")
    try:
        Ed25519PublicKey.from_public_bytes(public_key).verify(signature, message)
    except (ValueError, InvalidSignature):
        return False
    return True


async def _send_to_host(ws: WebSocket, host: _Host) -> None:
    while True:
        rid, payload = await host.outbound.get()
        if rid in host.pending:
            await ws.send_bytes(rid + payload)


async def _read_host(ws: WebSocket, host: _Host) -> None:
    while True:
        try:
            frame = await ws.receive_bytes()
        except KeyError:
            await ws.close(code=4400, reason="invalid_frame")
            return
        if not _RID_BYTES < len(frame) <= _RID_BYTES + MAX_RESPONSE_BYTES:
            await ws.close(code=4400, reason="invalid_frame")
            return
        result = host.pending.get(frame[:_RID_BYTES])
        if result is not None and not result.done():
            result.set_result(frame[_RID_BYTES:])


@router.websocket("/{host_id}/{fingerprint}/host")
async def runtime_host(ws: WebSocket, host_id: str, fingerprint: str) -> None:
    await ws.accept()
    authorization = ws.headers.get("authorization")
    try:
        _destination(host_id, fingerprint)
        user_id = await asyncio.to_thread(_device, authorization, host=True)
    except HTTPException as error:
        await ws.close(code=4400 + error.status_code % 100, reason=str(error.detail))
        return

    nonce = secrets.token_hex(32)
    try:
        await ws.send_json({"v": 1, "challenge": nonce})
        proof = await asyncio.wait_for(ws.receive_bytes(), AUTH_SECONDS)
    except (TimeoutError, KeyError):
        await ws.close(code=4400, reason="invalid_proof")
        return
    except WebSocketDisconnect:
        return
    if not _verify(host_id, fingerprint, nonce, proof):
        await ws.close(code=4403, reason="invalid_proof")
        return

    key = (user_id, host_id, fingerprint)
    if key in _hosts or sum(user == user_id for user, _host, _key in _hosts) >= MAX_HOSTS:
        await ws.close(code=4409, reason="host_connected_or_limit")
        return
    host = _Host(authorization)
    _hosts[key] = host
    tasks = []
    try:
        await ws.send_json({"v": 1, "ready": True})
        tasks = [asyncio.create_task(_send_to_host(ws, host)), asyncio.create_task(_read_host(ws, host))]
        done, _ = await asyncio.wait(tasks, timeout=HOST_SECONDS, return_when=asyncio.FIRST_COMPLETED)
        if not done:
            await ws.close(code=1000, reason="renew_device_session")
    except (WebSocketDisconnect, OSError):
        pass
    finally:
        _hosts.pop(key, None)
        host.disconnect()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


@router.post("/{host_id}/{fingerprint}/rpc")
async def runtime_rpc(
    request: Request,
    host_id: str,
    fingerprint: str,
    authorization: str | None = Header(default=None),
) -> Response:
    user_id = await asyncio.to_thread(_device, authorization)
    _destination(host_id, fingerprint)
    key = (user_id, host_id, fingerprint)
    host = _hosts.get(key)
    if host is None:
        raise HTTPException(status_code=409, detail="host_offline")
    # Revocar la sesión del anfitrión impide el siguiente envío, incluso con su
    # conexión abierta. El cliente también autentica cada solicitud HTTP.
    try:
        await asyncio.to_thread(_device, host.authorization, host=True)
    except HTTPException:
        raise HTTPException(status_code=409, detail="host_offline") from None

    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > MAX_REQUEST_BYTES:
            raise HTTPException(status_code=413, detail="runtime_frame_too_large")
        payload.extend(chunk)
    if not payload:
        raise HTTPException(status_code=400, detail="runtime_frame_empty")
    if _hosts.get(key) is not host:
        raise HTTPException(status_code=409, detail="host_offline")
    if len(host.pending) >= MAX_IN_FLIGHT or host.outbound.full():
        raise HTTPException(status_code=429, detail="runtime_backpressure")

    rid = secrets.token_bytes(_RID_BYTES)
    result = asyncio.get_running_loop().create_future()
    host.pending[rid] = result
    try:
        host.outbound.put_nowait((rid, bytes(payload)))
        reply = await asyncio.wait_for(result, CALL_SECONDS)
    except TimeoutError:
        raise HTTPException(status_code=504, detail="runtime_timeout") from None
    finally:
        host.pending.pop(rid, None)
    if reply is None:
        raise HTTPException(status_code=409, detail="host_offline")
    return Response(reply, media_type="application/octet-stream", headers=RESPONSE_HEADERS)
