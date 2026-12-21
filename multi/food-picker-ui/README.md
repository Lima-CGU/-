# PICTAMEAL「改菜名」食物搜尋 — 整合套件

給負責把這個畫面接進現有介面的 TA。版本日期：2026-12-21。聯絡：Richard。

## 1. 這個套件做什麼

「點選」模式的食物名稱，現在改成連到**食物資料庫**。使用者按「改菜名」之後，開出一個搜尋畫面：**打字搜尋**，或**用分類一層一層點**，選定一個食物後按確認，程式拿到那個食物的資料（含熱量基準）。

操作順序：**先確認食物名稱，再調這個食材的份量**；烹調、其他（油、鹽、糖）沿用現有畫面。

| 在範圍內 | 不在範圍內（下一步） |
|---|---|
| 改菜名的搜尋／分類畫面 | 份量換算成熱量、整道菜熱量加總 |
| 名稱完全相同時自動確認 | 烹調方式、油、鹽、糖如何影響熱量（沿用你們現有的規則） |
| 找不到時列出相似項目、或直接用自己輸入的名稱 | 語音、對話模式、吃剩比例 |
| 依食物縮減單位按鈕的輔助函式 | |

這個套件**沒有**看過你們現有的程式碼，介面是依截圖設計的。所以元件是獨立的，你們要用多少、放哪裡，可以自己決定。

## 2. 先看這個

1. 雙擊 `reference/food-picker-mockup.html`，在瀏覽器打開（不需要伺服器）。這是完整的互動示意，手機寬度最準。
2. 右上「給 TA 的整合說明」分頁有流程、畫面狀態、搜尋規則、尺寸規範。
3. 再開 `examples/with-database.html` 和 `examples/without-database.html`，這兩個是最小範例，約 40 行，直接照抄就能接。

## 3. 檔案

```
food-picker/food-picker.js     元件本身（純 JS，沒有相依套件）
food-picker/food-picker.css    元件樣式（所有 class 都以 pk 開頭，不會跟你們的 CSS 衝突）
data/foods.json                完整資料庫，3180 筆、21 個主要分類，含各營養素
data/foods.compact.js          精簡版，只含元件需要的 8 個欄位，164 KB，用 <script> 載入
data/build-picker-data.js      用 foods.json 重新產生 foods.compact.js
examples/with-database.html    範例 A：有資料庫
examples/without-database.html 範例 B：沒有資料庫
reference/food-picker-mockup.html  完整互動示意（含說明分頁）
```

## 4. 兩種接法

### A. 有資料庫（建議）

```html
<link rel="stylesheet" href="food-picker/food-picker.css">
<script src="data/foods.compact.js"></script>
<script src="food-picker/food-picker.js"></script>
<script>
  var FOODS = FoodPicker.fromCompact(window.PICTAMEAL_FOODS_COMPACT);

  FoodPicker.open({
    root: document.getElementById('screen'),  // 一定要 position:relative，選擇畫面會蓋滿它
    foods: FOODS,
    title: '改菜名',
    currentName: '黑木耳',          // 顯示「目前：黑木耳」，新增食材時留空
    suggestions: ['黑木耳'],         // 系統帶入的名稱（例如照片辨識的結果），顯示成可點的按鈕
    context: { ingredientIndex: 2 }, // 原樣帶回 onConfirm
    onConfirm: function (p) { /* 見第 6 節 */ },
    onCancel: function () {}
  });
</script>
```

使用者可以：打字搜尋、用分類找、選相似項目（熱量以相似項目估算）、直接用自己輸入的名稱（沒有熱量資料）。

### B. 沒有資料庫

不載入 `foods.compact.js`，呼叫時**不傳 `foods`**（或傳 `[]`）：

```html
<link rel="stylesheet" href="food-picker/food-picker.css">
<script src="food-picker/food-picker.js"></script>
<script>
  FoodPicker.open({ root: document.getElementById('screen'), title: '改菜名', currentName: '黑木耳',
    suggestions: ['黑木耳'], context: { ingredientIndex: 2 },
    onConfirm: function (p) { /* p.matchType 一定是 "free"，p.name 是使用者輸入的名稱 */ } });
</script>
```

這時畫面只剩「輸入名稱 → 確認」，沒有搜尋結果、沒有分類。之後想加資料庫，**只要多載入資料並傳 `foods`**，其他程式不用改。

| | A. 有資料庫 | B. 沒有資料庫 |
|---|---|---|
| 要載入的檔案 | css、js、`foods.compact.js` | css、js |
| 搜尋與分類 | 有 | 沒有 |
| `onConfirm` 的 `matchType` | `db`、`estimate`、`free` | 只有 `free` |
| 可以自動確認、縮減單位 | 可以 | 不行（沒有資料可比對） |
| 熱量資料 | 有 | 沒有 |

### 用你們自己的食物清單（不用我們的資料庫）

`foods` 傳任何陣列都行，每一筆至少要有這些欄位：

| 欄位 | 說明 |
|---|---|
| `id` | 整數，不重複 |
| `name` | 名稱 |
| `category` | 主要分類，分類瀏覽用 |
| `subCategory`、`detailCategory` | 次要、及次要分類；沒有就填空字串 `''`，**不要填 null** |
| `unit` | 單位，例如 `碗`、`片`、`公克(g)`、`毫升(c.c.)` |
| `kcal` | 每一個基準量的熱量（單位是公克或毫升時，是每 `refWeightG` 的熱量） |
| `refWeightG` | 1 個單位約幾公克；單位是公克或毫升時是基準量；不知道就 `null` |

如果你是直接載入 `data/foods.json` 而不是 `foods.compact.js`，用 `FoodPicker.normalize(json)` 轉一次，它會保留需要的欄位、補上空字串，並套用我們唯一的分類合併（傳統地方小吃 → 傳統/地方小吃）。

## 5. 接進你們現有的介面

### 5.1 資料模型

資料庫裡沒有「高麗菜培根黑木耳」這種組合，**不能拿整串菜名去比對**。所以對應要放在「食材」這一層：

```js
dish       = { no, ingredients: [ ... ] }       // 單一食物的菜 = 只有 1 個食材
ingredient = { name,                            // 顯示用名稱
               foodId,                          // 對到的資料庫 id；沒對到是 null
               estimate,                        // true = 以相似項目估算
               qty, unit }                      // 份量（下一步）
```

- 菜名不另外存，由各食材名稱串起來。
- 混合菜的菜卡**沒有整道菜的「改菜名」**，改菜名只在食材分頁裡，只影響那一個食材。
- 建議只存 `foodId`，要顯示或計算時再用 `FOODS` 查回來，這樣資料庫更新後不會留下過期的熱量。

### 5.2 按鈕位置

食材分頁的面板裡放一個「改菜名」按鈕，按下去呼叫 `FoodPicker.open`。已對到食物的食材，按鈕改成較輕的「名稱不對？改菜名」，沒對到時是紫色主要按鈕。另有「＋ 加食材」，開同一個畫面（`title: '加一個食材'`、`confirmVerb: '加入'`）。

菜卡上的分頁順序：各食材 ｜ 烹調 ｜ 其他。「烹調」「其他」兩個面板照你們現有的樣子，不用動。

### 5.3 系統帶入名稱時自動確認

名稱本來就對的使用者**不需要先按改菜名**。名稱進來時（照片辨識的結果，或使用者語音、打字的內容），每個食材先試一次：

```js
var pick = FoodPicker.pickPreferred(FoodPicker.findExact(FOODS, ingredient.name));
if (pick) { ingredient.foodId = pick.id; ingredient.estimate = false; }
```

同名有好幾筆（例如「白飯」有「每 1 碗」和「每 100 公克」兩筆）時，`pickPreferred` 自動選以「碗、片、個」這類生活單位計量、又有換算公克資料的那一筆，不問使用者。選錯了，使用者按「名稱不對？改菜名」，搜尋結果會把同名的都列出來。

### 5.4 單位按鈕跟著食物變

食材對到資料庫品項後，份量的單位按鈕只列出能換算的：

```js
var units = FoodPicker.unitsFor(food);   // 例如高麗菜 → ['碗', '克']；甘蔗汁 → ['毫升']
```

還沒對到時，維持你們原本的全部單位（份、個、顆、片、條、匙、克）。換食物後，原本填的單位如果不在新的清單裡，要清掉份量並提示使用者重填。

### 5.5 版面與樣式

- `root` 是選擇畫面的容器，需要 `position: relative` 和固定高度。想蓋滿整個視窗，可加 `.pk { position: fixed; }`。
- 顏色與尺寸用 `--pk-*` 變數控制，不會影響你們的樣式。想對齊你們的主題色：

  ```css
  .pk { --pk-purple: var(--purple); --pk-purple-deep: var(--purple-deep); --pk-line: var(--line); }
  ```
- 尺寸沿用 style.css 的長輩友善標準：所有可點擊元素高度至少 48px，說明文字不小於 16px，結果列品項名 20px。
- 鍵盤：Esc 關閉；開啟時焦點自動進輸入框。畫面開著時，建議你們把底下的主畫面設成 `aria-hidden="true"`，關閉後再移除。

## 6. `onConfirm(payload)` 回傳什麼

| 欄位 | 說明 |
|---|---|
| `matchType` | `"db"` 選到資料庫品項；`"estimate"` 使用者點的是「相似」清單裡的項目，**名稱保留使用者輸入的，熱量借用該品項估算**；`"free"` 使用者自己輸入的名稱，沒有營養資料 |
| `name` | 要顯示在菜卡上的名稱。`db` 時等於 `food.name`；`estimate` 時是使用者輸入的 |
| `food` | `db` 與 `estimate` 時有：`id、name、category、subCategory、detailCategory、unit、kcal、refWeightG` |
| `basisLabel` | 基準量文字，例如「每 1 碗」「每 100 公克」；`free` 時是 `null` |
| `via` | `search`（打字搜尋）、`near`（相似結果）、`browse`（分類瀏覽）、`free`。方便之後分析使用者怎麼找的 |
| `query` | 輸入框最後的文字 |
| `context` | 開啟時給的 `context`，原樣帶回 |

**畫面上一定要標示 `estimate`**，例如「以『糙米飯』估算」，不能顯示成準確值。

## 7. 搜尋規則（寫在 `food-picker.js`，要調整的話看 `searchByName`、`searchNear`）

1. 輸入文字去掉所有空白後比對。名稱「包含」輸入文字才算符合。
2. 排序：完全相同 → 開頭相同 → 其他；同級裡名稱短的在前。
3. 一筆都沒有，才找「相似」的：最長共同連續字串至少 2 個字、涵蓋輸入文字的三分之二以上、而且**結尾的字相同**（同一類食物），最多 5 筆。所以「紫米飯」會列出糙米飯、黑糯米飯，不會列出「紫米酒釀」。
4. **絕不自動選擇**：即使只有一筆結果，也要使用者自己點、再按確認。長輩單手點擊容易點錯列，選錯食物後面的熱量全都會錯，多一步確認比較划算。
5. 每一列都顯示分類與基準量，因為同名品項可能熱量差很多。

## 8. 資料

- 3180 筆：1000 筆來自團隊提供的食材問卷表（含麥當勞等速食品牌），2180 筆來自衛福部食藥署「食品營養成分資料庫」（政府資料開放平臺；熱量取「修正熱量」，單位統一為「每 100 公克」）。對外散布前，請自行確認該資料集的授權條款。
- 同名時，兩份資料並存，沒有互相取代。
- 重新產生精簡版：`node data/build-picker-data.js data/foods.compact.js`（在套件根目錄執行，需要 Node.js）。
- 重新從原始 Excel 與政府資料產生 `foods.json` 的程式不在這個套件裡，在團隊的 repo：`data/build-foods-db.js`。

### 已知的資料問題（沒有自己更正）

- **鵪鶉蛋**：熱量寫 3.4 kcal，實際一顆約 15 kcal，疑似原始表格誤植。
- **白飯有兩筆且不一致**：問卷表的「每 1 碗 284 kcal（約 200 公克）」換算成每 100 公克是 142 kcal，政府資料是 182 kcal，差約 28%。目前自動選前者（單位對使用者較友善），不代表它比較準，建議團隊核對。
- 約 122 筆單位不是公克／毫升、也沒有 `refWeightG`，這些食物的單位按鈕只會有原生單位，不會有「克」。

## 9. 需要你們決定的事

1. **食材清單現在是誰產生的？** AI 直接回傳食材陣列，還是前端把菜名切開？改菜名之後，食材分頁是依新名稱重建，還是維持原樣？這份設計假設「食材清單是獨立資料，菜名只是顯示用」。如果你們是由菜名推出分頁，要改成先有食材清單、再由它組出菜名。
2. **烹調、油、鹽、糖對熱量的影響**，沿用你們現有的規則。示意頁裡「油」的選項（少油／正常／多油）是占位，請用你們現有的選項。
3. **份量換算成熱量**：下一步，這個套件沒有做。注意：我們熱量原型的 `foodMatch.js` 有 `PictaMealFoodMatch.calculateNutrition`，但它對碗、份、個是用 **XS–XL 尺寸倍數**，不是數量；只有公克、毫升是「實際輸入量 ÷ 基準量」。你們的畫面是「數量 × 單位」（例如 1½ 碗、150 克），所以不能直接套用，要另外算。可以這樣算（還沒有實作過，請 TA 驗證）：
   - 單位是碗、份、個：`熱量 = kcal × 數量`
   - 單位是克，食物的單位是公克／毫升：`熱量 = kcal × 克數 ÷ refWeightG`
   - 單位是克，食物的單位是碗、份、個（有 `refWeightG`）：先換成份數 `克數 ÷ refWeightG`，再 `熱量 = kcal × 份數`

## 10. 接好之後的檢查清單

- [ ] 名稱對的食材（例如「高麗菜」）不按改菜名，就已顯示為已確認，單位只剩「碗」「克」。
- [ ] 搜尋「黑木耳」：列出木耳等名稱相近的項目。
- [ ] 搜尋「紫米飯」：先說找不到，列出糙米飯、黑糯米飯等，不列出紫米酒釀；選一個後，確認鈕寫「確認用『…』估算」。
- [ ] 搜尋「zzqq」：只有「直接用我輸入的名稱」和「用分類找」。
- [ ] 選「相似」項目後，畫面上有標示「以『…』估算」。
- [ ] 按 ✕ 或 Esc 關閉後，原本的名稱沒有被改動。
- [ ] 用 430px 寬的手機視窗檢查，沒有橫向捲動，最下面的確認鈕沒被切到。
- [ ] 沒有資料庫時（範例 B），輸入名稱就能確認，`matchType` 是 `free`。
