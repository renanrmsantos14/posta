//! Procura a versão nova do APK no Android (o desktop usa o tauri-plugin-updater).
//! Lê a página pública de releases, não a API: sem login, a API só aceita 60 consultas por hora para a rede inteira.
//! Fica no Rust porque o github.com não libera CORS para o `fetch` do WebView.
use std::time::Duration;

use serde::Serialize;
use ureq::ResponseExt;

const RELEASES: &str = "https://github.com/renanrmsantos14/posta/releases";

#[derive(Serialize)]
pub struct Apk {
    version: String,
    url: String,
}

/// Versão no endereço para onde releases/latest redireciona (".../releases/tag/v0.1.65"); None se for outro.
fn version_of(url: &str) -> Option<&str> {
    url.split_once("/releases/tag/v").map(|(_, v)| v).filter(|v| !v.is_empty())
}

/// HEAD seguindo os redirecionamentos: status e endereço final.
fn head(url: &str) -> Result<(u16, String), String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(20)))
        .build()
        .into();
    let resp = agent.head(url).call().map_err(|e| format!("Sem conexão com o GitHub: {e}"))?;
    Ok((resp.status().as_u16(), resp.get_uri().to_string()))
}

fn latest() -> Result<Option<Apk>, String> {
    let (status, page) = head(&format!("{RELEASES}/latest"))?;
    if status != 200 {
        return Err(format!("GitHub respondeu {status}"));
    }
    let version = version_of(&page).ok_or("Página de releases inesperada")?.to_string();
    let url = format!("{RELEASES}/download/v{version}/RenanMail_{version}_android.apk");
    match head(&url)?.0 {
        200 => Ok(Some(Apk { version, url })),
        // O APK entra no release alguns minutos depois dos instaladores; sem ele, ainda não há o que baixar.
        404 => Ok(None),
        status => Err(format!("GitHub respondeu {status}")),
    }
}

/// Último release que já tem APK.
#[tauri::command]
pub async fn latest_apk() -> Result<Option<Apk>, String> {
    tauri::async_runtime::spawn_blocking(latest).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versao_do_endereco() {
        let base = RELEASES;
        assert_eq!(version_of(&format!("{base}/tag/v0.1.65")), Some("0.1.65"));
        assert_eq!(version_of(&format!("{base}/latest")), None);
        assert_eq!(version_of(base), None); // repositório sem release
    }
}
