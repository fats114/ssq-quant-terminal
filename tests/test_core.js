const fs = require('fs');
const path = require('path');
const core = require('../src/core.js');

const text = fs.readFileSync(path.join(__dirname, '..', 'data', 'ssq_dataset.txt'), 'utf8');

// 1) 解析内置数据集
const { rows, errors } = core.parseImport(text);
console.log('[1] parseImport: rows=' + rows.length + ' errors=' + errors.length);
if (rows.length !== 3543) { console.error('FAIL: expected 3543 rows, got ' + rows.length); process.exit(1); }
const head = rows[0], tail = rows[rows.length - 1];
console.log('    first=' + head.code + ' ' + head.red.join(',') + ' +' + head.blue);
console.log('    last =' + tail.code + ' ' + tail.red.join(',') + ' +' + tail.blue + ' (' + tail.date + ')');
if (tail.code !== '2026146' || tail.blue !== 14) { console.error('FAIL: latest draw mismatch'); process.exit(1); }

// 2) 统计画像
const stats = core.computeStats(rows);
console.log('[2] stats: n=' + stats.n + ' sumP25/P50/P75=' + stats.sumP25 + '/' + stats.sumP50 + '/' + stats.sumP75);
console.log('    modalOdd=' + stats.modalOdd + ' pairDist(0/1/2+)=' + stats.pairDist.zero + '/' + stats.pairDist.one + '/' + stats.pairDist.twoPlus + ' modalPair=' + stats.modalPair + ' second=' + stats.secondPair);
console.log('    redOmit max: ball=' + stats.redOmit.indexOf(Math.max(...stats.redOmit.slice(1))) + ' omit=' + Math.max(...stats.redOmit.slice(1)));
console.log('    blueOmit max: ' + Math.max(...stats.blueOmit.slice(1)) + ' nextDraw=' + core.nextDrawDate(stats.lastDate));
if (stats.modalOdd !== 3) { console.error('FAIL: modalOdd expected 3, got ' + stats.modalOdd); process.exit(1); }
if (stats.sumP50 < 95 || stats.sumP50 > 105) { console.error('FAIL: sumP50 out of expected range: ' + stats.sumP50); process.exit(1); }

// 3) 生成 20 注（均衡策略，固定种子，校验唯一性/合法性/无大撞号）
console.time('[3] generate20');
const gen = core.generatePredictions({ n: 20, seed: 20261222, strategy: 'balanced', stats, rows, histWindow: 800 });
console.timeEnd('[3] generate20');
console.log('    generated n=' + gen.n + ' seed=' + gen.seed + ' strategy=' + gen.strategy);
const keys = new Set();
let bad = 0;
for (const b of gen.bets) {
  if (!core.isValidTicket(b.reds, b.blue)) { bad++; console.error('FAIL: invalid ticket ' + JSON.stringify(b.reds)); }
  const k = b.reds.join(',');
  if (keys.has(k)) { bad++; console.error('FAIL: duplicate reds ' + k); }
  keys.add(k);
  if (b.overlap >= 5) { bad++; console.error('FAIL: overlap>=5 ' + k); }
}
if (bad) process.exit(1);
const totals = gen.bets.map(b => b.total);
console.log('    total range: ' + Math.min(...totals) + '..' + Math.max(...totals) + '  sample bet0: ' + gen.bets[0].reds.join(',') + ' +' + gen.bets[0].blue + ' T=' + gen.bets[0].total);

// 4) 三种策略各生成 10 注
for (const st of ['balanced', 'cold', 'hot']) {
  const g = core.generatePredictions({ n: 10, seed: 42, strategy: st, stats, rows, histWindow: 800 });
  const uniq = new Set(g.bets.map(b => b.reds.join(','))).size;
  console.log('[4] strategy=' + st + ' n=' + g.n + ' unique=' + uniq);
  if (uniq !== g.n) { console.error('FAIL: dup under ' + st); process.exit(1); }
}

// 5) 回测自检
console.time('[5] backtest');
const bt = core.backtest(rows, 5, 150);
console.timeEnd('[5] backtest');
console.log('    avgRankPct=' + bt.avgRankPct + ' verdict=' + bt.verdict + ' results=' + bt.results.length);
for (const r of bt.results) console.log('      ' + r.code + ' actual=' + r.reds + '+' + r.blue + ' rankPct=' + r.rankPct + '%');

// 6) 导入格式兼容性
const jsonSample = JSON.stringify({ year: 2026, data: [{ code: '2026201', date: '2026-12-30', red: [1, 5, 9, 16, 28, 33], blue: 7 }] });
const jr = core.parseImport(jsonSample);
if (jr.rows.length !== 1 || jr.rows[0].red.join(',') !== '1,5,9,16,28,33') { console.error('FAIL: json import'); process.exit(1); }
const csvSample = 'issue,date,red1,red2,red3,red4,red5,red6,blue\n2026202,2026-12-31,02,07,11,18,24,30,09';
const cr = core.parseImport(csvSample);
if (cr.rows.length !== 1 || cr.rows[0].blue !== 9) { console.error('FAIL: csv import'); process.exit(1); }
const tx = core.parseImport('2026203 03 08 15 22 28 31 + 14');
if (tx.rows.length !== 1 || tx.rows[0].red.join(',') !== '3,8,15,22,28,31') { console.error('FAIL: text import'); process.exit(1); }
// 合并去重
const merged = core.mergeRows(rows.slice(0, 100), [{ code: rows[50].code, date: '', red: [1, 2, 3, 4, 5, 6], blue: 1 }]);
if (merged.length !== 100 || merged[50].blue !== 1) { console.error('FAIL: merge override'); process.exit(1); }
console.log('[6] import types (json/csv/text) + merge override: OK');

console.log('\nALL TESTS PASSED');
process.exit(0);