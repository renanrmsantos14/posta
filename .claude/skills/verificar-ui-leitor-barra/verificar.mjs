// Verifica no mock (Vite em PORT, padrão 36480) o ajuste e o zoom do corpo HTML no leitor e as preferências da barra de ações do cabeçalho do leitor.
import { createRequire } from "node:module";
const need = (k) => { if (!process.env[k]) { console.error(`Defina ${k}`); process.exit(2); } return process.env[k]; };
const { chromium } = createRequire(import.meta.url)(need("PLAYWRIGHT"));
const URL = `http://localhost:${process.env.PORT ?? 36480}/`;
const OUT = process.env.OUT ?? "/home/renan/.t3/userdata/attachments";
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FALHA"} ${msg}`); if (!ok) fails++; };

const browser = await chromium.launch({ executablePath: process.env.EXE });
const page = await browser.newPage({ viewport: { width: 1920, height: 1000 } });
const logs = [];
page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !m.text().includes("about:srcdoc")) logs.push(m.text()); });
await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(1500);

const openSample = async () => {
  await page.getByRole("tab", { name: /Outros/ }).click();
  await page.getByText("Novidades da semana: rotas").first().click();
  await page.waitForTimeout(700);
};
const frame = () => page.evaluate(() => {
  const f = document.querySelector("iframe.html-body"); const d = f.contentDocument.documentElement;
  return { w: f.clientWidth, zoom: Number(d.style.zoom), ox: d.style.overflowX, over: d.scrollWidth > d.clientWidth + 1 };
});

await openSample();
let s = await frame();
check(s.zoom === 1 && !s.over, `painel largo: zoom 1, sem rolagem lateral (${JSON.stringify(s)})`);
await page.setViewportSize({ width: 1100, height: 900 }); await page.waitForTimeout(600);
s = await frame();
check(s.zoom < 1 && !s.over && s.ox === "hidden", `painel estreito: tabela de 680 px encolhe para caber (${JSON.stringify(s)})`);
await page.screenshot({ path: `${OUT}/posta-leitor-ajuste.png` });
const fit = s.zoom;
await page.getByRole("button", { name: "Aumentar zoom" }).click(); await page.getByRole("button", { name: "Aumentar zoom" }).click(); await page.waitForTimeout(400);
s = await frame();
const pct = await page.locator(".zoom-pct").textContent();
check(pct === "125%" && Math.abs(s.zoom - fit * 1.25) < 0.01 && s.ox === "auto", `+ + → 125%, zoom = ajuste × 1,25 com rolagem lateral (${pct}, ${JSON.stringify(s)})`);
await page.reload(); await page.waitForTimeout(1200); await openSample();
check(await page.locator(".zoom-pct").textContent() === "125%", "zoom persiste após recarregar (posta.readerZoom)");
await page.locator("iframe.html-body").click({ position: { x: 20, y: 20 } });
await page.keyboard.press("Control+0"); await page.waitForTimeout(300);
check(await page.locator(".zoom-pct").textContent() === "100%", "Ctrl+0 dentro do e-mail volta a 100%");
await page.mouse.move(500, 500);
const box = await page.locator("iframe.html-body").boundingBox();
await page.mouse.move(box.x + 50, box.y + 50); await page.keyboard.down("Control"); await page.mouse.wheel(0, -100); await page.keyboard.up("Control"); await page.waitForTimeout(300);
check(await page.locator(".zoom-pct").textContent() === "110%", "Ctrl+roda para cima no e-mail aumenta um passo");
await page.locator(".zoom-pct").click(); await page.waitForTimeout(200);

// Barra do cabeçalho do leitor
await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(300);
// Só conta como "na barra" o botão visível e inteiro dentro dela; o resto tem de estar no "Mais".
const bar = () => page.evaluate(() => {
  const h = document.querySelector(".reader-head .cmdbar"); const edge = h.getBoundingClientRect().right;
  const seen = [...h.querySelectorAll(".cmd")].filter((b) => getComputedStyle(b).visibility === "visible" && b.getBoundingClientRect().right <= edge + 0.5);
  return { size: h.dataset.size, h: Math.round(seen[0].getBoundingClientRect().height), headH: Math.round(h.parentElement.getBoundingClientRect().height),
    visibleLabels: seen.filter((b) => b.querySelector(".cmd-label")).length, ids: seen.map((b) => b.getAttribute("aria-label")),
    untitled: seen.filter((b) => !b.title).length, strip: !!document.querySelector(".cmdbar-host") };
});
const inMore = async () => {
  await page.locator(".cmd-more").click(); await page.waitForTimeout(200);
  const t = await page.locator(".ctx-menu .ctx-label").allTextContents();
  await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  return t;
};
const before = await bar();
check(before.size === "m" && before.h === 32 && before.headH === 52, `padrão Média: botões de 32 px num cabeçalho de 52 px (${JSON.stringify({ size: before.size, h: before.h, head: before.headH })})`);
check(!before.strip && before.visibleLabels === 0 && before.untitled === 0, `barra só de ícones no cabeçalho do leitor, cada um com title; a faixa de comandos não existe (${before.visibleLabels} rótulos)`);
check(before.ids.join() === "Novo email,Arquivar,Excluir,Adiar,Responder,Responder a todos,Encaminhar,Sinalizar,Fixar,Mover,Mais ações", `ordem da barra a 1440 px (${before.ids.join(", ")})`);
const extras = await inMore();
check(["Marcar não lida", "Categorias", "Imprimir", "Salvar .eml", "Abrir em nova janela", "Relatar phishing"].every((t) => extras.includes(t)), `"Mais" traz os comandos sem lugar na barra (${extras.join(", ")})`);
await page.getByRole("button", { name: /Configura/ }).first().click(); await page.waitForTimeout(400);
await page.getByText("Aparência").first().click(); await page.waitForTimeout(300);
await page.getByRole("radiogroup", { name: "Tamanho da barra de ferramentas" }).getByRole("radio", { name: "Grande" }).click();
await page.locator(".tool-pick", { hasText: "Encaminhar" }).locator("input").uncheck(); await page.waitForTimeout(300);
await page.locator(".tool-picks").scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/posta-barra-config.png` });
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
let after = await bar();
check(after.size === "l" && after.h === 40 && after.headH === 52, `Grande: botões de 40 px, cabeçalho continua com 52 px (${after.h}, ${after.headH})`);
check(!after.ids.includes("Encaminhar") && !(await inMore()).includes("Encaminhar"), "Encaminhar desmarcado some da barra e do \"Mais\"");
await page.reload(); await page.waitForTimeout(1200);
after = await bar();
check(after.size === "l" && !after.ids.includes("Encaminhar"), "preferências da barra persistem após recarregar");
await page.screenshot({ path: `${OUT}/posta-barra-grande.png` });

// Janela estreita: o que não cabe sai da barra pelo fim e aparece no "Mais"; nada fica cortado nem some.
const all = ["Novo email", "Arquivar", "Excluir", "Adiar", "Responder", "Responder a todos", "Sinalizar", "Fixar", "Mover"];
const narrow = async (label) => {
  for (const w of [1280, 1024, 900, 760]) {
    await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(300);
    const s = await bar(); const more = await inMore();
    const out = all.filter((n) => !s.ids.includes(n));
    check(s.ids.at(-1) === "Mais ações" && out.every((n) => more.includes(n)) && s.ids.slice(0, -1).every((n, i) => n === all[i]),
      `${label} a ${w} px: ${s.ids.length - 1} na barra, ${out.length} no "Mais" (${out.join(", ") || "nenhum"}), na ordem`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} a ${w} px: sem rolagem horizontal da página`);
  }
};
await narrow("só ícones");
check((await bar()).ids.length < all.length + 1, "a 760 px alguma ação foi para o \"Mais\"");
await page.screenshot({ path: `${OUT}/posta-barra-estreita.png` });
await page.setViewportSize({ width: 1440, height: 900 });
await page.getByRole("button", { name: /Configura/ }).first().click(); await page.waitForTimeout(400);
await page.getByText("Aparência").first().click(); await page.waitForTimeout(300);
await page.getByRole("radiogroup", { name: "Rótulos da barra" }).getByRole("radio", { name: "Com rótulos" }).click();
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
after = await bar();
check(after.visibleLabels === after.ids.length - 1 && after.visibleLabels > 0, `Com rótulos: todo botão da barra mostra o nome (${after.visibleLabels})`);
await narrow("com rótulos");
await page.screenshot({ path: `${OUT}/posta-barra-rotulos.png` });

check(logs.length === 0, `console sem erro nem aviso${logs.length ? ": " + logs.slice(0, 3).join(" | ") : ""}`);
await browser.close();
console.log(fails ? `${fails} falha(s)` : "tudo ok");
process.exit(fails ? 1 : 0);
