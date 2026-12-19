// 將全字庫 MapingTables.zip 轉成網頁用的 data/cns-map.js
// 用法：node tools/build-map.mjs <版本YYYY-MM-DD> <下載日期YYYY-MM-DD>
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const [version, fetched] = process.argv.slice(2);
if (!/^\d{4}-\d\d-\d\d$/.test(version ?? '') || !/^\d{4}-\d\d-\d\d$/.test(fetched ?? '')) {
  console.error('用法：node tools/build-map.mjs <版本YYYY-MM-DD> <下載日期YYYY-MM-DD>');
  process.exit(1);
}
const root = new URL('../', import.meta.url);
const zip = readFileSync(new URL('data/source/MapingTables.zip', root));

function* entries(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('不是有效的 ZIP 檔');
  let p = buf.readUInt32LE(e + 16);
  for (let i = buf.readUInt16LE(e + 10); i > 0; i--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const lo = buf.readUInt32LE(p + 42);
    const name = buf.toString('latin1', p + 46, p + 46 + nl);
    const start = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
    const raw = buf.subarray(start, start + size);
    yield [name, () => (method === 0 ? raw : inflateRawSync(raw)).toString('latin1')];
    p += 46 + nl + xl + cl;
  }
}
const files = new Map(entries(zip));
function table(name) {
  if (!files.has(name)) throw new Error('ZIP 內找不到 ' + name);
  return files.get(name)().split(/\r?\n/).filter(Boolean).map((line) => {
    const m = /^([0-9]+)-([0-9A-F]{4})\t([0-9A-F]{4,6})$/.exec(line.trim());
    if (!m) throw new Error(`${name} 格式不符：${line}`);
    return [Number(m[1]) * 65536 + parseInt(m[2], 16), parseInt(m[3], 16)];
  });
}

const pairs = [];          // [Unicode, CNS]
const toUni = new Map();   // CNS -> [Unicode]
for (const n of ['BMP', '2', '3', '15']) {
  for (const [cns, u] of table(`Unicode/CNS2UNICODE_Unicode ${n}.txt`)) {
    pairs.push([u, cns]);
    toUni.set(cns, [...(toUni.get(cns) ?? []), u]);
  }
}
pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

const big5e = [];          // [Unicode, Big5E]
let orphan = 0;
for (const [cns, code] of table('Big5/CNS2BIG5_Big5E.txt')) {
  const us = toUni.get(cns);
  if (!us) orphan++;
  for (const u of us ?? []) big5e.push([u, code]);
}
big5e.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

// 每組「Unicode 差值,對照碼」皆為 36 進位；差值為 1 時省略
const pack = (list) => {
  let prev = 0;
  return list.map(([u, c]) => {
    const d = u - prev; prev = u;
    return (d === 1 ? '' : d.toString(36)) + ',' + c.toString(36);
  }).join(' ');
};
const meta = {
  version, fetched, cnsCount: pairs.length, big5eCount: big5e.length,
  sha256: createHash('sha256').update(zip).digest('hex'),
};
writeFileSync(new URL('data/cns-map.js', root),
  '// 由 tools/build-map.mjs 產生，請勿手動修改。\n' +
  '// 資料來源：數位發展部，CNS11643 中文標準交換碼全字庫，https://www.cns11643.gov.tw\n' +
  '// 授權：政府資料開放授權條款第 1 版\n' +
  `window.CNS_MAP=${JSON.stringify({ ...meta, cns: pack(pairs), big5e: pack(big5e) })};\n`);
const multi = pairs.filter((p, i) => i && pairs[i - 1][0] === p[0]).length;
console.log({ ...meta, 一個Unicode對多個CNS: multi, 一個CNS對多個Unicode: [...toUni.values()].filter((v) => v.length > 1).length, Big5E無Unicode: orphan });
