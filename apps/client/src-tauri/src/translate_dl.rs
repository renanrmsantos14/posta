//! Download dos pacotes de idioma do tradutor offline (apps/client/src/translate).
//! Fica no Rust porque o bucket da Mozilla só libera CORS para http://localhost: o `fetch` do WebView
//! (tauri://localhost, http://tauri.localhost) é bloqueado. Só baixa arquivos `.gz` de modelos desse bucket;
//! quem confere tamanho e SHA-256 e guarda o pacote é o front (packs.ts).
use std::collections::HashMap;
use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use tauri::ipc::{Channel, Response};

const BASE: &str = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/";
/// Maior arquivo de modelo hoje tem ~23 MB compactado; acima disto é engano ou abuso.
const MAX_BYTES: u64 = 80_000_000;
/// Progresso a cada 256 KB: suficiente para a barra andar sem inundar o canal.
const STEP: usize = 256 * 1024;

fn jobs() -> &'static Mutex<HashMap<u32, Arc<AtomicBool>>> {
    static JOBS: OnceLock<Mutex<HashMap<u32, Arc<AtomicBool>>>> = OnceLock::new();
    JOBS.get_or_init(Default::default)
}

/// Só caminhos de modelo do bucket (`models/<par>/<execução>/exported/<arquivo>.gz`), sem `..` nem outro host.
fn valid_path(path: &str) -> bool {
    path.starts_with("models/")
        && path.ends_with(".gz")
        && !path.contains("..")
        && path.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.".contains(c))
}

fn fetch(path: &str, size: u64, stop: &AtomicBool, mut progress: impl FnMut(u64)) -> Result<Vec<u8>, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(20)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        .build()
        .into();
    let resp = agent.get(&format!("{BASE}{path}")).call().map_err(|e| format!("Sem conexão para baixar o pacote: {e}"))?;
    let status = resp.status().as_u16();
    if status != 200 {
        return Err(format!("Servidor respondeu {status}"));
    }
    let mut reader = resp.into_body().into_reader();
    let mut out = Vec::with_capacity(size as usize);
    let mut buf = vec![0u8; 64 * 1024];
    let mut since = 0usize;
    loop {
        if stop.load(Ordering::Relaxed) {
            return Err("Download cancelado".into());
        }
        let n = reader.read(&mut buf).map_err(|e| format!("Sem conexão para baixar o pacote: {e}"))?;
        if n == 0 {
            break;
        }
        if out.len() as u64 + n as u64 > size {
            return Err("Arquivo maior que o esperado (corrompido)".into());
        }
        out.extend_from_slice(&buf[..n]);
        since += n;
        if since >= STEP {
            progress(out.len() as u64);
            since = 0;
        }
    }
    progress(out.len() as u64);
    Ok(out)
}

/// Baixa um arquivo de modelo. `progress` recebe os bytes já baixados; `translate_cancel(job)` interrompe.
#[tauri::command]
pub async fn translate_download(job: u32, path: String, size: u64, progress: Channel<u64>) -> Result<Response, String> {
    if !valid_path(&path) || size == 0 || size > MAX_BYTES {
        return Err("Arquivo de pacote inválido".into());
    }
    let stop = Arc::new(AtomicBool::new(false));
    jobs().lock().unwrap().insert(job, stop.clone());
    let res = tauri::async_runtime::spawn_blocking(move || {
        fetch(&path, size, &stop, |n| {
            let _ = progress.send(n);
        })
    })
    .await;
    jobs().lock().unwrap().remove(&job);
    res.map_err(|e| e.to_string())?.map(Response::new)
}

#[tauri::command]
pub fn translate_cancel(job: u32) {
    if let Some(stop) = jobs().lock().unwrap().get(&job) {
        stop.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::valid_path;

    #[test]
    fn so_modelos_do_bucket() {
        assert!(valid_path("models/en-pt/retrain_hr_fix_names_Vnb0RUXTTd67hR-oLHM3eg/exported/model.enpt.intgemm.alphas.bin.gz"));
        assert!(!valid_path("db/models.json"));
        assert!(!valid_path("models/../../outro/arquivo.gz"));
        assert!(!valid_path("models/en-pt/x.gz?redirect=https://evil"));
        assert!(!valid_path("https://evil/models/a.gz"));
    }
}
