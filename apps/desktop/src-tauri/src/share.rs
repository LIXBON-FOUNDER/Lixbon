//! Compartir la app en desarrollo con un enlace público (Cloudflare Tunnel, sin cuenta).
//!
//! El visitante solo llega al puerto del frontend, a través de un proxy local del IDE:
//! - Todo se reenvía al frontend (`127.0.0.1:<front>`), websockets (HMR) incluidos.
//! - Lo que va a `/__lx_backend/…` se reenvía al backend (`127.0.0.1:<back>`). En cada página
//!   HTML se inyecta un puente que reescribe las llamadas del navegador a
//!   `http://localhost:<back>` (fetch, XHR, WebSocket, EventSource) hacia esa ruta: el frontend
//!   habla con su backend sin que el visitante tenga acceso a ese puerto.
//! - El enlace lleva una llave (`?lx_key=…`): la primera visita la guarda en una cookie y
//!   cualquier petición sin ella recibe 403. Adivinar la URL del túnel no basta.
//! El proxy escucha solo en 127.0.0.1; el túnel es un proceso `cloudflared` que el IDE arranca
//! y para.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

const BACKEND_PREFIX: &str = "/__lx_backend";

#[derive(Clone, Debug)]
struct Route {
    front: u16,
    back: Option<u16>,
    key: String,
}

#[derive(Default)]
pub struct Share {
    proxy_port: Mutex<Option<u16>>,
    route: Arc<Mutex<Option<Route>>>,
    tunnel: Mutex<Option<Child>>,
    url: Arc<Mutex<Option<String>>>,
}

#[derive(Serialize, Clone)]
pub struct ShareStatus {
    active: bool,
    url: Option<String>,
    front: Option<u16>,
    back: Option<u16>,
    cloudflared: Option<String>,
}

// ── Puertos ───────────────────────────────────────────────────────────────

fn is_listening(port: u16) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

/// Qué puertos de la lista tienen algo escuchando en este equipo.
#[tauri::command]
pub fn share_probe(ports: Vec<u16>) -> Vec<(u16, bool)> {
    let handles: Vec<_> = ports.into_iter().take(64).map(|p| thread::spawn(move || (p, is_listening(p)))).collect();
    handles.into_iter().filter_map(|h| h.join().ok()).collect()
}

// ── Proxy ─────────────────────────────────────────────────────────────────

fn read_head(reader: &mut BufReader<TcpStream>) -> Option<Vec<String>> {
    let mut lines = Vec::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).ok()? == 0 { return None; }
        let line = line.trim_end_matches(['\r', '\n']).to_string();
        if line.is_empty() { return Some(lines); }
        lines.push(line);
        if lines.len() > 200 { return None; }
    }
}

fn header<'a>(lines: &'a [String], name: &str) -> Option<&'a str> {
    lines.iter().skip(1).find_map(|l| {
        let (k, v) = l.split_once(':')?;
        k.trim().eq_ignore_ascii_case(name).then(|| v.trim())
    })
}

fn pipe(mut from: impl Read, mut to: impl Write) {
    let mut buf = [0u8; 16384];
    while let Ok(n) = from.read(&mut buf) {
        if n == 0 || to.write_all(&buf[..n]).is_err() { break; }
    }
}

fn read_chunked(reader: &mut impl BufRead) -> Vec<u8> {
    let mut body = Vec::new();
    loop {
        let mut size = String::new();
        if reader.read_line(&mut size).unwrap_or(0) == 0 { break; }
        let n = usize::from_str_radix(size.trim().split(';').next().unwrap_or("0"), 16).unwrap_or(0);
        if n == 0 { break; }
        let mut chunk = vec![0u8; n];
        if reader.read_exact(&mut chunk).is_err() { break; }
        body.extend_from_slice(&chunk);
        let mut crlf = [0u8; 2];
        let _ = reader.read_exact(&mut crlf);
    }
    body
}

fn close_clean(s: &TcpStream) {
    let _ = s.shutdown(std::net::Shutdown::Write);
    let _ = s.set_read_timeout(Some(Duration::from_millis(500)));
    let mut buf = [0u8; 4096];
    let mut r = s;
    let mut total = 0usize;
    while let Ok(n) = r.read(&mut buf) {
        total += n;
        if n == 0 || total > 1 << 20 { break; }
    }
}

/// El puente que se inyecta en cada página: lo que el frontend manda a su backend local va por
/// el mismo origen público (`/__lx_backend`), que el proxy reenvía al puerto del backend.
fn bridge(back: u16) -> String {
    format!(
        r#"<script data-lixbon-share>(function(){{var P={back},B='{BACKEND_PREFIX}';
var hosts=['localhost:'+P,'127.0.0.1:'+P,'[::1]:'+P,'0.0.0.0:'+P];
function fix(u){{try{{var s=String(u);for(var i=0;i<hosts.length;i++){{var h=hosts[i];
var m=s.match(new RegExp('^(https?|wss?)://'+h.replace(/[.[\]]/g,'\\$&')+'(.*)$'));
if(m){{var ws=m[1].indexOf('ws')===0;return (ws?(location.protocol==='https:'?'wss:':'ws:'):location.protocol)+'//'+location.host+B+(m[2]||'/');}}}}}}catch(e){{}}return u;}}
var f=window.fetch;if(f)window.fetch=function(i,o){{if(typeof i==='string'||i instanceof URL)i=fix(i);else if(i&&i.url){{var n=fix(i.url);if(n!==i.url)i=new Request(n,i);}}return f.call(this,i,o);}};
var X=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){{arguments[1]=fix(u);return X.apply(this,arguments);}};
var W=window.WebSocket;if(W){{window.WebSocket=function(u,p){{return p===undefined?new W(fix(u)):new W(fix(u),p);}};window.WebSocket.prototype=W.prototype;['CONNECTING','OPEN','CLOSING','CLOSED'].forEach(function(k){{window.WebSocket[k]=W[k];}});}}
var E=window.EventSource;if(E){{window.EventSource=function(u,c){{return new E(fix(u),c);}};window.EventSource.prototype=E.prototype;}}
}})();</script>"#
    )
}

fn inject(html: Vec<u8>, script: &str) -> Vec<u8> {
    let text = String::from_utf8_lossy(&html).into_owned();
    let lower = text.to_ascii_lowercase();
    // Lo antes posible: antes de cualquier script de la página.
    let at = lower.find("<head>").map(|i| i + 6).or_else(|| lower.find("<body")).unwrap_or(0);
    let mut out = String::with_capacity(text.len() + script.len());
    out.push_str(&text[..at]);
    out.push_str(script);
    out.push_str(&text[at..]);
    out.into_bytes()
}

fn respond(client: &mut TcpStream, status: &str, extra: &str, body: &str) {
    let _ = write!(
        client,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n{extra}\r\n{body}",
        body.len()
    );
}

fn has_key_cookie(head: &[String], key: &str) -> bool {
    head.iter().skip(1).any(|l| {
        let Some((k, v)) = l.split_once(':') else { return false };
        k.trim().eq_ignore_ascii_case("cookie") && v.split(';').any(|c| c.trim() == format!("lx_share={key}"))
    })
}

/// `/ruta?lx_key=K&x=1` → (`/ruta?x=1`, Some(K))
fn take_key(target: &str) -> (String, Option<String>) {
    let Some((path, query)) = target.split_once('?') else { return (target.to_string(), None) };
    let mut key = None;
    let rest: Vec<&str> = query.split('&').filter(|kv| {
        if let Some(v) = kv.strip_prefix("lx_key=") { key = Some(v.to_string()); false } else { true }
    }).collect();
    let clean = if rest.is_empty() { path.to_string() } else { format!("{path}?{}", rest.join("&")) };
    (clean, key)
}

fn handle(client: TcpStream, route: Route) {
    if let Err(e) = serve(&client, &route) {
        eprintln!("[share] {e}");
    }
    close_clean(&client);
}

fn serve(client: &TcpStream, route: &Route) -> Result<(), String> {
    let io = |what: &str| { let what = what.to_string(); move |e: std::io::Error| format!("{what}: {e}") };
    client.set_read_timeout(Some(Duration::from_secs(60))).map_err(io("timeout del cliente"))?;
    let mut reader = BufReader::new(client.try_clone().map_err(io("clonar el socket"))?);
    let mut head = read_head(&mut reader).ok_or("pedido incompleto")?;
    let mut out = client.try_clone().map_err(io("clonar el socket"))?;

    let mut parts = head[0].splitn(3, ' ');
    let (method, target, version) = (parts.next().unwrap_or("GET").to_string(), parts.next().unwrap_or("/").to_string(), parts.next().unwrap_or("HTTP/1.1").to_string());

    // Llave: la primera visita la trae en la URL, se guarda en una cookie y se limpia la URL.
    let (clean, key) = take_key(&target);
    if key.as_deref() == Some(route.key.as_str()) {
        let cookie = format!("Set-Cookie: lx_share={}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400\r\nLocation: {clean}\r\n", route.key);
        respond(&mut out, "302 Found", &cookie, "");
        return Ok(());
    }
    if !has_key_cookie(&head, &route.key) {
        respond(&mut out, "403 Forbidden", "", "<!doctype html><meta charset=utf-8><title>Lixbon</title><body style=\"font:16px system-ui;padding:48px;background:#0e0e0e;color:#eee\"><h1 style=\"font-weight:500\">Este enlace no es completo</h1><p>Pide a quien lo compartió el enlace entero, con su llave de acceso.</p></body>");
        return Ok(());
    }

    let (port, path, to_backend) = match (route.back, clean.strip_prefix(BACKEND_PREFIX)) {
        (Some(b), Some(rest)) => (b, if rest.is_empty() || !rest.starts_with('/') { format!("/{rest}") } else { rest.to_string() }, true),
        _ => (route.front, clean.clone(), false),
    };
    let upstream_addr = format!("127.0.0.1:{port}");
    head[0] = format!("{method} {path} {version}");
    let upgrade = header(&head, "upgrade").is_some();
    let wants_html = !to_backend && method == "GET" && header(&head, "accept").map(|a| a.contains("text/html")).unwrap_or(false);

    let mut upstream = TcpStream::connect(&upstream_addr).map_err(io("conectar con el servidor local"))?;
    let mut req = String::new();
    req.push_str(&head[0]);
    req.push_str("\r\n");
    for line in head.iter().skip(1) {
        let k = line.split(':').next().unwrap_or("").trim().to_ascii_lowercase();
        match k.as_str() {
            "host" => { req.push_str(&format!("Host: localhost:{port}\r\n")); continue; }
            // El backend ve la petición como si viniera de su frontend local (su CORS la acepta).
            "origin" if to_backend => { req.push_str(&format!("Origin: http://localhost:{}\r\n", route.front)); continue; }
            "referer" if to_backend => { req.push_str(&format!("Referer: http://localhost:{}/\r\n", route.front)); continue; }
            "accept-encoding" | "connection" if !upgrade => continue,
            _ => {}
        }
        req.push_str(line);
        req.push_str("\r\n");
    }
    if !upgrade {
        req.push_str(if wants_html { "Accept-Encoding: identity\r\n" } else { "" });
        req.push_str("Connection: close\r\n");
    }
    req.push_str("\r\n");
    upstream.write_all(req.as_bytes()).map_err(io("enviar el pedido"))?;

    if upgrade {
        let up2 = upstream.try_clone().map_err(io("clonar el socket"))?;
        let mut cl2 = client.try_clone().map_err(io("clonar el socket"))?;
        client.set_read_timeout(None).ok();
        let t = thread::spawn(move || pipe(up2, &mut cl2));
        pipe(reader, &mut upstream);
        let _ = t.join();
        return Ok(());
    }

    if let Some(len) = header(&head, "content-length").and_then(|v| v.parse::<u64>().ok()) {
        let mut body = (&mut reader).take(len);
        std::io::copy(&mut body, &mut upstream).map_err(io("reenviar el cuerpo"))?;
    }

    let mut up_reader = BufReader::new(upstream);
    let resp = read_head(&mut up_reader).ok_or("respuesta incompleta del servidor local")?;
    let is_html = header(&resp, "content-type").map(|v| v.contains("text/html")).unwrap_or(false);
    let encoded = header(&resp, "content-encoding").map(|v| !v.eq_ignore_ascii_case("identity")).unwrap_or(false);
    let Some(back) = route.back.filter(|_| wants_html && is_html && !encoded) else {
        let mut head_out = String::new();
        for line in &resp { head_out.push_str(line); head_out.push_str("\r\n"); }
        head_out.push_str("\r\n");
        out.write_all(head_out.as_bytes()).map_err(io("responder"))?;
        pipe(&mut up_reader, &mut out);
        close_clean(up_reader.get_ref());
        return Ok(());
    };

    let chunked = header(&resp, "transfer-encoding").map(|v| v.contains("chunked")).unwrap_or(false);
    let body = if chunked { read_chunked(&mut up_reader) } else { let mut b = Vec::new(); let _ = up_reader.read_to_end(&mut b); b };
    close_clean(up_reader.get_ref());
    let body = inject(body, &bridge(back));
    let mut head_out = String::new();
    head_out.push_str(&resp[0]);
    head_out.push_str("\r\n");
    for line in resp.iter().skip(1) {
        let k = line.split(':').next().unwrap_or("").trim().to_ascii_lowercase();
        if matches!(k.as_str(), "content-length" | "transfer-encoding" | "connection" | "content-security-policy") { continue; }
        head_out.push_str(line);
        head_out.push_str("\r\n");
    }
    head_out.push_str(&format!("Content-Length: {}\r\nConnection: close\r\n\r\n", body.len()));
    out.write_all(head_out.as_bytes()).map_err(io("responder"))?;
    out.write_all(&body).map_err(io("enviar el cuerpo"))?;
    Ok(())
}

fn listen(route: Arc<Mutex<Option<Route>>>) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let p = listener.local_addr().map_err(|e| e.to_string())?.port();
    thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            let Some(r) = route.lock().ok().and_then(|g| g.clone()) else { drop(conn); continue };
            thread::spawn(move || handle(conn, r));
        }
    });
    Ok(p)
}

// ── cloudflared ───────────────────────────────────────────────────────────

fn exe_name() -> &'static str { if cfg!(windows) { "cloudflared.exe" } else { "cloudflared" } }

fn bundled_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("bin").join(exe_name()))
}

/// El cloudflared que se usará: el que el IDE descargó o uno del PATH.
fn find_cloudflared(app: &AppHandle) -> Option<PathBuf> {
    if let Some(p) = bundled_path(app).filter(|p| p.exists()) { return Some(p); }
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|d| d.join(exe_name())).find(|p| p.exists())
}

fn download_url() -> Option<&'static str> {
    if cfg!(all(windows, target_arch = "x86_64")) { return Some("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"); }
    if cfg!(all(windows, target_arch = "aarch64")) { return Some("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-arm64.exe"); }
    if cfg!(all(target_os = "linux", target_arch = "x86_64")) { return Some("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64"); }
    if cfg!(all(target_os = "linux", target_arch = "aarch64")) { return Some("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64"); }
    None
}

/// Descarga cloudflared (el binario oficial de Cloudflare en GitHub) a la carpeta de la app.
/// Solo cuando la persona lo pide desde el panel de compartir.
#[tauri::command]
pub async fn share_install_cloudflared(app: AppHandle) -> Result<String, String> {
    let url = download_url().ok_or("Descárgalo tú desde developers.cloudflare.com (cloudflared) e instálalo en el PATH.")?;
    let dest = bundled_path(&app).ok_or("No se encuentra la carpeta de datos de la app")?;
    let bytes = tauri_plugin_http::reqwest::get(url).await.map_err(|e| format!("No se pudo descargar cloudflared: {e}"))?
        .error_for_status().map_err(|e| format!("No se pudo descargar cloudflared: {e}"))?
        .bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() < 1_000_000 { return Err("La descarga de cloudflared salió incompleta. Prueba otra vez.".into()); }
    std::fs::create_dir_all(dest.parent().unwrap()).map_err(|e| e.to_string())?;
    std::fs::write(&dest, &bytes).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&dest, std::fs::Permissions::from_mode(0o755));
    }
    Ok(dest.to_string_lossy().into_owned())
}

fn random_key() -> String {
    let mut b = [0u8; 18];
    getrandom::fill(&mut b).unwrap_or(());
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn status_of(share: &Share, app: &AppHandle) -> ShareStatus {
    let route = share.route.lock().ok().and_then(|g| g.clone());
    let url = share.url.lock().ok().and_then(|g| g.clone());
    ShareStatus {
        active: share.tunnel.lock().map(|g| g.is_some()).unwrap_or(false),
        url,
        front: route.as_ref().map(|r| r.front),
        back: route.and_then(|r| r.back),
        cloudflared: find_cloudflared(app).map(|p| p.to_string_lossy().into_owned()),
    }
}

#[tauri::command]
pub fn share_status(app: AppHandle, share: State<'_, Share>) -> ShareStatus {
    status_of(&share, &app)
}

/// Empieza a compartir: proxy local + túnel. Devuelve el enlace con su llave cuando
/// Cloudflare lo asigna (en unos segundos).
// Síncrono en el pool de hilos (`async` en el atributo): espera a cloudflared sin bloquear la UI.
#[tauri::command(async)]
pub fn share_start(app: AppHandle, front: u16, back: Option<u16>) -> Result<ShareStatus, String> {
    if !is_listening(front) { return Err(format!("No hay nada escuchando en el puerto {front}. Arranca el frontend y prueba otra vez.")); }
    if let Some(b) = back { if !is_listening(b) { return Err(format!("El backend no responde en el puerto {b}. Arráncalo o compártelo sin backend.")); } }
    let exe = find_cloudflared(&app).ok_or("cloudflared no está instalado")?;
    let share = app.state::<Share>();
    stop_tunnel(&share);

    let key = random_key();
    *share.route.lock().map_err(|_| "estado")? = Some(Route { front, back: back.filter(|b| *b != front), key: key.clone() });
    let port = {
        let mut p = share.proxy_port.lock().map_err(|_| "estado")?;
        if p.is_none() { *p = Some(listen(share.route.clone())?); }
        p.unwrap()
    };

    let mut cmd = Command::new(&exe);
    cmd.args(["tunnel", "--no-autoupdate", "--url", &format!("http://127.0.0.1:{port}")])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // sin ventana de consola
    }
    let mut child = cmd.spawn().map_err(|e| format!("No se pudo arrancar cloudflared: {e}"))?;
    let stderr = child.stderr.take();
    *share.url.lock().map_err(|_| "estado")? = None;
    *share.tunnel.lock().map_err(|_| "estado")? = Some(child);

    // cloudflared anuncia la URL en su salida de errores.
    let url_slot = share.url.clone();
    let app2 = app.clone();
    if let Some(err) = stderr {
        thread::spawn(move || {
            let re = regex::Regex::new(r"https://[a-z0-9-]+\.trycloudflare\.com").unwrap();
            for line in BufReader::new(err).lines().map_while(Result::ok) {
                if let Some(m) = re.find(&line) {
                    let url = format!("{}/?lx_key={key}", m.as_str());
                    if let Ok(mut g) = url_slot.lock() { *g = Some(url.clone()); }
                    let _ = app2.emit("share:url", url);
                }
            }
            let _ = app2.emit("share:stopped", ());
        });
    }

    let deadline = Instant::now() + Duration::from_secs(25);
    while Instant::now() < deadline {
        if share.url.lock().map(|g| g.is_some()).unwrap_or(false) { return Ok(status_of(&share, &app)); }
        let exited = share.tunnel.lock().ok().and_then(|mut g| g.as_mut().and_then(|c| c.try_wait().ok().flatten())).is_some();
        if exited { stop_tunnel(&share); return Err("cloudflared se cerró antes de dar el enlace. Revisa tu conexión.".into()); }
        thread::sleep(Duration::from_millis(200));
    }
    stop_tunnel(&share);
    Err("Cloudflare tardó demasiado en dar el enlace. Prueba otra vez.".into())
}

fn stop_tunnel(share: &Share) {
    if let Ok(mut g) = share.tunnel.lock() {
        if let Some(mut c) = g.take() { let _ = c.kill(); let _ = c.wait(); }
    }
    if let Ok(mut g) = share.url.lock() { *g = None; }
    if let Ok(mut g) = share.route.lock() { *g = None; }
}

#[tauri::command]
pub fn share_stop(share: State<'_, Share>) {
    stop_tunnel(&share);
}

/// Al cerrar la app no queda ningún túnel abierto.
pub fn shutdown(app: &AppHandle) {
    if let Some(s) = app.try_state::<Share>() { stop_tunnel(&s); }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn upstream(response: &'static str) -> u16 {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        thread::spawn(move || {
            for mut c in l.incoming().flatten() {
                let mut req = Vec::new();
                let mut buf = [0u8; 4096];
                while !req.windows(4).any(|w| w == b"\r\n\r\n") {
                    match c.read(&mut buf) { Ok(0) | Err(_) => break, Ok(n) => req.extend_from_slice(&buf[..n]) }
                }
                let _ = c.write_all(response.as_bytes());
                close_clean(&c);
            }
        });
        port
    }

    fn get(port: u16, path: &str, cookie: Option<&str>) -> String {
        let mut c = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let ck = cookie.map(|k| format!("Cookie: lx_share={k}\r\n")).unwrap_or_default();
        write!(c, "GET {path} HTTP/1.1\r\nHost: x.trycloudflare.com\r\nAccept: text/html\r\n{ck}\r\n").unwrap();
        let mut out = String::new();
        c.read_to_string(&mut out).unwrap();
        out
    }

    fn proxy(front: u16, back: Option<u16>) -> u16 {
        listen(Arc::new(Mutex::new(Some(Route { front, back, key: "k1".into() })))).unwrap()
    }

    #[test]
    fn without_key_is_forbidden_and_key_sets_cookie() {
        let front = upstream("HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\n\r\nok");
        let p = proxy(front, None);
        assert!(get(p, "/", None).starts_with("HTTP/1.1 403"));
        let first = get(p, "/app?lx_key=k1&x=1", None);
        assert!(first.starts_with("HTTP/1.1 302"));
        assert!(first.contains("Set-Cookie: lx_share=k1"));
        assert!(first.contains("Location: /app?x=1"));
        assert!(get(p, "/", Some("k1")).ends_with("ok"));
    }

    #[test]
    fn routes_backend_prefix_and_injects_bridge() {
        let front = upstream("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 26\r\n\r\n<html><head></head></html>");
        let back = upstream("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\n\r\n{\"api\":true}");
        let p = proxy(front, Some(back));
        let page = get(p, "/", Some("k1"));
        assert!(page.contains("data-lixbon-share"));
        assert!(page.contains(&format!("var P={back}")));
        assert!(get(p, "/__lx_backend/api/me", Some("k1")).contains("{\"api\":true}"));
    }

    #[test]
    fn take_key_cleans_the_url() {
        assert_eq!(take_key("/a?lx_key=z"), ("/a".to_string(), Some("z".to_string())));
        assert_eq!(take_key("/a?b=1"), ("/a?b=1".to_string(), None));
    }
}
