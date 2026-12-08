# 台中城市踩地雷 3D

[開始遊戲](game.html) · [四鏡頭概念預覽](index.html) · [26 秒實玩影片](snapshot/play/game.mp4)

以 3WA EasyMap 8 顯示台中正射影像。初級 9×9／10 雷，中級 16×16／40 雷，高級 30×16／99 雷。三種難度沿用同一地理範圍，東經 120.548°–120.758°、北緯 24.102°–24.239°。

點第一格開始計時，首擊安全。右鍵、長按或標記模式輪替旗、問號、空白；已開數字周圍的旗數足夠時可開鄰格。每揭開一個新的安全格加 10 分，翻完所有安全格即勝。拖曳平移，滾輪或雙指縮放。「看街景」進入市政北五路，返回時保留原棋盤和鏡位。「操作與設定」內可開啟音效、降低動態或使用鍵盤平面棋盤。可用 `?seed=TC-MINE-0` 重現示範種子，初級示範首格為第 5 列第 5 欄。

## 地圖與建模

- 全景使用國土測繪中心 PHOTO2 正射影像與 OpenFreeMap 建物圖層。放大至樣段可觀察依路線移動的車人簡模，街景切換至 Blender 製作的公車、汽車、行人及街道設施。交通為示意動畫。[國土測繪圖資服務雲](https://maps.nlsc.gov.tw/) · [OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/)
- 樣段沿夏綠地公園側的市政北五路，從惠來路二段經惠中三街到惠中二街。以 OpenStreetMap 道路與 77 筆建物輪廓建置。67 棟以登錄樓層估高，另 10 棟按預設層數示意。店面、騎樓、樹木及光照為美術重建。三個路口與市府圖資的對照另附量測記錄。[路口對位記錄](street/georeference.md) · [臺中市道路資料](https://data.gov.tw/dataset/162899)
- Blender 5.3 的可編輯場景包含三台相機、十秒角色動畫、已打包的 ImageGen 店面圖與自製樹葉材質。場景生成器以公尺為單位，模型原點為 120.6423417°E、24.1622620°N。網頁按需載入 Draco 壓縮 GLB，離開街景時暫停角色更新。[可編輯 Blender 場景](street/source/taichung-park.blend) · [場景生成器](street/build_scene.py) · [網頁模型](street/park-edge.glb)
- 建物輪廓資料 © OpenStreetMap contributors。衍生輪廓資料表以 ODbL 1.0 提供，每筆保留原始 way ID 與估高來源。2026-12-08 依範圍 120.6385,24.1578 至 120.6451,24.1655 擷取，以樣段中心半徑 380 公尺過濾閉合輪廓。[輪廓資料](street/footprints.json) · [OpenStreetMap 資料與授權](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
- 安全格卡榫、連開音階與棋盤低頻衝擊均由 Web Audio 即時合成。玩家可在設定中開啟音效，略過演出或重開會停止正在播放的聲音。

## 執行與驗證

遊戲使用同源的 `/inc/javascript/easymap8/` 及 `/inc/javascript/three.js/r155/`。從 3WA 的遊戲網址開啟即可，棋局存於當前分頁。原版位於相鄰的 `minesweeper/` 目錄。

回歸測試覆蓋三個預設難度、首次開格、旗與問號、大區連開、正確與錯誤的周邊開格、計時封頂、勝負停錶及同局重試。瀏覽器測試核對全盤 817 個格心的拾取、拖曳與雙指不誤翻、長按只標記一次、街景返回及低動態。本版實際渲染畫面與第一階段概念圖分開保存。[實玩畫面](snapshot/play/) · [展示與派工規格](展示與派工.md)
