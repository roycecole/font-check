import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../js/encoding.js';
globalThis.window = {};
new Function('window', readFileSync(new URL('../data/cns-map.js', import.meta.url), 'utf8'))(window);
Enc.loadCns(window.CNS_MAP);
const d = (c) => Enc.describe(c.codePointAt(0));
const text = (r) => [...r.cps.subarray(0, r.n)].map((c) => String.fromCodePoint(c)).join('');

test('常用字', () => {
  const x = d('一');
  assert.deepEqual([x.unicode, x.utf8, x.utf16, x.big5, x.cns, x.nvarchar, x.varchar, x.varcharUtf8, x.nchar, x.literal],
    ['U+4E00', 'E4 B8 80', '4E00', 'A440', ['1-4421'], '0x004E', '0xA440', '0xE4B880', 'NCHAR(19968)', "N'一'"]);
});
test('擴充字', () => {
  const x = d('𠀀');
  assert.deepEqual([x.utf8, x.utf16, x.big5, x.nvarchar, x.varchar], ['F0 A0 80 80', 'D840 DC00', null, '0x40D800DC', null]);
  assert.equal(Enc.fromString('𠀀').n, 1);
});
test('一字兩碼與倚天字', () => {
  assert.deepEqual(['碁', '十', '卅', '═', '╭', '€', 'A'].map((c) => d(c).big5), ['F9D6', 'A451', 'A4CA', 'F9F9', 'A27E', 'A3E1', '41']);
});
test('香港增補字不得混入', () => {
  assert.equal(d('𠕇').big5, null);
  const r = Enc.decode(Uint8Array.of(0xfa, 0x40), 'big5', 0);
  assert.equal(r.cps[0], 0xe000); assert.equal(Enc.describe(r.cps[0], r.srcs[0]).uda, true);
});
test('造字區邊界', () => {
  assert.deepEqual([0xfa40, 0xfefe, 0x8e40, 0xa0fe, 0x8140, 0x8dfe, 0xc6a1, 0xc8fe].map(Enc.udaToUnicode),
    [0xe000, 0xe310, 0xe311, 0xeeb7, 0xeeb8, 0xf6b0, 0xf6b1, 0xf848]);
});
test('重複碼保留檔案原始碼位', () => {
  const r = Enc.decode(Uint8Array.of(0xa2, 0xcc), 'big5', 0);
  assert.equal(Enc.describe(r.cps[0], r.srcs[0]).big5, 'A2CC');
});
test('五種檔案格式結果一致', () => {
  const s = '中文A，碁\n';
  const le = Buffer.from(s, 'utf16le'), be = Buffer.from(le).swap16();
  const b5 = Buffer.concat([...s].map((c) => Buffer.from(d(c).big5, 'hex')));
  const cases = [[Buffer.from(s), 'utf-8'], [Buffer.from('\ufeff' + s), 'utf-8'], [Buffer.concat([Buffer.from([0xff, 0xfe]), le]), 'utf-16le'],
    [Buffer.concat([Buffer.from([0xfe, 0xff]), be]), 'utf-16be'], [b5, 'big5']];
  for (const [b, enc] of cases) { const x = Enc.detect(b); assert.equal(x.enc, enc); assert.equal(text(Enc.decode(b, x.enc, x.start)), s); }
});
test('損壞的 UTF-8 列出位置', () => {
  const r = Enc.decode(Uint8Array.of(0x41, 0xe4, 0xb8, 0x42), 'utf-8', 0);
  assert.deepEqual([...r.cps.subarray(0, r.n)], [0x41, -1, -1, 0x42]); assert.equal(r.offs[1], 1);
  for (const bad of [[0xc0, 0x80], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xe0, 0x80, 0x80]]) assert.equal(Enc.detect(Uint8Array.from([...bad, 0xff])).enc, null);
});
test('UTF-8 解碼與內建解碼器一致', () => {
  let s = ''; for (let c = 0; c < 0x110000; c += 7) if (!Enc.isSurrogate(c)) s += String.fromCodePoint(c);
  assert.equal(text(Enc.decode(new TextEncoder().encode(s), 'utf-8', 0)), s);
});
test('MSSQL 大小與單引號', () => {
  const x = Enc.sqlSummary(Enc.fromString('A一𠀀'));
  assert.deepEqual(x, { nvarchar: 8, varchar: 5, varcharUtf8: 8, lost: 1 });
  assert.equal(d("'").literal, "N''''");
});
test('全字庫筆數與 Big5E', () => {
  assert.equal(window.CNS_MAP.cnsCount, 104701);
  let n = 0; for (let c = 0; c < 0x110000; c++) if (!Enc.isSurrogate(c)) n += Enc.describe(c).cns.length;
  assert.equal(n, 104701);
});
test('字碼輸入', () => {
  const p = (s) => [...Enc.parseCodes(s).text].map((c) => Enc.hex(c.codePointAt(0), 4));
  assert.deepEqual(p('U+E000, E001、0xE002'), ['E000', 'E001', 'E002']);
  assert.deepEqual(p("'E000','E001'\n&#xE002;&#57344; \\uE000\\uE001 \\u{20000} u+41"), ['E000', 'E001', 'E002', 'E000', 'E000', 'E001', '20000', '0041']);
  assert.deepEqual(p('\\uD840\\uDC00'), ['20000']);
  assert.deepEqual(Enc.parseCodes('E000 XYZ 110000 41').bad, ['XYZ', '110000', '41']);
});
test('Base64 與位元組', () => {
  const r = Enc.fromString('中文𠀀'), b = (e) => Enc.toBytes(r, e);
  assert.equal(Enc.toBase64(b('utf-8').bytes), Buffer.from('中文𠀀').toString('base64'));
  assert.equal(Enc.toBase64(b('utf-16le').bytes), Buffer.from('中文𠀀', 'utf16le').toString('base64'));
  assert.equal(b('big5').failed, 1);
  const big = Uint8Array.from({ length: 100001 }, (_, i) => i * 7);
  assert.equal(Enc.toBase64(big), Buffer.from(big).toString('base64'));
  assert.deepEqual(Enc.parseBase64(Enc.toBase64(big)), big);
  assert.equal(Buffer.from(Enc.parseBase64('data:text/plain;base64,5Lit\n5paH')).toString(), '中文');
  assert.deepEqual([...Enc.parseBase64('-_8')], [0xfb, 0xff]);
  assert.equal(Enc.parseBase64('中文'), null); assert.equal(Enc.parseBase64('A'), null);
});
test('造字對照檢核', () => {
  const formal = Enc.parseMapping('CNS碼\tUnicode\nX0001\t5803\nX0002 → 5D11\nX0003\tNULL\n(3 rows affected)\n壞資料');
  const custom = Enc.parseMapping('X0001 → E100；X0002 → E101\nX0003\tE102');
  assert.equal(formal.rows.length, 3); assert.deepEqual(formal.skipped, ['壞資料']); assert.equal(custom.rows.length, 3);
  const c = (x) => Enc.checkMapping(x, formal.rows, custom.rows);
  for (const x of [0xe000, 0xe001, 0xe002]) assert.equal(c(x).ok, false);
  assert.deepEqual(c(0xe100).to, [0x5803]); assert.deepEqual(c(0xe101).to, [0x5d11]);
  assert.equal(c(0xe102).ok, false); // 正式字為 NULL
  assert.equal(c(0x5803).path, '正式字對照直接登錄');
  assert.deepEqual(Enc.parseMapping('E000\tX0001').rows, []); // 欄位順序相反不得誤收
});
test('網址編碼與 \\u 編碼', () => {
  const p = (c) => { const x = Enc.describe(c); return [x.url, x.escape]; };
  assert.deepEqual(p(0xe000), ['%EE%80%80', '\\ue000']);
  assert.deepEqual(p(0x20000), ['%F0%A0%80%80', '\\ud840\\udc00']);
  assert.deepEqual(p(0x41), ['A', '\\u0041']); assert.deepEqual(p(0x20), ['%20', '\\u0020']);
  assert.deepEqual(p(0xd800), [null, '\\ud800']);
  const s = 'A "一"\n\\𠀀\u007f&=é';
  assert.equal(JSON.parse('"' + Enc.escapeText(s) + '"'), s); assert.match(Enc.escapeText(s), /^[\x20-\x7e]+$/);
  assert.equal(decodeURIComponent(Enc.urlEncode(s)), s); assert.equal(Enc.urlEncode('\ud800'), null);
  assert.equal(Enc.parseCodes(Enc.describe(0x20000).escape).text, '𠀀');
  assert.equal(Enc.toText(Enc.fromString('一'.repeat(9000) + '𠀀')), '一'.repeat(9000) + '𠀀');
  assert.equal(Enc.toText(Enc.decode(Uint8Array.of(0x41, 0xff), 'utf-8', 0)), null);
});
