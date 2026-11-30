//! Corte de citação: separa o texto novo de uma resposta do que ela cita (blocos `>`, "Em …, X escreveu:",
//! cabeçalho "De:/Enviado:" do Outlook, `gmail_quote`, `blockquote type="cite"`). Na dúvida, não corta:
//! resposta intercalada na citação, encaminhamento ou corte que sobraria vazio devolvem `None` (mostrar tudo).

/// Versão do algoritmo gravada com o resultado (`messages.fresh_rev`): subir recalcula ao abrir.
pub const CUT_REV: i64 = 1;

enum Cut {
    /// Texto novo (antes da citação).
    At(String),
    /// Nenhuma citação reconhecida.
    None,
    /// Há citação, mas com texto novo no meio ou depois: não é seguro cortar.
    Unsure,
}

/// Texto novo da mensagem quando há citação a recolher com segurança; `None` = mostrar o corpo inteiro.
pub fn fresh_text(subject: &str, text: &str, html: &str) -> Option<String> {
    if is_forward(subject) {
        return None;
    }
    let cut = match cut_text(text) {
        // Corpo veio de um HTML (sem parte texto): o `html_to_text` apaga os `>`, então o HTML decide.
        Cut::None | Cut::Unsure if !html.is_empty() && !text.lines().any(|l| l.trim_start().starts_with('>')) => cut_html(html),
        c => c,
    };
    let Cut::At(fresh) = cut else { return None };
    let fresh = fresh.trim().to_string();
    let rest = text.trim();
    (fresh.chars().any(char::is_alphanumeric) && fresh.len() < rest.len()).then_some(fresh)
}

fn is_forward(subject: &str) -> bool {
    let s = subject.trim_start().to_lowercase();
    ["fw:", "fwd:", "enc:", "tr:", "res: enc:"].iter().any(|p| s.starts_with(p))
}

fn is_forward_line(l: &str) -> bool {
    let l = l.to_lowercase();
    l.contains("forwarded message") || l.contains("mensagem encaminhada") || l.contains("begin forwarded message")
        || l.contains("início da mensagem encaminhada")
}

fn quoted(l: &str) -> bool {
    l.trim_start().starts_with('>')
}

/// "Em seg., 10 de nov. de 2026 às 09:12, Ana <ana@x> escreveu:" / "On Mon, … wrote:", às vezes quebrada em até 3 linhas.
fn attribution(lines: &[&str], i: usize) -> Option<usize> {
    let first = lines[i].trim();
    if !["Em ", "On ", "Le ", "El "].iter().any(|p| first.starts_with(p)) {
        return None;
    }
    let mut joined = String::new();
    for (k, l) in lines[i..].iter().take(3).enumerate() {
        if k > 0 && l.trim().is_empty() {
            break;
        }
        joined.push_str(l.trim());
        joined.push(' ');
        let j = joined.trim_end();
        if ["escreveu:", "wrote:", "a écrit :", "a écrit:", "escribió:"].iter().any(|e| j.ends_with(e)) {
            return j.chars().any(|c| c.is_ascii_digit()).then_some(k + 1);
        }
    }
    None
}

fn field(l: &str, names: &[&str]) -> bool {
    let l = l.trim().trim_start_matches('*');
    names.iter().any(|n| l.starts_with(n))
}

/// Cabeçalho que o Outlook põe no lugar dos `>`: De/Enviado/Para/Assunto (ou From/Sent/To/Subject).
fn outlook_header(lines: &[&str], i: usize) -> bool {
    if !field(lines[i], &["De:", "From:"]) {
        return false;
    }
    let next = &lines[i + 1..lines.len().min(i + 7)];
    next.iter().any(|l| field(l, &["Enviado:", "Enviada:", "Sent:", "Data:", "Date:"]))
        && next.iter().any(|l| field(l, &["Assunto:", "Subject:"]))
}

/// Linha "____" ou "----" que o Outlook põe antes do cabeçalho (sozinha, pode ser só um divisor do texto novo).
fn rule_line(l: &str) -> bool {
    let t = l.trim();
    t.len() >= 10 && t.chars().all(|c| c == '_' || c == '-')
}

fn original_message(l: &str) -> bool {
    let t = l.trim().to_lowercase();
    t.starts_with("-----") && (t.contains("original message") || t.contains("mensagem original"))
}

fn cut_text(text: &str) -> Cut {
    let lines: Vec<&str> = text.lines().collect();
    let only_quotes = |from: usize| lines[from..].iter().all(|l| l.trim().is_empty() || quoted(l));
    let prefix = |end: usize| {
        if lines[..end].iter().any(|l| is_forward_line(l)) { Cut::Unsure } else { Cut::At(lines[..end].join("\n")) }
    };
    for i in 0..lines.len() {
        if original_message(lines[i]) || outlook_header(&lines, i) || (rule_line(lines[i]) && i + 1 < lines.len() && outlook_header(&lines, i + 1)) {
            return prefix(i);
        }
        if let Some(n) = attribution(&lines, i) {
            let rest = i + n;
            let has_quote = lines[rest..].iter().any(|l| quoted(l));
            return if has_quote && only_quotes(rest) { prefix(i) } else { Cut::Unsure };
        }
        if quoted(lines[i]) {
            // Sem atribuição, só corta um bloco final de 2+ linhas citadas (uma linha "> 500" pode ser texto novo).
            let n = lines[i..].iter().filter(|l| quoted(l)).count();
            return if only_quotes(i) && n >= 2 { prefix(i) } else { Cut::Unsure };
        }
    }
    Cut::None
}

/// Marcadores estruturais de citação no HTML; o mais cedo vale.
const HTML_MARKS: [&str; 5] = ["class=\"gmail_quote", "<blockquote type=\"cite\"", "class=\"moz-cite-prefix\"", "id=\"appendonsend\"", "id=\"divrplyfwdmsg\""];

fn cut_html(html: &str) -> Cut {
    let lower = html.to_ascii_lowercase();
    let Some(hit) = HTML_MARKS.iter().filter_map(|m| lower.find(m)).min() else { return Cut::None };
    // Marca que já é a tag (`<blockquote …`) começa nela; nas outras (atributo), volta até o `<` da tag.
    let start = if lower[hit..].starts_with('<') { hit } else { lower[..hit].rfind('<').unwrap_or(hit) };
    let rest = &lower[start..];
    let rest_text = mail_parser::html_to_text(&html[start..]);
    if rest_text.lines().take(4).any(is_forward_line) || text_after_quote(rest) {
        return Cut::Unsure;
    }
    Cut::At(mail_parser::html_to_text(&html[..start]))
}

/// Há texto fora de `<blockquote>` depois que a primeira citação abriu (resposta intercalada)?
fn text_after_quote(html: &str) -> bool {
    let (mut depth, mut seen_quote, mut out) = (0i32, false, String::new());
    let mut rest = html;
    while let Some(lt) = rest.find('<') {
        if seen_quote && depth == 0 {
            out.push_str(&rest[..lt]);
        }
        let Some(gt) = rest[lt..].find('>') else { break };
        let tag = &rest[lt + 1..lt + gt];
        if tag.starts_with("blockquote") {
            depth += 1;
            seen_quote = true;
        } else if tag.starts_with("/blockquote") {
            depth -= 1;
        }
        rest = &rest[lt + gt + 1..];
    }
    if seen_quote && depth <= 0 {
        out.push_str(rest);
    }
    out.replace("&nbsp;", " ").chars().any(char::is_alphanumeric)
}
