# PICTAMEAL · AI 飲食紀錄(階段 1:拍照上傳 + 真實菜色辨識)

參考 [PICTAMEAL](https://mhealth.jmir.org/2025/1/e60070) 研究中的「AI 影像辨識飲食回報」流程,重製前四格畫面(A 開始 → B 拍照 → C 確認上傳 → D 辨識菜色),用手機外框呈現。

**目前狀態**:前端 + 後端都已串接,照片一上傳就由後端呼叫 OpenAI 的 GPT-4o 自動框出每一道菜的位置並辨識,直接回傳繁體中文菜名;辨識錯的框可以刪除,漏掉的菜也能自己拖曳補框。

## 修改流程:每次修改後的自我審查

用 Claude Code 修改這個專案時,每次 commit 之前都要做一輪自我審查(完整步驟寫在 `CLAUDE.md` 最上方「每次修改後的自我審查(必做)」):自動檢查(`node --check`、小測試、用 Playwright 以 A/B/C 三組各開一次頁面並用假資料模擬後端)→ 5 個子代理分別審查正確性、研究資料完整性、三組公平性、手機介面、安全與隱私 → 另一個子代理逐一重現、排除誤報 → 修好確認的問題(最多來回 2 輪)。會改變實驗設計的地方(欄位、選項、預設值的數字、三組差異、計分規則、流程順序)不自己改,留給研究助理決定。回報用繁體中文分成「已修好」「需要研究助理決定」「已知但暫時不修」三段,並附手機截圖。

## 檔案結構

```
photo-upload-site/
├── index.html   # 手機外框四格畫面 + 下方上傳紀錄
├── style.css    # PICTAMEAL 活力主題樣式(手機外框、畫面切換、邊界框/圓點/泡泡)
├── script.js    # 畫面導覽、拍照、自動辨識框選、手動補框、寫入上傳紀錄
├── backend/     # Node.js 後端,代理呼叫 OpenAI GPT-4o 辨識菜色
└── README.md
```

## 目前的使用者旅程

1. **A 開始**:品牌畫面,按「開始拍照」
2. **B 拍照**:開啟裝置鏡頭,可拍照或改用「從相簿選」上傳既有照片
3. **C 確認上傳**:預覽照片,按「確認上傳・開始辨識」
4. **D 辨識菜色**:一進到這個畫面,前端就把整張照片送到後端請 GPT-4o 自動找出每一道菜的位置和名稱。信心度達門檻(預設 85%,見下方說明)時直接把結果畫在照片上,框中央的圓點顯示「待判」,點一下就直接確認;信心度低於門檻則跳出畫面下方的候選菜名對話框,列出最多三個候選讓使用者選,按 Confirm 套用、按 Cancel 退回原本狀態。辨識錯的按框上的「×」刪掉;AI 漏掉的菜可以拖曳畫面左下角的空白框圖示到照片上補一個框,拖曳邊角調整範圍後按「✓ 確認範圍」送去辨識(套用一樣的信心度規則,一樣可能跳候選對話框);全部沒有還在辨識中或未確認的框,才能按「完成 · 存入日記」
5. 完成的餐點會出現在頁面下方「上傳紀錄」清單,顯示辨識出的菜名清單。

**為什麼候選對話框改成只在信心度不足時才跳出?**
原始規格是 AI 辨識完成後一律彈出候選菜名對話框讓使用者選,但實測下來 GPT-4.1 的信心度普遍偏高,每次都要多點一步反而拖慢流程。因此改為信心度低於門檻(預設 85%,常數 `CONFIDENCE_DIALOG_THRESHOLD`,見 `script.js`)才觸發候選對話框,其餘時候直接顯示辨識結果、待使用者點圓點確認;使用者仍可透過語音修正、細部調整、或拖曳補框,在任何信心度下修正菜名。

**邊界框怎麼來的?**
一開始試過用 OpenCV.js 的 Hough Circle Transform 自動抓圓盤/圓碗位置,但遇到真實照片(盤子大小不一、重疊擺放、光影雜訊)常常框錯或抓到一堆假的圓,調參數也無法穩定解決——這是傳統影像處理方法的本質限制。後來先改成讓使用者自己拖曳畫框確保位置準確,現在則是換成請 GPT-4o 這種多模態模型直接對整張照片估計每道菜的邊界框位置(百分比座標),不用使用者動手畫;因為是「估計」而非精準物件偵測,位置不一定完全貼合,所以保留手動增刪框的能力當作修正機制。

**為什麼現在是整張照片一次辨識,而不是裁切後逐一辨識?**
舊的 Hugging Face 食物辨識模型是「分類」模型,一次只給一個答案,所以當時得把每道菜裁切下來、一次只送一道菜辨識。GPT-4o 是多模態模型,能一次「看懂」整張照片裡有哪些不同的菜、各自在哪個位置,所以自動辨識時改成整張照片一次送出、一次回傳所有菜名跟位置,效率更好;手動補框時仍然是裁切單一區域送去辨識,做法跟舊版一樣。

**Diary 畫面:為什麼 Edit 跟 Expand 合併成一個 ✏️ 入口?**
參考論文(JMIR mhealth 2025 e60070)的設計裡,AI 只負責辨識菜名,份量/烹調方式/糖/鹽等細部屬性一律由使用者自行填寫。因為這些屬性變成「每道菜都要填」的必經步驟,而不是偶發才需要的修正,原始規格裡分開的「Edit(改菜名)」跟「Expand 後編輯屬性」兩個入口,合併成 Diary 卡片上單一的 ✏️ 圖示——點一次就能同時修改菜名跟全部細部屬性,不用先進去看詳情、再另外找地方改名字。🎤 語音修正菜名維持獨立(語音天生只適合修正名稱這種短文字,不適合用來選份量/烹調方式)。新加入的菜色屬性預設全部空白,不放任何範例文字,逼使用者自己填。

## `backend/` 是做什麼的

一個小的 Node.js/Express 伺服器,接收照片後代替瀏覽器呼叫 OpenAI 的 GPT-4o 多模態模型辨識(API Key 不能放前端,必須由伺服器代呼叫)。提供兩個端點:`POST /api/detect` 送整張照片,自動找出所有菜的位置和名稱;`POST /api/recognize` 送單一裁切區域,辨識一道菜(手動補框時使用)。環境變數用 `OPENAI_API_KEY`(選填 `OPENAI_MODEL`,預設 `gpt-4o`)。目前已部署在 Render,前端 `script.js` 裡的 `BACKEND_URL` 指向這個部署網址。

## 熱量計算(A 組 Page 4)

每道菜 5 個欄位填完,前端會呼叫 `POST /api/nutrition`,結果顯示在菜名右邊的熱量標籤(點開看算式與蛋白質/脂肪/醣類/鈉)、照片標籤的第二行、底部整餐熱量(估算值),並和紀錄一起存檔。流程:後端先從 foods1000(老師提供、私有,存在 Firestore)和 TFND(衛福部食藥署,`backend/data/tfnd.json`)各找最接近的 10 筆候選 → 由 AI **只挑編號與比對程度**(exact / close / approx / none,不能回傳任何數字)→ 用固定公式計算。

**計算規則(照老師的「熱量計算功能總結」)**

- 離散單位(份/碗/個/顆/片/根/條/粒/塊/隻/瓣/杯/盒/臺/湯匙/茶匙/把):總熱量 = 資料庫熱量 × 尺寸倍數。
- 連續單位(公克 g / 毫升 c.c.):總熱量 = 資料庫熱量 ÷ 重量基準 × 實際份量。TFND 的基準是 100 g;foods1000 用它自己的重量欄。實際份量由「食物類型 × 尺寸」對照表決定(10/22 起不再用容器;水果用每顆公克數 × 個數)。
- 蛋白質、脂肪、醣類用和熱量相同的倍數換算。
- 鹽只影響鈉:鈉(mg)= 品項本身的鈉(同樣倍數換算)+ 鹽的茶匙數 × 2358;無鹽 = 0。
- 糖只記錄,不影響任何數字。烹調方式只影響「用油」(下一點)。
- **用油(老師 10/21)**:依烹調方式加上用油的熱量:用油茶匙數 = 對照表 × 尺寸倍數(XS 0.5 / S 0.75 / M 1 / L 1.5 / XL 2)× 數量(**只有熱量計算真的用到數量時才乘**,例如比對到以「隻」計的品項;比對到以「份」計的品項時數量沒有用到,油也只算 1 份,10/22 修正)。1 茶匙油 = 5 g = 45 kcal、脂肪 5 g。比對到的品項名稱裡已經有烹調方式(例如「炸雞腿」「炒青菜」「煎蛋」,關鍵字:炒、煎、炸、烤、燒烤、烘焙、酥、滷、燉、蒸、煮、燙)時不加油,避免重複計算(「炸醬」「紅燒」這類不是烹調方式的詞不算,見下方菜名的例外)。有加油時,熱量標籤點開會多一行「食物 ○ kcal＋用油 ○ kcal(○ 茶匙油)」,算式後面也有「＋ 用油 ○ 茶匙 ○ kcal」。存檔的 `nutrition` 多了 `foodKcal`、`oilTeaspoons`、`oilKcal`(`kcal` 是含油的總數)。
- 換算後每公克超過 9.5 大卡視為資料異常:不顯示數字,回傳 `anomaly` 並寫 log。
- 比對程度 none → 不計算,顯示「無法估算」。approx → 顯示「(近似)」。
- **混合菜餚(10/23)**:像「甜椒炒香腸」這種資料庫裡沒有整道菜的菜,AI 會選它的「主要食材」(和食物類型相符的那個,通常是菜名最後的名詞,例如香腸),比對程度記為近似(approx);TFND 品項標示「樣品狀態:生」不代表不能用(烹調和用油另外算)。以前的規則寫「混合菜餚只有生的原料就填 none」,所以「甜椒炒香腸」被判成無法估算。只有清單裡連主要食材都沒有時才是 none。
- 候選分成 A(份/碗/顆/根/片/個/杯等離散單位,通常是 foods1000)和 B(每 100 g / 公克 / 毫升)。只要 A 裡有同一種食物(名稱不必完全相同,例如水煮蛋 → 以「顆/個」計的雞蛋),一律選 A;找不到才用 B 加份量對照表。
- 同樣的輸入會快取(挑選結果依「菜名、食物/飲料、食物類型、飲料是否無糖、有沒有數量」快取),不重複呼叫 AI。

**設定檔 `backend/nutrition-config.js`——裡面每一個數字都標了「待老師確認」:**

| 設定 | 目前的預設值 |
|---|---|
| 尺寸倍數(目前所有食物分類共用;結構已是「依分類設定」,之後在 `byCategory` 填各分類自己的倍數即可) | XS 0.5、S 0.75、M 1.0(固定)、L 1.5、XL 2.0 |
| 份量對照(`FOOD_TYPE_PORTIONS`,食物類型 × 尺寸,10/22)・staple 主食 | XS 100 g、S 150 g、M 200 g、L 300 g、XL 400 g【待老師確認】 |
| ・protein 蛋白質 | XS 45 g、S 70 g、M 90 g、L 135 g、XL 180 g【待老師確認】 |
| ・vegetable 蔬菜 | XS 50 g、S 75 g、M 100 g、L 150 g、XL 200 g【待老師確認】 |
| ・soup 湯品 | XS 150 ml、S 250 ml、M 350 ml、L 500 ml、XL 700 ml【待老師確認】 |
| ・snack 點心 | XS 30 g、S 50 g、M 80 g、L 120 g、XL 160 g【待老師確認】 |
| ・beverage 飲料 | XS 150 ml、S 250 ml、M 350 ml、L 500 ml、XL 700 ml【待老師確認】 |
| ・other 其他 | XS 75 g、S 110 g、M 150 g、L 225 g、XL 300 g【待老師確認】 |
| 水果每個的公克數(`FRUIT_PIECE_GRAMS`;比對到每 100 g 的品項時 × 個數) | XS 50 g、S 100 g、M 150 g(中等大小)、L 200 g、XL 250 g【待老師確認】 |
| 每種烹調方式的用油茶匙數(`OIL_TEASPOONS`,M 份量) | 生食、沙拉、水煮、蒸、燉、滷、不適用 0;烤、燒烤、烘焙 0.5;炒、煎 1;炸 2【待老師確認】 |
| 每茶匙油(`OIL_PER_TEASPOON`) | 5 g、45 kcal、脂肪 5 g【待老師確認】 |
| 品項名稱已含烹調方式就不加油(`COOKED_NAME_WORDS`) | 炒、煎、炸、烤、燒烤、烘焙、酥、滷、燉、蒸、煮、燙【待老師確認】 |
| 鹽的茶匙數 | 無鹽 0、1/4 茶匙 0.25、1/2 茶匙 0.5、3/4 茶匙 0.75、1 茶匙 1 |
| 每茶匙鹽的鈉 | 2358 mg |
| 異常門檻 | 9.5 kcal/g |
| 可數單位(×數量) | 隻、顆、個、片、根、塊、粒、條;同類:個=顆=粒、根=條 |

註:份量對照表只在比對到公克/毫升品項時使用;湯品、飲料以毫升計,其他以公克計,單位不同時視為 1 ml ≈ 1 g。`/api/nutrition` 不再需要 `containerType`;舊紀錄或舊頁面送來的容器值(plate/bowl/cup/lunchbox/none)照收但一律忽略,沒有 `foodType` 時用菜名猜(`guessFoodType`)。

前端的顯示與計算是共用元件 `calorie.js`(`window.PictaCalorie`),B 組之後只要送出同樣的 `pictameal:dish-detail-complete` 事件、用同一組顯示函式即可。

## 依食物類型的預設值與適用欄位(老師 10/21、10/22 決定,三組共用)

起因:老師測一顆柿子時,欄位被迫選「容器:杯子、烹調:水煮」這類不適合水果的選項。現在每道菜會依「食物類型」只問適用的欄位,並先帶入對應的預設值。

**要改數值請改這一個檔案:`backend/field-defaults.js`**。後端(`server.js`、`chat.js`、`nutrition-*`)用 `require` 讀它,App 頁面也直接載入同一個檔案(`<script src="backend/field-defaults.js">`,GitHub Pages 會發佈整個 repo),所以只有一份,不會兩邊不一致。改完要把 `sw.js` 的 `CACHE_NAME` 加 1,並重新部署 Render。

**食物類型 `foodType`**:`/api/detect` 每道菜多回傳一個 `foodType`,只能是 staple(主食:飯、麵、麵包)、protein(肉、魚、蛋、豆製品)、vegetable(蔬菜)、soup(湯)、fruit(水果)、beverage(飲料)、snack(點心、甜點)、other。不合法或沒有就當成 other;飲料(category = beverage)一律是 beverage。對話中新增的菜沒有經過辨識,改用菜名的關鍵字猜(例如有「湯」→ soup,有「飯/麵」→ staple),猜不到就是 other。

**菜名猜食物類型(`guessFoodType`,10/23)**:對話中新增的菜、改名、舊紀錄沒有 `foodType` 時用菜名猜。順序:湯 → 水果 → 點心 → 主食(飯、麵、粥…)→ 蛋白質 → 蔬菜 → 最後才是「玉米、地瓜、馬鈴薯」這類澱粉類蔬菜算主食。所以菜名同時有蔬菜和玉米的字(「玉米炒蔬菜丁」「三色蔬菜」)是蔬菜,有「葉」的(「地瓜葉」)也是蔬菜,「玉米濃湯」是湯,「玉米」單獨或「玉米飯」是主食。測試:`node backend/scripts/test-guess-food-type.js`。

**適用欄位(`APPLICABLE`,全部【待老師確認】)**

| foodType | 顯示的欄位 |
|---|---|
| fruit 水果 | 份量、數量(不問烹調、糖、鹽) |
| beverage 飲料 | 份量、糖(不問烹調、鹽) |
| 其他類型 | 份量、烹調、糖、鹽;可數的菜另外有數量 |

**容器欄位已拿掉(老師 10/22,三組)**:便當裡的菜都裝在同一個盒子,容器無法代表份量。A 組沒有容器頁、日記編輯不顯示容器;B/C 組的 AI 不再問、不再填容器(`chat.js` 的允許值是空的,AI 回的容器會被丟掉);C 組按鈕不會出現「盤子、碗裝、便當盒」;語音不再比對容器的字;「便當盒」(`lunchbox`)也一起拿掉。新紀錄的 `containerType` 存 `null`、`fieldSource` 是 `na`,CSV 仍有這一欄但是空白;舊紀錄裡的容器值保留在資料中(日記不再顯示),熱量計算一律改用食物類型的份量表。

- 不適用的欄位:不顯示、不填預設值,存進紀錄時值是 `null`,來源 `fieldSource` 記成 `na`;CSV 匯出那一欄的值是 `NA`、來源欄是 `na`,看得出是「不適用」(飲料的烹調選項裡本來就有「不適用」這個值,兩者不同)。
- 判斷一道菜是否「填完」、能不能算熱量,只看適用的欄位(和數量)。
- AI 分錯類時(例如把炒菜當成水果):A 組在最後一頁有小按鈕「還要補充其他欄位」,按下去會把被隱藏的欄位加回來(之後這些欄位也要填),記一筆 `edit_opened`(`detail.what = 'hidden-fields'`、`detail.fields` = 哪些欄位,算 1 次使用者操作);B/C 組照常用對話描述,AI 記下的欄位來源是 `ai`。

**預設值(`DEFAULTS`,只填適用的欄位,全部【待老師確認】)**

| foodType | 份量 | 烹調(菜名沒有烹調字時) | 糖 | 鹽 |
|---|---|---|---|---|
| staple 主食 | M | 水煮 | 無糖 | 無鹽 |
| protein 蛋白質 | M | 水煮 | 無糖 | 1/4 茶匙 |
| vegetable 蔬菜 | M | 水煮 | 無糖 | 1/4 茶匙 |
| soup 湯 | M | 水煮 | 無糖 | 1/4 茶匙 |
| fruit 水果 | M | — | — | — |
| beverage 飲料 | M | — | 無糖 | — |
| snack 點心 | M | 水煮 | 半糖 | 無鹽 |
| other 其他 | M | 水煮 | 無糖 | 1/4 茶匙 |

- **烹調方式與調味的預設(老師 11/07,三組)**:菜名裡沒有烹調關鍵字的菜(包括情境提示補充的食物,例如「鴨肉」「高麗菜」「荷包蛋」),烹調預設「水煮」(`DEFAULT_COOKING`);調味欄預設「沒有特別調味」(`SEASONING_DEFAULT`)。所有適用的菜都套用,`fieldSource` 記成 `default`,使用者改了才記 `user`(A)/`ai`(B/C,使用者說了「沒有特別調味」也記成 `ai`)。A 組把預設的「沒有特別調味」換掉時,和其他欄位一樣不算「改了自己的答案」(`fieldChangeCount` 不加,事件 `detail.fromDefault`);點(或用語音說「沒有」)還是預設的「沒有特別調味」= 確認預設,值不變、來源改成 `user`,記一筆 `field_set`(`detail.confirmedDefault`),和其他欄位點預設值一樣(使用者自己選過之後再點,才是取消)。日記 ✏️ 也一樣不會被點掉。**分析注意**:v38(11/07)起沒有烹調字的菜不必再選烹調方式,A 組每道菜的操作可能變少;和 v37 以前的紀錄合併分析時請用 `appVersion` 區分。測試:`node backend/scripts/test-defaults-1107.js`。
- **數量**:照片上數得到的數量是預設值。水果照片上沒有數量時,A 組的數量預設是 1(`DEFAULT_COUNT`【待老師確認】,畫面上看得到,可以改);B/C 組照舊要受試者說了吃幾個才算(沒說就「待補數量」)。
- **烹調方式**:先看菜名裡有沒有烹調關鍵字(燒烤、烘焙、沙拉、水煮、炒、煎、炸、烤、蒸、滷、燉、煮→水煮、燙/汆燙/川燙→水煮(10/23,例如「燙青菜」「清燙肉片」;單獨的「燙」最後才比對,所以「燙青菜炒肉」仍是炒;「燙麵、燙捲、滾燙」不算,所以「燙麵蒸餃」是蒸);「生魚片、生菜、生吃、涼拌」→ 生食,但「花生」「生煎包」不算生食),有就用對應的選項(例如「炒青菜」→ 炒);沒有才用上表。**例外清單**(`COOKING_EXCEPTIONS`【待老師確認】):「炸醬」(炸醬麵不是炸的)、「紅燒」(不是燒烤)、「烤麩」、「燒賣」——這些詞先從菜名拿掉再找關鍵字,所以「炸醬麵」不會被當成炸的、也不會被算炸油(11/07 起烹調預設水煮),「炸醬炒飯」仍是炒。測試:`node backend/scripts/test-cooking-from-name.js`。
- **什麼時候套用**:AI 初稿一出來,A、B、C 三組的每道菜都套用;B/C 組在對話中新增的菜也依它的類型套用。日記編輯沒有改(日記的「+ 新增菜色」11/14 起已拿掉)。
- **事件**:每套用一道菜記一筆 `default_applied`(actor `system`,`detail` 有 `foodType`、套用的欄位與值、`notApplicable` 不適用的欄位),不算進 `userActionCount`。
- **水果的熱量**:比對到以「個/顆」計的品項時照個數算;比對到每 100 公克的品項時,用「每個的公克數 × 個數」換算:XS 50 g、S 100 g、M 150 g、L 200 g、XL 250 g(`backend/nutrition-config.js` 的 `FRUIT_PIECE_GRAMS`【待老師確認】)。
- **「柿子/甜柿」顯示無法估算的修正(10/21)**:原因是熱量請求沒有帶 `foodType` 時(例如對話中新增的菜、舊版頁面),後端不知道它是水果,就當成需要容器的每 100 g 品項而回「待補份量」;另外「柿子」的搜尋關鍵字找不到 TFND 的「甜柿」。現在後端沒收到 `foodType` 時會用菜名猜類型(柿 → 水果),搜尋時也會去掉字尾的「子/兒」再找一次(柿子 → 柿),所以「甜柿 2 顆、M」= 每 100 g 55 kcal × 300 g = 165 kcal。

**每個欄位的來源 `fieldSource`**(存在 record 每道菜上;CSV 有 `foodType` 和 `containerTypeSource`、`sizeSource`、`cookingMethodSource`、`sugarSource`、`saltSource`、`countSource`):
- `default`:系統預設(含照片上的數量),受試者沒動過
- `user`:受試者改的(A 組點選或語音、日記 ✏️ 修改)
- `ai`:B/C 組 AI 依受試者的話更新的
- `na`:這道菜的類型不適用這個欄位
- 舊紀錄沒有來源資料,CSV 顯示 `unknown`。
- 目的是驗證老師的假設:受試者沒仔細看、沒改預設值就會記錄錯誤。A 組點一下和預設值相同的卡牌,也會把來源改成 `user`(事件 `field_set`,`detail.confirmedDefault: true`);把預設值改掉記 `field_changed`(`before` = 預設值,`detail.fromDefault: true`)。
- B/C 組:10/21 起預設值和來源(預設/已修改)也會傳給對話 AI,規則是使用者沒提到的欄位維持原值;熱量一進對話頁就依預設值先算。

**修改時照片縮小(三組一樣)**
- 第 4 頁:A 組點選一道菜開始填、B/C 組進入對話畫面時,照片縮成上方一小條(原本高度的 1/3,`PHOTO_COMPACT_SHARE`),下方操作區有更多空間;照片上的編號標籤仍看得到、可以點(小照片上的標籤只顯示菜名)。
- 點照片可以暫時放大查看(右下角提示「點照片放大」),再點一次縮回;點提示標籤本身也可以放大/縮回(11/07 修正:以前標籤不接收點擊,而且在照片框外,iPhone Safari 點了沒反應;現在標籤是按鈕,照片區加上可點擊的游標讓 iPhone 能收到點擊)。放大後提示移到照片本身的左上角,不會被「+ 整餐/其他」蓋住。A 組完成一道菜、回到選菜狀態時,照片恢復原本大小。B/C 組的「+ 整餐/其他」在小照片時移到照片左下方旁邊,不擋住照片。
- 放大/縮小記事件 `photo_expanded` / `photo_collapsed`(actor `user`),不算進 `userActionCount`。

**A 組:一頁一題**
- 點一道菜後一頁只問一個欄位,依序:份量 → 數量(只有可數的菜和水果)→ 烹調方式 → 糖 → 鹽;不適用的欄位直接跳過(例如柿子只有份量、數量兩頁,炒青菜有四頁)。
- 目前在哪一頁記的是「欄位名稱」(`det.step`),不是第幾頁:數量頁出現或消失時(熱量結果發現這道菜可數、改名)會重算頁數並重畫目前這一頁,不會跳到別的題目。按「完成這道菜」時若有題目還沒有值(例如後來才出現的數量頁、留空的烹調方式),會先跳到那一頁並提示「還有『○○』沒有選」。
- 每頁上方顯示「欄位名稱（n/N）」,例如「份量（1/5）」(11/07 起;情境提示仍是「第 n / 3 題」),下方有「上一步」「下一步」,最後一頁的「下一步」是「完成這道菜」(回到選菜狀態)。
- 預設值所在的卡牌一進頁面就是選取狀態;受試者不改、直接按「下一步」也可以。
- 換頁記事件 `step_next` / `step_back`(actor `user`,`detail.field` = 這一頁的欄位、`detail.to` = 下一頁或 `done`)。**這兩個事件目前不算進 `userActionCount`,是否計入待老師確認**;原始事件完整保留,分析時可以重算。
- 改菜名(鉛筆)只能自己輸入菜名;記錄過程中沒有「+ 新增菜色」(10/21)。

**A 組:卡牌與「其他 ↻」(10/22 修正)**
- 卡牌一排 3 張(手機 390px 寬也是),每張約 48px 高,字和圖示較小,一頁不用捲動就看得到全部卡牌和「上一步/下一步」。「微糖(四分之一)」這類較長的選項,括號部分換到第二行。
- 一個欄位(依 foodType 適用)的選項在 6 個以內(`MAX_CARDS_PER_PAGE`)時,全部放在同一頁,不顯示「其他 ↻」,也不顯示「目前:○○」。份量 5 張、容器 3~4 張、糖 5 張、鹽 5 張都是一頁。
- 只有超過 6 個選項的欄位(目前是食物的烹調方式)才分組,每組最多 6 張,用「其他 ↻」切換、看完回到第一組:[炒、煎、炸、蒸、水煮、烤] → [滷、燉、燒烤、生食、沙拉、烘焙]。目前的值所在的那一組放在最前面;目前的值不在畫面上這一組時,上方用一行小字顯示「目前:○○」。
- 分組寫在 `field-defaults.js` 的 `CARD_GROUPS`,各 foodType 的選項和順序寫在 `CARD_GROUPS_BY_TYPE`【待老師確認】。
- 按「其他 ↻」記事件 `options_next`(actor `user`,`field`、`detail.group` = 第幾組),算 1 次使用者操作。

**A 組:要使用者自己確認過才算完成(10/22 修正)**
- 以前預設值一套上去就算「填好」,所以一拍完照部分菜就變綠、顯示「已填 2/4」、出現「完成」。現在每道菜有 `userReviewed`(預設 `false`),只有受試者一頁一題走到最後、按「完成這道菜」才變成 `true`;照片上的標記、「已填 n / N 道」、「下一道 ›」和「完成」都改看 `userReviewed`(而且適用欄位都有值)。
- 預設值照常套用,熱量照常一開始就先算(整餐熱量也先顯示)。確認過的菜之後再被修改(改欄位、改名、改數量),仍維持已確認。
- 按「完成這道菜」記事件 `dish_reviewed`(actor `user`,`detail.first` = 是不是第一次確認),算 1 次使用者操作,但不算修正嘗試(沒有 `attemptId`,10/22 fix3);前面的 `step_next`(`detail.to = 'done'`)照舊記但不算。
- 紀錄每道菜有 `userReviewed`(只有 A 組),CSV 多一欄 `userReviewed`(B/C 組空白)。B/C 組不受影響。

**A 組:照片上的編號標記(10/22 修正)**
- 未確認:白色空心圓。點選中:實心綠色圓＋外圈淡淡的光暈。已確認:實心綠色圓＋右上角小白圓 ✓。點選中的菜如果已確認,顯示光暈＋✓。(B/C 組的標記照舊。)

**A 組:改菜名後重新判斷食物類型(10/22)**
- 改名後用 `guessFoodType` 依新菜名重新判斷 `foodType`,重新套用適用欄位:新適用、原本沒有值(或還是沒動過的預設值)的欄位套新類型的預設值(`fieldSource` `default`);不再適用的欄位改成 `null` / `na`;受試者自己選過的值保留。水果的預設數量 1 在改成不可數的菜(例如蘋果 → 炒飯)時拿掉。頁數跟著更新(蘋果只有份量、數量兩頁,改成炒飯後是份量、烹調、糖、鹽四頁)。記一筆 `default_applied`(`detail.reason = 'rename'`、`foodTypeBefore`)。
- 日記的編輯畫面(✏️)也依 `foodType` 只顯示適用欄位(水果只有份量、飲料是份量和糖),不再顯示全部欄位。
- 改名後食物類型改變時,不是受試者自己設定的數量(AI 從照片數的、或預設的)會清掉,由下一次熱量計算重新判斷是不是可數(可數就出現數量頁、顯示「×?」);受試者自己改過的數量保留(10/22 fix3)。
- 日記編輯畫面改菜名時也一樣用新菜名重新判斷食物類型(`retypeAfterRename`):打字時畫面上的欄位就跟著換(例如把「蘋果」改成「炒飯」,烹調、糖、鹽出現),按「確認」後套用新的適用欄位與預設值(10/22 fix3)。

**A 組:一頁一題不出現捲軸(10/23 fix4)**
- 打開或收合熱量算式時,照片條會重新計算大小,讓卡牌不被下方按鈕擋住(390×700 實測:照片條 226 → 114px,6 張卡牌都看得到;收合後恢復)。
- 「目前:○○」那一行(值不在畫面上這組卡牌時才有字)現在永遠預留一行高度,出現或消失都不會推動版面。
- 照片條平常約佔可用高度的 38%;如果這一頁仍放不下(較矮的螢幕、桌機的手機框、出現語音提示那一行),照片條會再縮小剛好放得下的高度(最小 96px),所以不需要捲動;點照片放大時也只放大到卡牌仍然全部看得到為止(較矮的螢幕上放大的幅度會比較小);真的還放不下時捲軸不顯示灰色條,但仍可滑動。390×844、390×700、桌機 1280×800 的每一個欄位頁都檢查過。
- 「其他 ↻」只換卡牌組,**絕對不改變目前選的值**;換組後 0.4 秒內點到卡牌不算(避免快速連點時點到新的一組)。實測「甜椒炒香腸」從 AI 初稿到烹調方式頁預設是「炒」,連按「其他 ↻」三次再回到第一組仍是「炒」。

**A 組:畫面不浪費空間(10/22)**
- 選菜時:照片放大到填滿標題和底部列之間(依照片比例,不裁切),「點選照片上的菜色開始填寫」放在照片正下方。
- 一頁一題時:照片條約佔可用高度的 38%(`A_STRIP_SHARE`;點照片放大到 60%),「上一步/下一步」固定在最底部,選項少時卡牌在中間。390×844 和 390×700 都檢查過,不會左右捲動,「下一步」不會被擠出畫面。

**「下一道」的順序(10/22 修正)**
- 按「下一道 ›」時,從「最後一個編輯的菜」的下一個編號開始往後找還沒填完的菜(1 → 2 → 3 → 4),到最後再繞回前面還沒填的;還沒編輯過任何菜時從第 1 道開始。例如四道菜中第 1、3 道已完成、剛完成第 4 道,按「下一道」會到第 2 道。

**A 組:語音(每一頁的麥克風)**
- 語音只影響「這一頁的欄位」(例如在烹調方式頁說「真的」→ 蒸;在數量頁說「兩個」→ 2)。
- 數量頁先判斷是不是指令(「下一步」「上一步」「換一組」…),是指令就不解析數量;數量只接受明確的數字或數量詞:「4」「4 個」「三塊」「十二隻」、單獨說「三」、「全部」(= 照片上的數量)。單獨的「一」或詞裡面的「一」(「下一步」「換一組」「一點」)都不會被當成 1(10/22 修正)。「下一個」「下一道」= 下一步、「上一個」「前一個」= 上一步(只在一句話的開頭才算指令,前面可以有「嗯、欸、請、我要、回到」這類語助詞;「桌上一個」「剩下一個」仍是數量 1),「再來一個」不理會,都不會被當成數量 1(10/22 fix3,測試:`node backend/scripts/test-voice-count.js`)。
- 說「換一組」「其他」「下一組」= 按「其他 ↻」;說「下一步」「好了」= 下一步;說「上一步」= 上一步。同一句裡有選項也有指令(「蒸的,下一步」)時先選再換頁。
- 比對不到時顯示「沒有聽懂,請再說一次,或直接點選卡牌」,後面最多附 10 個字的原話。
- 選到的值記成 `field_set` / `field_changed`,`source: 'voice'`;語音的換組、換頁事件也帶 `source: 'voice'`。

**同音字對照表 `voice-match.js`(獨立模組,之後 B/C 組共用)**
- 依欄位判斷同音字:烹調方式「真的/針的/貞的」→ 蒸、「詐/乍」→ 炸、「尖/堅」→ 煎、「吵」→ 炒、「考」→ 烤、「魯」→ 滷、「頓」→ 燉;鹽「二分之一/一半」→ 1/2 茶匙、「四分之一」→ 1/4 茶匙;也接受「1/2」「2分之1」這類寫法。在某一頁時只比對那一頁的欄位,所以在鹽的頁面說「四分之一」就是鹽。要加詞或同音字,改 `voice-match.js` 的 `TABLE`(指令在 `COMMANDS`)。

## 菜色辨識規則(`/api/detect`)

照片上傳後,後端用 `backend/server.js` 的 `DETECT_PROMPT` 請 AI 一次找出每一道菜的位置、名稱和(可數的)數量。除了原本「一道完整料理只框一次」「不要用拼盤這種籠統名稱」「框食物不框容器」的規則外,新增:

**肉類只寫看得出來的種類**
- 只有看得到明確特徵才寫具體種類:魚要看得到魚皮、魚肉的片狀紋理或橘粉色魚肉,才可以寫「鮭魚」等魚種;要寫「雞腿」必須看得到雞腿形狀或骨頭。
- 看不出是雞、豬、牛還是魚時,用通用名稱,例如「照燒肉塊」「醬燒肉塊」「炒肉丁」「炸肉塊」,而且信心度設在 60 以下。
- 不會因為醬汁顏色(深色、照燒色)或料理方式(照燒、紅燒)就猜成特定食材(例如不再把看不出種類的深色肉塊猜成「照燒鮭魚塊」)。

**數量只給「本來就是一個一個吃」的食物**
- 只有雞腿、雞翅、炸雞塊(整塊炸物)、帶骨排骨、整顆雞蛋、水餃、煎餃、包子、壽司、蝦、整根香蕉會回傳數量。
- 切成一口大小的肉丁、肉塊、豆腐丁、切片水果(蘋果切片、香蕉切片)、蛋的切塊,不回傳數量,改用份量判斷(不會再出現「×15」)。
- 同一盤數出來超過 12 個時,AI 要先確認是不是一口大小的切塊,是的話就不回傳數量。

**穩定性**
- `/api/detect` 呼叫 AI 時帶 `temperature: 0`,讓同一張照片每次的結果盡量一致。
- 如果目前的模型不接受 temperature(OpenAI 回 400 `unsupported_parameter`,或像 `gpt-6.1-sol` 這樣只接受預設值而回 400 `unsupported_value`),後端會自動改成不帶 temperature 重送一次,在 log 記一行 `[detect] model … does not accept temperature=0 …`,並記住這個模型,之後的辨識直接不帶 temperature(不會每張照片都多失敗一次)。後端重新啟動後會重新試一次。
- 注意:目前設定的 `gpt-6.1-sol` 不接受 temperature 0,所以實際上會走「不帶 temperature」的路;要真的用到 temperature 0,需要換成接受這個參數的模型(模型設定這次沒有改)。

`/api/recognize`(單一裁切區域、改菜名的候選)和 `/api/chat` 沒有改。

## 可數食物的數量(A、B 組)

- 辨識時 AI 只替「本來就是一個一個吃」的菜(雞腿、雞翅、炸雞塊、帶骨排骨、整顆雞蛋、水餃、煎餃、包子、壽司、蝦、整根香蕉)回報照片上的數量和單位(隻、顆、個、片、根、塊、粒、條),標籤顯示成「滷雞腿 ×9」。炒麵、青菜、白飯、湯,以及切成一口大小的肉丁、豆腐丁、切片水果、蛋的切塊不會有數量(見上方「菜色辨識規則」)。
- A 組 Page 4:有數量的菜多一列「數量」,用「−」「+」調整(1~50,不能打字);這列不算 5 個必填欄位。日記卡片 ✏️ 也能調整。B 組:說「雞腿吃了 4 隻」AI 會把數量改成 4(以使用者吃的為準)。
- 熱量:比對到的品項是以可數單位計(例如以「隻」計的雞腿品項),而且單位和數量的單位同一類時,熱量 = 品項熱量 × 尺寸倍數 × 數量(營養素同樣)。每 100 g、「份/碗」的品項,或單位不同類(例如香蕉切片 8 片 vs 以「根」計的香蕉品項),數量不參與計算。**「可數食物的尺寸代表每一個的大小」與「單位要同一類才乘數量」這兩條待老師確認**(寫在 `backend/nutrition-config.js`)。
- 比對到的品項是以「隻、顆、個…」計,但 AI 沒數到數量時,不會默默當成 1 個:照片標籤顯示「雞腿 ×?」,熱量顯示「待補數量」,A 組的「數量」列顯示「?」,按「+」從 1 開始;數量填好之前這道菜不算「已填完」。
- B/C 組:受試者說了可數的菜吃了幾個(例如「香煎雞肉塊吃了 4 塊」),但沒說份量、這道菜也還沒有份量時,**系統自動把份量補成 M**(每一個是一般大小),熱量就能照常計算,不會一直顯示「待補份量」。後端(`backend/chat.js` 的 `validate()`)和前端各補一次(雙重保險);受試者有說每個比較大或比較小(AI 填了 L、S 等)時以受試者說的為準,不會覆蓋。自動補上的份量在事件紀錄裡是一筆獨立的 `record_updated`(`actor = system`、`field = size`、`detail.auto = 'size-from-count'`),也不算進 `editLog` 的選欄位次數,分析時看得出是系統補的。
- B 組:照片上的數量是盤子上的數量,不等於吃了幾個。受試者描述可數的菜卻沒說吃了幾個時,AI 會追問一次(例如「照片上大約有 8 隻雞腿,你吃了幾隻呢?」,算進追問次數);受試者回答前熱量顯示「待補數量」,按「完成」時也算「資訊不完整」。
- 存檔:每道菜存 AI 數的數量(`aiOriginal.count`)、最後的數量(`count`)、單位(`countUnit`)和改了幾次(`countEdits`);CSV 匯出多了 `aiCount`、`finalCount`、`countUnit`、`countEdits` 四欄。

## 三個實驗組

| 組別 | 網址參數 | Page 4 的回報方式 |
|---|---|---|
| A 傳統組 | `?group=A`(預設) | 清單按鈕填 5 個欄位 |
| B 對話組 | `?group=B` | 和 AI 對話,沒有提示按鈕 |
| C 對話+情境提示組 | `?group=C` | 和 B 組相同的對話,輸入框正上方多一排最多 4 個提示按鈕 |

組別和 A、B 一樣記在這台裝置(localStorage `pictameal:studyGroup`),網址參數優先;畫面上不會顯示組別。Page 1~3 三組完全相同。

## 份量公克與食物同音字(老師 11/14、11/15,三組共用)

**份量公克 `portionGrams`**(老師:「新增其他,可以加註公克及份量的輸入」「含重量要加公克及份量,而且要跟食物一起」):

- **A 組份量頁**:XS～XL 下方多一個「其他（輸入公克）」(樣式和烹調頁的「其他 ↻」一樣)。點了出現數字框(單位:克,1～2000 的整數,超出範圍會提示「請輸入 1～2000 的整數」),按「確定」後這道菜記 `detail.portionGrams`,`fieldSource.portionGrams = 'user'`;`size` 維持原本的值(畫面上份量卡片不再亮起,改顯示「目前:240 克」)。之後再點一張份量卡片,就回到用份量計算(克數清掉,記一筆 system `field_changed`,`detail.reason: 'size-picked'`)。日記 ✏️ 改了份量也一樣清掉克數(system `diary_field_changed`,同一個 reason)。B/C 之後只說份量大小、沒再說克數時,也一樣改回用份量(在那則訊息的 `record_updated` 看得到 `portionGrams` 被清掉)。
- **一次寫好幾樣(A 組補充食物輸入框)**:文字先修同音字,再依「以及、還有、和、跟、及、、、，、,」拆成多樣(保護詞「和風、和牛、和菓子、和式、及第」裡的和/及不當分隔:「鮭魚和風沙拉」不拆,「和牛漢堡和薯條」→ 和牛漢堡＋薯條;「和牛」只在一樣食物的開頭才保護,所以「豬肉和牛肉」照常拆成豬肉＋牛肉;「以及第…」的「及第」不保護),每一樣各自存成一個補充項目、各自讀自己的克數(「殭屍5克以及青蔥」→「＋薑絲 5 克」「＋青蔥」);拆不出來或只有一樣時照原本。每一項的 `inputText` 都是整段原始文字。操作次數不變:一次送出仍是一筆 `scenario_answered`(打字 2 次)、同一個 attemptId(修正嘗試 1 次);`dish_added`(system)每項各一筆(`detail.splitFrom` = 拆成幾項)。B/C 不用改(AI 本來就會分開放進 `newDishes`)。
- **補充食物(三組,情境提示第 1、2 題)**:文字裡有一個克數(「鴨肉180克」「高麗菜 50g」「薑絲5公克」「鴨肉大概180克左右」)時,自動讀出存成 `portionGrams`,菜名去掉克數(存成「鴨肉」);原始文字留在 `dish.inputText` 和 `record.scenario.added[].text`。國字數字也讀(「兩百克」= 200、「一百五十克」= 150)。不確定時不改:沒有克數、有兩個以上克數、有小數(1.5 克)、超過 2000、去掉克數後沒有菜名,都照原文當菜名。A 組在 App 裡讀;B/C 由 AI 放進 `newDishes`,伺服器再檢查一次。
- **B/C 對話**:受試者明確說出某道菜的克數(「飯大概200克」),AI 把它記到那道菜的 `portionGrams`(`fieldSource` = `ai`)。不能猜:伺服器只接受**這則訊息裡真的出現的克數**,AI 自己寫的其他數字一律丟掉;沒說就不填。只說了克數、沒說份量大小時,也算有份量(不會「待補份量」)。
- **熱量**:有 `portionGrams` 時,用它取代「食物類型 × 份量」換算的克數(每 100 g 品項:÷ 100 × 克數;以份/碗計但資料有每份重量的品項:克數 ÷ 每份重量)。以「隻、顆」計又沒有重量資料的品項照原本用份量和數量算(CSV `portionGramsUsed` = false);這時如果也沒有份量大小,顯示「待補份量」,不猜。比對品項時,有克數會優先選有重量資料的品項。用油仍依份量大小算(只說克數沒說大小時以 M 計)。公式例:「每 100g 150 kcal × 240g」。
- **顯示**:補充標籤、日記、照片標籤都寫成「鴨肉 180 克」;後台展開寫「重量:180 克(使用者輸入/對話中說的)」和「原始輸入:…」。
- **紀錄**:`dish.detail.portionGrams`(沒有是 `null`)、`dish.fieldSource.portionGrams`(`user` / `ai`)、`dish.nutrition.portionGramsUsed`、`dish.inputText`。CSV 只在**最後**加 4 欄:`portionGrams`、`portionGramsSource`、`portionGramsUsed`、`inputText`,原有欄位和順序不變。
- **操作次數**:A 組點「其他（輸入公克）」打開輸入框(`other_input_toggled`)不算,和調味的「其他…」一樣;輸入數字按「確定」= `field_set` / `field_changed`(`field: 'portionGrams'`,`detail.inputType: 'typed'`)算 2(輸入 1 + 確認 1,和自己打字改菜名一樣);之後點份量卡片照原規則 1。B/C 照原本訊息 2 次。三組正常流程(沒有輸入克數)的次數不變。

**食物同音字**(老師:「我用加入薑絲,使用語音,結果出現殭屍」):老師是在 A 組情境第 2 題「有，補充食物」的輸入框用 iPhone 鍵盤語音,進來的是打字文字,所以文字輸入也要修正。`voice-match.js` 的 `fixFoodWords(text, {foodInput})` 是固定對照表(不用 AI):

| 一律改(不會出現在用餐描述裡的詞) | 只在「食物名稱欄位」或列舉配料時改(本身也是常用詞) |
|---|---|
| 殭屍、僵屍、薑屍、江絲、姜絲 → 薑絲;九成塔、酒層塔、九層踏、九曾塔 → 九層塔;算頭、蒜投 → 蒜頭;算末 → 蒜末;聰花、沖花 → 蔥花;清聰、青聰 → 青蔥;香彩 → 香菜 | 輕鬆、青松、清松 → 青蔥;將士 → 薑絲 |

- 套用在:A 組補充食物輸入框(整格都是食物名稱,兩欄都改)、A 組語音(用說的)、B/C 對話的每一則訊息(打字或語音;第二欄只在詞的前面是開頭或「加/有/放/和/跟/及/、/,」、後面是結尾或「以及/和/跟/、/,/。」時才改,所以「吃得很輕鬆」不會被改)。B/C 送給 AI 的規則 12 也加上「同音字要優先對應到食物或食材名稱」和這幾個例子。
- 受試者看得到修正後的文字(補充標籤「＋薑絲以及青蔥」、對話泡泡);原始文字保留:A 組 `dish.inputText` / `scenario.added[].text` + `foodWordFixes`,B/C 訊息的 `textRaw` + `foodWordFixes`,事件 `message_submitted.detail.foodWordsFixed` / `dish_added.detail.foodWordsFixed`(不記文字本身)。
- 蒜、薑片、香菜這些字本身常被辨識對,或同音詞太常見(算、將),沒有加,避免硬改。

## 情境提示與調味欄(指導老師 11/01 確定,三組共用)

**情境提示**:按「完成」之後、存檔之前,每一餐都依序問三題(老師 11/14:原本的第 3 題調味料和第 4 題烹調方式合併成第 3 題),每題一次、一頁(A 組)或一則訊息(B/C 組)一題,文字三組完全一樣(寫在 `backend/field-defaults.js` 的 `SCENARIO_PROMPTS`,不可改寫):
1. 主菜下方是否還有其他食物？
2. 除了目前辨識出的食材，還有其他需要補充的食材嗎？
3. 除了目前記錄的內容，還有其他調味料或烹調方式需要補充或修改嗎？

11/14 起:題號顯示「第 N / 3 題」;最後一題(第 3 題)的「沒有」按鈕叫「沒有，完成」(第 1、2 題仍是「沒有，下一題」),答完第 3 題就存檔,`final_confirmed`、`totalSec`、`correctionSec`、`scenarioSec` 都結束在「答完最後一題情境提示存檔」。新的第 3 題記在 CSV `scenario3`;`scenario4` 欄保留,新紀錄是空的(舊紀錄仍有第 4 題的回答),方便新舊資料分開分析。**注意:`scenario3` 在 11/14 前後是不同的題目**(之前只問調味料,之後問調味料或烹調方式),合併分析前請用 `appVersion`(`pictameal-shell-v40` 起是新題目)或 `scenario4` 是否有值分開。操作次數的規則不變,只是少一題,所以每餐少 1 次。

- **A 組**:每題一頁(照片下方),顯示「第 n / 3 題」、題目、「有，回去修改」「沒有，下一題」(最後一題是「沒有，完成」)。
  - 第 1、2 題的按鈕是「有，補充食物」,第 3 題是「有，回去修改」(11/01 fix;11/14 起只有三題)。
  - 補充的菜在照片下方列成一排小標籤(例如「＋香蕉」,確認過的變綠),點一下就進入那道菜的一頁一題(份量、數量…照常出現),可以修改、改名或刪除;如果正在回答情境提示,會先離開提示(不記任何回答),改完再按「完成」從同一題接著問(11/01 fix)。
  - 第 1、2 題按「有」:出現「請輸入要補充的食物」欄位,送出後存成一道照片上沒有的補充菜(`onPhoto` 沒有框、`source: 'scenario'`,格式和 B/C 對話新增的菜相同,依菜名猜食物類型、套用該類型的預設值,熱量照常估算),然後回到同一題(畫面顯示「已補充:…」),可以再補或按「沒有」。
  - 補充的菜沒有照片可裁,所以打開時不顯示縮圖,照片縮到最小(點照片仍可放大);照片下方有小標籤時,題目區不再另外顯示「已補充:…」。補充的菜也記錄 `userReviewed`(按過「完成這道菜」才是 true),但「完成」不等它(避免 A 組多出步驟;要不要改由研究助理決定);只有補充菜、照片上沒有菜時也能按「完成」(11/01 fix)。
  - 第 1、2 題已經送出補充食物後,再按「沒有，下一題」,這題記成 `text`(input `button`),不是 `none`(11/01 fix)。
  - 第 3 題按「有」:回到選菜畫面讓使用者修改(調味欄、烹調方式);改完再按「完成」,從第 3 題接著問,已答完的題不重問。
- **B/C 組**:按「完成」(資訊不完整時照舊先確認)後,系統把題目以固定文字貼成一則 AI 訊息(不經過 AI 產生、不改寫,上方小字「第 n / 3 題」);使用者照常用語音或打字回答,AI 依規則更新(第 1、2 題時使用者說出的每一樣清單上沒有的食物或食材,一律變成一道新增的菜,和 A 組的補充菜同樣是照片上沒有、`source: 'scenario'`、照常算熱量;調味料 → 調味欄、烹調方式 → 烹調欄位),AI 回覆後貼出下一題(最後一題除外,見下)。同一題已經用訊息回答過(包括被 AI 反問之後),再按「沒有，下一題」時,這題記成 `text`(不是 `none`),兩次回答的紀錄都保留(11/01 fix)。也可以按「沒有，下一題」(這時「完成」按鈕換成它)。C 組的提示按鈕維持原規則;題目貼出時先清空,等 AI 回覆後才有新的按鈕。後端知道正在問第幾題(`/api/chat` 的 `scenario`),AI 不會在這時叫使用者按「完成」,也不會自己問下一題。
  - **最後一題(第 3 題)不會自動存檔(11/14 第二次修改)**:用訊息回答第 3 題後,AI 回覆完仍停在第 3 題,存檔按鈕一直顯示;受試者可以再傳訊息修正 AI 的理解,按按鈕才存檔(按鈕文字:還沒傳訊息時是「沒有，完成」,已經用訊息回答過就變成「完成」;只改文字,記錄方式不變)。`final_confirmed`、`totalSec`、`correctionSec`、`scenarioSec` 都結束在按下存檔按鈕那一刻。每則訊息照原規則記一筆 `text`(input `message`,操作次數算在 `message_submitted` 的 2 次),按「沒有，完成」再記一筆 `text`(input `button`、`closedBy`,1 次),和第 1、2 題「先用訊息回答、再按按鈕」的格式相同,所以 CSV `scenario3` 會是 `text(message)+text(button)`(傳兩則就是 `text(message)+text(message)+text(button)`);直接按「沒有，完成」是 `none(button)`。C 組在第 3 題 AI 回覆後照常顯示提示按鈕(和第 1、2 題被 AI 反問時相同)。第 1、2 題的流程不變(回答後自動貼出下一題)。
- 三題都答完才存檔,中途不能跳過(A 組的面板、B/C 組的「完成」在提問時都不出現)。
- 一題出現後 0.4 秒內的點擊不算,避免連點「沒有，下一題」時把下一題也答掉。
- B/C 組:AI 對回答的回覆如果是反問(`isClarification`)或無關的話,不會跳到下一題,等使用者回答後才問下一題;直接被下一題蓋掉的提示按鈕不顯示、也不計入 C 組的 `suggestionShownCount`。
- A 組第 1、2 題補充的菜:另記一筆 `dish_added`(actor `system`、`detail.via = 'scenario'`,不算使用者操作;使用者的操作是那筆 `scenario_answered`);水果補充時數量預設 1;熱量照常計算並計入整餐熱量。
- `firstEditAt`(第一次修改)只看第一題情境提示出現之前的操作,情境提示的回答在任何一組都不算第一次修改(在「資訊不完整」確認框按取消後繼續修改的,仍然算)。
- **補充菜沒有熱量時要看得見(11/06 bug 修正)**:A 組補充的菜依菜名套用預設值,但有些欄位沒有預設(例如「荷包蛋」是蛋白質類,烹調方式沒有預設),系統不會替使用者猜,所以這道菜不送熱量計算。以前這種菜在畫面、日記和後台都是一片空白;現在:
  - 這道菜的熱量顯示「資料不足，未估算」(A 組選菜頁、日記卡片、後台展開的那道菜),存成 `dish.nutrition = { status: 'incomplete' }`,CSV `nutritionStatus` = `incomplete`。
  - 整餐熱量旁邊顯示「有 N 道未估算」(日記卡片、後台紀錄列表、A 組頁尾,三處算法相同):N = 缺資料所以沒估算的菜(資料不足、待補數量、待補份量);資料庫找不到或計算失敗的菜照舊是「另有 N 道無法估算」,兩者分開顯示。沒有任何一道有數字時不顯示「0 kcal」,只顯示這兩行說明。後台展開的那道菜用和日記一樣的字(資料不足，未估算 / 待補數量 / 待補份量 / 無法估算)。`record.nutrition.incompleteDishes` 是「資料不足」的道數。
  - 補充的菜如果只差數量(例如煎餃還不知道幾個),維持「待補數量」,不會變成「資料不足」。
  - 照片下方的補充菜標籤和照片上的圓圈用同一套狀態:白色空心圈 = 還沒完成(可能還有欄位沒填,點進去補),綠色 + ✓ = 已按「完成這道菜」。
  - 補完欄位後照常計算;在日記用 ✏️ 補時,欄位齊了才重新計算。操作次數、計時、事件的算法都沒有改。
  - B/C 組:對話新增的菜有份量就照常計算(沒有烹調方式時不加用油),沒有份量是「待補份量」,所以沒有同樣的空白問題;這和 A 組「烹調方式沒填就不算」不同,是否要一致由研究助理決定。
- **補充食材不算一道菜(老師 11/07,三組)**:第 2 題(「還有其他需要補充的食材嗎？」)加入的項目是同一餐的食材,不是另一道菜;第 1 題補充的「其他食物」仍算一道菜。日記卡片、A 組頁尾(全部填完時顯示「共 N 道菜＋M 項補充食材」)與後台紀錄列表的「菜數」都寫成「N 道菜＋M 項補充食材」(沒有補充食材時照舊「N 道菜」);後台展開的表格在 AI 初稿欄標「(情境提示補充食材)」或「(情境提示補充食物)」。資料結構和 CSV 欄位都沒變,用 `dishSource = scenario` 與 `scenarioNo`(1 或 2)區分;熱量照常加總。
- **紀錄**:`record.scenario` = `{ prompts, answers: [{no, answer, at, added?}], added: [{no, name}] }`(A 組輸入的補充食物名稱只存在這裡和菜色裡,事件不放文字);B/C 組的題目也在 `chat.messages`(`scenario: n`)。CSV 新增 `scenarioSec`、`scenario1`~`scenario4`(該題的回答依序以 `+` 連接,每個回答後面括號是輸入方式,例如 `text(typed)+text(button)`、`edit(button)+none(button)`、`text(message)`;C 組點提示按鈕回答是 `text(suggestion)`;這次修改之前存的紀錄沒有括號,例如 `text+none`,分析時兩種都要接受)。11/01 fix:`scenario_answered` 帶回答那則訊息/那次送出的 `attemptId`;`scenario.added` 每筆有 `dishId`,補充菜被刪除時標 `deleted: true`(保留紀錄),存檔時加上 `finalName`(改名後的名稱);存檔的補充菜帶 `scenarioNo`,`editLog.addedDishes` 的 source 是 `scenario`。
- **計時**:`final_confirmed` 改在最後一題(11/14 起是第 3 題)答完、真正存檔時記錄(仍是「最終確認」);按「完成」另記 `finish_pressed`。所以 `correctionSec`、`totalSec` 都包含情境提示的時間;`times.scenarioSec`(第 1 題出現 → 最後一題答完)可以讓分析時分開。

**調味欄 `seasonings`**(【待老師確認】,寫在 `field-defaults.js`):
- 可複選:醬油、米酒、其他(自己輸入文字,最多 10 字)、沒有特別調味(選它時清掉其他選項;選其他選項時清掉它)。
- 適用水果、飲料以外的所有食物類型;**不預先選任何選項**,使用者可以不選直接下一步,這時存成 `[]`、`fieldSource: 'default'`;不適用的類型存 `null`、`'na'`。
- A 組一頁一題:在「烹調方式」之後一頁;語音說「醬油」「米酒」會加入,說「沒有」= 沒有特別調味;「沒有醬油」「不加米酒」這種否定的說法不會加入。
- 事件:A 組改調味記 `field_set`/`field_changed`(`field = 'seasonings'`,`before`/`after` 是清單)。使用者在「其他」自己輸入的調味料文字會出現在這些事件裡(和改菜名的事件記菜名一樣)。
- B/C 組:同一個 `seasonings` 欄位;AI 只在使用者明確說了調味料時才填,不可依菜名自行加入醬油、米酒(SYSTEM_PROMPT);這次說到的會合併到原本的(「沒有特別調味」除外)。
- 調味不影響熱量。存在每道菜的 `detail.seasonings`;CSV 加 `seasonings`(以「、」連接;不適用 `NA`)和 `seasoningsSource`;管理後台「AI 初稿 ↔ 最後結果」顯示「調味:…」(沒選顯示「未選」)。
- 日記的編輯畫面也有調味區塊(只在適用的食物類型)。

## B 組(對話組)與 C 組(對話+情境提示組)Page 4

B 組從 Page 3 按「下一步」進入對話頁(和 A 組同一個畫面、同一套照片/圓圈/標籤,只把填寫面板換成對話)。

- 點照片上的圓圈選一道菜(再點一次取消),或點「+ 整餐/其他」描述整餐、補充漏掉的菜;不選也可以直接說,由 AI 判斷。
- AI 只整理使用者說的話,轉成和 A 組一樣的欄位(尺寸、烹調方式、糖、鹽;容器已拿掉);說不清楚時一次只追問一個具體問題(主要是份量),不會為了填滿欄位追問容器、糖、鹽。
- 熱量沿用 `calorie.js`:有尺寸就計算(公克/毫升品項用食物類型的份量表),否則顯示「待補份量」。熱量由程式顯示在照片標籤、AI 回覆下方的熱量標籤和底部整餐熱量,AI 的文字裡不會出現任何數字。
- 選菜時輸入列上方顯示該道菜的裁切縮圖(整餐顯示整張照片),送出的「我點選了 X」訊息也附縮圖;存檔只記菜的編號。等待 AI 時顯示「正在整理…」動畫並暫停輸入。AI 不會說「已記錄完成」,使用者沒有要補充時會提醒按「完成」。
- 「完成」隨時可按;有菜沒描述或缺尺寸時會先確認。存檔包含完整對話、訊息數、追問次數、每道菜的備註、新增和更名的菜。日記卡片顯示熱量與備註,沒有 ✏️ 編輯(要修改請回到對話)。B、C 組的日記卡片相同。
- **拒答無關問題(B、C 組)**:AI 只處理這一餐的飲食紀錄。使用者問寫作業、寫程式、翻譯、閒聊、時事、要它扮演其他角色或忽略規則時,一律只回「我只能協助記錄這一餐吃了什麼喔～請告訴我你吃了哪些食物、吃了多少。」,不改任何菜的欄位,也沒有提示按鈕;回應帶 `offTopic: true`,存檔記次數。
- **回覆長度(老師 10/21)**:AI 每次最多兩行、40 個中文字以內,不用條列;確認只用一句話,例如「好的,柿子 2 顆,一般大小。」。後端 `cleanReply` 再保險一次:超過兩行只留前兩行,超過 60 字(不算換行)就截斷並加「…」。拒答的固定句不受影響。
- **語音優先**:輸入列最左邊是大的紫色麥克風按鈕(56 px),送出按鈕改成淺色;輸入框提示「按麥克風說說看，也可以打字」。
- **語音同音字修正**:用 🎤 輸入的文字送給 AI 之前,先用 `voice-match.js` 的 `fixHomophones` 修正同音字,只在烹調、份量、糖、鹽的情境才改:「真的/針的 + 食物」→「蒸的」(真的雞 → 蒸的雞;「真的很好吃」不改)、詐的 → 炸的、尖的 → 煎的、吵的/吵青菜 → 炒、考的 → 烤的、魯的 → 滷的、頓的 → 燉的、少言/多言/無言 → 鹽、半唐/無堂 → 糖、大分/小分/半分 → 份(「二分之一」「一分糖」不改)。`chat.messages` 的使用者訊息存 `voiceRaw`(原本辨識到的)和 `voiceFixed`(修正後、送出的);`message_submitted` 事件的 `detail.voiceFixed` 記有沒有改到(true/false)。SYSTEM_PROMPT 也加了一條:語音可能有同音字,請依食物情境理解,真的看不懂就追問一次。
- **目前的值**:選了一道菜時,輸入框上方多一行小字顯示這道菜目前的值,只列適用欄位,例如「一般大小・盤子・炒・無糖・鹽 1/4 茶匙」;水果只有「一般大小」(使用者說過吃了幾個才會加「2 顆」)。
- **AI 看得到預設值**:送給 AI 的菜色清單現在包含每道菜的類型、適用欄位,以及每個欄位目前的值和來源(「預設」或「已修改」)。規則:使用者沒提到的欄位就維持原值,不要改;份量只是預設值、使用者也沒說時,仍可追問份量。
- **最近談到的菜(B、C 組,10/23)**:頁面會記住「最近一次談到的菜」——使用者點選的菜,或 AI 這次回覆只動到一道菜時的那一道(更新欄位、改名、加備註,或在對話中新增的那道菜);點「+ 整餐/其他」會清掉。下一句沒有點選時,這道菜會傳給 AI(`contextDish`),AI 預設使用者還在說同一道菜;C 組的按鈕也接著這道菜。`message_submitted` 事件的 `detail.contextDish` 記這則訊息在說哪道菜(選取的菜、最近談到的菜,整餐是 `'meal'`,都沒有是 `null`);計時規則不變。
- **「半份/一半」更新份量(10/23)**:使用者說「吃了半份/一半/半碗/半盤」時,AI 把那道不可數的菜的 size 改成 XS 並重新計算熱量(SYSTEM_PROMPT 以前把「只吃一半」列為備註的例子,AI 常只寫備註、不改 size;已改正)。依研究助理工作單「AI 不可自行猜測未確認的份量」:**份量只由 AI 依使用者這句話明確點選或說出菜名的那道菜更新**;只靠「最近談到的菜」推測時,AI 不改份量、改為追問是哪一道。伺服器**不會**自己改份量(曾短暫加入的 size-from-half 保險機制已移除)。可數的菜(有數量)照原規則換算數量,不改 size。測試:最近談到甜不辣,使用者說「飯吃了一半」→ 甜不辣的份量不會被系統改掉(`node backend/scripts/test-chat-context.js`)。
- **C 組提示按鈕**:每次 AI 回覆後換成新的一組(0~4 個,沒有就隱藏),依「目前選取的菜」的類型和適用欄位產生:水果是「一顆」「兩顆」「半顆」「比較大顆」,炒青菜是「鹽多一點」「比較少」「是用燙的」,問數量時是「吃了 2 個」「全部吃完」;不出現這道菜不適用的欄位(水果不會有鹽、糖、烹調、容器),也不猜食材或調味(不會有「加了醬汁」「有放蔥」)。10/23 起按鈕接著「目前談的菜」(選取的菜,沒選就是最近談到的菜),優先提示這道菜適用欄位中還是預設、使用者還沒提到的欄位,例如「是炸的」「是滷的」「用煮的」「比較鹹」「不太鹹」「吃了一半」「全部吃完」;這道菜的適用欄位都談過了才會出現「下一道」「沒有了」「還有喝飲料」這類換菜/結束的按鈕(後端也會把它們濾掉)。後端 `cleanSuggestions` 再過濾一次:依選取的菜(沒選就看這次唯一改到的菜、AI 在問數量的菜、或最近談到的菜)丟掉不適用欄位的字(鹽/鹹/淡、糖/甜、炒煎炸烤蒸煮燙滷燉…、碗/盤/杯/便當),以及醬、醋、蔥、蒜、薑、辣椒、胡椒、芝麻、咖哩、起司、麻油、奶油、檸檬、「加了」「有放」「淋」等調味/食材字;用使用者的口吻,不含熱量、營養數字或健康建議。點按鈕 = 把按鈕文字當成使用者訊息直接送出(和打字送出完全一樣,也套用目前選取的菜)。等待 AI 回覆時按鈕隱藏。按鈕一排橫向排列,放不下時可以橫向捲動。

**`POST /api/chat` 的規則**:輸入 `group`(`'B'` 或 `'C'`,其他值一律當 `'B'`)、菜色清單(編號、菜名、`foodType`、目前所有欄位的值 `fields` 與來源 `fieldSource`;沒帶 `foodType` 時後端用菜名猜)、目前選取的菜或「整餐」、最近 12 則對話、這句話(後端截斷到 500 字,含「我點選了 X。」前綴);回傳 `reply`、`updates`、`notes`、`newDishes`、`renameDishes`、`isClarification`、`offTopic`,C 組另外有 `suggestions`(和回覆是同一次 AI 呼叫產生,不多呼叫)。後端會檢查每個欄位值都在允許的選項內(飲料用飲料的烹調方式),不合法的直接丟掉;回覆中提到熱量或營養素的句子會被移除。`suggestions` 只保留字串、去掉頭尾空白、最多 4 個、每個最多 10 字(超過的整個丟掉),含熱量/營養/健康字眼的也丟掉;B 組回應裡一律沒有 `suggestions`。`offTopic: true` 時後端強制改成固定的拒答句、清空所有更新。使用 `OPENAI_MODEL`、`max_completion_tokens`(900),不設 temperature。

## 研究資料(Firestore)

每一餐按「完成」後,整筆紀錄會由後端寫進 Firebase Firestore。**只有後端(服務帳戶)能寫入**;前端沒有任何 Firebase 金鑰或設定,Firestore 安全規則維持拒絕所有前端讀寫。

**受試者網址**:`https://lima-cgu.github.io/-/?group=A&pid=P001&meal=M01`(B 組換成 `group=B`,C 組換成 `group=C`)。`pid` 和 `group` 一樣會記在這台裝置上(網址參數優先),沒有帶就是 `TEST`。`meal` 是便當編號(英數字、`-`、`_`,最多 20 字),一樣記在這台裝置上(localStorage `pictameal:mealId`),沒有帶就是空字串;換便當時開新的 `meal=` 網址即可。畫面上不會顯示 pid、組別和便當編號。

**存了什麼**(`meals` collection,文件 ID = 紀錄 ID):
- `id`、`pid`、`group`、`mealId`(便當編號)、`appVersion`(= sw.js 的 CACHE_NAME)、`userAgent`
- `times`:`startedAt`(確認照片、進入辨識)、`nextAt`(Page 3 按「下一步」)、`doneAt`(按「完成」)、`durationSec`;以及事件算出的 `taskStartAt`、`photoConfirmedAt`、`aiDraftAt`、`firstEditAt`、`finalConfirmedAt`、`totalSec`、`correctionSec`、`aiProcessingSec`、`preEditDelaySec`(見下方「計時與操作事件紀錄」)
- `events`(操作事件)、`userActionCount`(見下方)
- `aiDetections`:AI 原始辨識(菜名、信心度、框座標);每道菜的 `aiOriginal`
- `dishes`:最後的菜名、5 個欄位(`detail`)、食物類型(`foodType`)、每個欄位的來源(`fieldSource`:default / user / ai)、熱量結果(`nutrition`);`nutrition`:整餐熱量
- `editLog`:`renameCount`(改菜名次數)、`fieldSetCount`(選欄位次數)、`fieldChangeCount`(把已填的值改掉的次數)、`deletedDishes`、`addedDishes`;之後在日記上修改會再加上 `diaryEditCount`、`diaryDeletedDishes`,並以同一個 ID 重新上傳
- `group`:`A`、`B` 或 `C`
- B、C 組:`chat`(完整對話:角色、內容、時間、當時選取的菜編號;用語音輸入的訊息另有 `voiceRaw`、`voiceFixed`;`messageCount`、`userMessageCount`、`clarificationCount`、`offTopicCount`(被拒答次數)、新增與更名的菜),每道菜的 `notes`、`renamedFrom`。每則使用者訊息有 `source`:`typed`(自己打字,含語音輸入)或 `suggestion`(點提示按鈕);被拒答的 AI 訊息有 `offTopic: true`
- C 組另外:`chat.suggestionShownCount`(總共顯示過幾個按鈕)、`chat.suggestionTapCount`(點了幾次)、`chat.suggestionTaps`(每次點的按鈕文字與時間);每則 AI 訊息存當時顯示的 `suggestions`
- `apiErrors`:API 錯誤(哪個 API、時間、訊息);`upload`:上傳嘗試次數與失敗原因
- 後端加上:`receivedAt`、`firstReceivedAt`、`uploadCount`、`photoStored`、`photoBytes`;在日記刪掉整餐時會標記 `deletedFromDiary`(資料保留)

**照片**(`photos` collection,文件 ID 同紀錄 ID):前端壓縮成長邊最多 1024 px 的 JPEG(品質約 0.7,超過 900 KB 就再降),存成 Firestore 的 bytes 欄位(不使用 Firebase Storage)。要整個關掉照片上傳:把 `script.js` 的 `SAVE_PHOTOS` 改成 `false`,或在 Render 設定環境變數 `SAVE_PHOTOS=false`(後端會忽略收到的照片)。

**上傳失敗不會遺失**:紀錄先存進瀏覽器的待上傳佇列(localStorage;照片放 IndexedDB),再嘗試上傳;失敗時在 App 開啟、網路恢復、畫面回到前景、以及每 60 秒自動重試。同一筆紀錄重試只會覆寫同一份文件,不會重複。日記卡片上用小字顯示「已同步雲端」或「等待上傳」。這台裝置的日記(含熱量,照片與縮圖是縮小版)也存在 localStorage,重新整理後會恢復。

**下載資料**(需要 Render 環境變數 `ADMIN_TOKEN`;沒帶或錯誤一律拒絕):

```powershell
$env:ADMIN_TOKEN = "（貼上 ADMIN_TOKEN）"
$h = @{ Authorization = "Bearer $env:ADMIN_TOKEN" }
$api = "https://xianghu-backend.onrender.com"
Invoke-WebRequest "$api/api/admin/export?format=csv"  -Headers $h -OutFile meals.csv    # 一道菜一列,Excel 可直接開
Invoke-WebRequest "$api/api/admin/export?format=json" -Headers $h -OutFile meals.json   # 完整紀錄(不含照片)
Invoke-WebRequest "$api/api/admin/export?format=events" -Headers $h -OutFile events.csv  # 一個事件一列
Invoke-WebRequest "$api/api/admin/photo?id=紀錄ID"     -Headers $h -OutFile 紀錄ID.jpg
```

可加 `&pid=P001`、`&group=A`(`B`、`C` 也可以)或 `&meal=M01` 只匯出部分資料。CSV 欄位:紀錄 ID、pid、group、`mealId`、各時間與耗時(含 `totalSec`、`correctionSec`、`aiProcessingSec`、`preEditDelaySec`)、`userActionCount`、菜的編號與來源、AI 原始菜名與信心度、最後菜名、5 個欄位、熱量(含油)、`oilTeaspoons`、`oilKcal`(用油茶匙數與熱量)、`userReviewed`(A 組:受試者是否按過「完成這道菜」)、比對程度、比對品項、營養素、備註、整餐熱量、B/C 組訊息數與追問次數、`suggestionShownCount`、`suggestionTapCount`(只有 C 組有值)、`offTopicCount`(B/C 組)、改名/修改/刪除/新增、API 錯誤數等。**匯出的檔案含老師提供的私有食材品項名稱(matchedName),不要放進這個 repo。**

**在 Firebase 後台看紀錄**:[Firebase Console](https://console.firebase.google.com/) → 專案 **pictameal** → 左側「Firestore Database」→「資料」分頁 → `meals`(每餐一份)、`photos`(照片)。點文件就能看到所有欄位。

**刪除測試資料**(例如測試時用的 `pid=DEVTEST`):

```bash
cd backend
node scripts/delete-records.js --pid=DEVTEST         # 先列出(不刪)
node scripts/delete-records.js --pid=DEVTEST --yes   # 刪除 meals 和 photos
```

**ADMIN_TOKEN 怎麼產生**:在自己電腦執行 `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`,把輸出的 43 個字元貼到 Render → Environment → `ADMIN_TOKEN`。不要寫進 repo,也不要貼在聊天或文件裡;只給需要下載資料的研究助理。

## 計時與操作事件紀錄(A、B、C 三組)

每一餐的紀錄多了 `events` 陣列(依發生順序),每一筆:

`{ seq, event, at, elapsedMs, page, actor, target, field, before, after, attemptId, source, status, detail }`

- `at`:ISO 8601 時間;`elapsedMs`:從 `task_start` 起算的毫秒(用 `performance.now()`,不受裝置時鐘調整影響)
- `page`:`start`、`camera`、`review`、`recognize`(Page 3)、`report`(A 組 Page 4)、`chat`(B/C 組 Page 4)、`diary`
- `actor`:`user`(受試者)、`system`(程式)、`ai`(AI 的結果顯示出來)
- `target`:菜的編號(和照片上的圓圈編號相同;B/C 組含對話新增的菜),整餐是 `'meal'`,沒有對象是 `null`
- `source`:只有 `message_submitted` 有,`typed`(打字)、`voice`(用 🎤 語音輸入到輸入框再送出)、`suggestion`(點 C 組提示按鈕)
- `status`:`success`、`failed`、`cancelled`
- **隱私**:事件裡不放對話原文(原文在 `chat.messages`);`message_submitted` 只記字數(和 `voiceFixed`:語音文字有沒有被同音字修正改到;`contextDish`:這則訊息在說哪道菜)。A 組的 `before`/`after` 記菜名和欄位值。
- **上限**:每餐最多 3000 筆;到上限時最後一筆是 `error`(`detail.reason = 'event-limit'`),之後不再記錄,紀錄上標 `eventsCapped: true`。整筆紀錄若超過上傳上限(約 850 KB),會從後面截掉事件並標 `eventsTruncated: { kept, total }`。

**事件清單**

| 事件 | actor | 什麼時候 |
|---|---|---|
| `task_start` | user | 在開始畫面按「開始拍照」。還沒確認照片就回到開始畫面再按一次,算同一個任務;已確認過照片(那一餐沒完成就離開)再按,會開始新的任務。沒按「開始拍照」就確認照片時,在確認照片時補記(`detail.noStartTap: true`)。 |
| `page_view` | system | 每次切換畫面(`detail.from` = 上一個畫面) |
| `photo_confirmed` | user | 按「確認上傳・開始辨識」(`detail.source` = camera / library) |
| `ai_request_started` | system | 送出 `/api/detect` |
| `ai_draft_displayed` | ai | 辨識結果(圓圈+菜名)畫在 Page 3 上(`detail.dishCount`、`latencyMs`) |
| `ai_request_failed` | system | 辨識失敗 |
| `item_selected` | user / system | 點選一道菜(A:點圓圈、按「下一道」;新增菜色後自動選取記 system。B/C:點圓圈或「+ 整餐/其他」,`detail.deselect` = 是不是取消選取) |
| `edit_opened` | user / system | A 組:選菜後欄位面板自動打開記 system;按鉛筆改菜名記 user |
| `field_set` / `field_changed` | user | A 組:第一次選某欄位(`before = null`)/ 把已選的值改掉 |
| `dish_renamed` | user | A 組:改菜名(before/after = 舊/新菜名;`detail.inputType` = `typed` 自己打字 / `picked` 從候選清單選) |
| `count_changed` | user | A 組:數量 −/+ |
| `dish_added` / `dish_deleted` | user | A 組:點照片新增一道菜 / 確認刪除 |
| `message_submitted` | user | B/C 組:送出一則訊息(含點提示按鈕);`detail` = `length`、`selected`、`voiceFixed` |
| `ai_response_displayed` | ai | B/C 組:AI 回覆顯示(`detail`:`isClarification`、`offTopic`、`updatedDishes`、`latencyMs`…) |
| `record_updated` | system | B/C 組:AI 改了某道菜,每道菜一筆;`field` = 改了哪些欄位,`before`/`after` = 那些欄位的前後值;新增的菜 `before = null` |
| `suggestion_shown` | system | C 組:顯示一組提示按鈕(`detail.texts`) |
| `finish_pressed` | user | (11/01)每次按「完成」(B/C 組 `detail.incomplete` = 當時資訊不完整的菜數);算 1 次操作 |
| `scenario_prompt_shown` | system | (11/01)顯示一題情境提示(`detail.no` 1–4、`detail.group`) |
| `scenario_answered` | user | (11/01)回答一題情境提示(`detail.no`、`detail.answer`:`none` 沒有/`edit` A 組回去修改/`text` A 組輸入補充食物或 B/C 組用對話回答;`detail.input`:`button` 按鈕/`typed` A 組打字送出/`message` B/C 組的訊息);操作次數見下表 |
| `final_confirmed` | user | 最終確認:最後一題情境提示答完、真正存檔時(11/01 起;以前是按「完成」時)。只記一次;不再計入操作次數(不是一次獨立的點擊) |
| `step_next` / `step_back` | user | A 組一頁一題:下一步/上一步(`detail.field`、`detail.to`) |
| `dish_reviewed` | user | A 組:按「完成這道菜」確認這道菜(`detail.first`);算 1 次操作 |
| `options_next` | user | A 組「其他 ↻」換下一組卡牌 |
| `photo_expanded` / `photo_collapsed` | user | 第 4 頁點小照片放大/縮回 |
| `back` | user | 鏡頭畫面回首頁、重拍、Page 4 按相機離開 |
| `cancel` | user | 取消刪除、取消改菜名、取消新增菜色、離開確認框按取消、「完成」確認框按取消 |
| `error` | system | API 失敗或重試(`detail.api`) |

**attemptId(一次修正嘗試)**:`C01`、`C02`…,每一餐從 01 開始。B/C 組每送出一則訊息是一次嘗試,之後的 `ai_response_displayed`、`record_updated`、`suggestion_shown`(和失敗的 `error`)沿用同一個 attemptId。A 組沒有「儲存」按鈕,點一下選項就立刻生效,所以**每一次生效的修改是一次嘗試**:`field_set`、`field_changed`、`dish_renamed`、`count_changed`、`dish_added`、`dish_deleted` 各自拿一個新的 attemptId;選菜、打開面板、取消不算嘗試;按「完成這道菜」的 `dish_reviewed` 是確認、不是修改,**不算修正嘗試**(`attemptId` 是 `null`),但仍算 1 次使用者操作。

**`times` 新增的欄位**(原本的 `startedAt`、`nextAt`、`doneAt`、`durationSec` 保留):

| 欄位 | 意思 |
|---|---|
| `taskStartAt`、`photoConfirmedAt`、`aiDraftAt`、`finalConfirmedAt` | 對應事件第一次發生的時間 |
| `firstEditAt` | `ai_draft_displayed` 之後第一個使用者的修改或送出(`field_set`、`field_changed`、`dish_renamed`、`count_changed`、`dish_added`、`dish_deleted`、`message_submitted`;選菜不算);沒有就是 `null` |
| `totalSec` | task_start → final_confirmed |
| `correctionSec` | ai_draft_displayed → final_confirmed(11/01 起包含情境提示的時間) |
| `aiProcessingSec` | photo_confirmed → ai_draft_displayed |
| `preEditDelaySec` | ai_draft_displayed → firstEdit;沒有修改就是 `null` |
| `scenarioSec` | (11/01)第 1 題情境提示出現 → 最後一題答完(11/14 起是第 3 題);分析時可以從 `correctionSec` 扣掉。A 組回去修改(第 3 題按「有」到再按「完成」)的時間也包含在內;B/C 組包含等 AI 回覆的時間 |

秒數由 `elapsedMs` 相減,取到小數一位。

**`userActionCount`(暫定規則,之後分析可能調整)**:三組用同一套計數原則——**點選食物 = 1、完成一次文字輸入 = 1、按送出/確認 = 1**。計算範圍是 `ai_draft_displayed` 到 `final_confirmed`(含)之間 `actor = user` 的事件:

(11/01 fix,依 Interaction Effort 規範)情境提示三組一致:用一則訊息(B/C)或一段文字(A 的補充食物)回答,只算「輸入 1+送出 1=2」;只有按「沒有，下一題」這類按鈕時,`scenario_answered` 才算 1。C 組點提示按鈕回答時,那則訊息的 `message_submitted`(suggestion)已算 1,`scenario_answered`(input `suggestion`)算 0。

| 事件 | 計數 |
|---|---|
| `item_selected`(A 組點圓圈/「下一道」;B/C 組點圓圈或「+ 整餐/其他」,取消選取也算) | 1 |
| `edit_opened`(只算使用者自己點開的,例如按鉛筆) | 1 |
| `field_set`、`field_changed`、`count_changed`、`dish_added`、`dish_deleted` | 各 1 |
| `dish_renamed`:`inputType = typed`(自己打字 + 確認) | 2 |
| `dish_renamed`:`inputType = picked`(從清單選) | 1 |
| `message_submitted`:`source = typed` 或 `voice`(文字輸入 + 送出) | 2 |
| `message_submitted`:`source = suggestion`(點提示按鈕直接送出) | 1 |
| `options_next`(「其他 ↻」) | 1 |
| `dish_reviewed`(A 組「完成這道菜」) | 1 |
| `finish_pressed`(每次按「完成」) | 1 |
| `scenario_answered`,按按鈕回答(「沒有，下一題」「沒有，完成」「有，回去修改」;`input = 'button'`) | 1 |
| `scenario_answered`,A 組打字補充食物後送出(`input = 'typed'`,輸入 1+送出 1,和打字改菜名相同) | 2 |
| `scenario_answered`,B/C 組用訊息回答(`input = 'message'`;這則訊息的 `message_submitted` 已經算 2,這裡不再加) | 0 |

`page_view`、`back`、`cancel`、`step_next` / `step_back`(**是否計入待老師確認**)、`photo_expanded` / `photo_collapsed`、`actor = system / ai` 的事件不算。沒有 AI 初稿(辨識失敗)或沒按完成時是 `null`。**這只是暫定的計數;原始事件全部保留在 `events`(和 `format=events` 匯出)裡,分析時可以用不同規則重算。**

### 修正嘗試次數(11/14,論文 Table 4 次要指標)

依 RA 規範「Interaction Effort Coding Protocol」的 Number of correction attempts。**不改任何受試者畫面、操作次數或事件**;後端(`backend/records.js` 的 `correctionAttempts`)在匯出 CSV 和後台總覽時從 `events` 算出來,舊紀錄也算得出來,**不存回 Firestore**。

- `correctionAttemptCount` = 這一餐裡 `actor = user` 的事件所帶的**不同 `attemptId` 數**。一次提交算 1 次:A 組改一個欄位(每次點卡片、改菜名、數量 ±、新增、刪除一道菜都各有一個 attemptId)、B/C 組送出一則訊息(訊息和它的 AI 回覆、`record_updated` 共用一個 attemptId,所以一則訊息改了 2 個欄位仍是 1 次)。
- 不算的事件:`detail.previousAttempt`(沒存檔就放棄的前一次)、`detail.beforeTask`(開始前)、`detail.afterFinal` 和 `diary_*`(存檔後在日記裡的修改)、`detail.sourceOnly`。
- 取消或失敗的不算,另記 `cancelledAttemptCount`:同一個 attemptId 有任何事件 `status` 是 `cancelled` / `failed`(目前實際會出現的是 B/C 訊息送出但連線失敗)。A 組改菜名、刪除時按「取消」還沒提交、沒有 attemptId,兩個數字都不算(`cancel` 事件仍在 `events` 裡)。「完成這道菜」(`dish_reviewed`)是確認、不是修正,不算(10/22 fix2 版的舊紀錄曾誤帶 attemptId,也排除)。
- 沒有 `events`(或是空的),或事件在手機上因為紀錄太大被截掉(`eventsTruncated` / `eventsCapped`)的紀錄是空白(不知道),不是 0,也不算進總覽的 n。
- 紀錄 CSV 有 `correctionAttemptCount`、`cancelledAttemptCount` 兩欄;後台總覽多一列「修正嘗試次數 平均 ± 標準差」。

**下載事件**:`format=events` 是一列一個事件的 CSV(`recordId`、`pid`、`group`、`mealId` + 事件所有欄位;`before`/`after`/`detail` 是 JSON 字串),一樣需要 ADMIN_TOKEN,也可以用 `pid`、`group`、`meal` 篩選。

### 每個按鈕對應的事件(11/13 補強)

每個按鈕都會在 `record.events` 留一筆事件,欄位有 `at`、`elapsedMs`、`page`、`actor`、`target`/`field`、`before`/`after`(適用時)。表中「算」欄:**是**表示照原本規則算進 `userActionCount`(數字是權重),**否**表示只記錄不計數。標「新」的是這次補上的事件,其他是原本就有的。

| 按鈕/輸入 | 頁面 | 組別 | 事件 | 算 |
|---|---|---|---|---|
| 開始拍照 | 開始 | A B C | `task_start` | 否(在 AI 初稿之前) |
| 查看教學 | 開始 | A B C | 新 `tutorial_opened` | 否 |
| 教學視窗 ×/我知道了 | 開始 | A B C | 新 `tutorial_closed`(`detail.via`) | 否 |
| 回到主畫面 | 拍照 | A B C | `back`(`to: start`) | 否 |
| 查看日記 | 拍照 | A B C | 新 `back`(`to: diary`) | 否 |
| 重新嘗試開啟鏡頭 | 拍照 | A B C | 新 `camera_retry` | 否 |
| 拍照 | 拍照 | A B C | 新 `photo_taken`(`via: camera`) | 否 |
| 從相簿選 | 拍照 | A B C | 新 `library_opened`;選好照片 新 `photo_picked`;沒選 新 `library_closed`(cancelled) | 否 |
| 重拍 | 確認照片 | A B C | `back`(`what: retake`) | 否 |
| 確認上傳 | 確認照片 | A B C | `photo_confirmed` | 否 |
| 查看完整照片/回到菜色 | 辨識 | A B C | 新 `photo_zoom_toggled`(before/after:`food`/`full`) | 否 |
| 下一步 | 辨識 | A B C | 新 `next_pressed`(`dishCount`、`aiDraft`) | 否 |
| 照片上的圓圈 | 填寫 | A | `item_selected`(+ system `edit_opened`) | 是 1 |
| 下一道 › | 填寫 | A | `item_selected` | 是 1 |
| 點照片放大/縮小(照片或標籤) | 填寫/對話 | A B C | `photo_expanded` / `photo_collapsed` | 否 |
| 熱量標籤(展開公式) | 填寫/對話 | A B C | 新 `kcal_toggled`(after:`open`/`closed`) | 否 |
| 鉛筆(改菜名) | 填寫 | A | `edit_opened` | 是 1 |
| 改菜名 確認/取消 | 填寫 | A | `dish_renamed`(打字 2)/ `cancel` | 是 2 / 否 |
| 垃圾桶 | 填寫 | A | 新 `delete_asked` | 否 |
| 刪除確認 刪除/取消 | 填寫 | A | `dish_deleted` / `cancel` | 是 1 / 否 |
| 🎤 用說的 | 填寫 | A | 新 `voice_started`、`voice_stopped`(使用者再按一次)、`voice_ended`、`voice_failed`(`detail.reason`)、`voice_unmatched`(聽到了但沒有對上任何選項,只記字數),`source: voice`;聽懂的選項照原本記 `field_set`(`source: voice`) | 麥克風事件否;選項照原規則 |
| 選項卡片(份量/烹調/糖/鹽) | 填寫 | A | `field_set` / `field_changed` | 是 1 |
| 調味卡片、調味「加入」 | 填寫 | A | `field_set` / `field_changed` | 是 1 |
| 調味「其他…」 | 填寫 | A | 新 `other_input_toggled` | 否 |
| 數量 −/+ | 填寫 | A | `count_changed` | 是 1 |
| 其他 ↻ | 填寫 | A | `options_next` | 是 1 |
| 還要補充其他欄位 | 填寫 | A | `edit_opened` | 是 1 |
| 上一步/下一步 | 填寫 | A | `step_back` / `step_next` | 否 |
| 完成這道菜 | 填寫 | A | `dish_reviewed` | 是 1 |
| 完成 | 填寫/對話 | A B C | `finish_pressed` | 是 1 |
| 「還有 N 道菜的資訊不完整」確定/取消 | 對話 | B C | 新 `confirmed` / `cancel`(`what: finish`) | 否 |
| 情境提示「有，補充食物」 | 填寫 | A | 新 `scenario_input_opened` | 否 |
| 情境提示「送出」 | 填寫 | A | `scenario_answered`(typed)+ system `dish_added` | 是 2 |
| 情境提示「有，回去修改」/「沒有，下一題」/「沒有，完成」(最後一題) | 填寫/對話 | A B C | `scenario_answered` | 是 1 |
| 補充菜標籤「＋名稱」 | 填寫 | A | `item_selected` | 是 1 |
| 右上角相機(離開這一餐) | 填寫/對話 | A B C | `back`;離開確認框 確定 新 `confirmed` / 取消 `cancel` | 否 |
| 圓圈、「+ 整餐/其他」 | 對話 | B C | `item_selected` | 是 1 |
| 🎤 麥克風 | 對話 | B C | 新 `voice_started` / `voice_stopped` / `voice_ended` / `voice_failed`(`source: voice`) | 否(送出的訊息照原本算 2) |
| 送出(打字或語音) | 對話 | B C | `message_submitted` | 是 2 |
| 建議按鈕 | 對話 | C | `message_submitted`(suggestion)、system `suggestion_shown` | 是 1 |
| 右上角相機 | 日記 | A B C | 新 `back`(`to: start`, `from: diary`) | 否 |
| 熱量標籤 | 日記 | A B C | 新 `diary_kcal_toggled` | 否 |
| ✏️ | 日記 | A | 新 `diary_edit_opened` | 否 |
| ✏️ 視窗裡的選項、數量 ±、調味、「其他」、「加入」 | 日記 | A | 新 `diary_option_tapped` / `other_input_toggled` | 否 |
| ✏️ 視窗 確認 | 日記 | A | 新 `diary_field_changed`、`diary_count_changed`、`diary_dish_renamed`(改到的才記,每項一筆)+ `diary_edit_saved` | 否 |
| ✏️ 視窗 取消/× | 日記 | A | 新 `diary_edit_cancelled` | 否 |
| 🎤 菜名(只有舊紀錄、非 A 的裝置) | 日記 | (B C 舊紀錄) | 新 `diary_voice_opened`、`voice_*`、`diary_dish_renamed`、`diary_edit_cancelled` | 否 |
| 刪除菜色 🗑 | 日記 | A B C | 新 `diary_dish_deleted` | 否 |
| 刪除整餐 × | 日記 | A B C | 新 `diary_meal_deleted` | 否 |
| ＋新增菜色(11/14 起不顯示,程式保留) | 日記 | A B C | 新 `diary_add_dish_opened` → 拍照/相簿/重拍/回主畫面/確認照片 也記在那一餐(`diary_photo_taken`、`diary_photo_picked`、`diary_back`、`diary_photo_confirmed`…)→ 新 `diary_dish_added`(取消為 `diary_cancel`) | 否 |

**存檔後(日記)的事件**:記在那一餐自己的 `record.events`,事件名稱一律以 `diary_` 開頭,`detail.afterFinal: true`,`elapsedMs` 從那一餐的 `task_start` 起算;每次記錄後這一餐會重新存到裝置並重新上傳(約 1 秒後合併成一次,同一筆紀錄 id;上傳前和存檔時一樣會檢查大小)。它們不會改變那一餐的 `userActionCount`、`totalSec`、`correctionSec`(存檔時就固定了),重算操作次數時也不會被誤算。日記改菜名後,系統依新的食物類型自動帶入或清掉的欄位記成 `actor: system`、`detail.reason: 'rename'`,和使用者自己改的分開。

**沒有存檔就離開的嘗試**(例如辨識完按右上角相機重拍、填到一半回到開始頁):那次的事件不會丟掉,會整段寫進下一餐 `task_start` 之前,`elapsedMs` 是 0,`detail.previousAttempt: true`、`detail.prevElapsedMs`(在那次嘗試裡的時間)。所以「第一張照片辨識失敗、重拍後成功」也看得出來;紀錄另有 `aiDraftAttempts`(每一張照片的 AI 初稿結果,依序;CSV 欄 `aiDraftAttempts`,例如 `failed(timeout)+ok`)。這些事件在本次 `task_start` 之前,不影響本次的計時和操作次數。分析時找 `task_start`、`photo_confirmed` 等事件請排除 `detail.previousAttempt`。

**麥克風**:辨識還沒結束、這一餐就已經存檔時,遲到的 `voice_ended` / `voice_failed` 不會記到下一餐(直接捨棄)。

**還沒開始一餐時按的按鈕**(開始頁的「查看教學」、日記右上角相機……):先暫存,寫進下一餐 `task_start` 之前,`elapsedMs` 是 0,`detail.beforeTask: true` 和 `detail.msBeforeTaskStart`(在開始前幾毫秒);最多 30 筆、30 分鐘內。

**系統事件(這次補強)**:
- `default_applied` 的 `detail.fields` 列出所有帶入的預設值,包括烹調「水煮」和調味「沒有特別調味」(還是預設時);A 組水果的預設數量 1 另記一筆(`reason: 'default-count'`);照片上 AI 數到的數量不是預設值,記在 `detail.photoCount`。
- `record_updated` 帶 `detail.sourceOnly: true` 的是「值沒變、只有來源從預設變成 AI」,統計「AI 改了幾次」時請排除。
- B/C 組 AI 填的值和預設值一樣、只是來源從 `default` 變成 `ai` 時,記一筆 `record_updated`,before 和 after 相同,`detail.sourceOnly: true`。
- **AI 辨識失敗或逾時**:`ai_request_failed` 的 detail 有 `reason`(`timeout` / `network` / `http-500` / `bad-response` …)、`httpStatus`、`latencyMs`(等了多久);接著失敗訊息出現在畫面上時記 `ai_failure_displayed`。這時沒有 AI 初稿,所以 `correctionSec`、`preEditDelaySec` 和 `userActionCount` 從 `ai_failure_displayed` 開始算(其他規則不變),`aiProcessingSec` 維持「照片 → AI 初稿」(失敗時是空的),等待失敗的時間另記 `times.aiWaitSec`(照片 → 失敗訊息)、`times.aiFailedAt`。紀錄上有 `aiDraftFailed: true`、`aiDraftStatus: 'failed'`、`aiDraftFailReason`;後台展開時顯示「AI 辨識失敗」,CSV 有 `aiDraftFailed`、`aiDraftStatus`、`aiWaitSec`、`aiDraftFailReason`、`aiDraftAttempts` 欄。代理伺服器回的錯誤網頁(502/504/524,不是 JSON)也照 HTTP 狀態判斷,504/524/408 記成 `timeout`。
- **辨識成功但沒找到食物**:照舊有 `ai_draft_displayed`(`dishCount: 0`),`aiDraftStatus: 'empty'`、`aiDraftFailed: false`;後台顯示「AI 沒有辨識到食物」。所以「失敗/逾時」和「沒找到食物」可以分開。

## 研究助理 11/17 決定的修正

- **A 組語音否定句**:調味頁說「不要醬油」「沒有加醬油」「沒有加醬油跟米酒」不會選成醬油/米酒,只拿掉被否定的調味,其他已選的(例如米酒)保留;拿掉後一個都不剩、或說的全是否定且原本沒選其他調味時,才改成「沒有特別調味」。「不加○○」只有○○是醬油、米酒或「其他」裡已輸入的調味才處理,其他(例如「不加冰」)一律不選,畫面請受試者再說一次;糖、鹽頁說「不加糖」「沒有加糖」「不要鹽」選無糖/無鹽,說「不要全糖」「不是炸的」這類否定一個選項時不選,畫面請受試者再說一次。
- **A 組份量頁語音**:「大概」「不大」「大部分」這類詞裡的大/小/中不算份量;只有明確說「小、中、大、半份、一份、兩份…」才選。
- **A 組改名視窗**改成中文:「你記錄的菜名是：」「取消」「確認」,提示「自己輸入菜名」,在輸入框按 Enter 等於按確認(流程與操作次數規則不變)。
- **後台**展開一筆紀錄時多一段「情境題回答」:第 1～3 題(舊紀錄 4 題)的題目、怎麼回答(沒有/有/回去修改,以及按按鈕、打字或用訊息)、補充了哪些食物(含克數、原始輸入、之後是否刪除)。
- **CSV 防公式**:匯出時,文字欄位(菜名、備註、輸入文字、事件的 before/after…)開頭是 = + - @ 的,前面加一個單引號 ',Excel 就不會當成公式;資料本身不變,數字欄位不受影響。

## 後台使用說明(給研究助理)

研究管理後台是一個網頁,手機和電腦都能用:**https://lima-cgu.github.io/-/admin.html**。App 裡沒有連到這裡的按鈕,也不會被搜尋引擎收錄;請直接輸入網址或存成書籤。

### 1. 登入

1. 打開上面的網址。
2. 在「密碼」欄輸入後台密碼(就是 Render 上的 `ADMIN_TOKEN`,由負責的研究人員私下給你;不要寫在紙上、聊天室或文件裡)。
3. 按「登入」。如果伺服器在休眠,第一次可能要等 1~2 分鐘。
4. 密碼只保存在這個分頁:**關掉分頁就要重新輸入**。用完請按右上角「登出」。
5. 密碼打錯 10 次,這台電腦/手機的網路會被暫停 15 分鐘,請等 15 分鐘後再試。

### 2. 每位受試者開始前:先確認伺服器醒著

Render 免費方案的伺服器閒置約 15 分鐘就會休眠,休眠後第一次 AI 辨識要多等約 80 秒。為了不讓受試者等:

- **方法一(建議)**:受試者開始正式記錄前,先打開 App 做示範和練習。App 一打開就會在背景喚醒伺服器,練習的這段時間伺服器就醒了。(練習請用 `pid=TEST` 或不帶 pid 的網址,資料會被當成測試資料排除。)
- **方法二**:在後台最上方看「伺服器狀態」:
  - 🟢 **醒著**:可以開始。
  - 🟡 **喚醒中**:正在等伺服器醒來,旁邊會顯示已經等了幾秒(通常 1~2 分鐘)。等它變成「醒著」再讓受試者開始。
  - 🔴 **無法連線**:等了 3 分鐘還是沒有回應。請按「喚醒伺服器」再試一次;一直失敗請聯絡負責的研究人員。
  - 想主動叫醒伺服器時,按「喚醒伺服器」。後台開著的時候每 2 分鐘會自動再確認一次。

### 3. 篩選

1. 在「篩選」選組別(全部/A/B/C),需要的話輸入便當編號(例如 `M01`)或受試者編號(例如 `P001`)。
2. 「排除 TEST(測試資料)和已標記排除的紀錄」預設是勾選的:受試者編號是 `TEST` 或 `DEVTEST` 的紀錄,和你標記「排除」的紀錄,都不會出現在總覽、列表和下載的檔案裡。
3. 按「套用篩選」。按「清除」回到全部。

### 4. 看總覽(論文用)

「總覽」表格是三組各一欄的統計:紀錄筆數、受試者人數、修正時間、總時間、操作次數、修正嘗試次數(平均 ± 標準差)、AI 處理時間(平均)。數字取到小數第 2 位;括號裡的 n 是有這個數字的紀錄筆數(例如 AI 辨識失敗的那一餐沒有修正時間,就不算進去)。表格下方有每個指標的白話說明。

### 5. 看每一餐的紀錄

1. 「紀錄列表」一列是一餐(新的在上面),會列出時間、受試者、組別、便當、菜數、修正時間、操作次數、整餐熱量、上傳狀態、是否排除。手機上每一餐顯示成一張小卡片。
2. 點一列會展開:左邊是這一餐的照片;右邊是「AI 初稿 ↔ 受試者最後的結果」對照表(改過的菜名用紅字標出,受試者刪掉的 AI 菜色也會列出),B/C 組另外會顯示完整對話。再點一次收起來。

### 6. 標記排除(不會刪除資料)

1. 展開那一餐,在最下面選擇原因(技術故障、操作錯誤、練習資料、重複紀錄、其他),需要的話在旁邊補充說明。
2. 按「標記排除」。這筆紀錄會從總覽統計中拿掉,但資料完全保留。
3. 要取消:先把「排除 TEST 和已標記排除的紀錄」取消勾選並按「套用篩選」,找到那一列展開,按「取消排除」。

### 7. 下載資料

按下方三個按鈕之一,會套用目前的篩選條件(包括「排除…」勾選框):

- 「下載紀錄(Excel 可開的 CSV)」:一道菜一列,直接用 Excel 開。最後兩欄是 `excluded`(是否排除)和 `excludeReason`(原因)。
- 「下載事件紀錄 CSV」:一個操作事件一列(計時與操作分析用)。
- 「下載完整 JSON」:完整紀錄(不含照片),給需要寫程式分析的人。

**下載的檔案含老師提供的私有食材品項名稱,只能存在研究用的電腦,不要上傳到網路、雲端共用資料夾或 GitHub。**

## 系統字型/顯示大小放大(11/07,三組)

工程師回報:Android 把字型/顯示大小放大到 150% 時有按鈕點不到。現在版面在系統字型放大 150%~200% 時,三組所有畫面的按鈕都看得到也點得到;一般字級的畫面不變。
- 不用固定高度把內容切掉:每個畫面內容放不下時整頁可以捲動(`.screen` 的 `overflow-y: auto`);B/C 組的頁面主體不會縮到比「標題+照片+幾行對話」還小,放不下就整頁捲動,照片和對話不會滑到底部按鈕列下面;放大照片時最多只放大到對話紀錄還留一點空間。
- 文字換行不裁掉:A 組選項卡片、菜名列(鉛筆/垃圾桶放不下時換到下一行)、整餐熱量列、情境提示的按鈕、日記的菜名與欄位值、B/C 的已選取菜色說明都會換行;B/C 的輸入框依提示文字/輸入內容長高(上限約 5 行),太窄時輸入框自己一行,麥克風和送出在下一行。
- 小照片條上「+ 整餐/其他」(左下)和「點照片放大」(右下)會互相撞到時(字很大或螢幕很窄),兩個都移到照片下方一列(`#reportPhotoTools`),不會蓋住彼此和照片上的圓圈;一般字級不會發生,位置和以前一樣。照片放大時,提示在照片本身的左上角。
- A 組點照片放大時,只有字很大、照片放大後幾乎和照片條一樣大時,才放大到照片條的 1.5 倍,下方欄位區顯示捲軸可以捲動(一般字級完全照舊,不會出現捲動)。照片上的編號圓圈和菜名列的編號會跟著字變大。
- viewport 沒有禁止縮放(`width=device-width, initial-scale=1.0`)。
- 驗證:Playwright 模擬 Pixel 7,(1)每個 CSS 字級放大 150%/200%(Android 文字縮放),(2)把畫面寬高縮小成 1/1.5、1/2(Chrome 頁面縮放/顯示大小),A、B、C 各跑完整流程,每一頁截圖,並對畫面上每個按鈕做 Playwright 的可點擊檢查(看得到、沒被蓋住、可捲到),流程本身用真的點擊完成。

## 本機預覽

**快取策略(`sw.js`)**:`index.html`、`script.js`、`style.css`、`calorie.js`、`sync.js`、`manifest.json`、`sw.js` 和頁面導覽請求是 **network-first**:先抓網路上的最新版(`cache: 'no-cache'`,連瀏覽器的 HTTP 快取也會向伺服器確認),抓到就更新快取;只有離線時才用快取。這樣不會出現「舊的 index.html 配新的 script.js」而讓按鈕沒反應。圖片和 icon 維持 cache-first。前端每次改版仍要把 `CACHE_NAME` 加 1。另外,script.js 用到、但舊版頁面可能沒有的元素(例如 C 組的提示按鈕列),程式會先檢查,不存在就跳過。

```bash
cd photo-upload-site
python3 -m http.server 8000
```
瀏覽器打開 `http://localhost:8000`(拍照功能需要在 `http://localhost` 或 `https://` 下才會拿到鏡頭權限)。

## 下一階段規劃(尚未實作)

- **日記彙總頁的熱量/營養素**:目前 Diary 卡片已經可以修改單一菜色的名稱跟份量/烹調方式/糖/鹽,但還沒有熱量或營養素計算(app 裡完全沒有這類資料來源,不打算之後放假數字)
- **Render 免費方案的休眠問題**:閒置約 15 分鐘後會睡眠,冷啟動時第一次 AI 辨識要多等約 80 秒。目前不升級付費方案,改用:App 一載入就在背景呼叫一次後端 `GET /` 喚醒它(不等待、失敗不顯示、不記事件、不影響計時),並在受試者開始前先用 App 示範練習,或在後台確認「伺服器狀態」是「醒著」(見上方「後台使用說明」)。

## 多模態版（單一組，`?study=multi`）

示範版，與三組研究（A／B／C）完全分開。

- **進入**：`index.html?study=multi`（可加 `&pid=P001&meal=M01`）。index.html 只在有 `study=multi` 時導向 `multi.html`；沒有這個參數時 App 與原本完全相同。
- **檔案**：`multi.html`、`multi.js`、`multi.css`、`multi/multi-config.json`（示範設定）、`multi/demo-*.svg`（示範插圖）。後台：`admin-multi.html` + `admin-multi.js`（密碼同 `admin.html`）。
- **資料**：`POST /api/multi/records` → Firestore collection **`multi_meals`**（三組的 `meals`／`photos` 不受影響）。後台 API：`/api/admin/multi/records`、`/api/admin/multi/records/:id`、`/api/admin/multi/export?format=csv|corrections|json`。
- **流程**：A 開始 → B 選照片（九宮格）→ C 確認照片＋情境卡 → AI 草稿 → D 修正（點食物＝數量面板 ±½、份／個／克／盤；聊天列＝沿用 B/C 的 `/api/chat`）→ 按「完成」後依固定規則最多追問 2 題 → H 存檔紀錄（推測／✓ 確認／已修改）→ 營養摘要。
- **追問規則**：熱量最高的那一樣，若份量仍是 AI 推測（使用者沒改也沒確認）→ 第 1 題；熱量第二高的同樣規則 → 第 2 題。快速選項：全部（×1，算確認）／大約一半（×½）／少於一半（×⅓，暫定）。
- **欄位來源**：`ai_inferred`（AI 或預設值補上）、`user_confirmed`（使用者說過或確認，值與 AI 相同）、`user_edited`（使用者改掉 AI 的值）。
- **修正紀錄**（`record.corrections`，一次一筆）：`at`、`t`（開始後秒數）、`phase`（draft／followup／saved）、`dishNo`、`dishName`、`field`（amount／unit／name／taste／cooking／note／add）、`from` → `to`、`method`（button／typing／voice）、`kind`（edit／confirm／add）、`source`、`voiceTranscript`。
- **語音**：原始轉錄存在 `chat.messages[].voiceTranscript`（與送給 AI 的 `text` 分開）；打字與語音走同一條路徑（同樣的同音字修正後送給 AI）。
- **時間**：`times.startedAt`（按「開始記錄」）、`photoPickedAt`、`cardShownAt`、`cardConfirmedAt`、`cardViewSec`、`cardReopens`、`draftAt`、`finishPressedAt`、`savedAt`、`totalSec`、`correctionSec`。

### 正式照片（Study 1）放哪裡 — 不能進 repo

1. 在專案根目錄建立 `multi-private/`（已列在 `.gitignore`，不會被 commit）。
2. 放照片（JPG/PNG）與 `multi-private/multi-config.json`，格式與 `multi/multi-config.json` 相同：
   ```json
   { "demo": false,
     "photos": [ { "id": "S1-01", "image": "S1-01.jpg", "title": "餐點 1", "card": ["吃了大約一半", "底下藏了高麗菜"] } ] }
   ```
   `image` 寫相對於 `multi-private/` 的檔名。標準答案請另存在 `multi-private/`（App 不讀它）。
3. 用本機伺服器開 `http://localhost:5600/index.html?study=multi&photoset=private&pid=P001`。GitHub Pages 上沒有這個資料夾，所以網站上只會看到示範照片。

### 測試

```bash
node tests/regression-abc.js http://localhost:5600 > after.json
```

```bash
node tests/regression-abc.js --compare tests/regression-abc.baseline.json after.json
```

```bash
node tests/multi-e2e.js http://localhost:5600
```

前兩行證明三組的 userActionCount 與事件序列沒有改變；最後一行走完多模態版全流程（mock 後端）並更新 `docs/multi-screenshots/`。
