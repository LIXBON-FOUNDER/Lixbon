use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let foreground = args.first().is_some_and(|arg| arg == "--foreground");
    let relay = args.len() == 2 && args[1] == "--relay";
    if foreground && (args.len() == 1 || relay) {
        return match app_lixbon_lib::run_headless(relay) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("lixbond: {error}");
                ExitCode::FAILURE
            }
        };
    }
    let usage = "Uso: lixbond --foreground [--relay]";
    if args.len() == 1 && (args[0] == "--help" || args[0] == "-h") {
        println!("{usage}");
        return ExitCode::SUCCESS;
    }
    eprintln!("{usage}");
    ExitCode::from(2)
}
