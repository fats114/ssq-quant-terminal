/*
 * 双色球量化分析核心算法（纯逻辑，无 DOM 依赖）
 * 设计原则（诚实优先）：
 *   1. 本算法不预测随机事件：每注中奖概率恒为 1/17,721,088。
 *   2. 算法做两件真实存在的事：
 *      a) 结构契合 —— 让输出号码的结构贴近历史开奖的主流形态（和值带/奇偶比/区间/连号）；
 *      b) 避挤优化 —— 混入冷号与被大众冷落的结构，撞票时少分奖。
 *   3. 一切"打分"都是可解释的启发式，任何分数都不代表更高的中奖概率。
 */
(function (global) {
  'use strict';

  // ---------- 基础工具 ----------

  // 可复现随机数生成器 (mulberry32)
  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sum(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i]; return s; }

  function countPairs(reds) { // 相邻对（连号）对数
    let p = 0;
    for (let i = 0; i < 5; i++) if (reds[i + 1] - reds[i] === 1) p++;
    return p;
  }

  function isValidTicket(reds, blue) {
    if (!Array.isArray(reds) || reds.length !== 6) return false;
    const s = new Set(reds);
    if (s.size !== 6) return false;
    for (const r of reds) if (!Number.isInteger(r) || r < 1 || r > 33) return false;
    return Number.isInteger(blue) && blue >= 1 && blue <= 16;
  }

  // ---------- 数据解析（兼容三种格式：仓库 JSON / CSV / 纯文本行） ----------

  // 从一行文本提取：期号、日期、7 个号码（6 红 + 1 蓝置尾）
  function parseLine(line) {
    const t = String(line).trim();
    if (!t || t.charAt(0) === '#') return null;
    let code = null, date = null;
    const mCode = t.match(/(20\d{5})/);
    if (mCode) code = mCode[1];
    const mDate = t.match(/(\d{4}-\d{2}-\d{2})/);
    if (mDate) date = mDate[1];
    // 去掉期号与日期后，扫出全部 1-2 位数字
    let rest = t;
    if (code) rest = rest.replace(code, ' ');
    if (date) rest = rest.replace(date, ' ');
    const nums = [];
    const re = /\d{1,2}/g;
    let mm;
    while ((mm = re.exec(rest)) !== null) {
      const v = parseInt(mm[0], 10);
      if (!isNaN(v)) nums.push(v);
    }
    if (nums.length < 7 || !code) return null;
    const blue = nums[nums.length - 1];
    const reds = nums.slice(0, 6).slice().sort((a, b) => a - b);
    if (!isValidTicket(reds, blue)) return null;
    return { code, date: date || '', red: reds, blue };
  }

  // 解析仓库年份 JSON：{"year":2026,"data":[{"code","date","red":[..],"blue"}]} 或裸数组
  function parseYearJson(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { return { rows: [], errors: ['JSON 解析失败: ' + e.message] }; }
    let arr = null;
    if (Array.isArray(obj)) arr = obj;
    else if (obj && Array.isArray(obj.data)) arr = obj.data;
    else if (obj && typeof obj === 'object') {
      for (const k of Object.keys(obj)) {
        const v = obj[k];
        if (Array.isArray(v)) { arr = v; break; }
        if (v && Array.isArray(v.data)) { arr = v.data; break; }
      }
    }
    if (!arr) return { rows: [], errors: ['未识别 JSON 结构（需含 data 数组）'] };
    const rows = [], errors = [];
    arr.forEach(function (d, i) {
      if (!d) { errors.push('第' + (i + 1) + '条为空'); return; }
      const code = String(d.code || d.issue || '');
      if (!/^20\d{5}$/.test(code)) { errors.push('第' + (i + 1) + '条期号缺失'); return; }
      let reds = Array.isArray(d.red) ? d.red : (Array.isArray(d.reds) ? d.reds : null);
      let blue = Number.isInteger(d.blue) ? d.blue : (Number.isInteger(d.back) ? d.back : null);
      if (d.winning && d.winning.red && d.winning.blue) { reds = reds || d.winning.red; blue = blue || d.winning.blue; }
      if (!Array.isArray(reds)) { errors.push(code + ' 红球字段缺失'); return; }
      reds = reds.map(Number).sort((a, b) => a - b);
      if (!isValidTicket(reds, blue)) { errors.push(code + ' 号码不合法'); return; }
      rows.push({ code, date: String(d.date || ''), red: reds, blue });
    });
    return { rows, errors };
  }

  // 智能导入：先试 JSON，失败则按行解析
  function parseImport(text) {
    const t = String(text || '').trim();
    if (!t) return { rows: [], errors: ['输入为空'] };
    if (t.charAt(0) === '{' || t.charAt(0) === '[') {
      const r = parseYearJson(t);
      if (r.rows.length > 0) return r;
    }
    const rows = [], errors = [];
    const lines = t.split(/\r?\n/);
    lines.forEach(function (ln, i) {
      if (/期号|开奖|issue|red1/i.test(ln) && /蓝|blue/i.test(ln)) return; // CSV 表头
      const row = parseLine(ln);
      if (row) rows.push(row);
      else if (ln.trim() && ln.trim().charAt(0) !== '#') errors.push('第' + (i + 1) + '行无法解析: ' + ln.trim().slice(0, 40));
    });
    return { rows, errors };
  }

  // 合并去重：按期号覆盖，code 升序
  function mergeRows(existing, incoming) {
    const map = new Map();
    existing.forEach(r => map.set(r.code, r));
    incoming.forEach(r => map.set(r.code, r)); // 新数据覆盖同号旧值
    const out = Array.from(map.values());
    out.sort((a, b) => (a.code < b.code ? -1 : 1));
    return out;
  }

  // ---------- 统计画像 ----------

  function percentile(sorted, q) {
    if (!sorted.length) return 0;
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
    return sorted[idx];
  }

  function computeStats(rows) {
    if (!rows || rows.length < 50) throw new Error('数据不足（至少 50 期）');
    const n = rows.length;
    const redFreq = new Array(34).fill(0);
    const blueFreq = new Array(17).fill(0);
    const sums = [];
    const oddDist = new Array(7).fill(0);
    let pairZero = 0, pairOne = 0, pairTwoPlus = 0;
    let zone222 = 0, zoneOk = 0;
    const last = rows[n - 1];

    for (const row of rows) {
      let odd = 0;
      for (const r of row.red) { redFreq[r]++; if (r % 2 === 1) odd++; }
      oddDist[odd]++;
      blueFreq[row.blue]++;
      const s = sum(row.red);
      sums.push(s);
      const p = countPairs(row.red);
      if (p === 0) pairZero++; else if (p === 1) pairOne++; else pairTwoPlus++;
      let z1 = 0, z2 = 0, z3 = 0;
      for (const r of row.red) { if (r <= 11) z1++; else if (r <= 22) z2++; else z3++; }
      if (z1 === 2 && z2 === 2 && z3 === 2) zone222++;
      else if (z1 >= 1 && z2 >= 1 && z3 >= 1 && z1 <= 3 && z2 <= 3 && z3 <= 3) zoneOk++;
    }

    // 遗漏：从最新一期向前找
    const redOmit = new Array(34).fill(-1);
    const blueOmit = new Array(17).fill(-1);
    for (let i = n - 1; i >= 0; i--) {
      const row = rows[i];
      for (const r of row.red) if (redOmit[r] === -1) redOmit[r] = n - 1 - i;
      if (blueOmit[row.blue] === -1) blueOmit[row.blue] = n - 1 - i;
    }

    const sortedSums = sums.slice().sort((a, b) => a - b);
    const sumP10 = percentile(sortedSums, 0.10), sumP25 = percentile(sortedSums, 0.25);
    const sumP50 = percentile(sortedSums, 0.50), sumP75 = percentile(sortedSums, 0.75);
    const sumP90 = percentile(sortedSums, 0.90);

    // 连号类别模态
    const pairCats = [['0', pairZero], ['1', pairOne], ['2+', pairTwoPlus]];
    pairCats.sort((a, b) => b[1] - a[1]);
    const modalPair = parseInt(pairCats[0][0] === '2+' ? '2' : pairCats[0][0], 10);
    const secondPair = parseFloat(pairCats[1][0] === '2+' ? '2' : pairCats[1][0]);

    // 奇偶模态
    let modalOdd = 3, bestOdd = -1;
    for (let o = 0; o <= 6; o++) if (oddDist[o] > bestOdd) { bestOdd = oddDist[o]; modalOdd = o; }

    // 冷号集合：红球频次最低 8 个；蓝球按遗漏排
    const redRank = [];
    for (let r = 1; r <= 33; r++) redRank.push([r, redFreq[r]]);
    redRank.sort((a, b) => a[1] - b[1]);
    const coldRedSet = new Set(redRank.slice(0, 8).map(x => x[0]));
    const blueRank = [];
    for (let b = 1; b <= 16; b++) blueRank.push([b, blueOmit[b]]);
    blueRank.sort((a, b) => b[1] - a[1]);
    const coldBlueTop5 = blueRank.slice(0, 5).map(x => x[0]);
    const coldBlueTop10 = blueRank.slice(0, 10).map(x => x[0]);

    return {
      n, lastIssue: last.code, lastDate: last.date || '',
      redFreq, blueFreq, redOmit, blueOmit,
      sumP10, sumP25, sumP50, sumP75, sumP90,
      oddDist, modalOdd,
      pairDist: { zero: pairZero, one: pairOne, twoPlus: pairTwoPlus },
      modalPair, secondPair,
      zoneDist: { p222: zone222, ok: zoneOk, n },
      coldRedSet, coldBlueTop5, coldBlueTop10,
      sums
    };
  }

  // 下一开奖日预测：从最后一期日期起，取其后第一个周二/四/日（本地时区）
  function nextDrawDate(lastDate) {
    const d = lastDate ? new Date(lastDate + 'T00:00:00') : new Date();
    d.setHours(12, 0, 0, 0);
    let guard = 0;
    do { d.setDate(d.getDate() + 1); guard++; } while (guard < 10 && [2, 4, 0].indexOf(d.getDay()) === -1);
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + dd;
  }

  // 全量历史 Set（撞号检查，可限窗口）
  function buildHistSets(rows, windowSize) {
    const list = rows.slice(-(windowSize || rows.length));
    return list.map(r => new Set(r.red));
  }

  // ---------- 单注打分（可解释启发式） ----------

  function scoreCandidate(reds, blue, stats, histSets) {
    const s = sum(reds);
    const sSum = (s >= stats.sumP25 && s <= stats.sumP75) ? 3
      : (s >= stats.sumP10 && s <= stats.sumP90) ? 2 : 1;
    const odd = reds.filter(x => x % 2 === 1).length;
    const sOdd = odd === stats.modalOdd ? 3 : (odd === 2 || odd === 4) ? 2 : (odd === 1 || odd === 5) ? 1 : 0;
    let z1 = 0, z2 = 0, z3 = 0;
    for (const r of reds) { if (r <= 11) z1++; else if (r <= 22) z2++; else z3++; }
    const sZone = (z1 === 2 && z2 === 2 && z3 === 2) ? 3
      : (z1 >= 1 && z2 >= 1 && z3 >= 1 && z1 <= 3 && z2 <= 3 && z3 <= 3) ? 2
      : (z1 === 4 || z2 === 4 || z3 === 4) ? 1 : 0;
    const p = countPairs(reds);
    const sPair = p === stats.modalPair ? 3 : p === stats.secondPair ? 2 : 1;
    let coldCount = 0;
    for (const r of reds) if (stats.coldRedSet.has(r)) coldCount++;
    const sCold = Math.min(2, coldCount);
    const sBlue = stats.coldBlueTop5.indexOf(blue) >= 0 ? 2
      : stats.coldBlueTop10.indexOf(blue) >= 0 ? 1 : 0;
    let overlap = 0;
    if (histSets && histSets.length) {
      let mx = 0;
      for (const set of histSets) {
        let o = 0;
        for (const r of reds) if (set.has(r)) o++;
        if (o > mx) mx = o;
      }
      overlap = mx;
    }
    const pen = overlap >= 5 ? -4 : 0;
    const total = sSum + sOdd + sZone + sPair + sCold + sBlue + pen;
    return {
      reds: reds.slice(), blue, sum: s, odd, zones: [z1, z2, z3], pairs: p, overlap,
      score: { sSum, sOdd, sZone, sPair, sCold, sBlue, pen },
      total
    };
  }

  // ---------- 生成器 ----------

  function ballWeights(stats, strategy) {
    const wr = new Array(34).fill(1), wb = new Array(17).fill(1);
    if (strategy === 'cold') {
      let fmax = 0, fmin = 99999;
      for (let r = 1; r <= 33; r++) { if (stats.redFreq[r] > fmax) fmax = stats.redFreq[r]; if (stats.redFreq[r] < fmin) fmin = stats.redFreq[r]; }
      const span = Math.max(1, fmax - fmin);
      for (let r = 1; r <= 33; r++) wr[r] = 1 + 3 * (fmax - stats.redFreq[r]) / span;
      let omax = 0;
      for (let b = 1; b <= 16; b++) if (stats.blueOmit[b] > omax) omax = stats.blueOmit[b];
      for (let b = 1; b <= 16; b++) wb[b] = 1 + 3 * stats.blueOmit[b] / Math.max(1, omax);
    } else if (strategy === 'hot') {
      let fmax = 0, fmin = 99999;
      for (let r = 1; r <= 33; r++) { if (stats.redFreq[r] > fmax) fmax = stats.redFreq[r]; if (stats.redFreq[r] < fmin) fmin = stats.redFreq[r]; }
      const span = Math.max(1, fmax - fmin);
      for (let r = 1; r <= 33; r++) wr[r] = 1 + 3 * (stats.redFreq[r] - fmin) / span;
      for (let b = 1; b <= 16; b++) wb[b] = 1 + 3 * stats.blueFreq[b] / Math.max(1, (function () { let m = 0; for (let x = 1; x <= 16; x++) if (stats.blueFreq[x] > m) m = stats.blueFreq[x]; return m; })());
    }
    return { wr, wb };
  }

  function weightedPick1(rng, n, weights) {
    const pool = [];
    for (let i = 1; i <= n; i++) {
      const w = Math.max(1, Math.round((weights[i] || 1) * 10));
      for (let k = 0; k < w; k++) pool.push(i);
    }
    return pool[Math.floor(rng() * pool.length)];
  }

  function weightedPick6(rng, n, weights) {
    const out = [], pool = [];
    for (let i = 1; i <= n; i++) {
      const w = Math.max(1, Math.round((weights[i] || 1) * 10));
      for (let k = 0; k < w; k++) pool.push(i);
    }
    while (out.length < 6) {
      const idx = Math.floor(rng() * pool.length);
      const v = pool[idx];
      if (out.indexOf(v) === -1) out.push(v);
      pool.splice(idx, 1);
    }
    return out.sort((a, b) => a - b);
  }

  function generatePredictions(opts) {
    const nBets = Math.min(100, Math.max(1, opts.n || 5));
    const seed = (opts.seed === undefined || opts.seed === null || opts.seed === '') ? Math.floor(Math.random() * 1e9) : Math.floor(Number(opts.seed)) || 1;
    const strategy = opts.strategy === 'cold' || opts.strategy === 'hot' ? opts.strategy : 'balanced';
    const stats = opts.stats;
    const rng = makeRng(seed);
    const { wr, wb } = ballWeights(stats, strategy);
    const histSets = buildHistSets(opts.rows, opts.histWindow || 800);

    const sampleCount = Math.max(400, nBets * 60);
    const best = new Map(); // redKey -> candidate（同红球组合只留最高分）
    for (let i = 0; i < sampleCount; i++) {
      const reds = weightedPick6(rng, 33, wr);
      const s = sum(reds);
      if (s < 60 || s > 150) continue;
      if (countPairs(reds) > 3) continue;
      const blue = weightedPick1(rng, 16, wb);
      const key = reds.join(',');
      const c = scoreCandidate(reds, blue, stats, histSets);
      if (!best.has(key) || best.get(key).total < c.total) best.set(key, c);
    }
    const pool = Array.from(best.values()).sort((a, b) => (b.total - a.total) || (a.overlap - b.overlap));

    // 贪心选择 + 模式多样性 + 蓝球封顶
    const picks = [];
    const redKeys = new Set();
    const blueCount = new Array(17).fill(0);
    const patternCount = new Map();
    const blueCap = Math.max(1, Math.ceil(nBets / 16)) + 1;
    let capRelaxed = false;

    while (picks.length < nBets) {
      let chosen = null, chosenScore = -Infinity;
      for (const c of pool) {
        const key = c.reds.join(',');
        if (redKeys.has(key)) continue;
        if (!capRelaxed && blueCount[c.blue] >= blueCap) continue;
        const pat = c.odd + ':' + c.zones.join('');
        const used = patternCount.get(pat) || 0;
        const adj = c.total + 0.4 - Math.min(2, used) * 0.25;
        if (adj > chosenScore) { chosenScore = adj; chosen = c; }
      }
      if (!chosen) {
        if (!capRelaxed) { capRelaxed = true; continue; }
        break; // 池子耗尽（n 很大时）
      }
      redKeys.add(chosen.reds.join(','));
      blueCount[chosen.blue]++;
      const pat = chosen.odd + ':' + chosen.zones.join('');
      patternCount.set(pat, (patternCount.get(pat) || 0) + 1);
      picks.push(chosen);
    }
    return { bets: picks, seed, n: picks.length, strategy };
  }

  // ---------- 回测自检：模型对"下一期真实开奖"的排序，是否与随机无异 ----------

  function backtest(rows, K, samplesPerDraw) {
    const k = Math.min(K || 20, Math.max(1, rows.length - 320));
    const S = samplesPerDraw || 150;
    if (k < 1) throw new Error('历史数据不足，无法回测');
    const results = [];
    let percentSum = 0;
    for (let i = rows.length - k; i < rows.length; i++) {
      const before = rows.slice(0, i);
      if (before.length < 300) continue;
      const stats = computeStats(before);
      const histSets = buildHistSets(before, 800);
      const actual = rows[i];
      const aScore = scoreCandidate(actual.red.slice().sort((x, y) => x - y), actual.blue, stats, histSets);
      const rng = makeRng(1000 + i);
      const { wr, wb } = ballWeights(stats, 'balanced');
      let below = 0, equal = 0;
      for (let s = 0; s < S; s++) {
        const reds = weightedPick6(rng, 33, wr);
        if (sum(reds) < 60 || sum(reds) > 150) { s--; continue; }
        const blue = 1 + Math.floor(rng() * 16);
        const t = scoreCandidate(reds, blue, stats, histSets).total;
        if (t < aScore.total) below++;
        else if (t === aScore.total) equal++;
      }
      const pct = (below + 0.5 * equal) / S;
      percentSum += pct;
      results.push({
        code: actual.code, reds: actual.red.join(','), blue: actual.blue,
        actualTotal: aScore.total, rankPct: Math.round(pct * 100)
      });
    }
    const avg = results.length ? Math.round((percentSum / results.length) * 100) : 0;
    // 期望 50%；小样本波动大，正常带放宽到 30–70
    return { results, avgRankPct: avg, verdict: avg >= 30 && avg <= 70 ? '正常' : (avg < 30 ? '偏低' : '偏高') };
  }

  const api = {
    makeRng, countPairs, isValidTicket, parseLine, parseYearJson, parseImport,
    mergeRows, computeStats, nextDrawDate, buildHistSets, scoreCandidate,
    generatePredictions, backtest, ballWeights, weightedPick6, sum
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SSQCore = api;
})(typeof window !== 'undefined' ? window : globalThis);