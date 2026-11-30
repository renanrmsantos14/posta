//! Ponte para o RenanCash (controle financeiro pessoal): manda uma conta detectada como "conta a pagar".
//! O Posta só conhece o contrato (`CashSink`). Nesta versão só existe a implementação simulada: nada sai da
//! máquina. O adaptador real (Worker do RenanCash) entra depois, atrás da mesma interface.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::sync::Mutex;

use super::db::Bill;
use crate::Result;

/// O que o RenanCash recebe. `chave` é idempotente: reenviar a mesma conta não cria outra.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CashBill {
    pub chave: String,
    pub descricao: String,
    pub valor_centavos: Option<i64>,
    /// `AAAA-MM-DD`.
    pub vencimento: Option<String>,
    pub codigo: String,
    pub tipo: &'static str,
    pub beneficiario: Option<String>,
    pub origem: &'static str,
}

impl CashBill {
    pub fn from_bill(b: &Bill) -> CashBill {
        let hash = Sha256::digest(format!("{}|{}", b.account, b.code).as_bytes());
        let chave = format!("{:016x}", u64::from_be_bytes(hash[..8].try_into().expect("sha256 tem 32 bytes")));
        let quem = b.payee.as_deref().filter(|s| !s.is_empty()).unwrap_or(if b.from_name.is_empty() { &b.from_addr } else { &b.from_name });
        CashBill {
            chave,
            descricao: format!("{quem} · {}", b.subject).chars().take(120).collect(),
            valor_centavos: b.amount,
            vencimento: b.due.clone(),
            codigo: b.code.clone(),
            tipo: b.kind.as_str(),
            beneficiario: b.payee.clone(),
            origem: "posta",
        }
    }
}

/// Resultado do envio, como a UI recebe.
#[derive(Debug, Serialize)]
pub struct CashSent {
    pub reference: String,
    pub simulated: bool,
}

/// Destino das contas. Devolve a referência do lançamento criado (ou do que já existia com a mesma chave).
pub trait CashSink: Send + Sync {
    fn enviar(&self, conta: &CashBill) -> Result<String>;
    /// Simulado: a UI avisa que nada foi gravado de verdade.
    fn simulado(&self) -> bool;
}

/// Implementação simulada: guarda em memória e devolve `sim-<chave>`. Não faz rede.
#[derive(Default)]
pub struct SimulatedCash {
    pub enviadas: Mutex<Vec<CashBill>>,
}

impl CashSink for SimulatedCash {
    fn enviar(&self, conta: &CashBill) -> Result<String> {
        let mut v = self.enviadas.lock().unwrap_or_else(|e| e.into_inner());
        if !v.iter().any(|c| c.chave == conta.chave) {
            v.push(conta.clone());
        }
        Ok(format!("sim-{}", conta.chave))
    }

    fn simulado(&self) -> bool {
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::radar::Kind;

    fn bill(account: &str, code: &str) -> Bill {
        Bill {
            id: 1,
            account: account.into(),
            kind: Kind::Boleto,
            code: code.into(),
            pix: None,
            amount: Some(128_490),
            due: Some("2026-12-05".into()),
            payee: Some("Condomínio Exemplo".into()),
            bank: Some("341".into()),
            bank_name: Some("Itaú".into()),
            from_name: "Administradora Exemplo".into(),
            from_addr: "cobranca@exemplo.invalid".into(),
            subject: "Boleto de dezembro".into(),
            received: 0,
            status: "aberta".into(),
            cash_ref: None,
            message: None,
        }
    }

    #[test]
    fn contrato_e_idempotencia() {
        let sink = SimulatedCash::default();
        let c = CashBill::from_bill(&bill("a", "341910"));
        assert_eq!(c.chave.len(), 16);
        assert_eq!(c.descricao, "Condomínio Exemplo · Boleto de dezembro");
        assert_eq!((c.valor_centavos, c.vencimento.as_deref(), c.tipo, c.origem), (Some(128_490), Some("2026-12-05"), "boleto", "posta"));
        let r1 = sink.enviar(&c).unwrap();
        let r2 = sink.enviar(&c).unwrap();
        assert_eq!(r1, r2);
        assert!(r1.starts_with("sim-"));
        assert_eq!(sink.enviadas.lock().unwrap().len(), 1, "reenvio não duplica");
        // Outra conta de e-mail, mesmo código: outro lançamento.
        assert_ne!(CashBill::from_bill(&bill("b", "341910")).chave, c.chave);
        assert!(sink.simulado());
    }

    #[test]
    fn sem_beneficiario_usa_o_remetente() {
        let mut b = bill("a", "1");
        b.payee = None;
        assert!(CashBill::from_bill(&b).descricao.starts_with("Administradora Exemplo · "));
    }
}
