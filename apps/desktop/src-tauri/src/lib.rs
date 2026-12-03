//! Core compartido por Desktop y el runtime sin interfaz.

/// Evita que los procesos de consola (git, explorer) abran una ventana propia.
pub(crate) fn hide_console(cmd: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

#[cfg(feature = "desktop")]
mod auth_loopback;
#[cfg(feature = "desktop")]
mod auth_session;
#[cfg(feature = "desktop")]
mod claude_code;
#[cfg(feature = "desktop")]
mod desktop;
#[cfg(feature = "desktop")]
mod env_path;
#[cfg(feature = "desktop")]
mod mascota;
#[cfg(feature = "desktop")]
mod mcp;
#[cfg(feature = "desktop")]
mod preview_proxy;
#[cfg(feature = "desktop")]
mod share;
#[cfg(feature = "desktop")]
mod skills_catalog;
#[cfg(feature = "desktop")]
mod team;
#[cfg(feature = "desktop")]
mod visual_server;

#[cfg(feature = "desktop")]
pub use desktop::run;

// El servidor local comparte el dominio completo con Desktop, que añade sus propios comandos.
#[cfg_attr(not(feature = "desktop"), allow(dead_code))]
mod orch;
#[cfg_attr(not(feature = "desktop"), allow(dead_code))]
mod proctable;
mod secure_store;
// Almacén SQLite del Core (slice B). C1 lo abre en `Core::init` solo para guardar una
// instantánea de arranque: el Core sigue operando con state.json hasta C2.
#[allow(dead_code)]
mod store;
// Inspeccion de ACL de Windows para las pruebas de permisos (no existe fuera de `cargo test`).
#[cfg(test)]
mod acl_test_util;

#[cfg(feature = "headless")]
pub use orch::run_headless;
