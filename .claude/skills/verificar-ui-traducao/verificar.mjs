// Verifica no mock (Vite em PORT, padrão 36480) o "Traduzir" do leitor com o motor real (bergamot WASM) no Chromium.
// Os pacotes vêm de MODELS (pasta com <par>/<arquivo>.gz já baixados) por interceptação; sem MODELS, baixa da rede.
// Toda requisição para fora do localhost é registrada: só o bucket dos modelos pode aparecer, e só depois de "Baixar".
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
const URL = `http://localhost:${process.env.PORT ?? 36480}/`;
const OUT = process.env.OUT ?? "/tmp";
const MODELS = process.env.MODELS;
const BUCKET = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/";
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok   " : "FALHA"} ${msg}`); if (!ok) fails++; };

const local = new Map();
if (MODELS && existsSync(MODELS)) for (const pair of readdirSync(MODELS)) {
  if (existsSync(join(MODELS, pair)) && !pair.includes(".")) for (const f of readdirSync(join(MODELS, pair))) local.set(f, join(MODELS, pair, f));
}
let mode = "ok"; // ok | corrupt | cut
// Sem rede: todo host externo falha. Os arquivos do app (motor, WASM) seguem no localhost, como no app instalado são locais.
let offline = false;
const external = [];

const browser = await chromium.launch({ executablePath: process.env.EXE });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.route("**/*", async (route) => {
  const u = route.request().url();
  if (u.startsWith("http://localhost")) return route.continue();
  external.push(u);
  if (offline || !u.startsWith(BUCKET)) return route.abort("internetdisconnected");
  const file = local.get(u.split("/").pop());
  if (!file) return route.continue();
  let body = readFileSync(file);
  if (mode === "corrupt") { body = Buffer.from(body); body[body.length >> 1] ^= 0xff; }
  if (mode === "cut") return route.abort("connectionreset");
  return route.fulfill({ status: 200, body, headers: { "content-type": "application/octet-stream" } });
});
const page = await ctx.newPage();
const logs = [];
page.on("console", (m) => { if (m.type() === "error" && !/about:srcdoc|Content Security Policy|ERR_FAILED|ERR_CONNECTION|ERR_INTERNET|Failed to load resource/.test(m.text())) logs.push(m.text()); });
page.on("pageerror", (e) => logs.push(String(e)));

const bar = () => page.locator(".message .translate-bar").first();
const body = () => page.evaluate(() => document.querySelector("iframe.html-body")?.contentDocument?.body?.innerHTML ?? document.querySelector(".message .body")?.textContent ?? "");
async function open(subject) {
  for (const tab of [null, /Outros/, /Prioritári/]) {
    if (tab) { const t = page.getByRole("tab", { name: tab }); if (await t.count()) await t.first().click(); }
    const item = page.getByText(subject).first();
    if (await item.isVisible().catch(() => false)) { await item.click(); await page.waitForTimeout(500); return; }
  }
  throw new Error(`mensagem não encontrada: ${subject}`);
}
const shot = (name) => page.screenshot({ path: join(OUT, name) });
const EN = "Revised quote for the Lisbon conference";
const ES = "Reserva de traslados en Madrid";
const PT = "Planta e orçamento da sala de reunião";

await page.goto(URL);
await page.evaluate(() => { localStorage.clear(); indexedDB.deleteDatabase("posta-translate"); });
await page.reload();
await page.waitForTimeout(1200);

// Português: sem faixa.
await open(PT);
check((await page.locator(".message .translate-bar").count()) === 0, "mensagem em português não mostra Traduzir");

// Inglês, sem pacote: pede download com tamanho; recusar não baixa nada.
await open(EN);
check(/Mensagem em inglês/.test(await bar().innerText()), "inglês detectado: faixa 'Mensagem em inglês'");
await shot("traducao-antes.png");
check(external.length === 0, `abrir mensagem não usa a rede (${external.length} pedidos externos)`);
await page.getByRole("button", { name: "Traduzir para português" }).click();
await page.waitForTimeout(300);
const ask = await bar().innerText();
check(/Baixar pacote inglês → português, 25,9 MB\?/.test(ask), `pede consentimento com tamanho: "${ask.split("\n")[0]}"`);
await shot("traducao-download.png");
await page.getByRole("button", { name: "Agora não" }).click();
check(external.length === 0, "recusar não baixa nada");

// Download corrompido e interrompido: erro claro, nada instalado.
for (const [m, re] of [["corrupt", /corrompido/], ["cut", /Sem conexão|Failed|network/i]]) {
  mode = m;
  await page.getByRole("button", { name: "Traduzir para português" }).click();
  await page.getByRole("button", { name: "Baixar" }).click();
  await page.locator(".message .translate-bar[data-error]").waitFor({ timeout: 60000 });
  const t = await bar().innerText();
  check(re.test(t), `download ${m === "corrupt" ? "corrompido" : "interrompido"}: "${t.split("\n")[0]}"`);
  const n = await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open("posta-translate"); r.onsuccess = () => { const q = r.result.transaction("packs").objectStore("packs").count(); q.onsuccess = () => { ok(q.result); r.result.close(); }; }; }));
  check(n === 0, `nenhum pacote pela metade (${n})`);
  await open(PT); await open(EN);
}
mode = "ok";

// Aceitar: baixa com progresso e traduz ao terminar.
await page.getByRole("button", { name: "Traduzir para português" }).click();
await page.getByRole("button", { name: "Baixar" }).click();
let sawProgress = false;
for (let i = 0; i < 600 && !(await page.locator(".message .translate-bar[data-done]").count()); i++) {
  if (/Baixando pacote/.test(await bar().innerText().catch(() => ""))) sawProgress = true;
  if (await page.locator(".message .translate-bar[data-error]").count()) break;
  await page.waitForTimeout(100);
}
check(sawProgress, "mostrou progresso do download");
check((await page.locator(".message .translate-bar[data-done]").count()) === 1, `traduziu ao terminar: "${(await bar().innerText()).split("\n")[0]}"`);
let html = await body();
check(/cotação|orçamento/i.test(html) && !/Please find below/.test(html), "corpo em português");
check(/<a href="https:\/\/example.com\/quote\/482">/.test(html), "link preservado (mesmo href)");
check(/<b>[^<]+<\/b>/.test(html) && /<table/.test(html) && /<i>[^<]+<\/i>/.test(html), "negrito, itálico e tabela preservados");
check(/€ 1,240/.test(html), "valores sem texto ficam iguais");
await shot("traducao-depois.png");
await page.getByRole("button", { name: "Ver original" }).click();
await page.waitForTimeout(300);
check(/Please find below/.test(await body()), "Ver original volta ao inglês");
const t0 = Date.now();
await page.getByRole("button", { name: "Traduzir para português" }).click();
await page.locator(".message .translate-bar[data-done]").waitFor({ timeout: 5000 });
check(Date.now() - t0 < 1000, `alternar de volta usa a tradução pronta (${Date.now() - t0} ms)`);

// Configurações › Tradução: pacote listado com tamanho.
await page.goto(URL + "#settings");
await page.reload(); await page.waitForTimeout(800);
const gear = page.getByRole("button", { name: /Configurações/ }).first();
if (await gear.count()) await gear.click();
await page.getByRole("button", { name: "Tradução" }).click();
await page.waitForTimeout(400);
const packs = await page.locator(".translate-packs").innerText().catch(() => "");
check(/inglês → português/.test(packs) && /25,9 MB/.test(packs) && /Remover/.test(packs), `Configurações lista o pacote: "${packs.replace(/\n/g, " ")}"`);
await shot("traducao-config.png");

// Sem rede, com o pacote instalado: traduz (página nova, sem a tradução na memória). Mede o tempo frio.
offline = true;
const before = external.length;
await page.goto(URL); await page.waitForTimeout(1200);
await open(EN);
const t1 = Date.now();
await page.getByRole("button", { name: "Traduzir para português" }).click();
await page.locator(".message .translate-bar[data-done], .message .translate-bar[data-error]").first().waitFor({ timeout: 60000 });
const cold = Date.now() - t1;
check((await page.locator(".message .translate-bar[data-done]").count()) === 1 && /cotação|orçamento/i.test(await body()), `sem rede traduz normalmente (frio, com carga do motor: ${cold} ms)`);
check(external.length === before, "tradução não fez nenhum pedido externo");
offline = false;

// Espanhol (texto puro, passa pelo inglês): pede só o es-en; citação preservada.
await open(ES);
check(/Mensagem em espanhol/.test(await bar().innerText()), "espanhol detectado");
await page.getByRole("button", { name: "Traduzir para português" }).click();
await page.waitForTimeout(300);
const askEs = await bar().innerText();
check(/espanhol → português, 26,2 MB/.test(askEs), `espanhol pede só o que falta: "${askEs.split("\n")[0]}"`);
await page.getByRole("button", { name: "Baixar" }).click();
await page.locator(".message .translate-bar[data-done], .message .translate-bar[data-error]").first().waitFor({ timeout: 120000 });
const es = await body();
check(/Olá Renan/.test(es) && /aeroporto/.test(es) && /disponibilidade/.test(es), `espanhol → português, citação também traduzida: "${es.slice(0, 160)}"`);
await shot("traducao-espanhol.png");

// Trocar de mensagem durante a tradução: cancela, sem texto trocado.
await page.goto(URL); await page.waitForTimeout(1200);
await open(ES);
await page.getByRole("button", { name: "Traduzir para português" }).click();
await page.waitForTimeout(50);
await open(EN);
await page.waitForTimeout(3000);
const en = await body();
check(/Please find below/.test(en) && !/Olá|aeroporto/.test(en), "trocar durante a tradução: a outra mensagem fica intacta");
check(/Mensagem em inglês/.test(await bar().innerText()), "faixa da nova mensagem começa do zero");
await open(ES);
check(/Hola Renan/.test(await body()) && /Mensagem em espanhol/.test(await bar().innerText()), "a mensagem anterior volta como original (tradução cancelada)");

// Tema escuro e celular.
// Tema "Seguir o sistema" (padrão) com o sistema escuro.
await page.emulateMedia({ colorScheme: "dark" });
await page.reload(); await page.waitForTimeout(1200);
await open(EN);
await page.getByRole("button", { name: "Traduzir para português" }).click();
await page.locator(".message .translate-bar[data-done]").waitFor({ timeout: 60000 });
await page.waitForTimeout(400);
await shot("traducao-escuro.png");
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(600);
await shot("traducao-celular.png");

// Remover nas Configurações.
await page.setViewportSize({ width: 1440, height: 900 });
await page.emulateMedia({ colorScheme: "light" });
await page.reload(); await page.waitForTimeout(800);
const gear2 = page.getByRole("button", { name: /Configurações/ }).first();
if (await gear2.count()) await gear2.click();
await page.getByRole("button", { name: "Tradução" }).click();
await page.waitForTimeout(400);
await page.getByRole("button", { name: /Remover pacote espanhol/ }).click();
await page.waitForTimeout(400);
const after = await page.locator(".translate-packs").innerText().catch(() => "");
check(!/espanhol/.test(after) && /inglês → português/.test(after), "Remover apaga só o pacote escolhido");

const outsiders = external.filter((u) => !u.startsWith(BUCKET));
check(outsiders.length === 0, `nenhum outro host externo (${outsiders.slice(0, 3).join(", ")})`);
check(logs.length === 0, `console sem erros (${logs.slice(0, 3).join(" | ")})`);
console.log(`tempo frio en→pt (motor + modelo + tradução): ${cold} ms`);
await browser.close();
process.exit(fails ? 1 : 0);
