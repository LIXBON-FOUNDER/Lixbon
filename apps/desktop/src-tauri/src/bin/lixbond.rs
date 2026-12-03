use std::process::ExitCode;

fn main() -> ExitCode {
    let mut args = std::env::args_os().skip(1);
    match (args.next().as_deref().and_then(|arg| arg.to_str()), args.next()) {
        (Some("--foreground"), None) => match app_lixbon_lib::run_headless() {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("lixbond: {error}");
                ExitCode::FAILURE
            }
        },
        (Some("--help" | "-h"), None) => {
            println!("Uso: lixbond --foreground");
            ExitCode::SUCCESS
        }
        _ => {
            eprintln!("Uso: lixbond --foreground");
            ExitCode::from(2)
        }
    }
}
