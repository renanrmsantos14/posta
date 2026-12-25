// Mede a interface do RenanMail no build de produção em modo mock (sem Tauri), com a CPU desacelerada.
// Uso: pnpm -C apps/client build && node scripts/ui-bench.mjs apps/client/dist [execuções=9] [desaceleração=4]
// Precisa de playwright-core e de um Chromium: procura em ~/.npm/_npx e ~/.cache/ms-playwright, ou use PLAYWRIGHT_CORE e CHROME.
// Sai com a mediana de cada medida em JSON; termina com erro se o clique com o painel de leitura desligado não abrir a mensagem.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const newest = (dir, pick) => fs.existsSync(dir) ? fs.readdirSync(dir).map((d) => path.join(dir, pick(d))).filter((p) => fs.existsSync(p)).sort().pop() : undefined;
const core = process.env.PLAYWRIGHT_CORE ?? newest(path.join(os.homedir(), ".npm/_npx"), (d) => `${d}/node_modules/playwright-core`);
const chrome = process.env.CHROME ?? newest(path.join(os.homedir(), ".cache/ms-playwright"), (d) => `${d}/chrome-linux/chrome`);
if (!core || !chrome) { console.error("faltou playwright-core ou Chromium: informe PLAYWRIGHT_CORE e CHROME"); process.exit(2); }
const { chromium } = require(core);
const dist = path.resolve(process.argv[2]);
const RUNS = +process.argv[3] || 9;
const RATE = +process.argv[4] || 4;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".json": "application/json" };
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--disable-gpu-vsync"] });
const serve = (page, onJs) => page.route("http://localhost/**", (route) => {
  const u = new URL(route.request().url());
  const f = path.join(dist, u.pathname === "/" ? "index.html" : u.pathname);
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
  const body = fs.readFileSync(f);
  if (f.endsWith(".js")) onJs?.(body.length);
  route.fulfill({ status: 200, body, contentType: MIME[path.extname(f)] ?? "application/octet-stream" });
});
const out = {};
const push = (k, v) => { (out[k] ??= []).push(v); if (process.env.DEBUG) console.error(k, v); };

for (let run = 0; run < RUNS; run++) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(20000); page.on("pageerror", (e) => console.error("pageerror", e.message));
  let jsBytes = 0, reqs = 0;
  await serve(page, (bytes) => { if (!page.__booted) { jsBytes += bytes; reqs++; } });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: RATE });
  await page.addInitScript(() => {
    window.__marks = {};
    const mo = new MutationObserver(() => {
      if (!window.__marks.row && document.querySelector(".row")) {
        window.__marks.row = performance.now();
        requestAnimationFrame(() => { const ch = new MessageChannel(); ch.port1.onmessage = () => (window.__marks.rowPaint = performance.now()); ch.port2.postMessage(0); });
        mo.disconnect();
      }
    });
    mo.observe(document, { childList: true, subtree: true });
    // Mede do disparo da ação até o primeiro quadro pintado depois de a condição valer.
    window.__measure = (act, done) => new Promise((res) => {
      let t0 = 0, fin = false;
      const check = () => {
        if (fin || !done()) return;
        fin = true; mo2.disconnect();
        requestAnimationFrame(() => { const ch = new MessageChannel(); ch.port1.onmessage = () => res(performance.now() - t0); ch.port2.postMessage(0); });
      };
      const mo2 = new MutationObserver(check);
      mo2.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      setTimeout(() => { if (!fin) { fin = true; mo2.disconnect(); res(NaN); } }, 8000);
      t0 = performance.now(); act(); check();
    });
  });
  await page.goto("http://localhost/");
  await page.waitForFunction(() => window.__marks.rowPaint);
  page.__booted = true;
  const marks = await page.evaluate(() => ({ ...window.__marks, fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime }));
  push("boot: até a 1ª linha da lista pintada (ms)", marks.rowPaint);
  push("boot: JS inicial (kB)", jsBytes / 1000);
  push("boot: arquivos JS", reqs);
  await page.waitForTimeout(1500);

  // Abrir e-mail (3 mensagens diferentes; a mediana de cada execução)
  const opens = [];
  for (const i of [2, 4, 1]) {
    opens.push(await page.evaluate((i) => window.__measure(
      () => { window.__h = document.querySelector(".reader h1, h1")?.textContent; document.querySelectorAll(".row")[i].click(); },
      () => { const h = [...document.querySelectorAll("h1")].map((x) => x.textContent).join("|"); return h && h !== window.__h0 && (window.__h0 = h, true); },
    ), i));
    await page.waitForTimeout(400);
  }
  push("abrir e-mail (ms)", med(opens));

  // Trocar de pasta: Enviados e volta
  const folder = async (label) => page.evaluate((label) => window.__measure(
    () => [...document.querySelectorAll(".nav-item")].find((b) => b.title === label).click(),
    () => document.querySelector(".list-title")?.textContent.includes(label) && !!document.querySelector(".row"),
  ), label);
  const f1 = await folder("Enviados"); await page.waitForTimeout(900);
  const f2 = await folder("Caixa de entrada"); await page.waitForTimeout(900);
  push("trocar de pasta (ms)", (f1 + f2) / 2);

  // Busca: digitar uma letra
  const typed = [];
  for (const q of ["o", "or", "orc"]) {
    typed.push(await page.evaluate((q) => window.__measure(
      () => { const el = document.querySelector('input[type="search"]'); window.__hh = document.querySelector(".list-spacer")?.style.height; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, q); el.dispatchEvent(new Event("input", { bubbles: true })); },
      () => document.querySelector('input[type="search"]').value === q && (document.querySelector(".list-spacer")?.style.height !== window.__hh || !document.querySelector(".list-spacer")),
    ), q));
    await page.waitForTimeout(250);
  }
  push("busca por tecla (ms)", med(typed));
  await page.evaluate(() => { const el = document.querySelector('input[type="search"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ""); el.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForTimeout(300);

  // Abrir Configurações e voltar; abrir o Escrever
  push("abrir Configurações (ms)", await page.evaluate(() => window.__measure(
    () => document.querySelector('button[aria-label="Configurações"]').click(), () => !!document.querySelector(".settings-page"))));
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector(".settings-back").click());
  await page.waitForTimeout(300);
  push("abrir Escrever (ms)", await page.evaluate(() => window.__measure(
    () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true })) && document.dispatchEvent(new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true })),
    () => !!document.querySelector(".composer"))).catch(() => NaN));
  await page.waitForTimeout(300);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // Rolagem com 50 mil mensagens: tempo por quadro
  await page.evaluate(() => window.__mockMany(50000));
  await page.waitForTimeout(1500);
  const frames = await page.evaluate(() => new Promise((res) => {
    const el = document.querySelector(".list"); const ts = []; let n = 0; let last = performance.now();
    const step = () => { const now = performance.now(); ts.push(now - last); last = now; el.scrollTop += 700; if (++n < 90) requestAnimationFrame(step); else res(ts.slice(1)); };
    requestAnimationFrame(step);
  }));
  push("rolagem 50 mil: quadro médio (ms)", frames.reduce((a, b) => a + b, 0) / frames.length);
  push("rolagem 50 mil: pior quadro p95 (ms)", [...frames].sort((a, b) => a - b)[Math.floor(frames.length * 0.95)]);
  await ctx.close();
}

// E-mails pesados (HTML de 160 mil caracteres e imagem `data:` de ~1,5 MB), entregues ao mock por `__postaCorpus`.
// Mede do clique até o corpo pintado, com o cache do leitor frio; depois, a memória retida após abrir 10 deles.
const heavyHtml = () => {
  const p = "<p>Segue o andamento das entregas e das pendências, com os responsáveis de cada item e o prazo combinado. </p>";
  let html = "<div style='font-family:Arial'>";
  for (let i = 1; html.length < 160_000; i++) html += `<p><b>Atualização ${i}</b></p>${p.repeat(6)}`;
  return `${html}</div>`;
};
const imageHtml = () => {
  // PNG de ruído (não comprime): 700×550 RGB ≈ 1,16 MB, ou ~1,5 MB em base64.
  const w = 700, h = 550, raw = randomBytes((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), data.length + 8);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const png = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  return `<div style="font-family:Arial"><p>Arte final da campanha.</p><img src="data:image/png;base64,${png.toString("base64")}" width="700"><p>Fim.</p></div>`;
};
const heavy = (id, html) => ({ id, uid: id, account: "renan@imap.exemplo.com", from_name: "Teste", from_addr: "teste@exemplo.com", reply_addr: "teste@exemplo.com",
  subject: `Pesado ${id}`, date: Math.floor(Date.now() / 1000) - (id - 9000), snippet: "x", body_text: "x", body_html: html, seen: true, flagged: false,
  attachments: [], to_addrs: "renan@exemplo.com", cc_addrs: "", role: "inbox", thread_id: 0 });

async function heavyPage(corpus) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await ctx.addInitScript((c) => { if (window === window.top) window.__postaCorpus = c; }, corpus);
  const page = await ctx.newPage(); page.setDefaultTimeout(30000); page.on("pageerror", (e) => console.error("pageerror", e.message));
  await serve(page);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: RATE });
  await page.goto("http://localhost/");
  await page.waitForSelector(".row");
  await page.waitForTimeout(1500);
  return { ctx, page, cdp };
}
/** Do clique na linha até o primeiro quadro depois de o corpo estar no iframe e a altura ajustada. */
const openHeavy = async (page, id) => {
  await page.locator(`.row[data-rid="${id}"]`).scrollIntoViewIfNeeded();
  return page.evaluate((id) => new Promise((res) => {
    const row = document.querySelector(`.row[data-rid="${id}"]`), old = document.querySelector("iframe.html-body")?.contentDocument;
    const t0 = performance.now();
    row.click();
    const tick = () => {
      const f = document.querySelector("iframe.html-body"), d = f?.contentDocument;
      if (d && d !== old && d.querySelector("p") && f.style.height !== "120px" && document.querySelector("article h1")?.textContent.includes(`Pesado ${id}`)) {
        const ch = new MessageChannel(); ch.port1.onmessage = () => res(performance.now() - t0);
        return requestAnimationFrame(() => ch.port2.postMessage(0));
      }
      if (performance.now() - t0 > 20000) return res(NaN);
      requestAnimationFrame(tick);
    };
    tick();
  }), id);
};
const LONG = heavyHtml(), IMAGE = imageHtml();
for (let run = 0; run < RUNS; run++) {
  const { ctx, page } = await heavyPage([heavy(9000, LONG), heavy(9001, IMAGE)]);
  push("abrir e-mail: HTML de 160 mil (ms)", await openHeavy(page, 9000));
  await page.waitForTimeout(800);
  push("abrir e-mail: imagem data: de 1,5 MB (ms)", await openHeavy(page, 9001));
  await ctx.close();
}
{
  // 10 mensagens pesadas diferentes (o comentário muda a chave do cache), e uma leve por último para soltar o iframe pesado.
  const corpus = Array.from({ length: 10 }, (_, i) => heavy(9000 + i, imageHtml().replace("<p>Fim.</p>", `<p>Fim ${i}.</p>`)));
  corpus.push(heavy(9010, "<p>leve</p>"));
  const { ctx, page, cdp } = await heavyPage(corpus);
  const heap = async () => { for (let i = 0; i < 3; i++) await cdp.send("HeapProfiler.collectGarbage"); return (await cdp.send("Runtime.getHeapUsage")).usedSize / 1e6; };
  await openHeavy(page, 9010);
  const before = await heap();
  for (let i = 0; i < 10; i++) { await openHeavy(page, 9000 + i); await page.waitForTimeout(150); }
  await openHeavy(page, 9010);
  await page.waitForTimeout(500);
  push("memória retida após 10 e-mails de 1,5 MB (MB)", (await heap()) - before);
  await ctx.close();
}

// Painel de leitura desligado: o clique abre a mensagem ocupando a janela (a seleção e a tela cheia entram juntas).
const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
await ctx.addInitScript(() => localStorage.setItem("posta-mock-settings", JSON.stringify({ pane: "off" })));
const page = await ctx.newPage();
await serve(page);
await page.goto("http://localhost/");
await page.waitForSelector(".row");
await page.locator(".row").nth(2).click();
await page.waitForTimeout(700);
const alone = await page.evaluate(() => document.querySelector(".app").dataset.full === "true" && getComputedStyle(document.querySelector(".reader")).display !== "none");
await browser.close();
if (!alone) { console.error("painel de leitura desligado: o clique não abriu a mensagem em tela cheia"); process.exitCode = 1; }
const res = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, +med(v.filter((x) => !Number.isNaN(x))).toFixed(1)]));
console.log(JSON.stringify(res, null, 1));
