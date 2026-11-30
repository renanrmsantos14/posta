//! Texto de um PDF, o suficiente para achar a linha digitável e o Pix de um boleto: streams sem filtro ou com
//! FlateDecode, strings de `Tj`/`TJ`/`'`/`"` e os mapas `ToUnicode` (fontes CID dos PDFs gerados por navegador,
//! LibreOffice e bancos). Não é um leitor completo: PDF escaneado (imagem), com senha ou com outros filtros
//! devolve pouco ou nada, e nunca entra em pânico com arquivo ruim.

use std::collections::HashMap;
use std::io::Read;

/// Arquivo maior que isso não é lido (boleto tem dezenas de KB; fatura com imagens, poucos MB).
pub const MAX_PDF: usize = 4 * 1024 * 1024;
/// Teto do que se descompacta por arquivo (bomba de compressão).
const MAX_INFLATED: usize = 16 * 1024 * 1024;
/// Teto de entradas dos mapas `ToUnicode` somados (uma fonte CID real tem poucos milhares).
const MAX_CMAP_ENTRIES: usize = 1 << 18;

fn find(h: &[u8], n: &[u8], from: usize) -> Option<usize> {
    h.get(from..)?.windows(n.len()).position(|w| w == n).map(|p| p + from)
}

/// (dicionário, conteúdo bruto) de cada `stream ... endstream`.
fn streams(pdf: &[u8]) -> Vec<(&[u8], &[u8])> {
    let mut out = Vec::new();
    let mut at = 0;
    while let Some(s) = find(pdf, b"stream", at) {
        // "endstream" também contém "stream": pula.
        if s >= 3 && &pdf[s - 3..s] == b"end" {
            at = s + 6;
            continue;
        }
        let mut body = s + 6;
        if pdf.get(body) == Some(&b'\r') {
            body += 1;
        }
        if pdf.get(body) == Some(&b'\n') {
            body += 1;
        }
        let Some(end) = find(pdf, b"endstream", body) else { break };
        let dict_start = pdf[..s].windows(3).rposition(|w| w == b"obj").map(|p| p + 3).unwrap_or(s.saturating_sub(512));
        out.push((&pdf[dict_start..s], &pdf[body..end]));
        at = end + 9;
    }
    out
}

fn inflate(raw: &[u8], budget: &mut usize) -> Vec<u8> {
    let mut out = Vec::new();
    let mut z = flate2::read::ZlibDecoder::new(raw).take(*budget as u64);
    // Stream cortado ou com lixo no fim: fica o que saiu até o erro.
    let _ = z.read_to_end(&mut out);
    *budget = budget.saturating_sub(out.len());
    out
}

/// Conteúdo decodificado de cada stream (os de filtro desconhecido ficam de fora).
fn decoded(pdf: &[u8]) -> Vec<Vec<u8>> {
    let mut budget = MAX_INFLATED;
    let mut out = Vec::new();
    for (dict, raw) in streams(pdf) {
        if budget == 0 {
            break;
        }
        let has = |k: &[u8]| find(dict, k, 0).is_some();
        // Fontes embutidas, imagens, XRef e ObjStm não têm texto da página (formulários /Form podem ter).
        if has(b"/Length1") || has(b"/Length2") || (has(b"/Subtype") && !has(b"/Form")) || has(b"/XRef") || has(b"/ObjStm") {
            continue;
        }
        if has(b"/FlateDecode") || has(b"/Fl ") || has(b"/Fl]") {
            if has(b"/DecodeParms") || has(b"/Image") {
                continue; // preditor PNG ou imagem: não é texto
            }
            out.push(inflate(raw, &mut budget));
        } else if !has(b"/Filter") {
            budget = budget.saturating_sub(raw.len());
            out.push(raw.to_vec());
        }
    }
    out
}

fn hex_val(s: &[u8]) -> Option<u32> {
    let t: String = s.iter().filter(|c| c.is_ascii_hexdigit()).map(|&c| c as char).collect();
    u32::from_str_radix(&t, 16).ok()
}

fn hex_text(s: &[u8]) -> String {
    let t: Vec<u8> = s.iter().copied().filter(u8::is_ascii_hexdigit).collect();
    let units: Vec<u16> = t.chunks(4).filter_map(|c| u16::from_str_radix(std::str::from_utf8(c).ok()?, 16).ok()).collect();
    String::from_utf16_lossy(&units)
}

/// `<hex>` tokens de um trecho.
fn hex_tokens(s: &[u8]) -> Vec<&[u8]> {
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(a) = find(s, b"<", i) {
        let Some(b) = find(s, b">", a) else { break };
        out.push(&s[a + 1..b]);
        i = b + 1;
    }
    out
}

/// Junta os `bfchar`/`bfrange` de todos os CMaps num mapa só (código → texto) e o tamanho do código em bytes.
/// Imperfeito com várias fontes de mapas diferentes, mas o boleto costuma ter uma fonte para os números.
fn cmaps(streams: &[Vec<u8>]) -> (HashMap<u32, String>, usize) {
    let mut map = HashMap::new();
    let mut width = 1;
    // Teto de entradas lidas: um `bfrange` de 0 a FFFF por linha, repetido num stream comprimido, travaria a sync.
    let mut left = MAX_CMAP_ENTRIES;
    for s in streams {
        if find(s, b"begincmap", 0).is_none() {
            continue;
        }
        if let Some(a) = find(s, b"begincodespacerange", 0) {
            if let Some(t) = hex_tokens(&s[a..]).first() {
                width = width.max(t.iter().filter(|c| c.is_ascii_hexdigit()).count() / 2);
            }
        }
        let mut at = 0;
        while let Some(a) = find(s, b"beginbfchar", at) {
            let Some(b) = find(s, b"endbfchar", a) else { break };
            for pair in hex_tokens(&s[a..b]).chunks(2) {
                if left == 0 {
                    break;
                }
                if let [k, v] = pair {
                    if let Some(k) = hex_val(k) {
                        map.insert(k, hex_text(v));
                        left -= 1;
                    }
                }
            }
            at = b;
        }
        at = 0;
        while let Some(a) = find(s, b"beginbfrange", at) {
            let Some(b) = find(s, b"endbfrange", a) else { break };
            for line in s[a + 12..b].split(|&c| c == b'\n' || c == b'\r') {
                let t = hex_tokens(line);
                let (Some(lo), Some(hi)) = (t.first().and_then(|x| hex_val(x)), t.get(1).and_then(|x| hex_val(x))) else { continue };
                if line.contains(&b'[') {
                    for (i, v) in t[2..].iter().enumerate().take(left) {
                        let Some(code) = lo.checked_add(i as u32) else { break };
                        map.insert(code, hex_text(v));
                        left -= 1;
                    }
                } else if let Some(start) = t.get(2) {
                    let base: Vec<u16> = hex_text(start).encode_utf16().collect();
                    if let Some((&last, head)) = base.split_last() {
                        // `saturating_add`: `lo` perto de u32::MAX (arquivo ruim) estouraria a soma.
                        for (i, code) in (lo..=hi.min(lo.saturating_add(0xFFFF))).take(left).enumerate() {
                            let mut u = head.to_vec();
                            u.push(last.wrapping_add(i as u16));
                            map.insert(code, String::from_utf16_lossy(&u));
                            left -= 1;
                        }
                    }
                }
            }
            at = b;
        }
    }
    (map, width)
}

struct Decoder {
    map: HashMap<u32, String>,
    width: usize,
}

impl Decoder {
    fn bytes(&self, b: &[u8]) -> String {
        if !self.map.is_empty() {
            let w = self.width;
            if b.len() % w == 0 {
                let mapped: Option<String> = b
                    .chunks(w)
                    .map(|c| c.iter().fold(0u32, |a, &x| (a << 8) | u32::from(x)))
                    .map(|k| self.map.get(&k).cloned())
                    .collect();
                if let Some(s) = mapped {
                    return s;
                }
            }
        }
        // Sem mapa (fontes padrão WinAnsi): latin-1 é bom o bastante para dígitos e texto.
        b.iter().map(|&c| c as char).collect()
    }
}

/// String literal `( ... )` a partir de `i` (logo depois do `(`). Devolve os bytes e onde parou.
fn literal(s: &[u8], mut i: usize) -> (Vec<u8>, usize) {
    let mut out = Vec::new();
    let mut depth = 1;
    while i < s.len() {
        let c = s[i];
        i += 1;
        match c {
            b'\\' => {
                let Some(&n) = s.get(i) else { break };
                i += 1;
                match n {
                    b'n' => out.push(b'\n'),
                    b'r' => out.push(b'\r'),
                    b't' => out.push(b'\t'),
                    b'b' => out.push(8),
                    b'f' => out.push(12),
                    b'0'..=b'7' => {
                        let mut v = u32::from(n - b'0');
                        for _ in 0..2 {
                            match s.get(i) {
                                Some(&d @ b'0'..=b'7') => {
                                    v = v * 8 + u32::from(d - b'0');
                                    i += 1;
                                }
                                _ => break,
                            }
                        }
                        out.push(v as u8);
                    }
                    b'\r' | b'\n' => {}
                    other => out.push(other),
                }
            }
            b'(' => {
                depth += 1;
                out.push(c);
            }
            b')' => {
                depth -= 1;
                if depth == 0 {
                    break;
                }
                out.push(c);
            }
            _ => out.push(c),
        }
    }
    (out, i)
}

/// Texto de um stream de conteúdo: concatena as strings dos operadores de texto; movimentos de linha
/// (`Td`, `TD`, `T*`, `Tm`, `ET`) viram quebra, e um espaçamento grande dentro do `TJ` vira espaço.
fn content_text(s: &[u8], dec: &Decoder, out: &mut String) {
    let mut i = 0;
    let mut in_array = false;
    // Operandos numéricos desde o último operador, e a linha (y) do último Tm.
    let mut nums: Vec<f32> = Vec::new();
    let mut last_y: Option<f32> = None;
    while i < s.len() {
        let c = s[i];
        match c {
            b'(' => {
                let (b, j) = literal(s, i + 1);
                out.push_str(&dec.bytes(&b));
                i = j;
                continue;
            }
            b'<' if s.get(i + 1) != Some(&b'<') => {
                let Some(e) = find(s, b">", i) else { break };
                let hex: Vec<u8> = s[i + 1..e].iter().copied().filter(u8::is_ascii_hexdigit).collect();
                let mut bytes: Vec<u8> = hex.chunks(2).filter_map(|p| u8::from_str_radix(std::str::from_utf8(p).ok()?, 16).ok()).collect();
                if hex.len() % 2 == 1 {
                    bytes.pop();
                }
                out.push_str(&dec.bytes(&bytes));
                i = e + 1;
                continue;
            }
            b'<' => {
                i += 2;
                continue;
            }
            b'[' => in_array = true,
            b']' => in_array = false,
            b'-' | b'0'..=b'9' | b'.' if in_array => {
                let n = s[i..].iter().take_while(|c| matches!(c, b'-' | b'0'..=b'9' | b'.')).count();
                let v: f32 = std::str::from_utf8(&s[i..i + n]).ok().and_then(|t| t.parse().ok()).unwrap_or(0.0);
                // Deslocamento de mais de ~1/4 de espaço (em milésimos da fonte) separa palavras.
                if v < -250.0 && !out.ends_with(' ') {
                    out.push(' ');
                }
                i += n.max(1);
                continue;
            }
            b'-' | b'0'..=b'9' | b'.' => {
                let n = s[i..].iter().take_while(|c| matches!(c, b'-' | b'0'..=b'9' | b'.')).count();
                if let Some(v) = std::str::from_utf8(&s[i..i + n]).ok().and_then(|t| t.parse().ok()) {
                    nums.push(v);
                }
                i += n.max(1);
                continue;
            }
            b'%' if !in_array => {
                while i < s.len() && s[i] != b'\n' && s[i] != b'\r' {
                    i += 1;
                }
                continue;
            }
            _ if c.is_ascii_alphabetic() || c == b'*' || c == b'\'' || c == b'"' => {
                let n = s[i..].iter().take_while(|c| c.is_ascii_alphabetic() || **c == b'*' || **c == b'\'' || **c == b'"').count();
                let op = &s[i..i + n];
                let before_ok = i == 0 || !s[i - 1].is_ascii_alphanumeric();
                // Td/TD sem deslocamento vertical e Tm na mesma altura continuam a linha: o Chromium posiciona
                // cada glifo com um Td e o texto sairia uma letra por linha.
                let same_line = match op {
                    b"Td" | b"TD" => nums.len() >= 2 && nums[nums.len() - 1].abs() < 0.01,
                    b"Tm" => nums.len() >= 6 && last_y.is_some_and(|y| (y - nums[nums.len() - 1]).abs() < 0.01),
                    _ => false,
                };
                if op == b"Tm" && nums.len() >= 6 {
                    last_y = Some(nums[nums.len() - 1]);
                }
                if before_ok && !same_line && matches!(op, b"Td" | b"TD" | b"T*" | b"Tm" | b"ET" | b"'" | b"\"") && !out.ends_with('\n') {
                    out.push('\n');
                }
                nums.clear();
                i += n;
                continue;
            }
            _ => {}
        }
        i += 1;
    }
}

/// Texto do PDF inteiro (vazio se não for PDF ou se nada for legível).
pub fn text(pdf: &[u8]) -> String {
    if pdf.len() > MAX_PDF || !pdf.starts_with(b"%PDF") {
        return String::new();
    }
    let streams = decoded(pdf);
    let (map, width) = cmaps(&streams);
    let dec = Decoder { map, width: width.max(1) };
    let mut out = String::new();
    for s in &streams {
        let is_cmap = find(s, b"begincmap", 0).is_some();
        let has_text = find(s, b"BT", 0).is_some();
        if !is_cmap && has_text {
            content_text(s, &dec, &mut out);
            out.push('\n');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn deflate(b: &[u8]) -> Vec<u8> {
        let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
        z.write_all(b).unwrap();
        z.finish().unwrap()
    }

    /// PDF mínimo feito à mão com uma página de texto comprimida.
    fn pdf_com(conteudo: &[u8]) -> Vec<u8> {
        let z = deflate(conteudo);
        let mut p = b"%PDF-1.4\n1 0 obj\n<< /Length ".to_vec();
        p.extend_from_slice(format!("{} /Filter /FlateDecode >>\nstream\n", z.len()).as_bytes());
        p.extend_from_slice(&z);
        p.extend_from_slice(b"\nendstream\nendobj\n%%EOF\n");
        p
    }

    #[test]
    fn tj_e_tj_com_kerning() {
        let pdf = pdf_com(b"BT /F1 12 Tf 72 700 Td (Vencimento: 05/12/2026) Tj 0 -14 Td [(2379)-20(0.1234)-600(5)] TJ ET");
        let t = text(&pdf);
        assert!(t.contains("Vencimento: 05/12/2026"), "{t}");
        assert!(t.contains("23790.1234 5"), "{t}");
    }

    #[test]
    fn escapes_e_hex() {
        let pdf = pdf_com(b"BT (Valor \\(R$\\) 1.284,90) Tj T* <4f6c61> Tj (\\303\\247) Tj ET");
        let t = text(&pdf);
        assert!(t.contains("Valor (R$) 1.284,90"), "{t}");
        assert!(t.contains("Ola"), "{t}");
    }

    #[test]
    fn arquivo_ruim_nao_quebra() {
        assert_eq!(text(b"nao e pdf"), "");
        assert_eq!(text(b"%PDF-1.4 stream\n\x78\x9c\x00\x01 lixo"), "");
        let mut cortado = pdf_com(b"BT (abc) Tj ET");
        cortado.truncate(cortado.len() / 2);
        let _ = text(&cortado);
    }

    #[test]
    fn cmap_malicioso_nao_trava_nem_estoura() {
        let mut s = b"begincmap\nbeginbfrange\n<FFFFFFF0> <FFFFFFFF> <0030>\n<FFFFFFFF> <FFFFFFFF> [<0031> <0032>]\n".to_vec();
        for _ in 0..200_000 {
            s.extend_from_slice(b"<0000> <FFFF> <0030>\n");
        }
        s.extend_from_slice(b"endbfrange\nendcmap\n");
        let (map, _) = cmaps(&[s]);
        assert!(map.len() <= MAX_CMAP_ENTRIES);
        assert_eq!(map.get(&0xFFFF_FFFF).map(String::as_str), Some("1"));
    }

    #[test]
    fn pdf_do_chromium_com_fonte_cid() {
        // Boleto FICTÍCIO impresso em PDF pelo Chromium (fonte CID + ToUnicode), gerado de `fixtures/radar/boleto.html`.
        let pdf = include_bytes!("../../tests/fixtures/radar/boleto-chromium.pdf");
        let t = text(pdf);
        assert!(t.contains("05/12/2026"), "{t}");
        assert!(t.contains("1.284,90"), "{t}");
    }

    #[test]
    fn pdf_do_libreoffice() {
        // O mesmo boleto FICTÍCIO exportado pelo LibreOffice (outro gerador, outras fontes).
        let pdf = include_bytes!("../../tests/fixtures/radar/boleto-libreoffice.pdf");
        let t = text(pdf);
        assert!(t.contains("05/12/2026"), "{t}");
    }
}
