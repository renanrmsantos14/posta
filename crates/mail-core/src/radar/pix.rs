//! Pix copia e cola (BR Code, padrão EMV QRCPS-MPM do Banco Central). Só vale o payload com CRC16 certo.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pix {
    /// O payload inteiro, do `000201` ao CRC: é o que se cola no app do banco.
    pub payload: String,
    /// Campo 54 em centavos; Pix sem valor fixo fica `None`.
    pub valor: Option<i64>,
    /// Campo 59 (nome do recebedor).
    pub recebedor: Option<String>,
}

/// CRC16-CCITT-FALSE (polinômio 0x1021, início 0xFFFF), o que o BR Code usa no campo 63.
pub fn crc16(data: &[u8]) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for &b in data {
        crc ^= u16::from(b) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 { (crc << 1) ^ 0x1021 } else { crc << 1 };
        }
    }
    crc
}

/// Campos TLV do nível de cima (id, valor). `None` se a estrutura não fecha.
fn fields(p: &str) -> Option<Vec<(&str, &str)>> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < p.len() {
        let id = p.get(i..i + 2)?;
        let len: usize = p.get(i + 2..i + 4)?.parse().ok()?;
        let v = p.get(i + 4..i + 4 + len)?;
        out.push((id, v));
        i += 4 + len;
    }
    Some(out)
}

/// Valida um payload candidato (já recortado do `000201` até o fim do CRC).
pub fn parse(payload: &str) -> Option<Pix> {
    if !payload.starts_with("000201") || !payload.is_ascii() || payload.len() < 30 {
        return None;
    }
    let (body, crc) = payload.split_at(payload.len() - 4);
    if !body.ends_with("6304") || u16::from_str_radix(crc, 16).ok()? != crc16(body.as_bytes()) {
        return None;
    }
    let f = fields(payload)?;
    // Tem de ser Pix (GUI br.gov.bcb.pix no campo 26) e terminar no CRC.
    let gui = f.iter().find(|(id, _)| *id == "26").and_then(|(_, v)| fields(v))?;
    if !gui.iter().any(|(id, v)| *id == "00" && v.eq_ignore_ascii_case("br.gov.bcb.pix")) || f.last()?.0 != "63" {
        return None;
    }
    let valor = f.iter().find(|(id, _)| *id == "54").and_then(|(_, v)| cents(v));
    let recebedor = f.iter().find(|(id, _)| *id == "59").map(|(_, v)| v.trim().to_string()).filter(|s| !s.is_empty());
    Some(Pix { payload: payload.to_string(), valor, recebedor })
}

/// "1284.90" → 128490.
fn cents(v: &str) -> Option<i64> {
    let (int, frac) = v.split_once('.').unwrap_or((v, ""));
    if int.is_empty() || frac.len() > 2 || !int.bytes().chain(frac.bytes()).all(|b| b.is_ascii_digit()) {
        return None;
    }
    let c = int.parse::<i64>().ok()? * 100 + format!("{frac:0<2}").parse::<i64>().ok()?;
    (c > 0).then_some(c)
}

/// Payloads Pix válidos no texto. O e-mail em texto puro às vezes quebra o código em linhas: tenta também
/// sem as quebras.
pub fn find(text: &str) -> Vec<Pix> {
    let mut out: Vec<Pix> = Vec::new();
    // O payload pode vir quebrado em linhas: procura também no texto sem quebras.
    let joined: String = text.chars().filter(|c| *c != '\n' && *c != '\r').collect();
    if !joined.contains("000201") {
        return out;
    }
    let texts = if joined.len() == text.len() { vec![text] } else { vec![text, joined.as_str()] };
    for t in texts {
        let mut from = 0;
        while let Some(pos) = t[from..].find("000201") {
            let start = from + pos;
            from = start + 6;
            // O fim é o primeiro "6304" + 4 hex que fecha o CRC; testa cada ocorrência (no máximo 512 bytes).
            let mut e = t.len().min(start + 512);
            while !t.is_char_boundary(e) {
                e -= 1;
            }
            let window = &t[start..e];
            let mut k = 0;
            while let Some(p) = window[k..].find("6304") {
                let end = k + p + 8;
                if let Some(cand) = window.get(..end) {
                    if let Some(pix) = parse(cand) {
                        if !out.iter().any(|o| o.payload == pix.payload) {
                            out.push(pix);
                        }
                        from = start + end;
                        break;
                    }
                }
                k += p + 4;
            }
        }
    }
    out
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Monta um Pix copia e cola FICTÍCIO (chave aleatória inventada) com CRC certo.
    pub(crate) fn gerar(valor: &str, nome: &str, cidade: &str) -> String {
        let tlv = |id: &str, v: &str| format!("{id}{:02}{v}", v.len());
        let conta = tlv("00", "br.gov.bcb.pix") + &tlv("01", "1b2c3d4e-0000-4000-8000-000000000000");
        let mut p = tlv("00", "01") + &tlv("26", &conta) + &tlv("52", "0000") + &tlv("53", "986");
        if !valor.is_empty() {
            p += &tlv("54", valor);
        }
        p += &(tlv("58", "BR") + &tlv("59", nome) + &tlv("60", cidade) + &tlv("62", &tlv("05", "***")) + "6304");
        format!("{p}{:04X}", crc16(p.as_bytes()))
    }

    #[test]
    fn exemplo_do_manual_do_banco_central() {
        // Exemplo do Manual de Padrões para Iniciação do Pix (BCB), independente do gerador.
        let p = "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D";
        let pix = parse(p).unwrap();
        assert_eq!(pix.valor, None);
        assert_eq!(pix.recebedor.as_deref(), Some("Fulano de Tal"));
    }

    #[test]
    fn valor_e_crc() {
        let p = gerar("1284.90", "Condominio Exemplo", "SAO PAULO");
        assert_eq!(parse(&p).unwrap().valor, Some(128_490));
        assert_eq!(parse(&gerar("15", "X", "Y")).unwrap().valor, Some(1_500));
        // Um caractere trocado quebra o CRC.
        let ruim = p.replacen("1284.90", "1284.80", 1);
        assert!(parse(&ruim).is_none());
    }

    #[test]
    fn acha_no_texto_mesmo_quebrado() {
        let p = gerar("89.90", "Internet Fibra Teste", "CAMPINAS");
        let texto = format!("Pague com Pix copia e cola:\n{}\n{}\nObrigado!", &p[..60], &p[60..]);
        let achados = find(&texto);
        assert_eq!(achados.len(), 1);
        assert_eq!(achados[0].payload, p);
        assert!(find("000201 qualquer coisa 6304ABCD").is_empty());
    }
}
