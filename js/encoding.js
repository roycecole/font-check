/* 編碼計算。不碰畫面，瀏覽器與 Node 共用。 */
(function (root) {
  'use strict';
  const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
  const isTrail = (t) => (t >= 0x40 && t <= 0x7e) || (t >= 0xa1 && t <= 0xfe);
  const trailIndex = (t) => t - (t < 0x7f ? 0x40 : 0x62);

  /* Big5 採用範圍；範圍外不採用瀏覽器的結果，因為會混入香港增補字 */
  const inStandard = (c) =>
    (c >= 0xa140 && c <= 0xa3bf) || c === 0xa3e1 || (c >= 0xa440 && c <= 0xc67e) ||
    (c >= 0xc940 && c <= 0xf9fe);
  /* 一字兩碼時，反查採用 CP950 的選擇 */
  const SECOND = new Set([0xa2cc, 0xa2ce, 0xa2a4, 0xa2a5, 0xa2a6, 0xa2a7, 0xf9fa, 0xf9fb, 0xf9fc, 0xf9fd]);

  /* CP950 造字區與 Unicode 私人使用區的固定對應 */
  const UDA = [[0xfa, 0xfe, 0xe000], [0x8e, 0xa0, 0xe311], [0x81, 0x8d, 0xeeb8]];
  function udaToUnicode(c) {
    const h = c >> 8, t = c & 255;
    if (!isTrail(t)) return -1;
    for (const [a, b, u] of UDA) if (h >= a && h <= b) return u + (h - a) * 157 + trailIndex(t);
    if (c >= 0xc6a1 && c <= 0xc8fe) return 0xf6b1 + (h - 0xc6) * 157 + trailIndex(t) - 63;
    return -1;
  }

  let toUni, toBig5;
  function buildBig5() {
    if (toUni) return;
    toUni = new Map(); toBig5 = new Map();
    const dec = new TextDecoder('big5', { fatal: true });
    const buf = new Uint8Array(2);
    for (let h = 0x81; h <= 0xfe; h++) for (let t = 0x40; t <= 0xfe; t++) {
      if (!isTrail(t)) continue;
      const c = h * 256 + t;
      let u = udaToUnicode(c);
      if (u < 0 && inStandard(c)) {
        buf[0] = h; buf[1] = t;
        try { u = dec.decode(buf).codePointAt(0); } catch { continue; }
      }
      if (u < 0) continue;
      toUni.set(c, u);
      if (!SECOND.has(c)) toBig5.set(u, c);
    }
  }
  /* 回傳 Big5/CP950 碼；沒有則為 -1 */
  function big5Of(cp) {
    if (cp < 0x80) return cp;
    buildBig5();
    return toBig5.get(cp) ?? -1;
  }
  const isUda = (c) => c > 0xff && udaToUnicode(c) >= 0;

  function utf8Bytes(cp) {
    if (cp < 0x80) return [cp];
    if (cp < 0x800) return [0xc0 | cp >> 6, 0x80 | cp & 63];
    if (cp < 0x10000) return [0xe0 | cp >> 12, 0x80 | cp >> 6 & 63, 0x80 | cp & 63];
    return [0xf0 | cp >> 18, 0x80 | cp >> 12 & 63, 0x80 | cp >> 6 & 63, 0x80 | cp & 63];
  }
  const utf16Units = (cp) => cp < 0x10000 ? [cp] : [0xd800 + (cp - 0x10000 >> 10), 0xdc00 + (cp - 0x10000 & 1023)];
  const utf16leBytes = (cp) => utf16Units(cp).flatMap((u) => [u & 255, u >> 8]);
  const isSurrogate = (cp) => cp >= 0xd800 && cp <= 0xdfff;

  /* ---- 全字庫對照表 ---- */
  let cnsMap = null, big5eMap = null;
  function loadCns(raw) {
    const unpack = (s) => {
      const m = new Map(); let u = 0;
      for (const item of s.split(' ')) {
        const i = item.indexOf(',');
        u += i ? parseInt(item.slice(0, i), 36) : 1;
        const v = parseInt(item.slice(i + 1), 36);
        if (m.has(u)) m.get(u).push(v); else m.set(u, [v]);
      }
      return m;
    };
    cnsMap = unpack(raw.cns); big5eMap = unpack(raw.big5e);
  }

  const bytesHex = (a, sep = ' ') => a.map((b) => hex(b, 2)).join(sep);
  function sqlLiteral(s) { return "N'" + s.replace(/'/g, "''") + "'"; }

  const escapeUnit = (u) => '\\u' + u.toString(16).padStart(4, '0');
  /* 整段文字：網址編碼同 encodeURIComponent；\u 跳脫為 JSON 字串內容，ASCII 保留原樣 */
  function urlEncode(s) { try { return encodeURIComponent(s); } catch { return null; } }
  function escapeText(s) { return JSON.stringify(s).slice(1, -1).replace(/[\x7f-\uffff]/g, (c) => escapeUnit(c.charCodeAt(0))); }
  /* 有無法解碼的位元組時回傳 null */
  function toText(r) {
    const out = [];
    for (let i = 0; i < r.n; i += 4096) {
      const part = r.cps.subarray(i, Math.min(i + 4096, r.n));
      if (part.includes(-1)) return null;
      out.push(String.fromCodePoint.apply(null, part));
    }
    return out.join('');
  }

  /* 一個碼位的所有編碼；src 為檔案中的原始 Big5 碼（可省略） */
  function describe(cp, src) {
    const bad = isSurrogate(cp);
    const b = src ?? (bad ? -1 : big5Of(cp));
    const units = utf16Units(cp);
    const cns = cnsMap && (cnsMap.get(cp) ?? []).map((v) => (v >> 16) + '-' + hex(v & 0xffff, 4));
    const e = big5eMap && big5eMap.get(cp);
    const vc = big5Of(cp);
    return {
      cp, char: bad ? '' : String.fromCodePoint(cp),
      unicode: 'U+' + hex(cp, 4), decimal: String(cp),
      utf8: bad ? null : bytesHex(utf8Bytes(cp)),
      url: bad ? null : urlEncode(String.fromCodePoint(cp)),
      escape: units.map(escapeUnit).join(''),
      utf16: units.map((u) => hex(u, 4)).join(' '),
      big5: b < 0 ? null : hex(b, b < 256 ? 2 : 4),
      uda: isUda(b),
      big5e: b < 0 && e ? e.map((v) => hex(v, 4)).join('、') : null,
      cns, /* null：未載入；[]：查無 */
      nvarchar: '0x' + bytesHex(utf16leBytes(cp), ''),
      varchar: vc < 0 ? null : '0x' + hex(vc, vc < 256 ? 2 : 4),
      varcharUtf8: bad ? null : '0x' + bytesHex(utf8Bytes(cp), ''),
      nchar: bad ? null : `NCHAR(${cp})`,
      literal: bad || cp < 0x20 ? null : sqlLiteral(String.fromCodePoint(cp)),
      supplementary: cp > 0xffff,
    };
  }

  /* ---- 解碼：結果為 { cps, offs, lens, srcs }，無法解碼的位元組 cps = -1 ---- */
  function result(n) {
    return { n: 0, cps: new Int32Array(n), offs: new Int32Array(n), lens: new Uint8Array(n), srcs: null };
  }
  function push(r, cp, off, len) { r.cps[r.n] = cp; r.offs[r.n] = off; r.lens[r.n++] = len; }
  function fromString(s) {
    const r = result(s.length);
    for (let i = 0; i < s.length;) { const c = s.codePointAt(i); push(r, c, i, 0); i += c > 0xffff ? 2 : 1; }
    return r;
  }
  function decode(bytes, enc, start) {
    const n = bytes.length, r = result(n);
    let i = start;
    if (enc === 'utf-8') {
      while (i < n) {
        const a = bytes[i];
        if (a < 0x80) { push(r, a, i++, 1); continue; }
        const need = a >= 0xc2 && a <= 0xdf ? 1 : a >= 0xe0 && a <= 0xef ? 2 : a >= 0xf0 && a <= 0xf4 ? 3 : 0;
        let cp = need === 1 ? a & 31 : need === 2 ? a & 15 : a & 7, ok = need > 0 && i + need < n;
        for (let k = 1; ok && k <= need; k++) {
          const b = bytes[i + k];
          if ((b & 0xc0) !== 0x80) ok = false; else cp = cp << 6 | b & 63;
        }
        if (ok && ((need === 2 && cp < 0x800) || (need === 3 && (cp < 0x10000 || cp > 0x10ffff)) || isSurrogate(cp))) ok = false;
        if (ok) { push(r, cp, i, need + 1); i += need + 1; } else push(r, -1, i++, 1);
      }
    } else if (enc === 'big5') {
      buildBig5(); r.srcs = new Uint16Array(n);
      while (i < n) {
        const a = bytes[i];
        if (a < 0x80) { push(r, a, i++, 1); continue; }
        const c = i + 1 < n ? a * 256 + bytes[i + 1] : 0, u = toUni.get(c);
        if (u === undefined) push(r, -1, i++, 1);
        else { r.srcs[r.n] = c; push(r, u, i, 2); i += 2; }
      }
    } else {
      const le = enc === 'utf-16le', at = (p) => le ? bytes[p] | bytes[p + 1] << 8 : bytes[p] << 8 | bytes[p + 1];
      while (i < n) {
        if (i + 1 >= n) { push(r, -1, i++, 1); continue; }
        const u = at(i);
        if (u >= 0xd800 && u < 0xdc00 && i + 3 < n) {
          const v = at(i + 2);
          if (v >= 0xdc00 && v < 0xe000) { push(r, 0x10000 + (u - 0xd800 << 10) + v - 0xdc00, i, 4); i += 4; continue; }
        }
        push(r, u, i, 2); i += 2; /* 落單的代理碼元保留碼位，畫面另行標示 */
      }
    }
    return r;
  }
  const hasError = (r) => { for (let i = 0; i < r.n; i++) if (r.cps[i] < 0) return true; return false; };

  /* 回傳 { enc, start, how }；enc 為 null 表示無法確定 */
  function detect(b) {
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return { enc: 'utf-8', start: 3, how: 'BOM' };
    if (b[0] === 0xff && b[1] === 0xfe) return { enc: 'utf-16le', start: 2, how: 'BOM' };
    if (b[0] === 0xfe && b[1] === 0xff) return { enc: 'utf-16be', start: 2, how: 'BOM' };
    if (!hasError(decode(b, 'utf-8', 0))) return { enc: 'utf-8', start: 0, how: '內容' };
    if (!hasError(decode(b, 'big5', 0))) return { enc: 'big5', start: 0, how: '內容' };
    return { enc: null, start: 0, how: '' };
  }
  const bomLength = (b, enc) => { const d = detect(b.subarray(0, 4)); return d.how === 'BOM' && d.enc === enc ? d.start : 0; };

  /* 整段文字存入 SQL Server 後的大小與是否遺失 */
  function sqlSummary(r) {
    let nv = 0, v950 = 0, v8 = 0, lost = 0;
    for (let i = 0; i < r.n; i++) {
      const c = r.cps[i];
      if (c < 0) continue;
      nv += c > 0xffff ? 4 : 2;
      v8 += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
      const b = big5Of(c);
      if (b < 0) { lost++; v950 += c > 0xffff ? 2 : 1; } else v950 += b < 256 ? 1 : 2;
    }
    return { nvarchar: nv, varchar: v950, varcharUtf8: v8, lost };
  }

  /* ---- 字碼輸入：U+E000、E000、0xE000、\\uE000、&#xE000;、&#57344; ---- */
  function parseCodes(s) {
    const bad = []; let text = '';
    for (const t of s.replace(/(?=\\u|&#)/gi, ' ').split(/[\s,，、;；'"]+/)) {
      if (!t) continue;
      const dec = /^&#(\d{1,7});?$/.exec(t);
      const hx = /^(?:u\+|0x|\\u|&#x)?([0-9a-f]{4,6});?$/i.exec(t) || /^(?:u\+|0x|&#x)([0-9a-f]{1,6});?$/i.exec(t) || /^\\u\{([0-9a-f]{1,6})\}$/i.exec(t);
      const cp = dec ? +dec[1] : hx ? parseInt(hx[1], 16) : -1;
      if (cp < 0 || cp > 0x10ffff) bad.push(t); else text += String.fromCodePoint(cp);
    }
    return { text, bad }; /* 先組成字串，讓成對的代理碼元自動合併 */
  }

  /* ---- 位元組、Base64 ---- */
  function parseBase64(s) {
    s = s.trim().replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
    try { return Uint8Array.from(atob(s.replace(/=+$/, '')), (c) => c.charCodeAt(0)); } catch { return null; }
  }
  function toBase64(b) {
    const out = [];
    for (let i = 0; i < b.length; i += 0x6000) out.push(btoa(String.fromCharCode.apply(null, b.subarray(i, i + 0x6000)))); /* 區塊為 3 的倍數 */
    return out.join('');
  }
  /* 依指定編碼輸出位元組；failed 為無法表示的字數 */
  function toBytes(r, basis) {
    const out = new Uint8Array(r.n * 4); let n = 0, failed = 0;
    for (let i = 0; i < r.n; i++) {
      const c = r.cps[i]; let b;
      if (c < 0 || (basis !== 'utf-16le' && isSurrogate(c))) { failed++; continue; }
      if (basis === 'utf-8') b = utf8Bytes(c);
      else if (basis === 'utf-16le') b = utf16leBytes(c);
      else { const v = big5Of(c); if (v < 0) { failed++; continue; } b = v < 256 ? [v] : [v >> 8, v & 255]; }
      for (const x of b) out[n++] = x;
    }
    return { bytes: out.slice(0, n), failed };
  }

  /* ---- 造字對照檢核 ---- */
  const isPua = (c) => (c >= 0xe000 && c <= 0xf8ff) || (c >= 0xf0000 && c <= 0xffffd) || (c >= 0x100000 && c <= 0x10fffd);
  /* 每行「CNS 碼、Unicode」；可用 Tab、空白、逗號或箭頭分隔 */
  function parseMapping(s) {
    const rows = [], skipped = [];
    for (const line of s.split(/[\r\n;；]+/)) {
      const t = line.trim(); if (!t) continue;
      const p = t.split(/[\s,，|]*(?:→|->|[\s,，|])[\s,，|]*/).map((x) => x.replace(/^["']|["']$/g, '')).filter(Boolean);
      const u = p.length === 2 && /^(?:U\+|0x)?([0-9a-f]{4,6})$/i.exec(p[1]);
      if (u && parseInt(u[1], 16) <= 0x10ffff) rows.push({ cns: p[0].toUpperCase(), cp: parseInt(u[1], 16) });
      else if (p.length === 2 && /^null$/i.test(p[1])) rows.push({ cns: p[0].toUpperCase(), cp: null });
      else if (!/^(cns|-+(\s|$)|\(\d+ )/i.test(t)) skipped.push(t);
    }
    return { rows, skipped };
  }
  /* 條件一：原 Unicode 已在正式字對照；條件二：造字對照找到 CNS 碼，且該碼在正式字對照有 Unicode */
  function checkMapping(cp, formal, custom) {
    if (formal.some((r) => r.cp === cp)) return { ok: true, path: '正式字對照直接登錄', cns: formal.filter((r) => r.cp === cp).map((r) => r.cns), to: [cp] };
    const cns = [...new Set(custom.filter((r) => r.cp === cp).map((r) => r.cns))];
    const to = [...new Set(formal.filter((r) => r.cp !== null && cns.includes(r.cns)).map((r) => r.cp))];
    if (to.length) return { ok: true, path: '造字對照 → 正式字對照', cns, to };
    return { ok: false, path: cns.length ? '有 CNS 碼，但沒有對應的正式字' : '兩份對照都沒有這個字碼', cns, to: [] };
  }

  root.Enc = { urlEncode, escapeText, toText, parseCodes, parseBase64, toBase64, toBytes, isPua, parseMapping, checkMapping, hex, describe, big5Of, isUda, udaToUnicode, isSurrogate, loadCns, fromString, decode, detect, bomLength, sqlSummary, sqlLiteral,
    cnsReady: () => !!cnsMap, _table: () => { buildBig5(); return toUni; } };
})(typeof window === 'undefined' ? globalThis : window);
