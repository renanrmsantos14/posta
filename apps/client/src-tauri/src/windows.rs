//! Janelas separadas (desktop): uma mensagem ou a escrita numa janela própria, com a mesma SPA.
//!
//! A janela nova carrega `index.html?janela=mensagem&id=N` (rótulo `msg-N`) ou
//! `index.html?janela=escrita&rascunho=<id>` (rótulo `escrita-<id>`); a capability `popout.json` cobre os
//! dois prefixos. Quem sincroniza, faz IDLE e notifica é só a principal: a UI das secundárias não liga nada disso.
//! Secundárias fecham de verdade (não vão para a bandeja). Fechar a principal para a bandeja deixa as
//! secundárias abertas; fechar a principal de verdade fecha todas (as de escrita gravam o rascunho antes),
//! e o processo termina com a última janela, sem ficar órfão. No Android os comandos respondem erro.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

#[cfg(desktop)]
use tauri::Manager;
use tauri::{AppHandle, Window, WindowEvent};

/// O que o rascunho salvo não guarda (anexos, remetente, título), da janela de origem até a de escrita.
/// Fica só até a janela nova buscar (`take_compose_handoff`).
fn handoffs() -> &'static Mutex<HashMap<String, serde_json::Value>> {
    static H: OnceLock<Mutex<HashMap<String, serde_json::Value>>> = OnceLock::new();
    H.get_or_init(Default::default)
}

/// Id de rascunho vira parte do rótulo da janela: só letras, dígitos e hífen.
fn clean(id: &str) -> Option<String> {
    let ok = !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    ok.then(|| id.to_string())
}

#[cfg(desktop)]
fn focus_or_build(app: &AppHandle, label: &str, url: String, title: &str, size: (f64, f64)) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(label) {
        w.show().ok();
        w.unminimize().ok();
        w.set_focus().ok();
        return Ok(());
    }
    tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App(url.into()))
        .title(title)
        .inner_size(size.0, size.1)
        .min_inner_size(360.0, 480.0)
        .disable_drag_drop_handler()
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Abre a mensagem numa janela própria; se ela já está aberta, traz essa para a frente.
#[tauri::command]
pub fn open_message_window(app: AppHandle, id: i64, title: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        focus_or_build(&app, &format!("msg-{id}"), format!("index.html?janela=mensagem&id={id}"), &title, (960.0, 800.0))
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, id, title);
        Err("Janelas separadas só existem no computador.".into())
    }
}

/// Leva a escrita para uma janela própria. `handoff` é o Composer inteiro (com anexos); o texto já está no rascunho `draft`.
#[tauri::command]
pub fn open_compose_window(app: AppHandle, draft: String, title: String, handoff: serde_json::Value) -> Result<(), String> {
    let id = clean(&draft).ok_or("Rascunho inválido.")?;
    #[cfg(desktop)]
    {
        handoffs().lock().unwrap_or_else(|e| e.into_inner()).insert(id.clone(), handoff);
        focus_or_build(&app, &format!("escrita-{id}"), format!("index.html?janela=escrita&rascunho={id}"), &title, (820.0, 760.0))
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, id, title, handoff);
        Err("Janelas separadas só existem no computador.".into())
    }
}

/// A janela de escrita busca (uma vez) o que veio da janela de origem.
#[tauri::command]
pub fn take_compose_handoff(draft: String) -> Option<serde_json::Value> {
    handoffs().lock().unwrap_or_else(|e| e.into_inner()).remove(&draft)
}

/// Fechar janela. Secundária: fecha normalmente. Principal: com a bandeja (opção `closeToTray`), só esconde
/// e as secundárias seguem abertas; sem ela, pede às secundárias que fechem (cada uma grava o que tem) e
/// fecha; o app termina quando a última janela sai.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    #[cfg(desktop)]
    if let WindowEvent::CloseRequested { api, .. } = event {
        if window.label() != "main" {
            return;
        }
        if crate::tray::hide_on_close(window.app_handle()) {
            api.prevent_close();
            window.hide().ok();
            return;
        }
        for (label, w) in window.app_handle().webview_windows() {
            if label != "main" {
                w.close().ok();
            }
        }
    }
    #[cfg(not(desktop))]
    let _ = (window, event);
}

#[cfg(test)]
mod tests {
    use super::clean;

    #[test]
    fn rotulo_so_com_caracteres_seguros() {
        assert_eq!(clean("3f2a-9c").as_deref(), Some("3f2a-9c"));
        assert_eq!(clean("../x"), None);
        assert_eq!(clean("a b"), None);
        assert_eq!(clean(""), None);
    }
}
