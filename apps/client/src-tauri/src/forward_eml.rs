//! "Encaminhar como anexo": entrega ao Composer cada mensagem escolhida como um `.eml` bruto.
use super::{blocking, err, fetch_raw_online, CmdResult, Lock};
use tauri::AppHandle;

/// `.eml` das mensagens `ids` (na ordem recebida), prontos para o rascunho. Baixa cada uma do servidor.
#[tauri::command]
pub(crate) async fn forward_as_eml(app: AppHandle, ids: Vec<i64>) -> CmdResult<Vec<mail_core::OutAttachment>> {
    blocking(app, move |st| {
        let mut msgs = Vec::with_capacity(ids.len());
        for id in ids {
            let subject = st.store.lk().get(id).map_err(err)?.map(|d| d.summary.subject).unwrap_or_default();
            let raw = fetch_raw_online(st, id).map_err(|e| {
                if e.starts_with("Sem conexão") {
                    "Sem conexão: a mensagem ainda não foi baixada. Conecte-se para encaminhar como anexo.".to_string()
                } else {
                    e
                }
            })?;
            msgs.push((subject, raw));
        }
        mail_core::eml_attach::attachments(msgs).map_err(err)
    })
    .await
}
