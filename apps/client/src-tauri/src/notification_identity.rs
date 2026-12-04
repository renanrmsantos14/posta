//! Nome e ícone do RenanMail nas notificações do Windows.
//!
//! O plugin de notificação manda os toasts com o AUMID `br.com.renan.posta` (o identificador do
//! app). O Windows só sabe o nome e o ícone desse AUMID por um atalho no Menu Iniciar com a mesma
//! propriedade ou pela chave `HKCU\Software\Classes\AppUserModelId\<AUMID>`. O instalador NSIS não
//! cria o atalho quando roda pelo atualizador (`/UPDATE`), então quem migrou de "Posta" ficou sem
//! nenhum dos dois e os toasts chegavam sem nome nem ícone. Aqui o app grava a chave a cada início.

use std::fs;
use std::path::Path;

pub const AUMID: &str = "br.com.renan.posta";
const DISPLAY_NAME: &str = "RenanMail";
/// PNG pequeno (256x256). Nunca apontar o `IconUri` para o .exe: o ShellExperienceHost lê o arquivo
/// inteiro a cada toast e não libera a memória (no WhatsApp Inbox chegou a dezenas de GB).
const ICON: &[u8] = include_bytes!("../icons/128x128@2x.png");

#[link(name = "shell32")]
extern "system" {
    fn SetCurrentProcessExplicitAppUserModelID(app_id: *const u16) -> i32;
}

/// Faz o processo (janela, barra de tarefas e toasts) usar o mesmo AUMID da chave registrada.
/// Precisa rodar antes de criar janelas.
pub fn set_process_aumid() {
    let wide: Vec<u16> = AUMID.encode_utf16().chain(std::iter::once(0)).collect();
    let hr = unsafe { SetCurrentProcessExplicitAppUserModelID(wide.as_ptr()) };
    if hr < 0 {
        crate::diag::log(&format!("notificações: SetCurrentProcessExplicitAppUserModelID falhou (0x{hr:08X})"));
    }
}

/// Grava `DisplayName` e `IconUri` da chave do AUMID. `dir` é a pasta de dados local do app, onde
/// fica a cópia do ícone. Falhas só vão para o log: o app segue sem nome nas notificações.
pub fn register(dir: &Path) {
    let key = match windows_registry::CURRENT_USER.create(format!(r"Software\Classes\AppUserModelId\{AUMID}")) {
        Ok(k) => k,
        Err(e) => return crate::diag::log(&format!("notificações: falha ao abrir a chave do AUMID: {e}")),
    };
    if let Err(e) = key.set_string("DisplayName", DISPLAY_NAME) {
        crate::diag::log(&format!("notificações: falha ao gravar DisplayName: {e}"));
    }
    match write_icon(dir) {
        Ok(icon) => {
            if let Err(e) = key.set_string("IconUri", icon.to_string_lossy()) {
                crate::diag::log(&format!("notificações: falha ao gravar IconUri: {e}"));
            }
        }
        Err(e) => {
            crate::diag::log(&format!("notificações: falha ao gravar o ícone: {e}"));
            // Sem ícone válido, melhor nenhum IconUri do que um caminho quebrado.
            let _ = key.remove_value("IconUri");
        }
    }
}

/// Só regrava o PNG quando o conteúdo muda: o shell pode estar com o arquivo aberto.
fn write_icon(dir: &Path) -> std::io::Result<std::path::PathBuf> {
    let icon = dir.join("notification-icon.png");
    if fs::read(&icon).ok().as_deref() != Some(ICON) {
        fs::create_dir_all(dir)?;
        fs::write(&icon, ICON)?;
    }
    Ok(icon)
}
