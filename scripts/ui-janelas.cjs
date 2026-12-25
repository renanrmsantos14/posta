// Verificação das janelas separadas em modo mock (skill verificar-ui-janelas). Uso: node scripts/ui-janelas.cjs <pasta dos prints>, com o pnpm dev rodando na porta 36480.
const { chromium } = require('playwright');
const out = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  ctx.on('page', p => p.on('console', m => m.type() === 'error' && errs.push(p.url() + ' ' + m.text())));
  const p = await ctx.newPage();
  p.on('console', m => m.type() === 'error' && errs.push('main ' + m.text()));
  await p.goto('http://localhost:36480/');
  await p.waitForSelector('.app[data-ready]');
  await p.waitForTimeout(800);
  // 1) Mensagem: menu de contexto > Abrir em nova janela
  const row = p.locator('.row:not([data-fresh])').first();
  await row.click(); await p.waitForTimeout(400);
  await row.click({ button: 'right' });
  const [pop] = await Promise.all([ctx.waitForEvent('page'), p.getByRole('menuitem', { name: /Abrir em nova janela/ }).click()]);
  await pop.setViewportSize({ width: 900, height: 760 });
  await pop.waitForSelector('.app[data-full]', { timeout: 8000 });
  await pop.waitForTimeout(900);
  console.log('mensagem url', pop.url(), 'titulo', await pop.title(), 'topbar visivel', await pop.locator('.topbar').isVisible(), 'lista visivel', await pop.locator('.list-pane').isVisible());
  await pop.screenshot({ path: out + '/janela-mensagem.png' });
  // Responder na janela da mensagem
  await pop.keyboard.press('Control+r'); await pop.waitForSelector('.composer'); await pop.waitForTimeout(400);
  await pop.screenshot({ path: out + '/janela-mensagem-responder.png' });
  console.log('destacar na secundaria?', await pop.getByRole('button', { name: 'Destacar em nova janela' }).count());
  // Esc fecha o composer e mantém a janela; Esc de novo sai do modo cheio -> fecha a janela
  await pop.keyboard.press('Escape'); await pop.waitForTimeout(600);
  console.log('janela ainda aberta após Esc no composer', !pop.isClosed());
  // 2) Escrita: Ctrl+N na principal, preenche, Destacar
  await p.bringToFront();
  await p.keyboard.press('Control+n'); await p.waitForSelector('.composer');
  await p.locator('.composer input:visible').first().fill('cliente@exemplo.com.br'); await p.keyboard.press('Enter');
  await p.locator('.composer-fields input[type=text]:visible').last().fill('Cotação transfer GRU');
  await p.locator('.composer [role=textbox]').click(); await p.keyboard.type('Bom dia, segue a cotação pedida.');
  await p.screenshot({ path: out + '/principal-antes-destacar.png' });
  const [pc] = await Promise.all([ctx.waitForEvent('page'), p.getByRole('button', { name: 'Destacar em nova janela' }).click()]);
  await pc.setViewportSize({ width: 820, height: 760 });
  await pc.waitForSelector('.composer', { timeout: 8000 }); await pc.waitForTimeout(700);
  console.log('escrita url', pc.url(), 'assunto', await pc.locator('.composer-fields input[type=text]:visible').last().inputValue(), 'corpo', (await pc.locator('.composer [role=textbox]').innerText()).slice(0, 60));
  await pc.screenshot({ path: out + '/janela-escrita.png' });
  await p.waitForTimeout(400);
  console.log('principal com composer?', await p.locator('.composer').count());
  await p.screenshot({ path: out + '/principal-depois-destacar.png' });
  console.log('erros', JSON.stringify(errs));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
