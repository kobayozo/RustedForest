# RustedForest

**剣と盾を手に、錆びた草原と城塞を切り開く — ブラウザで動くソウルライク風アクション RPG**

[![Play](https://img.shields.io/badge/play-npm%20run%20dev-brightgreen)](#すぐ遊ぶ)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Stack](https://img.shields.io/badge/Three.js-Vite-black)](#技術スタック)

<p align="center">
  <img src="docs/screenshots/03-dragon.png" alt="ドラゴンとの対峙" width="100%" />
</p>

<p align="center"><em>城塞に巣くうドラゴンと、騎士の一騎打ち</em></p>

---

## こんなゲームです

RustedForest は、**インストール不要のブラウザ**で遊べる三人称アクション RPG のプロトタイプです。  
探索・ロックオン・コンボ・ガード・回避・回復瓶——ソウルライク寄りの手触りを、軽量な Web 技術でまとめています。

| | |
|:---:|:---:|
| <img src="docs/screenshots/01-explore.png" alt="草原の探索" width="480" /> | <img src="docs/screenshots/04-combat.png" alt="ボス戦闘" width="480" /> |
| 動物たちが棲む草原を歩く | 巨大ボスとの緊張感ある戦闘 |

<p align="center">
  <img src="docs/screenshots/02-castle.png" alt="城塞の風景" width="85%" />
</p>
<p align="center"><em>城壁の向こうに待つ戦い</em></p>

### ハイライト

- **剣と盾の戦闘** — 軽攻撃コンボ / 重攻撃 / キック / ガード / ロール回避
- **ロックオン** とエルデンリング風の HP・スタミナ UI
- **多彩な敵** — 野盗、儀式の魔女、野生動物、そして城のドラゴン
- **探索 BGM** は壮大な曲からランダム選曲。戦闘曲へシームレスに切替
- **ゲームパッド対応**（キーボード／マウスでも可）

---

## すぐ遊ぶ

前提: **Node.js 18+**（推奨 20+）

```bash
git clone https://github.com/kobayozo/RustedForest.git
cd RustedForest
npm install
npm run dev
```

ターミナルに表示された URL（通常は http://127.0.0.1:5173/ ）をブラウザで開いてください。  
**最初のクリックまたはキー入力で音声が有効**になります。

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバーでプレイ |
| `npm run build` | 本番用ビルド（`dist/`） |
| `npm run preview` | ビルド結果の確認 |

---

## 操作

### キーボード / マウス

| 操作 | キー |
|---|---|
| 移動 | `W` `A` `S` `D` |
| 視点 | マウス（クリックでポインターロック） |
| 軽攻撃 | 左クリック |
| 重攻撃 | 右クリック |
| ロール / ダッシュ | `Space`（短押しロール・長押しダッシュ） |
| 盾構え | `Q` |
| キック | `E` |
| ロックオン | `F` |
| 聖杯瓶（回復） | `C` または `1` |
| かがり火で休息 | `T`（かがり火付近） |

### ゲームパッド（Xbox 系）

| 操作 | ボタン |
|---|---|
| 移動 / 視点 | 左 / 右スティック |
| 軽攻撃 | RB |
| 重攻撃 | RT |
| ロール / ダッシュ | B |
| 盾 | LB |
| キック | LT |
| ロックオン | R3 |
| 聖杯瓶 | Y |
| 休息 | A |

---

## ワールドの中身

- **プレイヤー** — 剣盾の騎士。3 段コンボ、重攻撃、スタミナ管理、聖杯瓶
- **敵** — 野盗 / 魔女（遠距離魔法）/ 野生動物 / ドラゴン（ボス）
- **サウンド** — 探索は複数曲ランダム、通常戦闘とボスキャラで BGM 分岐

詳細なアセット表記は [`CREDITS.md`](./CREDITS.md) を参照してください。

---

## トラブルシューティング

- **画面が黒い / 読み込みが長い** — 初回はモデル読み込みに時間がかかります
- **音が鳴らない** — ページをクリックするかキーを押してください（ブラウザ制限）
- **ポートが使われている** — 既存の Vite を止めてから `npm run dev` し直してください

---

## ライセンス・技術

- コード: [MIT License](./LICENSE)
- モデル・音源: 第三者ライセンス（多くは CC0 / CC-BY）→ [`CREDITS.md`](./CREDITS.md)
- スタック: [Three.js](https://threejs.org/) + [Vite](https://vitejs.dev/)

---

<p align="center">
  <strong>クローンして、まずは城のドラゴンまで辿り着いてみてください。</strong><br/>
  <code>npm install && npm run dev</code>
</p>
