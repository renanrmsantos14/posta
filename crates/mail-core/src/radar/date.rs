//! Datas de calendário sem fuso (vencimento é um dia, não um instante) e a leitura das datas escritas em pt-BR.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct Ymd {
    pub y: i64,
    pub m: u32,
    pub d: u32,
}

pub(crate) use crate::search::days_from_civil;

impl Ymd {
    pub fn from_days(z: i64) -> Ymd {
        let z = z + 719_468;
        let era = z.div_euclid(146_097);
        let doe = z - era * 146_097;
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
        let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
        Ymd { y: yoe + era * 400 + i64::from(m <= 2), m, d }
    }

    pub fn days(self) -> i64 {
        days_from_civil(self.y, self.m.into(), self.d.into())
    }

    /// `AAAA-MM-DD`, o formato gravado no banco e enviado à UI.
    pub fn iso(self) -> String {
        format!("{:04}-{:02}-{:02}", self.y, self.m, self.d)
    }

    pub fn parse_iso(s: &str) -> Option<Ymd> {
        let mut p = s.splitn(3, '-');
        let y = p.next()?.parse().ok()?;
        let m = p.next()?.parse().ok()?;
        let d = p.next()?.parse().ok()?;
        valid(y, m, d)
    }
}

fn valid(y: i64, m: u32, d: u32) -> Option<Ymd> {
    if !(1..=12).contains(&m) || d == 0 {
        return None;
    }
    let ymd = Ymd { y, m, d };
    // Ida e volta confere 31/02, 31/04 etc.
    (Ymd::from_days(ymd.days()) == ymd).then_some(ymd)
}

/// Dia local em America/Sao_Paulo (UTC-3 fixo: sem horário de verão desde 2019) de um instante Unix.
pub fn sp_day(unix: i64) -> i64 {
    (unix - 3 * 3600).div_euclid(86_400)
}

const MESES: [&str; 12] = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/// Primeira data no começo de `s`: `05/12/2026`, `05/12/26`, `05.12.2026`, `05-12-2026` ou `5 de dezembro de 2026`.
/// `s` já vem sem acento e em minúsculas. Devolve a data e quantos bytes consumiu.
pub fn parse_at(s: &str) -> Option<(Ymd, usize)> {
    let b = s.as_bytes();
    let num = |from: usize, max: usize| -> Option<(u32, usize)> {
        let n = b[from..].iter().take(max).take_while(|c| c.is_ascii_digit()).count();
        (n > 0).then(|| (s[from..from + n].parse().unwrap(), from + n))
    };
    let (d, i) = num(0, 2)?;
    // dd/mm/aaaa
    if let Some(&sep) = b.get(i).filter(|c| matches!(c, b'/' | b'.' | b'-')) {
        let (m, j) = num(i + 1, 2)?;
        if b.get(j) != Some(&sep) {
            return None;
        }
        let (y, k) = num(j + 1, 4)?;
        let y = match k - j - 1 {
            2 => 2000 + i64::from(y),
            4 => i64::from(y),
            _ => return None,
        };
        if b.get(k).is_some_and(u8::is_ascii_digit) {
            return None;
        }
        return valid(y, m, d).map(|v| (v, k));
    }
    // "5 de dezembro de 2026"
    let rest = s[i..].strip_prefix(" de ").or_else(|| s[i..].strip_prefix(' '))?;
    let (mi, nome) = MESES.iter().enumerate().find(|(_, n)| rest.starts_with(*n))?;
    let after = &rest[nome.len()..];
    let after = after.strip_prefix(" de ").or_else(|| after.strip_prefix(" "))?;
    let used = s.len() - after.len();
    let (y, k) = num(used, 4)?;
    if k - used != 4 {
        return None;
    }
    valid(i64::from(y), mi as u32 + 1, d).map(|v| (v, k))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ida_e_volta() {
        for z in [-1, 0, 10_000, 20_424, 25_000] {
            assert_eq!(Ymd::from_days(z).days(), z);
        }
        assert_eq!(Ymd::from_days(0), Ymd { y: 1970, m: 1, d: 1 });
        assert_eq!(days_from_civil(2026, 12, 5) - days_from_civil(2026, 11, 30), 5);
    }

    #[test]
    fn formatos_brasileiros() {
        let dez5 = Ymd { y: 2026, m: 12, d: 5 };
        assert_eq!(parse_at("05/12/2026").unwrap().0, dez5);
        assert_eq!(parse_at("5/12/26").unwrap().0, dez5);
        assert_eq!(parse_at("05.12.2026 às 23h").unwrap(), (dez5, 10));
        assert_eq!(parse_at("05-12-2026").unwrap().0, dez5);
        assert_eq!(parse_at("5 de dezembro de 2026").unwrap().0, dez5);
        assert_eq!(parse_at("05 dezembro 2026").map(|v| v.0), Some(dez5));
        assert!(parse_at("31/02/2026").is_none());
        assert!(parse_at("05/12/20261").is_none());
        assert!(parse_at("12/2026").is_none());
    }

    #[test]
    fn dia_em_sao_paulo() {
        // 01/12/2026 01:00 UTC ainda é 30/11 em São Paulo.
        let t = days_from_civil(2026, 12, 1) * 86_400 + 3600;
        assert_eq!(Ymd::from_days(sp_day(t)), Ymd { y: 2026, m: 11, d: 30 });
    }
}
