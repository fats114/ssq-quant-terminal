// 打印模板回归测试：内容清理 + 列对齐 + A4 PDF 生成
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
const port = 9334;
const userDir = path.join(os.tmpdir(), 'ssq_print_' + Date.now());

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=' + port, '--user-data-dir=' + userDir, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJson = u => new Promise((res, rej) => http.get(u, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej));

(async () => {
  let target;
  for (let i = 0; i < 40; i++) { try { const l = await getJson('http://127.0.0.1:' + port + '/json'); target = l.find(t => t.type === 'page'); if (target) break; } catch (e) {} await sleep(300); }
  const sock = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  let seq = 0; const pending = new Map(); const events = [];
  sock.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else events.push(m); };
  const send = (method, params) => new Promise(resolve => { const id = ++seq; pending.set(id, resolve); sock.send(JSON.stringify({ id, method, params: params || {} })); });
  const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.result && r.result.exceptionDetails) return { error: (r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description) || r.result.exceptionDetails.text }; return r.result && r.result.result ? r.result.result.value : undefined; };

  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url }); await sleep(2000);

  // 生成 20 注（固定种子）
  await ev(`document.getElementById('genN').value='20'; document.getElementById('genSeed').value='20261222'; document.getElementById('btnGen').click();`);
  await sleep(800);
  const genCount = await ev(`document.querySelectorAll('#genTable tr').length - 1`);
  console.log('generated rows:', genCount);
  await ev(`buildPrintSheet()`);

  // 内容检查
  const content = await ev(`(() => { const s = document.getElementById('printSheet'); return { html: s.innerHTML.length, text: s.innerText, rows: s.querySelectorAll('.ps-row').length, ballsPerRow: [...s.querySelectorAll('.ps-row')].map(r=>r.querySelectorAll('.ps-ball').length).join(','), hasStrategy: s.innerText.includes('策略'), hasSeed: s.innerText.includes('种子'), hasSum: s.innerText.includes('和值'), hasNote: s.innerText.includes('温馨提示') }; })()`);
  console.log('print content:', JSON.stringify({ ...content, text: content.text.replace(/\n+/g, ' | ').slice(0, 300) }));

  // 切到打印媒体并检查几何对齐
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  await sleep(300);
  const geo = await ev(`(() => {
    const rows = [...document.querySelectorAll('#printSheet .ps-row')];
    const all = rows.map(r => r.getBoundingClientRect());
    const lefts = [...new Set(all.map(q => Math.round(q.left)))];
    const cols = rows[0].querySelectorAll('.ps-ball').length;
    let aligned = true, maxDev = 0;
    for (const L of lefts) {
      const group = rows.filter((r, i) => Math.abs(all[i].left - L) < 1);
      const xs = group.map(r => [...r.querySelectorAll('.ps-ball')].map(b => { const q = b.getBoundingClientRect(); return Math.round(q.left * 10) / 10; }));
      for (let c = 0; c < cols; c++) { const arr = xs.map(row => row[c]); const dev = Math.max(...arr) - Math.min(...arr); if (dev > maxDev) maxDev = dev; if (dev > 0.5) aligned = false; }
    }
    const row = rows[0].getBoundingClientRect();
    const sheet = document.getElementById('printSheet').getBoundingClientRect();
    return { rows: rows.length, cols, columns: lefts.length, aligned, maxDev, rowWidth: Math.round(row.width*10)/10, sheetWidth: Math.round(sheet.width*10)/10 };
  })()`);
  console.log('geometry (print media):', JSON.stringify(geo));

  // 生成 A4 PDF
  const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, paperWidth: 8.27, paperHeight: 11.69, marginTop: 0.35, marginBottom: 0.35, marginLeft: 0.43, marginRight: 0.43 });
  const b64 = pdf.result && pdf.result.data;
  if (b64) {
    const buf = Buffer.from(b64, 'base64');
    const outPdf = path.join(os.tmpdir(), 'ssq_print_preview_test.pdf');
    fs.writeFileSync(outPdf, buf);
    const pages = (buf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
    console.log('PDF written:', outPdf, Math.round(buf.length / 1024) + 'KB', 'pages:', pages);
  } else {
    console.log('PDF failed:', JSON.stringify(pdf).slice(0, 300));
  }

  const excs = events.filter(e => e.method === 'Runtime.exceptionThrown');
  console.log('runtime exceptions:', excs.length);
  sock.close(); chrome.kill();

  // 断言
  if (!content || content.rows !== 20 || content.ballsPerRow.split(',').some(n => n !== '7')) { console.error('FAIL: print rows'); process.exit(1); }
  if (content.hasStrategy || content.hasSum || content.hasNote || content.hasSeed) { console.error('FAIL content still has removed items'); process.exit(1); }
  if (!geo || !geo.aligned || geo.cols !== 7 || geo.rows !== 20) { console.error('FAIL alignment'); process.exit(1); }
  console.log('PRINT TEST PASSED');
})().catch(e => { console.error('FAIL', e); try { chrome.kill(); } catch (_) {} process.exit(1); });
