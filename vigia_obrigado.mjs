// Vigia do funil real (quiz) + pagina de obrigado + acesso ao app (criado 08/12/2026; quiz em 10/12/2026).
// Confere, num navegador de verdade (celular), o estado aprovado pelo Gustavo:
//  0. quiz.abundantliving.site/step1 -> 3 cartas -> step2 (VSL) -> botao do checkout 742666 com UTMs
//  1. thanks-app: resumo do pedido, aviso DIGISTORE* na fatura, e-mail no link do app
//  2. paginas de upsell: SEM link para o app (regra fixa) e COM o botao YES
//  3. app: /login?email=... preenche o campo sozinho
//  4. webhook da Digistore (Supabase): no ar e recusando chamada sem assinatura
// Falha so e alertada se repetir na 2a tentativa (evita alarme por engasgo).
import { chromium } from 'playwright';

const SITE = 'https://vivalypure.site';
const QUIZ = 'https://quiz.abundantliving.site';
const APP = 'https://theprosperitycode.site';
const WEBHOOK = 'https://bvvfdhdtswdqljpyekhj.supabase.co/functions/v1/digistore24-webhook';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const EMAIL = 'vigia.teste+monitor@gmail.com';
const UPSELLS = [
  'proserity-reflection-chart/?digistore_upsell_session_id=vigia-1',
  'prosperity-birth-chart-down1-digistore/',
  'abundance-reflection-audios-cart/',
  'abundance-refletion-audios-down2-digi/',
  'nora-connection-up3/',
  'nora-connection-down-3/',
];

function agora() {
  const d = new Date(Date.now() - 3 * 3600 * 1000);
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' (Brasilia)';
}

async function telegram(texto) {
  const t = process.env.VIGIA_TG_TOKEN, c = process.env.VIGIA_TG_CHAT;
  if (!t || !c) { console.log('[sem telegram configurado]'); return; }
  const r = await fetch(`https://api.telegram.org/bot${t}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: c, text: texto, disable_web_page_preview: true }),
  });
  console.log('telegram:', r.status);
}

async function checarObrigado(browser) {
  const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const q = new URLSearchParams({
    order_id: 'VIGIATST', buyer_email: EMAIL, product_name: 'Prosperity Code', amount: '27.00', currency: 'USD',
    upsell_1_amount: '57.00', upsell_1_product_name: 'Prosperity Reflection Chart',
    upsell_2_amount: '64.00', upsell_2_product_name: 'Abundance Reflection Audios',
    nc: String(Date.now()),
  });
  const erros = [];
  try {
    const resp = await page.goto(`${SITE}/thanks-app/?${q}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    if (!resp || resp.status() !== 200) erros.push(`thanks-app respondeu HTTP ${resp ? resp.status() : 0}`);
    await page.waitForSelector('.pc-sum', { timeout: 15000 }).catch(() => erros.push('cartao "Your order summary" NAO apareceu (snippet 601 desligado/quebrado?)'));
    const r = await page.evaluate((email) => {
      const ctas = [...document.querySelectorAll('a[href*="theprosperitycode.site/login"]')];
      return {
        ctas: ctas.length,
        ctasComEmail: ctas.filter(a => new URL(a.href).searchParams.get('email') === email).length,
        itens: document.querySelectorAll('.pc-sum-list li').length,
        total: (document.querySelector('.pc-sum-total') || {}).textContent || '',
        signin: ((document.querySelector('.pc-signin') || {}).textContent || '').includes(email),
        fatura: ((document.querySelector('.pc-sum-info') || {}).textContent || '').includes('DIGISTORE*'),
        suporte: !!document.querySelector('.pc-sum-info a[href*="/help"]'),
      };
    }, EMAIL);
    if (r.ctas < 1) erros.push('botao do app sumiu da thanks-app');
    else if (r.ctasComEmail !== r.ctas) erros.push(`botao do app sem o e-mail no link (${r.ctasComEmail}/${r.ctas})`);
    if (r.itens !== 3) erros.push(`resumo do pedido mostra ${r.itens} itens (esperado 3)`);
    if (!/148\.00/.test(r.total)) erros.push(`total errado no resumo: "${r.total.trim()}" (esperado $148.00)`);
    if (!r.signin) erros.push('linha "Sign in with: <e-mail>" nao aparece');
    if (!r.fatura) erros.push('aviso "DIGISTORE*" na fatura nao aparece');
    if (!r.suporte) erros.push('link de suporte (/help) nao aparece no resumo');
  } catch (e) {
    erros.push('thanks-app nao carregou: ' + String(e.message || e).slice(0, 120));
  }
  await ctx.close();
  return erros;
}

async function checarUpsells() {
  const erros = [];
  for (const p of UPSELLS) {
    try {
      const r = await fetch(`${SITE}/${p}${p.includes('?') ? '&' : '?'}nc=${Date.now()}`, { headers: { 'User-Agent': UA } });
      const h = await r.text();
      const nome = p.split('/')[0];
      if (r.status !== 200) { erros.push(`${nome}: HTTP ${r.status}`); continue; }
      if (h.includes('theprosperitycode.site')) erros.push(`${nome}: tem LINK PARA O APP dentro do funil (regra: nunca)`);
      if (h.includes('pc-sum')) erros.push(`${nome}: o snippet da thanks-app vazou para o funil`);
      if (!h.includes('cxuYes')) erros.push(`${nome}: botao YES (cxuYes) sumiu`);
    } catch (e) {
      erros.push(`${p}: nao respondeu`);
    }
  }
  return erros;
}

async function checarApp(browser) {
  const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const erros = [];
  try {
    await page.goto(`${APP}/login?email=${encodeURIComponent(EMAIL)}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('#email', { timeout: 20000 });
    await page.waitForFunction((e) => document.querySelector('#email')?.value === e, EMAIL, { timeout: 15000 })
      .catch(() => {});
    const v = await page.inputValue('#email');
    if (v !== EMAIL) erros.push(`app: /login?email= NAO preencheu o campo (veio "${v}")`);
  } catch (e) {
    erros.push('app: tela de login nao carregou: ' + String(e.message || e).slice(0, 120));
  }
  await ctx.close();
  return erros;
}

// Entrada REAL dos leads: quiz -> 3 cartas -> VSL -> botao para o checkout Digistore 742666 (com UTMs)
async function checarQuiz(browser) {
  const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const erros = [];
  try {
    const r = await page.goto(`${QUIZ}/step1?utm_source=vigia&utm_campaign=vigia-quiz&nc=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    if (!r || r.status() !== 200) erros.push(`quiz step1 respondeu HTTP ${r ? r.status() : 0}`);
    await page.waitForSelector('.tcard', { timeout: 20000 });
    const n = await page.locator('.tcard').count();
    if (n < 3) erros.push(`quiz step1: so ${n} cartas na tela (esperado 6)`);
    for (let i = 0; i < 3 && i < n; i++) {
      const c = page.locator('.tcard').nth(i);
      await c.scrollIntoViewIfNeeded().catch(() => {});
      await c.click({ force: true, timeout: 10000 });
      await page.waitForTimeout(1500);
    }
    const prox = page.locator('a[href*="/step2"]').first();
    await prox.waitFor({ state: 'visible', timeout: 15000 }).catch(() => erros.push('quiz step1: depois de escolher 3 cartas o botao para o step2 nao apareceu'));
    if (!erros.length) {
      await prox.click();
      await page.waitForURL(/\/step2/, { timeout: 20000 });
      await page.waitForTimeout(3000);
      const r2 = await page.evaluate(() => {
        const a = [...document.querySelectorAll('a')].find(x => /checkout-ds24\.com\/product\/742666/.test(x.href));
        return {
          vturb: !!document.querySelector('vturb-smartplayer'),
          ck: a ? a.href : null,
        };
      });
      if (!r2.vturb) erros.push('quiz step2: o video (VTurb) sumiu da VSL');
      if (!r2.ck) erros.push('quiz step2: o botao para o checkout Digistore 742666 sumiu da VSL');
      else {
        const u = new URL(r2.ck);
        // UTMify acrescenta o id do lead no fim do utm_source (ex.: vigiajLj6b...), igual as vendas reais (FBjLj...)
        if (!(u.searchParams.get('utm_source') || '').startsWith('vigia') || u.searchParams.get('utm_campaign') !== 'vigia-quiz') erros.push('quiz step2: o botao do checkout NAO repassa as UTMs (UTMify perde a atribuicao)');
        const c = await fetch(r2.ck, { headers: { 'User-Agent': UA } });
        if (c.status !== 200) erros.push(`checkout Digistore respondeu HTTP ${c.status}`);
      }
    }
  } catch (e) {
    erros.push('quiz nao carregou/navegou: ' + String(e.message || e).slice(0, 120));
  }
  await ctx.close();
  return erros;
}

async function checarWebhook() {
  const erros = [];
  try {
    const g = await fetch(WEBHOOK);
    if (g.status !== 200) erros.push(`webhook Digistore: GET deu HTTP ${g.status} (funcao fora do ar?)`);
    const p = await fetch(WEBHOOK, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'event=on_payment&order_id=VIGIA&sha_sign=00',
    });
    if (p.status !== 403) erros.push(`webhook Digistore: chamada sem assinatura deu HTTP ${p.status} (esperado 403)`);
  } catch (e) {
    erros.push('webhook Digistore nao respondeu');
  }
  return erros;
}

async function rodada() {
  const browser = await chromium.launch();
  try {
    const erros = [
      ...(await checarQuiz(browser)),
      ...(await checarObrigado(browser)),
      ...(await checarUpsells()),
      ...(await checarApp(browser)),
      ...(await checarWebhook()),
    ];
    return erros;
  } finally {
    await browser.close();
  }
}

let erros = await rodada();
if (erros.length) {
  console.log('1a tentativa falhou, confirmando em 20s:', erros);
  await new Promise(r => setTimeout(r, 20000));
  erros = await rodada();
}
if (erros.length) {
  const msg = `🚨 VIGIA OBRIGADO/APP — ${agora()}\n\n` + erros.map(e => '• ' + e).join('\n') +
    '\n\nEntrada dos leads: quiz.abundantliving.site/step1. Estado aprovado em 08/12: snippet Elementor 601 na thanks-app, webhook digistore24-webhook v18, app /login com ?email=.';
  console.log(msg);
  await telegram(msg);
  process.exit(1);
}
console.log(`OK ${agora()} — quiz, thanks-app, upsells, app e webhook conforme aprovado.`);
