# 中文字編碼檢視器

線上使用：https://fnt.refcode.cc/

輸入文字、Unicode 字碼、Base64，或開啟純文字檔，逐字查看 Unicode、UTF-8、UTF-16、Big5、CNS 11643 與 MSSQL 編碼。

- 純靜態頁面，內容只在瀏覽器內處理，不會上傳
- 計算整段內容的 Base64、SHA，以及存入 MSSQL 的大小
- 標示 Big5 缺字與造字，並可用自備的對照資料檢核造字
- 支援手機版面、深色模式、安裝成 App 與離線使用

## 使用

直接開啟 `index.html`，或在本機啟動伺服器：

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

## 開發

需要 Node.js，不需安裝套件。

| 工作 | 指令 |
|---|---|
| 執行測試 | `node --test tests/*.mjs` |
| 更新全字庫對照表 | 換掉 `data/source/MapingTables.zip`，再執行 `node tools/build-map.mjs <版本日期> <下載日期>` |
| 修改網頁檔案後更新離線快取 | `node tools/build-sw.mjs` |

請勿提交內部系統的對照資料、查詢結果或真實測試檔；可放在已排除的 `private/`。

## 資料來源

字碼資料來自數位發展部 [CNS11643 中文標準交換碼全字庫](https://www.cns11643.gov.tw)，依政府資料開放授權條款第 1 版使用。詳見 [LICENSES.md](LICENSES.md)，規格見 [SPEC.md](SPEC.md)。
