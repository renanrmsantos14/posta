// Verifica no mock (Vite em PORT, padrão 36480) as esperas com esqueleto e as regras de movimento do RenanMail.
import { createRequire } from "node:module";
const need = (k) => { if (!process.env[k]) { console.error(`Defina ${k}`); process.exit(2); } return process.env[k]; };
const { chromium } = createRequire(import.meta.url)(need("PLAYWRIGHT"));
const URL = `http://localhost:${process.env.PORT ?? 36480}/`;
const OUT = process.env.OUT;
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FALHA"} ${msg}`); if (!ok) fails++; };

const browser = await chromium.launch({ executablePath: process.env.EXE });
const logs = [];

/** Abre o app com um amostrador que, a cada quadro, anota: título em voo, View Transitions, esqueleto visível e animações finitas. */
async function open({ reduced = false, noVT = false, slow = 0, mobile = false, pane = "" } = {}) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mobile, hasTouch: mobile,
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => logs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("about:srcdoc")) logs.push(m.text()); });
  await page.addInitScript(([noVT, pane]) => {
    if (window !== window.top) return; // o corpo do e-mail é um iframe sem scripts
    if (pane) localStorage.setItem("posta-mock-settings", JSON.stringify({ pane }));
    const m = (window.__m = { fly: 0, vt: 0, skel: 0, seen: new Set() });
    const real = Document.prototype.startViewTransition;
    if (noVT) delete Document.prototype.startViewTransition;
    else if (real) Document.prototype.startViewTransition = function (...a) { m.vt++; return real.apply(this, a); };
    const tick = () => {
      if (document.querySelector(".title-fly")) m.fly++;
      for (const el of document.querySelectorAll(".skel-list, .skel-body")) m.skel = Math.max(m.skel, +getComputedStyle(el).opacity);
      for (const a of document.getAnimations()) {
        const e = a.effect;
        if (!e || e.getTiming().iterations === Infinity) continue; // as infinitas são indicadores de trabalho
        const kind = a.animationName ?? (a.transitionProperty ? "transição" : "waapi");
        m.seen.add(`${kind} ${e.target?.classList?.[0] || e.target?.tagName}${e.pseudoElement ?? ""}`);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [noVT, pane]);
  await page.goto(URL + (slow ? `?lento=${slow}` : ""));
  return page;
}
/** Espera a ação assentar e devolve (zerando) o que o amostrador viu. */
const take = async (page, wait = 700) => {
  await page.waitForTimeout(wait);
  return page.evaluate(() => { const m = window.__m, r = { fly: m.fly, vt: m.vt, skel: m.skel, seen: [...m.seen] }; m.fly = m.vt = m.skel = 0; m.seen.clear(); return r; });
};
const has = (r, s) => r.seen.some((x) => x.includes(s));
const folder = (page, name) => page.locator(".rail .nav-item", { hasText: name }).first().click();
const bg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
/** Configurações › Aparência e clique num tema que não é o atual; devolve o que o amostrador viu e se a cor de fundo mudou. */
async function pickTheme(page) {
  await page.getByLabel("Configurações").first().click();
  await page.locator(".settings-nav .nav-item", { hasText: "Aparência" }).first().click();
  await page.waitForSelector(".theme-card"); await take(page);
  const before = await bg(page);
  await page.locator('.theme-card[aria-checked="false"]').nth(1).click();
  const r = await take(page, 1200);
  return { ...r, changed: before !== (await bg(page)), stuck: await page.evaluate(() => document.documentElement.hasAttribute("data-reveal")) };
}

// 1. Ponteiro: tudo anima, e só a troca de tema usa View Transition.
{
  const page = await open();
  await page.waitForSelector(".row");
  let flash = (await take(page, 2500)).skel; // descarta a cascata da abertura
  await page.locator(".row").nth(3).click(); await page.waitForSelector(".message h1");
  let r = await take(page); flash = Math.max(flash, r.skel);
  check(r.fly > 0 && has(r, "waapi title-fly"), `ponteiro: o assunto voa da linha até o título (${r.fly} quadros)`);
  check(r.vt === 0, "ponteiro: abrir e-mail não usa View Transition (ela segura o conteúdo novo)");
  check(await page.evaluate(() => !document.querySelector(".title-fly, .reader[data-flying]") && getComputedStyle(document.querySelector(".message h1")).visibility === "visible"),
    "depois do voo a cópia some e o título de verdade aparece");
  await folder(page, "Enviados");
  r = await take(page); flash = Math.max(flash, r.skel);
  check(has(r, "waapi nav-item::before"), "ponteiro: a marcação da pasta desliza");
  check(has(r, "row-in row"), "ponteiro: a lista da pasta nova entra em cascata");
  check(r.vt === 0, "ponteiro: trocar de pasta não usa View Transition");
  await page.waitForTimeout(700);
  check(await page.evaluate(() => !document.querySelector(".list[data-intro]")), "a cascata desliga sozinha (linha montada pela rolagem não anima)");
  await page.getByLabel("Sincronizar").first().click();
  check(await page.waitForSelector(".sync-wire", { timeout: 1500 }).then(() => true, () => false), "sincronizar: fio de progresso no topo da lista");
  await page.waitForSelector(".sync-wire", { state: "detached" });
  await folder(page, "Caixa de entrada"); flash = Math.max(flash, (await take(page, 1500)).skel);
  await page.locator(".focus-tabs [role=tab]").nth(1).click();
  r = await take(page);
  check(has(r, "waapi BUTTON::before"), "ponteiro: a marcação do segmentado Foco/Outros desliza");
  const seg = await page.evaluate(() => { const t = document.querySelector('.focus-tabs [aria-selected="true"]'); const b = getComputedStyle(t, "::before"); return [t.getBoundingClientRect().height, parseFloat(b.height) + (b.boxSizing === "border-box" ? 0 : parseFloat(b.borderTopWidth) + parseFloat(b.borderBottomWidth))]; });
  check(seg[0] === seg[1] && seg[0] >= 20, `a marcação é a peça inteira da aba, não um sublinhado (${seg.join(" / ")} px)`);
  await page.locator(".focus-tabs [role=tab]").nth(1).click();
  check(!has(await take(page), "row-in row"), "clique na aba que já está aberta não repete a cascata");
  await page.locator(".list-new").click(); await page.waitForSelector(".composer");
  r = await take(page);
  check(has(r, "waapi composer") && r.vt === 0, "ponteiro: Escrever nasce do clique, sem View Transition");
  await page.keyboard.press("Escape"); await page.waitForTimeout(600);
  check(flash === 0, `com o mock rápido nenhum esqueleto chega a aparecer (opacidade máxima ${flash})`);
  // "Desfazer" chamado depois de outro clique: a mensagem volta seca, não com a cascata desse clique.
  // Linhas pelo assunto: a posição muda quando o mock entrega a mensagem nova, e numa conversa o "Desfazer" não reabre nada.
  await page.locator(".focus-tabs [role=tab]").nth(0).click(); await take(page);
  await page.locator(".row", { hasText: "Seu pedido #4821" }).first().click(); await page.waitForSelector(".message h1"); await take(page);
  const gone = await page.locator(".message h1").textContent();
  await page.keyboard.press("Delete"); await page.waitForTimeout(500);
  await page.locator(".row", { hasText: "Churrasco no sábado?" }).first().click(); await take(page);
  await page.getByRole("button", { name: "Desfazer" }).first().click(); await take(page);
  check(await page.evaluate((t) => document.querySelector(".message h1")?.textContent === t && document.querySelector(".message").hasAttribute("data-instant"), gone),
    "desfazer depois de clicar noutra linha: a mensagem volta seca");
  r = await pickTheme(page);
  check(r.vt === 1 && has(r, "view-transition-new"), "ponteiro: o tema novo abre em círculo (a única View Transition do app)");
  check(r.changed && !r.stuck, "o tema trocou e `data-reveal` não ficou preso");
  // Com o círculo aberto a página não recebe toque: o clique num outro tema tem de valer mesmo assim (mouse cru, sem a
  // espera do Playwright pelo alvo, que só clicaria depois de a transição acabar).
  const center = async (id) => { const b = await page.locator(`.theme-card:has(> .theme-thumb[data-theme="${id}"])`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await page.mouse.click(...(await center("paper"))); await page.waitForTimeout(150);
  await page.mouse.click(...(await center("nord"))); await take(page, 1200);
  check(await page.evaluate(() => document.documentElement.dataset.theme === "nord" && !document.documentElement.hasAttribute("data-reveal")),
    "outro tema clicado com o círculo ainda aberto é aplicado");
  await page.context().close();
}

// 2. Teclado: nada anima.
{
  const page = await open();
  await page.waitForSelector(".row"); await take(page, 2500);
  await page.locator(".list").first().focus();
  await page.keyboard.press("j"); await page.waitForSelector(".message h1");
  let r = await take(page);
  check(r.fly === 0 && !has(r, "waapi") && !has(r, "row-in"), `teclado: J abre o e-mail sem voo nem entrada animada (${r.seen.filter((x) => /waapi|row-in/.test(x)).join(", ") || "nada"})`);
  check(await page.evaluate(() => document.querySelector(".message")?.hasAttribute("data-instant")), "teclado: o leitor fica com `data-instant`");
  // Clicar na linha que o teclado já abriu não troca o modo: trocar remontaria o artigo e recarregaria o corpo.
  await page.evaluate(() => { document.querySelector(".message").__mesmo = true; });
  await page.locator('.list .row[aria-selected="true"]').first().click();
  r = await take(page);
  check(r.fly === 0 && await page.evaluate(() => document.querySelector(".message")?.__mesmo === true), "clique na linha já aberta pelo teclado: o leitor não é remontado");
  await page.keyboard.press("Control+n"); await page.waitForSelector(".composer");
  r = await take(page);
  check(!has(r, "waapi composer") && r.vt === 0, "teclado: Ctrl+N abre o Escrever seco");
  await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
  await folder(page, "Hoje"); await page.waitForSelector(".today-list .row"); await take(page, 1200);
  await page.locator(".today-list .row").first().focus();
  await page.keyboard.press("Enter"); await page.waitForSelector(".message h1");
  r = await take(page);
  check(r.fly === 0 && !has(r, "row-in") && await page.evaluate(() => document.querySelector(".message")?.hasAttribute("data-instant")), "teclado: Enter numa linha do Hoje abre seco");
  await page.context().close();
}

// 3. "Reduzir movimento" no sistema: sem voo, sem deslize, sem cascata, sem View Transition.
{
  const page = await open({ reduced: true });
  await page.waitForSelector(".row"); await take(page, 2500);
  await page.locator(".row").nth(3).click(); await page.waitForSelector(".message h1");
  let r = await take(page);
  check(r.fly === 0 && !has(r, "waapi title-fly"), "reduzir movimento: abrir e-mail sem voo");
  await folder(page, "Enviados");
  r = await take(page);
  check(!has(r, "waapi") && !has(r, "row-in row"), "reduzir movimento: trocar de pasta sem deslize nem cascata");
  r = await pickTheme(page);
  check(r.vt === 0 && r.changed, "reduzir movimento: o tema troca sem círculo");
  await page.context().close();
}

// 4. Navegador sem View Transitions: tudo funciona, só o tema troca seco.
{
  const page = await open({ noVT: true });
  await page.waitForSelector(".row"); await take(page, 2500);
  await page.locator(".row").nth(3).click(); await page.waitForSelector(".message h1");
  check((await take(page)).fly > 0, "sem View Transitions: o voo do título continua (é FLIP, não depende da API)");
  const r = await pickTheme(page);
  check(r.changed && !r.stuck, "sem View Transitions: o tema troca");
  await page.context().close();
}

// 5. Esperas (`?lento=2500` atrasa a lista, a abertura e o Hoje no mock): esqueleto com a forma do conteúdo, nunca texto solto.
// Com menos que isso a troca de aba abaixo cai depois de a lista chegar (no build de produção, que arranca mais rápido).
{
  const page = await open({ slow: 2500 });
  await page.waitForSelector(".skel-list");
  check((await take(page)).skel > 0, "lista lenta: linhas-fantasma aparecem depois de ~150 ms");
  if (OUT) await page.screenshot({ path: `${OUT}/posta-espera-lista.png` });
  await page.locator(".focus-tabs [role=tab]").nth(1).click(); await page.waitForTimeout(250);
  check(await page.evaluate(() => !!document.querySelector(".skel-list") && !document.querySelector(".empty.quiet")), 'troca de aba durante a carga: esqueleto, nunca "Nada em Outros"');
  await page.locator(".focus-tabs [role=tab]").nth(0).click();
  await page.waitForSelector(".row", { timeout: 20000 }); await page.waitForTimeout(1500);
  // Pelo assunto, não pela posição: a ordem do topo muda quando o mock ganha mensagens, e a conversa logo abaixo precisa estar fechada.
  await page.locator(".row", { hasText: "Seu pedido #4821" }).first().click(); await page.waitForTimeout(650);
  const opening = await page.evaluate(() => ({
    busy: !!document.querySelector(".message[aria-busy]"), title: document.querySelector(".message h1")?.textContent ?? "",
    from: document.querySelector(".message .meta-from")?.textContent ?? "", wire: !!document.querySelector(".skel-reader .wire"),
  }));
  check(opening.busy && opening.title.length > 3 && opening.from.length > 1 && opening.wire, `e-mail lento: assunto e remetente na hora, corpo em espera com fio (${JSON.stringify(opening)})`);
  if (OUT) await page.screenshot({ path: `${OUT}/posta-espera-email.png` });
  await page.waitForFunction(() => document.querySelector(".message") && !document.querySelector(".message[aria-busy]"), null, { timeout: 20000 });
  check(await page.evaluate(() => !document.querySelector(".skel-reader")), "quando o corpo chega o esqueleto sai");
  // Conversa aberta devagar: a espera já tem a forma da conversa (os outros cartões do fio e o remetente no lugar final);
  // quando o corpo chega nada salta nem repete a entrada.
  await take(page);
  await page.locator(".row:has(.thread-n)").first().click(); await page.waitForSelector(".message[aria-busy] .thread-msg[data-current] .skel-reader");
  const senderY = () => page.locator(".thread-msg[data-current] .meta-from").evaluate((e) => Math.round(e.getBoundingClientRect().y));
  await take(page); // deixa a entrada do fio acabar, ainda durante a espera
  const waitingAt = await senderY(), folds = await page.locator(".message[aria-busy] .thread-fold").count();
  await page.waitForFunction(() => document.querySelector(".message .thread") && !document.querySelector(".message[aria-busy]"), null, { timeout: 20000 });
  check(folds > 0 && (await senderY()) === waitingAt, `conversa lenta: a espera já mostra os outros cartões do fio e o remetente não salta quando o corpo chega (${folds} cartões, y=${waitingAt})`);
  check(!(await take(page)).seen.includes("row-in thread"), "conversa lenta: quando o corpo chega o fio não repete a entrada (o cabeçalho não pisca)");
  // Da conversa para um e-mail que ainda vai chegar: por um desenho o App ainda tem o fio anterior, que não pode aparecer
  // sob o assunto novo. O observador vê cada desenho do React, mesmo o que não chega a ser pintado.
  await page.evaluate(() => {
    window.__stale = false;
    new MutationObserver(() => {
      if (document.querySelector(".message[aria-busy] .thread-fold") && !document.querySelector(".message .thread-msg[data-current]")) window.__stale = true;
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
  });
  await page.locator(".row", { hasText: "Churrasco no sábado?" }).first().click();
  await page.waitForSelector(".message[aria-busy] .skel-reader");
  check(await page.evaluate(() => !window.__stale), "da conversa para outro e-mail lento: os cartões da conversa anterior não aparecem sob o assunto novo");
  await folder(page, "Hoje"); await page.waitForTimeout(700);
  check(await page.evaluate(() => !!document.querySelector(".skel-today") && !document.querySelector(".list-pane")?.textContent.includes("Carregando…")), 'Hoje lento: grupos-fantasma, sem "Carregando…"');
  if (OUT) await page.screenshot({ path: `${OUT}/posta-espera-hoje.png` });
  await page.context().close();
}

// 6. Celular: o leitor é uma folha que desliza e o título pousa junto com ela.
{
  const page = await open({ mobile: true });
  await page.waitForSelector(".row");
  check(await page.evaluate(() => [".focus-tabs [role=tab]", ".row", ".fab"].every((sel) => getComputedStyle(document.querySelector(sel)).webkitTapHighlightColor === "rgba(0, 0, 0, 0)")),
    "celular: o retângulo de toque do sistema está desligado (abas, linhas e botão de escrever)");
  await page.waitForSelector(".row"); await take(page, 2500);
  await page.locator(".row").nth(1).tap(); await page.waitForSelector(".message h1");
  const r = await take(page, 900);
  check(r.fly > 0 && r.vt === 0, `celular: o assunto voa até o título da folha (${r.fly} quadros)`);
  check(await page.evaluate(() => { const h = document.querySelector(".message h1").getBoundingClientRect(); return h.left >= 0 && h.right <= innerWidth + 1; }), "celular: o título termina dentro da tela");
  // Voltar não troca a seleção: reabrir a mesma mensagem tem de voar de novo.
  await page.locator(".message .back").first().tap(); await take(page, 700);
  await page.locator(".row").nth(1).tap();
  const again = await take(page, 900);
  check(again.fly > 0, `celular: voltar e tocar na mesma linha voa de novo (${again.fly} quadros)`);
  // Toque noutro tema com o círculo aberto: vale, e uma vez só (o toque não pode virar dois cliques).
  await page.locator(".message .back").first().tap(); await take(page, 600);
  await page.getByLabel("Configurações").first().tap();
  await page.locator(".settings-nav .nav-item", { hasText: "Aparência" }).first().tap(); await page.waitForSelector(".theme-card"); await take(page);
  const card = (id) => page.locator(`.theme-card:has(> .theme-thumb[data-theme="${id}"])`);
  const center = async (id) => { await card(id).scrollIntoViewIfNeeded(); const b = await card(id).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await card("nord").evaluate((el) => { window.__taps = 0; el.addEventListener("click", () => window.__taps++); });
  // O centro é lido na hora de cada toque: trazer o segundo cartão à vista pode rolar a página e tirar o primeiro do lugar.
  await page.touchscreen.tap(...await center("dark")); await page.waitForTimeout(150);
  await page.touchscreen.tap(...await center("nord")); await take(page, 1200);
  check(await page.evaluate(() => document.documentElement.dataset.theme === "nord" && window.__taps === 1), "celular: tocar noutro tema com o círculo aberto aplica, com um clique só");
  await page.context().close();
}

// 7. Painel de leitura desligado: o clique abre em tela cheia; sair e clicar na mesma linha voa de novo.
{
  const page = await open({ pane: "off" });
  await page.waitForSelector(".row"); await take(page, 2500);
  await page.locator(".row").nth(3).click(); await page.waitForSelector(".message h1");
  let r = await take(page, 900);
  check(r.fly > 0, `painel desligado: o assunto voa até o título em tela cheia (${r.fly} quadros)`);
  await page.keyboard.press("Escape"); await take(page, 600);
  await page.locator(".row").nth(3).click();
  r = await take(page, 900);
  check(r.fly > 0, `painel desligado: sair da tela cheia e clicar na mesma linha voa de novo (${r.fly} quadros)`);
  await page.context().close();
}

check(logs.length === 0, `console sem erros${logs.length ? ": " + logs.slice(0, 3).join(" | ") : ""}`);
await browser.close();
console.log(fails ? `${fails} falha(s)` : "tudo ok");
process.exit(fails ? 1 : 0);
