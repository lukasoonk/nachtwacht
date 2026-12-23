// Opent elk scherm van het voorbeeld in een echte Chrome en kijkt of er niets stuk is. Zonder Chrome wordt dit overgeslagen.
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
const SCREENS = ['vandaag', 'slaap', 'slaap/wekker', 'inspanning', 'trends', 'trends/week', 'trends/hrv', 'trends/slaap', 'trends/stappen', 'live', 'live/training', 'live/hrv', 'live/adem', 'live/nacht', 'band', 'instellingen', 'instellingen/jij', 'instellingen/doelen', 'instellingen/vandaag', 'instellingen/uiterlijk', 'instellingen/lijsten', 'instellingen/data', 'instellingen/iedereen', 'hulp', 'vandaag'];
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };

test('elk scherm opent zonder fouten', { skip: !chrome ? 'geen Chrome gevonden' : typeof WebSocket === 'undefined' ? 'Node 22 of nieuwer nodig' : false, timeout: 240000 }, async () => {
  const server = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(root, p.endsWith('/') ? `${p}index.html` : p); if (!f.startsWith(root) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', TYPES[f.split('.').pop()] ?? 'text/plain'); r.end(fs.readFileSync(f)); });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nachtwacht-')), browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--disable-extensions', '--window-size=390,844', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' }), gone = new Promise(ok => browser.once('exit', ok));
  try {
    let port; for (let i = 0; i < 200 && !port; i++) { await rust(100); try { port = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* Chrome start nog */ } }
    const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let id = 0; const waiting = new Map(), wrong = [];
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m.result ?? m.error); waiting.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') wrong.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') wrong.push(m.params.args.map(a => a.description ?? a.value).join(' ')); };
    const say = (method, params = {}) => new Promise(ok => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); }), js = async code => (await say('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true })).result?.value;
    await say('Runtime.enable'); await say('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await say('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?voorbeeld` });
    for (let i = 0; i < 900; i++) { await rust(100); if (await js("return !document.querySelector('.boot') && document.querySelector('main')?.innerText.length > 40")) break; }
    for (const s of SCREENS) {
      const at = wrong.length, r = await js(`location.hash = ${JSON.stringify(s)}; await new Promise(ok => setTimeout(ok, 450)); const v = document.querySelector('main'), t = v.innerText; return { hash: location.hash, tekst: t, breed: document.documentElement.scrollWidth, vreemd: /undefined|NaN|\\[object|Invalid Date/.exec(t)?.[0] ?? null, titel: document.querySelector('#title').textContent };`);
      assert.ok(r, `${s}: geen antwoord`); assert.deepEqual(wrong.slice(at), [], s); assert.ok(r.tekst.length > 40, `${s} is leeg`); assert.equal(r.vreemd, null, `${s} toont ${r.vreemd}`); assert.ok(r.breed <= 390, `${s} is te breed: ${r.breed}`); assert.ok(r.titel, `${s} heeft geen titel`);
    }
    assert.deepEqual(wrong, []); ws.close();
  } finally { browser.kill(); server.closeAllConnections?.(); server.close(); await Promise.race([gone, rust(3000)]); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch { /* tijdelijke map, ruimt het systeem op */ } }
});
