// Opent elk scherm van het voorbeeld in een echte browser en kijkt of er niets stuk is: in Chrome, en op GitHub ook in de motor van Safari, die elke iPhone gebruikt. Wat er niet is wordt overgeslagen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)), rust = ms => new Promise(ok => setTimeout(ok, ms));
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && fs.existsSync(p));
const safari = await import('playwright').then(m => m.webkit, () => null);
const SCREENS = ['vandaag', 'slaap', 'slaap/wekker', 'inspanning', 'trends', 'trends/week', 'trends/hrv', 'trends/slaap', 'trends/stappen', 'live', 'live/training', 'live/hrv', 'live/adem', 'live/nacht', 'band', 'instellingen', 'instellingen/jij', 'instellingen/doelen', 'instellingen/vandaag', 'instellingen/uiterlijk', 'instellingen/lijsten', 'instellingen/data', 'instellingen/iedereen', 'hulp', 'vandaag'];
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };

async function serve() {
  const server = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(root, p.endsWith('/') ? `${p}index.html` : p); if (!f.startsWith(root) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', TYPES[f.split('.').pop()] ?? 'text/plain'); r.end(fs.readFileSync(f)); });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); return { url: `http://127.0.0.1:${server.address().port}/?voorbeeld`, stop() { server.closeAllConnections?.(); server.close(); } };
}
// js voert code uit in de pagina, wrong verzamelt wat er misgaat.
async function walk(js, wrong) {
  for (let i = 0; i < 900; i++) { await rust(100); if (await js("return !document.querySelector('.boot') && document.querySelector('main')?.innerText.length > 40")) break; }
  for (const s of SCREENS) {
    const at = wrong.length, r = await js(`location.hash = ${JSON.stringify(s)}; await new Promise(ok => setTimeout(ok, 450)); const v = document.querySelector('main'), t = v.innerText; return { hash: location.hash, tekst: t, breed: document.documentElement.scrollWidth, vreemd: /undefined|NaN|\\[object|Invalid Date/.exec(t)?.[0] ?? null, titel: document.querySelector('#title').textContent };`);
    assert.ok(r, `${s}: geen antwoord`); assert.deepEqual(wrong.slice(at), [], s); assert.ok(r.tekst.length > 40, `${s} is leeg`); assert.equal(r.vreemd, null, `${s} toont ${r.vreemd}`); assert.ok(r.breed <= 390, `${s} is te breed: ${r.breed}`); assert.ok(r.titel, `${s} heeft geen titel`);
  }
  // Snel achter elkaar tikken en terug. Daar liep Safari ooit op vast, dus niet tussendoor wachten.
  const tap = (what, where, text) => js(`const e = document.querySelector(${JSON.stringify(what)}); if (!e) return 'niets om op te tikken'; e.click(); let t; for (let i = 0; i < 60; i++) { await new Promise(ok => setTimeout(ok, 50)); t = document.querySelector(${JSON.stringify(where)})?.textContent; if (t === ${JSON.stringify(text)}) break; } return t;`);
  for (const [what, where, text] of [['a[href="#instellingen"]', 'main h1', 'Instellingen'], ['a[href="#instellingen/jij"]', 'main h1', 'Over jou'], ['#back', 'main h1', 'Instellingen'], ['#back', '#title', 'Vandaag'], ['a[href="#inspanning"]', '#title', 'Inspanning'], ['a[href="#live/training"]', '#title', 'Training'], ['#back', '#title', 'Inspanning']]) assert.equal(await tap(what, where, text), text, `na een tik op ${what}`);
  assert.deepEqual(wrong, []);
}

test('elk scherm opent zonder fouten in Chrome', { skip: !chrome ? 'geen Chrome gevonden' : typeof WebSocket === 'undefined' ? 'Node 22 of nieuwer nodig' : false, timeout: 240000 }, async () => {
  const site = await serve(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nachtwacht-')), browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--disable-extensions', '--window-size=390,844', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' }), gone = new Promise(ok => browser.once('exit', ok));
  try {
    let port; for (let i = 0; i < 200 && !port; i++) { await rust(100); try { port = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* Chrome start nog */ } }
    const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let id = 0; const waiting = new Map(), wrong = [];
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m.result ?? m.error); waiting.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') wrong.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') wrong.push(m.params.args.map(a => a.description ?? a.value).join(' ')); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && m.params.entry.source !== 'network') wrong.push(m.params.entry.text); };
    const say = (method, params = {}) => new Promise(ok => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); }), js = async code => (await say('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true })).result?.value;
    await say('Runtime.enable'); await say('Log.enable'); await say('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await say('Page.navigate', { url: site.url });
    await walk(js, wrong); ws.close();
  } finally { browser.kill(); site.stop(); await Promise.race([gone, rust(3000)]); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch { /* tijdelijke map, ruimt het systeem op */ } }
});

test('elk scherm opent zonder fouten in Safari', { skip: safari ? false : 'gebeurt op GitHub', timeout: 240000 }, async () => {
  const site = await serve(), browser = await safari.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'nl-NL', timezoneId: 'Europe/Amsterdam' })).newPage(), wrong = [];
    page.on('pageerror', e => wrong.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Viewport argument')) wrong.push(m.text()); }); // Safari kent één woord in onze viewport nog niet, dat is onschuldig.
    await page.goto(site.url); await walk(code => page.evaluate(`(async () => { ${code} })()`), wrong);
  } finally { await browser.close(); site.stop(); }
});
