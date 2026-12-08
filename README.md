# 台中城市踩地雷 3D

[開始遊戲](game.html) · [整盤測試站](https://3wa.tw/demo/htm/game/minesweeper_3D_mine3_full_test/game.html?seed=summer-park&v=full-2) · [MINE3 兩段樣板測試站](https://3wa.tw/demo/htm/game/minesweeper_3D_mine3_test/game.html?seed=TC-MINE-0&v=mine3-1) · [四鏡頭概念預覽](index.html) · [MINE1 實玩影片](snapshot/play/game.mp4)

以 3WA EasyMap 8 顯示台中正射影像。初級 9×9／10 雷，中級 16×16／40 雷，高級 30×16／99 雷。方案 A 的最大範圍約 1.44 × 1.45 km，三種難度都以七期原中心配置正方形格。高級盤維持東西寬約 1.44 km，南北縮至約 0.77 km，夏綠地樣段仍在盤內。

E8-MINE2 灰模的同圖路徑由 3WA E8 共用 Three r178 場景提供。原灰模棋盤基準為 102.83 m。從「操作與設定」點「近看格蓋」，再按「看街景」可用同一台地圖相機降至市政北五路。[全景](snapshot/mine2/01-overview.jpg) · [拆格](snapshot/mine2/02-detail.jpg) · [構圖對照](snapshot/mine2/04-構圖對照.jpg) · [無剪接測試](snapshot/mine2/05-同圖下降.mp4) · [模型與高程來源](city-assets/來源.md)

點第一格開始計時，首擊安全。右鍵、長按或標記模式輪替旗、問號、空白；已開數字周圍的旗數足夠時可開鄰格。每揭開一個新的安全格加 10 分，翻完所有安全格即勝。拖曳平移，滾輪或雙指縮放。「看街景」進入市政北五路，返回時保留原棋盤和鏡位。「操作與設定」內可開啟音效、降低動態或使用鍵盤平面棋盤。可用 `?seed=TC-MINE-0` 重現示範種子，初級示範首格為第 5 列第 5 欄。

## E8-MINE3 整盤工作版

七期四區依地理圖資鋪設建物、道路與綠地，近看逐區補上騎樓、陽台、店窗、樹蔭及活動的車人。按「看街景」先到夏綠地，再由「逛其他街區」前往四區、歌劇院或選格周邊。按「回棋盤」恢復入街前的鏡位。用滾輪或雙指拉遠到棋盤高度，會在目前的鏡位恢復翻格和標記，棋局與得分保留。歌劇院使用 OSM 外輪廓與原創曲牆量體，按棋盤限高壓縮了展示高程。道路寬度、交通配時及建物立面採展示設定。[四區圖資與來源](full-city/README.md) · [歌劇院官方建築說明](https://www.npac-ntt.org/about/architecture/design)

全景相機朝東。遊戲採用 0 公尺平地基準，棋盤懸在地面上方 22 公尺。以固定午後日照、透亮方格與青綠外框整理畫面。街景近看時淡出棋盤，高處建物與底圖仍在同一 E8 原生場景。實際操作畫面可對照第一階段概念圖。 [整盤全景](snapshot/mine3-full/overview.jpg) · [拆格近景](snapshot/mine3-full/open-detail.jpg) · [東南街景](snapshot/mine3-full/se.jpg) · [手機尺寸](snapshot/mine3-full/mobile-se.jpg)

## 地圖與建模

- 全景使用國土測繪中心 PHOTO2 正射影像與 OpenFreeMap 建物圖層。放大至樣段可在同一張地圖觀察 Blender 製作的公車、汽車、行人及街道設施。交通為示意動畫。[國土測繪圖資服務雲](https://maps.nlsc.gov.tw/) · [OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/)
- 樣段沿夏綠地公園側的市政北五路，從惠來路二段經惠中三街到惠中二街。以 OpenStreetMap 道路與 77 筆建物輪廓建置。67 棟以登錄樓層估高，另 10 棟按預設層數示意。店面、騎樓、樹木及光照為美術重建。三個路口與市府圖資的對照另附量測記錄。[路口對位記錄](street/georeference.md) · [臺中市道路資料](https://data.gov.tw/dataset/162899)
- Blender 5.3 的可編輯場景包含三台相機、十秒角色動畫、已打包的 ImageGen 店面圖與自製樹葉材質。場景生成器以公尺為單位，模型原點為 120.6423417°E、24.1622620°N。網頁按需載入 Draco 壓縮 GLB，街段仍在視野內時車和行人會持續移動。[可編輯 Blender 場景](street/source/taichung-park.blend) · [場景生成器](street/build_scene.py) · [網頁模型](street/park-edge.glb)
- 建物輪廓資料 © OpenStreetMap contributors。衍生輪廓資料表以 ODbL 1.0 提供，每筆保留原始 way ID 與估高來源。2026-12-08 依範圍 120.6385,24.1578 至 120.6451,24.1655 擷取，以樣段中心半徑 380 公尺過濾閉合輪廓。[輪廓資料](street/footprints.json) · [OpenStreetMap 資料與授權](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
- 安全格卡榫、連開音階與棋盤低頻衝擊均由 Web Audio 即時合成。遊戲預設開啟完整動畫及音效。音效在瀏覽器收到第一次有效的操作後開始播放，可在設定關閉。略過演出或重開會停止當前音效。

## 執行與驗證

遊戲透過同源的 `/inc/javascript/easymap8/` 載入 3WA E8 runtime 與內建 Draco decoder。棋局存於當前分頁。原版位於相鄰的 `minesweeper/` 目錄。

回歸測試覆蓋三個預設難度、首次開格、旗與問號、大區連開、正確與錯誤的周邊開格、計時封頂、勝負停錶及同局重試。瀏覽器測試核對全盤 817 個格心的拾取、拖曳與雙指不誤翻、長按只標記一次、街景返回及低動態。本版實際渲染畫面與第一階段概念圖分開保存。[實玩畫面](snapshot/play/) · [展示與派工規格](展示與派工.md)
