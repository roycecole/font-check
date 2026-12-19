/* 在畫面繪製前套用使用者選擇的外觀，避免閃爍。只儲存外觀設定，不儲存任何輸入內容。 */
(function () {
  'use strict';
  const KEY = 'gfont-theme', root = document.documentElement;
  const apply = (t) => { if (t === 'light' || t === 'dark') root.dataset.theme = t; else delete root.dataset.theme; };
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* 停用儲存時仍可切換，只是不會記住 */ }
  apply(saved);
  document.addEventListener('DOMContentLoaded', () => {
    const s = document.getElementById('theme');
    s.value = root.dataset.theme || 'auto';
    s.addEventListener('change', () => {
      apply(s.value);
      try { if (s.value === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, s.value); } catch { /* 同上 */ }
    });
    addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { apply(e.newValue); s.value = root.dataset.theme || 'auto'; } });
  });
})();
