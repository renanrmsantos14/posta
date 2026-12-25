// Conteúdo de exemplo dos anexos no modo navegador (mock): o que a pré-visualização mostra sem servidor.
// Só o app em modo mock usa este arquivo; no Tauri o conteúdo vem do IMAP (`read_attachment`).
const enc = new TextEncoder();

/** PDF mínimo válido, uma página por título (ASCII: os offsets do xref contam bytes, não letras). */
export function mockPdf(titles: string[]): Uint8Array {
  const objs: string[] = [];
  const n = titles.length;
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(`<< /Type /Pages /Kids [${titles.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${n} >>`);
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  titles.forEach((t, i) => {
    const text = t.replace(/[()\\]/g, "");
    const stream = `0.93 0.95 0.98 rg 0 0 595 842 re f 0.1 0.2 0.45 rg 40 740 515 6 re f BT /F1 28 Tf 0.1 0.1 0.15 rg 40 770 Td (${text}) Tj ET BT /F1 14 Tf 0.3 0.3 0.35 rg 40 700 Td (Pagina ${i + 1} de ${n} - exemplo do RenanMail) Tj ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return enc.encode(out);
}

/** PNG desenhado num canvas (só existe no navegador). */
async function mockPng(label: string): Promise<Uint8Array> {
  const c = document.createElement("canvas");
  c.width = 960;
  c.height = 600;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 960, 600);
  grad.addColorStop(0, "#3b6ea5");
  grad.addColorStop(1, "#e9a23b");
  g.fillStyle = grad;
  g.fillRect(0, 0, 960, 600);
  g.fillStyle = "rgba(255,255,255,0.85)";
  g.fillRect(80, 360, 800, 140);
  g.fillStyle = "#1c2733";
  g.font = "600 44px sans-serif";
  g.fillText(label.slice(0, 28), 110, 445);
  const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

/** Bytes do anexo de exemplo conforme o nome: "corrompido" gera lixo, "malicioso" um HTML com script. */
export async function mockAttachmentBytes(name: string, mime: string): Promise<Uint8Array> {
  const low = name.toLowerCase();
  if (low.includes("corrompido")) return enc.encode("isto não é um arquivo válido \u0000\u0001\u0002");
  if (low.endsWith(".pdf")) return mockPdf(["Planta da sala de reuniao", "Cortes e elevacoes", "Orcamento", "Cronograma"]);
  if (low.endsWith(".html") || low.endsWith(".htm")) {
    return enc.encode(`<h1>Fatura</h1><script>document.title="EXECUTOU";window.__pwned=true;alert("xss")</script><img src=x onerror="window.__pwned=true">`);
  }
  if (low.endsWith(".svg")) return enc.encode(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><script>window.__pwned=true</script><rect width="320" height="200" fill="#3b6ea5"/><circle cx="160" cy="100" r="60" fill="#e9a23b"/></svg>`);
  if (low.endsWith(".csv")) return enc.encode("item;quantidade;valor\ncadeira;12;480,00\nmesa;2;1.900,00\nprojetor;1;3.250,00\n");
  if (low.endsWith(".json")) return enc.encode(JSON.stringify({ obra: "Sala de reunião", fase: 3, itens: ["piso", "forro", "iluminação"] }, null, 2));
  if (low.endsWith(".txt") || low.endsWith(".log")) return enc.encode("Resumo da reunião\n\n1. Aprovar a planta v3\n2. Fechar o orçamento até sexta\n3. Marcar a vistoria\n");
  if (mime.startsWith("image/") || /\.(png|jpe?g|gif|webp)$/.test(low)) return mockPng(name);
  return enc.encode(`PK conteúdo de exemplo de ${name}`);
}
