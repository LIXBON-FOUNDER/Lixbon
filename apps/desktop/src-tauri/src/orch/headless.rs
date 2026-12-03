//! Aloja el Core en un proceso de consola con el mismo bloqueo y servidor local que Desktop.

use std::future::Future;
use std::sync::Arc;

use serde_json::Value;

use super::host::{Gateway, Host};
use super::Orch;

struct HeadlessHost;

impl Host for HeadlessHost {
    fn emit(&self, _: &str, _: &Value) {
        // Los clientes locales consumen el Event Log por HTTP.
    }

    fn notify(&self, title: &str, _: &str) {
        eprintln!("lixbond: {title}");
    }

    fn gateway(&self) -> Result<Gateway, String> {
        Err("La sesión de Lixbon Team se abre desde Desktop".into())
    }
}

pub fn run_headless(relay: bool) -> Result<(), String> {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|error| format!("no se pudo preparar el apagado: {error}"))?;
    runtime.block_on(run_with_signals(relay))
}

#[cfg(unix)]
async fn run_with_signals(relay: bool) -> Result<(), String> {
    use tokio::signal::unix::{signal, SignalKind};
    let mut interrupt = signal(SignalKind::interrupt()).map_err(|error| error.to_string())?;
    let mut terminate = signal(SignalKind::terminate()).map_err(|error| error.to_string())?;
    run_until(relay, async {
        tokio::select! {
            _ = interrupt.recv() => {},
            _ = terminate.recv() => {},
        }
    })
    .await
}

#[cfg(windows)]
async fn run_with_signals(relay: bool) -> Result<(), String> {
    let mut interrupt = tokio::signal::windows::ctrl_c().map_err(|error| error.to_string())?;
    run_until(relay, async {
        interrupt.recv().await;
    })
    .await
}

async fn run_until(relay: bool, stop: impl Future<Output = ()>) -> Result<(), String> {
    let core = Orch::default().0;
    core.init(Arc::new(HeadlessHost))?;
    if !core.settings().enabled {
        return Err("activa el Orquestador en Desktop antes de iniciar lixbond".into());
    }
    if let Err(error) = core.start_server() {
        core.shutdown();
        return Err(error);
    }
    eprintln!("lixbond: Core disponible para clientes locales");
    let (signal, listener) = tokio::sync::watch::channel(false);
    let connection = relay.then(|| tokio::spawn(super::runtime_relay::run(core.clone(), listener)));
    stop.await;
    if let Some(connection) = connection {
        let _ = signal.send(true);
        let _ = connection.await;
    }
    core.shutdown();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secure_store::MemoryStore;

    #[test]
    fn el_core_sin_ventana_publica_su_servidor_y_excluye_otro_escritor() {
        let (_cleanup, data, storage) = super::super::boot_tests::dirs();
        let core = Orch::default().0;
        core.init_in(Arc::new(HeadlessHost), &data, &storage).unwrap();

        let second = Orch::default().0;
        assert!(second.init_in(Arc::new(HeadlessHost), &data, &storage).is_err());

        let discovery = data.join("orch.json");
        core.start_server_with(&MemoryStore::new(), &data.join("cli-client.json"), &discovery)
            .unwrap();
        let metadata: Value = super::super::read_json(&discovery).unwrap();
        assert!(metadata["port"].as_u64().is_some_and(|port| port > 0));
        assert_eq!(metadata["pid"], std::process::id());
        core.stop_server_with(&discovery);
        assert!(!discovery.exists());
    }
}
