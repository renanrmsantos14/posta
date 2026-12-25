//! Sincronização da Entrada com o app fechado. O `SyncWorker` (WorkManager, Kotlin) carrega esta biblioteca e chama
//! `nativeSync`; aqui reaplica a fila offline, sincroniza a Entrada de cada conta e devolve o que notificar.
//! Não passa pelo Tauri: monta um `AppState` próprio sobre a mesma pasta de dados (SQLite em WAL aguenta os dois).

use super::{flush_pending, notify_actions, sync_account_inbox, AppState, Lock};
use jni::{
    objects::{JClass, JObject, JString},
    sys::jstring,
    JNIEnv,
};
use mail_core::Store;
use std::{panic::catch_unwind, path::PathBuf};

/// Resposta: JSON com as notificações a mostrar (`notify_actions::Note`: título, texto, destino do toque e ids dos
/// botões), uma por email novo ou um resumo por conta, como no app aberto. O `MailNotifier.kt` as mostra.
/// Vazia quando não há nada a notificar (nada novo, notificações desligadas nas opções ou erro).
fn run(dir: PathBuf) -> Result<String, String> {
    crate::android_cert_dir();
    let store = Store::open(dir.join("mail.sqlite")).map_err(|e| e.to_string())?;
    let st = AppState::new(dir, store);
    flush_pending(&st);
    let notify = st.store.lk().setting("notify").ok().flatten().as_deref() != Some("0");
    let mut notes = Vec::new();
    for acc in st.accounts()? {
        // Com as notificações desligadas ainda sincroniza (o cache fica em dia), só não avisa.
        let Ok(n) = sync_account_inbox(&st, &acc.id) else { continue };
        if !notify || n == 0 {
            continue;
        }
        let store = Store::open(st.db_path()).map_err(|e| e.to_string())?;
        let new = store.newest_unseen(&acc.id, "INBOX", n.min(notify_actions::MAX_IDS) as u32).map_err(|e| e.to_string())?;
        notes.extend(notify_actions::plan(&acc.id, new));
    }
    if notes.is_empty() {
        return Ok(String::new());
    }
    serde_json::to_string(&notes).map_err(|e| e.to_string())
}

/// O Tauri registra o `ndk-context` (global, só uma vez por processo) ao abrir a Activity; num processo criado só para
/// o Worker isso não aconteceu e o cofre de senhas precisa dele. Registrar por cima do Tauri (ou o Tauri por cima de
/// nós) derruba o processo por `assert`, então: o Kotlin chama isto sob o mesmo lock do `onCreate` da Activity, o
/// cofre é criado já (ele guarda a JavaVM e o contexto) e o registro é desfeito na hora, sem ficar preso durante a sync.
fn warm_up(env: &mut JNIEnv, context: &JObject) -> Result<(), String> {
    if catch_unwind(ndk_context::android_context).is_ok() {
        return crate::secret::init();
    }
    let vm = env.get_java_vm().map_err(|e| e.to_string())?;
    let global = env.new_global_ref(context).map_err(|e| e.to_string())?;
    // SAFETY: a GlobalRef vive até depois do `release`; o cofre faz a própria referência global ao criar o Store.
    unsafe { ndk_context::initialize_android_context(vm.get_java_vm_pointer().cast(), global.as_obj().as_raw().cast()) };
    let result = catch_unwind(crate::secret::init).unwrap_or_else(|_| Err("pânico ao criar o cofre".into()));
    // SAFETY: registrado logo acima.
    unsafe { ndk_context::release_android_context() };
    result
}

#[no_mangle]
pub extern "system" fn Java_br_com_renan_posta_SyncWorker_nativeInit<'local>(
    env: JNIEnv<'local>,
    _class: JClass<'local>,
    context: JObject<'local>,
) -> jstring {
    init_text(env, &context)
}

/// `nativeInit` dos Workers (sincronização e ações da notificação): vazio = ok, "ERRO: ..." = falha.
pub(crate) fn init_text(mut env: JNIEnv, context: &JObject) -> jstring {
    let text = match warm_up(&mut env, context) {
        Ok(()) => String::new(),
        Err(e) => format!("ERRO: {e}"),
    };
    env.new_string(text).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_br_com_renan_posta_SyncWorker_nativeSync<'local>(
    mut env: JNIEnv<'local>,
    _class: JClass<'local>,
    dir: JString<'local>,
) -> jstring {
    let out = (|| {
        let dir: String = env.get_string(&dir).map_err(|e| e.to_string())?.into();
        // Um panic não pode atravessar a fronteira JNI.
        catch_unwind(|| run(PathBuf::from(dir))).unwrap_or_else(|_| Err("pânico na sincronização".into()))
    })();
    // Erro vira texto "ERRO: ..." para o Worker registrar e tentar de novo mais tarde.
    let text = out.unwrap_or_else(|e| format!("ERRO: {e}"));
    env.new_string(text).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}
