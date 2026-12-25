// Galeria do leitor: abre cada e-mail do corpus em modo mock (claro, escuro e celular), fotografa e mede.
// Uso (com o `pnpm dev` no ar): node scripts/galeria-email.mjs [--json corpus.json] [--out pasta] [--so 07,18] [--url http://localhost:36480]
// Sem --json, o corpus vem do parser real: cargo run -p mail-core --example corpus_json.
// Precisa de playwright-core e de um Chromium, como o ui-bench: procura em ~/.npm/_npx, ~/.cache/ms-playwright e
// /opt/node-tools; ou use PLAYWRIGHT_CORE e CHROME.
// Sai em <out>: prints/<nome>-<modo>.png (e -fim.png quando o leitor rola), folhas/<modo>-N.png e medidas.json.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const newest = (dir, pick) => fs.existsSync(dir) ? fs.readdirSync(dir).map((d) => path.join(dir, pick(d))).filter((p) => fs.existsSync(p)).sort().pop() : undefined;
const core = process.env.PLAYWRIGHT_CORE ?? newest(path.join(os.homedir(), ".npm/_npx"), (d) => `${d}/node_modules/playwright-core`)
  ?? ["/opt/node-tools/node_modules/playwright-core"].find((p) => fs.existsSync(p));
if (!core) { console.error("faltou playwright-core: informe PLAYWRIGHT_CORE"); process.exit(2); }
const { chromium } = require(core);
const chrome = process.env.CHROME ?? newest(path.join(os.homedir(), ".cache/ms-playwright"), (d) => `${d}/chrome-linux/chrome`) ?? chromium.executablePath();
if (!fs.existsSync(chrome)) { console.error("faltou o Chromium: informe CHROME"); process.exit(2); }

const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const k = process.argv[i].replace(/^--/, "");
  if (!["json", "out", "so", "url"].includes(k) || process.argv[i + 1] === undefined) { console.error(`opção inválida: ${process.argv[i]}`); process.exit(2); }
  args[k] = process.argv[i + 1];
}
const url = args.url ?? "http://localhost:36480/";
const out = path.resolve(args.out ?? path.join(root, ".verificacao/galeria-email"));
const json = args.json ? fs.readFileSync(args.json, "utf8")
  : execFileSync("cargo", ["run", "-q", "-p", "mail-core", "--ignore-rust-version", "--example", "corpus_json"], { cwd: root, encoding: "utf8", maxBuffer: 256 << 20 });
const all = JSON.parse(json);
const only = args.so?.split(",").map((s) => s.trim()).filter(Boolean);
const data = only ? all.filter((m) => only.some((p) => m.name.startsWith(p))) : all;
if (!data.length) { console.error("nenhum item do corpus para abrir"); process.exit(2); }

const now = Math.floor(Date.now() / 1000);
const corpus = data.map(({ name, parsed, raw_bytes, ...d }, i) => ({ ...d, id: 5000 + i, uid: 5000 + i, account: "renan@imap.exemplo.com", date: now - 60 - i, role: "inbox", thread_id: 0 }));
const desktop = { viewport: { width: 1280, height: 800 } };
const modes = {
  claro: { ...desktop, colorScheme: "light" },
  escuro: { ...desktop, colorScheme: "dark" },
  celular: { viewport: { width: 390, height: 844 }, colorScheme: "light", isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
};

for (const d of ["prints", "folhas"]) fs.mkdirSync(path.join(out, d), { recursive: true });
const browser = await chromium.launch({ executablePath: chrome });
const results = {};
const panes = {};
let failed = 0;

for (const [mode, opts] of Object.entries(modes)) {
  for (let i = 0; i < data.length; i++) {
    const { name } = data[i], id = 5000 + i;
    const r = ((results[name] ??= {})[mode] = {});
    const ctx = await browser.newContext(opts);
    await ctx.addInitScript((c) => { if (window === window.top) window.__postaCorpus = c; }, corpus);
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    const logs = [];
    page.on("console", (m) => { if (["error", "warning"].includes(m.type())) logs.push(`${m.type()}: ${m.text().slice(0, 220)}`); });
    page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
    const shot = (suffix = "") => page.screenshot({ path: path.join(out, "prints", `${name}-${mode}${suffix}.png`) });
    try {
      await page.goto(url);
      await page.locator(".row").first().waitFor();
      await page.waitForTimeout(700);
      const row = page.locator(`.row[data-rid="${id}"]`);
      // A lista é virtualizada: rola até a linha existir e leva-a ao centro na hora (achada na borda da janela, ela some de
      // novo quando chega mensagem nova). Só depois de varrer Foco sem achar é que vale procurar em Outros: com a linha de
      // 92 px o corpus não cabe inteiro na primeira janela.
      const center = () => row.evaluate((e) => (e.scrollIntoView({ block: "center" }), true), null, { timeout: 1000 }).catch(() => false);
      const seek = async () => {
        await page.locator(".list").evaluate((l) => { l.scrollTop = 0; });
        for (let n = 0; n < 60; n++) {
          await page.waitForTimeout(60);
          if ((await row.count()) && (await center())) return true;
          await page.locator(".list").evaluate((l) => { l.scrollTop += 300; });
        }
        return false;
      };
      if (!(await seek())) { await page.getByRole("tab", { name: /Outros/ }).click(); await page.waitForTimeout(900); await seek(); }
      await page.waitForTimeout(300);
      await row.scrollIntoViewIfNeeded();
      logs.length = 0;
      r.cliqueAoCorpoMs = await page.evaluate((id) => new Promise((res) => {
        const t0 = performance.now();
        document.querySelector(`.row[data-rid="${id}"]`).click();
        const tick = () => {
          const a = document.querySelector("article.message");
          const f = a?.querySelector("iframe.html-body");
          const ok = a && (f ? f.contentDocument?.readyState === "complete" && f.contentDocument.body?.childNodes.length && f.style.height !== "120px" : a.querySelector(".body, .bubbles, iframe"));
          if (ok) return requestAnimationFrame(() => setTimeout(() => res(Math.round(performance.now() - t0)), 0));
          if (performance.now() - t0 > 8000) return res(null);
          requestAnimationFrame(tick);
        };
        tick();
      }), id);
      await page.waitForTimeout(900);
      Object.assign(r, await page.evaluate(() => {
        const a = document.querySelector("article.message");
        const f = a?.querySelector("iframe.html-body");
        if (!f) return { tipo: a ? "texto" : "vazio", texto: (a?.querySelector(".body")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 160) };
        const d = f.contentDocument, e = d.documentElement, s = d.scrollingElement;
        const sc = a.parentElement;
        return {
          tipo: "html", noTema: f.classList.contains("is-themed"),
          alturaIframe: f.clientHeight, alturaConteudo: Math.round(e.getBoundingClientRect().height), larguraIframe: f.clientWidth,
          zoom: +(+e.style.zoom || 1).toFixed(3),
          rolagemInternaV: s.scrollHeight > s.clientHeight + 1, rolagemInternaH: s.scrollWidth > s.clientWidth + 1,
          paginaRolaNaLateral: document.documentElement.scrollWidth > innerWidth || sc.scrollWidth > sc.clientWidth + 1,
          texto: d.body.innerText.replace(/\s+/g, " ").trim().slice(0, 160),
        };
      }));
      await shot();
      const box = mode === "celular" ? undefined : await page.locator("article.message").evaluate((a) => {
        const r = a.parentElement.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, innerHeight - r.y) };
      });
      (panes[mode] ??= []).push({ name, png: await page.screenshot(box ? { clip: box } : {}) });
      const scrolled = await page.locator("article.message").evaluate((a) => {
        const sc = a.parentElement;
        if (sc.scrollHeight <= sc.clientHeight + 40) return false;
        sc.scrollTop = sc.scrollHeight;
        return true;
      });
      if (scrolled) { await page.waitForTimeout(400); await shot("-fim"); }
    } catch (e) {
      failed++;
      r.erro = e.message.slice(0, 300);
      await shot("-ERRO").catch(() => {});
    }
    r.errosDeConsole = logs;
    await ctx.close();
  }
  console.log(mode, "ok");
}

// Folhas de contato: 6 itens por folha, 3 colunas.
const sheet = await browser.newPage();
for (const [mode, list] of Object.entries(panes)) {
  const w = mode === "celular" ? 390 : 640;
  for (let k = 0; k * 6 < list.length; k++) {
    const cells = list.slice(k * 6, k * 6 + 6).map((p) => `<figure><figcaption>${p.name} · ${mode}</figcaption><img src="data:image/png;base64,${p.png.toString("base64")}"></figure>`).join("");
    await sheet.setViewportSize({ width: 3 * w + 40, height: 600 });
    await sheet.setContent(`<style>body{margin:0;padding:10px;background:#d0208a;display:grid;grid-template-columns:repeat(3,${w}px);gap:10px;align-items:start;font:bold 18px sans-serif}figure{margin:0;background:#fff}figcaption{padding:6px 8px;background:#111;color:#fff}img{width:${w}px;display:block}</style>${cells}`);
    await sheet.screenshot({ path: path.join(out, "folhas", `${mode}-${k + 1}.png`), fullPage: true });
  }
}
await browser.close();
fs.writeFileSync(path.join(out, "medidas.json"), JSON.stringify(results, null, 1));
console.log(`${data.length} itens em ${out}${failed ? ` (${failed} aberturas com erro)` : ""}`);
if (failed) process.exitCode = 1;
