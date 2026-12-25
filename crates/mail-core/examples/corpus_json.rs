//! Passa os e-mails de exemplo pelo caminho real (`parse` → `Store` → `get`) e imprime no stdout um array JSON,
//! um objeto por arquivo, com os campos de `MessageDetail` como o app os recebe (mais `name`).
//! Uso: `cargo run -p mail-core --example corpus_json [diretório-com-.eml]`.

use std::path::PathBuf;

use mail_core::{imap_sync, Store};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/tipos"));
    let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)?.map(|e| e.map(|e| e.path())).collect::<Result<_, _>>()?;
    files.retain(|p| p.extension().is_some_and(|e| e == "eml"));
    files.sort();
    let mut store = Store::open_in_memory()?;
    let mut out = Vec::with_capacity(files.len());
    for (uid, path) in (1u32..).zip(&files) {
        let message = imap_sync::parse(uid, &std::fs::read(path)?, false, false, 0, "renan@exemplo.com");
        let ids = store.insert_messages("a", "INBOX", &[message])?;
        let id = *ids.first().ok_or("mensagem não gravada")?;
        let detail = store.get(id)?.ok_or("mensagem não encontrada")?;
        let mut value = serde_json::to_value(&detail)?;
        value["name"] = path.file_stem().and_then(|s| s.to_str()).unwrap_or_default().into();
        out.push(value);
    }
    println!("{}", serde_json::to_string_pretty(&out)?);
    Ok(())
}
