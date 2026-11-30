//! Linha digitável de boleto (FEBRABAN): bancário (47 dígitos) e arrecadação/convênio (48 dígitos).
//! Só vale o que passa em todos os dígitos verificadores; o valor e o vencimento saem do próprio código.

use super::date::{days_from_civil, Ymd};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Tipo {
    /// Boleto de cobrança bancária (47 dígitos).
    Bancario,
    /// Conta de consumo, tributo ou convênio (48 dígitos, começa com 8).
    Arrecadacao,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Boleto {
    pub tipo: Tipo,
    /// Só os dígitos da linha digitável (47 ou 48).
    pub linha: String,
    /// Código de barras equivalente (44 dígitos).
    pub barras: String,
    /// Valor em centavos; `None` quando o código não traz valor (zero ou valor de referência).
    pub valor: Option<i64>,
    /// Vencimento pelo fator (só bancário).
    pub vencimento: Option<Ymd>,
    /// Código do banco (bancário) ou do segmento (arrecadação).
    pub banco: String,
}

fn digits(s: &str) -> Vec<u32> {
    s.bytes().map(|b| u32::from(b - b'0')).collect()
}

/// Módulo 10 (pesos 2,1 da direita para a esquerda; produto > 9 soma os algarismos).
pub fn mod10(s: &str) -> u32 {
    let mut sum = 0;
    for (i, d) in digits(s).iter().rev().enumerate() {
        let p = d * if i % 2 == 0 { 2 } else { 1 };
        sum += p / 10 + p % 10;
    }
    (10 - sum % 10) % 10
}

fn mod11_sum(s: &str) -> u32 {
    digits(s).iter().rev().enumerate().map(|(i, d)| d * (2 + (i as u32 % 8))).sum()
}

/// Módulo 11 do DV geral do boleto bancário: resto 0, 1 ou 10 viram 1.
pub fn mod11_bancario(s: &str) -> u32 {
    match 11 - mod11_sum(s) % 11 {
        0 | 10 | 11 => 1,
        d => d,
    }
}

/// Módulo 11 da arrecadação: resto 0 ou 1 vira 0.
pub fn mod11_arrecadacao(s: &str) -> u32 {
    match mod11_sum(s) % 11 {
        0 | 1 => 0,
        r => 11 - r,
    }
}

/// Fator de vencimento → data. O fator chegou a 9999 em 21/02/2025 e recomeçou em 1000 em 22/02/2025:
/// fica o ciclo cuja data está mais perto de `ref_day` (dia do e-mail, em dias desde 1970-01-01).
pub fn fator_para_data(fator: u32, ref_day: i64) -> Option<Ymd> {
    if fator == 0 {
        return None;
    }
    let antigo = days_from_civil(1997, 10, 7) + i64::from(fator);
    let candidatos = if fator >= 1000 {
        vec![antigo, days_from_civil(2025, 2, 22) + i64::from(fator) - 1000]
    } else {
        vec![antigo]
    };
    candidatos.into_iter().min_by_key(|d| (d - ref_day).abs()).map(Ymd::from_days)
}

/// Valida e interpreta uma linha digitável (só dígitos, 47 ou 48). `ref_day`: dia do e-mail.
pub fn parse(linha: &str, ref_day: i64) -> Option<Boleto> {
    if !linha.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    match linha.len() {
        47 => bancario(linha, ref_day),
        48 => arrecadacao(linha),
        _ => None,
    }
}

fn bancario(l: &str, ref_day: i64) -> Option<Boleto> {
    // Campos 1 a 3 com DV módulo 10.
    for (campo, dv) in [(&l[0..9], &l[9..10]), (&l[10..20], &l[20..21]), (&l[21..31], &l[31..32])] {
        if mod10(campo).to_string() != dv {
            return None;
        }
    }
    // Moeda 9 (real) é a única que circula.
    if &l[3..4] != "9" {
        return None;
    }
    let barras = format!("{}{}{}{}{}{}", &l[0..4], &l[32..33], &l[33..47], &l[4..9], &l[10..20], &l[21..31]);
    let sem_dv = format!("{}{}", &barras[0..4], &barras[5..44]);
    if mod11_bancario(&sem_dv).to_string() != barras[4..5] {
        return None;
    }
    let fator: u32 = l[33..37].parse().ok()?;
    let valor: i64 = l[37..47].parse().ok()?;
    Some(Boleto {
        tipo: Tipo::Bancario,
        linha: l.to_string(),
        barras,
        valor: (valor > 0).then_some(valor),
        vencimento: fator_para_data(fator, ref_day),
        banco: l[0..3].to_string(),
    })
}

fn arrecadacao(l: &str) -> Option<Boleto> {
    if !l.starts_with('8') {
        return None;
    }
    let id_valor = &l[2..3];
    let modulo: fn(&str) -> u32 = match id_valor {
        "6" | "7" => mod10,
        "8" | "9" => mod11_arrecadacao,
        _ => return None,
    };
    let mut barras = String::with_capacity(44);
    for b in 0..4 {
        let bloco = &l[b * 12..b * 12 + 11];
        if modulo(bloco).to_string() != l[b * 12 + 11..b * 12 + 12] {
            return None;
        }
        barras.push_str(bloco);
    }
    let sem_dv = format!("{}{}", &barras[0..3], &barras[4..44]);
    if modulo(&sem_dv).to_string() != barras[3..4] {
        return None;
    }
    // 6 e 8: valor efetivo em reais; 7 e 9: valor de referência (quantidade de moeda), que não é preço.
    let valor: i64 = barras[4..15].parse().ok()?;
    let efetivo = matches!(id_valor, "6" | "8");
    Some(Boleto {
        tipo: Tipo::Arrecadacao,
        linha: l.to_string(),
        barras,
        valor: (efetivo && valor > 0).then_some(valor),
        vencimento: None,
        banco: l[1..2].to_string(),
    })
}

/// Linhas digitáveis válidas no texto. Aceita os separadores usuais (espaço, ponto, hífen, quebra de linha)
/// entre os blocos; uma sequência de dígitos maior que 48 não é cortada ao acaso (não vira candidata).
pub fn find(text: &str, ref_day: i64) -> Vec<Boleto> {
    let mut out: Vec<Boleto> = Vec::new();
    let b = text.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if !b[i].is_ascii_digit() || (i > 0 && b[i - 1].is_ascii_digit()) {
            i += 1;
            continue;
        }
        // Junta dígitos, pulando separadores isolados (no máximo 2 seguidos), até 48 dígitos.
        let mut ds = String::new();
        let mut ends = Vec::new();
        let mut j = i;
        let mut gap = 0;
        while j < b.len() && ds.len() < 49 {
            let c = b[j];
            if c.is_ascii_digit() {
                ds.push(c as char);
                ends.push(j + 1);
                gap = 0;
            } else if matches!(c, b' ' | b'.' | b'-' | b'\n' | b'\r' | b'\t') && gap < 2 {
                gap += 1;
            } else {
                break;
            }
            j += 1;
        }
        let mut hit = None;
        for len in [48usize, 47] {
            if ds.len() < len {
                continue;
            }
            // Exige que o dígito seguinte (se houver, colado) não continue a sequência.
            let next_is_digit = ends.get(len - 1).is_some_and(|&e| b.get(e).is_some_and(u8::is_ascii_digit));
            if next_is_digit {
                continue;
            }
            if let Some(bol) = parse(&ds[..len], ref_day) {
                hit = Some((bol, ends[len - 1]));
                break;
            }
        }
        match hit {
            Some((bol, end)) => {
                if !out.iter().any(|o| o.barras == bol.barras) {
                    out.push(bol);
                }
                i = end;
            }
            None => i += 1,
        }
    }
    out
}

/// Nome curto do banco emissor pelo código (os mais comuns); `None` se desconhecido.
pub fn nome_banco(codigo: &str) -> Option<&'static str> {
    Some(match codigo {
        "001" => "Banco do Brasil",
        "033" => "Santander",
        "041" => "Banrisul",
        "070" => "BRB",
        "077" => "Inter",
        "104" => "Caixa",
        "197" => "Stone",
        "208" => "BTG Pactual",
        "212" => "Original",
        "237" => "Bradesco",
        "260" => "Nubank",
        "290" => "PagBank",
        "323" => "Mercado Pago",
        "336" => "C6 Bank",
        "341" => "Itaú",
        "380" => "PicPay",
        "403" => "Cora",
        "422" => "Safra",
        "748" => "Sicredi",
        "756" => "Sicoob",
        _ => return None,
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Monta uma linha digitável bancária FICTÍCIA com todos os DVs certos (para testes).
    pub(crate) fn gerar_bancario(banco: &str, fator: u32, valor: i64, livre: &str) -> String {
        assert_eq!((banco.len(), livre.len()), (3, 25));
        let sem_dv = format!("{banco}9{fator:04}{valor:010}{livre}");
        let dv = mod11_bancario(&sem_dv);
        let barras = format!("{}{dv}{}", &sem_dv[0..4], &sem_dv[4..]);
        let c1 = format!("{}{}", &barras[0..4], &barras[19..24]);
        let c2 = &barras[24..34];
        let c3 = &barras[34..44];
        format!("{c1}{}{c2}{}{c3}{}{}{}", mod10(&c1), mod10(c2), mod10(c3), &barras[4..5], &barras[5..19])
    }

    /// Linha de arrecadação FICTÍCIA (segmento 2 = saneamento, valor efetivo, módulo 10).
    pub(crate) fn gerar_arrecadacao(valor: i64, resto: &str) -> String {
        assert_eq!(resto.len(), 29);
        let sem_dv = format!("826{valor:011}{resto}");
        let barras = format!("{}{}{}", &sem_dv[0..3], mod10(&sem_dv), &sem_dv[3..]);
        (0..4).map(|b| {
            let bloco = &barras[b * 11..b * 11 + 11];
            format!("{bloco}{}", mod10(bloco))
        }).collect()
    }

    fn day(y: i64, m: i64, d: i64) -> i64 {
        days_from_civil(y, m, d)
    }

    #[test]
    fn exemplo_publico_banco_do_brasil() {
        // Exemplo de documentação pública (R$ 1,00, fator 3737 = 31/12/2007), independente do gerador.
        let b = parse("00190500954014481606906809350314337370000000100", day(2007, 12, 1)).unwrap();
        assert_eq!(b.tipo, Tipo::Bancario);
        assert_eq!(b.barras, "00193373700000001000500940144816060680935031");
        assert_eq!(b.valor, Some(100));
        assert_eq!(b.vencimento, Some(Ymd { y: 2007, m: 12, d: 31 }));
        assert_eq!(nome_banco(&b.banco), Some("Banco do Brasil"));
    }

    #[test]
    fn fator_novo_ciclo_depois_de_2025() {
        // 22/02/2025 recomeça em 1000; um e-mail de 2026 não pode virar boleto de 2000.
        assert_eq!(fator_para_data(1000, day(2026, 11, 30)), Some(Ymd { y: 2025, m: 2, d: 22 }));
        assert_eq!(fator_para_data(1000, day(2000, 6, 1)), Some(Ymd { y: 2000, m: 7, d: 3 }));
        assert_eq!(fator_para_data(9999, day(2025, 2, 1)), Some(Ymd { y: 2025, m: 2, d: 21 }));
        // 05/12/2026 = 22/02/2025 + 651 dias.
        assert_eq!(fator_para_data(1651, day(2026, 11, 30)), Some(Ymd { y: 2026, m: 12, d: 5 }));
        assert_eq!(fator_para_data(0, day(2026, 11, 30)), None);
    }

    #[test]
    fn gerado_valida_e_le_valor_e_vencimento() {
        let l = gerar_bancario("341", 1651, 128_490, "1090000012345678901234567");
        let b = parse(&l, day(2026, 11, 30)).unwrap();
        assert_eq!(b.valor, Some(128_490));
        assert_eq!(b.vencimento, Some(Ymd { y: 2026, m: 12, d: 5 }));
        assert_eq!(nome_banco(&b.banco), Some("Itaú"));
    }

    #[test]
    fn qualquer_digito_trocado_invalida() {
        let l = gerar_bancario("237", 1651, 9_990, "0000000000000000000012345");
        for pos in 0..47 {
            let mut v: Vec<u8> = l.bytes().collect();
            v[pos] = if v[pos] == b'9' { b'0' } else { v[pos] + 1 };
            let trocada = String::from_utf8(v).unwrap();
            // Trocar um dígito do campo de valor/fator muda o DV geral; nos campos 1-3, o DV do campo.
            assert!(parse(&trocada, 0).is_none(), "posição {pos} passou: {trocada}");
        }
    }

    #[test]
    fn arrecadacao_modulo_10_e_11() {
        let l = gerar_arrecadacao(15_731, "00481000180975657313001589636");
        let b = parse(&l, 0).unwrap();
        assert_eq!(b.tipo, Tipo::Arrecadacao);
        assert_eq!(b.valor, Some(15_731));
        // Mesmo código com identificador 8 (módulo 11) gerado à mão.
        let sem_dv = "848".to_string() + "00000002000" + "01090000000000000000000000000";
        let dv = mod11_arrecadacao(&sem_dv);
        let barras = format!("{}{dv}{}", &sem_dv[0..3], &sem_dv[3..]);
        let linha: String = (0..4).map(|i| { let bl = &barras[i * 11..i * 11 + 11]; format!("{bl}{}", mod11_arrecadacao(bl)) }).collect();
        assert_eq!(parse(&linha, 0).unwrap().valor, Some(2_000));
        let mut ruim = linha.into_bytes();
        ruim[5] = if ruim[5] == b'0' { b'1' } else { b'0' };
        assert!(parse(&String::from_utf8(ruim).unwrap(), 0).is_none());
    }

    #[test]
    fn acha_no_texto_com_os_separadores_usuais() {
        let l = gerar_bancario("001", 1651, 45_000, "0000002345678901000000017");
        let pontuada = format!(
            "{}.{} {}.{} {}.{} {} {}",
            &l[0..5], &l[5..10], &l[10..15], &l[15..21], &l[21..26], &l[26..32], &l[32..33], &l[33..47]
        );
        let texto = format!("Olá! Segue o boleto.\nLinha digitável:\n{pontuada}\nVencimento 05/12/2026");
        let achados = find(&texto, day(2026, 11, 30));
        assert_eq!(achados.len(), 1);
        assert_eq!(achados[0].linha, l);
        // Quebrada em duas linhas, como no texto puro de alguns bancos.
        let quebrada = format!("{}\n{}", &l[0..21], &l[21..]);
        assert_eq!(find(&quebrada, 0).len(), 1);
        // Sem nada: telefone, CPF, número de pedido.
        assert!(find("Pedido 123456789012345 · CPF 123.456.789-09 · (11) 91234-5678", 0).is_empty());
    }

    #[test]
    fn sequencia_mais_longa_nao_e_cortada() {
        let l = gerar_bancario("104", 1651, 1_000, "1234567890123456789012345");
        assert!(find(&format!("{l}7"), 0).is_empty());
        assert!(find(&format!("9{l}"), 0).is_empty());
        assert_eq!(find(&format!("x{l}x"), 0).len(), 1);
    }
}
