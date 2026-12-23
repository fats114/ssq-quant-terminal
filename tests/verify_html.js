const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// 1) 检查 RAW_DATA 行数
const mData = html.match(/const RAW_DATA = `([\s\S]*?)`;/);
if (!mData) { console.error('FAIL: RAW_DATA not found'); process.exit(1); }
const lines = mData[1].split('\n').filter(l => l.trim());
console.log('[1] embedded data lines = ' + lines.length);
if (lines.length !== 3543) { console.error('FAIL: expect 3543'); process.exit(1); }

// 2) 提取所有 <script> 块并语法编译（不执行）
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
console.log('[2] script blocks = ' + scripts.length);
for (let i = 0; i < scripts.length; i++) {
  try {
    new Function(scripts[i]);
    console.log('    block ' + i + ' syntax OK (' + scripts[i].length + ' chars)');
  } catch (e) {
    console.error('FAIL block ' + i + ': ' + e.message);
    process.exit(1);
  }
}

// 3) 核心逻辑端到端（从 HTML 提取 core 重跑一次关键路径）
const coreSrc = scripts[0];
new Function(coreSrc)();
const SSQ = globalThis.SSQCore;
if (!SSQ || !SSQ.computeStats) { console.error('FAIL: SSQCore missing'); process.exit(1); }
const rows = [];
for (const l of lines) {
  const r = SSQ.parseLine(l);
  if (r) rows.push(r);
}
if (rows.length !== 3543) { console.error('FAIL: parse 3543 -> ' + rows.length); process.exit(1); }
const st = SSQ.computeStats(rows);
const gen = SSQ.generatePredictions({ n: 20, seed: 777, strategy: 'cold', stats: st, rows, histWindow: 800 });
if (gen.n !== 20 || new Set(gen.bets.map(b => b.reds.join(','))).size !== 20) { console.error('FAIL: cold gen'); process.exit(1); }
console.log('[3] cold-strategy 20 bets OK, sample: ' + gen.bets[0].reds.join(',') + ' +' + gen.bets[0].blue + ' T=' + gen.bets[0].total);
console.log('    total range: ' + Math.min(...gen.bets.map(b => b.total)) + '..' + Math.max(...gen.bets.map(b => b.total)));
console.log('\nHTML APP VERIFIED');