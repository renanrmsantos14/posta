//! Botões na notificação de email novo: "Marcar como lida", "Arquivar" e "Responder" (um email) e
//! "Marcar todas como lidas" (notificação que agrupa vários). O clique no corpo continua em `open_target`.
//!
//! - Desktop (Windows, Linux, macOS): botões do próprio plugin (`register_action_types` + `action_type_id`). O clique
//!   chega por `on_action` com o app vivo (na bandeja); no Windows, só enquanto o toast está na tela (limite do plugin,
//!   sem ativador COM, o mesmo do clique no corpo).
//! - Android: as ações do plugin sempre abrem a Activity, então as notificações saem pelo `MailNotifier.kt`: "Marcar
//!   como lida" e "Arquivar" vão por `BroadcastReceiver` → WorkManager → `nativeAction` (JNI, abaixo), sem abrir o app,
//!   com ele vivo ou fechado; "Responder" abre a Activity com o destino da resposta (ver docs/android.md).
//!
//! As ações usam os mesmos caminhos dos comandos da UI (`set_flag_many`, `move_to_role`), com a fila offline.

use mail_core::{MessageSummary, MsgFlag, Role};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use tauri::{AppHandle, Emitter, Manager};

use crate::open_target::OpenTarget;
use crate::{AppState, CmdResult};

/// Chave do payload das ações em `extra` da notificação.
pub const EXTRA: &str = "act";
// Os botões do plugin só existem no desktop; no Android o `MailNotifier.kt` tem os seus.
/// Tipo de ação da notificação de um email só e da que agrupa vários.
#[cfg_attr(target_os = "android", allow(dead_code))]
pub const TYPE_ONE: &str = "posta-msg";
#[cfg_attr(target_os = "android", allow(dead_code))]
pub const TYPE_GROUP: &str = "posta-group";
#[cfg_attr(target_os = "android", allow(dead_code))]
pub const READ: &str = "read";
#[cfg_attr(target_os = "android", allow(dead_code))]
pub const ARCHIVE: &str = "archive";
#[cfg_attr(target_os = "android", allow(dead_code))]
pub const REPLY: &str = "reply";
#[cfg_attr(target_os = "android", allow(dead_code))]
pub const READ_ALL: &str = "read-all";
/// Mais que isso vira uma notificação agrupada.
const SHOW_EACH: usize = 3;
/// Quantos ids a notificação agrupada leva para "Marcar todas como lidas".
pub const MAX_IDS: usize = 500;

/// Mensagens que a ação atinge: as da notificação, todas da mesma conta.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActTarget {
    pub account: String,
    pub ids: Vec<i64>,
}

impl ActTarget {
    /// Lê do `extra` da notificação; payload ausente, malformado, sem conta ou sem ids vira `None`.
    pub fn from_extra(extra: &HashMap<String, Value>) -> Option<Self> {
        serde_json::from_value::<ActTarget>(extra.get(EXTRA)?.clone()).ok().filter(ActTarget::valid)
    }

    fn valid(&self) -> bool {
        !self.account.is_empty() && !self.ids.is_empty()
    }
}

/// O que o botão faz sem abrir o app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Apply {
    Read,
    Archive,
}

#[cfg_attr(target_os = "android", allow(dead_code))]
#[derive(Debug, PartialEq, Eq)]
pub enum Routed {
    /// Abre o app no destino (Responder: `reply = true`).
    Open(OpenTarget),
    /// Age em segundo plano, sem trazer a janela.
    Apply(Apply, ActTarget),
}

/// Ação → o que fazer. `tap` (clique no corpo) fica com `open_target`; botão desconhecido ou payload ruim é ignorado.
#[cfg_attr(target_os = "android", allow(dead_code))]
pub fn route(action_id: &str, open: Option<OpenTarget>, act: Option<ActTarget>) -> Option<Routed> {
    match action_id {
        REPLY => open.filter(|t| t.id.is_some()).map(|t| Routed::Open(OpenTarget { reply: true, ..t })),
        READ | READ_ALL => act.filter(ActTarget::valid).map(|a| Routed::Apply(Apply::Read, a)),
        ARCHIVE => act.filter(ActTarget::valid).map(|a| Routed::Apply(Apply::Archive, a)),
        _ => None,
    }
}

/// Uma notificação a mostrar (desktop pelo plugin; Android serializada para o `MailNotifier.kt`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Note {
    /// Identificador estável: a mesma mensagem (ou o mesmo grupo da conta) substitui a anterior em vez de duplicar.
    pub nid: i32,
    pub title: String,
    pub body: String,
    pub open: OpenTarget,
    pub act: ActTarget,
    pub group: bool,
}

/// FNV-1a de 28 bits: cabe num `i32` positivo e deixa 2 bits para o Android distinguir os botões (`requestCode`).
fn nid(account: &str, id: Option<i64>) -> i32 {
    let mut h: u32 = 0x811c_9dc5;
    let tail = id.map(|i| i.to_le_bytes()).unwrap_or([0xff; 8]);
    for b in account.bytes().chain(tail) {
        h = (h ^ b as u32).wrapping_mul(0x0100_0193);
    }
    (h & 0x0fff_ffff) as i32
}

/// As notificações para as mensagens novas (não lidas) de uma conta, da mais nova para a mais antiga.
/// Até 3 aparecem uma a uma (remetente e assunto); mais que isso vira um resumo com todos os ids.
pub fn plan(account: &str, new: Vec<MessageSummary>) -> Vec<Note> {
    if new.is_empty() {
        return Vec::new();
    }
    if new.len() > SHOW_EACH {
        let ids = new.iter().map(|m| m.id).take(MAX_IDS).collect();
        return vec![Note {
            nid: nid(account, None),
            title: "RenanMail".into(),
            body: format!("{} mensagens novas em {account}", new.len()),
            open: OpenTarget::folder(account, "inbox"),
            act: ActTarget { account: account.into(), ids },
            group: true,
        }];
    }
    new.into_iter()
        .map(|m| Note {
            nid: nid(account, Some(m.id)),
            title: if m.from_name.is_empty() { m.from_addr } else { m.from_name },
            body: if m.subject.is_empty() { "(sem assunto)".into() } else { m.subject },
            open: OpenTarget::message(account, "inbox", m.id),
            act: ActTarget { account: account.into(), ids: vec![m.id] },
            group: false,
        })
        .collect()
}

/// Aplica a ação pelos caminhos da UI. Ids que não existem mais na cópia local (excluídos ou movidos em outro aparelho
/// e já sincronizados, ou ação repetida) são ignorados. Devolve quantas mensagens foram atingidas.
pub(crate) fn perform(st: &AppState, kind: Apply, ids: &[i64]) -> CmdResult<usize> {
    let live: Vec<i64> = ids.iter().copied().filter(|&id| st.locate(id).is_ok()).collect();
    if live.is_empty() {
        return Ok(0);
    }
    match kind {
        Apply::Read => crate::set_flag_many(st, &live, MsgFlag::Seen, true),
        Apply::Archive => crate::move_to_role(st, &live, Role::Archive),
    }
    .map_err(|e| failure(kind, &e))?;
    Ok(live.len())
}

/// Texto do aviso quando a ação falha.
fn failure(kind: Apply, e: &str) -> String {
    let what = match kind {
        Apply::Read => "marcar como lida",
        Apply::Archive => "arquivar",
    };
    format!("Não deu para {what}: {e}")
}

/// Executa no estado do app e avisa a UI (lista e contadores) e a bandeja.
pub(crate) fn apply_in_app(app: &AppHandle, kind: Apply, target: &ActTarget) -> CmdResult<usize> {
    let r = perform(&app.state::<AppState>(), kind, &target.ids);
    #[cfg(desktop)]
    crate::tray::refresh(app);
    app.emit("mail-changed", 0usize).ok();
    r
}

/// Mostra as notificações das mensagens novas.
pub fn show(app: &AppHandle, notes: Vec<Note>) {
    if notes.is_empty() {
        return;
    }
    #[cfg(target_os = "android")]
    {
        let _ = app;
        if let Err(e) = android::show(&notes) {
            eprintln!("notificação: {e}");
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        use tauri_plugin_notification::NotificationExt;
        let n = app.notification();
        for note in notes {
            n.builder()
                .id(note.nid)
                .title(note.title)
                .body(note.body)
                .extra(crate::open_target::EXTRA, note.open)
                .extra(EXTRA, note.act)
                .action_type_id(if note.group { TYPE_GROUP } else { TYPE_ONE })
                .show()
                .ok();
        }
    }
}

/// Registra os botões e o tratamento deles. No Android só guarda o app para o `nativeAction`.
pub fn init(app: &AppHandle) {
    #[cfg(target_os = "android")]
    android::set_app(app);
    #[cfg(not(target_os = "android"))]
    {
        use tauri_plugin_notification::{Action, ActionType, NotificationExt};
        let n = app.notification();
        let types = vec![
            ActionType::builder(TYPE_ONE)
                .actions(vec![
                    Action::builder(READ, "Marcar como lida").build(),
                    Action::builder(ARCHIVE, "Arquivar").build(),
                    Action::builder(REPLY, "Responder").foreground(true).build(),
                ])
                .build(),
            ActionType::builder(TYPE_GROUP).actions(vec![Action::builder(READ_ALL, "Marcar todas como lidas").build()]).build(),
        ];
        if let Err(e) = n.register_action_types(types) {
            eprintln!("botões da notificação indisponíveis: {e}");
        }
        let handle = app.clone();
        let hooked = n.on_action(move |a| {
            let note = a.notification();
            let open = note.and_then(|n| OpenTarget::from_extra(n.extra()));
            let act = note.and_then(|n| ActTarget::from_extra(n.extra()));
            match route(a.action_id(), open, act) {
                Some(Routed::Open(t)) => crate::open_target::request(&handle, Some(t)),
                // Thread própria: o handler roda na thread do plugin e a ação pode esperar o servidor.
                Some(Routed::Apply(kind, t)) => {
                    let app = handle.clone();
                    std::thread::spawn(move || {
                        if let Err(e) = apply_in_app(&app, kind, &t) {
                            app.notification().builder().title("RenanMail").body(e).show().ok();
                        }
                    });
                }
                None => {}
            }
        });
        if let Err(e) = hooked {
            eprintln!("botões da notificação indisponíveis: {e}");
        }
    }
}

/// Pedido que o `NotificationActionWorker.kt` manda ao `nativeAction`.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
#[derive(Debug, PartialEq, Eq, Deserialize)]
pub struct Request {
    pub kind: Apply,
    #[serde(flatten)]
    pub target: ActTarget,
}

#[cfg_attr(not(target_os = "android"), allow(dead_code))]
impl Request {
    pub fn parse(json: &str) -> Result<Self, String> {
        let r: Request = serde_json::from_str(json).map_err(|e| format!("pedido inválido: {e}"))?;
        if r.target.valid() {
            Ok(r)
        } else {
            Err("pedido sem conta ou sem mensagens".into())
        }
    }
}

#[cfg(target_os = "android")]
pub(crate) mod android {
    //! Ponte com o `MailNotifier.kt`: o Rust pede a notificação (app vivo) e o Worker pede a ação (app vivo ou não).

    use super::{apply_in_app, perform, Note, Request};
    use crate::AppState;
    use jni::{
        objects::{JClass, JObject, JString, JValue},
        sys::jstring,
        JNIEnv, JavaVM,
    };
    use mail_core::Store;
    use std::{panic::catch_unwind, path::PathBuf, sync::OnceLock};
    use tauri::AppHandle;

    /// O app Tauri deste processo, se a Activity já subiu: a ação roda no estado dele e a UI recarrega.
    static APP: OnceLock<AppHandle> = OnceLock::new();

    pub fn set_app(app: &AppHandle) {
        APP.set(app.clone()).ok();
    }

    /// Chama `MailNotifier.show(context, json)`. O contexto é o que o Tauri registrou no `ndk-context`; a classe vem
    /// do class loader dele (numa thread nativa, o `FindClass` só enxerga as classes do sistema).
    pub fn show(notes: &[Note]) -> Result<(), String> {
        let json = serde_json::to_string(notes).map_err(|e| e.to_string())?;
        let ctx = catch_unwind(ndk_context::android_context).map_err(|_| "sem contexto do Android".to_string())?;
        // SAFETY: ponteiros registrados pelo tao ao criar a Activity; valem enquanto o processo vive.
        let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.map_err(|e| e.to_string())?;
        let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };
        let r = (|| -> jni::errors::Result<()> {
            let loader = env.call_method(&context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?.l()?;
            let name = env.new_string("br.com.renan.posta.MailNotifier")?;
            let class = env.call_method(&loader, "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;", &[JValue::Object(&name)])?.l()?;
            let text = env.new_string(json)?;
            env.call_static_method(
                &JClass::from(class),
                "show",
                "(Landroid/content/Context;Ljava/lang/String;)V",
                &[JValue::Object(&context), JValue::Object(&text)],
            )?;
            Ok(())
        })();
        if r.is_err() && env.exception_check().unwrap_or(false) {
            env.exception_describe().ok();
            env.exception_clear().ok();
        }
        r.map_err(|e| e.to_string())
    }

    /// Executa o pedido: no app vivo, pelo estado dele; senão, num `AppState` próprio sobre a mesma pasta (como o
    /// `SyncWorker`). Vazio = ok; "ERRO: ..." = texto para o aviso.
    fn run(dir: PathBuf, json: &str) -> Result<(), String> {
        let req = Request::parse(json)?;
        if let Some(app) = APP.get() {
            return apply_in_app(app, req.kind, &req.target).map(|_| ());
        }
        crate::android_cert_dir();
        let store = Store::open(dir.join("mail.sqlite")).map_err(|e| e.to_string())?;
        let st = AppState::new(dir, store);
        perform(&st, req.kind, &req.target.ids).map(|_| ())
    }

    #[no_mangle]
    pub extern "system" fn Java_br_com_renan_posta_NotificationActionWorker_nativeInit<'local>(
        env: JNIEnv<'local>,
        _class: JClass<'local>,
        context: JObject<'local>,
    ) -> jstring {
        crate::android_sync::init_text(env, &context)
    }

    #[no_mangle]
    pub extern "system" fn Java_br_com_renan_posta_NotificationActionWorker_nativeAction<'local>(
        mut env: JNIEnv<'local>,
        _class: JClass<'local>,
        dir: JString<'local>,
        req: JString<'local>,
    ) -> jstring {
        let out = (|| {
            let dir: String = env.get_string(&dir).map_err(|e| e.to_string())?.into();
            let req: String = env.get_string(&req).map_err(|e| e.to_string())?.into();
            // Um panic não pode atravessar a fronteira JNI.
            catch_unwind(|| run(PathBuf::from(dir), &req)).unwrap_or_else(|_| Err("pânico na ação da notificação".into()))
        })();
        let text = match out {
            Ok(()) => String::new(),
            Err(e) => format!("ERRO: {e}"),
        };
        env.new_string(text).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn summary(id: i64, from_name: &str, subject: &str) -> MessageSummary {
        MessageSummary {
            id,
            account: "a@x.com".into(),
            uid: id as u32,
            from_name: from_name.into(),
            from_addr: "b@y.com".into(),
            subject: subject.into(),
            date: 0,
            snippet: String::new(),
            seen: false,
            flagged: false,
            role: Some("inbox".into()),
            thread_id: 0,
            thread_count: 1,
            category: None,
            pinned: false,
            importance: 0,
        }
    }

    fn act(v: Value) -> Option<ActTarget> {
        ActTarget::from_extra(&HashMap::from([(EXTRA.to_string(), v)]))
    }

    #[test]
    fn le_payload_da_acao() {
        assert_eq!(act(json!({"account": "a@x.com", "ids": [1, 2]})), Some(ActTarget { account: "a@x.com".into(), ids: vec![1, 2] }));
        assert_eq!(ActTarget::from_extra(&HashMap::new()), None);
        assert_eq!(act(json!({"account": "a@x.com", "ids": []})), None);
        assert_eq!(act(json!({"account": "", "ids": [1]})), None);
        assert_eq!(act(json!({"account": "a@x.com", "ids": ["1"]})), None);
        assert_eq!(act(json!({"account": "a@x.com"})), None);
    }

    #[test]
    fn roteia_cada_botao() {
        let open = || Some(OpenTarget::message("a", "inbox", 7));
        let a = || Some(ActTarget { account: "a".into(), ids: vec![7] });
        assert_eq!(route(READ, open(), a()), Some(Routed::Apply(Apply::Read, a().unwrap())));
        assert_eq!(route(READ_ALL, None, a()), Some(Routed::Apply(Apply::Read, a().unwrap())));
        assert_eq!(route(ARCHIVE, open(), a()), Some(Routed::Apply(Apply::Archive, a().unwrap())));
        let reply = OpenTarget { reply: true, ..OpenTarget::message("a", "inbox", 7) };
        assert_eq!(route(REPLY, open(), a()), Some(Routed::Open(reply)));
    }

    #[test]
    fn ignora_tap_botao_desconhecido_e_payload_ruim() {
        let a = || Some(ActTarget { account: "a".into(), ids: vec![7] });
        assert_eq!(route("tap", Some(OpenTarget::message("a", "inbox", 7)), a()), None);
        assert_eq!(route("dismiss", None, a()), None);
        assert_eq!(route(READ, None, None), None);
        assert_eq!(route(ARCHIVE, None, Some(ActTarget { account: "a".into(), ids: vec![] })), None);
        // Responder precisa de uma mensagem: a notificação agrupada só tem a pasta.
        assert_eq!(route(REPLY, Some(OpenTarget::folder("a", "inbox")), a()), None);
    }

    #[test]
    fn uma_notificacao_por_email_ate_tres() {
        let notes = plan("a@x.com", vec![summary(3, "Ana", "Oi"), summary(2, "", "")]);
        assert_eq!(notes.len(), 2);
        assert_eq!(notes[0].title, "Ana");
        assert_eq!(notes[0].body, "Oi");
        assert_eq!(notes[0].open, OpenTarget::message("a@x.com", "inbox", 3));
        assert_eq!(notes[0].act, ActTarget { account: "a@x.com".into(), ids: vec![3] });
        assert!(!notes[0].group);
        assert_eq!((notes[1].title.as_str(), notes[1].body.as_str()), ("b@y.com", "(sem assunto)"));
        assert_ne!(notes[0].nid, notes[1].nid);
        assert!(plan("a@x.com", vec![]).is_empty());
    }

    #[test]
    fn agrupa_acima_de_tres_com_todos_os_ids() {
        let notes = plan("a@x.com", (1..=5).map(|i| summary(i, "X", "Y")).collect());
        assert_eq!(notes.len(), 1);
        let n = &notes[0];
        assert!(n.group);
        assert_eq!(n.body, "5 mensagens novas em a@x.com");
        assert_eq!(n.open, OpenTarget::folder("a@x.com", "inbox"));
        assert_eq!(n.act.ids, vec![1, 2, 3, 4, 5]);
        // O grupo da conta tem id fixo: o próximo resumo substitui o anterior.
        assert_eq!(n.nid, plan("a@x.com", (6..=9).map(|i| summary(i, "X", "Y")).collect())[0].nid);
    }

    #[test]
    fn nid_cabe_em_28_bits_e_separa_contas() {
        for (acc, id) in [("a", Some(1)), ("b", Some(1)), ("a", None), ("x@y.com", Some(i64::MAX))] {
            let n = nid(acc, id);
            assert!((0..1 << 28).contains(&n));
        }
        assert_ne!(nid("a", Some(1)), nid("b", Some(1)));
        assert_ne!(nid("a", Some(1)), nid("a", None));
    }

    #[test]
    fn payload_que_vai_para_o_android() {
        let v = serde_json::to_value(&plan("a", vec![summary(9, "Ana", "Oi")])[0]).unwrap();
        assert_eq!(v["open"], json!({"account": "a", "folder": "inbox", "id": 9}));
        assert_eq!(v["act"], json!({"account": "a", "ids": [9]}));
        assert_eq!(v["group"], json!(false));
        assert!(v["nid"].is_i64());
    }

    #[test]
    fn le_pedido_do_worker() {
        let r = Request::parse(r#"{"kind":"archive","account":"a","ids":[4]}"#).unwrap();
        assert_eq!(r, Request { kind: Apply::Archive, target: ActTarget { account: "a".into(), ids: vec![4] } });
        assert_eq!(Request::parse(r#"{"kind":"read","account":"a","ids":[1,2]}"#).unwrap().kind, Apply::Read);
        assert!(Request::parse(r#"{"kind":"delete","account":"a","ids":[4]}"#).is_err());
        assert!(Request::parse(r#"{"kind":"read","account":"a","ids":[]}"#).is_err());
        assert!(Request::parse("lixo").is_err());
    }
}
