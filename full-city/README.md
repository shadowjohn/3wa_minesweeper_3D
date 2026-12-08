# 七期棋盤的地理資料

範圍是東經 120.6355–120.6497、北緯 24.1558–24.1688，約 1.44 × 1.45 公里。四區共 2,652 個具有不同來源 ID 的建物輪廓、480 段道路／步道、29 處綠地、191 個過街或號誌節點。

| 檔案 | 建物 | 道路／步道 | 綠地 | 過街／號誌 |
|---|---:|---:|---:|---:|
| nw.json | 553 | 130 | 5 | 50 |
| ne.json | 1,171 | 156 | 8 | 49 |
| sw.json | 607 | 77 | 4 | 39 |
| se.json | 321 | 117 | 12 | 53 |

道路和綠地裁到棋盤邊界。建物只要其輪廓與棋盤相交，就保留整棟平面。道路按中點、面按內部代表點分區，一個圖徵只存一次。四檔計 1,483,007 bytes。在本機各檔分開以 gzip level 6 壓縮，合計 272,564 bytes。

## 來源與權利

- **建物**來自本案指定的 3WA Easymap Server 臺中建物圖層 8。此次從 8.db 表 8 的 WGS84 幾何與模型欄位擷取。來源模型日期包括 2025-09（2,391 筆）、2014-12（260 筆）和 2016-12（1 筆）。資料包含國土測繪中心三維建物模型更新成果及臺中市 1/1000 資料。建物的使用與供應範圍依原圖資授權，本套文件只描述本案展示。官方另有供應與申購說明。[國土測繪中心成果公告](https://www.nlsc.gov.tw/NLSC_Content.aspx?n=1454&s=339861)
- **道路、綠地、節點及部分用途標示**來自 © OpenStreetMap contributors，採 Open Data Commons Open Database License 1.0。輸入為有緩衝的官方 XML 地圖擷取。建物用途另附來源，標為 `osm-landuse` 的 317 棟是地塊用途推估，`osm-building` 的 266 棟對上 OSM 建物標籤，其餘 2,069 棟為未分類。[原始地圖範圍](https://www.openstreetmap.org/?bbox=120.6352%2C24.15555%2C120.65%2C24.16905) · [OpenStreetMap 著作權與署名](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
- **高程**取自本案既有 `all-taiwan-candidate-20261116-v1` Terrain-RGB 供應。按 z14 像元中心雙線性取樣。在樣段套用同一張展示用修正磚，讓道路與地面對得上。實際垂直基準資料未提供。[街廓高程與修正磚](../street/georeference.md)

## 取得整盤測試資料

四區 JSON 包含建物輪廓，依原圖資授權供應。測試站已備妥這版資料。內部開發時將經授權的 `nw.json`、`ne.json`、`sw.json`、`se.json` 放入本目錄，或由下方步驟重建。關卡可在缺少整盤資料時載入夏綠地樣板。

## 檔案與座標

每個象限都含 `origin`、`buildings`、`roads`、`parks`、`crossings`。原點 `[120.6423417,24.162262]` 的順序為經度、緯度。頂點格式 `[E,N,Z]` 表示東向、北向、絕對顯示地面高程，單位皆為公尺。以局部等距近似換算，E = (經度 − 120.6423417) × 101453.26981095174，N = (緯度 − 24.162262) × 111195.0802335329。E、N 保留到 0.01 m，Z 保留到 0.1 m。環閉合，第 1 環為逆時針外環，後續為洞。

- 建物 `id` 為 E8 的 `build_id`。`height` 為相對地面的原始模型高度或明確標示的替代值。`heightSource=e8-build_h` 共 2,636 筆；另 16 筆沒有正值或樓層，使用明示的 6.4 m 高度。`heightSourceCode`、`outlineSource`、`vintage`、`floors` 保留來源欄位。原模型高度（含極低構造物）介於 0.01 至 172.28 m。程式另行決定棋盤下可見高度。`ground` 是內部代表點地面高程，`rings` 含各角落地面高程。`frontEdge` 是外環朝向附近車道的兩個頂點索引；`roadClass` 為其車道分類。若建物面積 40% 以上與 MINE3 原 OSM 建物或八個立面輪廓重合，`sample=true` 交給既有模型呈現，共 71 棟。
- 道路 `id` 含 OSM way ID。若同一條路多次進出棋盤，裁後各段以 `:序號` 區分。`points` 沿中心線保留原始折點，並在 24 m 內加取地面。`class` 是可通行的繪圖分類，`width` 是總路幅（m），`lanes` 為來源車道數或分類預設，`oneway` 為 0（雙向）、1（順點序）、−1（逆點序）。本次 480 段都沒有可解析的 OSM 路幅測量，`widthSource=class-estimate`。`bridge=true` 只表示 OSM 標註，地面取樣不代表橋面高度。地形、路況、車流方向都不作導航用途。
- 綠地 `id` 對應 OSM way/relation，`class` 是 park、grass、garden 或 village_green，`rings` 保留洞。街道節點 `kind` 分 crossing（79 點）、traffic_signals（112 點），`point` 存三維位置。小區有無樹木、號誌的顯示演出另由遊戲決定。
- `terrain.json` 提供 124 × 124 格、間距 12 m 的取樣，補足車道外側等位置。`west`、`south` 是第 0 欄、第 0 列的 E/N。列由南向北，`heights[row*cols+col] * scale` 即公尺，scale = 0.1。`metadata.json` 保存計數、坐標換算常數及兩個主要輸入 SHA-256。

## 重建

1. 在可讀原圖層的主機執行 `python3 extract_e8_buildings.py /var/www/html/easymap_server/uploads/8/8.db > e8-buildings.json`。這個中間檔和 DB 放在發佈目錄之外。SQL 只讀本案所需模型欄位，使用帶約 150 m 緩衝的索引窗。
2. 取得官方 `https://api.openstreetmap.org/api/0.6/map?bbox=120.6352,24.15555,120.65,24.16905` 作為 `district.osm`。官方即時地圖會更新。若要逐位元重建，使用與 metadata 雜湊相同的留存擷取檔。把原 z14 地形圖磚放在本機目錄，依 `14-X-Y.png` 命名。區內跨 `14-13682-7057.png` 與 `14-13682-7058.png` 兩張；前者 SHA-256 為 `85c12495cdef48bd075f1872f447b2dbec58fab469bea3af2cfb8596494d6f03`。後者使用遊戲附的 `street/terrain-patch.png`。
3. 以 Python 3.10 以上、Shapely 2 及 Pillow 執行 `python full-city/prepare_city.py /path/to/e8-buildings.json /path/to/district.osm /path/to/dem`。輸出各象限、地形與 metadata，可用 `--output` 指定驗證用目錄。

空間驗證獨立使用同圖層的 WGS84 空間索引 Shapefile 以固定邊界做 `ogr2ogr -spat` 查詢，回傳 2,652 個 ID，與遊戲四檔逐一相符。所有建物與綠地環均有效且閉合。裁剪後道路在西、東、南、北四邊各有 20、24、20、29 個通達邊界的端點。這些驗證涵蓋資料幾何與對位，沒有現勘核對實際出入口、路幅或建物用途。
