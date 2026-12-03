//! Janela animada enquanto o instalador aplica uma atualização no Windows (padrão do RenanDock).
//!
//! `updater.ts` baixa o instalador NSIS, chama `spawn` (comando `update_splash_start`) e manda o
//! atualizador do Tauri abrir o instalador em modo silencioso, que encerra o app. `spawn` copia este
//! exe para a pasta temporária com outro nome (o instalado vai ser substituído, e o instalador encerra processos com o nome do app) e
//! inicia a cópia com [`ARG`] e o caminho do exe instalado. A cópia só mostra `splash.html` (HTML e CSS,
//! sem o app) e fecha quando a nova versão apaga a marca (`done`, com a janela já carregada). Se em 3 min
//! nada abriu (instalador silencioso falhou ou o app novo não subiu), abre o exe instalado, para o
//! usuário não ficar sem app nem aviso.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use tauri::{WebviewUrl, WebviewWindowBuilder};

pub const ARG: &str = "--update-splash";
const GIVE_UP: Duration = Duration::from_secs(180);

fn temp(name: &str) -> PathBuf {
    std::env::temp_dir().join(name)
}

/// Existe enquanto a atualização está sendo aplicada; a nova versão a apaga ao abrir.
fn flag() -> PathBuf {
    temp("renanmail-update-splash.flag")
}

fn copy() -> PathBuf {
    temp("RenanMail-atualizando.exe")
}

fn webview_dir() -> PathBuf {
    temp("renanmail-update-splash-webview")
}

/// Chamado logo antes de abrir o instalador. Sem splash, a atualização segue igual.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn spawn() {
    let run = || -> std::io::Result<()> {
        let exe = std::env::current_exe()?;
        std::fs::copy(&exe, copy())?;
        std::fs::write(flag(), b"")?;
        std::process::Command::new(copy()).arg(ARG).arg(exe).spawn()?;
        Ok(())
    };
    match run() {
        Ok(()) => crate::diag::log("atualização: splash aberto"),
        Err(e) => crate::diag::log(&format!("atualização: splash não abriu ({e})")),
    }
}

/// O instalador nem abriu (o app segue aberto, com o erro na tela): o splash fecha.
pub fn cancel() {
    std::fs::remove_file(flag()).ok();
}

/// A nova versão abriu: dá tempo de a interface carregar, apaga a marca (o splash fecha em até
/// 300 ms) e depois limpa a cópia do exe e o perfil do WebView que ele deixou na pasta temporária.
pub fn done() {
    if !flag().exists() {
        return;
    }
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(2));
        std::fs::remove_file(flag()).ok();
        std::thread::sleep(Duration::from_secs(3));
        std::fs::remove_file(copy()).ok();
        std::fs::remove_dir_all(webview_dir()).ok();
    });
}

/// Processo do splash: só a janela, sem plugins, banco nem as janelas do `tauri.conf.json`.
pub fn run(mut context: tauri::Context<tauri::Wry>) {
    context.config_mut().app.windows.clear();
    let installed = std::env::args_os().skip_while(|a| a != ARG).nth(1);
    tauri::Builder::default()
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "splash", WebviewUrl::App("splash.html".into()))
                .title("Atualizando o RenanMail")
                .inner_size(480.0, 300.0)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .always_on_top(true)
                .center()
                // Perfil do WebView2 separado: o da nova versão abre ao mesmo tempo, com outras opções.
                .data_directory(webview_dir())
                .build()?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let t0 = Instant::now();
                while flag().exists() && t0.elapsed() < GIVE_UP {
                    std::thread::sleep(Duration::from_millis(300));
                }
                if flag().exists() {
                    std::fs::remove_file(flag()).ok();
                    if let Some(exe) = installed {
                        std::process::Command::new(exe).spawn().ok();
                    }
                }
                handle.exit(0);
            });
            Ok(())
        })
        .run(context)
        .expect("erro ao abrir o splash de atualização");
}
