// Headless Chrome + CDP 端到端测试：验证"更新数据"和"快速录入"两条路径
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const cands = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
  ];
  for (const p of cands) if (fs.existsSync(p)) return p;
  console.error('未找到 Chrome/Edge，请设置环境变量 CHROME_PATH'); process.exit(1);
}
const CHROME = findChrome();
const url = 'file:///' + path.join(__dirname, '..', 'index.html').replace(/\\/g, '/');
const port = 9333;
const userDir = path.join(os.tmpdir(), 'ssq_cdp_' + Date.now());

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=' + port, '--user-data-dir=' + userDir, '--allow-file-access-from-files',
  'about:blank'
], { stdio: 'ignore' });

function getJson(u) {
  return new Promise((resolve, reject) => {
    http.get(u, res => {
      let d = ''; res.on('data', c => d += c); res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  let target = null;
  for (let i = 0; i < 40; i++) {
    try { const list = await getJson('http://127.0.0.1:' + port + '/json'); target = list.find(t => t.type === 'page'); if (target) break; } catch (e) {}
    await sleep(300);
  }
  if (!target) throw new Error('Chrome CDP not ready');

  const sock = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  let seq = 0; const pending = new Map();
  const events = [];
  sock.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else events.push(m);
  };
  const send = (method, params) => new Promise(resolve => {
    const id = ++seq; pending.set(id, resolve); sock.send(JSON.stringify({ id, method, params: params || {} }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) return { error: r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description || r.result.exceptionDetails.text };
    return { value: r.result && r.result.result ? r.result.result.value : undefined };
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Page.navigate', { url });
  await sleep(2500);

  const errors = events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params.exceptionDetails.exception ? e.params.exceptionDetails.exception.description : e.params.exceptionDetails.text);
  console.log('runtime exceptions on load:', errors.length ? errors : 'none');

  // 初始状态
  let r = await evaluate(`(() => ({rows: DB.rows.length, last: DB.rows[DB.rows.length-1].code, ssq: typeof SSQCore, title: document.title}))()`);
  console.log('initial state:', JSON.stringify(r.value || r));

  // 覆盖 alert，避免弹窗阻塞
  await evaluate(`window.__alerts=[]; window.alert=function(m){window.__alerts.push(String(m));};`);

  // ---- 测试 1：更新数据输入框 ----
  r = await evaluate(`(() => {
    const ta = document.getElementById('pasteArea');
    ta.value = '2026147|09,10,17,19,29,33|12';
    ta.dispatchEvent(new Event('input', {bubbles:true}));
    return { previewHidden: document.getElementById('importPreview').classList.contains('hide'), previewText: document.getElementById('importPreview').innerText, mergeDisabled: document.getElementById('btnMerge').disabled };
  })()`);
  console.log('TEST1 after input:', JSON.stringify(r.value || r));
  r = await evaluate(`(() => { document.getElementById('btnMerge').click(); return { rows: DB.rows.length, last: DB.rows[DB.rows.length-1], alerts: window.__alerts, summary: document.getElementById('dataSummary').innerText.slice(0,200) }; })()`);
  console.log('TEST1 after merge click:', JSON.stringify(r.value || r));
  if (!r.value || r.value.rows !== 3544 || r.value.last.code !== '2026147') { console.error('FAIL: merge did not add 2026147'); process.exit(1); }
  if (!r.value.alerts.some(a => a.includes('新增 1 期'))) { console.error('FAIL: merge alert'); process.exit(1); }

  // ---- 测试 2：快速录入 ----
  r = await evaluate(`(() => {
    const c = document.getElementById('qkCode'), n = document.getElementById('qkNums');
    c.value='2026148'; n.value='03 08 15 22 28 31 + 09';
    document.getElementById('btnQuick').click();
    return { rows: DB.rows.length, last: DB.rows[DB.rows.length-1], alerts: window.__alerts };
  })()`);
  console.log('TEST2 quick add:', JSON.stringify(r.value || r));
  if (!r.value || r.value.rows !== 3545 || r.value.last.code !== '2026148') { console.error('FAIL: quick add'); process.exit(1); }

  // ---- 持久化：localStorage ----
  r = await evaluate(`(() => { const s = localStorage.getItem('ssq_db_v1'); const o = JSON.parse(s||'{}'); return { stored: o.rows ? o.rows.length : 0, lastStored: o.rows ? o.rows[o.rows.length-1].code : null }; })()`);
  console.log('TEST3 localStorage:', JSON.stringify(r.value || r));

  const postErrors = events.filter(e => e.method === 'Runtime.exceptionThrown');
  // 再刷新页面看是否保留
  await send('Page.reload');
  await sleep(2000);
  r = await evaluate(`(() => ({rows: DB.rows.length, last: DB.rows[DB.rows.length-1].code}))()`);
  console.log('TEST4 after reload:', JSON.stringify(r.value || r));
  if (!r.value || r.value.rows !== 3545 || r.value.last !== '2026148') { console.error('FAIL: persistence after reload'); process.exit(1); }
  if (postErrors.length) { console.error('FAIL: runtime exceptions'); process.exit(1); }
  console.log('E2E PASSED');

  console.log('total runtime exceptions:', postErrors.length);
  postErrors.forEach(e => console.log('  EXC:', JSON.stringify(e.params.exceptionDetails).slice(0, 500)));

  sock.close();
  chrome.kill();
})().catch(e => { console.error('FAIL', e); try { chrome.kill(); } catch (_) {} process.exit(1); });
