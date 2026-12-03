//! lxo: la CLI con la que cualquier agente habla con el orquestador de Lixbon.
//! Solo traduce argumentos a peticiones HTTP locales; toda la lógica vive en la app.

use std::collections::BTreeMap;
use std::io::Read;
use std::path::PathBuf;
use std::process::ExitCode;
use std::time::Duration;

use serde_json::{json, Map, Value};

mod activity;
mod attempt_control;
mod attempts;
mod attention;
mod client_auth;
mod compare;
mod context;
mod context_store;
mod delegate;
mod events;
mod f5_support;
mod fork;
mod handoff;
mod hosts;
mod integration;
mod open;
mod projects;
mod provider;
mod race;
mod panel;
mod review;
mod review_scope;
mod summary;
mod task_create;
mod tasks;
mod usage;

const COORDINATOR: &str = include_str!("../guide/coordinator.md");
const WORKER: &str = include_str!("../guide/worker.md");

const HELP: &str = "lxo · orquestador de agentes de Lixbon

Coordinador (el agente con el que habla el usuario):
  lxo run create --objective \"...\" --agent <tu agente>
  lxo run close [--force]                         cierra el run: terminales, worktrees fusionados y sesión (paso final)
  lxo roles                                       roles del equipo y el modelo que les asignó el usuario
  lxo spawn --role <rol> --task \"...\" [--name \"...\"] [--base <rama>]
                                                  cada lanzamiento espera a que la persona lo apruebe en Lixbon
                                                  (lxo sondea cada 2 s; vence a los 10 min si nadie decide)
  lxo spawn-status <pending_id>                   estado de un lanzamiento pendiente (si se cortó la espera)
  lxo agents [--refresh]                          agentes instalados y sus modelos (solo sin --role)
  lxo spawn --agent <id> --task \"...\" [--model <id>] [--effort <nivel>] [--name \"...\"] [--shared] [--base <rama>]
  lxo wait [--types done,question,exited,phase] [--timeout-ms 540000]
  lxo reply <id-pregunta> \"respuesta\"
  lxo send <tarea> \"mensaje\"             instrucciones a una hija en marcha
  lxo continue <tarea> --task \"...\"      nuevo encargo a una hija que ya entregó
  lxo list | lxo show [<tarea>] | lxo diff <tarea>
  lxo projects [--archived exclude|include|only] [--machine ID] [--json]
                                                  overview de proyectos: estado, tareas, Attention y ubicaciones
                                                  (solo lectura y solo personas; registrar o archivar se decide en Lixbon)
  lxo host list [--json] | lxo host status [HOST_ID] [--json]
                                                  hosts y ubicaciones que conoce el Core autenticado
  --host local                                    selecciona explícitamente el Core de este equipo
  lxo events [--after SEQ] [--limit N] [filtros] [--json] [--follow]
                                                  Event Log paginado con autenticación de cliente
  lxo tasks [--project ID|NOMBRE] [--active|--final] [--status S] [--json [--schema 2]]
  lxo task create --project ID|NOMBRE --objective \"...\" --title \"...\" [opciones]
  lxo task show <task_id> [--json [--schema 2]]    tareas del Core en árbol (solo lectura); --schema 2 es
                                                  la forma del modelo Task/Attempt (docs/core/LXO_CORTE.md)
  lxo attempts --task <task_id> [--status S] [--provider P] [--json]
  lxo attempt show <attempt_id>                    intentos (ejecuciones) de una tarea, modelo Task/Attempt
  lxo attempt fork <source_attempt_id> [opciones]  fork explícito; nueva Task, procedencia y aprobación humana
  lxo attempt handoff <attempt_id> --provider P [opciones]
                                                  traspasa un Attempt terminado a otro agente con un ContextPackage
                                                  (siguiente Attempt de la misma Task; --dry-run enseña qué viaja)
  lxo open project|task|attempt|review|artifact <id> [--view V] [--file RUTA [--line N]] [--revision SHA] [--print] [--json]
                                                  genera y abre el enlace lixbon:// del destino (el Core lo valida); --print solo lo imprime
  lxo delegate --project ID|NOMBRE --provider P --profile PERFIL --instruction \"...\" (--task|--attempt ID --new-task | --file RUTA)
                                                  delega a un agente desde una Task, un Attempt o una selección de código;
                                                  el Core verifica el origen y el Attempt espera la aprobación de Desktop
  lxo panel --config panel.json --confirm          consulta acotada de solo lectura; panel status <id>\n  lxo race --task <task_id> [opciones]             Race desde el Attempt actual; status, follow y cancelación
  lxo attempt start --task <task_id> --provider <id> --profile <id> --host local --background [--model M] [--effort E] [--worktree new]
  lxo attempt retry <attempt_id> [--provider P] [--model M] [--effort E]
  lxo attempt resume <attempt_id> --message \"...\"
  lxo attempt stop <attempt_id> --confirm
                                                  start/retry/resume esperan aprobación Desktop; stop es solo para personas y exige confirmación exacta
  lxo attempt queue <attempt_id> --message \"...\" --confirm [--request-id ID] [--json]
  lxo attempt steer <attempt_id> --message \"...\" --confirm [--request-id ID] [--json]
  lxo attempt stop <attempt_id> --send --message \"...\" --confirm [--request-id ID] [--json]
  lxo queue list <attempt_id> [--json] | lxo queue cancel <queue_id> [--json]
                                                    Queue, Steer y Stop & Send son semánticas distintas, sin fallback;
                                                    mutaciones solo para personas y exigen --confirm; Core revalida policy.
                                                    list/cancel son solo para personas y no requieren confirmación de policy.
  lxo compare --task <task_id> [attempt_id ...] [--status S] [--provider P] [--json]
  lxo compare --race <race_id> [--json]            compara los candidatos lanzados del Race con la evidencia del Core
  lxo review-scope --config plan.json --confirm   reparte el diff por revisor y HEAD\n  lxo review-report --config -                    entrega el informe de la parte por stdin\n  lxo review <attempt_id> [--accept | --reject] [--comment TEXTO] [--open] [--json]
                                                   Proof Pack y decisión sobre el HEAD exacto (solo personas)
  lxo integrate merge|pr <attempt_id|review_id> [--dry-run|--confirm] [--squash] [--accept-moved-target SHA] [--json]
                                                  revisa el destino y la revisión vigente antes de integrar
                                                  o publicar un PR (solo personas; la policy la decide el Core)
  lxo attention [--project ID] [--category C] [--severity S] [--task ID | --attempt ID] [--json]
  lxo attention show <attention_id>                lo que necesita atención según el Core (solo lectura)
  lxo provider list [--refresh] [--json]
  lxo provider status <proveedor> [--capability C] [--attempt ID] [--refresh] [--json]
                                                  qué ofrece cada proveedor según el Core: capabilities, entorno
                                                  (bloqueado ≠ fallido) y sesión de un intento (solo lectura y solo personas)
  lxo context show <archivo|-|package_id|attempt_id> [--json]
  lxo context validate <archivo|-> [--json]
  lxo context export <package_id|attempt_id> --out <archivo> [--stored] [--force] [--json]
  lxo context import <archivo|-> [--json]
                                                  revisa, exporta e importa un ContextPackage v1 con la verificación del Core
                                                  (solo personas; el archivo es privado y no se sobrescribe sin --force;
                                                  importar no inicia ningún intento; rechazado → 7 y sin mostrar su contenido)
  lxo usage [--provider P] [--model M] [--account A] [--refresh] [--json]
                                                  uso y límites de cada proveedor según el Core (solo lectura y solo personas;
                                                  desconocido ≠ cero; no es el `lixbon usage` del CLI de Go)
  lxo summary [--json]                             resumen del trabajo activo y la Attention (solo cuenta)
  lxo core restore [--copy <ruta>] [--cancel]      vuelve a la base de antes del corte Task/Attempt al reabrir
                                                  Lixbon (solo personas; se pierde lo posterior al corte)
  lxo stop <tarea> | lxo release <tarea> [--force]
  (los agentes no integran ni publican PR: lxo merge y lxo pr se rechazan;
   una persona usa lxo integrate y la policy se revalida en el Core)

Tarea hija:
  lxo phase \"nombre\" --start | --done [--note \"...\"]
  lxo ask \"pregunta\" [--timeout-ms N]   (lxo ask --resume <id> para seguir esperando)
  lxo check
  lxo done --report <informe.md> --summary \"...\" [--failed] [--files a,b]
  lxo done --report - --summary \"...\" <<'EOF' … EOF   (solo lectura: informe por stdin)
  lxo report --summary \"...\" [--report <informe.md>|-] [--failed] [--files a,b] [--stdout]
                                   entrega sin red (sandbox de Codex): report.json o bloque por stdout

Issues de Lixbon Team (con la cuenta del IDE):
  lxo issue ver <CLAVE>                            título, estado, descripción, subtareas y comentarios
  lxo issue comentar <CLAVE> --texto \"...\"        (--texto - <<'EOF' … EOF para un informe largo)
  lxo issue mover <CLAVE> \"En revisión\"           por nombre del estado o por tipo (en_curso, revision, hecho)
  lxo issue vincular <CLAVE> --rama <rama> | --pr <#n> [--url …] | --commit <sha>

Siempre:
  lxo guide [coordinator|worker]   guía completa (léela antes de empezar)
  lxo status
  Añade --json para salida legible por máquina.";

struct Args {
    pos: Vec<String>,
    flags: Map<String, Value>,
    duplicates: Vec<String>,
    repeated: BTreeMap<String, Vec<Value>>,
}

fn insert_flag(
    flags: &mut Map<String, Value>,
    duplicates: &mut Vec<String>,
    repeated: &mut BTreeMap<String, Vec<Value>>,
    name: &str,
    value: Value,
) {
    if let Some(previous) = flags.get(name) {
        duplicates.push(name.to_string());
        let values = repeated
            .entry(name.to_string())
            .or_insert_with(|| vec![previous.clone()]);
        values.push(value.clone());
    }
    flags.insert(name.to_string(), value);
}

fn parse(raw: Vec<String>) -> Args {
    let mut pos = vec![];
    let mut flags = Map::new();
    let mut duplicates = vec![];
    let mut repeated = BTreeMap::new();
    let mut it = raw.into_iter().peekable();
    while let Some(a) = it.next() {
        if let Some(name) = a.strip_prefix("--") {
            if let Some((k, v)) = name.split_once('=') {
                insert_flag(
                    &mut flags,
                    &mut duplicates,
                    &mut repeated,
                    k,
                    Value::String(v.into()),
                );
            } else if it.peek().is_some_and(|n| !n.starts_with("--")) && !BOOL_FLAGS.contains(&name)
            {
                insert_flag(
                    &mut flags,
                    &mut duplicates,
                    &mut repeated,
                    name,
                    Value::String(it.next().unwrap_or_default()),
                );
            } else {
                insert_flag(
                    &mut flags,
                    &mut duplicates,
                    &mut repeated,
                    name,
                    Value::Bool(true),
                );
            }
        } else {
            pos.push(a);
        }
    }
    Args {
        pos,
        flags,
        duplicates,
        repeated,
    }
}

const BOOL_FLAGS: &[&str] = &[
    "json",
    "start",
    "done",
    "failed",
    "squash",
    "force",
    "shared",
    "stat",
    "refresh",
    "all",
    "follow",
    "help",
    "stored",
    "background",
    "confirm",
    "dry-run",
    "new-task",
    "print",
    "wait",
    "compare",
    "accept",
    "reject",
    "open",
    "send",
];

impl Args {
    fn s(&self, k: &str) -> Option<String> {
        self.flags.get(k).and_then(Value::as_str).map(String::from)
    }
    fn b(&self, k: &str) -> bool {
        self.flags
            .get(k)
            .is_some_and(|v| v.as_bool().unwrap_or(true))
    }
    fn at(&self, i: usize) -> Option<String> {
        self.pos.get(i).cloned()
    }
    fn num(&self, k: &str) -> Option<u64> {
        self.s(k).and_then(|v| v.parse().ok())
    }
}

fn routes_attempt_control(a: &Args) -> bool {
    a.at(0).as_deref() == Some("queue")
        || (a.at(0).as_deref() == Some("attempt")
            && (matches!(a.at(1).as_deref(), Some("queue" | "steer"))
                || (a.at(1).as_deref() == Some("stop") && a.flags.contains_key("send"))))
}

fn home() -> PathBuf {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .map(PathBuf::from)
        .unwrap_or_default()
}

fn cwd() -> String {
    std::env::current_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Un coordinador externo no tiene LXO_TASK_ID: su tarea se recuerda por carpeta.
fn session_file() -> PathBuf {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in cwd().to_lowercase().bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    home()
        .join(".lixbon")
        .join("orch")
        .join("external")
        .join(format!("{h:016x}"))
}

fn task_env() -> Option<String> {
    std::env::var("LXO_TASK_ID").ok().filter(|s| !s.is_empty())
}

fn session_task() -> Option<String> {
    std::fs::read_to_string(session_file())
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn caller() -> Option<String> {
    task_env().or_else(session_task)
}

const STALE_SESSION_MARK: &str = "sesion-obsoleta";
const STALE_SESSION: &str =
    "Tu run anterior ya no existe: empieza con `lxo run create --objective \"...\"`";

fn call(cmd: &str, mut args: Value, caller: Option<&str>) -> Result<Value, String> {
    let from_session = caller.is_some() && task_env().is_none();
    if from_session {
        attach_session_context(&mut args, session_task());
    }
    let res = send(cmd, args, caller);
    if from_session && res.as_ref().is_err_and(|e| e == STALE_SESSION_MARK) {
        let _ = std::fs::remove_file(session_file());
        return Err(STALE_SESSION.into());
    }
    res
}

fn attach_session_context(args: &mut Value, root: Option<String>) {
    args["session"] = Value::Bool(true);
    if let Some(root) = root {
        args["root_task"] = Value::String(root);
    }
}

fn send(cmd: &str, args: Value, _caller: Option<&str>) -> Result<Value, String> {
    client_auth::send(cmd, &args, &cwd())
}

fn need(v: Option<String>, what: &str) -> Result<String, String> {
    v.filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("Falta {what}. Ejecuta `lxo help`."))
}

fn run_close_args(
    agent_task: bool,
    session_root: Option<String>,
    force: bool,
) -> Result<Value, String> {
    if agent_task {
        Ok(json!({ "force": force }))
    } else {
        let root_task = need(session_root, "la raíz del run actual")?;
        Ok(json!({ "root_task": root_task, "force": force }))
    }
}

fn msg_line(m: &Value) -> String {
    format!(
        "[{} #{}] {} → {}: {}",
        m["kind"].as_str().unwrap_or("?"),
        m["id"],
        m["from"].as_str().unwrap_or("?"),
        m["to"].as_str().unwrap_or("?"),
        m["body"].as_str().unwrap_or("")
    )
}

fn task_line(t: &Value) -> String {
    let indent = "  ".repeat(t["depth"].as_u64().unwrap_or(0) as usize);
    let phase = t["phases"]
        .as_array()
        .and_then(|p| p.last())
        .map(|p| {
            format!(
                " · fase «{}»{}",
                p["name"].as_str().unwrap_or(""),
                if p["done"].as_bool() == Some(true) {
                    " ✓"
                } else {
                    ""
                }
            )
        })
        .unwrap_or_default();
    format!(
        "{indent}{} [{}] {} ({}){}{}",
        t["id"].as_str().unwrap_or("?"),
        t["status"].as_str().unwrap_or("?"),
        t["title"].as_str().unwrap_or(""),
        t["agent"].as_str().unwrap_or(""),
        t["branch"]
            .as_str()
            .map(|b| format!(" · {b}"))
            .unwrap_or_default(),
        phase
    )
}

fn human(cmd: &str, data: &Value) -> String {
    match cmd {
        "guide" => data.as_str().unwrap_or("").to_string(),
        "status" => {
            let role = data["role"].as_str().unwrap_or("");
            let who = match role {
                "worker" => format!("Eres la tarea hija {}", data["task"]["id"].as_str().unwrap_or("")),
                "coordinator" => format!("Eres el coordinador {}", data["task"]["id"].as_str().unwrap_or("")),
                _ => "No eres una tarea todavía: si vas a coordinar, empieza con `lxo run create`".into(),
            };
            format!(
                "Lixbon {} · orquestador activo\n{who}\nPara ver los roles del equipo y sus modelos: lxo roles",
                data["version"].as_str().unwrap_or("")
            )
        }
        "run_create" => format!("Run {} creado. Eres su coordinador ({}). Ahora lanza hijas con `lxo spawn`.", data["run"].as_str().unwrap_or(""), data["task"].as_str().unwrap_or("")),
        "run_close" => run_close_human(data),
        "agents" => {
            let list = data["agents"].as_array().cloned().unwrap_or_default();
            if list.is_empty() {
                return "No hay ningún agente instalado que Lixbon sepa lanzar (claude, codex, cursor-agent, opencode, gemini).".into();
            }
            list.iter().map(|a| {
                let models: Vec<&str> = a["models"].as_array().into_iter().flatten().filter_map(|m| m["id"].as_str()).collect();
                let shown = if models.is_empty() { "(no se pudieron listar; pasa el id igualmente)".to_string() } else if models.len() > 25 {
                    format!("{} … y {} más (lxo agents --json para verlos todos)", models[..25].join(", "), models.len() - 25)
                } else { models.join(", ") };
                let efforts: Vec<&str> = a["efforts"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
                format!(
                    "{} ({})\n  Bueno para: {}\n  Modelos: {}\n  {}{}",
                    a["id"].as_str().unwrap_or(""),
                    a["label"].as_str().unwrap_or(""),
                    a["strengths"].as_str().unwrap_or(""),
                    shown,
                    a["model_hint"].as_str().unwrap_or(""),
                    if efforts.is_empty() { String::new() } else { format!("\n  --effort: {}", efforts.join(", ")) }
                )
            }).collect::<Vec<_>>().join("\n\n")
        }
        "roles" => {
            let list = data["roles"].as_array().cloned().unwrap_or_default();
            let rows: Vec<String> = list.iter().map(|r| format!(
                "{} · {}{}{}\n  {}",
                r["id"].as_str().unwrap_or(""),
                r["model"].as_str().unwrap_or(""),
                r["effort"].as_str().map(|e| format!(" · esfuerzo {e}")).unwrap_or_default(),
                if r["read_only"].as_bool() == Some(true) { " · solo lectura (sin rama)" } else { " · rama y worktree propios" },
                r["purpose"].as_str().unwrap_or("")
            )).collect();
            format!("{}\n\nLanza con: lxo spawn --role <rol> --name \"...\" --task \"...\"", rows.join("\n"))
        }
        "continue" => format!("Nuevo encargo enviado a {}: lo verás llegar con lxo wait como otro done.", data["task"].as_str().unwrap_or("")),
        "spawn" => format!(
            "Hija {} lanzada {}con {}{} [{}]{}{}",
            data["task"].as_str().unwrap_or(""),
            data["role"].as_str().map(|r| format!("como {r} ")).unwrap_or_default(),
            data["agent"].as_str().unwrap_or(""),
            data["model"].as_str().map(|m| format!(" · {m}")).unwrap_or_default(),
            data["status"].as_str().unwrap_or(""),
            data["branch"].as_str().map(|b| format!(" · rama {b}")).unwrap_or_default(),
            data["worktree"].as_str().map(|w| format!(" · {w}")).unwrap_or_default()
        ),
        "wait" | "check" | "inbox" => {
            let msgs = data["messages"].as_array().cloned().unwrap_or_default();
            let mut out: Vec<String> = msgs.iter().map(msg_line).collect();
            if msgs.is_empty() {
                out.push("Sin mensajes nuevos.".into());
            }
            if let Some(open) = data["open_children"].as_array() {
                let ids: Vec<&str> = open.iter().filter_map(Value::as_str).collect();
                out.push(if ids.is_empty() { data["hint"].as_str().unwrap_or("No te queda ninguna hija en marcha.").into() } else { format!("Hijas en marcha: {}", ids.join(", ")) });
            }
            out.join("\n")
        }
        "list" => {
            let tasks = data["tasks"].as_array().cloned().unwrap_or_default();
            if tasks.is_empty() { "Sin tareas.".into() } else { tasks.iter().map(task_line).collect::<Vec<_>>().join("\n") }
        }
        "show" => {
            let mut out = vec![task_line(&data["task"])];
            if let Some(s) = data["task"]["summary"].as_str().filter(|s| !s.is_empty()) {
                out.push(format!("Resumen: {s}"));
            }
            for p in data["task"]["phases"].as_array().into_iter().flatten() {
                out.push(format!("  fase «{}» {}{}", p["name"].as_str().unwrap_or(""), if p["done"].as_bool() == Some(true) { "terminada" } else { "empezada" },
                    p["note"].as_str().filter(|n| !n.is_empty()).map(|n| format!(": {n}")).unwrap_or_default()));
            }
            for m in data["messages"].as_array().into_iter().flatten() {
                out.push(format!("  {}", msg_line(m)));
            }
            out.join("\n")
        }
        "diff" => format!("{}...{}\n{}\n\n{}", data["base"].as_str().unwrap_or(""), data["branch"].as_str().unwrap_or(""), data["stat"].as_str().unwrap_or(""), data["diff"].as_str().unwrap_or("")),
        "merge" => with_hint(format!("Fusionada {} en {}", data["merged"].as_str().unwrap_or(""), data["into"].as_str().unwrap_or("")), data),
        "pr" => format!("PR abierto: {}", data["url"].as_str().unwrap_or("")),
        "ask" => format!("Respuesta: {}", data["answer"].as_str().unwrap_or("")),
        "phase" => format!("Fase «{}» registrada.", data["phase"].as_str().unwrap_or("")),
        "report" => data.as_str().unwrap_or("").to_string(),
        "done" => format!("Tarea cerrada e informe entregado ({}). No empieces trabajo nuevo: tu coordinador ya está avisado.", data["report"].as_str().unwrap_or("")),
        "reply" => format!("Respuesta enviada (#{}).", data["reply"]),
        "send" => format!("Mensaje enviado (#{}). La hija lo leerá en su próximo lxo check.", data["message"]),
        "stop" => format!("Tarea {} detenida.", data["task"].as_str().unwrap_or("")),
        "release" => with_hint(format!(
            "Tarea {} liberada.{}{}",
            data["task"].as_str().unwrap_or(""),
            if data["worktree_removed"].as_bool() == Some(true) { " Worktree borrado." } else { "" },
            if data["branch_deleted"].as_bool() == Some(true) { " Rama borrada (ya estaba fusionada)." } else { " La rama se conserva." }
        ), data),
        "issue" => issue_human(data),
        _ => serde_json::to_string_pretty(data).unwrap_or_default(),
    }
}

fn with_hint(text: String, data: &Value) -> String {
    match data["hint"].as_str() {
        Some(h) => format!(
            "{text}
{h}"
        ),
        None => text,
    }
}

fn keeps_nothing(data: &Value) -> bool {
    data["kept"].as_array().is_none_or(|k| k.is_empty())
}

fn run_close_human(data: &Value) -> String {
    let ids = |k: &str| -> Vec<String> {
        data[k]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(String::from)
            .collect()
    };
    let tail = if keeps_nothing(data) {
        "tu tarea queda terminada y la sesión de esta carpeta se borró."
    } else {
        "tu tarea queda terminada. La sesión de esta carpeta se conserva para que la persona integre desde Lixbon y `lxo release` siga funcionando con lo conservado."
    };
    let mut out = vec![format!(
        "Run {} cerrado: {tail}",
        data["run"].as_str().unwrap_or("")
    )];
    let stopped = ids("stopped");
    if !stopped.is_empty() {
        out.push(format!(
            "Paradas (seguían en marcha): {}.",
            stopped.join(", ")
        ));
    }
    let terminals = ids("terminals");
    out.push(if terminals.is_empty() {
        "Terminales: no había ninguna abierta.".into()
    } else {
        format!("Terminales cerradas: {}.", terminals.join(", "))
    });
    let released: Vec<String> = data["released"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|r| {
            format!(
                "  {} · worktree borrado{}",
                r["task"].as_str().unwrap_or(""),
                match (
                    r["branch"].as_str(),
                    r["branch_deleted"].as_bool() == Some(true)
                ) {
                    (Some(b), true) => format!(" y rama {b} borrada"),
                    (Some(b), false) =>
                        format!("; rama {b} conservada (puede tener commits sin integrar)"),
                    _ => String::new(),
                }
            )
        })
        .collect();
    out.push(if released.is_empty() {
        "Worktrees liberados: ninguno.".into()
    } else {
        format!(
            "Worktrees liberados:
{}",
            released.join(
                "
"
            )
        )
    });
    let kept: Vec<String> = data["kept"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|k| {
            format!(
                "  {} · {}{}",
                k["task"].as_str().unwrap_or(""),
                k["branch"]
                    .as_str()
                    .map(|b| format!("{b} · "))
                    .unwrap_or_default(),
                k["reason"].as_str().unwrap_or("")
            )
        })
        .collect();
    if !kept.is_empty() {
        out.push(format!("Conservados (fusiónalos y usa `lxo release <tarea>`, o descártalos con `lxo release <tarea> --force`):
{}", kept.join("
")));
    }
    out.join(
        "
",
    )
}

const PRIORIDADES: [&str; 5] = ["sin prioridad", "baja", "media", "alta", "urgente"];

fn issue_human(data: &Value) -> String {
    let clave = data["clave"].as_str().unwrap_or("");
    match data["accion"].as_str().unwrap_or("") {
        "comentar" => format!("Comentario publicado en {clave}."),
        "mover" => format!(
            "{clave} está ahora en «{}».",
            data["estado"].as_str().unwrap_or("")
        ),
        "vincular" => format!(
            "{} {} vinculado a {clave}.",
            data["tipo"].as_str().unwrap_or(""),
            data["ref"].as_str().unwrap_or("")
        ),
        _ => {
            let i = &data["issue"];
            let mut out = vec![format!(
                "{} · {}",
                i["clave"].as_str().unwrap_or(""),
                i["titulo"].as_str().unwrap_or("")
            )];
            let prioridad = PRIORIDADES
                .get(i["prioridad"].as_u64().unwrap_or(0) as usize)
                .copied()
                .unwrap_or("");
            out.push(format!(
                "Estado: {} · prioridad {}{}{}",
                i["estado"]["nombre"].as_str().unwrap_or("?"),
                prioridad,
                i["fecha_limite"]
                    .as_str()
                    .map(|f| format!(" · vence {f}"))
                    .unwrap_or_default(),
                i["rama"]
                    .as_str()
                    .map(|r| format!(" · rama {r}"))
                    .unwrap_or_default(),
            ));
            if let Some(d) = i["descripcion"].as_str().filter(|d| !d.trim().is_empty()) {
                out.push(String::new());
                out.push(d.trim().to_string());
            }
            let estados = i["estados"].as_array().cloned().unwrap_or_default();
            let nombre_estado = |id: &Value| {
                estados
                    .iter()
                    .find(|e| &e["id"] == id)
                    .and_then(|e| e["nombre"].as_str())
                    .unwrap_or("?")
                    .to_string()
            };
            let subt = i["subtareas_lista"].as_array().cloned().unwrap_or_default();
            if !subt.is_empty() {
                out.push(String::new());
                out.push("Subtareas:".into());
                for x in &subt {
                    out.push(format!(
                        "  {} · {} [{}]",
                        x["clave"].as_str().unwrap_or(""),
                        x["titulo"].as_str().unwrap_or(""),
                        nombre_estado(&x["estado_id"])
                    ));
                }
            }
            let coms = i["comentarios_lista"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            if !coms.is_empty() {
                out.push(String::new());
                out.push(format!("Últimos comentarios ({} en total):", coms.len()));
                for c in coms.iter().rev().take(5).rev() {
                    let quien = c["de_agente"]
                        .as_str()
                        .map(|r| format!("agente {r}"))
                        .unwrap_or_else(|| "persona".into());
                    out.push(format!(
                        "  [{quien}] {}",
                        c["texto"].as_str().unwrap_or("").replace('\n', "\n  ")
                    ));
                }
            }
            let nombres: Vec<&str> = estados
                .iter()
                .filter_map(|e| e["nombre"].as_str())
                .collect();
            out.push(String::new());
            out.push(format!("Estados del equipo: {}", nombres.join(", ")));
            out.join("\n")
        }
    }
}

/// Intervalo del sondeo de `spawn_status`: peticiones cortas, ninguna colgada.
const APPROVAL_POLL: Duration = Duration::from_secs(2);

/// `lxo spawn` deja el lanzamiento pendiente de la persona: sondea hasta que se
/// resuelva y devuelve la hija lanzada, o un error claro si se rechazó o venció.
fn await_approval(data: Value, me: Option<&str>) -> Result<Value, String> {
    if data["status"] != "pending" {
        return Ok(data);
    }
    let id = data["pending_id"].as_str().unwrap_or("").to_string();
    eprintln!("Lanzamiento {id} pendiente: espera a que la persona lo apruebe en Lixbon (ventana del orquestador)…");
    let mut fails = 0;
    loop {
        std::thread::sleep(APPROVAL_POLL);
        let st = match call("spawn_status", json!({ "pending_id": id }), me) {
            Ok(v) => {
                fails = 0;
                v
            }
            Err(e) => {
                fails += 1;
                if fails >= 5 {
                    return Err(format!("{e}\nSigue la espera con: lxo spawn-status {id}"));
                }
                continue;
            }
        };
        if let Some(done) = approval_result(&id, &st) {
            return done;
        }
    }
}

fn approval_result(id: &str, st: &Value) -> Option<Result<Value, String>> {
    match st["status"].as_str().unwrap_or("") {
        "pending" => None,
        "approved" => Some(Ok(st["task"].clone())),
        "rejected" => Some(Err(format!("La persona no aprobó el lanzamiento {id}: {}. No lo repitas igual: pregúntale o replantea el encargo.",
            st["reason"].as_str().unwrap_or("sin motivo")))),
        "launch_failed" => Some(Err(format!("La persona aprobó el lanzamiento {id}, pero no se pudo lanzar: {}. No se reintenta solo.",
            st["reason"].as_str().unwrap_or("sin detalle")))),
        "expired" => Some(Err(format!("El lanzamiento {id} venció sin decisión de la persona (o Lixbon se reinició). Si sigue haciendo falta, vuelve a pedirlo con lxo spawn."))),
        other => Some(Err(format!("Estado desconocido del lanzamiento {id}: {other}"))),
    }
}

fn run(a: &Args) -> Result<(String, Value), String> {
    let me = caller();
    let me = me.as_deref();
    let cmd = a.at(0).unwrap_or_else(|| "help".into());
    let sub = |i| a.at(i);
    let out = match cmd.as_str() {
        "help" | "-h" | "--help" => return Ok(("help".into(), Value::String(HELP.into()))),
        "guide" => {
            let role = match sub(1).as_deref() {
                Some("coordinator" | "coordinador") => "coordinator".to_string(),
                Some("worker" | "hija") => "worker".to_string(),
                _ if std::env::var("LXO_TASK_ID").is_ok_and(|v| !v.is_empty()) => {
                    "worker".to_string()
                }
                _ => "coordinator".to_string(),
            };
            let text = if role == "worker" {
                WORKER
            } else {
                COORDINATOR
            };
            return Ok(("guide".into(), Value::String(text.to_string())));
        }
        "status" => ("status", call("status", json!({}), me)?),
        "run" => {
            if sub(1).as_deref() == Some("close") {
                let args = run_close_args(task_env().is_some(), session_task(), a.b("force"))?;
                let data = call("run_close", args, me)?;
                if keeps_nothing(&data) {
                    let _ = std::fs::remove_file(session_file());
                }
                return Ok(("run_close".into(), data));
            }
            if sub(1).as_deref() != Some("create") {
                return Err(
                    "Uso: lxo run create --objective \"...\" | lxo run close [--force]".into(),
                );
            }
            let data = call(
                "run_create",
                json!({ "objective": need(a.s("objective"), "--objective")?, "agent": a.s("agent") }),
                me,
            )?;
            if let Some(task) = data["task"].as_str() {
                let f = session_file();
                let _ = std::fs::create_dir_all(f.parent().unwrap_or(&home()));
                let _ = std::fs::write(&f, task);
            }
            ("run_create", data)
        }
        "agents" => (
            "agents",
            call("agents", json!({ "refresh": a.b("refresh") }), me)?,
        ),
        "roles" => ("roles", call("roles", json!({}), me)?),
        "spawn" => {
            let data = call(
                "spawn",
                json!({
                    "task": need(a.s("task").or_else(|| sub(1)), "--task")?,
                    "role": a.s("role"),
                    "agent": if a.s("role").is_some() { a.s("agent") } else { Some(need(a.s("agent"), "--role (mira `lxo roles`) o --agent (mira `lxo agents`)")?) },
                    "model": a.s("model"), "effort": a.s("effort"), "name": a.s("name"), "base": a.s("base"), "shared": a.b("shared"),
                }),
                me,
            )?;
            ("spawn", await_approval(data, me)?)
        }
        "spawn-status" | "spawn_status" => {
            let id = need(sub(1).or_else(|| a.s("pending-id")), "el pending_id")?;
            (
                "spawn",
                await_approval(json!({ "status": "pending", "pending_id": id }), me)?,
            )
        }
        "continue" => (
            "continue",
            call(
                "continue",
                json!({
                    "task": need(sub(1), "la tarea")?,
                    "spec": need(a.s("task").or_else(|| sub(2)), "--task con el nuevo encargo")?,
                }),
                me,
            )?,
        ),
        "phase" => {
            let name = need(sub(1).or_else(|| a.s("name")), "el nombre de la fase")?;
            (
                "phase",
                call(
                    "phase",
                    json!({ "name": name, "done": a.b("done"), "note": a.s("note") }),
                    me,
                )?,
            )
        }
        "report" => {
            let files: Vec<String> = a
                .s("files")
                .map(|f| {
                    f.split(',')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            let summary = need(a.s("summary"), "--summary con una frase")?;
            let report = match a.s("report").as_deref() {
                Some("-") => {
                    let mut t = String::new();
                    std::io::stdin()
                        .read_to_string(&mut t)
                        .map_err(|e| format!("No se pudo leer el informe de stdin: {e}"))?;
                    Some(t)
                }
                Some(p) if !p.is_empty() => Some(
                    std::fs::read_to_string(p).map_err(|e| format!("No se pudo leer {p}: {e}"))?,
                ),
                _ => None,
            };
            let env = |k: &str| std::env::var(k).ok().filter(|v| !v.is_empty());
            let task = env("LXO_TASK_ID").ok_or(
                "Falta LXO_TASK_ID: lxo report solo funciona dentro de una tarea del orquestador",
            )?;
            let nonce = env("LXO_REPORT_NONCE").ok_or("Falta LXO_REPORT_NONCE: esta tarea no tiene activa la entrega por archivo; usa lxo done")?;
            let attempt: u64 = env("LXO_REPORT_ATTEMPT")
                .and_then(|v| v.parse().ok())
                .unwrap_or(1);
            let created = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            let body = report_json(
                &task,
                attempt,
                !a.b("failed"),
                &summary,
                &files,
                report.as_deref(),
                &nonce,
                created,
            );
            let mut why = String::new();
            if !a.b("stdout") {
                match env("LXO_REPORT_PATH") {
                    Some(path) => match write_atomic(std::path::Path::new(&path), body.as_bytes()) {
                        Ok(()) => return Ok(("report".into(), Value::String(format!(
                            "Informe escrito en {path}. Tu coordinador lo recibe solo; no empieces trabajo nuevo.")))),
                        Err(e) => why = format!("No se pudo escribir report.json ({e}): "),
                    },
                    None => why = "Sin LXO_REPORT_PATH: ".into(),
                }
            }
            return Ok(("report".into(), Value::String(format!(
                "{why}entrega por la salida. Copia el bloque siguiente TAL CUAL, completo y sin cambiar nada, como última parte de tu respuesta final:\n\n{}",
                marker_block(&body, &nonce)))));
        }
        "done" => {
            let files: Vec<String> = a
                .s("files")
                .map(|f| {
                    f.split(',')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            let mut report = a.s("report").unwrap_or_default();
            let summary = a.s("summary").unwrap_or_default();
            // `--report -`: el informe llega por stdin (las hijas de solo lectura no escriben archivos).
            let mut report_text = String::new();
            if report == "-" {
                std::io::stdin()
                    .read_to_string(&mut report_text)
                    .map_err(|e| format!("No se pudo leer el informe de stdin: {e}"))?;
                if report_text.trim().is_empty() {
                    return Err("--report - espera el informe por stdin: lxo done --summary \"...\" --report - <<'EOF' … EOF".into());
                }
                report.clear();
            }
            if report.is_empty() && report_text.is_empty() && summary.is_empty() {
                return Err("Falta --report <informe.md> (y --summary con una frase).".into());
            }
            (
                "done",
                call(
                    "done",
                    json!({ "summary": summary, "report": report, "report_text": report_text, "failed": a.b("failed"), "files": files }),
                    me,
                )?,
            )
        }
        "ask" => {
            let q = call(
                "ask",
                json!({ "question": need(sub(1).or_else(|| a.s("question")), "la pregunta")? }),
                me,
            )?;
            let id = q["question"].clone();
            eprintln!("Pregunta #{id} enviada a tu coordinador. Esperando respuesta…");
            let mut left = a.num("timeout-ms");
            loop {
                let chunk = left.map(|l| l.min(600_000)).unwrap_or(600_000);
                let r = call(
                    "await_reply",
                    json!({ "question": id, "timeout_ms": chunk }),
                    me,
                )?;
                if r["timeout"].as_bool() != Some(true) {
                    break ("ask", r);
                }
                if let Some(l) = left.as_mut() {
                    *l = l.saturating_sub(chunk);
                    if *l == 0 {
                        return Err(format!("Sin respuesta a la pregunta #{id} todavía. Sigue con lo que puedas o vuelve a esperar con: lxo ask --resume {id}"));
                    }
                }
            }
        }
        "reply" => (
            "reply",
            call(
                "reply",
                json!({ "question": need(sub(1), "el id de la pregunta")?, "answer": need(sub(2).or_else(|| a.s("answer")), "la respuesta")? }),
                me,
            )?,
        ),
        "send" => (
            "send",
            call(
                "send",
                json!({ "to": need(sub(1), "la tarea")?, "body": need(sub(2).or_else(|| a.s("body")), "el mensaje")? }),
                me,
            )?,
        ),
        "wait" => (
            "wait",
            call(
                "wait",
                json!({ "types": a.s("types"), "timeout_ms": a.num("timeout-ms").unwrap_or(600_000) }),
                me,
            )?,
        ),
        "check" => ("check", call("check", json!({}), me)?),
        "inbox" => ("inbox", call("inbox", json!({}), me)?),
        "list" => ("list", call("list", json!({}), me)?),
        "show" => ("show", call("show", json!({ "task": sub(1) }), me)?),
        "diff" => (
            "diff",
            call("diff", json!({ "task": need(sub(1), "la tarea")? }), me)?,
        ),
        "merge" => (
            "merge",
            call(
                "merge",
                json!({ "task": need(sub(1), "la tarea")?, "squash": a.b("squash"), "force": a.b("force") }),
                me,
            )?,
        ),
        "pr" => (
            "pr",
            call("pr", json!({ "task": need(sub(1), "la tarea")? }), me)?,
        ),
        "stop" => (
            "stop",
            call("stop", json!({ "task": need(sub(1), "la tarea")? }), me)?,
        ),
        "release" => (
            "release",
            call(
                "release",
                json!({ "task": need(sub(1), "la tarea")?, "force": a.b("force") }),
                me,
            )?,
        ),
        "issue" => {
            // `lxo issue LXB-12` es `lxo issue ver LXB-12`.
            let (accion, clave) =
                match (sub(1), sub(2)) {
                    (Some(x), Some(c))
                        if ["ver", "comentar", "mover", "vincular"].contains(&x.as_str()) =>
                    {
                        (x, c)
                    }
                    (Some(c), _) if c.contains('-') => ("ver".to_string(), c),
                    _ => return Err(
                        "Uso: lxo issue <ver|comentar|mover|vincular> <CLAVE> …  (mira `lxo help`)"
                            .into(),
                    ),
                };
            let mut texto = a.s("texto").or_else(|| sub(3)).unwrap_or_default();
            if accion == "comentar" && texto == "-" {
                texto.clear();
                std::io::stdin()
                    .read_to_string(&mut texto)
                    .map_err(|e| format!("No se pudo leer el comentario de stdin: {e}"))?;
            }
            let (tipo, referencia) = if let Some(r) = a.s("rama") {
                ("rama", r)
            } else if let Some(r) = a.s("pr") {
                ("pr", r)
            } else if let Some(r) = a.s("commit") {
                ("commit", r)
            } else {
                ("", String::new())
            };
            (
                "issue",
                call(
                    "issue",
                    json!({
                        "accion": accion, "clave": clave, "texto": texto,
                        "estado": a.s("estado").or_else(|| sub(3)),
                        "tipo": tipo, "ref": referencia, "url": a.s("url"),
                    }),
                    me,
                )?,
            )
        }
        other => return Err(format!("Comando desconocido: {other}. Ejecuta `lxo help`.")),
    };
    Ok((out.0.to_string(), out.1))
}

/// JSON del contrato de entrega por archivo (schema 1).
#[allow(clippy::too_many_arguments)]
fn report_json(
    task: &str,
    attempt: u64,
    ok: bool,
    summary: &str,
    files: &[String],
    report: Option<&str>,
    nonce: &str,
    created: u64,
) -> String {
    let mut v = json!({
        "schema": 1, "task": task, "attempt": attempt, "status": if ok { "done" } else { "failed" },
        "summary": summary, "files": files, "nonce": nonce, "created": created,
    });
    if let Some(r) = report.filter(|r| !r.trim().is_empty()) {
        v["report"] = Value::String(r.to_string());
    }
    v.to_string()
}

/// Bloque con marcadores para la salida: JSON en base64 (líneas de 76) y su sha256.
fn marker_block(json: &str, nonce: &str) -> String {
    use base64::Engine;
    use sha2::{Digest, Sha256};
    let hash: String = Sha256::digest(json.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let b64 = base64::engine::general_purpose::STANDARD.encode(json.as_bytes());
    let lines: Vec<&str> = b64
        .as_bytes()
        .chunks(76)
        .map(|c| std::str::from_utf8(c).unwrap_or(""))
        .collect();
    format!(
        "<<<LXO-REPORT v1 nonce={nonce} sha256={hash}>>>\n{}\n<<<LXO-REPORT-END nonce={nonce}>>>",
        lines.join("\n")
    )
}

/// Escribe `.tmp` y lo renombra; reintenta el rename ~2 s (Windows: archivo abierto).
fn write_atomic(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    let mut last = String::new();
    for _ in 0..20 {
        match std::fs::rename(&tmp, path) {
            Ok(()) => return Ok(()),
            Err(e) => last = e.to_string(),
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    Err(last)
}

fn select_command_host(args: &mut Args) -> Result<(), projects::Failure> {
    if !args.flags.contains_key("host") {
        return Ok(());
    }
    if args.duplicates.iter().any(|flag| flag == "host") || args.s("host").as_deref() == Some("") {
        return Err(projects::usage("Indica un solo destino con --host local."));
    }
    match args.s("host").as_deref() {
        None => return Err(projects::usage("Falta el destino de --host. Usa --host local.")),
        Some("local") => {}
        Some(_) => return Err(projects::Failure::Unavailable(
            "Este lxo aún no puede conectarse a un host remoto.".into(),
        )),
    }
    if !matches!((args.pos.first().map(String::as_str), args.pos.get(1).map(String::as_str)),
        (Some("attempt"), Some("start")))
    {
        args.flags.remove("host");
    }
    Ok(())
}

fn main() -> ExitCode {
    let mut a = parse(std::env::args().skip(1).collect());
    if let Err(error) = select_command_host(&mut a) {
        return projects::finish(Err(error), a.b("json"));
    }
    if matches!(a.at(0).as_deref(), Some("review-scope" | "review-report")) { return review_scope::run(&a); }
    if a.at(0).as_deref() == Some("panel") { return panel::run(&a); }
    if a.at(0).as_deref() == Some("race") {
        return race::run(&a);
    }
    if routes_attempt_control(&a) {
        return attempt_control::run(&a);
    }
    if a.at(0).as_deref() == Some("events") {
        return events::run(&a);
    }
    if a.at(0).as_deref() == Some("attention") {
        return attention::run(&a);
    }
    if a.at(0).as_deref() == Some("projects") {
        return projects::run(&a);
    }
    if a.at(0).as_deref() == Some("host") {
        return hosts::run(&a);
    }
    if a.at(0).as_deref() == Some("task") && a.at(1).as_deref() == Some("create") {
        return task_create::run(&a);
    }
    if matches!(a.at(0).as_deref(), Some("tasks" | "task")) {
        return tasks::run(&a);
    }
    if matches!(a.at(0).as_deref(), Some("attempts" | "attempt")) {
        if a.at(0).as_deref() == Some("attempt") && a.at(1).as_deref() == Some("fork") {
            return fork::run(&a);
        }
        if a.at(0).as_deref() == Some("attempt") && a.at(1).as_deref() == Some("handoff") {
            return handoff::run(&a);
        }
        return attempts::run(&a);
    }
    if a.at(0).as_deref() == Some("delegate") {
        return delegate::run(&a);
    }
    if a.at(0).as_deref() == Some("open") {
        return open::run(&a);
    }
    if a.at(0).as_deref() == Some("compare") {
        return compare::run(&a);
    }
    if a.at(0).as_deref() == Some("review") {
        return review::run(&a);
    }
    if a.at(0).as_deref() == Some("summary") {
        return summary::run(&a);
    }
    if a.at(0).as_deref() == Some("provider") {
        return provider::run(&a);
    }
    if a.at(0).as_deref() == Some("usage") {
        return usage::run(&a);
    }
    if a.at(0).as_deref() == Some("context") {
        return context::run(&a);
    }
    if a.at(0).as_deref() == Some("integrate") {
        return integration::run(&a);
    }
    // `lxo core restore`: vuelve a la base de antes del corte Task/Attempt (LXO-234). Lo aplica el siguiente arranque.
    if a.at(0).as_deref() == Some("core") && a.at(1).as_deref() == Some("restore") {
        let args = json!({ "copy": a.s("copy").unwrap_or_default(), "cancel": a.b("cancel") });
        return match call("core_restore", args, caller().as_deref()) {
            Ok(r) if a.b("json") => {
                println!("{}", serde_json::to_string_pretty(&r).unwrap_or_default());
                ExitCode::SUCCESS
            }
            Ok(r) if a.b("cancel") => {
                println!(
                    "{}",
                    if r["cancelled"] == true {
                        "Restauración retirada."
                    } else {
                        "No había ninguna restauración pedida."
                    }
                );
                ExitCode::SUCCESS
            }
            Ok(r) => {
                println!("Copia: {}", r["copy"].as_str().unwrap_or_default());
                println!("{}", r["message"].as_str().unwrap_or_default());
                ExitCode::SUCCESS
            }
            Err(e) => {
                eprintln!("lxo: {e}");
                ExitCode::FAILURE
            }
        };
    }
    // `lxo ask --resume <id>` reanuda la espera de una pregunta ya enviada.
    if a.at(0).as_deref() == Some("ask") && a.s("resume").is_some() {
        let id = a.s("resume").unwrap_or_default();
        return match call(
            "await_reply",
            json!({ "question": id, "timeout_ms": a.num("timeout-ms").unwrap_or(600_000) }),
            caller().as_deref(),
        ) {
            Ok(r) if r["timeout"].as_bool() != Some(true) => {
                println!("Respuesta: {}", r["answer"].as_str().unwrap_or(""));
                ExitCode::SUCCESS
            }
            Ok(_) => {
                eprintln!("Aún sin respuesta a #{id}.");
                ExitCode::from(3)
            }
            Err(e) => {
                eprintln!("lxo: {e}");
                ExitCode::FAILURE
            }
        };
    }
    match run(&a) {
        Ok((cmd, data)) => {
            if a.b("json") && cmd != "help" && cmd != "guide" {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&data).unwrap_or_default()
                );
            } else {
                println!("{}", human(&cmd, &data));
            }
            ExitCode::SUCCESS
        }
        Err(e) => {
            if a.b("json") {
                println!("{}", json!({ "ok": false, "error": e }));
            } else {
                eprintln!("lxo: {e}");
            }
            ExitCode::FAILURE
        }
    }
}

/// Snapshots del `--json` de lxo en `docs/core/fixtures/lxo/` (LXO-125): las leen los scripts y el TUI de Go, así
/// que cambiar una forma publicada exige subir su `v`. `LXO_WRITE_LXO_FIXTURES=1` las regenera; revísalas a mano.
#[cfg(test)]
fn snapshot(name: &str, got: &Value) {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../docs/core/fixtures/lxo")
        .join(name);
    if std::env::var_os("LXO_WRITE_LXO_FIXTURES").is_some() {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, serde_json::to_string_pretty(got).unwrap() + "\n").unwrap();
    }
    let raw = std::fs::read(&path).unwrap_or_else(|_| panic!("falta {}", path.display()));
    let want: Value = serde_json::from_slice(&raw).unwrap();
    assert_eq!(
        got, &want,
        "{name} cambió: si es a propósito, sube su `v`, regenera la fixture y anótalo en docs/core/LXO_CORTE.md"
    );
}

#[cfg(test)]
mod tests {
    /// Ejemplos de la guía (bloques de código y `código` en línea) con `lxo` encadenado.
    fn chained_examples(guide: &str) -> Vec<String> {
        let mut bad = vec![];
        let mut fence = false;
        for line in guide.lines() {
            if line.trim_start().starts_with("```") {
                fence = !fence;
                continue;
            }
            let snippets: Vec<&str> = if fence {
                vec![line]
            } else {
                line.split('`').skip(1).step_by(2).collect()
            };
            for sn in snippets {
                if !sn.contains("lxo ") {
                    continue;
                }
                // Lo que va entre comillas es texto, no shell.
                let mut out = String::new();
                let mut q = false;
                for c in sn.chars() {
                    if c == '"' {
                        q = !q;
                    } else if !q {
                        out.push(c);
                    }
                }
                if out.contains(';') || out.contains("&&") || out.contains('|') {
                    bad.push(sn.to_string());
                }
            }
        }
        bad
    }

    #[test]
    fn la_guia_no_encadena_comandos_lxo() {
        for (name, g) in [("coordinator", COORDINATOR), ("worker", WORKER)] {
            assert_eq!(chained_examples(g), Vec::<String>::new(), "{name}");
            assert!(g.contains("Un comando `lxo` por llamada"), "{name}");
        }
        // La comprobación detecta los casos que colgaron la prueba de punta a punta.
        assert_eq!(
            chained_examples("```\nlxo phase \"X\" --start; lxo check\n```").len(),
            1
        );
        assert_eq!(chained_examples("usa `lxo guide && lxo check`").len(), 1);
        assert_eq!(chained_examples("`lxo list | lxo show`").len(), 1);
        assert!(chained_examples("`lxo ask \"¿A; B | C?\"`").is_empty());
    }

    use super::*;

    fn p(s: &[&str]) -> Args {
        parse(s.iter().map(|x| x.to_string()).collect())
    }

    #[test]
    fn valida_el_host_antes_de_entregar_la_orden_al_core_local() {
        let mut remote = p(&["attempt", "stop", "t1-a1", "--confirm", "--host", "otro-host"]);
        assert!(matches!(select_command_host(&mut remote), Err(projects::Failure::Unavailable(_))));
        for command in [
            &["status", "--host"][..],
            &["status", "--host="][..],
            &["status", "--host", "otro-host", "--host", "local"][..],
        ] {
            assert!(matches!(select_command_host(&mut p(command)), Err(projects::Failure::Usage(_))));
        }

        let mut query = p(&["--host=local", "events", "--json"]);
        select_command_host(&mut query).unwrap();
        assert_eq!(query.at(0).as_deref(), Some("events"));
        assert!(!query.flags.contains_key("host"));

        let mut start = p(&["attempt", "start", "--host", "local"]);
        select_command_host(&mut start).unwrap();
        assert_eq!(start.s("host").as_deref(), Some("local"));
    }

    #[test]
    fn el_enrutamiento_reserva_queue_steer_y_stop_send_sin_cambiar_stop_normal() {
        for command in [
            &["queue", "list", "task-a1"][..],
            &["attempt", "queue", "task-a1"][..],
            &["attempt", "steer", "task-a1"][..],
            &["attempt", "stop", "task-a1", "--send"][..],
        ] {
            assert!(routes_attempt_control(&p(command)), "{command:?}");
        }
        for command in [
            &["attempt", "stop", "task-a1", "--confirm"][..],
            &["attempt", "resume", "task-a1"][..],
        ] {
            assert!(!routes_attempt_control(&p(command)), "{command:?}");
        }
    }

    #[test]
    fn flags_con_y_sin_valor() {
        let a = p(&["phase", "Tests", "--done", "--note", "12 ok"]);
        assert_eq!(a.at(1).as_deref(), Some("Tests"));
        assert!(a.b("done"));
        assert_eq!(a.s("note").as_deref(), Some("12 ok"));
        let a = p(&["spawn", "--agent=codex", "--shared", "--task", "x"]);
        assert_eq!(a.s("agent").as_deref(), Some("codex"));
        assert!(a.b("shared"));
        assert_eq!(a.s("task").as_deref(), Some("x"));
        let a = p(&["merge", "t3", "--squash", "--json"]);
        assert_eq!(a.at(1).as_deref(), Some("t3"));
        assert!(a.b("squash") && a.b("json"));
        let a = p(&["done", "--summary", "ok", "--report", "-"]);
        assert_eq!(a.s("report").as_deref(), Some("-"));
        let a = p(&["spawn", "--role", "explorador", "--task", "x"]);
        assert_eq!(a.s("role").as_deref(), Some("explorador"));
    }

    #[test]
    fn events_acepta_filtros_y_conserva_el_cursor_decimal_sin_perdida() {
        let args = p(&[
            "events",
            "--after",
            "9007199254740993",
            "--limit",
            "500",
            "--task",
            "t/17",
            "--kind-prefix",
            "task.",
            "--class",
            "state",
            "--follow",
            "--json",
        ]);
        let opts = super::events::parse_events_options(&args).unwrap();
        assert_eq!(opts.after, Some(9_007_199_254_740_993));
        assert_eq!(opts.query["limit"], "500");
        assert_eq!(opts.query["entity_kind"], "task");
        assert_eq!(opts.query["entity_id"], "t/17");
        assert_eq!(opts.query["kind_prefix"], "task.");
        assert_eq!(opts.query["class"], "state");
        assert!(opts.follow && opts.json);
    }

    #[test]
    fn run_close_person_envia_la_raiz_de_sesion_y_agent_usa_su_credencial() {
        assert_eq!(
            run_close_args(false, Some("root-task".into()), false).unwrap(),
            json!({ "root_task": "root-task", "force": false })
        );
        assert_eq!(
            run_close_args(true, None, true).unwrap(),
            json!({ "force": true })
        );
        assert!(run_close_args(false, None, false)
            .unwrap_err()
            .contains("raíz del run actual"));
    }

    #[test]
    fn person_cli_envia_la_raiz_de_sesion_sin_convertirla_en_caller() {
        let mut args = json!({ "pending_id": "sp1" });
        attach_session_context(&mut args, Some("root-task".into()));
        assert_eq!(args["root_task"], "root-task");
        assert_eq!(args["session"], true);
        assert!(
            args.get("caller").is_none(),
            "la raíz es contexto, la identidad viene de la credencial"
        );
    }

    #[test]
    fn events_rechaza_filtros_incompatibles_y_cursor_fuera_de_rango() {
        for args in [
            vec!["events", "--task", "t1", "--entity-kind", "run"],
            vec!["events", "--kind", "task.done", "--kind-prefix", "task."],
            vec!["events", "--entity-id", "t1"],
            vec!["events", "--after", "9223372036854775808"],
            vec!["events", "--after", "+1"],
        ] {
            let args = args.iter().copied().collect::<Vec<_>>();
            assert!(
                super::events::parse_events_options(&p(&args)).is_err(),
                "{args:?}"
            );
        }
    }

    #[test]
    fn events_asigna_codigos_de_salida_a_cursor_invalido_y_argumento_ausente() {
        let invalid_cursor =
            super::events::parse_events_options(&p(&["events", "--after", "+1"])).unwrap_err();
        assert_eq!(invalid_cursor.exit_code(), 6);
        let missing_value =
            super::events::parse_events_options(&p(&["events", "--after"])).unwrap_err();
        assert_eq!(missing_value.exit_code(), 2);
    }

    #[test]
    fn events_snapshot_json_y_linea_humana_son_estables_y_no_exponen_payload_en_humano() {
        let response = json!({ "ok": true, "data": {
            "v": 1,
            "events": [{
                "seq": 9007199254740993_i64, "ts": 1792045113470_i64, "v": 1,
                "id": "event-1", "kind": "task.created", "class": "state",
                "actor": { "kind": "system", "id": null }, "channel": "core", "client_id": null,
                "project_id": null, "run_id": "r1", "entity": { "kind": "task", "id": "t2" },
                "correlation_id": null, "payload": { "secret": "must-not-print" }
            }],
            "next_cursor": 9007199254740993_i64, "has_more": false,
            "head_seq": 9007199254740993_i64, "limit": 100
        }});
        let page = super::events::parse_events_page(&response, 0).unwrap();
        let compact = super::events::events_json(&page.data).unwrap();
        assert_eq!(compact, "{\"events\":[{\"actor\":{\"id\":null,\"kind\":\"system\"},\"channel\":\"core\",\"class\":\"state\",\"client_id\":null,\"correlation_id\":null,\"entity\":{\"id\":\"t2\",\"kind\":\"task\"},\"id\":\"event-1\",\"kind\":\"task.created\",\"payload\":{\"secret\":\"must-not-print\"},\"project_id\":null,\"run_id\":\"r1\",\"seq\":9007199254740993,\"ts\":1792045113470,\"v\":1}],\"has_more\":false,\"head_seq\":9007199254740993,\"limit\":100,\"next_cursor\":9007199254740993,\"v\":1}");
        let line = super::events::events_human_line(&page.events[0]).unwrap();
        assert_eq!(
            line,
            "9007199254740993  2026-10-15T06:18:33.470Z  task.created  task:t2  system  run=r1"
        );
        assert!(!line.contains("must-not-print"));
    }

    #[test]
    fn events_rechaza_repeticion_de_seq_tras_reconectar_desde_el_cursor_confirmado() {
        let page = json!({ "ok": true, "data": {
            "v": 1, "events": [{ "seq": 5 }], "next_cursor": 5,
            "has_more": true, "head_seq": 9, "limit": 2
        }});
        assert!(super::events::parse_events_page(&page, 4).is_ok());
        assert!(super::events::parse_events_page(&page, 5).is_err());
    }

    #[test]
    fn ayuda_lista_el_event_log_autenticado() {
        assert!(super::HELP.contains("lxo events"));
        assert!(super::events::HELP.contains("--follow"));
        assert!(super::events::HELP.contains("--after"));
        assert!(super::HELP.contains("lxo review"));
        assert!(super::review::HELP.contains("--accept"));
    }

    #[test]
    fn informe_por_archivo_y_marcadores() {
        use base64::Engine;
        let j = report_json("t3", 1, true, "ok", &["a.rs".into()], Some("# t3"), "n1", 5);
        let v: Value = serde_json::from_str(&j).unwrap();
        assert_eq!(
            (
                v["schema"].as_u64(),
                v["task"].as_str(),
                v["status"].as_str(),
                v["nonce"].as_str()
            ),
            (Some(1), Some("t3"), Some("done"), Some("n1"))
        );
        let b = marker_block(&j, "n1");
        let lines: Vec<&str> = b.lines().collect();
        assert!(
            lines[0].starts_with("<<<LXO-REPORT v1 nonce=n1 sha256=") && lines[0].ends_with(">>>")
        );
        assert_eq!(*lines.last().unwrap(), "<<<LXO-REPORT-END nonce=n1>>>");
        assert!(lines[1..lines.len() - 1].iter().all(|l| l.len() <= 76));
        let payload: String = lines[1..lines.len() - 1].concat();
        assert_eq!(
            base64::engine::general_purpose::STANDARD
                .decode(payload)
                .unwrap(),
            j.as_bytes()
        );
        let dir = std::env::temp_dir().join(format!("lxo-report-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("report.json");
        write_atomic(&path, j.as_bytes()).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), j);
        assert!(!dir.join("report.json.tmp").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn issue_legible() {
        let data = json!({ "accion": "ver", "issue": {
            "clave": "LXB-12", "titulo": "Notarizar macOS", "prioridad": 4, "rama": "lx/lxb-12-macos",
            "estado": { "nombre": "En curso" }, "descripcion": "Firmar y notarizar.",
            "estados": [{ "id": "a", "nombre": "En curso" }, { "id": "b", "nombre": "Hecho" }],
            "subtareas_lista": [{ "clave": "LXB-13", "titulo": "Runner", "estado_id": "b" }],
            "comentarios_lista": [{ "texto": "Listo el runner", "de_agente": "implementador" }],
        }});
        let t = issue_human(&data);
        assert!(t.starts_with(
            "LXB-12 · Notarizar macOS\nEstado: En curso · prioridad urgente · rama lx/lxb-12-macos"
        ));
        assert!(t.contains("  LXB-13 · Runner [Hecho]"));
        assert!(t.contains("[agente implementador] Listo el runner"));
        assert!(t.ends_with("Estados del equipo: En curso, Hecho"));
        assert_eq!(
            issue_human(&json!({ "accion": "mover", "clave": "LXB-12", "estado": "Hecho" })),
            "LXB-12 está ahora en «Hecho»."
        );
    }

    #[test]
    fn recordatorio_de_cierre_en_wait_y_merge() {
        let wait = human(
            "wait",
            &json!({ "messages": [], "open_children": [], "hint": "Cierra con `lxo run close`." }),
        );
        assert!(wait.contains("lxo run close"));
        let merge = human(
            "merge",
            &json!({ "merged": "b", "into": "/r", "hint": "Cierra con `lxo run close`." }),
        );
        assert!(merge.ends_with("lxo run close`."));
        assert!(!human("merge", &json!({ "merged": "b", "into": "/r" })).contains("run close"));
    }

    #[test]
    fn cierre_de_run_legible() {
        let data = json!({
            "run": "r3", "stopped": ["t5"], "terminals": ["t4", "t5"],
            "released": [{ "task": "t4", "branch": "lx/r3/t4-api", "branch_deleted": true }],
            "kept": [{ "task": "t5", "branch": "lx/r3/t5-ui", "reason": "rama sin fusionar" }],
        });
        let t = run_close_human(&data);
        assert!(t.starts_with("Run r3 cerrado"));
        assert!(t.contains("Paradas (seguían en marcha): t5."));
        assert!(t.contains("Terminales cerradas: t4, t5."));
        assert!(t.contains("  t4 · worktree borrado y rama lx/r3/t4-api borrada"));
        assert!(t.contains("  t5 · lx/r3/t5-ui · rama sin fusionar"));
        assert!(t.contains("La sesión de esta carpeta se conserva"));
        assert!(!keeps_nothing(&data));
        assert!(keeps_nothing(&json!({ "kept": [] })));
        let limpio = run_close_human(
            &json!({ "run": "r3", "released": [{ "task": "t4", "branch": "b", "branch_deleted": false }] }),
        );
        assert!(limpio.contains("se borró") && limpio.contains("rama b conservada"));
        assert!(run_close_human(&json!({ "run": "r3" })).contains("Worktrees liberados: ninguno."));
    }

    #[test]
    fn resultado_de_la_aprobacion() {
        assert!(approval_result("sp1", &json!({ "status": "pending" })).is_none());
        let ok = approval_result("sp1", &json!({ "status": "approved", "task": { "task": "t3", "agent": "claude", "status": "running" } })).unwrap().unwrap();
        assert!(human("spawn", &ok).starts_with("Hija t3 lanzada con claude"));
        let r = approval_result(
            "sp1",
            &json!({ "status": "rejected", "reason": "no hace falta" }),
        )
        .unwrap()
        .unwrap_err();
        assert!(r.contains("no aprobó") && r.contains("no hace falta"));
        assert!(approval_result(
            "sp1",
            &json!({ "status": "launch_failed", "reason": "sin worktree" })
        )
        .unwrap()
        .unwrap_err()
        .contains("no se pudo lanzar"));
        assert!(approval_result("sp1", &json!({ "status": "expired" }))
            .unwrap()
            .unwrap_err()
            .contains("venció"));
        // Un host viejo que lanza directamente sigue funcionando.
        assert_eq!(
            await_approval(json!({ "task": "t1" }), None).unwrap()["task"],
            "t1"
        );
    }

    #[test]
    fn flags_de_issue() {
        let a = p(&["issue", "comentar", "LXB-12", "--texto", "-"]);
        assert_eq!(a.s("texto").as_deref(), Some("-"));
        let a = p(&[
            "issue",
            "vincular",
            "LXB-12",
            "--pr",
            "#4",
            "--url",
            "https://github.com/x/y/pull/4",
        ]);
        assert_eq!(a.s("pr").as_deref(), Some("#4"));
    }

    /// LXO-125 · `lxo events --attempt` es el atajo de los eventos de un intento; no se combina con --task.
    #[test]
    fn events_attempt_es_el_atajo_de_la_entidad_attempt() {
        let p = |raw: &[&str]| super::parse(raw.iter().map(|s| s.to_string()).collect());
        let opts =
            super::events::parse_events_options(&p(&["events", "--attempt", "t3-a2"])).unwrap();
        assert_eq!(
            (
                opts.query["entity_kind"].as_str(),
                opts.query["entity_id"].as_str()
            ),
            ("attempt", "t3-a2")
        );
        for raw in [
            &["events", "--attempt", "t3-a2", "--task", "t3"][..],
            &["events", "--attempt", "t3-a2", "--entity-kind", "task"],
            &["events", "--attempt"],
        ] {
            assert!(
                super::events::parse_events_options(&p(raw)).is_err(),
                "{raw:?}"
            );
        }
    }
}
