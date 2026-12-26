# 大耳光 big-slap

對著鏡頭揮手，打黏土頭耳光的小遊戲。揮得越快、手拉得越開，打得越大力。

## ▶ [點這裡馬上玩](https://yiailin1995-code.github.io/big-slap/)

免費，不用安裝，也不用註冊。電腦和手機都能開，建議打開聲音。

<p align="center"><a href="https://yiailin1995-code.github.io/big-slap/"><img src="docs/preview.jpg" width="360" alt="裝在彈簧上的黏土頭，斜眼看著你"></a></p>
<p align="center"><img src="docs/qr.png" width="180" alt="大耳光的二維碼"><br>用手機掃這裡</p>

## 怎麼玩

| 玩法 | |
|---|---|
| 闖關 | 五個對手，把他們一個個打飛 |
| 三十秒 | 三十秒內打出最高分，打第一下才開始計時 |
| 隨便打 | 沒有時間，也沒有輸贏 |

- **用鏡頭：** 按「開啟鏡頭」，離螢幕一個手臂遠，把手舉到畫面上的手形裡，認到之後就能開始揮。舉哪隻手，就只認哪隻手。揮手前先看看旁邊有沒有人或東西。
- **用滑鼠或手指：** 快速甩過他的臉，越快越大力。

## 打不準的時候

- **房間要夠亮。** 幾乎全黑時會漏接。
- **揮過整張臉。** 停在臉的邊緣就收回，比較容易沒算到。
- **坐在畫面中間，** 手拉開後最好還在畫面裡。
- **第一次開鏡頭要等一下，** 需要下載大約 10 MB 的辨識檔，之後就很快。
- **鏡頭開不了：** 在網址列旁允許鏡頭。如果是在微信之類的 App 裡打開，改用 Safari 或 Chrome。

**隱私：** 鏡頭畫面只在你的裝置上辨識，不會上傳，也不會儲存。

## 給開發者

需要 [Node.js](https://nodejs.org/) 24。

```bash
npm install
npm run dev
```

打開 http://localhost:5201 。`npm test` 會用模擬玩家和模擬鏡頭測漏接和多算，`npm run build` 打包到 `dist/`。推到 `main` 後會自動測試並發布到 GitHub Pages。

| 檔案 | 內容 |
|---|---|
| `src/swing.js` | 從手的位置判斷有沒有打到、打哪一邊、多大力 |
| `src/motion.js` | 兩張畫面之間哪裡在動，手太快認不出來時靠它 |
| `src/reader.worker.js` | 手部辨識 |
| `src/face.js`、`src/foes.js` | 黏土頭，和五個對手的長相與台詞 |
| `src/game.js` | 三種玩法的規則 |
| `test/player.js` | 模擬玩家 |

## 來源

- **3D 手**：[WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles)（MIT）
- **手部辨識**：[MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)
