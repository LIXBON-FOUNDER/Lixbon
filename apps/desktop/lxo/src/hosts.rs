//! Inventario de hosts autenticado. Cada ruta se muestra junto a la identidad de su host.

use std::process::ExitCode;

use serde_json::{json, Value};

use crate::client_auth::{self, RpcFailure};
use crate::events::clean;
use crate::projects::{self, Failure};
use crate::Args;

const HELP: &str = "Uso: lxo host list [--json] | lxo host status [HOST_ID] [--json]

Consulta los hosts registrados en el Core autenticado. La disponibilidad y la
identidad vienen del Core. Sin HOST_ID, status consulta el host local.
";

#[derive(Debug, PartialEq, Eq)]
enum Request {
    Help,
    List,
    Status(Option<String>),
}

fn parse(args: &Args) -> Result<Request, Failure> {
    if !args.duplicates.is_empty()
        || args
            .flags
            .iter()
            .any(|(key, value)| !matches!(key.as_str(), "json" | "help") || !value.is_boolean())
    {
        return Err(projects::usage(HELP));
    }
    if args.b("help") {
        return Ok(Request::Help);
    }
    match args
        .pos
        .iter()
        .skip(1)
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        ["help"] => Ok(Request::Help),
        ["list"] => Ok(Request::List),
        ["status"] => Ok(Request::Status(None)),
        ["status", id] if !id.trim().is_empty() => Ok(Request::Status(Some((*id).into()))),
        _ => Err(projects::usage(HELP)),
    }
}

fn query_failure(error: RpcFailure) -> Failure {
    match error {
        RpcFailure::Rejected(message) if message.starts_with("hosts_list_auth_required") => {
            Failure::Auth("Los hosts solo se pueden consultar como persona autenticada.".into())
        }
        RpcFailure::Rejected(message) if message.starts_with("core_model_inactive") => {
            Failure::Version(
                "El registro de hosts requiere el modelo Task/Attempt del Core.".into(),
            )
        }
        RpcFailure::Rejected(message) if message.starts_with("hosts_list_unavailable") => {
            Failure::Unavailable("El almacén de hosts del Core no está disponible.".into())
        }
        RpcFailure::Rejected(message) if message.starts_with("Comando desconocido") => {
            Failure::Version("El Core no ofrece el registro de hosts. Actualiza Lixbon.".into())
        }
        other => projects::failure(other),
    }
}

fn host_id(value: &Value) -> Option<&str> {
    value["host_id"].as_str().filter(|id| !id.trim().is_empty())
}

fn hosts(data: &Value) -> Result<&[Value], Failure> {
    data["hosts"]
        .as_array()
        .filter(|rows| {
            let mut ids = std::collections::HashSet::new();
            rows.iter()
                .all(|host| host_id(host).is_some_and(|id| ids.insert(id)))
                && match data.get("self") {
                    Some(Value::Null) => true,
                    Some(Value::String(id)) => ids.contains(id.as_str()),
                    _ => false,
                }
        })
        .map(Vec::as_slice)
        .ok_or_else(|| Failure::Version("El Core devolvió un inventario de hosts inválido.".into()))
}

fn status<'a>(data: &'a Value, id: Option<&str>) -> Result<&'a Value, Failure> {
    let rows = hosts(data)?;
    let id = id
        .or_else(|| data["self"].as_str())
        .ok_or_else(|| Failure::NotFound("El Core todavía no registra un host local.".into()))?;
    rows.iter()
        .find(|host| host_id(host) == Some(id))
        .ok_or_else(|| Failure::NotFound(format!("El Core no registra el host «{}».", clean(id))))
}

fn host_text(host: &Value, local_id: Option<&str>) -> String {
    let id = host_id(host).unwrap_or_default();
    let label = host["label"].as_str().unwrap_or(id);
    let availability = match host["availability"].as_str() {
        Some("online") => "en línea",
        Some("stale") => "sin señal reciente",
        _ => "estado sin datos",
    };
    let scope = if local_id == Some(id) {
        " · local"
    } else {
        ""
    };
    format!("{} ({}) · {availability}{scope}", clean(label), clean(id))
}

fn execute(request: Request, as_json: bool) -> Result<(), Failure> {
    if request == Request::Help {
        print!("{HELP}");
        return Ok(());
    }
    let data = client_auth::rpc("hosts_list", &json!({}), &crate::cwd()).map_err(query_failure)?;
    let local_id = data["self"].as_str();
    match request {
        Request::Help => unreachable!(),
        Request::List => {
            let rows = hosts(&data)?;
            if as_json {
                println!("{data}");
            } else if rows.is_empty() {
                println!("El Core todavía no registra hosts.");
            } else {
                for host in rows {
                    println!("{}", host_text(host, local_id));
                }
            }
        }
        Request::Status(id) => {
            let host = status(&data, id.as_deref())?;
            if as_json {
                println!("{host}");
            } else {
                println!("{}", host_text(host, local_id));
                if let Some(version) = host["app_version"].as_str() {
                    println!("Core {}", clean(version));
                }
                for location in host["locations"].as_array().into_iter().flatten() {
                    if let (Some(project), Some(path)) =
                        (location["project_id"].as_str(), location["path"].as_str())
                    {
                        let state = if location["state"] == "missing" {
                            " · ausente"
                        } else {
                            ""
                        };
                        println!("  {} · {}{state}", clean(project), clean(path));
                    }
                }
            }
        }
    }
    Ok(())
}

pub(super) fn run(args: &Args) -> ExitCode {
    let json = args.b("json");
    projects::finish(parse(args).and_then(|request| execute(request, json)), json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_usa_identidad_exacta_y_conserva_un_host_sin_senal() {
        let inventory = json!({
            "self": "pasto",
            "hosts": [
                { "host_id": "pasto", "label": "Pasto", "availability": "online" },
                { "host_id": "bogota", "label": "Bogotá", "availability": "stale" },
            ]
        });
        assert_eq!(status(&inventory, None).unwrap()["host_id"], "pasto");
        let remote = status(&inventory, Some("bogota")).unwrap();
        assert_eq!(
            host_text(remote, Some("pasto")),
            "Bogotá (bogota) · sin señal reciente"
        );
        assert!(matches!(
            status(&inventory, Some("Bogotá")),
            Err(Failure::NotFound(_))
        ));
    }
}
