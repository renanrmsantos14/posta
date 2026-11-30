//! Corpus fictício (pt e en; Gmail, Outlook, Apple Mail, Thunderbird) para o corte de citação.
//! Regra: na dúvida, `None` (mostrar tudo). Nenhum caso pode apagar texto novo.
use mail_core::quotes::fresh_text;

fn cut(text: &str) -> Option<String> {
    fresh_text("Re: Cotação", text, "")
}

/// Mensagem só com HTML: o núcleo grava `body_text` = `html_to_text(html)`.
fn cut_html(html: &str) -> Option<String> {
    fresh_text("Re: Cotação", &mail_parser::html_to_text(html), html)
}

#[test]
fn gmail_pt_texto() {
    let t = "Pode ser às 14h.\n\nAbraço,\nAna\n\nEm seg., 10 de nov. de 2026 às 09:12, Bruno Teixeira <bruno@exemplo.com> escreveu:\n\n> Que horas fica bom?\n>\n> Bruno\n";
    assert_eq!(cut(t).as_deref(), Some("Pode ser às 14h.\n\nAbraço,\nAna"));
}

#[test]
fn gmail_en_atribuicao_quebrada() {
    let t = "Sounds good.\n\nOn Mon, Nov 10, 2026 at 9:12 AM Bruno Teixeira <\nbruno@example.com> wrote:\n\n> Is 2pm ok?\n> Bruno\n";
    assert_eq!(cut(t).as_deref(), Some("Sounds good."));
}

#[test]
fn outlook_pt_texto() {
    let t = "Segue a cotação atualizada: R$ 1.180,00.\n\nAtt.,\nCarla\n\n________________________________\nDe: Bruno Teixeira <bruno@exemplo.com>\nEnviado: segunda-feira, 10 de novembro de 2026 09:12\nPara: Carla Nunes <carla@exemplo.com>\nAssunto: RE: Cotação\n\nTexto antigo sem sinal de citação.\n";
    assert_eq!(cut(t).as_deref(), Some("Segue a cotação atualizada: R$ 1.180,00.\n\nAtt.,\nCarla"));
}

#[test]
fn outlook_en_original_message() {
    let t = "Approved.\n\n-----Original Message-----\nFrom: Bruno <bruno@example.com>\nSent: Monday, November 10, 2026 9:12 AM\nTo: Carla <carla@example.com>\nSubject: RE: Quote\n\nOld text.\n";
    assert_eq!(cut(t).as_deref(), Some("Approved."));
}

#[test]
fn outlook_negrito_convertido() {
    let t = "Ok, fechado.\n\n*De:* Bruno <bruno@exemplo.com>\n*Enviada em:* segunda\n*Enviado:* 10/11/2026\n*Assunto:* RE: Cotação\n\nantigo";
    assert_eq!(cut(t).as_deref(), Some("Ok, fechado."));
}

#[test]
fn apple_pt_iphone() {
    let t = "Confirmado.\n\nEnviado do meu iPhone\n\nEm 10 de nov. de 2026, à(s) 09:12, Bruno Teixeira <bruno@exemplo.com> escreveu:\n\n> Confirma a van para sexta?\n> \n";
    assert_eq!(cut(t).as_deref(), Some("Confirmado.\n\nEnviado do meu iPhone"));
}

#[test]
fn apple_en() {
    let t = "Thanks!\n\n> On Nov 10, 2026, at 9:12 AM, Bruno <bruno@example.com> wrote:\n> \n> See attached.\n";
    assert_eq!(cut(t).as_deref(), Some("Thanks!"));
}

#[test]
fn thunderbird_pt() {
    let t = "Recebido.\n\nEm 10/11/2026 09:12, Bruno escreveu:\n> Envio amanhã.\n> Bruno\n";
    assert_eq!(cut(t).as_deref(), Some("Recebido."));
}

#[test]
fn bloco_final_sem_atribuicao() {
    let t = "Concordo.\n\n> linha antiga 1\n> linha antiga 2\n";
    assert_eq!(cut(t).as_deref(), Some("Concordo."));
}

#[test]
fn gmail_html_pt() {
    let h = r#"<div dir="ltr">Fechado em R$ 1.200,00.<div><br></div><div>Ana</div></div><br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">Em seg., 10 de nov. de 2026 às 09:12, Bruno &lt;bruno@exemplo.com&gt; escreveu:<br></div><blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex">Qual o valor final?</blockquote></div>"#;
    let f = cut_html(h).expect("corta");
    assert!(f.starts_with("Fechado em R$ 1.200,00."), "{f:?}");
    assert!(f.contains("Ana") && !f.contains("Qual o valor"), "{f:?}");
}

#[test]
fn apple_html_en() {
    let h = r#"<html><body><div>Works for me.</div><div><br><blockquote type="cite"><div>On Nov 10, 2026, at 9:12 AM, Bruno &lt;bruno@example.com&gt; wrote:</div><br><div><div>Friday 6pm?</div></div></blockquote></div></body></html>"#;
    assert_eq!(cut_html(h).as_deref(), Some("Works for me."));
}

#[test]
fn outlook_html_pt() {
    let h = r#"<div>Pode emitir a nota.</div><div id="appendonsend"></div><hr style="display:inline-block;width:98%"><div id="divRplyFwdMsg" dir="ltr"><b>De:</b> Bruno &lt;bruno@exemplo.com&gt;<br><b>Enviado:</b> segunda-feira, 10 de novembro de 2026 09:12<br><b>Assunto:</b> RE: Cotação</div><div>Texto antigo</div>"#;
    assert_eq!(cut_html(h).as_deref(), Some("Pode emitir a nota."));
}

#[test]
fn texto_colado_no_blockquote_fica() {
    let h = r#"<div>Oi</div>Fechado, pode emitir.<blockquote type="cite"><div>Em 10/11/2026 09:12, Bruno escreveu:</div>Velho</blockquote>"#;
    let f = cut_html(h).expect("corta");
    assert!(f.contains("Fechado, pode emitir.") && !f.contains("Velho"), "{f:?}");
}

// ---- Casos em que o corte NÃO pode acontecer (mostra tudo) ----

#[test]
fn resposta_intercalada_com_atribuicao() {
    let t = "Respostas abaixo.\n\nEm 10/11/2026 09:12, Bruno escreveu:\n> Qual o prazo?\nDia 16.\n> E o valor?\nR$ 900,00.\n";
    assert_eq!(cut(t), None);
}

#[test]
fn resposta_intercalada_sem_atribuicao() {
    assert_eq!(cut("> Qual o prazo?\nDia 16.\n> E o valor?\nR$ 900,00."), None);
}

#[test]
fn encaminhada_pelo_assunto() {
    let t = "Veja a proposta.\n\nEm 10/11/2026 09:12, Bruno escreveu:\n> Proposta anexa.\n";
    assert_eq!(fresh_text("Fwd: Cotação", t, ""), None);
    assert_eq!(fresh_text("ENC: Cotação", t, ""), None);
}

#[test]
fn encaminhada_gmail_sem_fwd_no_assunto() {
    let t = "Veja abaixo.\n\n---------- Forwarded message ---------\nFrom: Bruno <bruno@example.com>\nDate: Mon, Nov 10, 2026 at 9:12 AM\nSubject: Quote\nTo: Ana <ana@example.com>\n\nThe full quote.\n";
    assert_eq!(cut(t), None);
}

#[test]
fn encaminhada_gmail_html() {
    let h = r#"<div>Veja abaixo.</div><div class="gmail_quote"><div dir="ltr" class="gmail_attr">---------- Mensagem encaminhada ---------<br>De: Bruno<br></div><div>A proposta completa.</div></div>"#;
    assert_eq!(cut_html(h), None);
}

#[test]
fn uma_linha_citada_pode_ser_texto_novo() {
    assert_eq!(cut("O total ficou assim:\n> 500 unidades"), None);
}

#[test]
fn sem_citacao() {
    assert_eq!(cut("Bom dia! Segue o orçamento.\n\nAna"), None);
}

#[test]
fn so_citacao_nao_sobra_vazio() {
    assert_eq!(cut("Em 10/11/2026 09:12, Bruno escreveu:\n> texto\n"), None);
    assert_eq!(cut("\n\n> a\n> b\n"), None);
}

#[test]
fn escreveu_no_meio_da_frase() {
    assert_eq!(cut("O Bruno escreveu: vamos fechar.\nOk, combinado."), None);
}

#[test]
fn divisor_no_texto_novo() {
    assert_eq!(cut("Itens:\n----------\n1. Van\n2. Sedan\n----------\nTotal R$ 900,00"), None);
}

#[test]
fn rota_com_de_e_data_nao_e_cabecalho() {
    assert_eq!(cut("Rota pedida:\nDe: São Paulo\nPara: Campinas\nData: 12/11\n\nObrigada!"), None);
}

#[test]
fn gmail_html_intercalado() {
    let h = r#"<div>Respostas no meio.</div><div class="gmail_quote"><div class="gmail_attr">On Mon, Nov 10, 2026 at 9:12 AM Bruno wrote:</div><blockquote class="gmail_quote">Deadline?</blockquote><div>The 16th.</div><blockquote class="gmail_quote">Price?</blockquote><div>$900.</div></div>"#;
    assert_eq!(cut_html(h), None);
}

#[test]
fn parte_texto_intercalada_vence_o_html() {
    // Gmail manda as duas partes; a de texto mostra a resposta no meio, então o HTML não pode cortar.
    let t = "Respostas no meio.\n\nOn Mon, Nov 10, 2026 at 9:12 AM Bruno wrote:\n> Deadline?\nThe 16th.\n";
    let h = r#"<div>Respostas no meio.</div><div class="gmail_quote"><blockquote class="gmail_quote">Deadline?</blockquote></div>"#;
    assert_eq!(fresh_text("Re: x", t, h), None);
}

/// A conversa de cotação do mock da UI (`apps/client/src/mock-cotacao.json`) traz o `fresh` esperado: o print
/// do modo navegador mostra exatamente o que este corte produz.
#[test]
fn mock_cotacao_da_ui_bate_com_o_corte() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/client/src/mock-cotacao.json");
    let all: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    assert_eq!(all.len(), 8);
    for (i, m) in all.iter().enumerate() {
        let got = fresh_text("RES: Cotação: transfer de 12 executivos em 05/12", m["body_text"].as_str().unwrap(), "");
        assert_eq!(got.as_deref(), m["fresh"].as_str(), "mensagem {i}");
    }
}
