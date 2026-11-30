# Uso: python3 scripts/mock-cotacao.py apps/client/src/mock-cotacao.json (o teste mock_cotacao do mail-core confere o corte).
# Gera a conversa fictícia de cotação do mock (corpos com a citação acumulada, como os clientes de email fazem).
import json, sys
from datetime import datetime, timedelta, timezone
F = ["Fernanda Lopes", "fernanda@aurora.exemplo.com.br"]
B = ["Equipe Betinhos", "contato@betinhos.com.br"]
SIG_F = "Fernanda Lopes\nCoordenação de Eventos · Aurora Eventos\n(11) 5555-0100"
SIG_B = "Equipe Betinhos\nCentral de reservas · (11) 5555-0199"
# Datas fixas (America/Sao_Paulo, UTC-3) para a citação bater com a data de cada mensagem no mock.
TZ = timezone(timedelta(hours=-3))
WD = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"]
MES = ["jan.", "fev.", "mar.", "abr.", "mai.", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."]
MESX = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
def when(style, d):
    if style == "outlook":  # como o Outlook escreve no cabeçalho "Enviado:"
        return f"{WD[d.weekday()]}, {d.day} de {MESX[d.month-1]} de {d.year} {d:%H:%M}"
    if style == "iphone":
        return f"{d.day} de {MES[d.month-1]} de {d.year}, à(s) {d:%H:%M}"
    return f"{WD[d.weekday()][:3]}., {d.day} de {MES[d.month-1]} de {d.year} às {d:%H:%M}"
msgs = [
 (F, "gmail", "Bom dia! Preciso de uma cotação de transporte para 12 executivos no dia 05/12: Guarulhos → hotel na Av. Paulista, chegada do voo às 08h40. Vocês têm van executiva?", SIG_F, datetime(2026,11,24,9,2)),
 (B, "outlook", "Bom dia, Fernanda! Temos, sim. Para 12 passageiros com bagagem indicamos duas vans executivas de 15 lugares.\nValor: R$ 1.380,00 o trecho, com motorista bilíngue.", SIG_B, datetime(2026,11,24,10,14)),
 (F, "gmail", "Ótimo. O retorno seria no dia 06/12, às 18h, do hotel para Guarulhos. Consegue me passar o valor de ida e volta?", SIG_F, datetime(2026,11,24,11,40)),
 (B, "outlook", "Ida e volta: R$ 2.640,00 (5% de desconto no pacote). Inclui placa de recepção no desembarque e água a bordo.", SIG_B, datetime(2026,11,24,15,2)),
 (F, "iphone", "Perfeito. Dois passageiros chegam num voo mais tarde, às 11h. Dá para incluir um sedan só para eles?", "Enviado do meu iPhone", datetime(2026,11,24,16,20)),
 (B, "outlook", "Incluímos um sedan executivo às 11h por R$ 320,00.\nTotal do pacote: R$ 2.960,00.", SIG_B, datetime(2026,11,24,17,5)),
 (F, "inline", None, SIG_F, datetime(2026,11,25,9,30)),
 (B, "outlook", "Nota emitida e enviada em anexo. Os motoristas entram em contato na véspera, com nome e placa. Obrigado pela confiança!", SIG_B, datetime(2026,11,25,14,48)),
]
out, prev = [], None
for i, (who, style, text, sig, at) in enumerate(msgs):
    at = at.replace(tzinfo=TZ)
    if style == "inline":
        body = (f"Respondo no meio.\n\nEm {when('gmail', prev['at'])}, {prev['from'][0]} <{prev['from'][1]}> escreveu:\n"
                "> Incluímos um sedan executivo às 11h por R$ 320,00.\nOk, pode incluir.\n> Total do pacote: R$ 2.960,00.\n"
                f"Aprovado. Pode emitir a nota em nome da Aurora Eventos.\n\n{sig}")
        fresh = None
    else:
        new = f"{text}\n\n{sig}"
        body, fresh = new, None
        if prev:
            if style == "outlook":
                body = (f"{new}\n\n________________________________\nDe: {prev['from'][0]} <{prev['from'][1]}>\nEnviado: {when('outlook', prev['at'])}\n"
                        f"Para: {who[0]} <{who[1]}>\nAssunto: RE: Cotação: transfer de 12 executivos em 05/12\n\n{prev['body_text']}")
            else:
                q = "\n".join(("> " + l).rstrip() for l in prev["body_text"].split("\n"))
                body = f"{new}\n\nEm {when(style, prev['at'])}, {prev['from'][0]} <{prev['from'][1]}> escreveu:\n\n{q}\n"
            fresh = new
    m = {"from": who, "mine": who is B, "date": int(at.timestamp()), "body_text": body, "fresh": fresh}
    out.append(m); prev = {**m, "at": at}
json.dump(out, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
print(len(out), max(len(m["body_text"]) for m in out))
