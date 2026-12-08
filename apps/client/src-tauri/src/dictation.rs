//! Ditado do sistema no Windows: o botão "Ditar" aciona o ditado por voz do Windows (o mesmo de Win+H).
//!
//! Não há API pública para abrir a barra de ditado; o caminho conhecido é injetar Win+H com `SendInput`
//! (a Microsoft só garante atalhos do shell para apps de acessibilidade, então o resultado depende do
//! Windows). O app não grava nem envia áudio: quem ouve e reconhece é o próprio Windows.
//!
//! `plan` monta a sequência de teclas sem tocar no sistema (testável em qualquer plataforma); `send`
//! (só Windows) injeta tudo numa única chamada, atômica: nunca sobra a tecla Win presa. Sem janela de
//! console: API do Windows direto, sem `cmd` nem `powershell`.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const VK_SHIFT: u16 = 0x10;
pub const VK_CONTROL: u16 = 0x11;
pub const VK_MENU: u16 = 0x12; // Alt
pub const VK_LWIN: u16 = 0x5B;
pub const VK_H: u16 = 0x48;

/// Teclas modificadoras que, se estiverem apertadas (atalho Ctrl+Shift+D do app), viram parte de
/// Ctrl+Win+Shift+H e o ditado não abre: soltamos antes.
pub const MODIFIERS: [u16; 3] = [VK_CONTROL, VK_SHIFT, VK_MENU];

/// Intervalo mínimo entre duas ativações: Win+H alterna a barra, então dois toques seguidos abririam e fechariam.
pub const MIN_GAP_MS: u64 = 900;

/// Um evento de teclado a injetar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Key {
    pub vk: u16,
    pub up: bool,
}

/// Sequência que aciona o ditado: solta as modificadoras apertadas, depois Win+H e solta tudo (Win por último).
pub fn plan(held: &[u16]) -> Vec<Key> {
    let mut keys: Vec<Key> = MODIFIERS
        .iter()
        .filter(|vk| held.contains(vk))
        .map(|&vk| Key { vk, up: true })
        .collect();
    keys.extend([
        Key { vk: VK_LWIN, up: false },
        Key { vk: VK_H, up: false },
        Key { vk: VK_H, up: true },
        Key { vk: VK_LWIN, up: true },
    ]);
    keys
}

/// `true` se já faz menos de `MIN_GAP_MS` desde a última ativação aceita (e então não registra a nova).
pub fn debounced(last: &AtomicU64, now_ms: u64) -> bool {
    let prev = last.load(Ordering::Relaxed);
    if prev != 0 && now_ms.saturating_sub(prev) < MIN_GAP_MS {
        return true;
    }
    last.store(now_ms, Ordering::Relaxed);
    false
}

static LAST: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

#[cfg(windows)]
fn send(keys: &[Key]) -> Result<(), String> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP};
    let inputs: Vec<INPUT> = keys
        .iter()
        .map(|k| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT { wVk: k.vk, wScan: 0, dwFlags: if k.up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 },
            },
        })
        .collect();
    // Uma chamada só: ou entram todos os eventos (com o key-up do Win) ou nenhum.
    let sent = unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err("O Windows não aceitou o atalho do ditado. Aperte Win+H.".into())
    }
}

#[cfg(windows)]
fn held_modifiers() -> Vec<u16> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    // Bit mais alto = tecla apertada agora.
    MODIFIERS.iter().copied().filter(|&vk| unsafe { GetAsyncKeyState(vk as i32) } < 0).collect()
}

/// Liga o ditado do Windows no campo que está com o foco (a interface põe o foco no corpo antes de chamar).
#[tauri::command]
pub fn start_dictation() -> Result<(), String> {
    #[cfg(windows)]
    {
        if debounced(&LAST, now_ms()) {
            return Ok(());
        }
        send(&plan(&held_modifiers()))
    }
    #[cfg(not(windows))]
    {
        let _ = (&LAST, now_ms);
        Err("Ditado do sistema só no Windows.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn win_h_com_a_tecla_win_solta_por_ultimo() {
        assert_eq!(
            plan(&[]),
            vec![
                Key { vk: VK_LWIN, up: false },
                Key { vk: VK_H, up: false },
                Key { vk: VK_H, up: true },
                Key { vk: VK_LWIN, up: true },
            ]
        );
    }

    #[test]
    fn toda_tecla_apertada_tem_a_sua_soltura() {
        for held in [vec![], vec![VK_CONTROL, VK_SHIFT], vec![VK_MENU], vec![VK_SHIFT, VK_CONTROL, VK_MENU]] {
            let keys = plan(&held);
            let mut down = std::collections::HashSet::new();
            for k in keys.iter().filter(|k| !MODIFIERS.contains(&k.vk)) {
                if k.up { down.remove(&k.vk); } else { down.insert(k.vk); }
            }
            assert!(down.is_empty(), "sobrou tecla presa: {down:?}");
            assert_eq!(keys.last(), Some(&Key { vk: VK_LWIN, up: true }));
        }
    }

    #[test]
    fn modificadoras_apertadas_sao_soltas_antes_do_win() {
        let keys = plan(&[VK_CONTROL, VK_SHIFT]);
        assert_eq!(&keys[..2], &[Key { vk: VK_CONTROL, up: true }, Key { vk: VK_SHIFT, up: true }]);
        assert_eq!(keys[2], Key { vk: VK_LWIN, up: false });
        // Não solta o que não estava apertado.
        assert!(!keys.iter().any(|k| k.vk == VK_MENU));
    }

    #[test]
    fn segunda_ativacao_logo_em_seguida_e_ignorada() {
        let last = AtomicU64::new(0);
        assert!(!debounced(&last, 10_000));
        assert!(debounced(&last, 10_000 + MIN_GAP_MS - 1));
        assert!(!debounced(&last, 10_000 + MIN_GAP_MS));
    }
}
