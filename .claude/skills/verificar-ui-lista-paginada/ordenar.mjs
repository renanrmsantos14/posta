import { chromium } from "/opt/node-tools/node_modules/playwright/index.mjs";
const OUT = "/tmp/ordenar-shots";
const fold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const subjKey = (s) => { let t = fold(s.trim()); while (/^(re|res|fwd|fw|enc|aw|tr|rv):\s*/.test(t)) t = t.replace(/^(re|res|fwd|fw|enc|aw|tr|rv):\s*/, ""); return t.split(/\s+/).filter(Boolean).join(" "); };
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(ok ? "PASS" : "FAIL", name, detail); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto("http://localhost:36480/");
await page.evaluate(() => localStorage.setItem("posta-mock-settings", JSON.stringify({ focusTabs: "0", group: "0" })));
await page.reload();
await page.waitForSelector(".list-spacer .row");
await page.waitForTimeout(1200);

const rows = () => page.$$eval(".list-spacer .row", (els) => els.map((e) => ({ id: +e.dataset.rid, from: e.querySelector(".from-name")?.textContent ?? "", subject: (e.querySelector(".subject")?.childNodes ? [...e.querySelector(".subject").childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("") : ""), date: e.querySelector(".date")?.textContent ?? "", dateTitle: e.querySelector(".date")?.getAttribute("title") ?? "", pinned: !!e.querySelector(".pin-mark"), top: e.offsetTop })).sort((a, b) => a.top - b.top));
const pick = async (label) => { await page.click(".sort-btn"); await page.waitForSelector(".ctx-menu"); await page.click(`.ctx-menu >> text="${label}"`); await page.waitForTimeout(700); };

const scanAll = async () => {
  await page.evaluate(() => { document.querySelector(".list").scrollTop = 0; });
  await page.waitForTimeout(300);
  const seq = []; let stale = 0;
  for (let i = 0; i < 500 && stale < 10; i++) {
    const n0 = seq.length;
    for (const x of await rows()) if (!seq.find((y) => y.id === x.id)) seq.push(x);
    stale = seq.length === n0 ? stale + 1 : 0;
    await page.evaluate(() => { const l = document.querySelector(".list"); l.scrollTop += 400; });
    await page.waitForTimeout(120);
  }
  return seq;
};
// Antes: padrão
const base = await rows();
const baseIds = base.map((r) => r.id);
const headersBase = await page.$$eval(".group-h", (e) => e.length);
check("padrão: cabeçalhos de data presentes", headersBase > 0, `${headersBase} cabeçalhos`);
await page.screenshot({ path: `${OUT}/01-padrao.png` });
await page.click(".sort-btn"); await page.waitForSelector(".ctx-menu");
await page.screenshot({ path: `${OUT}/02-menu.png`, clip: { x: 0, y: 0, width: 700, height: 420 } });
const items = await page.$$eval(".ctx-menu [role^=menuitem]", (e) => e.map((x) => [x.textContent, x.getAttribute("aria-checked")]));
check("menu: 4 chaves + 2 direções, marca em Data e Mais recentes", JSON.stringify(items) === JSON.stringify([["Data","true"],["Remetente","false"],["Assunto","false"],["Tamanho","false"],["Mais antigas primeiro","false"],["Mais recentes primeiro","true"]]), JSON.stringify(items));
await page.keyboard.press("Escape");
await page.waitForTimeout(200);

// 1. Remetente
await pick("Remetente");
let r = await rows();
const nonPinned = (l) => l.filter((x) => !x.pinned);
const keyOf = (x) => fold(x.from);
let ks = nonPinned(r).map(keyOf);
check("1. Remetente: ordem alfabética (A→Z)", ks.every((k, i) => i === 0 || ks[i - 1] <= k), ks.slice(0, 6).join(" | "));
check("1. Remetente: cabeçalhos de data somem", (await page.$$eval(".group-h", (e) => e.length)) === 0);
await page.screenshot({ path: `${OUT}/03-remetente-asc.png` });
await pick("Z → A");
r = await rows(); ks = nonPinned(r).map(keyOf);
check("1. Remetente: inverter inverte", ks.every((k, i) => i === 0 || ks[i - 1] >= k), ks.slice(0, 6).join(" | "));
check("botão mostra a ordem ativa", (await page.textContent(".sort-btn")).includes("Remetente"));

// 2. Tamanho desc
await pick("Tamanho");
r = await rows();
const bytes = (t) => { const m = t.match(/^([\d,.]+)\s*(B|KB|MB)$/); if (!m) return 0; return parseFloat(m[1].replace(",", ".")) * ({ B: 1, KB: 1024, MB: 1048576 }[m[2]]); };
const sz = nonPinned(r).map((x) => bytes(x.date));
check("2. Tamanho: maior primeiro e visível na linha", sz.every((v, i) => i === 0 || sz[i - 1] >= v) && sz[0] > 0, nonPinned(r).slice(0, 5).map((x) => x.date).join(" | "));
check("2. Tamanho: item sem tamanho aparece como — e vai ao fim", nonPinned(r).slice(-1)[0].date === "—" || sz.every((v) => v > 0), nonPinned(r).slice(-3).map((x) => x.date).join(" | "));
await page.screenshot({ path: `${OUT}/04-tamanho-desc.png` });

// 3. Assunto, 3 páginas
await page.evaluate(() => window.__mockMany(450));
await page.waitForTimeout(900);
await pick("Assunto");
const calls0 = await page.evaluate(() => ({ ...window.__mockCalls }));
const seq = await scanAll();
const calls1 = await page.evaluate(() => ({ ...window.__mockCalls }));
check("3. Assunto: 3 páginas ao todo (a 1ª + 2 por cursor, de 300)", calls1.listPage - calls0.listPage >= 2, `listPage +${calls1.listPage - calls0.listPage}`);
const ids = seq.map((x) => x.id);
check("3. Assunto: nenhuma linha repetida", new Set(ids).size === ids.length, `${ids.length} linhas`);
const sk = nonPinned(seq).map((x) => subjKey(x.subject));
check("3. Assunto: ordem por assunto sem Re:/Enc:", sk.every((k, i) => i === 0 || sk[i - 1] <= k), sk.slice(0, 3).join(" | "));
const truth = await page.evaluate(async () => { const { api } = await import("/src/api.ts"); const all = await api.list("inbox", 5000, 0, "subject:asc"); return all.map((m) => m.id); });
check("3. Assunto: nada faltando (igual à lista inteira de uma vez, mesma ordem)", JSON.stringify(ids) === JSON.stringify(truth), `${ids.length} de ${truth.length}; faltam ${truth.filter((i) => !ids.includes(i)).slice(0, 8)} em ${truth.map((i, k) => (ids.includes(i) ? -1 : k)).filter((k) => k >= 0).slice(0, 8)}`);
await page.evaluate(() => { document.querySelector(".list").scrollTop = 0; });
await page.screenshot({ path: `${OUT}/05-assunto.png` });

// 4. Persistência
await page.reload();
await page.waitForSelector(".list-spacer .row");
await page.waitForTimeout(1200);
check("4. Persistência: Assunto continua após recarregar", (await page.textContent(".sort-btn")).includes("Assunto"));

// borda: chegada por delta fora da ordem por data
await pick("Remetente"); await pick("Z → A");
const before = (await rows()).map((x) => x.id);
const arrived = await page.evaluate(() => window.__mockArrive(1));
await page.waitForTimeout(900);
console.log("arrived", arrived, "rows", (await rows()).length, (await rows()).slice(0, 3).map((x) => x.id + ":" + x.from));
r = await scanAll();
const idx = r.findIndex((x) => x.id === arrived[0]);
const ksa = nonPinned(r).map(keyOf);
check("borda: mensagem nova (IDLE) entra no lugar certo fora da data", idx >= 0 && ksa.every((k, i) => i === 0 || ksa[i - 1] >= k), `índice ${idx}, remetente ${ksa[idx]}`);

// 5. Voltar para Data
await pick("Data");
await pick("Mais recentes primeiro");
const hdr = await page.$$eval(".group-h", (e) => e.length);
check("5. Data: cabeçalhos de data voltam", hdr > 0, `${hdr}`);
check("5. Data: botão volta ao ícone sozinho (sem rótulo)", !(await page.textContent(".sort-btn")).trim());
await page.screenshot({ path: `${OUT}/06-data-de-volta.png` });
// busca mantém a ordem própria: botão some
await page.fill(".topbar input, input[type=search], input[placeholder*=usc]", "marina").catch(() => {});
await page.waitForTimeout(600);
check("busca: controle de ordem some", (await page.$(".sort-btn")) === null);
check("sem erros no console", errors.filter((e) => !/favicon|404/.test(e)).length === 0, errors.join(" || ").slice(0, 300));
console.log(JSON.stringify(results.filter((x) => !x.ok)));
await browser.close();
