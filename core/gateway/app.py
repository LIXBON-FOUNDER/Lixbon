from __future__ import annotations
import mimetypes
import os
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Request, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from core.gateway import deps
from core.gateway.logging_setup import setup_logging
from core.inference.node_transport import new_client
from core.config import ALLOWED_ORIGINS, APP_DESCRIPTION, APP_TITLE, APP_VERSION, LOGS_DIR, WEB_DIST_DIR
from core.persistence.queries import (
    archive_old_inactive_keys,
    init_db,
    purge_expired_sessions,
    purge_remote_sessions,
    sweep_remote_sessions,
    touch_remote_session,
)
from core.security.auth import security_headers_middleware
from core.gateway.routers import admin, admin_panel, ask, attachments, auth, avatar, billing, chat, coding, connectors, conversations, ide_auth, images, installer, keys, nodes_admin, nodes_link, oauth, payments, remote, status, support, team, team_issues, versions, ws_status, monitor, visuals, mcp, skills, espacios
from core.gateway.routers import runtime_relay
from core.sandbox.alcance import AlcanceCodingMiddleware

FOUNDER_URL = "https://founder.lixbon.com"


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Inicializa logging, BD, clientes HTTP y orquestador; los cierra al terminar."""
    setup_logging()
    import logging as _log
    import os as _os
    if _os.getenv("COOKIE_SECURE", "0") != "1":
        _log.getLogger("lixbon").warning(
            "COOKIE_SECURE no está en '1': las cookies de sesión se emiten sin el "
            "flag Secure. Correcto en desarrollo local; en producción (HTTPS) es "
            "obligatorio configurar COOKIE_SECURE=1."
        )
    from core.gateway.email import problema_de_configuracion
    _problema_correo = problema_de_configuracion()
    if _problema_correo:
        # Un correo que no sale no rompe ninguna petición, así que sin este
        # aviso el fallo solo se nota cuando alguien dice que no le llegó nada.
        _log.getLogger("lixbon.email").warning(f"Correo transaccional: {_problema_correo}")
    mimetypes.add_type("application/x-msi", ".msi")
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    init_db()
    versions.sync_versions_to_db()

    deps.http_client_fast = new_client(timeout=10.0)
    deps.http_client_chat = new_client(timeout=120.0)

    deps.orquestador.iniciar()
    _start_archiver_cron()
    status.start_sampler()
    render_stop = None
    if _os.getenv("RENDER_INLINE") == "1":
        from core.gateway.visual_events import bus as _bus
        from core.render.worker import start_inline
        render_stop = start_inline(lambda ev: _bus.publish(ev["visual_id"], ev))

    programador = None
    if _os.getenv("AGENTES_PROGRAMADOS", "1") != "0":
        from core.gateway.agentes import iniciar_programador
        programador = iniciar_programador()

    # Coding: pausa los entornos inactivos y borra los abandonados.
    barrido_coding = None
    if _os.getenv("CODING_BARRIDO", "1") != "0":
        from core.sandbox.ciclo import iniciar_barrido
        barrido_coding = iniciar_barrido()

    yield

    if barrido_coding is not None:
        barrido_coding.cancel()
    if programador is not None:
        programador.cancel()
    if render_stop is not None:
        render_stop.set()

    deps.orquestador.detener()
    if deps.http_client_fast is not None:
        await deps.http_client_fast.aclose()
    if deps.http_client_chat is not None:
        await deps.http_client_chat.aclose()


app = FastAPI(
    title=APP_TITLE,
    version=APP_VERSION,
    description=APP_DESCRIPTION,
    lifespan=lifespan,
    # Swagger/OpenAPI bajo /api/* para dejar libre /docs a la web (lixbon Docs)
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
)

_cors_origins = [o.strip() for o in ALLOWED_ORIGINS.split(",") if o.strip()]
_cors_origins.append("http://localhost:5173")  # Vite dev server
_cors_origins.append("http://localhost:1420")  # Tauri dev (app desktop)
_cors_origins.append("http://tauri.localhost")  # App desktop en Windows (WebView2)
_cors_origins.append("tauri://localhost")  # App desktop en macOS/Linux
_cors_origins.append(FOUNDER_URL)  # Novedades, soporte y /api/ask desde la web pública

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.middleware("http")(security_headers_middleware)
# Alcance del token de los contenedores de Coding (lixbon_ct_): fija por ruta
# qué sesión puede usarlo. ASGI puro: cubre también los WebSockets.
app.add_middleware(AlcanceCodingMiddleware)

app.include_router(auth.router)
app.include_router(ide_auth.router)   # /ide/connect + canje del IDE
app.include_router(team.router)       # /api/team/* + /ws/team (Lixbon Team)
app.include_router(team_issues.router)  # /api/team/* de las issues propias
app.include_router(oauth.router)
app.include_router(connectors.router)  # /api/connectors/*: cuentas externas por usuario (GitHub)
app.include_router(keys.router)
app.include_router(chat.router)
app.include_router(conversations.router)
app.include_router(attachments.router)
app.include_router(avatar.router)
app.include_router(billing.router)
app.include_router(payments.router)
app.include_router(payments.credits_router)
app.include_router(admin_panel.router)
app.include_router(installer.router)
app.include_router(versions.router)
app.include_router(remote.router)
app.include_router(runtime_relay.router)
app.include_router(coding.router)     # /api/coding/*: sesiones de Coding en la nube
app.include_router(ws_status.router)
app.include_router(monitor.router)
app.include_router(status.router)    # /api/status público (página /status)
app.include_router(support.router)   # /api/support: formulario de soporte
app.include_router(ask.router)       # /api/ask: pregunta a lixbon en la FAQ de la portada
app.include_router(nodes_admin.router)
app.include_router(nodes_link.router)
app.include_router(images.router)     # /api/images/* (nodos con modelo de difusión)
app.include_router(visuals.router)    # /api/visuals/* (diseños y piezas con versiones)
app.include_router(mcp.router)        # /mcp: servidor MCP remoto (Visuals para agentes)
app.include_router(skills.router)     # /api/skills/*: catálogo de skills oficiales
app.include_router(espacios.router)   # /api/espacios/*, /api/agentes/*: espacios y agentes programados
app.include_router(admin.router)


def _start_archiver_cron() -> None:
    """Hilo daemon que archiva API keys inactivas cada 24 horas."""
    import logging as _log

    def _run():
        while True:
            time.sleep(86400)
            try:
                n = archive_old_inactive_keys()
                if n:
                    _log.getLogger("lixbon").info(f"[cron] {n} API keys archivadas.")
                m = purge_expired_sessions()
                if m:
                    _log.getLogger("lixbon").info(f"[cron] {m} sesiones expiradas purgadas.")
                # Adjuntos de Team que se subieron y nunca llegaron a un
                # mensaje: alguien eligió una foto y cerró la ventana antes de
                # enviarla. Sin esto el bucket crece para siempre con archivos
                # que no puede ver nadie, que es una factura.
                a = team.purgar_adjuntos_huerfanos()
                if a:
                    _log.getLogger("lixbon").info(f"[cron] {a} adjuntos huérfanos de Team borrados.")
                # Imágenes del chat remoto (adjuntos y show_image): 30 días.
                i = remote.purge_remote_images()
                if i:
                    _log.getLogger("lixbon").info(f"[cron] {i} imágenes de sesiones remotas borradas.")
            except Exception as exc:
                _log.getLogger("lixbon").warning(f"[cron] Error en tareas de mantenimiento: {exc}")

    threading.Thread(target=_run, daemon=True, name="key-archiver").start()

    def _run_remote_sweep():
        # Cadencia corta: marca offline las sesiones /remote cuyo host dejó de
        # dar señales (p.ej. tras un reinicio del gateway) y cierra las viejas.
        # Antes del barrido se refrescan las que siguen enganchadas al hub: el
        # host solo hace touch al publicar eventos, así que un IDE conectado
        # pero sin actividad de chat aparecía "sin conexión" al minuto.
        from core.gateway.remote_hub import hub as _hub

        while True:
            time.sleep(300)
            try:
                for _sid in _hub.live_host_sessions():
                    touch_remote_session(_sid)
                # La app solo lista sesiones vivas: un host que murió sin
                # despedirse (IDE cerrado a la fuerza) se da por terminado a las 2 h.
                sweep_remote_sessions(end_after_h=2)
                purged = purge_remote_sessions()
                if purged:
                    _log.getLogger("lixbon").info(f"[cron] {purged} sesiones remotas inactivas borradas.")
            except Exception as exc:
                _log.getLogger("lixbon").warning(f"[cron] Error en sweep de sesiones remotas: {exc}")

    threading.Thread(target=_run_remote_sweep, daemon=True, name="remote-sweeper").start()


_static_dir = Path(__file__).resolve().parent / "static"
_static_dir.mkdir(parents=True, exist_ok=True)
app.mount("/static", StaticFiles(directory=str(_static_dir)), name="static")

_RUTAS_FOUNDER = {"about", "team", "company", "news", "support", "legal", "donate"}


def destino_web(path_name: str) -> tuple[str, int] | None:
    """La portada y las páginas de empresa viven en founder.lixbon.com (repo
    aparte); lixbon.com/ abre directamente el chat."""
    ruta = path_name.strip("/")
    partes = ruta.split("/")
    # Antes el inglés iba bajo /en. Esas URLs siguen indexadas y, sin esto,
    # devolvían 200 con el shell genérico: 301 a la ruta sin prefijo (o directo
    # a su destino final, para no encadenar redirecciones).
    if partes[0] == "en":
        sin_prefijo = "/".join(partes[1:])
        # lstrip: `/en//evil.com` daría `//evil.com` (o `/\evil.com`), que el navegador
        # toma por otro dominio: open redirect. Siempre un único "/" inicial.
        return destino_web(sin_prefijo) or ("/" + sin_prefijo.lstrip("/\\"), 301)
    es = partes[0] == "es"
    resto = partes[1:] if es else partes
    if not resto or resto == [""]:
        return ("/es/chat" if es else "/chat"), 302
    if resto[0] in _RUTAS_FOUNDER:
        return f"{FOUNDER_URL}/{ruta}", 301
    return None


def archivo_dentro(base: Path, relativa: str) -> Path | None:
    """Archivo regular `relativa` bajo `base`, o None si no existe o se sale de
    `base` (`..`, ruta absoluta, enlace simbólico). `relativa` viene de la URL."""
    raiz = os.path.realpath(base)
    try:
        candidato = os.path.realpath(os.path.join(raiz, relativa))
    except ValueError:  # byte nulo (%00): en Linux realpath lo rechaza en vez de ignorarlo
        return None
    # `raiz + os.sep`: sin el separador, `dist-evil` pasaría por estar "dentro" de `dist`.
    if not candidato.startswith(raiz + os.sep):
        return None
    return Path(candidato) if os.path.isfile(candidato) else None


class _AssetsConHash(StaticFiles):
    """Vite pone el hash del contenido en el nombre, así que un asset nunca
    cambia: se puede cachear para siempre."""

    def file_response(self, *args, **kwargs):
        respuesta = super().file_response(*args, **kwargs)
        respuesta.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return respuesta


if WEB_DIST_DIR.exists():
    app.mount("/assets", _AssetsConHash(directory=str(WEB_DIST_DIR / "assets")), name="assets")

    _prerender_dir = WEB_DIST_DIR / "_prerender"

    @app.get("/{path_name:path}")
    async def serve_frontend(path_name: str, request: Request):
        # /docs y /openapi.json ahora viven bajo /api/*, así que /docs es la SPA
        if path_name.startswith(("api/", "v1/", "ws/", "_prerender/")):
            raise HTTPException(status_code=404, detail="Not Found")
        archivo = archivo_dentro(WEB_DIST_DIR, path_name)
        if archivo:
            return FileResponse(str(archivo))
        destino = destino_web(path_name)
        if destino:
            url, codigo = destino
            if request.url.query:
                url = f"{url}?{request.url.query}"
            return RedirectResponse(url, status_code=codigo)
        # Sin cookie de sesión (buscadores, visitantes nuevos) la página pública
        # va ya renderizada: texto y etiquetas SEO en el HTML, sin esperar al JS.
        # Con sesión se sirve el shell de la SPA: las páginas públicas cambian
        # sus botones según el usuario y no conviene un primer pintado a ciegas.
        if auth.SESSION_COOKIE not in request.cookies:
            estatica = archivo_dentro(_prerender_dir, os.path.join(path_name.strip("/"), "index.html"))
            if estatica:
                return FileResponse(str(estatica), headers={"Cache-Control": "no-cache"})
        # El index es lo único que nombra los assets del despliegue actual. Sin
        # esto el navegador se queda con el de la versión anterior y pide unos
        # archivos que ya no existen: pantalla en blanco tras cada despliegue.
        return FileResponse(str(WEB_DIST_DIR / "index.html"),
                            headers={"Cache-Control": "no-cache"})
