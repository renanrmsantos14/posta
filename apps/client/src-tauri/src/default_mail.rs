//! RenanMail como programa de email: registro no Windows e entrega dos links `mailto:` à interface.
//!
//! O Windows não deixa um app se definir como padrão: ele só se registra como candidato (chaves no
//! HKCU) e a pessoa escolhe em Configurações › Aplicativos padrão. O link chega como argumento do
//! processo; com o app já aberto, pela instância única.

use tauri::{AppHandle, Emitter, Manager, State};

use crate::{AppState, Lock};

/// O primeiro argumento que é um link `mailto:`.
pub fn from_args<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    args.into_iter().find(|a| a.get(..7).is_some_and(|p| p.eq_ignore_ascii_case("mailto:")))
}

/// Guarda o link até a interface buscar e avisa que chegou um.
pub fn request(app: &AppHandle, url: String) {
    *app.state::<AppState>().pending_mailto.lk() = Some(url);
    app.emit("open-mailto", ()).ok();
}

/// O link pendente, uma única vez.
#[tauri::command]
pub fn take_pending_mailto(state: State<'_, AppState>) -> Option<String> {
    state.pending_mailto.lk().take()
}

/// Abre a tela do Windows onde se escolhe o programa de email padrão.
#[tauri::command]
pub fn open_default_mail_settings() -> Result<(), String> {
    #[cfg(windows)]
    return open::that("ms-settings:defaultapps?registeredAppUser=RenanMail").map_err(|e| e.to_string());
    #[cfg(not(windows))]
    Err("disponível só no Windows".into())
}

/// Grava (a cada início, para valer também depois do atualizador) as chaves que põem o RenanMail na
/// lista de programas de email. O desinstalador as remove (`windows/hooks.nsh`).
#[cfg(windows)]
pub fn register() {
    // Build de desenvolvimento não pode tomar o lugar do app instalado.
    if cfg!(debug_assertions) {
        return;
    }
    if let Err(e) = write_keys() {
        crate::diag::log(&format!("mailto: falha ao registrar: {e}"));
    }
}

#[cfg(windows)]
fn write_keys() -> Result<(), Box<dyn std::error::Error>> {
    use windows_registry::CURRENT_USER;
    const CLASS: &str = r"Software\Classes\RenanMail.mailto";
    const CAPABILITIES: &str = r"Software\Clients\Mail\RenanMail\Capabilities";

    let exe = std::env::current_exe()?.to_string_lossy().into_owned();
    let class = CURRENT_USER.create(CLASS)?;
    class.set_string("", "URL:MailTo")?;
    class.set_string("URL Protocol", "")?;
    CURRENT_USER.create(format!(r"{CLASS}\DefaultIcon"))?.set_string("", format!("{exe},0"))?;
    CURRENT_USER.create(format!(r"{CLASS}\shell\open\command"))?.set_string("", format!("\"{exe}\" \"%1\""))?;
    CURRENT_USER.create(r"Software\Clients\Mail\RenanMail")?.set_string("", "RenanMail")?;
    let caps = CURRENT_USER.create(CAPABILITIES)?;
    caps.set_string("ApplicationName", "RenanMail")?;
    caps.set_string("ApplicationDescription", "Cliente de email")?;
    CURRENT_USER.create(format!(r"{CAPABILITIES}\URLAssociations"))?.set_string("mailto", "RenanMail.mailto")?;
    CURRENT_USER.create(r"Software\RegisteredApplications")?.set_string("RenanMail", CAPABILITIES)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::from_args;

    fn args(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn acha_so_o_link_mailto() {
        assert_eq!(from_args(args(&["posta.exe", "MailTo:a@b.com?subject=x"])), Some("MailTo:a@b.com?subject=x".into()));
        assert_eq!(from_args(args(&["posta.exe", "--minimized", "https://x.com", "é"])), None);
    }
}
