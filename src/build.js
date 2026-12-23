// 构建脚本：把 src/core.js 与 data/ssq_dataset.txt 注入 src/app_template.html，生成根目录 index.html
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const template = read('src/app_template.html');
const core = read('src/core.js');
const data = read('data/ssq_dataset.txt').replace(/\r\n/g, '\n').trim();
let html = template.replace('/*__CORE_JS__*/', core).replace('/*__SSQ_DATA__*/', data);
if (html.includes('/*__CORE_JS__*/') || html.includes('/*__SSQ_DATA__*/')) { console.error('FAIL: placeholder left unreplaced'); process.exit(1); }
fs.writeFileSync(path.join(root, 'index.html'), html, 'utf8');
console.log('built index.html -', Math.round(Buffer.byteLength(html, 'utf8') / 1024) + ' KB');
