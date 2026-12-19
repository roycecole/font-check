(function () {
  'use strict';
  const VERSION = new URL(document.currentScript.src).search; /* 由 tools/build-sw.mjs 寫入 index.html */
  const $ = (id) => document.getElementById(id);
  const MAX = 5 * 1024 * 1024, PAGE = 100;
  const ENC_NAME = { 'utf-8': 'UTF-8', big5: 'Big5（CP950）', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE' };
  const NAMES = { 0: 'NUL', 9: 'Tab', 10: '換行 LF', 13: '換行 CR', 32: '空白', 0x7f: 'DEL', 0xa0: '不斷行空白', 0xad: '軟連字號',
    0x200b: '零寬空白', 0x200c: 'ZWNJ', 0x200d: 'ZWJ', 0x200e: 'LRM', 0x200f: 'RLM', 0x2060: '字詞連接', 0x3000: '全形空白', 0xfeff: 'BOM' };
  let data = Enc.fromString(''), view = [], counts = null, shown = 0, selected = -1;
  let raw = null, isFile = false, mapState = 'loading', mapMeta = null;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function nameOf(cp) {
    if (cp < 0) return '錯誤';
    if (NAMES[cp]) return NAMES[cp];
    if (cp < 32 || (cp > 0x7f && cp < 0xa0)) return '控制字元';
    if (Enc.isSurrogate(cp)) return '落單代理碼';
    if ((cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef)) return '異體選擇符';
    if (cp >= 0x2028 && cp <= 0x202e) return '格式字元';
    return '';
  }
  const visible = (cp) => /^\p{M}$/u.test(String.fromCodePoint(cp)) ? '◌' + String.fromCodePoint(cp) : String.fromCodePoint(cp);
  /* 裝置沒有字形時，有些瀏覽器會留白而不畫方框；畫到畫布上檢查是否空白 */
  const inkCache = new Map();
  let ctx;
  function blank(cp) {
    if (cp < 0x2e80 || nameOf(cp)) return false;
    if (inkCache.has(cp)) return inkCache.get(cp);
    if (!ctx) { const c = el('canvas'); c.width = c.height = 40; ctx = c.getContext('2d', { willReadFrequently: true }); ctx.textBaseline = 'top'; }
    ctx.font = '28px ' + getComputedStyle(document.documentElement).getPropertyValue('--glyph');
    ctx.clearRect(0, 0, 40, 40); ctx.fillText(String.fromCodePoint(cp), 4, 4);
    const b = !ctx.getImageData(0, 0, 40, 40).data.some((v, i) => i % 4 === 3 && v);
    inkCache.set(cp, b); return b;
  }
  function glyph(node, cp) {
    const n = nameOf(cp) || (blank(cp) ? '缺字形' : '');
    if (n) { node.classList.add('name'); node.textContent = n; } else node.textContent = visible(cp);
  }
  const info = (i) => Enc.describe(data.cps[i], data.srcs && data.srcs[i] ? data.srcs[i] : undefined);

  /* 可複製的編碼，或缺碼說明 */
  function code(value, none) {
    if (value == null) return el('span', 'none', none || '無');
    const b = el('button', 'c', value); b.type = 'button'; b.dataset.copy = value; b.title = '複製 ' + value;
    return b;
  }
  function big5Cell(parent, d) {
    parent.append(code(d.big5));
    if (d.uda) parent.append(el('small', '', '造字區'));
    if (d.big5e) parent.append(el('small', '', 'Big5E：' + d.big5e));
  }
  function cnsCell(parent, d) {
    if (d.cns === null) parent.append(el('span', 'note', mapState === 'failed' ? '對照表未載入' : '載入中'));
    else if (!d.cns.length) parent.append(el('span', 'none', '查無'));
    else d.cns.forEach((c) => parent.append(code(c)));
  }

  /* ---- 選取的字 ---- */
  function inspect() {
    const box = $('inspect'); box.replaceChildren();
    if (selected < 0 || selected >= data.n) return;
    const cp = data.cps[selected], big = el('div', 'big'), g = el('span');
    glyph(g, cp); big.append(g); box.append(big);
    const dl = el('dl', 'codes');
    const add = (label, fill) => { const r = el('div'), dd = el('dd'); r.append(el('dt', '', label), dd); fill(dd); dl.append(r); };
    if (cp < 0) {
      add('原始位元組', (dd) => dd.append(code(rawHex(selected))));
      add('檔案位置', (dd) => dd.append(code(`第 ${(data.offs[selected] + 1).toLocaleString()} 位元組`)));
      add('說明', (dd) => dd.append(el('span', 'none', '無法以目前的編碼解讀')));
      box.append(dl); return;
    }
    const d = info(selected);
    add('Unicode', (dd) => dd.append(code(d.unicode)));
    add('UTF-8', (dd) => dd.append(code(d.utf8)));
    add('UTF-16 BE', (dd) => dd.append(code(d.utf16)));
    add('網址編碼', (dd) => dd.append(code(d.url)));
    add('\\u 編碼', (dd) => dd.append(code(d.escape)));
    add('Big5', (dd) => big5Cell(dd, d));
    add('CNS 11643', (dd) => cnsCell(dd, d));
    add('nvarchar', (dd) => dd.append(code(d.nvarchar)));
    add('varchar', (dd) => dd.append(code(d.varchar, '無法存入，會變成 ?')));
    add('varchar UTF-8', (dd) => dd.append(code(d.varcharUtf8)));
    add('T-SQL 函式', (dd) => { dd.append(code(d.nchar)); if (d.supplementary) dd.append(el('small', '', '資料庫定序需支援增補字元（_SC）')); });
    if (d.literal) add('T-SQL 字串', (dd) => dd.append(code(d.literal)));
    box.append(dl);
  }
  function rawHex(i) {
    const o = data.offs[i]; return Array.from(raw.subarray(o, o + data.lens[i]), (b) => Enc.hex(b, 2)).join(' ');
  }

  /* ---- 清單 ---- */
  function row(i) {
    const tr = el('tr'), cp = data.cps[i]; tr.dataset.i = i;
    if (i === selected) tr.className = 'on';
    const cell = (label, fill) => { const td = el('td'); td.dataset.l = label; fill(td); tr.append(td); return td; };
    cell('字', (td) => {
      const b = el('button', 'g'); b.type = 'button'; glyph(b, cp); b.setAttribute('aria-label', '查看 ' + b.textContent); td.append(b);
      const n = counts && counts.get(cp); if (n > 1) td.append(el('small', '', n + ' 次'));
    });
    if (cp < 0) {
      tr.classList.add('err');
      cell('無法解碼的位元組', (td) => { td.colSpan = 9; td.append(code(rawHex(i)), el('span', 'none', ' 無法解碼，檔案第 ' + (data.offs[i] + 1).toLocaleString() + ' 位元組')); });
      return tr;
    }
    const d = info(i);
    cell('Unicode', (td) => td.append(code(d.unicode)));
    cell('UTF-8', (td) => td.append(code(d.utf8)));
    cell('UTF-16 BE', (td) => td.append(code(d.utf16)));
    cell('網址編碼', (td) => td.append(code(d.url)));
    cell('\\u 編碼', (td) => td.append(code(d.escape)));
    cell('Big5', (td) => big5Cell(td, d));
    cell('CNS 11643', (td) => cnsCell(td, d));
    cell('MSSQL nvarchar', (td) => td.append(code(d.nvarchar)));
    cell('MSSQL varchar', (td) => td.append(code(d.varchar, '會變成 ?')));
    return tr;
  }
  function more() {
    const f = document.createDocumentFragment(), end = Math.min(shown + PAGE, view.length);
    for (; shown < end; shown++) f.append(row(view[shown]));
    $('rows').append(f);
    const left = view.length - shown;
    $('more').hidden = left <= 0; $('more').textContent = `再顯示 ${Math.min(PAGE, left)} 字（還有 ${left.toLocaleString()} 字）`;
  }
  function list() {
    const only = $('only').checked, uniq = $('uniq').checked;
    counts = uniq ? new Map() : null; view = [];
    for (let i = 0; i < data.n; i++) {
      const cp = data.cps[i];
      if (only && (cp < 0 || Enc.big5Of(cp) >= 0)) continue;
      if (uniq && cp >= 0) { const n = counts.get(cp) || 0; counts.set(cp, n + 1); if (n) continue; }
      view.push(i);
    }
    shown = 0; $('rows').replaceChildren(); more();
    $('list').hidden = !view.length; $('empty').hidden = !!view.length;
    $('empty').textContent = data.n ? '沒有 Big5 缺字，所有字都能以 Big5 表示。' : '輸入文字或選擇檔案後，這裡會列出每個字的編碼。';
    $('csv').disabled = !view.length;
  }
  function summary() {
    let bad = 0; const set = new Set();
    for (let i = 0; i < data.n; i++) data.cps[i] < 0 ? bad++ : set.add(data.cps[i]);
    const s = Enc.sqlSummary(data), n = (x) => x.toLocaleString();
    $('count').textContent = `共 ${n(data.n - bad)} 字，不重複 ${n(set.size)} 字` + (bad ? `，${n(bad)} 個位元組無法解碼` : '');
    const items = [['nvarchar', 'UTF-16', s.nvarchar], ['varchar', '字碼頁 950', s.varchar], ['varchar UTF-8', 'SQL Server 2019 以後', s.varcharUtf8]];
    $('sizes').replaceChildren(...items.map(([a, b, c]) => {
      const d = el('div'), v = el('b', '', n(c)); v.append(el('i', '', ' 位元組')); d.append(el('code', '', a), el('span', '', b), v); return d;
    }));
    const l = $('lost'); l.className = s.lost ? 'bad' : '';
    l.textContent = !data.n ? '' : s.lost ? `有 ${n(s.lost)} 字不在字碼頁 950 內，存入 varchar 會遺失，請改用 nvarchar，並在字串前加上 N。` : '所有字都能存入字碼頁 950 的 varchar。';
  }
  function refresh(keep) {
    if (!keep) selected = data.n ? 0 : -1;
    summary(); list(); inspect();
    if (!keep) { digest(); check(true); }
  }

  /* ---- 輸入與檔案 ---- */
  let timer;
  $('text').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(typed, 120); });
  const HINT = { text: '輸入或貼上文字，也可以把檔案拖進來', code: '輸入 Unicode 字碼，例如 U+E000, E001, 0xE002', base64: '貼上 Base64，會解碼成文字' };
  const draft = { text: '', code: 'U+E000, U+E001, U+E002', base64: '5Lit5paH57eo56K8' };
  let mode = 'text';
  function warnInput(t) { $('inwarn').hidden = !t; $('inwarn').textContent = t || ''; }
  function setRaw(bytes) {
    raw = bytes; $('encbox').hidden = !bytes;
    const o = $('basis').options[0]; o.hidden = o.disabled = !bytes;
    if (bytes) $('basis').value = 'raw'; else if ($('basis').value === 'raw' || !$('basis').value) $('basis').value = 'utf-8';
  }
  function typed() {
    const v = $('text').value; warnInput('');
    if (mode === 'base64') {
      const b = Enc.parseBase64(v);
      if (b && b.length) { setRaw(b); decodeRaw(); return; }
      if (!b) warnInput('這不是有效的 Base64。');
      setRaw(null); data = Enc.fromString(''); refresh(); return;
    }
    setRaw(null);
    if (mode === 'code') {
      const r = Enc.parseCodes(v); data = Enc.fromString(r.text);
      if (r.bad.length) warnInput('無法辨識：' + r.bad.slice(0, 5).join('、') + (r.bad.length > 5 ? ` 等 ${r.bad.length} 項` : ''));
    } else data = Enc.fromString(v);
    refresh();
  }
  document.querySelectorAll('[name=mode]').forEach((m) => m.addEventListener('change', () => {
    clearTimeout(timer); draft[mode] = $('text').value; mode = m.value; $('text').value = draft[mode];
    $('text').classList.toggle('code', mode !== 'text'); $('textlabel').textContent = HINT[mode]; $('enc').value = 'auto'; typed();
  }));
  function showFile(on) { isFile = on; $('typed').hidden = on; $('filebox').hidden = !on; $('clear').textContent = on ? '關閉檔案' : '清除'; }
  async function open(f) {
    if (!f) return;
    if (f.size > MAX) { toast(`檔案 ${(f.size / 1048576).toFixed(1)} MB，超過 5 MB 上限`); return; }
    let bytes;
    try { bytes = new Uint8Array(await f.arrayBuffer()); } catch { toast('無法讀取這個檔案'); return; }
    clearTimeout(timer);
    warnInput(''); $('fname').textContent = f.name; $('enc').value = 'auto'; showFile(true); setRaw(bytes); decodeRaw();
  }
  function decodeRaw() {
    const pick = $('enc').value, b = raw, warn = [];
    let enc = pick, start, how = '手動指定';
    if (pick === 'auto') {
      const d = Enc.detect(b); enc = d.enc || 'utf-8'; start = d.start;
      how = d.how === 'BOM' ? '依檔案開頭的 BOM 判斷' : '依內容判斷';
      if (!d.enc) { how = '暫以 UTF-8 顯示'; warn.push('無法確定檔案編碼，請在上方選擇。'); }
    } else start = Enc.bomLength(b, enc);
    if (!enc.startsWith('utf-16')) { let z = 0; for (const x of b.subarray(0, 4096)) if (!x) z++; if (z > 8) warn.push('檔案含有許多空位元組，可能不是文字檔，或是沒有 BOM 的 UTF-16。'); }
    data = Enc.decode(b, enc, start);
    $('finfo').textContent = `${b.length.toLocaleString()} 位元組，${ENC_NAME[enc]}（${how}）`;
    $('fwarn').hidden = !warn.length; $('fwarn').textContent = warn.join(' ');
    refresh();
  }
  $('file').addEventListener('change', (e) => { open(e.target.files[0]); e.target.value = ''; });
  $('enc').addEventListener('change', decodeRaw);
  $('clear').addEventListener('click', () => {
    if (isFile) showFile(false); else $('text').value = '';
    typed(); $('text').focus();
  });
  const drop = $('drop');
  addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
  addEventListener('drop', (e) => { drop.classList.remove('over'); if (e.dataTransfer.files.length) { e.preventDefault(); open(e.dataTransfer.files[0]); } });

  /* ---- Base64 與 SHA ---- */
  let digestRun = 0;
  async function digest() {
    const run = ++digestRun, basis = $('basis').value, box = $('digest');
    const line = (k, node) => { const r = el('div'), dd = el('dd'); dd.append(node); r.append(el('dt', '', k), dd); return r; };
    /* 長內容只顯示開頭，點一下複製全部 */
    const long = (k, v) => {
      if (!v) return line(k, el('span', 'note', '沒有內容'));
      const c = code(v), r = line(k, c);
      if (v.length > 300) {
        c.textContent = v.slice(0, 300) + '…'; c.title = `複製完整內容`; c.setAttribute('aria-label', `複製完整的${k}`);
        r.lastChild.append(el('small', 'note', `共 ${v.length.toLocaleString()} 字元，點一下複製全部`));
      }
      return r;
    };
    const text = data.n > 200000 ? null : Enc.toText(data);
    const why = data.n > 200000 ? '超過 20 萬字，不提供整段轉換' : '含有無法解碼的位元組或落單代理碼';
    const conv = [['網址編碼', text === null ? null : Enc.urlEncode(text)], ['\\u 編碼', text === null ? null : Enc.escapeText(text)]]
      .map(([k, v]) => v === null ? line(k, el('span', 'none', why)) : long(k, v));
    const { bytes, failed } = basis === 'raw' ? { bytes: raw, failed: 0 } : Enc.toBytes(data, basis);
    if (failed) { box.replaceChildren(...conv, line('無法計算', el('span', 'none', `有 ${failed.toLocaleString()} 字無法以這個編碼表示，請改選其他計算依據。`))); return; }
    const rows = [long('Base64', Enc.toBase64(bytes))];
    if (!window.crypto || !crypto.subtle) rows.push(line('SHA', el('span', 'none', '目前的開啟方式無法計算，請改用 HTTPS 或 localhost。')));
    else for (const a of ['SHA-256', 'SHA-512', 'SHA-384', 'SHA-1']) {
      const h = new Uint8Array(await crypto.subtle.digest(a, bytes));
      if (run !== digestRun) return;
      rows.push(line(a, code(Array.from(h, (x) => x.toString(16).padStart(2, '0')).join(''))));
    }
    box.replaceChildren(...conv, ...rows);
  }
  $('basis').addEventListener('change', digest);

  /* ---- 造字對照檢核 ---- */
  let missing = [];
  function check(reveal) {
    const found = new Map(); let ln = 1, total = 0;
    for (let i = 0; i < data.n; i++) {
      const cp = data.cps[i];
      if (cp === 10 || (cp === 13 && data.cps[i + 1] !== 10)) ln++;
      if (!Enc.isPua(cp)) continue;
      total++; const f = found.get(cp) || { n: 0, at: [] }; f.n++; if (f.at.length < 5) f.at.push(`第 ${ln} 行`); found.set(cp, f);
    }
    const a = Enc.parseMapping($('m17').value), b = Enc.parseMapping($('m19').value), ready = a.rows.length > 0;
    for (const [id, t] of [['i17', a], ['i19', b]]) $(id).textContent = `讀到 ${t.rows.length} 筆` + (t.skipped.length ? `，略過 ${t.skipped.length} 行：${t.skipped.slice(0, 2).join('、').slice(0, 60)}` : '');
    if (reveal && total) $('checkbox').open = true;
    missing = []; const frag = document.createDocumentFragment(); let shownRows = 0;
    for (const [cp, f] of found) {
      const r = Enc.checkMapping(cp, a.rows, b.rows); if (!r.ok) missing.push(Enc.hex(cp, 4));
      if (++shownRows > 300) continue;
      const tr = el('tr'), cell = (l, ...n) => { const td = el('td'); td.dataset.l = l; td.append(...n); tr.append(td); };
      const g = el('span', 'g'); glyph(g, cp);
      cell('造字', g); cell('字碼', code('U+' + Enc.hex(cp, 4)));
      cell('結果', el('span', !ready ? 'note' : r.ok ? 'ok' : 'none', !ready ? '待貼上對照' : r.ok ? '已有對照' : '查無對照'));
      const to = el('span');
      if (r.to.length) to.append(r.to.map((c) => (nameOf(c) || String.fromCodePoint(c)) + ' U+' + Enc.hex(c, 4)).join('、'));
      else to.append('無');
      if (r.to.length > 1) to.append(el('small', 'none', '一個造字對應多個字'));
      if (r.to.some((c) => Enc.big5Of(c) < 0)) to.append(el('small', '', '存入 varchar 會遺失'));
      cell('轉換後', to); cell('CNS 碼', r.cns.join('、') || '無'); cell('依據', ready ? r.path : '無');
      cell('出現位置', [...new Set(f.at)].join('、') + (f.n > 1 ? `，共 ${f.n} 次` : ''));
      frag.append(tr);
    }
    $('checkrows').replaceChildren(frag); $('checklist').hidden = !found.size; $('copymiss').hidden = !ready || !missing.length;
    const s = $('checksum'), ok = found.size - missing.length; s.className = ready && missing.length ? 'bad' : '';
    s.textContent = !found.size ? '目前內容沒有造字（私人使用區字元）。'
      : !ready ? `有 ${found.size} 個造字，貼上對照資料後開始檢核。`
      : missing.length ? `${found.size} 個造字中，${ok} 個已有對照，${missing.length} 個查無對照。依這份資料，造字檢核預期不會通過。`
      : `${found.size} 個造字都已有對照。依這份資料，造字檢核預期會通過。`;
    if (found.size > 300) s.textContent += '下表只列前 300 個。';
  }
  for (const id of ['m17', 'm19']) $(id).addEventListener('input', () => check(false));
  $('copymiss').addEventListener('click', () => copy(missing.map((x) => `'${x}'`).join(',')));

  /* ---- 操作 ---- */
  $('only').addEventListener('change', list); $('uniq').addEventListener('change', list); $('more').addEventListener('click', more);
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy]'); if (c) { copy(c.dataset.copy); return; }
    const g = e.target.closest('#rows .g'); if (!g) return;
    const tr = g.closest('tr'); document.querySelector('tr.on')?.classList.remove('on'); tr.classList.add('on');
    selected = +tr.dataset.i; inspect();
    $('inspect').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  });
  async function copy(t) {
    let ok = true;
    try { await navigator.clipboard.writeText(t); } catch {
      const a = el('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select();
      ok = document.execCommand('copy'); a.remove();
    }
    toast(ok ? '已複製 ' + (t.length > 40 ? t.slice(0, 40) + '…' : t) : '無法複製，請手動選取');
  }
  let toastTimer;
  function toast(t) { $('toast').textContent = t; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2200); }

  $('csv').addEventListener('click', () => {
    const q = (v) => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    const out = [['序號', '字', 'Unicode', 'UTF-8', 'UTF-16 BE', '網址編碼', '\\u 編碼', 'Big5', 'Big5E', 'CNS 11643', 'MSSQL nvarchar', 'MSSQL varchar', 'MSSQL varchar UTF-8', '次數', '狀態'].map(q).join(',')];
    for (const i of view) {
      const cp = data.cps[i];
      if (cp < 0) { out.push([i + 1, '', '', '', '', '', '', '', '', '', '', '', '', 1, '無法解碼：' + rawHex(i) + '，第 ' + (data.offs[i] + 1) + ' 位元組'].map(q).join(',')); continue; }
      const d = info(i), st = d.uda ? '造字區' : d.big5 ? '' : 'Big5 缺字';
      out.push([i + 1, nameOf(cp) || d.char, d.unicode, d.utf8, d.utf16, d.url, d.escape, d.big5, d.big5e, d.cns ? d.cns.join('、') : '對照表未載入', d.nvarchar, d.varchar, d.varcharUtf8, counts ? counts.get(cp) : 1, st].map(q).join(','));
    }
    const a = el('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + out.join('\r\n')], { type: 'text/csv' })); a.download = '編碼.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $('fontfile').addEventListener('change', async (e) => {
    const ok = [], bad = [];
    for (const f of e.target.files) {
      try { const face = new FontFace('UserFont', await f.arrayBuffer()); await face.load(); document.fonts.add(face); ok.push(f.name); } catch { bad.push(f.name); }
    }
    $('fontinfo').textContent = (ok.length ? '已載入 ' + ok.join('、') : '') + (bad.length ? ' 無法載入 ' + bad.join('、') : ''); e.target.value = '';
    inkCache.clear(); list(); inspect(); check(false);
  });

  /* ---- 對照表 ---- */
  function loadMap() {
    mapState = 'loading';
    const s = el('script'); s.src = 'data/cns-map.js' + VERSION;
    const fail = () => {
      mapState = 'failed'; s.remove();
      const b = el('button', '', '重新載入對照表'); b.type = 'button'; b.onclick = loadMap;
      $('srcver').replaceChildren('對照表未載入，其他編碼仍可使用。', b); refresh(true);
    };
    s.onerror = fail;
    s.onload = () => {
      try { mapMeta = window.CNS_MAP; Enc.loadCns(mapMeta); } catch { fail(); return; }
      window.CNS_MAP = null; mapState = 'ready';
      $('srcver').textContent = `對照表版本 ${mapMeta.version}，於 ${mapMeta.fetched} 下載，共 ${mapMeta.cnsCount.toLocaleString()} 字。`;
      refresh(true);
    };
    document.head.append(s);
  }

  /* ---- PWA ---- */
  let prompt = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; $('install').hidden = false; });
  addEventListener('appinstalled', () => { $('install').hidden = true; });
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !navigator.standalone && location.protocol !== 'file:') $('install').hidden = false;
  $('install').addEventListener('click', async () => {
    if (prompt) { prompt.prompt(); await prompt.userChoice; prompt = null; $('install').hidden = true; } else toast('點瀏覽器的「分享」，再選「加入主畫面」');
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js' + VERSION).then((reg) => {
      const ready = (w) => { $('update').hidden = false; $('reload').onclick = () => w.postMessage('skip'); };
      if (reg.waiting && navigator.serviceWorker.controller) ready(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ready(w); }); });
    }).catch(() => {});
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
  }

  document.querySelector('[name=mode][value=text]').checked = true;
  typed();
  requestAnimationFrame(() => setTimeout(loadMap, 0));
})();
