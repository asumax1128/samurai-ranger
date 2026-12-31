'use strict';
// サムライレンジャー 段階12：敵の攻撃を「予備動作 → 攻撃 → 隙」の3段に統一

// ===== 調整用パラメータ（単位：px, フレーム, px/フレーム） =====
const VIEW_W = 960, VIEW_H = 540, TILE = 48, STEP_MS = 1000 / 60;

// 敵の攻撃の3段構え（ミリ秒）。すべてのボスの攻撃がこの値を使う。1つだけ変えたいときは、各ボスの設定の windup / recover を直す
const WINDUP_MS = 600;           // 予備動作。攻撃ごとに専用のポーズ・光・音がつく
const STRIKE_MS = 167;           // 攻撃。近接は判定が出ている時間、飛び道具は撃つポーズの時間
const RECOVER_MS = 800;          // 攻撃後の隙。動かず、次の攻撃もしない
const msToFrames = ms => Math.round(ms / STEP_MS);
const WINDUP = msToFrames(WINDUP_MS), STRIKE = msToFrames(STRIKE_MS), RECOVER = msToFrames(RECOVER_MS);

const PHYS = {
  gravity: 0.6,
  maxFall: 14,
  moveSpeed: 3.2,
  jumpVel: -12.5,
  jumpCut: 0.5,          // 上昇中にボタンを離したときの速度倍率
  coyote: 6,             // 足場を離れた後もジャンプできる猶予
  jumpBuffer: 6,         // ジャンプ先行入力
  dashSpeed: 7.2,
  dashTime: 12,
  dashCooldown: 20,      // ダッシュ終了時から数える
  dashBuffer: 6,
};
const ATTACK = {
  time: 14,
  activeFrom: 2, activeTo: 10,   // 判定が出るフレーム（0始まり、両端含む）
  reach: 54, height: 48,
  lunge: [10, 14, 22],           // 地上コンボ各段の前進距離
  lungeTime: 6,
  comboWindow: 12,               // 攻撃終了後、次の段へつながる猶予
  buffer: 14,                    // 斬撃の先行入力
  damage: 1,
};
const WAVE = { speed: 6, reach: 120, w: 34, h: 40 };   // 斬撃波。reach は発射位置からの最大飛距離、ダメージは斬撃と同じ
const DIVE = {                   // ↓突き
  speed: 16, w: 30, h: 36,       // 落下速度と、足元の下に出る剣先の判定
  bounce: -6.5,                  // 敵に当たったときの跳ね返り
  land: 14, recover: 8,          // 着地ポーズ（衝撃判定が出る）→ 硬直
  shockW: 76, shockH: 28,
};
const RISE = { vel: -11, moveSpeed: 1.6, w: 64, h: 70, above: 36 };   // ↑斬り。above: 頭上に出る判定の高さ
const CHARGE = {                 // チャージ。攻撃ボタンの長押しで溜め、満タンで離すと衝撃波
  time: 120,                     // 満タンになるまで
  showFrom: 16,                  // ふつうの斬撃では光らないよう、少し待ってから溜めの演出を出す
  beat: 13,                      // 溜め音の間隔
  speed: 13, w: 64, h: 96, damage: 2,
  heal: 1,                       // 衝撃波で敵を1体倒すごとの回復
  pose: 14,                      // 発射後に振り抜いた絵を見せる時間（表示だけ）
};
const ICE = {                    // 氷の床。地上の歩きだけに効く（空中・ダッシュ・斬撃・技は従来どおり）
  accel: 0.12,                   // 入力した向きへ近づく速さ
  slide: 0.045,                  // 入力を離したときの減速。3.2px/フレームから約2.4タイル滑る
};
const HURT = { maxHp: 10, invuln: 60, stun: 18, knockX: 4.5, knockY: -6, pitDamage: 2 };
const ENEMY = { hp: 3, speed: 1.2, damage: 1, stun: 18, knock: 1.5, w: 36, h: 38 };
const FLYER = {
  hp: 2, w: 40, h: 40,
  range: 60, speed: 1.2,         // 配置点から左右60px（往復の幅120px）
  bob: 10, bobPeriod: 120,       // 上下のゆれ幅と周期
};
const DOWN = { fall: 20, lie: 40 };   // ゲームオーバー演出：倒れ込み → 倒れた状態
const BOSS = {
  name: 'リサイクルマン',
  hp: 20, w: 84, h: 126, speed: 0.7, damage: 1,
  climbTime: 12,                 // 1マスの段差を登るのにかかる時間
  startRange: 360,               // この横距離（中心どうし）まで近づくと戦闘開始
  intro: 90,                     // 登場カットイン
  restMin: 40, restMax: 80,      // 技と技の間に歩く時間
  claw: { range: 140, windup: WINDUP, active: STRIKE, recover: RECOVER, w: 100, h: 90, top: 18 },   // top: 体の上端からの位置
  fire: { min: 160, max: 380, windup: WINDUP, active: STRIKE, recover: RECOVER, size: 26, speed: 3.2, reach: 420, height: 44 },   // height: 足元から弾の中心まで
  heal: { at: 10, cast: 70, amount: 6 },
  death: 60,
};

const NINJA = {                  // ボス2
  name: 'フリーズ忍者',
  hp: 16, w: 40, h: 120, damage: 1,
  scale: 0.25,
  ceiling: TILE,                 // 天井の下面のy
  clingFoot: 100,                // 壁に張り付いたとき、絵の足元が床から何px上か
  leap: 34, wallJump: 34, cling: 90, kick: 52,   // 各動作の時間
  shot: { windup: WINDUP, active: STRIKE, recover: RECOVER, speed: 3, spread: 0.7, size: 16, throwSpeed: 3.8 },   // spread: 斜め下の角度（ラジアン）
  drop: { windup: WINDUP, speed: 26, recover: RECOVER },   // speed: 天井から床まで0.2秒
  ground: 270, ready: 16,        // 地上フェイズの長さ（攻撃2回ぶん）と、壁へ跳ぶ前のしゃがみ
  skate: { speed: 3.4, accel: 0.25, time: 46 },
  throwing: { windup: WINDUP, active: STRIKE, recover: RECOVER },
  claw: { range: 95, windup: WINDUP, active: 12, recover: RECOVER, w: 66, h: 100, top: 12 },
  death: 110, downAt: 36,        // 倒れ込みのコマに変わる時間
};
const JUMAN = {                  // ボス3。いつでも攻撃が当たる
  name: 'ジューマン',
  hp: 20, w: 44, h: 120, damage: 1,
  scale: 0.25,
  startRange: 520,               // 中央の水場を渡らなくても戦いが始まる距離
  keep: [150, 270],              // プレイヤーとの距離。この間でそのつど決める
  heights: [6, 60, 140],         // 浮く高さ（床から足まで）。この中を上下に動く
  maxHeight: 190,
  hover: { min: 70, max: 120, change: 42, speed: 3, rise: 5 },   // change: 高さを変える間隔
  ring: { windup: WINDUP, recover: RECOVER, gap: 26, speed: 4.2, w: 24, h: 52, from: 60 },   // from: 足元から輪の中心まで
  slash: { range: 95, windup: WINDUP, active: STRIKE, recover: RECOVER, w: 70, h: 110, wait: 50 },   // wait: 次に斬るまでの間
  retreat: { time: 46, speed: 7, distance: 310 },
  death: 120, downAt: 24,
};
const ROOM = {                   // ボス部屋（最終スクリーン）。左右とも画面の端が壁
  col: 100,                      // 部屋の左端の列。ステージはこの手前まで（ステージごとに loadTerrain が決める）
  startX: 82,                    // 開始位置。部屋の左端からの距離
};

const TOWN = {                   // 街。座標は画面と同じ（スクロールなし）
  floor: 500, startX: 100, exitX: 32,
  masterX: 600, talkRange: 90,   // 師匠の位置と、話しかけられる距離（中心どうし）
  learnTime: 120,                // 「おぼえた！」の表示時間
  talkBox: 132, panTime: 10,     // 会話枠の高さ。会話中はこのぶん街を上へずらし、二人が枠に隠れないようにする
};
const CLEAR_TIME = 180;          // クリア表示から自動でステージ選択へ戻るまで

// ===== セーブ =====
const SAVE_KEY = 'samuraiRangerSaveV1';
const SAVE_FLAGS = ['dive', 'rise', 'stageClear', 'bossClear', 'stage2Clear', 'boss2Clear', 'freeze', 'charge', 'stage3Clear', 'boss3Clear', 'doubleJump'];
const save = {};
function loadSave() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { /* 保存できない環境、または壊れたデータ */ }
  for (const f of SAVE_FLAGS) save[f] = data?.[f] === true;
}
function writeSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* 保存できなくても遊べる */ }
}
function setFlag(name) { save[name] = true; writeSave(); }
function eraseSave() {
  for (const f of SAVE_FLAGS) save[f] = false;
  writeSave();
}
loadSave();

// ===== ステージ =====
// # = 足場  P = 開始位置  E = 歩行ザコ  F = 飛行ドローン  B = ボス  G = ゴール
// 1画面 = 20列 × 12行。横に6画面つなげて全長120列にする。
const SCREENS = [
  [ // 1: 平地と段差
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '...............###..',
    '...P......##...###..',
    '####################',
    '####################',
  ],
  [ // 2: 小さい穴、最初の敵、浮き足場
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '.............####...',
    '...F................',
    '.........###........',
    '...............E....',
    '###..###############',
    '###..###############',
  ],
  [ // 3: 階段状の高台
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '...........E........',
    '........######......',
    '....##########......',
    '##############...###',
    '##############...###',
  ],
  [ // 4: 空中ダッシュが必要な広い穴
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '.........F..........',
    '....................',
    '....................',
    '...E.........E..##..',
    '########....########',
    '########....########',
  ],
  [ // 5: 飛び石、ゴールの鳥居
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '.........F..........',
    '....................',
    '...........###......',
    '......###........G..',
    '####............####',
    '####............####',
  ],
  [ // 6: ボス部屋。ステージ1からは入れない
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....##.......B......',
    '####################',
    '####################',
  ],
];
// ステージ2（氷）。3つの区間とボス部屋2を、横に7画面つなげて全長140列にする。穴も柱も3タイルまで
const SCREENS2 = [
  [ // 1: 区間1：低い台、高い台、浮き足場3枚
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '...................#',
    '................##..',
    '...........###......',
    '...P....######......',
    '####################',
    '####################',
  ],
  [ // 2: 区間1の終わり：穴
    '....................',
    '....................',
    '....................',
    '....................',
    'F...................',
    '....................',
    '##..................',
    '...##...............',
    '...................#',
    'E..............E....',
    '########..##########',
    '########..##########',
  ],
  [ // 3: 区間2：浮き足場、穴、ドローンと足場、柱（2段・3段）
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '..........F.........',
    '..................##',
    '##.......###..##..##',
    '..............##..##',
    '###...##############',
    '###...##############',
  ],
  [ // 4: 区間2の終わり：穴
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '.......F............',
    '....................',
    '....................',
    '....E............E..',
    '##########..########',
    '##########..########',
  ],
  [ // 5: 区間3：柱（3段。手前に1段の足がかり）、穴、細い柱、階段状の足場
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '...##..#..........##',
    '...##..#.......##...',
    '..###..#....E.......',
    '#####..#############',
    '#####..#############',
  ],
  [ // 6: 区間3の終わり：穴、柱3本、ゴールの鳥居
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '........F...........',
    '.##.................',
    '...........##.......',
    '.........#.##.......',
    '.......#.#.##..E.G..',
    '###...##############',
    '###...##############',
  ],
  [ // 7: ボス部屋2（天井は氷）
    '####################',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '.............B......',
    '####################',
    '####################',
  ],
];
// ステージ3（水）。3つの区間とボス部屋3。福山の設計図の並びどおり。区間ごとに長さが違う
// ~ = 水場  = 浮き足場  I = 柱（当たり判定は # と同じ）  K = 2段ジャンプの奥義書
const SCREENS3 = [
  [ // 区間1：柱と足場、穴、足場3枚、水場、穴、柱3本
    '......................................................',
    '......................................................',
    '......................................................',
    '......................................................',
    '......................................................',
    '.........F...................==.......................',
    '..............F....==....==.....==.==........==.......',
    '............==..II.........................I..........',
    '......==.I......II....==................==.I....II.I..',
    '...P.....I......II..E...E..................I....II.I..',
    '##############..###########~~~~~~~~~~~##..############',
    '##############..###########~~~~~~~~~~~##..############',
  ],
  [ // 区間2：柱3本、大きい水場、その奥の隠し部屋（上は柱2本）、足場のない水場、穴、柱
    '........................................................',
    '........................................................',
    '........................................................',
    '................F.......................................',
    '..............................F.......II................',
    '....F.............................I...II..F.............',
    '............==.==.==..............I...II................',
    '.........I................##############.......==.......',
    '......I..I............==...............#.............I..',
    '...I..I..I...........................K.#.......E.....I..',
    '##########~~~~~~~~~~~~~~~~~~~~~~~~~~####~~~~~#####..####',
    '##########~~~~~~~~~~~~~~~~~~~~~~~~~~####~~~~~#####..####',
  ],
  [ // 区間3：穴、柱2本（奥に1段低い足がかり）、長い足場、水場、柱3本、ゴールの鳥居
    '......................................................',
    '......................................................',
    '......................................................',
    '......................................................',
    '.....................F................................',
    '...................................F..................',
    '......F..........====..==.....................==......',
    '...............I.....................==....I.....=....',
    '...==....==.I..II...............I.......I..I..........',
    '............I..II..E............I..E....I..I..E....G..',
    '######..###############~~~~~~~########################',
    '######..###############~~~~~~~########################',
  ],
  [ // ボス部屋3：両端が地面、中央が水場
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '...............B....',
    '######~~~~~~~~######',
    '######~~~~~~~~######',
  ],
];
const joinScreens = list => list[0].map((_, r) => list.map(s => s[r]).join(''));
const STAGE1 = joinScreens(SCREENS), STAGE2 = joinScreens(SCREENS2), STAGE3 = joinScreens(SCREENS3);
let STAGE = STAGE1, COLS = STAGE[0].length;   // いま使っている地形。loadTerrain で切り替える
const ROWS = STAGE.length, STAGE_H = ROWS * TILE;
const isStage = () => area.startsWith('stage');
const isBossRoom = () => area.startsWith('boss');
const isIce = () => area === 'stage2' || area === 'boss2';
const isWater = () => area === 'stage3' || area === 'boss3';
function loadTerrain() {
  STAGE = isIce() ? STAGE2 : isWater() ? STAGE3 : STAGE1;
  COLS = STAGE[0].length;
  ROOM.col = COLS - 20;            // どのステージも、最後の1画面がボス部屋
}
const CAM_Y = STAGE_H - VIEW_H;   // 縦は下端合わせで固定
const HINTS = [
  { x: 7 * TILE, y: 330, text: 'ジャンプは長押しで高く' },
  { x: 65.5 * TILE, y: 330, text: 'ジャンプ中にダッシュで飛び越える →' },
];

const isTile = (c, r) => r >= 0 && r < ROWS && '#=I'.includes(STAGE[r][c] ?? '.');
const isPool = (c, r) => r >= 0 && r < ROWS && STAGE[r][c] === '~';
const WATER_Y = 10 * TILE;         // 水面の高さ（地面と同じ）
const frozen = new Map();          // 凍った水場の列 -> 凍って見え始める時刻。ステージに入るたびに元に戻る
// 列 c を含む、つながった水場全体を凍らせる。見た目は c から左右へ広がる
function freezePool(c) {
  let a = c, b = c;
  while (isPool(a - 1, 10)) a--;
  while (isPool(b + 1, 10)) b++;
  for (let i = a; i <= b; i++) frozen.set(i, waterTime + Math.abs(i - c) * 2);
  sfx('freeze');
}
function isSolid(c, r) {
  if (c < 0 || c >= COLS) return true;    // 左右の端は壁
  if (isStage() ? c >= ROOM.col : isBossRoom() && c < ROOM.col) return true;   // ステージとボス部屋の境目も壁
  if (r < 0 || r >= ROWS) return false;   // 上は開放、下は落下
  return isTile(c, r) || (frozen.has(c) && isPool(c, r));
}
const toTile = v => Math.floor(v / TILE);
const EPS = 0.001;

// 軸ごとに移動して地形に押し戻す。壁に当たったら true
function moveX(o, dx) {
  o.x += dx;
  if (!dx) return false;
  if (area === 'town') {                  // 右端は壁。左端はステージ選択への出口
    if (o.x + o.w <= VIEW_W) return false;
    o.x = VIEW_W - o.w;
    return true;
  }
  const c = toTile(dx > 0 ? o.x + o.w - EPS : o.x);
  for (let r = toTile(o.y); r <= toTile(o.y + o.h - EPS); r++) {
    if (isSolid(c, r)) {
      o.x = dx > 0 ? c * TILE - o.w : (c + 1) * TILE;
      return true;
    }
  }
  return false;
}
function moveY(o, dy) {
  o.y += dy;
  o.onGround = false;
  if (area === 'town') {
    if (o.y + o.h >= TOWN.floor) { o.y = TOWN.floor - o.h; o.vy = 0; o.onGround = true; }
    return;
  }
  const r = toTile(dy > 0 ? o.y + o.h - EPS : o.y);
  if (dy > 0 && o === player && save.freeze && isWater()) {       // 氷の技：水面に着いた瞬間に凍らせる
    for (let c = toTile(o.x); c <= toTile(o.x + o.w - EPS); c++) if (isPool(c, r) && !frozen.has(c)) freezePool(c);
  }
  for (let c = toTile(o.x); c <= toTile(o.x + o.w - EPS); c++) {
    if (isSolid(c, r)) {
      if (dy > 0) { o.y = r * TILE - o.h; o.onGround = true; }
      else o.y = (r + 1) * TILE;
      o.vy = 0;
      return;
    }
  }
}
function applyGravity(o) {
  o.vy = Math.min(o.vy + PHYS.gravity, PHYS.maxFall);
  moveY(o, o.vy);
}
const overlap = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// ===== 素材 =====
const SPRITE_SCALE = 0.4;
// 寸法は SPRITES.md（第1バッチ）と SPRITES2.md（第2）、SPRITES3.md・SPRITES4.md（ボス）を参照
// feet:  各コマの足元中央のx（セル内、実測値）。当たり判定の中央に合わせて体の横ぶれを防ぐ
// base:  当たり判定の底辺（enemyFly だけは中心）に合わせるセル内のy
// faces: 原画の向き。1=右向き、-1=左向き
// scale: 表示倍率。省略時は SPRITE_SCALE
const SHEETS = {
  run:    { src: 'assets/hero-run.png',     w: 222, h: 236, base: 228, faces: 1, feet: [92, 109, 114, 92, 114, 111] },
  idle:   { src: 'assets/hero-idle.png',    w: 145, h: 236, base: 228, faces: 1, feet: [73, 73, 73, 73] },
  slash:  { src: 'assets/hero-slash.png',   w: 281, h: 236, base: 228, faces: 1, feet: [147, 106, 95, 132] },
  slashB: { src: 'assets/hero-slash-b.png', w: 213, h: 236, base: 228, faces: 1, feet: [104, 83, 105, 107] },
  jump:   { src: 'assets/hero-jump.png',    w: 182, h: 236, base: 228, faces: 1, feet: [95, 70, 95] },
  hurt:   { src: 'assets/hero-hurt.png',    w: 264, h: 236, base: 228, faces: 1, feet: [150, 132, 132] },
  dash:   { src: 'assets/hero-dash.png',    w: 237, h: 206, base: 198, faces: 1, feet: [147, 146] },
  skills: { src: 'assets/hero-skills.png',  w: 192, h: 224, base: 216, faces: 1, feet: [96, 96, 96], scale: 0.43 },   // ↓突き、着地、↑斬り
  master: { src: 'assets/npc-master.png',   w: 142, h: 224, base: 216, faces: -1, feet: [70, 71, 70] },               // 腕組み、教える、うなずく
  enemyWalk: { src: 'assets/enemy-walk.png', w: 179, h: 191, base: 183, faces: 1, feet: [80, 92, 80, 91] },
  enemyFly:  { src: 'assets/enemy-fly.png',  w: 174, h: 166, base: 83, faces: -1, feet: [90, 91] },
  boss:   { src: 'assets/boss-recycle.png', w: 333, h: 368, base: 360, faces: -1, feet: [168, 182, 195] },
  bossMove:   { src: 'assets/boss-recycle-move.png',   w: 332, h: 368, base: 360, faces: -1, feet: [202, 170, 170, 156] },
  bossAttack: { src: 'assets/boss-recycle-attack.png', w: 380, h: 383, base: 375, faces: -1, feet: [188, 190, 190, 189] },
};
// crop: 画像の周囲にある灰色の余白を除いた範囲 [x, y, 幅, 高さ]
const TILES = {
  metal: { src: 'assets/tiles/tile-r1c2.png', crop: [10, 15, 215, 216] },
  grass: { src: 'assets/tiles/tile-r3c1.png', crop: [16, 64, 213, 158] },
};
const ICE_TILES = {
  block: { src: 'assets/ice-block.png', crop: [6, 6, 204, 205] },
  platform: { src: 'assets/ice-platform.png', crop: [6, 7, 259, 79] },   // 横に並んだ足場1枚ぶんに引き伸ばす
  pillar: { src: 'assets/ice-pillar.png', crop: [6, 6, 152, 369] },      // 1列で3段の柱
  icicle: { src: 'assets/ice-icicle.png', crop: [6, 6, 174, 271] },
};
const WATER_TILES = {
  block: { src: 'assets/water-block.png', crop: [0, 240, 1024, 548] },      // 4列×2段ぶん
  pillar: { src: 'assets/water-pillar.png', crop: [85, 0, 587, 1344] },
  platform: { src: 'assets/water-platform.png', crop: [83, 190, 1178, 485] },
  surface: { src: 'assets/water-surface.png', crop: [0, 161, 2048, 351] },
};
// ジューマン。全コマ右向きで、足元は foot（画像の上端から足の先まで）
const jumanPose = (name, foot) => ({ src: `assets/jm2-${name}.png`, foot });
const JUMAN_POSES = {
  idle: jumanPose('idle', 600), hover: jumanPose('hover', 594), aim: jumanPose('aim', 582), fire: jumanPose('fire', 580),
  slash: jumanPose('slash', 584), jump: jumanPose('jump', 580), hurt: jumanPose('hurt', 553), down: jumanPose('down', 507),
};
// フリーズ忍者。台帳のとおりの基準点（foot=下端中央、mid=中央、top=上端中央、wall=右辺中央）。全コマ左向き
// pad: 基準の辺にある透明な余白。床や天井から浮かないように詰める
const ninjaPose = (name, anchor, pad = 0) => ({ src: `assets/fn-${name}.png`, anchor, pad });
const NINJA_POSES = {
  idle: ninjaPose('idle', 'foot'), claw: ninjaPose('claw', 'foot'), hurt: ninjaPose('hurt', 'foot'),
  skate1: ninjaPose('skate1', 'foot'), skate2: ninjaPose('skate2', 'foot'),
  skate3: ninjaPose('skate3', 'foot'), skate4: ninjaPose('skate4', 'foot'),
  crouch: ninjaPose('crouch', 'foot'), jump: ninjaPose('jump', 'foot'), fall: ninjaPose('fall', 'foot'),
  throw1: ninjaPose('throw1', 'foot'), throw2: ninjaPose('throw2', 'foot'),
  down1: ninjaPose('down1', 'foot'), down2: ninjaPose('down2', 'foot'),
  dive: ninjaPose('dive', 'mid'), aircurl: ninjaPose('aircurl', 'mid'), wallkick: ninjaPose('wallkick', 'mid'), drop: ninjaPose('drop', 'mid'),
  ceiling: ninjaPose('ceiling', 'top'), wallcling: ninjaPose('wallcling', 'wall'),
};
const PORTRAIT = { src: 'assets/boss-recycle-portrait.png' };
const BG = { src: 'assets/stage-bg3.jpg', parallax: 0.3 };
const ICE_BG = { src: 'assets/ice-bg.jpg' };
const WATER_BG = { src: 'assets/water-bg.jpg' };
const TOWN_BG = { src: 'assets/town-bg.jpg' };
const ANIM = {
  idleFps: 4, runFps: 9, walkFps: 6, flyFps: 10,
  slashStarts: [0, 4, 7, 11],
  dashHold: 6,                   // ダッシュ1コマの表示フレーム数
  landTime: 6,                   // 着地コマの表示フレーム数
  bossStepHold: 8,               // ボスの歩行1コマの表示フレーム数
  bossHurtTime: 8,               // ボスのダメージポーズの表示フレーム数
};
const dashFrame = elapsed => Math.floor(elapsed / ANIM.dashHold) % SHEETS.dash.feet.length;

function loadImage(asset) {
  return new Promise((resolve, reject) => {
    asset.img = new Image();
    asset.img.onload = resolve;
    asset.img.onerror = () => reject(new Error(asset.src));
    asset.img.src = asset.src;
  });
}

// ===== 入力 =====
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  KeyZ: 'jump', KeyK: 'jump', KeyX: 'attack', KeyJ: 'attack',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  KeyC: 'dash', KeyL: 'dash', Enter: 'pause', KeyR: 'retry',
  Escape: 'cancel',              // ボタン設定画面だけで使う
};
// パッドの割り当て。FIXED は変更できない。残りの4つは「ボタン設定」画面で変えられる（null = なし）
// 初期値は HORI製 Switch用パッドの報告順（A=0、B=1、Y=3、R=5）。special（必殺技）は予約だけで、まだどこからも使わない
const PAD_FIXED = { 9: 'pause', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const PAD_DEFAULT = { jump: 1, attack: 3, dash: 5, special: 0 };
const PAD_LABELS = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 5: 'R', 9: 'Start' };   // 印刷されているボタン名
const PAD_KEY = 'samuraiRangerPadV1';
let padButtons;                   // アクション -> ボタン番号
let PADMAP;                       // ボタン番号 -> アクション
let padRemapped = false;          // 割り当てが変わった直後。押したままのボタンを「押した瞬間」と数えない

function setPadButtons(buttons) {
  padButtons = buttons;
  PADMAP = { ...PAD_FIXED };
  for (const a in buttons) if (buttons[a] !== null) PADMAP[buttons[a]] = a;
  padRemapped = true;
}
function loadPadButtons() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(PAD_KEY)); } catch { /* 保存できない環境、または壊れたデータ */ }
  const buttons = {};
  for (const a in PAD_DEFAULT) buttons[a] = data?.[a];
  const used = Object.values(buttons).filter(n => n !== null);
  const valid = used.every(n => Number.isInteger(n) && n >= 0 && n < 100 && !(n in PAD_FIXED)) && new Set(used).size === used.length;
  setPadButtons(valid ? buttons : { ...PAD_DEFAULT });
}
function savePadButtons() {
  try { localStorage.setItem(PAD_KEY, JSON.stringify(padButtons)); } catch { /* 保存できなくても遊べる */ }
}
loadPadButtons();
const buttonLabel = n => n === null ? 'なし' : PAD_LABELS[n] ?? `ボタン${n}`;
// 「Enter ／ Z ／ B」のように、いまの決定ボタンを並べる。ジャンプが「なし」なら Start だけ
const confirmKeys = (...keys) => [...keys, ...(padButtons.jump === null ? ['Start'] : [buttonLabel(padButtons.jump)])]
  .filter((k, i, all) => all.indexOf(k) === i).join(' ／ ');
const STICK_DEADZONE = 0.35, STICK_DEADZONE_Y = 0.6;

const keysDown = new Set();       // 押下中の KeyboardEvent.code
let padHeld = new Set();          // 押下中のアクション（全パッド合算）
let pressed = new Set();          // 次のステップで消費する「押した瞬間」
const pads = new Map();           // index -> { id, standard, held, raw }。raw は押されている番号
let padName = null;               // 表示用。未接続なら null
let padStandard = true;

// 決定：Enter ／ Z ／ パッドの Start とジャンプのボタン
const confirmed = () => pressed.has('jump') || pressed.has('pause');
const held = a => padHeld.has(a) || [...keysDown].some(code => KEYMAP[code] === a);

addEventListener('keydown', e => {
  unlockAudio();
  if (e.ctrlKey || e.metaKey || e.altKey) return;   // Ctrl+R などは邪魔しない
  const action = KEYMAP[e.code];
  if (!action) return;
  e.preventDefault();
  if (e.repeat) return;
  keysDown.add(e.code);
  pressed.add(action);
  if (e.code === 'KeyX') pressed.add('erase');     // データ初期化はキーボードだけ
});
addEventListener('keyup', e => keysDown.delete(e.code));
addEventListener('pointerdown', unlockAudio);
addEventListener('click', unlockAudio);
addEventListener('blur', () => {
  keysDown.clear();
  if (scene === 'play') pauseGame();
});

// 毎フレーム呼ぶ。接続・切断もここで検出する
function pollGamepads() {
  let list = [];
  try { list = navigator.getGamepads ? [...navigator.getGamepads()] : []; } catch { /* 権限なし */ }
  const live = list.filter(p => p && p.connected);
  for (const index of pads.keys()) {
    if (!live.some(p => p.index === index)) pads.delete(index);
  }
  if (capture) captureButton(live);
  padHeld = new Set();
  let active = null;
  for (const p of live) {
    const now = new Set();
    for (const i in PADMAP) if (p.buttons[i] && p.buttons[i].pressed) now.add(PADMAP[i]);
    if (p.axes[0] < -STICK_DEADZONE) now.add('left');
    if (p.axes[0] > STICK_DEADZONE) now.add('right');
    if (p.axes[1] < -STICK_DEADZONE_Y) now.add('up');
    if (p.axes[1] > STICK_DEADZONE_Y) now.add('down');
    const prev = pads.get(p.index);
    // 認識のために押された最初のボタンは「押した瞬間」として扱わない
    if (prev && prev.id === p.id && !padRemapped) {
      for (const a of now) if (!prev.held.has(a)) { pressed.add(a); active = p; }
    } else if (!prev || prev.id !== p.id) active = p;
    pads.set(p.index, { id: p.id, standard: p.mapping === 'standard', held: now, raw: rawButtons(p) });
    now.forEach(a => padHeld.add(a));
  }
  padRemapped = false;
  // 名前は最後に操作されたパッドを優先する
  if (active) {
    unlockAudio();
    showPad(active.id, active.mapping === 'standard');
  } else if (!pads.size) showPad(null, true);
  else if (![...pads.values()].some(p => p.id === padName)) {
    const p = pads.values().next().value;
    showPad(p.id, p.standard);
  }
}
const rawButtons = p => new Set([...p.buttons.keys()].filter(i => p.buttons[i].pressed));
function showPad(name, standard) { padName = name; padStandard = standard; }

// ===== 効果音（Web Audio 簡易合成） =====
let audio = null;
function unlockAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!audio) audio = new AC();
  if (audio.state !== 'running') audio.resume().catch(() => {});
}
function envelope(vol, dur, delay = 0) {
  const g = audio.createGain(), t = audio.currentTime + delay;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  g.connect(audio.destination);
  return g;
}
function tone(type, from, to, dur, vol, delay = 0) {
  const o = audio.createOscillator(), t = audio.currentTime + delay;
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  o.connect(envelope(vol, dur, delay));
  o.start(t);
  o.stop(t + dur);
}
// フィルターを通したノイズ。from から to へ周波数を動かす
function noise(filter, from, to, dur, vol) {
  const len = Math.ceil(audio.sampleRate * dur), t = audio.currentTime;
  const buf = audio.createBuffer(1, len, audio.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = audio.createBufferSource(), f = audio.createBiquadFilter();
  src.buffer = buf;
  f.type = filter;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  src.connect(f);
  f.connect(envelope(vol, dur));
  src.start();
}
const SFX = {
  jump: () => tone('square', 260, 560, 0.12, 0.07),
  slash: () => noise('bandpass', 5200, 900, 0.12, 0.35),
  hit: () => tone('square', 340, 110, 0.07, 0.12),
  hurt: () => tone('sawtooth', 130, 85, 0.15, 0.2),
  kill: () => { noise('lowpass', 2400, 200, 0.28, 0.3); tone('triangle', 300, 50, 0.28, 0.18); },
  quake: () => { noise('lowpass', 900, 90, 0.25, 0.4); tone('triangle', 140, 45, 0.2, 0.25); },
  learn: () => [523, 659, 784, 1047].forEach((f, i) => tone('square', f, f, i < 3 ? 0.14 : 0.7, 0.09, i * 0.13)),
  guard: () => { tone('square', 1900, 1300, 0.09, 0.08); tone('triangle', 2700, 2100, 0.16, 0.12); },
  shard: () => { noise('highpass', 3500, 6500, 0.14, 0.14); tone('triangle', 1500, 800, 0.12, 0.08); },
  charge: level => tone('triangle', 150 + level * 330, 190 + level * 420, 0.16, 0.05 + level * 0.05),   // level: 0〜1。溜まるほど高く
  chargeFull: () => { tone('square', 880, 880, 0.08, 0.07); tone('square', 1320, 1320, 0.22, 0.07, 0.08); },
  blast: () => { noise('bandpass', 700, 4200, 0.4, 0.45); tone('sawtooth', 520, 70, 0.4, 0.16); tone('triangle', 180, 45, 0.45, 0.3); },
  freeze: () => { noise('highpass', 2500, 7500, 0.3, 0.16); [1319, 1760, 2349].forEach((f, i) => tone('triangle', f, f * 1.02, 0.2, 0.08, i * 0.05)); },
  ring: () => { tone('sine', 420, 760, 0.12, 0.16); tone('sine', 760, 380, 0.2, 0.14, 0.1); tone('square', 210, 190, 0.26, 0.05); },
  blade: () => { noise('highpass', 6500, 1400, 0.16, 0.34); tone('sawtooth', 1700, 500, 0.12, 0.08); },
  fire: () => { noise('lowpass', 1800, 300, 0.25, 0.3); tone('sawtooth', 260, 90, 0.22, 0.1); },
  // 予備音。攻撃ごとに違う音で、終わり（約0.6秒後）が攻撃の瞬間
  cueClaw: () => { tone('sawtooth', 75, 210, 0.55, 0.13); tone('square', 620, 620, 0.06, 0.05, 0.42); },                       // 低いうなり
  cueFire: () => { noise('bandpass', 250, 1700, 0.58, 0.32); tone('triangle', 110, 330, 0.55, 0.12); },                        // 炎が燃え上がる
  cueFan: () => [1047, 1319, 1568].forEach((f, i) => tone('triangle', f, f, 0.16, 0.09, i * 0.16)),                              // 氷の粒が3つ、上がっていく
  cueDrop: () => tone('sine', 1500, 260, 0.58, 0.16),                                                                          // 落ちてくる笛
  cueThrow: () => [0, 0.2, 0.4].forEach(d => tone('square', 1760, 1760, 0.07, 0.05, d)),                                       // 同じ高さの3連打
  cueSwipe: () => { noise('highpass', 2200, 8000, 0.5, 0.16); tone('sawtooth', 900, 1900, 0.5, 0.05); },                       // 爪をとぐ
  cueRing: () => [196, 247, 294, 392].forEach((f, i) => tone('sawtooth', f, f, 0.15, 0.06, i * 0.13)),                           // ラッパの前ぶれ
  cueBlade: () => { tone('triangle', 2600, 2600, 0.5, 0.09); tone('triangle', 3900, 3900, 0.35, 0.05, 0.05); },                // 澄んだ金属音
  bossKill: () => { noise('lowpass', 3000, 70, 1.4, 0.55); tone('triangle', 240, 28, 1.4, 0.35); },
};
function sfx(name, arg) {
  if (audio && audio.state === 'running') SFX[name](arg);
}

// ===== BGM =====
const BGM = {
  volume: 0.45, fade: 0.08,        // fade: 曲を切り替えるときに前の曲を消す秒数
  tracks: {                        // [1回だけ鳴らすイントロ, ループ]。ないほうは null
    title: [null, 'title_loop'],
    stage: ['stage_intro', 'stage_loop'],
    boss: ['boss_intro', 'boss_loop'],
    stage2: [null, 'stage2_loop'],
    win: ['jingle_win', null],     // ボス撃破のジングル。1回だけ、最後まで鳴らす。次の曲は終わるまで待つ
  },
};
const bgmUrl = name => `bgm/${name}.ogg`;
const bgmData = {};                // 曲名 -> AudioBuffer。読めなかった曲は null
let bgmKey = null;                 // 鳴らしている（読み込み待ちを含む）曲
let bgmStop = null;                // 鳴っている曲を止める関数
let jingleOn = false;              // ジングルが鳴っている間は true。曲を切り替えない

async function loadBgm(name) {
  try {
    if (location.protocol === 'file:') throw new Error('file: では fetch できない');
    const res = await fetch(bgmUrl(name));
    if (!res.ok) throw new Error(res.status);
    // 素材と同じ 44100Hz でデコードし、長さを1サンプルも変えない
    const buf = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await res.arrayBuffer());
    if (name.endsWith('_loop')) smoothLoop(buf);
    bgmData[name] = buf;
  } catch { bgmData[name] = null; }
}
// ループの終端10ミリ秒を先頭の値へなめらかに寄せ、継ぎ目の波形の段差（プチッという雑音）をなくす
function smoothLoop(buf) {
  const n = 441;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c), last = d.length - 1, gap = d[0] - d[last];
    for (let k = 0; k < n; k++) d[last - k] += gap * (1 + Math.cos(Math.PI * k / n)) / 2;
  }
}
// いまの場面で鳴らす曲
function wantedBgm() {
  const at = scene === 'pad' ? padReturn : scene;    // 設定画面では、開く前の曲を続ける
  if (['title', 'map', 'gameover'].includes(at) || area === 'town') return 'title';
  if (isStage()) return area === 'stage3' ? 'stage' : area;   // ステージ3は、ステージ1と同じ曲
  return !boss || boss.state === 'dying' ? 'win' : 'boss';
}
function updateBgm() {
  if (!audio || audio.state !== 'running' || jingleOn) return;
  const key = wantedBgm();
  if (key !== bgmKey) {
    if (bgmStop) bgmStop();
    bgmStop = null;
    bgmKey = key;
  }
  const names = BGM.tracks[key];
  if (bgmStop || names.some(n => n && bgmData[n] === undefined)) return;   // 再生中、または読み込み待ち
  bgmStop = names.some(n => n && !bgmData[n]) ? playBgmElement(names) : playBgm(names);
}
// イントロの終わりとループの始まりを同じ時刻に予約し、切れ目をなくす
function playBgm([intro, loop]) {
  const g = audio.createGain(), sources = [];
  g.gain.value = BGM.volume;
  g.connect(audio.destination);
  const start = (name, at, looping) => {
    const src = audio.createBufferSource();
    src.buffer = bgmData[name];
    src.loop = looping;
    src.connect(g);
    src.start(at);
    sources.push(src);
    return at + src.buffer.duration;
  };
  let at = audio.currentTime + 0.05;
  if (intro) at = start(intro, at, false);
  if (!loop) {
    jingleOn = true;
    sources[0].onended = () => { jingleOn = false; };
    return () => {};
  }
  start(loop, at, true);
  return () => {
    const t = audio.currentTime;
    g.gain.setValueAtTime(BGM.volume, t);
    g.gain.linearRampToValueAtTime(0, t + BGM.fade);
    sources.forEach(src => src.stop(t + BGM.fade));
  };
}
// index.html を直接開いたとき用の予備。ブラウザの制限で上の方法が使えず、継ぎ目がわずかに空く
function playBgmElement(names) {
  const loop = names[1];
  const list = names.filter(Boolean).map(name => {
    const el = new Audio(bgmUrl(name));
    el.volume = BGM.volume;
    return el;
  });
  let stopped = false;
  const play = i => { if (!stopped) list[i].play().catch(() => { if (!loop) jingleOn = false; }); };
  list.at(-1).loop = !!loop;
  if (list.length > 1) list[0].onended = () => play(1);
  if (!loop) {
    jingleOn = true;
    list[0].onended = () => { jingleOn = false; };
  }
  play(0);
  if (!loop) return () => {};
  return () => { stopped = true; list.forEach(el => el.pause()); };
}

// ===== ゲーム状態 =====
let scene = 'title';              // title / pad（ボタン設定） / map / play / pause / down（倒れる演出） / gameover / clear
let sceneTime = 0;
let area = 'stage';               // 入っている場所：town / stage / boss / stage2 / boss2
let player, enemies, goal, trails, camX;
let boss;                         // ボス部屋以外と、撃破後は null
let fireball;
let rings;                        // ジューマンの音波の輪
let scroll;                       // 2段ジャンプの奥義書。取った後と、ステージ3以外では null
let notice = 0;                   // 「おぼえた！」の残り表示時間（ステージの中で覚えたとき）
let waterTime = 0;                // 水のゆれと凍る演出に使う時計
let shards;                       // フリーズ忍者の氷の弾
let sparks;                       // 攻撃を弾いた火花（表示専用）
let talk;                         // 師匠との会話。会話中でなければ null
let talkPan = 0;                  // 会話枠の出ぐあい（0〜1）。表示専用
let waves;                        // 飛んでいる斬撃波
let blasts;                       // 飛んでいるチャージの衝撃波

function resetGame() {
  enemies = [];
  trails = [];
  waves = [];
  blasts = [];
  shards = [];
  sparks = [];
  rings = [];
  frozen.clear();
  notice = 0;
  boss = fireball = goal = talk = scroll = null;
  loadTerrain();
  talkPan = 0;
  if (area === 'town') player = createPlayer(TOWN.startX, TOWN.floor - 44);
  if (isBossRoom()) player = createPlayer(ROOM.col * TILE + ROOM.startX, 10 * TILE - 44);
  STAGE.forEach((row, r) => [...row].forEach((ch, c) => {
    if (c < ROOM.col ? !isStage() : !isBossRoom()) return;
    const x = c * TILE, bottom = (r + 1) * TILE;
    if (ch === 'P') player = createPlayer(x + 10, bottom - 44);
    if (ch === 'E') enemies.push(createWalker(x + 6, bottom));
    if (ch === 'B') boss = FOES[area].create(x + TILE / 2, bottom);
    if (ch === 'K' && !save.doubleJump) scroll = { x: x + 4, y: bottom - 44, w: 40, h: 40 };
    if (ch === 'F') enemies.push({
      fly: true, x: x + (TILE - FLYER.w) / 2, y: r * TILE + (TILE - FLYER.h) / 2, w: FLYER.w, h: FLYER.h,
      homeX: x + (TILE - FLYER.w) / 2, homeY: r * TILE + (TILE - FLYER.h) / 2,
      dir: -1, hp: FLYER.hp, stun: 0, knockDir: 0,
      animT: 0,
    });
    if (ch === 'G') goal = { x, y: bottom - 144, w: 96, h: 144 };
  }));
  updateCamera();
}
function createWalker(x, bottom) {
  return {
    x, y: bottom - ENEMY.h, w: ENEMY.w, h: ENEMY.h, vy: 0,
    dir: -1, hp: ENEMY.hp, stun: 0, knockDir: 0, onGround: true,
    animT: 0,
  };
}
function createPlayer(x, y) {
  return {
    x, y, w: 28, h: 44, vx: 0, vy: 0, dir: 1, onGround: true,
    hp: HURT.maxHp, invuln: 0, stun: 0,
    coyote: 0, jumpBuf: 0, jumping: false,
    dash: 0, dashCd: 0, dashBuf: 0, airDashUsed: false,
    atk: null, atkBuf: 0, combo: 0, comboTimer: 0,
    skill: null,                   // 出している技：{ kind: 'dive' / 'rise', phase, t, hits }
    diveUsed: false, riseUsed: false,   // 着地するまで、次の↓突き／すべての斬撃を出せない
    techOk: true,                  // 先行入力の斬撃を技にしてよいか。技の動作中におした分は技にしない
    charging: false, charge: 0,    // 攻撃ボタンをおし続けているか、溜めたフレーム数
    blastPose: 0,
    airJumpUsed: false, puff: 0, puffX: 0, puffY: 0,   // 2段ジャンプ。puff: 足元の輪の残り表示時間
    safeX: x, safeY: y,
    anim: { sheet: 'idle', frame: 0, t: 0, land: 0, wasAir: false },   // 表示専用。挙動には使わない
  };
}
function setScene(name) { scene = name; sceneTime = 0; }
function startPlay() {
  resetGame();
  setScene('play');
  if (area !== 'town') bgmKey = null;   // リトライでも曲をイントロから始める。街はタイトル曲を流したまま
}
function pauseGame() {
  menuIndex = 0;
  setScene('pause');
}

// ===== メニューとボタン設定 =====
let menuIndex = 0;                 // タイトルとポーズの選択位置。0=開始／再開、1=ボタン設定
let padReturn = 'title';           // ボタン設定を開いた画面
let padIndex = 0;
let capture = null;                // 新しいボタンを待っているアクション
let padNote = '';                  // 直前の変更の結果
const PAD_ITEMS = [
  { action: 'jump', name: 'ジャンプ' }, { action: 'attack', name: '斬撃' },
  { action: 'dash', name: 'ダッシュ' }, { action: 'special', name: 'ひっさつわざ' },
  { name: '初期設定に戻す' }, { name: 'もどる' },
];
const moveCursor = (i, count) => (i + (pressed.has('down') ? 1 : 0) - (pressed.has('up') ? 1 : 0) + count) % count;
// ボタン設定が選ばれたら開いて true。それ以外の決定は呼び出し側で扱う
function openPadConfig() {
  menuIndex = moveCursor(menuIndex, 2);
  if (!confirmed() || menuIndex !== 1) return false;
  padReturn = scene;
  padIndex = 0;
  padNote = '';
  setScene('pad');
  return true;
}
function updatePadConfig() {
  const cancel = pressed.has('cancel');
  if (capture) {
    if (cancel) { capture = null; padNote = ''; }
    return;
  }
  if (cancel) { setScene(padReturn); return; }
  padIndex = moveCursor(padIndex, PAD_ITEMS.length);
  if (!confirmed()) return;
  const { action } = PAD_ITEMS[padIndex];
  padNote = '';
  if (action) capture = action;
  else if (padIndex === PAD_ITEMS.length - 1) setScene(padReturn);
  else {
    setPadButtons({ ...PAD_DEFAULT });
    savePadButtons();
    padNote = '初期設定に もどしました';
  }
}
// 待っている間に新しく押されたボタンを割り当てる。前から押したままのボタンは、離して押し直すまで受け付けない
function captureButton(live) {
  for (const p of live) {
    const prev = pads.get(p.index);
    if (!prev || prev.id !== p.id) continue;
    for (const n of rawButtons(p)) {
      if (prev.raw.has(n)) continue;
      if (n in PAD_FIXED) { padNote = 'そのボタンは 変えられません。ほかのボタンを 押してください'; continue; }
      assignButton(capture, n);
      return;
    }
  }
}
function assignButton(action, n) {
  const other = PAD_ITEMS.find(it => it.action && it.action !== action && padButtons[it.action] === n);
  setPadButtons({ ...padButtons, ...(other && { [other.action]: null }), [action]: n });
  savePadButtons();
  padNote = other ? `${other.name}は「なし」に なりました` : '';
  capture = null;
  pressed.clear();                 // 割り当てに使った押下でメニューを動かさない
}

function updateCamera() {
  if (area === 'town') camX = 0;
  else if (isBossRoom()) camX = ROOM.col * TILE;
  else camX = Math.max(0, Math.min(ROOM.col * TILE - VIEW_W, centerX(player) - VIEW_W / 2));
}
// クリアを保存して、クリア表示へ
function clearArea(flag) {
  setFlag(flag);
  setScene('clear');
}

// ===== ステージ選択 =====
// 左右上下は、その向きのとなりのノード番号。from は道がつながる元のノード番号
const MAP_NODES = [
  { area: 'town', name: '街', x: 120, y: 215, right: 1, open: () => true },
  { area: 'stage', name: 'ステージ1', x: 270, y: 215, from: 0, left: 0, right: 2, open: () => save.dive, clear: 'stageClear', hint: '街で 師匠に 技をならうと ひらくよ' },
  { area: 'boss', name: 'ボス1', x: 420, y: 215, from: 1, left: 1, right: 3, up: 3, down: 5, open: () => save.stageClear, clear: 'bossClear', hint: 'ステージ1を クリアすると ひらくよ' },
  { area: 'stage2', name: 'ステージ2', x: 640, y: 150, from: 2, left: 2, right: 4, down: 5, open: () => save.bossClear, clear: 'stage2Clear', hint: 'ボス1を たおすと ひらくよ' },
  { area: 'boss2', name: 'ボス2', x: 820, y: 150, from: 3, left: 3, down: 6, open: () => save.stage2Clear, clear: 'boss2Clear', hint: 'ステージ2を クリアすると ひらくよ' },
  { area: 'stage3', name: 'ステージ3', x: 640, y: 390, from: 2, left: 2, up: 3, right: 6, open: () => save.bossClear, clear: 'stage3Clear', hint: 'ボス1を たおすと ひらくよ' },
  { area: 'boss3', name: 'ボス3', x: 820, y: 390, from: 5, left: 5, up: 4, open: () => save.stage3Clear, clear: 'boss3Clear', hint: 'ステージ3を クリアすると ひらくよ' },
];
const areaNode = () => MAP_NODES.find(n => n.area === area);
let mapIndex = 0;
let erasing = false;               // データ初期化の確認中
function updateMap() {
  if (erasing) {
    if (confirmed()) { eraseSave(); mapIndex = 0; erasing = false; }
    else if (pressed.has('erase')) erasing = false;
    return;
  }
  if (pressed.has('erase')) { erasing = true; return; }
  const way = ['left', 'right', 'up', 'down'].find(a => pressed.has(a));
  mapIndex = MAP_NODES[mapIndex][way] ?? mapIndex;
  const node = MAP_NODES[mapIndex];
  if (confirmed() && node.open()) { area = node.area; startPlay(); }
}

// ===== 街 =====
const nearMaster = () => area === 'town' && Math.abs(centerX(player) - TOWN.masterX) <= TOWN.talkRange;
const SKILL_NAMES = { dive: '↓突き', rise: '↑斬り', freeze: '氷の技', charge: 'チャージ' };
function masterTalk() {
  if (!save.dive) return { learn: 'dive', lines: [
    'よく来た、サムライレンジャー。',
    'わしが技を教えよう。空中にいるとき、↓をおしながら斬ると まっすぐ下に突き出す『↓突き』じゃ。',
    '高いところから 敵の頭をねらうのじゃぞ。',
  ] };
  if (save.rise && save.bossClear && !save.charge) return { learn: 'charge', lines: [
    'ボスを倒したおぬしに、もう1つ技を教えよう。『チャージ』じゃ。',
    '斬撃ボタンを 2秒 おし続けて力をため、体が金色に光ったら 離す。大きな衝撃波が飛ぶぞ。',
    '衝撃波で敵を倒せば、1体につき HPが1 回復するのじゃ。',
  ] };
  if (save.rise && save.boss2Clear && !save.freeze) return { learn: 'freeze', lines: [
    'なんと、フリーズ忍者まで倒したか！',
    'ならば『氷の技』をさずけよう。水を凍らせて、水の上を歩ける技じゃ。',
    'ここには水がないが、この先できっと役に立つぞ。',
  ] };
  if (save.rise && save.boss3Clear) return { lines: [
    'あのジューマンまで倒すとは、見事じゃ！ 空と水を制したな。',
    save.doubleJump ? 'もう教える技はない。おぬしは りっぱなサムライレンジャーじゃ。' : 'そういえば、水の地の奥に 奥義書がねむると聞く。水の上を歩けるなら、探してみるがよい。',
  ] };
  if (save.rise) return { lines: ['もう教える技はない。あとは実戦あるのみじゃ。'] };
  if (!save.bossClear) return { lines: [
    '↓突きは うまく使えておるか？',
    'ステージの先で待つボスを倒せば、次の技を教えよう。',
  ] };
  return { learn: 'rise', lines: [
    'おお、ボスを倒したか！',
    '約束じゃ。↑をおしながら斬る『↑斬り』を教えよう。真上に斬り上げる技で、空中でも1回出せるぞ。',
    'まだもう1つ、教えたい技がある。覚えたら また話しかけるのじゃぞ。',
  ] };
}
function startTalk() {
  talk = { ...masterTalk(), i: 0, learnT: 0 };       // learnT: 「おぼえた！」を出してからのフレーム数
  stopActions(player);
  player.vx = 0;
  player.dir = centerX(player) < TOWN.masterX ? 1 : -1;
  trails = [];
  waves = [];
  blasts = [];
  resetCharge(player);
}
function updateTalk() {
  if (talk.learnT) {
    if (++talk.learnT > TOWN.learnTime) { setFlag(talk.learn); talk = null; }
  } else if ((confirmed() || pressed.has('up')) && ++talk.i >= talk.lines.length) {
    if (talk.learn) { talk.learnT = 1; sfx('learn'); }
    else talk = null;
  }
}

// ===== プレイヤー =====
function startAttack(p) {
  const air = !p.onGround;
  p.combo = air ? 0 : (p.comboTimer > 0 ? p.combo % 3 + 1 : 1);
  p.atk = { t: 0, air, step: p.combo, hits: new Set() };   // hits: この1振りで当てた相手
  p.atkBuf = 0;
  p.comboTimer = 0;
  sfx('slash');
}
function attackBox(p) {
  const a = p.atk;
  if (!a || a.t < ATTACK.activeFrom || a.t > ATTACK.activeTo) return null;
  return {
    x: p.dir > 0 ? p.x + p.w : p.x - ATTACK.reach,
    y: p.y + p.h / 2 - ATTACK.height / 2,
    w: ATTACK.reach, h: ATTACK.height,
  };
}
// ↓突き：剣先を下に急降下し、敵に当たれば跳ね、地面に着けば前方へ衝撃を出す
function startDive(p) {
  p.skill = { kind: 'dive', phase: 'fall', t: 0, hits: new Set() };
  p.diveUsed = true;
  p.atkBuf = p.coyote = 0;
  p.jumping = false;
  sfx('slash');
}
// ↑斬り：地上でも空中でも出せる。上昇している間、前方から頭上までを斬る
function startRise(p) {
  p.skill = { kind: 'rise', t: 0, hits: new Set() };
  p.riseUsed = true;
  p.atkBuf = p.coyote = p.combo = p.comboTimer = 0;
  p.vy = RISE.vel;
  p.onGround = p.jumping = false;
  sfx('slash');
}
// チャージ：攻撃ボタンをおし続けると溜まり、満タンで離すと衝撃波を放つ。どの動作の最中でも続く
function resetCharge(p) { p.charging = false; p.charge = 0; }
function updateCharge(p) {
  p.blastPose = tick(p.blastPose);
  if (pressed.has('attack')) { resetCharge(p); p.charging = save.charge; return; }
  if (!p.charging) return;
  if (!held('attack')) {
    if (p.charge >= CHARGE.time) fireBlast(p);
    resetCharge(p);
    return;
  }
  if (p.charge >= CHARGE.time) return;
  p.charge++;
  if (p.charge === CHARGE.time) sfx('chargeFull');
  else if (p.charge >= CHARGE.showFrom && p.charge % CHARGE.beat === 0) sfx('charge', p.charge / CHARGE.time);
}
function fireBlast(p) {
  const { w, h } = CHARGE;
  blasts.push({ x: p.dir > 0 ? centerX(p) - 12 : centerX(p) + 12 - w, y: p.y + p.h / 2 - h / 2, w, h, dir: p.dir, t: 0, hits: new Set(), dead: false });
  p.blastPose = CHARGE.pose;
  sfx('blast');
}
// 地形も敵も突き抜けて進み、画面の外に出たら消える
function updateBlasts() {
  for (const b of blasts) {
    b.t++;
    b.x += b.dir * CHARGE.speed;
    if (b.x > camX + VIEW_W || b.x + b.w < camX) b.dead = true;
  }
  blasts = blasts.filter(b => !b.dead);
}
// 技の動き。技が続いている間は true
function updateSkill(p, input) {
  const k = p.skill;
  k.t++;
  if (k.kind === 'rise') {
    p.vx = input * RISE.moveSpeed;
    moveX(p, p.vx);
    applyGravity(p);
    if (p.vy >= 0) p.skill = null;                   // 頂点（または天井）で終わり
    return true;
  }
  p.vx = 0;
  if (k.phase === 'fall') {
    p.vy = DIVE.speed;
    moveY(p, p.vy);
    if (p.onGround) {
      p.skill = { kind: 'dive', phase: 'land', t: 0, hits: new Set() };
      sfx('quake');
    }
    return true;
  }
  if (k.t >= DIVE.land) k.phase = 'recover';
  if (k.t >= DIVE.land + DIVE.recover) { p.skill = null; return false; }
  applyGravity(p);
  return true;
}
function skillBox(p) {
  const k = p.skill;
  if (!k || k.phase === 'recover') return null;
  if (k.kind === 'rise') {
    return { x: p.dir > 0 ? centerX(p) : centerX(p) - RISE.w, y: p.y - RISE.above, w: RISE.w, h: RISE.h };
  }
  if (k.phase === 'fall') return { x: centerX(p) - DIVE.w / 2, y: p.y + p.h, w: DIVE.w, h: DIVE.h };
  return { x: p.dir > 0 ? p.x + p.w : p.x - DIVE.shockW, y: p.y + p.h - DIVE.shockH, w: DIVE.shockW, h: DIVE.shockH };
}
// 敵との判定が終わった後に、↓突きが当たっていれば跳ねる
function bounceDive(p) {
  if (p.skill?.phase !== 'fall' || !p.skill.hits.size) return;
  p.skill = null;
  p.vy = DIVE.bounce;
}
// 斬撃波を進め、斬撃の判定が出る瞬間に新しい1発を放つ
function updateWaves(p) {
  for (const w of waves) {
    if (w.moved >= WAVE.reach || moveX(w, w.dir * WAVE.speed)) w.dead = true;
    w.moved += WAVE.speed;
  }
  if (p.atk && p.atk.t === ATTACK.activeFrom) {
    const w = {
      x: p.x + (p.dir > 0 ? 0 : p.w - WAVE.w), y: p.y + p.h / 2 - WAVE.h / 2, w: WAVE.w, h: WAVE.h,
      dir: p.dir, moved: 0, hits: p.atk.hits, dead: false,
    };
    const gap = p.dir > 0 ? p.x + p.w - w.x : w.x + w.w - p.x;
    if (!moveX(w, p.dir * gap)) waves.push(w);          // 体の前まで出す間に壁があれば放たない
  }
  clearWaves();
}
function clearWaves() { waves = waves.filter(w => !w.dead); }
// 近接の斬撃・技・斬撃波・衝撃波が target に新しく与えるダメージの合計と、押す向き。1振りにつき同じ相手へは1度だけ
// rise: ↑斬りが当たった　blast: 当たった衝撃波
function slashHits(target) {
  const box = attackBox(player), tech = skillBox(player), res = { damage: 0, dir: 0, rise: false, blast: null };
  const hit = (hits, dir, damage = ATTACK.damage) => {
    if (hits.has(target)) return false;
    hits.add(target);
    res.damage += damage;
    res.dir = dir;
    return true;
  };
  if (box && overlap(box, target)) hit(player.atk.hits, player.dir);
  if (tech && overlap(tech, target) && hit(player.skill.hits, player.dir)) res.rise = player.skill.kind === 'rise';
  for (const w of waves) {
    if (w.dead || !overlap(w, target)) continue;
    w.dead = true;
    hit(w.hits, w.dir);
  }
  for (const b of blasts) {
    if (!b.dead && overlap(b, target) && hit(b.hits, b.dir, CHARGE.damage)) res.blast = b;
  }
  return res;
}
function stopActions(p) {
  p.dash = p.atkBuf = p.jumpBuf = p.dashBuf = p.combo = p.comboTimer = 0;
  p.atk = p.skill = null;
  p.jumping = false;
}
function hurtPlayer(p, damage, dir) {
  p.hp = Math.max(0, p.hp - damage);
  p.invuln = HURT.invuln;
  p.stun = HURT.stun;
  p.vx = dir * HURT.knockX;
  p.vy = HURT.knockY;
  stopActions(p);
  sfx('hurt');
  if (p.hp === 0) setScene('down');
}
const tick = v => Math.max(0, v - 1);

function updatePlayer(p) {
  updateCharge(p);
  p.puff = tick(p.puff);
  p.invuln = tick(p.invuln);
  p.dashCd = tick(p.dashCd);
  p.comboTimer = tick(p.comboTimer);
  p.jumpBuf = pressed.has('jump') ? PHYS.jumpBuffer : tick(p.jumpBuf);
  p.dashBuf = pressed.has('dash') ? PHYS.dashBuffer : tick(p.dashBuf);
  p.atkBuf = pressed.has('attack') ? ATTACK.buffer : tick(p.atkBuf);
  if (pressed.has('attack')) p.techOk = !p.skill;
  p.coyote = p.onGround ? PHYS.coyote : tick(p.coyote);
  if (p.onGround) p.airDashUsed = p.diveUsed = p.riseUsed = p.airJumpUsed = false;

  if (p.stun > 0) {
    p.stun--;
    moveX(p, p.vx);
    applyGravity(p);
    if (!p.stun && isIce()) p.vx = 0;                // のけぞりの勢いでは滑らない
    return;
  }

  const input = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);
  if (p.skill && updateSkill(p, input)) return;

  // ダッシュ（攻撃をキャンセルできる）
  if (p.dashBuf && !p.dash && !p.dashCd && (p.onGround || !p.airDashUsed)) {
    if (!p.onGround) p.airDashUsed = true;
    if (input) p.dir = input;
    p.dash = PHYS.dashTime;
    p.dashBuf = 0;
    p.atk = null;
    p.jumping = false;
  }

  const groundAtk = p.atk && !p.atk.air;

  // ジャンプ（地上ダッシュ中も可、地上斬撃中は先行入力として待つ）
  if (p.jumpBuf && p.coyote && !groundAtk) {
    if (p.dash) endDash(p);
    p.vy = PHYS.jumpVel;
    p.jumping = true;
    p.onGround = false;
    p.jumpBuf = p.coyote = 0;
    sfx('jump');
  } else if (pressed.has('jump') && save.doubleJump && !p.onGround && !p.coyote && !p.airJumpUsed) {   // 2段ジャンプ
    if (p.dash) endDash(p);
    p.vy = PHYS.jumpVel;
    p.jumping = p.airJumpUsed = true;
    p.jumpBuf = 0;
    p.puff = 16;
    p.puffX = centerX(p);
    p.puffY = p.y + p.h;
    sfx('jump');
  } else if (p.jumping && p.vy < 0 && !held('jump')) {
    p.vy *= PHYS.jumpCut;
    p.jumping = false;
  }

  if (p.atkBuf && !p.atk && !p.dash && !p.riseUsed) {
    if (input) p.dir = input;
    if (save.dive && p.techOk && !p.onGround && !p.diveUsed && held('down')) startDive(p);
    else if (save.rise && p.techOk && held('up')) startRise(p);
    else startAttack(p);
    if (p.skill) { updateSkill(p, input); return; }
  }

  // 横移動
  if (p.dash) {
    p.vx = p.dir * PHYS.dashSpeed;
    if (p.dash % 2 === 0) trails.push({ x: p.x, y: p.y, w: p.w, h: p.h, dir: p.dir, frame: dashFrame(PHYS.dashTime - p.dash), life: 14 });
  } else if (p.atk && !p.atk.air) {
    p.vx = p.atk.t < ATTACK.lungeTime ? p.dir * ATTACK.lunge[p.atk.step - 1] / ATTACK.lungeTime : 0;
  } else {
    p.vx = isIce() && p.onGround ? iceSpeed(p.vx, input) : input * PHYS.moveSpeed;
    if (input && !p.atk) p.dir = input;
  }
  if (moveX(p, p.vx) && isIce() && !p.dash) p.vx = 0;

  // 縦移動（ダッシュ中は落下しない）
  if (p.dash) {
    p.vy = 0;
    moveY(p, 1);                       // 接地判定だけ取る
    if (!p.onGround) p.y -= 1;
    if (--p.dash === 0) endDash(p);
  } else {
    applyGravity(p);
  }
  if (p.vy >= 0) p.jumping = false;
}
// 氷の上の歩き。目標の速さへ少しずつ近づける。ダッシュの勢いは歩きの速さまで落としてから滑らせる
function iceSpeed(vx, input) {
  const max = PHYS.moveSpeed, target = input * max, by = input ? ICE.accel : ICE.slide;
  const v = Math.max(-max, Math.min(max, vx));
  return v < target ? Math.min(target, v + by) : Math.max(target, v - by);
}
function endDash(p) {
  p.dash = 0;
  p.dashCd = PHYS.dashCooldown;
}
// 表示するコマを決める（状態は読むだけ）
function updateAnim(p) {
  const a = p.anim;
  const loop = (sheet, fps) => {
    a.t = a.sheet === sheet && a.looping ? a.t + 1 : 0;
    a.sheet = sheet;
    a.frame = Math.floor(a.t * fps / 60) % SHEETS[sheet].feet.length;
    a.looping = true;
  };
  const still = (sheet, frame) => { a.sheet = sheet; a.frame = frame; a.looping = false; };

  // 着地した瞬間から数フレームだけ着地コマを出す
  if (p.onGround && a.wasAir) a.land = ANIM.landTime;
  else a.land = tick(a.land);
  a.wasAir = !p.onGround;

  if (p.skill) {
    if (p.skill.phase === 'recover') still('jump', 2);
    else still('skills', p.skill.kind === 'rise' ? 2 : p.skill.phase === 'fall' ? 0 : 1);
  } else if (p.atk) {
    still(p.atk.step === 2 ? 'slashB' : 'slash', ANIM.slashStarts.findLastIndex(start => p.atk.t >= start));
  } else if (p.stun) still('hurt', 0);
  else if (p.blastPose) still('slash', SHEETS.slash.feet.length - 2);
  else if (Math.abs(p.vx) === PHYS.dashSpeed) still('dash', dashFrame(PHYS.dashTime - p.dash - 1));   // ダッシュ中
  else if (!p.onGround) still('jump', p.vy < 0 ? 0 : 1);
  else if (a.land) still('jump', 2);
  else if (p.vx && !(isIce() && !held('left') && !held('right'))) loop('run', ANIM.runFps);   // 氷で滑っている間は立ちポーズ
  else loop('idle', ANIM.idleFps);
}
// ゲームオーバー演出：ノックバックで飛びながら倒れ込み、倒れた状態を見せてからゲームオーバー画面へ
function updateDown(p) {
  if (!p.onGround) moveX(p, p.vx);
  applyGravity(p);
  if (p.y > STAGE_H + 40) returnToSafePoint(p);
  p.anim.sheet = 'hurt';
  p.anim.frame = sceneTime <= DOWN.fall ? 1 : 2;
  if (sceneTime >= DOWN.fall + DOWN.lie) setScene('gameover');
}
// 敵との判定が終わった後に攻撃フレームを進める
function advanceAttack(p) {
  if (p.atk && ++p.atk.t >= ATTACK.time) {
    if (!p.atk.air) p.comboTimer = ATTACK.comboWindow + 1;
    p.atk = null;
  }
}
// 両足が足場に乗っている位置を、落下時の復帰点として覚える
function updateSafePoint(p) {
  if (p.stun || !p.onGround) return;
  const r = toTile(p.y + p.h + 1);
  if (isSolid(toTile(p.x - 8), r) && isSolid(toTile(p.x + p.w + 8), r)) {
    p.safeX = p.x;
    p.safeY = p.y;
  }
}
function checkPit(p) {
  const sunk = p.y > WATER_Y + 4 && isPool(toTile(centerX(p)), 10);   // 水に落ちたら、体が沈んだところで戻す
  if (p.y < STAGE_H + 40 && !sunk) return;
  hurtPlayer(p, HURT.pitDamage, 0);
  returnToSafePoint(p);
}
function returnToSafePoint(p) {
  p.x = p.safeX;
  p.y = p.safeY;
  p.vy = 0;
  p.onGround = true;
}

// ===== 敵 =====
function walkEnemy(e, dx) {
  const dir = Math.sign(dx);
  if (e.onGround) {
    const front = dir > 0 ? e.x + e.w + dx : e.x + dx;
    if (!isSolid(toTile(front), toTile(e.y + e.h + 1))) return true;   // 崖
  }
  return moveX(e, dx);
}
function updateFlyer(e) {
  if (e.stun > 0) { e.stun--; return; }          // のけぞり中はその場で止まる
  e.animT++;
  e.x += e.dir * FLYER.speed;
  if ((e.x - e.homeX) * e.dir >= FLYER.range) {
    e.x = e.homeX + e.dir * FLYER.range;
    e.dir *= -1;
  }
  e.y = e.homeY + FLYER.bob * Math.sin(e.animT / FLYER.bobPeriod * Math.PI * 2);
}
function updateEnemy(e) {
  if (e.fly) { updateFlyer(e); return; }
  if (!e.stun) e.animT++;
  if (e.stun > 0) {
    e.stun--;
    if (e.stun > ENEMY.stun - 8) walkEnemy(e, e.knockDir * ENEMY.knock);
  } else if (walkEnemy(e, e.dir * ENEMY.speed)) {
    e.dir *= -1;
  }
  applyGravity(e);
}
function resolveCombat() {
  for (const e of enemies) {
    const { damage, dir, blast } = slashHits(e);
    if (damage) {
      e.hp -= damage;
      e.stun = ENEMY.stun;
      e.knockDir = dir;
      sfx('hit');
      if (e.hp <= 0) {
        sfx('kill');
        if (blast) player.hp = Math.min(HURT.maxHp, player.hp + CHARGE.heal);
      }
    }
  }
  enemies = enemies.filter(e => e.hp > 0 && e.y < STAGE_H + 100);
  if (player.invuln) return;
  const hitter = enemies.find(e => !e.stun && overlap(e, player));   // のけぞり中の敵は無害
  if (hitter) {
    const dir = player.x + player.w / 2 < hitter.x + hitter.w / 2 ? -1 : 1;
    hurtPlayer(player, ENEMY.damage, dir);
  }
}

// ===== ボス =====
// state: wait（待機）→ intro（カットイン）→ walk ⇄ windup→claw→recover / aim→fire→cool / heal → dying
function createBoss(centerX, bottom) {
  return {
    x: centerX - BOSS.w / 2, y: bottom - BOSS.h, w: BOSS.w, h: BOSS.h, vy: 0, onGround: true,
    dir: -1, hp: BOSS.hp, state: 'wait', t: 0, rest: 0,
    climb: 0, healed: false, hurtPose: 0,
  };
}
const centerX = o => o.x + o.w / 2;
const bossSpec = () => FOES[area].spec;
function setBossState(b, state) {
  b.state = state;
  b.t = b.climb = 0;
  if (state === 'windup') sfx('cueClaw');
  if (state === 'aim') sfx('cueFire');
  if (state === 'walk') b.rest = BOSS.restMin + Math.floor(Math.random() * (BOSS.restMax - BOSS.restMin + 1));
}
const inBattle = b => b && !['wait', 'intro', 'dying'].includes(b.state);

function updateBoss(b, p) {
  const gap = centerX(p) - centerX(b), dist = Math.abs(gap);
  b.t++;
  b.hurtPose = tick(b.hurtPose);                     // 表示専用
  if (b.state === 'wait') {
    if (dist <= BOSS.startRange) setBossState(b, 'intro');
    return;
  }
  if (b.state === 'dying') {
    if (b.t >= BOSS.death) boss = null;
    return;
  }
  if (gap && ['walk', 'intro', 'heal'].includes(b.state)) b.dir = Math.sign(gap);   // 攻撃の向きは、構えた時に決まる
  if (b.state === 'intro') {
    if (b.t >= BOSS.intro) setBossState(b, 'walk');
    return;
  }

  const { claw, fire, heal } = BOSS;
  if (b.state === 'walk') {
    if (b.climb) {                                   // 登っている間は落下も技もなし
      b.climb--;
      b.y -= TILE / BOSS.climbTime;
      return;
    }
    const drop = dropSide(b, p);
    if (drop) moveX(b, drop * BOSS.speed);
    else if (dist > BOSS.speed && moveX(b, b.dir * BOSS.speed) && canClimb(b)) b.climb = BOSS.climbTime;
    if (b.t >= b.rest) {
      if (dist <= claw.range) setBossState(b, 'windup');
      else if (dist >= fire.min && dist <= fire.max && !fireball) setBossState(b, 'aim');
    }
  } else if (b.state === 'windup') {
    if (b.t >= claw.windup) { setBossState(b, 'claw'); sfx('slash'); }
  } else if (b.state === 'claw') {
    if (b.t >= claw.active) setBossState(b, 'recover');
  } else if (b.state === 'recover') {
    if (b.t >= claw.recover) setBossState(b, 'walk');
  } else if (b.state === 'aim') {
    if (b.t >= fire.windup) {
      fireball = {
        x: (b.dir > 0 ? b.x + b.w : b.x) - fire.size / 2, y: b.y + b.h - fire.height - fire.size / 2,
        w: fire.size, h: fire.size, dir: b.dir, moved: 0,
      };
      setBossState(b, 'fire');
      sfx('fire');
    }
  } else if (b.state === 'fire') {
    if (b.t >= fire.active) setBossState(b, 'cool');
  } else if (b.state === 'cool') {
    if (b.t >= fire.recover) setBossState(b, 'walk');
  } else if (b.state === 'heal' && b.t >= heal.cast) {
    b.hp = Math.min(BOSS.hp, b.hp + heal.amount);
    setBossState(b, 'walk');
  }
  applyGravity(b);
}
// 段差の端で、下にいるプレイヤーの真上に来たときに降りる側（-1 / 1）。それ以外は 0
function dropSide(b, p) {
  const below = p.onGround && b.onGround && p.y + p.h > b.y + b.h;
  if (!below || p.x >= b.x + b.w || p.x + p.w <= b.x) return 0;
  return isSolid(toTile(b.x), toTile(b.y + b.h + 1)) ? 1 : -1;
}
// 進行方向の段差がちょうど1マスで、登った先に体が入る空きがあるか
function canClimb(b) {
  const front = toTile(b.dir > 0 ? b.x + b.w + 1 : b.x - 1), foot = toTile(b.y + b.h - 1);
  if (!b.onGround || !isSolid(front, foot)) return false;
  const left = Math.min(front, toTile(b.x)), right = Math.max(front, toTile(b.x + b.w - 1));
  for (let r = toTile(b.y - TILE); r < foot; r++) {
    for (let c = left; c <= right; c++) if (isSolid(c, r)) return false;
  }
  return true;
}
function updateFireball() {
  if (!fireball) return;
  const f = fireball;
  f.moved += BOSS.fire.speed;
  if (moveX(f, f.dir * BOSS.fire.speed) || f.moved >= BOSS.fire.reach) fireball = null;
}
function clawBox(b) {
  if (b.state !== 'claw') return null;
  const { w, h, top } = BOSS.claw;
  return { x: b.dir > 0 ? b.x + b.w : b.x - w, y: b.y + top, w, h };
}
function resolveBossCombat(b, p) {
  if (!inBattle(b)) return;
  const { damage } = slashHits(b);
  if (damage) {
    b.hp -= damage;
    b.hurtPose = ANIM.bossHurtTime;
    sfx('hit');
    if (b.hp <= 0) {
      setBossState(b, 'dying');
      fireball = null;
      sfx('bossKill');
      return;
    }
    if (!b.healed && b.hp <= BOSS.heal.at) {
      b.healed = true;
      setBossState(b, 'heal');
    }
  }
  if (p.invuln) return;
  const claw = clawBox(b);
  if (overlap(b, p) || (claw && overlap(claw, p))) {
    hurtPlayer(p, BOSS.damage, centerX(p) < centerX(b) ? -1 : 1);
  } else if (fireball && overlap(fireball, p)) {
    hurtPlayer(p, BOSS.damage, fireball.dir);
    fireball = null;
  }
}

// ===== ボス2：フリーズ忍者 =====
// state: wait → intro → leap（天井へ） → ceiling（構えて撃つ×2〜3）→ hang（隙）→ drop（構えて落下）→ 地上 → wallJump → cling → kick → ceiling …／ dying
// 地上: land（落下の隙）→ skate ⇄ throw、近づかれたら windup → claw → recover。最後に ready（しゃがみ）→ wallJump
const NINJA_GROUND = ['land', 'skate', 'throw', 'windup', 'claw', 'recover', 'ready'];
const NINJA_FLOOR = 10 * TILE;
function createNinja(centerX, bottom) {
  return {
    x: centerX - NINJA.w / 2, y: bottom - NINJA.h, w: NINJA.w, h: NINJA.h, vx: 0, vy: 0, onGround: true,
    dir: -1, hp: NINJA.hp, state: 'wait', t: 0,
    from: null, to: null,          // 空中の移動の始点と終点
    shots: 0, groundT: 0, targetX: 0, hurtPose: 0,
  };
}
function setNinjaState(b, state) {
  b.state = state;
  b.t = 0;
  const left = ROOM.col * TILE, right = COLS * TILE - b.w, mid = (left + right) / 2;
  const go = (x, y) => { b.from = { x: b.x, y: b.y }; b.to = { x, y }; };
  if (state === 'drop') sfx('cueDrop');
  if (state === 'throw') sfx('cueThrow');
  if (state === 'windup') sfx('cueSwipe');
  if (state === 'leap') go(b.x, NINJA.ceiling);
  if (state === 'ceiling') b.shots = 2 + Math.floor(Math.random() * 2);
  if (state === 'land') b.groundT = b.vx = 0;
  if (state === 'skate') {                           // プレイヤーから離れた、同じ側の場所へ滑る
    const side = centerX(b) < centerX(player) ? -1 : 1;
    b.targetX = Math.max(left + 20, Math.min(right - 20, player.x + side * (150 + Math.random() * 170)));
  }
  if (state === 'wallJump') {                        // 近いほうの壁へ。絵の足元が決まった高さになる位置
    const toLeft = b.x < mid;
    go(toLeft ? left : right, NINJA_FLOOR - NINJA.clingFoot - 75 - b.h / 2);
    b.dir = toLeft ? -1 : 1;
  }
  if (state === 'cling') b.dir = b.x < mid ? 1 : -1; // 壁に背を向ける
  if (state === 'kick') {                            // 反対側の天井へ。プレイヤーがそちらにいれば、その上
    const fromLeft = b.x < mid;
    go(fromLeft ? Math.max(mid + 40, Math.min(right - 50, player.x)) : Math.min(mid - 40, Math.max(left + 50, player.x)), NINJA.ceiling);
  }
}
// from から to へ動く。lift は途中で浮き上がる高さ。着いたら true
function ninjaFly(b, time, lift = 0) {
  const t = Math.min(1, b.t / time);
  b.x = b.from.x + (b.to.x - b.from.x) * t;
  b.y = b.from.y + (b.to.y - b.from.y) * t * (2 - t) - lift * Math.sin(Math.PI * t);
  return t >= 1;
}
function addShard(x, y, angle, speed) {
  const { size } = NINJA.shot;
  shards.push({ x: x - size / 2, y: y - size / 2, w: size, h: size, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
}
function updateNinja(b, p) {
  b.t++;
  b.hurtPose = tick(b.hurtPose);
  const gap = centerX(p) - centerX(b), dist = Math.abs(gap);
  const face = () => { if (gap) b.dir = Math.sign(gap); };
  const { shot, skate, throwing, claw } = NINJA;
  switch (b.state) {
    case 'wait':
      if (dist <= BOSS.startRange) setNinjaState(b, 'intro');
      break;
    case 'intro':
      if (b.t >= BOSS.intro) setNinjaState(b, 'leap');
      break;
    case 'leap':
      if (ninjaFly(b, NINJA.leap)) setNinjaState(b, 'ceiling');
      break;
    case 'ceiling': {
      face();
      const cycle = shot.windup + shot.active, t = b.t % cycle;   // 1回ごとに構えて撃つ
      if (b.t >= cycle * b.shots) { setNinjaState(b, 'hang'); break; }
      if (t === 1) sfx('cueFan');
      if (t === shot.windup) {
        for (const a of [-1, 0, 1]) addShard(centerX(b), b.y + 100, Math.PI / 2 + a * shot.spread, shot.speed);
        sfx('shard');
      }
      break;
    }
    case 'hang':
      if (b.t >= shot.recover) setNinjaState(b, 'drop');
      break;
    case 'drop':
      if (b.t <= NINJA.drop.windup) break;
      b.y += NINJA.drop.speed;
      if (b.y + b.h >= NINJA_FLOOR) {
        b.y = NINJA_FLOOR - b.h;
        setNinjaState(b, 'land');
        sfx('quake');
      }
      break;
    case 'land':
      if (b.t >= NINJA.drop.recover) setNinjaState(b, 'skate');
      break;
    case 'skate': {
      if (b.groundT >= NINJA.ground) { b.vx = 0; setNinjaState(b, 'ready'); break; }
      const to = Math.sign(b.targetX - b.x);
      b.vx = Math.max(-skate.speed, Math.min(skate.speed, b.vx + to * skate.accel));
      if (moveX(b, b.vx)) b.vx = 0;
      if (b.vx) b.dir = Math.sign(b.vx);
      if (dist <= claw.range && b.t > 24) { face(); setNinjaState(b, 'windup'); }
      else if (b.t >= skate.time) { face(); setNinjaState(b, 'throw'); }
      break;
    }
    case 'throw':
      if (b.t === throwing.windup) {                 // 手の先から、プレイヤーの体へ向けて飛ばす
        const x = centerX(b) + b.dir * 60, y = b.y + 14;
        addShard(x, y, Math.atan2(p.y + p.h / 2 - y, Math.max(40, Math.abs(centerX(p) - x)) * b.dir), shot.throwSpeed);
        sfx('shard');
      }
      if (b.t >= throwing.windup + throwing.active + throwing.recover) setNinjaState(b, 'skate');
      break;
    case 'windup':
      if (b.t >= claw.windup) { setNinjaState(b, 'claw'); sfx('slash'); }
      break;
    case 'claw':
      if (b.t >= claw.active) setNinjaState(b, 'recover');
      break;
    case 'recover':
      if (b.t >= claw.recover) { b.vx = 0; setNinjaState(b, 'skate'); }
      break;
    case 'ready':
      if (b.t >= NINJA.ready) { setNinjaState(b, 'wallJump'); sfx('jump'); }
      break;
    case 'wallJump':
      if (ninjaFly(b, NINJA.wallJump, 60)) setNinjaState(b, 'cling');
      break;
    case 'cling':
      if (b.t >= NINJA.cling) { b.dir = b.x < (ROOM.col + 10) * TILE ? 1 : -1; setNinjaState(b, 'kick'); sfx('jump'); }
      break;
    case 'kick':
      if (ninjaFly(b, NINJA.kick)) setNinjaState(b, 'ceiling');
      break;
    case 'dying':
      if (b.y + b.h < NINJA_FLOOR) { applyGravity(b); b.t = 0; }   // 壁で倒したときは、床に落ちてから倒れる
      if (b.t >= NINJA.death) boss = null;
      break;
  }
  if (NINJA_GROUND.includes(b.state)) b.groundT++;
}
function ninjaClawBox(b) {
  if (b.state !== 'claw') return null;
  const { w, h, top } = NINJA.claw;
  return { x: b.dir > 0 ? b.x + b.w : b.x - w, y: b.y + top, w, h };
}
function updateShards() {
  for (const s of shards) {
    s.x += s.vx;
    s.y += s.vy;
    if (isSolid(toTile(centerX(s)), toTile(s.y + s.h / 2)) || s.y > STAGE_H) s.dead = true;
  }
  shards = shards.filter(s => !s.dead);
  sparks.forEach(s => s.life--);
  sparks = sparks.filter(s => s.life > 0);
}
function resolveNinjaCombat(b, p) {
  if (!inBattle(b)) return;
  const cling = b.state === 'cling';
  if (cling || NINJA_GROUND.includes(b.state)) {     // それ以外（天井・空中）は無敵で、攻撃は素通りする
    const hit = slashHits(b);
    const damage = !cling ? hit.damage : hit.rise ? ATTACK.damage : 0;   // 壁では↑斬りだけが通る
    if (cling && hit.blast) hit.blast.dead = true;   // 衝撃波は、はじかれて消える
    if (damage) {
      b.hp -= damage;
      b.hurtPose = cling ? 20 : ANIM.bossHurtTime;
      sfx('hit');
      if (b.hp <= 0) {
        setNinjaState(b, 'dying');
        b.vy = 0;
        shards = [];
        sfx('bossKill');
        return;
      }
    } else if (hit.damage) {
      sparks.push({ x: centerX(b) + (centerX(p) < centerX(b) ? -1 : 1) * b.w / 2, y: Math.max(b.y + 15, Math.min(b.y + b.h - 5, p.y + p.h / 2)), life: 14 });
      sfx('guard');
    }
  }
  if (p.invuln) return;
  const claw = ninjaClawBox(b), away = centerX(p) < centerX(b) ? -1 : 1;
  const touch = overlap(b, p) && !(cling && b.hurtPose);   // 壁で↑斬りを当てた直後は、触れても痛くない
  if (touch || (claw && overlap(claw, p))) { hurtPlayer(p, NINJA.damage, away); return; }
  const s = shards.find(s => overlap(s, p));
  if (s) {
    s.dead = true;
    hurtPlayer(p, NINJA.damage, Math.sign(s.vx) || away);
  }
}

// ===== ボス3：ジューマン =====
// state: wait → intro → hover → aim → fire → cool（隙）→ hover。近づかれたら windup → slash → recover → retreat（ロケットで離れる）／ dying
const random = (min, max) => min + Math.random() * (max - min);
function createJuman(centerX, bottom) {
  return {
    x: centerX - JUMAN.w / 2, y: bottom - JUMAN.h, w: JUMAN.w, h: JUMAN.h, vx: 0, vy: 0, onGround: true,
    dir: -1, hp: JUMAN.hp, state: 'wait', t: 0,
    height: 0, keep: 200, time: 0, shots: 0, slashWait: 0, targetX: 0, hurtPose: 0,
  };
}
function setJumanState(b, state) {
  b.state = state;
  b.t = 0;
  const left = ROOM.col * TILE + 10, right = COLS * TILE - b.w - 10;
  if (state === 'hover') {
    b.keep = random(...JUMAN.keep);
    b.time = Math.round(random(JUMAN.hover.min, JUMAN.hover.max));
  }
  if (state === 'aim') sfx('cueRing');
  if (state === 'windup') { b.vx = 0; sfx('cueBlade'); }
  if (state === 'fire') b.shots = 2 + Math.floor(Math.random() * 2);
  if (state === 'retreat') {                         // 広く空いている側へ離れる
    const { distance } = JUMAN.retreat, side = b.x < player.x ? -1 : 1;
    const room = side < 0 ? player.x - left : right - player.x;
    b.targetX = Math.max(left, Math.min(right, player.x + (room > 200 ? side : -side) * distance));
    b.height = random(90, JUMAN.maxHeight);
  }
}
// 目標の位置へ、ロケットでなめらかに近づく
function jumanFly(b, x, height, speed, rise) {
  const y = NINJA_FLOOR - b.h - height, left = ROOM.col * TILE, right = COLS * TILE - b.w;
  const ease = (v, gap, max) => v + Math.max(-0.5, Math.min(0.5, Math.max(-max, Math.min(max, gap * 0.12)) - v));
  b.vx = ease(b.vx, x - b.x, speed);
  b.vy = ease(b.vy, y - b.y, rise);
  b.x = Math.max(left, Math.min(right, b.x + b.vx));
  b.y = Math.max(TILE, Math.min(NINJA_FLOOR - b.h, b.y + b.vy));
}
function updateJuman(b, p) {
  b.t++;
  b.hurtPose = tick(b.hurtPose);
  b.slashWait = tick(b.slashWait);
  const gap = centerX(p) - centerX(b), dist = Math.abs(gap);
  const face = () => { if (gap) b.dir = Math.sign(gap); };
  const { hover, ring, slash, retreat } = JUMAN;
  const level = Math.max(0, Math.min(JUMAN.maxHeight, NINJA_FLOOR - (p.y + p.h / 2) - ring.from));   // 輪がプレイヤーに届く高さ
  if (b.state === 'hover' || b.state === 'aim') face();                    // 攻撃の向きは、撃つ前に決まる
  if (b.state === 'hover') {
    if (!b.slashWait && dist <= slash.range && p.y + p.h > b.y - 20 && p.y < b.y + b.h + 20) { setJumanState(b, 'windup'); return; }
  }
  switch (b.state) {
    case 'wait':
      if (dist <= JUMAN.startRange) setJumanState(b, 'intro');
      break;
    case 'intro':
      if (b.t >= BOSS.intro) setJumanState(b, 'hover');
      break;
    case 'hover':
      if (b.t % hover.change === 1) b.height = JUMAN.heights.filter(h => h !== b.height)[Math.floor(Math.random() * 2)];
      jumanFly(b, p.x + (gap > 0 ? -1 : 1) * b.keep, b.height + 5 * Math.sin(b.t / 8), hover.speed, hover.rise);
      if (b.t >= b.time) setJumanState(b, 'aim');
      break;
    case 'aim':
      jumanFly(b, b.x, level, 1, 4);
      if (b.t >= ring.windup) setJumanState(b, 'fire');
      break;
    case 'fire':
      jumanFly(b, b.x, level, 1, 1.6);
      if (b.t % ring.gap === 1) {
        rings.push({ x: centerX(b) + b.dir * 52 - ring.w / 2, y: b.y + b.h - ring.from - ring.h / 2, w: ring.w, h: ring.h, dir: b.dir, t: 0 });
        sfx('ring');
      }
      if (b.t >= b.shots * ring.gap) setJumanState(b, 'cool');
      break;
    case 'cool':                                     // ロケットを休めて、低い所まで下りる
      jumanFly(b, b.x, 0, 1, 5);
      if (b.t >= ring.recover) setJumanState(b, 'hover');
      break;
    case 'windup':
      jumanFly(b, b.x, NINJA_FLOOR - b.y - b.h, 1, 1);
      if (b.t >= slash.windup) { setJumanState(b, 'slash'); sfx('blade'); }
      break;
    case 'slash':
      if (b.t >= slash.active) setJumanState(b, 'recover');
      break;
    case 'recover':
      jumanFly(b, b.x, 0, 1, 5);
      if (b.t >= slash.recover) { b.slashWait = slash.wait; setJumanState(b, 'retreat'); sfx('jump'); }
      break;
    case 'retreat': {
      const over = (b.targetX - p.x) * (b.x - p.x) < 0 && b.y + b.h > p.y - 20;   // 頭上を越えるときは、先に上がる
      jumanFly(b, over ? b.x : b.targetX, over ? JUMAN.maxHeight : b.height, retreat.speed, 7);
      if (b.vx) b.dir = Math.sign(b.vx);
      if (b.t >= retreat.time) setJumanState(b, 'hover');
      break;
    }
    case 'dying': {                                  // 水の上なら、近い岸へ流れながら落ちる
      const c = toTile(centerX(b));
      if (isPool(c, 10) && !frozen.has(c)) { b.x += b.x < (ROOM.col + 10) * TILE ? -6 : 6; b.t = Math.min(b.t, 1); }
      if (b.y + b.h < NINJA_FLOOR) {
        b.vy = Math.min(PHYS.maxFall, b.vy + PHYS.gravity);
        b.y = Math.min(NINJA_FLOOR - b.h, b.y + b.vy);
        b.t = Math.min(b.t, 1);
      }
      if (b.t >= JUMAN.death) boss = null;
      break;
    }
  }
}
function jumanBladeBox(b) {
  if (b.state !== 'slash') return null;
  const { w, h } = JUMAN.slash;
  return { x: b.dir > 0 ? b.x + b.w - 8 : b.x - w + 8, y: b.y + 8, w, h };
}
// 音波の輪。まっすぐ横へ進み、画面の外に出たら消える。斬撃・技・斬撃波・衝撃波で打ち消せる
function updateRings() {
  const box = attackBox(player), tech = skillBox(player);
  for (const r of rings) {
    r.t++;
    r.x += r.dir * JUMAN.ring.speed;
    if (r.x > camX + VIEW_W || r.x + r.w < camX) { r.dead = true; continue; }
    const wave = waves.find(w => !w.dead && overlap(w, r));
    if (wave) wave.dead = true;
    if (!wave && !(box && overlap(box, r)) && !(tech && overlap(tech, r)) && !blasts.some(b => overlap(b, r))) continue;
    r.dead = true;
    sparks.push({ x: centerX(r), y: r.y + r.h / 2, life: 14 });
    sfx('guard');
  }
  rings = rings.filter(r => !r.dead);
}
function resolveJumanCombat(b, p) {
  if (!inBattle(b)) return;
  const { damage } = slashHits(b);
  if (damage) {
    b.hp -= damage;
    b.hurtPose = ANIM.bossHurtTime;
    sfx('hit');
    if (b.hp <= 0) {
      setJumanState(b, 'dying');
      b.vy = 0;
      rings = [];
      sfx('bossKill');
      return;
    }
  }
  if (p.invuln) return;
  const blade = jumanBladeBox(b);
  if (overlap(b, p) || (blade && overlap(blade, p))) { hurtPlayer(p, JUMAN.damage, centerX(p) < centerX(b) ? -1 : 1); return; }
  const r = rings.find(r => overlap(r, p));
  if (r) {
    r.dead = true;
    hurtPlayer(p, JUMAN.damage, r.dir);
  }
}

// いま、どの攻撃のどの段か。{ kind, phase: 'windup' | 'strike' | 'recover', k: その段の進み（0〜1） }。攻撃中でなければ null
const PHASES = {
  boss: {
    windup: ['claw', 'windup', BOSS.claw.windup], claw: ['claw', 'strike', BOSS.claw.active], recover: ['claw', 'recover', BOSS.claw.recover],
    aim: ['fire', 'windup', BOSS.fire.windup], fire: ['fire', 'strike', BOSS.fire.active], cool: ['fire', 'recover', BOSS.fire.recover],
  },
  boss2: {
    ceiling: ['fan', NINJA.shot], hang: ['fan', 'recover', NINJA.shot.recover],
    drop: ['drop', { windup: NINJA.drop.windup, active: STRIKE }], land: ['drop', 'recover', NINJA.drop.recover],
    throw: ['throw', NINJA.throwing],
    windup: ['swipe', 'windup', NINJA.claw.windup], claw: ['swipe', 'strike', NINJA.claw.active], recover: ['swipe', 'recover', NINJA.claw.recover],
  },
  boss3: {
    aim: ['ring', 'windup', JUMAN.ring.windup], fire: ['ring', 'strike', JUMAN.ring.gap * 3], cool: ['ring', 'recover', JUMAN.ring.recover],
    windup: ['blade', 'windup', JUMAN.slash.windup], slash: ['blade', 'strike', JUMAN.slash.active], recover: ['blade', 'recover', JUMAN.slash.recover],
  },
};
function attackPhase(b) {
  const def = PHASES[area]?.[b.state];
  if (!def) return null;
  const [kind, phase, time] = def;
  if (typeof phase === 'string') return { kind, phase, k: Math.min(1, b.t / time) };
  const { windup, active, recover } = phase;         // 1つの state の中で段が進む攻撃
  const t = b.state === 'ceiling' ? b.t % (windup + active) : b.t;
  if (t < windup) return { kind, phase: 'windup', k: t / windup };
  if (t < windup + active || !recover) return { kind, phase: 'strike', k: Math.min(1, (t - windup) / active) };
  return { kind, phase: 'recover', k: Math.min(1, (t - windup - active) / recover) };
}

// ボス部屋ごとの、ボスの数値と処理
const FOES = {
  boss: { spec: BOSS, create: createBoss, update: updateBoss, resolve: resolveBossCombat, draw: drawBoss },
  boss2: { spec: NINJA, create: createNinja, update: updateNinja, resolve: resolveNinjaCombat, draw: drawNinja },
  boss3: { spec: JUMAN, create: createJuman, update: updateJuman, resolve: resolveJumanCombat, draw: drawJuman },
};
// 奥義書に触れたら、その場で2段ジャンプを覚える
function updateScroll(p) {
  notice = tick(notice);
  if (!scroll || !overlap(scroll, p)) return;
  scroll = null;
  notice = 210;
  setFlag('doubleJump');
  sfx('learn');
}

// ===== 1ステップ（1/60秒） =====
function step() {
  sceneTime++;
  waterTime++;
  if (scene !== 'play' && !held('attack')) resetCharge(player);   // ポーズ中に離したら、溜めは消える
  talkPan = Math.max(0, Math.min(1, talkPan + (talk && !talk.learnT ? 1 : -1) / TOWN.panTime));
  const start = pressed.has('pause');
  if (scene === 'title') {
    if (!openPadConfig() && confirmed()) setScene('map');
  } else if (scene === 'pad') {
    updatePadConfig();
  } else if (scene === 'map') {
    updateMap();
  } else if (scene === 'pause') {
    if (openPadConfig()) { /* 設定画面へ */ }
    else if (confirmed()) setScene('play');
    else if (pressed.has('attack')) setScene('map');
    else if (pressed.has('retry')) startPlay();
  } else if (scene === 'gameover') {
    if (pressed.has('retry') || (start && sceneTime > 30)) startPlay();
  } else if (scene === 'clear') {
    if (sceneTime >= CLEAR_TIME || (confirmed() && sceneTime > 30)) setScene('map');
  } else if (talk) {
    updateTalk();
    updateAnim(player);
  } else if (nearMaster() && player.onGround && (confirmed() || pressed.has('up'))) {
    startTalk();
    updateAnim(player);
  } else if (pressed.has('retry') && area !== 'town') {
    startPlay();
  } else if (scene === 'down') {
    enemies.forEach(updateEnemy);
    updateDown(player);
    updateWaves(player);
    updateBlasts();
    updateCamera();
  } else if (start) {
    pauseGame();
  } else {
    updatePlayer(player);
    enemies.forEach(updateEnemy);
    if (boss) FOES[area].update(boss, player);
    updateFireball();
    updateShards();
    updateRings();
    updateWaves(player);
    updateBlasts();
    resolveCombat();
    if (scene === 'play' && isBossRoom()) FOES[area].resolve(boss, player);
    clearWaves();
    bounceDive(player);
    if (scene === 'play') updateAnim(player);
    advanceAttack(player);
    updateSafePoint(player);
    checkPit(player);
    updateScroll(player);
    trails.forEach(t => t.life--);
    trails = trails.filter(t => t.life > 0);
    updateCamera();
    if (scene === 'play') {
      if (area === 'town' && player.x < TOWN.exitX) setScene('map');
      if ((isStage() && overlap(player, goal)) || (isBossRoom() && !boss)) clearArea(areaNode().clear);
    }
  }
  pressed.clear();
}

// ===== 描画 =====
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const FONT = '"Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", "Noto Sans JP", sans-serif';

function rect(color, x, y, w, h) { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); }
function text(str, x, y, size, color = '#fff', align = 'center', maxW) {
  ctx.font = `bold ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, size / 7);
  ctx.strokeStyle = 'rgba(10,12,20,0.85)';     // 明るい背景でも読めるように縁取る
  ctx.strokeText(str, x, y, maxW);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y, maxW);
}
// 表示サイズに縮小した画像を作っておく（毎フレームの縮小をなくす）
function prerender(img, [sx, sy, sw, sh], w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return c;
}
function prepareAssets() {
  for (const t of Object.values(TILES)) t.canvas = prerender(t.img, t.crop, TILE, TILE);
  for (const bg of [BG, ICE_BG, WATER_BG]) {
    const { naturalWidth: w, naturalHeight: h } = bg.img;
    bg.canvas = prerender(bg.img, [0, 0, w, h], Math.round(w * VIEW_H / h), VIEW_H);
  }
  ICE_TILES.block.canvas = prerender(ICE_TILES.block.img, ICE_TILES.block.crop, TILE, TILE);
  WATER_TILES.block.canvas = prerender(WATER_TILES.block.img, WATER_TILES.block.crop, TILE * 4, TILE * 2);
  WATER_TILES.surface.canvas = prerender(WATER_TILES.surface.img, WATER_TILES.surface.crop, 300, 52);
  TOWN_BG.canvas = prerender(TOWN_BG.img, [0, 0, TOWN_BG.img.naturalWidth, TOWN_BG.img.naturalHeight], VIEW_W, VIEW_H);
  // 斬撃を受けた瞬間に光らせるための、白いシルエット
  for (const s of [SHEETS.enemyWalk, SHEETS.enemyFly]) {
    const { naturalWidth: sw, naturalHeight: sh } = s.img;
    s.white = prerender(s.img, [0, 0, sw, sh], sw, sh);
    const g = s.white.getContext('2d');
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, sw, sh);
  }
  ctx.imageSmoothingQuality = 'high';
}
function drawBackground(scroll, bg = BG) {
  const w = bg.canvas.width;
  const offset = Math.round(scroll * BG.parallax);
  for (let i = Math.floor(offset / w); i * w - offset < VIEW_W; i++) {
    const flip = i % 2 === 1;                  // 奇数番目は左右反転して継ぎ目をなくす
    ctx.save();
    ctx.translate(i * w - offset + (flip ? w : 0), 0);
    ctx.scale(flip ? -1 : 1, 1);
    ctx.drawImage(bg.canvas, 0, 0);
    ctx.restore();
  }
}
// 当たり判定ボックス o の底辺中央に、足元中央を合わせて描く（ドローンは中心どうしを合わせる）
function drawSprite(o, dir, sheet, frame, white = false) {
  const s = SHEETS[sheet], k = s.scale ?? SPRITE_SCALE;
  ctx.save();
  ctx.translate(Math.round(o.x + o.w / 2), Math.round(o.y + (o.fly ? o.h / 2 : o.h)));
  ctx.scale(dir * s.faces * k, k);
  ctx.drawImage(white ? s.white : s.img, frame * s.w, 0, s.w, s.h, -s.feet[frame], -s.base, s.w, s.h);
  ctx.restore();
}
// 下に何もない足場（浮き足場）は上面が草、地面につながるものは金属
const isFloating = (c, r) => r < ROWS - 1 && !isTile(c, r + 1);
function drawWorld() {
  ctx.save();
  ctx.translate(-Math.round(camX), -CAM_Y);
  if (isIce()) drawIceTerrain();
  else if (isWater()) drawWaterTerrain();
  else {
    const c0 = toTile(camX);
    for (let r = 0; r < ROWS; r++) {
      for (let c = c0; c <= c0 + VIEW_W / TILE + 1 && c < COLS; c++) {
        if (!isTile(c, r)) continue;
        ctx.drawImage((isFloating(c, r) ? TILES.grass : TILES.metal).canvas, c * TILE, r * TILE);
      }
    }
    for (const h of HINTS) text(h.text, h.x, h.y, 16, '#c9d3e6');
  }


  if (goal) drawTorii(goal, { stage: '#d9482b', stage2: '#3fa9dc', stage3: '#14b4c6' }[area]);
  if (scroll) drawScroll(scroll);
  if (boss) {
    FOES[area].draw(boss);
    drawPhase(boss);
  }
  for (const e of enemies) {
    const sheet = e.fly ? 'enemyFly' : 'enemyWalk', fps = e.fly ? ANIM.flyFps : ANIM.walkFps;
    const frame = Math.floor(e.animT * fps / 60) % SHEETS[sheet].feet.length;
    drawSprite(e, e.dir, sheet, frame, e.stun > ENEMY.stun - 6);
    const top = e.fly ? e.y - 22 : e.y + e.h - 80;          // 残りHP
    const left = e.x + e.w / 2 - e.hp * 6 + 1;
    if (e.hp > 0) rect('#0a1230', left - 1, top - 1, e.hp * 12, 6);          // 縁取り
    for (let i = 0; i < e.hp; i++) rect('#1f6bff', left + i * 12, top, 10, 4);
  }

  drawPlayer(player);
  if (isWater()) drawPools();
  rings.forEach(drawRing);
  if (fireball) drawFireball(fireball);
  shards.forEach(drawShard);
  sparks.forEach(drawSpark);
  ctx.restore();
}
// 水辺の地形。地面は岩、浮き足場と柱は1枚の絵を大きさに合わせて描く
function drawWaterTerrain() {
  const at = (c, r) => STAGE[r]?.[c];
  const { block, pillar, platform } = WATER_TILES;
  const c0 = toTile(camX), c1 = Math.min(COLS - 1, c0 + VIEW_W / TILE + 1);
  for (let r = 0; r < ROWS; r++) {
    for (let c = Math.max(0, c0 - 4); c <= c1; c++) {      // 4: 足場の最大の長さ。左に隠れた端から描く
      const ch = at(c, r);
      if (ch === '#') {
        ctx.drawImage(block.canvas, c % 4 * TILE, at(c, r - 1) === '#' ? TILE : 0, TILE, TILE, c * TILE, r * TILE, TILE, TILE);
      } else if (ch === '=' && at(c - 1, r) !== '=') {
        let n = 1;
        while (at(c + n, r) === '=') n++;
        const w = n * TILE + 8;
        ctx.drawImage(platform.img, ...platform.crop, c * TILE - 4, r * TILE - 4, w, Math.min(56, w * 0.42));
      } else if (ch === 'I' && at(c, r - 1) !== 'I' && !(at(c - 1, r) === 'I' && at(c - 1, r - 1) !== 'I')) {
        let n = 1, h = 1;
        while (at(c + n, r) === 'I' && at(c + n, r - 1) !== 'I') n++;
        while (at(c, r + h) === 'I') h++;
        const [sx, sy, sw, sh] = pillar.crop, w = n * TILE + 10;
        ctx.drawImage(pillar.img, sx, sy, sw, Math.min(sh, sw * h * TILE / w), c * TILE - 5, r * TILE, w, h * TILE + 2);
        ctx.drawImage(platform.img, 83, 190, 1178, 200, c * TILE - 5, r * TILE - 4, w, 18);   // 平らな上面
      }
    }
  }
}
// 水場。ゆれる水面と、その下の半透明の水。凍った列は氷に変わる
function drawPools() {
  const { canvas } = WATER_TILES.surface, c0 = toTile(camX), c1 = Math.min(COLS - 1, c0 + VIEW_W / TILE + 1);
  const deep = ctx.createLinearGradient(0, WATER_Y + 18, 0, STAGE_H);
  deep.addColorStop(0, 'rgba(42,140,205,0.85)');
  deep.addColorStop(1, 'rgba(16,64,150,0.7)');
  const ice = c => frozen.has(c) && waterTime >= frozen.get(c);
  for (let c = c0; c <= c1; c++) {
    if (!isPool(c, 10)) continue;
    const x = c * TILE;
    rect(deep, x, WATER_Y + 18, TILE, STAGE_H - WATER_Y - 18);
    if (!ice(c)) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, WATER_Y - 12, TILE, 70);
      ctx.clip();
      ctx.globalAlpha = 0.88;
      const shift = (waterTime * 0.5) % canvas.width, bob = Math.round(2 * Math.sin(waterTime / 24));
      for (let sx = Math.floor((x + shift) / canvas.width) * canvas.width - shift; sx < x + TILE; sx += canvas.width) {
        ctx.drawImage(canvas, sx, WATER_Y - 8 + bob);
      }
      ctx.restore();
      continue;
    }
    rect('#a9e2fb', x, WATER_Y, TILE, 40);                 // 氷の板
    rect('#ffffff', x, WATER_Y, TILE, 5);
    rect('#d8f4ff', x, WATER_Y + 5, TILE, 7);
    rect('#5fb4e0', x, WATER_Y + 36, TILE, 4);
    ctx.strokeStyle = '#6fc3ea';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const k = c * 17 % 20;                                 // ひびの形を列ごとに変える
    ctx.moveTo(x + 6 + k, WATER_Y + 12);
    ctx.lineTo(x + 14 + k / 2, WATER_Y + 24);
    ctx.lineTo(x + 26 - k / 2, WATER_Y + 35);
    ctx.moveTo(x + 14 + k / 2, WATER_Y + 24);
    ctx.lineTo(x + 38, WATER_Y + 18 + k / 3);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(x + 30, WATER_Y + 12);
    ctx.lineTo(x + 40, WATER_Y + 12);
    ctx.lineTo(x + 30, WATER_Y + 32);
    ctx.lineTo(x + 24, WATER_Y + 32);
    ctx.fill();
    const age = waterTime - frozen.get(c);                 // 凍った瞬間のきらめき
    if (age < 16) {
      ctx.globalAlpha = 1 - age / 16;
      rect('#ffffff', x, WATER_Y - 4 - age, TILE, 8 + age);
      ctx.globalAlpha = 1;
    }
  }
}
// 2段ジャンプの奥義書（巻物）。光りながら、ゆっくり上下する
function drawScroll(s) {
  const x = centerX(s), y = s.y + 20 + 3 * Math.sin(waterTime / 18), glow = 30 + 4 * Math.sin(waterTime / 12);
  const g = ctx.createRadialGradient(x, y, 4, x, y, glow);
  g.addColorStop(0, 'rgba(255,240,160,0.95)');
  g.addColorStop(1, 'rgba(255,200,60,0)');
  disc(g, x, y, glow);
  rect('#6b2f1a', x - 19, y - 13, 38, 26);
  rect('#fff3d0', x - 15, y - 11, 30, 22);
  for (const d of [-1, 1]) {                               // 左右の軸
    rect('#8a1f1f', x + d * 17 - 4, y - 17, 8, 34);
    rect('#ffcf4a', x + d * 17 - 5, y - 19, 10, 4);
    rect('#ffcf4a', x + d * 17 - 5, y + 15, 10, 4);
  }
  ctx.fillStyle = '#c0301f';                               // 上向きの矢印を2つ
  for (const dy of [-5, 3]) {
    ctx.beginPath();
    ctx.moveTo(x - 7, y + dy + 4);
    ctx.lineTo(x, y + dy - 3);
    ctx.lineTo(x + 7, y + dy + 4);
    ctx.fill();
  }
}
// 氷の地形。浮き足場は1枚の絵を横幅に合わせて伸ばし、1列で3段の柱は柱の絵にする
function drawIceTerrain() {
  const image = ({ img, crop }, x, y, w, h) => ctx.drawImage(img, ...crop, x, y, w, h);
  const isPillar = c => [7, 8, 9].every(r => isTile(c, r)) && !isTile(c - 1, 9) && !isTile(c + 1, 9);
  const c0 = toTile(camX), c1 = Math.min(COLS - 1, c0 + VIEW_W / TILE + 1);
  for (let r = 0; r < ROWS; r++) {
    for (let c = Math.max(0, c0 - 3); c <= c1; c++) {      // 3: 足場の最大の長さ。左に隠れた端から描く
      if (!isTile(c, r)) continue;
      if (r > 0 && isFloating(c, r)) {
        if (isTile(c - 1, r)) continue;
        let n = 1;
        while (isTile(c + n, r)) n++;
        image(ICE_TILES.platform, c * TILE - 3, r * TILE, n * TILE + 6, 44);
      } else if (r >= 7 && r <= 9 && isPillar(c)) {
        if (r === 7) image(ICE_TILES.pillar, c * TILE, r * TILE, TILE, 3 * TILE);
      } else ctx.drawImage(ICE_TILES.block.canvas, c * TILE, r * TILE);
    }
  }
  if (area !== 'boss2') return;
  for (let i = 0; i < 9; i++) {                            // 天井のつらら（飾り）
    const h = 46 + i * 29 % 34, w = h * 0.64;
    image(ICE_TILES.icicle, (ROOM.col + 1.6 + i * 2.1) * TILE, TILE, w, h);
  }
}
function drawTorii(g, color) {
  rect(color, g.x + 10, g.y + 12, 12, g.h - 12);
  rect(color, g.x + g.w - 22, g.y + 12, 12, g.h - 12);
  rect(color, g.x - 8, g.y, g.w + 16, 14);
  rect(color, g.x + 2, g.y + 32, g.w - 4, 9);
}
// 主人公と、残像・技の光・斬撃波
function drawPlayer(p) {
  for (const t of trails) {
    ctx.globalAlpha = t.life / 14 * 0.5;
    drawSprite(t, t.dir, 'dash', t.frame);
  }
  ctx.globalAlpha = 1;
  const charge = p.charge >= CHARGE.showFrom && p.hp > 0 ? p.charge / CHARGE.time : 0;
  if (charge) drawChargeAura(p, charge);
  if (!(p.invuln && scene === 'play' && p.invuln % 8 < 4)) {
    ctx.save();
    if (charge) {                                         // 体のふちが光る。満タンで青から金に変わる
      ctx.shadowColor = charge < 1 ? '#1f8bff' : '#ffb000';
      ctx.shadowBlur = charge < 1 ? 6 + charge * 14 : 22 + 8 * Math.sin(sceneTime / 3);
      drawSprite(p, p.dir, p.anim.sheet, p.anim.frame);
    }
    drawSprite(p, p.dir, p.anim.sheet, p.anim.frame);
    ctx.restore();
  }
  if (charge) drawChargeSparks(p, charge);
  if (p.puff) {                                           // 2段ジャンプの足元に広がる輪
    ctx.save();
    ctx.globalAlpha = p.puff / 16;
    for (const [color, width] of [['#1f6bff', 6], ['#ffffff', 3]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.ellipse(p.puffX, p.puffY, 34 - p.puff, 9 - p.puff / 4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (p.skill) drawSkill(p);
  waves.forEach(drawWave);
  blasts.forEach(drawBlast);
}
// 溜めの光の玉。溜まるほど大きく濃くなる
function drawChargeAura(p, charge) {
  const full = charge >= 1, x = centerX(p), y = p.y + p.h / 2 - 8;
  const r = 26 + charge * 26 + (full ? 5 * Math.sin(sceneTime / 3) : 0);
  const g = ctx.createRadialGradient(x, y, 4, x, y, r);
  g.addColorStop(0, full ? 'rgba(255,246,190,0.95)' : `rgba(200,240,255,${0.35 + charge * 0.5})`);
  g.addColorStop(0.55, full ? 'rgba(255,186,30,0.6)' : `rgba(50,140,255,${0.15 + charge * 0.4})`);
  g.addColorStop(1, full ? 'rgba(255,140,0,0)' : 'rgba(30,110,255,0)');
  disc(g, x, y, r);
}
// 体に吸いこまれる光の粒。満タンでは、下から立ちのぼる
function drawChargeSparks(p, charge) {
  const full = charge >= 1, x = centerX(p), y = p.y + p.h / 2 - 8;
  for (let i = 0; i < 10; i++) {
    const t = (sceneTime / (full ? 26 : 34) + i * 0.37) % 1, a = i * 2.4;
    const px = full ? x + Math.sin(a) * 30 : x + Math.cos(a) * 58 * (1 - t);
    const py = full ? p.y + p.h - t * 84 : y + Math.sin(a) * 50 * (1 - t);
    const r = full ? 4.5 * (1 - t) : 1.5 + 2.5 * charge * t;
    disc(full ? '#e07a00' : '#1467d8', px, py, r + 1.5);
    disc(full ? '#fff3b0' : '#d8f4ff', px, py, r);
  }
}
// 金色の大きな三日月と、後ろに引く光の帯
function drawBlast(b) {
  const half = b.h / 2, front = b.w / 2, grow = Math.min(1, 0.6 + b.t * 0.1);
  ctx.save();
  ctx.translate(centerX(b), b.y + half);
  ctx.scale(b.dir * grow, grow);
  ctx.globalAlpha = 0.55;
  for (const [y, len] of [[-26, 46], [-10, 78], [8, 64], [24, 40]]) rect('#ffb52e', -front - len + 20, y, len, 4);
  const shapes = [[-22, 0.4, 1, '#ffcf5a', -14], [0, 1, 1, '#d9480f', 4], [0, 1, 0.9, '#ffb52e', 9], [0, 1, 0.76, '#fff8d8', 14]];
  for (const [dx, alpha, k, color, inner] of shapes) {
    const back = -front + 4 + (1 - k) * 20 + dx, tip = front - (1 - k) * 22 + dx;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(back, -half * k);
    ctx.quadraticCurveTo(tip * 2 - back, 0, back, half * k);          // 弧の先端がちょうど判定の前の端に届く
    ctx.quadraticCurveTo(inner * 2 - back, 0, back, -half * k);
    ctx.fill();
  }
  ctx.restore();
}
// 技の光と土煙。判定の範囲に合わせて描く
function drawSkill(p) {
  const k = p.skill, box = skillBox(p);
  if (!box) return;
  ctx.save();
  if (k.kind === 'rise') {                                // 前方から頭上へ斬り上げる弧
    ctx.translate(centerX(p), box.y + box.h);
    ctx.scale(p.dir, 1);
    for (const [color, inner] of [['#1f6bff', 0.6], ['#8fdcff', 0.66], ['#ffffff', 0.78]]) {
      const edge = color === '#1f6bff' ? 0 : 3;
      ctx.globalAlpha = Math.min(1, 0.25 - p.vy / 11);    // 頂点に近づくほど薄く
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(box.w * 0.55, 0);
      ctx.quadraticCurveTo((box.w - edge) * 1.25, -box.h * 0.85, 4, -box.h + edge);
      ctx.quadraticCurveTo(box.w * inner * 1.2, -box.h * 0.7, box.w * 0.55, 0);
      ctx.fill();
    }
  } else if (k.phase === 'fall') {                        // 剣先の光と、上へ流れる線
    const x = centerX(p), top = p.y - 34;
    ctx.globalAlpha = 0.7;
    for (const [dx, len] of [[-16, 40], [-6, 64], [8, 54], [18, 34]]) rect('#8fdcff', x + dx, top - len, 3, len);
    ctx.globalAlpha = 0.9;
    for (const [color, w] of [['#1f6bff', box.w / 2], ['#ffffff', box.w / 2 - 5]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x - w, box.y - 6);
      ctx.lineTo(x + w, box.y - 6);
      ctx.lineTo(x, box.y + box.h - (box.w / 2 - w));
      ctx.fill();
    }
  } else {                                                // 前方へ走る衝撃波と土煙
    const t = k.t / DIVE.land, foot = box.y + box.h, near = p.dir > 0 ? box.x : box.x + box.w;
    const run = box.w * Math.min(1, 0.45 + t);
    ctx.globalAlpha = 1 - t * 0.8;
    for (const [color, h, inset] of [['#1f6bff', box.h, 0], ['#dff4ff', box.h - 5, 4]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(near, foot);
      ctx.quadraticCurveTo(near + p.dir * run * 0.7, foot - 4, near + p.dir * (run - inset), foot - h);
      ctx.lineTo(near + p.dir * (run - inset), foot);
      ctx.fill();
    }
    for (let i = 0; i < 6; i++) disc(i % 2 ? '#cbb994' : '#e6d9bd', near + p.dir * run * i / 5, foot - 4 - t * (6 + i * 7 % 13), 5 + t * 4);
  }
  ctx.restore();
}
function disc(color, x, y, r) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
// ボスの状態から [シート, コマ] を決める
function bossPose(b) {
  if (b.state === 'dying') return ['bossMove', 3];
  if (b.hurtPose) return ['bossMove', 2];
  switch (b.state) {
    case 'walk': return ['bossMove', Math.floor(b.t / ANIM.bossStepHold) % 2];
    case 'windup': return ['bossAttack', 0];
    case 'claw': return ['bossAttack', 1];
    case 'aim': case 'fire': return ['bossAttack', 2];
    case 'recover': case 'cool': return ['bossMove', 3];   // 膝をつく
    case 'heal': return ['bossAttack', 3];
    default: return ['boss', 0];                     // 待機・カットイン
  }
}
function drawBoss(b) {
  const x = centerX(b), foot = b.y + b.h;
  if (b.state === 'heal') {                          // 足元から緑の光が立ちのぼる
    const pulse = 0.5 + 0.2 * Math.sin(b.t / 4);
    const glow = ctx.createRadialGradient(x, foot - 65, 10, x, foot - 65, 115);
    glow.addColorStop(0, `rgba(150,255,130,${pulse + 0.2})`);
    glow.addColorStop(1, 'rgba(90,255,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 115, foot - 180, 230, 230);
  }
  const [sheet, frame] = bossPose(b);
  if (b.state === 'dying') {
    ctx.globalAlpha = 1 - b.t / BOSS.death;
    drawSprite(b, b.dir, sheet, frame);
    ctx.globalAlpha = 1;
    return;
  }
  drawSprite(b, b.dir, sheet, frame);
  if (b.state === 'heal') {
    for (let i = 0; i < 12; i++) {
      const rise = (b.t * 2 + i * 37) % 150;
      ctx.globalAlpha = 1 - rise / 150;
      rect('#caffb0', x - 60 + i * 53 % 120, foot - rise, 5, 5);
    }
    ctx.globalAlpha = 1;
  }
  const box = clawBox(b);                            // 斬撃の光。実際に当たる範囲いっぱいに描く
  if (box) {
    const near = b.dir > 0 ? box.x : box.x + box.w, far = b.dir > 0 ? box.x + box.w : box.x;
    const bulge = far + (far - near), bottom = box.y + box.h;   // 弧の先端がちょうど far に届く
    ctx.globalAlpha = 0.9 - b.t / BOSS.claw.active * 0.4;
    ctx.fillStyle = '#9dff7a';
    ctx.beginPath();
    ctx.moveTo(near, box.y);
    ctx.quadraticCurveTo(bulge, box.y + box.h / 2, near, bottom);
    ctx.quadraticCurveTo(bulge - (far - near) * 0.7, box.y + box.h / 2, near, box.y);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
// 前へふくらんだ三日月。濃い青の縁、薄い水色、白い芯の順に重ね、飛ぶほど薄くなる
function drawWave(w) {
  const crescent = (color, half, back, front, inner, edge) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(back, -half);
    ctx.quadraticCurveTo(front * 2 - back, 0, back, half);      // 弧の先端がちょうど front に届く
    ctx.quadraticCurveTo(inner * 2 - back, 0, back, -half);
    if (edge) {                                                 // 三日月の外側に2px見える縁
      ctx.strokeStyle = edge;
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.fill();
  };
  ctx.save();
  ctx.translate(centerX(w), w.y + w.h / 2);
  ctx.scale(w.dir, 1);
  ctx.globalAlpha = 0.35 * (1 - w.moved / WAVE.reach * 0.6);
  crescent('#8fdcff', 17, -26, 8, -6);                          // 残像
  ctx.globalAlpha = 1 - w.moved / WAVE.reach * 0.5;
  crescent('#8fdcff', 21, -16, 17, 1, '#1f6bff');
  crescent('#ffffff', 17, -11, 14, 5);
  ctx.restore();
}
function drawFireball(f) {
  const x = centerX(f), y = f.y + f.h / 2, flick = f.moved % 13 < 6 ? 1 : 0;
  ctx.globalAlpha = 0.4;
  disc('#4be35a', x - f.dir * 14, y, 9 + flick);
  ctx.globalAlpha = 1;
  disc('#1f8f3a', x, y, 13);
  disc('#6dff6a', x, y, 10 + flick);
  disc('#f2ffd8', x + f.dir * 2, y, 5);
}
function ninjaPoseName(b) {
  if (b.state === 'dying') return b.y + b.h < NINJA_FLOOR ? 'hurt' : b.t < NINJA.downAt ? 'down1' : 'down2';
  if (b.hurtPose) return 'hurt';
  switch (b.state) {
    case 'leap': return b.t < 20 ? 'jump' : 'aircurl';
    case 'ceiling': case 'hang': return 'ceiling';
    case 'drop': return 'drop';
    case 'windup': return 'jump';                    // 片腕を振り上げる
    case 'land': return b.t < 10 ? 'crouch' : 'down1';
    case 'recover': return 'down1';                  // 腕を垂らして前かがみ
    case 'ready': return 'crouch';
    case 'skate': return Math.abs(b.vx) < 1 ? 'crouch' : `skate${Math.floor(b.t / 6) % 4 + 1}`;
    case 'throw': {
      const { windup, active } = NINJA.throwing;
      return b.t < windup ? 'throw1' : b.t < windup + active ? 'throw2' : 'down1';
    }
    case 'claw': return 'claw';
    case 'wallJump': return 'jump';
    case 'cling': return 'wallcling';
    case 'kick': return b.t < 14 ? 'wallkick' : b.t < 40 ? 'dive' : 'aircurl';
    default: return 'idle';
  }
}
function drawNinja(b) {
  const name = ninjaPoseName(b), { img, anchor, pad } = NINJA_POSES[name];
  const w = img.naturalWidth, h = img.naturalHeight, k = NINJA.scale;
  let x = centerX(b), y = b.y + b.h, ax = w / 2, ay = h - pad;      // foot
  if (b.state === 'cling' && name === 'hurt') x += b.dir * 32;      // 壁の向こうへはみ出さないように
  if (anchor === 'mid') { y = b.y + b.h / 2; ay = h / 2; }
  if (anchor === 'top') { y = b.y; ay = pad; }
  if (anchor === 'wall') { x = b.dir < 0 ? b.x + b.w : b.x; y = b.y + b.h / 2; ax = w - pad; ay = h / 2; }
  ctx.save();
  if (b.state === 'dying') ctx.globalAlpha = Math.min(1, (NINJA.death - b.t) / 50);
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(-b.dir * k, k);
  ctx.drawImage(img, -ax, -ay);
  ctx.restore();
  const box = ninjaClawBox(b);                       // 爪の軌跡。実際に当たる範囲いっぱいに描く
  if (box) {
    const near = b.dir > 0 ? box.x : box.x + box.w, far = b.dir > 0 ? box.x + box.w : box.x;
    ctx.save();
    ctx.globalAlpha = 0.9 - b.t / NINJA.claw.active * 0.4;
    for (const [color, g] of [['#1f6bff', 0], ['#e6f8ff', 5]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(near, box.y + g);
      ctx.quadraticCurveTo(far * 2 - near - b.dir * g * 2, box.y + box.h / 2, near, box.y + box.h - g);
      ctx.quadraticCurveTo(near + (far - near) * 1.3, box.y + box.h / 2, near, box.y + g);
      ctx.fill();
    }
    ctx.restore();
  }
}
// 進む向きにとがった氷片
function drawShard(s) {
  ctx.save();
  ctx.translate(centerX(s), s.y + s.h / 2);
  ctx.rotate(Math.atan2(s.vy, s.vx));
  for (const [color, a, b] of [['#12408f', 19, 10], ['#5cc8ff', 16, 7], ['#f2fcff', 9, 3]]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(a, 0);
    ctx.lineTo(0, -b);
    ctx.lineTo(-a * 0.8, 0);
    ctx.lineTo(0, b);
    ctx.fill();
  }
  ctx.restore();
}
function drawSpark(s) {
  const r = 8 + (14 - s.life) * 2;
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.globalAlpha = s.life / 14;
  ctx.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = i % 2 ? '#ff9d2e' : '#fff3b0';
    ctx.beginPath();
    ctx.moveTo(r * 0.4, 0);
    ctx.lineTo(r, 0);
    ctx.stroke();
  }
  ctx.restore();
}
function jumanPoseName(b) {
  if (b.state === 'dying') return b.y + b.h < NINJA_FLOOR || b.t < JUMAN.downAt ? 'hurt' : 'down';
  if (b.state === 'slash') return 'slash';
  if (b.hurtPose) return 'hurt';
  if (b.state === 'aim') return 'aim';
  if (b.state === 'fire') return b.t % JUMAN.ring.gap < 14 ? 'fire' : 'aim';
  if (['wait', 'intro', 'windup'].includes(b.state)) return 'idle';
  if (b.state === 'cool' || b.state === 'recover') return b.y + b.h > NINJA_FLOOR - 12 ? 'idle' : 'hover';
  return b.state === 'retreat' || Math.abs(b.vy) > 1.8 ? 'jump' : 'hover';
}
function drawJuman(b) {
  const name = jumanPoseName(b), { img, foot } = JUMAN_POSES[name], k = JUMAN.scale;
  const face = name === 'slash' || b.state === 'windup' ? -b.dir : b.dir;   // 構えは、背中側の刃を相手へ向ける。斬る絵は、刃の軌跡が背中側にあるので、向きを逆にして相手へ向ける
  ctx.save();
  if (b.state === 'dying') ctx.globalAlpha = Math.min(1, (JUMAN.death - b.t) / 50);
  ctx.translate(Math.round(centerX(b)), Math.round(b.y + b.h));
  ctx.scale(face * k, k);
  ctx.drawImage(img, -img.naturalWidth / 2, -foot);
  ctx.restore();
  const box = jumanBladeBox(b);                            // 刃の軌跡。実際に当たる範囲いっぱいに描く
  if (!box) return;
  const near = b.dir > 0 ? box.x : box.x + box.w, far = b.dir > 0 ? box.x + box.w : box.x;
  ctx.save();
  ctx.globalAlpha = 0.9 - b.t / JUMAN.slash.active * 0.4;
  for (const [color, g] of [['#0f8f96', 0], ['#dffff6', 5]]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(near, box.y + g);
    ctx.quadraticCurveTo(far * 2 - near - b.dir * g * 2, box.y + box.h / 2, near, box.y + box.h - g);
    ctx.quadraticCurveTo(near + (far - near) * 1.3, box.y + box.h / 2, near, box.y + g);
    ctx.fill();
  }
  ctx.restore();
}
// 音波の輪。進む向きに3重に広がる
function drawRing(r) {
  const y = r.y + r.h / 2, grow = Math.min(1, 0.45 + r.t * 0.08);
  ctx.save();
  for (const [back, size, alpha] of [[16, 0.7, 0.45], [8, 0.85, 0.7], [0, 1, 1]]) {
    ctx.globalAlpha = alpha;
    for (const [color, width] of [['#a63a00', 8], ['#ffb52e', 5], ['#fff6c8', 2]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.ellipse(centerX(r) - r.dir * back, y, 9 * size * grow, (r.h / 2 - 3) * size * grow, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}
// 攻撃の段を見せる演出。予備動作は攻撃ごとに形と色が違う光、隙は頭の上の汗
const CUES = {                   // [形, 色, 体の中心から前へ, 足元から上へ]
  claw: ['glint', '#8dff5a', 48, 92], fire: ['orb', '#ff9a2e', 58, 80],
  throw: ['crystal', '#5cc8ff', 60, 106], swipe: ['glint', '#4aa8ff', 66, 108],
  ring: ['rings', '#ffb52e', 50, 100], blade: ['glint', '#d07bff', 54, 88],
};
function drawPhase(b) {
  const now = attackPhase(b);
  if (!now || now.phase === 'strike') return;
  const { kind, phase, k } = now, x = centerX(b), foot = b.y + b.h;
  ctx.save();
  if (phase === 'recover') {                               // 息切れの汗
    const top = b.state === 'hang' ? foot + 6 : foot - Math.min(b.h, 116) - 6;
    for (let i = 0; i < 3; i++) {
      const t = (k * 3 + i / 3) % 1, dx = (i - 1) * 20;
      ctx.globalAlpha = 1 - t;
      for (const [color, r] of [['#12408f', 6], ['#d8f4ff', 4]]) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x + dx * (1 + t * 0.8), top - 18 * Math.sin(t * Math.PI) + 4, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === 'fan') {                             // 撃つ3方向へ、氷の粒が育つ
    for (const a of [-1, 0, 1]) drawCrystal(x, b.y + 100, Math.PI / 2 + a * NINJA.shot.spread, 18 + 8 * k, k);
  } else if (kind === 'drop') {                            // 落ちる場所の床に印。縮んで重なったときに落ちてくる
    for (const [color, w] of [['#5a0d16', 9], ['#ff4a4a', 5]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      for (const r of [34, 34 + 60 * (1 - k)]) {
        ctx.beginPath();
        ctx.ellipse(x, NINJA_FLOOR - 4, r, r * 0.22, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  } else {
    const [shape, color, front, up] = CUES[kind];
    drawCue(shape, color, x + b.dir * front, foot - up, k, b.dir);
  }
  ctx.restore();
}
function drawCue(shape, color, x, y, k, dir) {
  const line = (r, width, stroke) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.4, r, 0, 0, Math.PI * 2);
    ctx.stroke();
  };
  if (shape === 'crystal') { drawCrystal(x, y, dir > 0 ? 0 : Math.PI, 0, k * 1.3); return; }
  if (shape === 'rings') {                                 // 外から3重の輪が、ラッパの口へ縮んで集まる
    for (let i = 0; i < 3; i++) {
      const r = 8 + 40 * (1 - (k * 2 + i / 3) % 1);
      line(r, 7, '#a63a00');
      line(r, 4, color);
    }
    return;
  }
  if (shape === 'orb') {                                   // 火の粉が集まり、玉がふくらむ
    const r = 5 + 15 * k;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + k * 3, d = r + 34 * (1 - (k * 3 + i / 8) % 1);
      rect('#ffe27a', x + Math.cos(a) * d - 2, y + Math.sin(a) * d - 2, 5, 5);
    }
    disc('#a63a00', x, y, r + 3);
    disc(color, x, y, r);
    disc('#fff6c8', x, y, r * 0.5);
    return;
  }
  const r = 12 + 30 * k;                                   // 刃先で光る十字の星。だんだん大きくなる
  ctx.translate(x, y);
  ctx.rotate(k * Math.PI / 2);
  for (const [fill, size, thin] of [[color, r, 7], ['#ffffff', r * 0.65, 4]]) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, d = i % 2 ? thin : size;
      ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    ctx.fill();
  }
}
function drawCrystal(x, y, angle, away, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.translate(away, 0);
  ctx.scale(size, size);
  drawShard({ x: 0, y: 0, w: 0, h: 0, vx: 1, vy: 0 });
  ctx.restore();
}
// 登場カットイン：立ち絵と名前の帯
const CUTIN = {
  boss: { back: 'rgba(6,28,18,0.88)', line: '#6dff6a', name: '#d6ffc4', bar: '#59d957', img: PORTRAIT },
  boss2: { back: 'rgba(6,20,44,0.88)', line: '#7fd8ff', name: '#d8f4ff', bar: '#5cc8ff', img: NINJA_POSES.idle },
  boss3: { back: 'rgba(26,12,52,0.88)', line: '#ffc83a', name: '#f0e2ff', bar: '#a97bff', img: JUMAN_POSES.idle, flip: true },
};
function drawCutin(t) {
  const top = 90, h = 200;
  const { back, line, name, img, flip } = CUTIN[area];
  const slide = Math.max(0, 1 - t / 12) + Math.max(0, (t - (BOSS.intro - 10)) / 10);   // 入りと抜け
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, VIEW_W, h);
  ctx.clip();
  ctx.globalAlpha = 1 - Math.min(1, slide);
  rect(back, 0, top, VIEW_W, h);
  rect(line, 0, top, VIEW_W, 4);
  rect(line, 0, top + h - 4, VIEW_W, 4);
  ctx.globalAlpha = 1;
  const pic = img.img, w = 250;
  ctx.save();
  ctx.translate(735 + slide * 400, top + 8);
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(pic, -w / 2, 0, w, w * pic.naturalHeight / pic.naturalWidth);
  ctx.restore();
  text(bossSpec().name, 330 - slide * 700, top + 122, 60, name);
  ctx.restore();
}
function drawBossHud(b) {
  const w = 400, x = (VIEW_W - w) / 2;
  const spec = bossSpec(), { name, bar } = CUTIN[area];
  text(spec.name, VIEW_W / 2, 492, 18, name);
  rect('#000', x - 2, 500, w + 4, 20);
  rect('#6b2020', x, 502, w, 16);
  rect(b.healed ? '#ffb13b' : bar, x, 502, w * Math.max(0, b.hp) / spec.hp, 16);
}
function drawHud() {
  text('HP', 20, 37, 18, '#fff', 'left');
  rect('#000', 52, 20, 204, 22);
  const w = 200 / HURT.maxHp;
  for (let i = 0; i < player.hp; i++) rect(player.hp <= 3 ? '#ff5a4a' : '#5fd66a', 54 + i * w, 22, w - 2, 18);
}
function drawPadCorner() {
  const label = padName ? `PAD: ${padName}${padStandard ? '' : '（非標準配列）'}` : 'PAD: 未接続';
  text(label, VIEW_W - 14, 24, 12, padName ? '#9fe8a8' : '#98a1b3', 'right', 420);
}
function drawOverlay(title, color, line, note) {
  rect('rgba(0,0,0,0.6)', 0, 0, VIEW_W, VIEW_H);
  text(title, VIEW_W / 2, 250, 52, color);
  text(line, VIEW_W / 2, note ? 345 : 310, 20);
  if (note) text(note, VIEW_W / 2, 302, 26, '#d6ffc4');
}
function drawPause(retry) {
  drawOverlay('ポーズ', '#fff', '');
  drawMenu(['再開', 'ボタン設定'], 310);
  const pad = padButtons.attack === null ? '' : `（パッドは ${buttonLabel(padButtons.attack)}）`;
  text(`↑ ↓ で えらぶ　　${confirmKeys('Enter', 'Start')} で けってい`, VIEW_W / 2, 392, 17);
  text(`${retry}X${pad}でステージ選択へ`, VIEW_W / 2, 422, 17);
}
function drawTitle() {
  drawBackground(0);
  rect('rgba(8,10,18,0.68)', 0, 0, VIEW_W, VIEW_H);
  text('サムライレンジャー', VIEW_W / 2, 120, 56, '#ff5a4a');
  const rows = [
    ['', 'キーボード', 'ゲームパッド'],
    ['移動', '← → ／ A D', '左スティック ／ 十字キー'],
    ['ジャンプ', 'Z ／ K', buttonLabel(padButtons.jump)],
    ['斬撃', 'X ／ J', buttonLabel(padButtons.attack)],
    ['技（街で習得）', '↑ ↓ ＋ 斬撃', '↑ ↓ ＋ 斬撃'],
    ['チャージ（街で習得）', '斬撃を 長おし', '斬撃を 長おし'],
    ['ダッシュ', 'C ／ L', buttonLabel(padButtons.dash)],
    ['ひっさつわざ', '―', `${buttonLabel(padButtons.special)}（準備中）`],
    ['ポーズ', 'Enter', 'Start'],
    ['リトライ', 'R', 'Start（ゲームオーバー時）'],
  ];
  rows.forEach((row, i) => {
    const y = 176 + i * 25, color = i ? '#fff' : '#98a1b3';
    text(row[0], 166, y, 17, '#ffe27a', 'left');
    text(row[1], 360, y, 17, color, 'left');
    text(row[2], 520, y, 17, color, 'left');
  });
  const pad = padName
    ? `接続中のゲームパッド：${padName}${padStandard ? '' : '（非標準配列）'}`
    : 'ゲームパッド：未接続（接続してボタンを押すと認識します）';
  text(pad, VIEW_W / 2, 425, 16, padName ? '#9fe8a8' : '#98a1b3', 'center', 900);
  drawMenu(['ゲームスタート', 'ボタン設定'], 460);
  text(`↑ ↓ で えらぶ　　${confirmKeys('Enter', 'Z', 'Start')} で けってい`, VIEW_W / 2, 524, 14);
  text('BGM：hitoshi by Senses Circuit', VIEW_W - 14, VIEW_H - 14, 12, '#c9d3e6', 'right');
}
function drawMenu(items, y) {
  items.forEach((name, i) => {
    const on = i === menuIndex;
    text(on ? `▶ ${name}` : name, VIEW_W / 2, y + i * 32, 22, on ? '#ffe27a' : '#98a1b3');
  });
}
function drawPadConfig() {
  drawBackground(0);
  rect('rgba(8,10,18,0.78)', 0, 0, VIEW_W, VIEW_H);
  text('ボタン設定', VIEW_W / 2, 80, 38, '#ffe27a');
  text('ゲームパッドの ボタンを 変えられます（十字キーと ポーズは 変えられません）', VIEW_W / 2, 116, 15, '#c9d3e6');
  PAD_ITEMS.forEach(({ action, name }, i) => {
    const y = 172 + i * 44, on = i === padIndex, color = on ? '#ffe27a' : '#fff';
    if (on) rect('rgba(255,226,122,0.16)', 210, y - 29, 540, 40);
    text(on ? `▶ ${name}` : name, on ? 226 : 252, y, 22, color, 'left');
    if (!action) return;
    const n = padButtons[action], label = PAD_LABELS[n];
    if (capture !== action) text(n === null ? 'なし' : `ボタン ${n}${label ? `（${label}）` : ''}`, 500, y, 22, color, 'left');
    else if (sceneTime % 40 < 28) text('ボタンを押してください', 500, y, 22, '#ff8a6a', 'left');
  });
  if (padNote) text(padNote, VIEW_W / 2, 452, 18, '#ffb13b');
  text(capture
    ? (padName ? 'パッドのボタンを 押してください　　Esc で キャンセル' : 'パッドが つながっていません　　Esc で キャンセル')
    : `↑ ↓ で えらぶ　　${confirmKeys('Enter', 'Start')} で けってい　　Esc で もどる`, VIEW_W / 2, 496, 18);
}
// ステージ選択：1本の道と、ボス1から先の2つのルート
function drawMap() {
  drawBackground(0);
  rect('rgba(8,10,18,0.55)', 0, 0, VIEW_W, VIEW_H);
  text('ステージ選択', VIEW_W / 2, 58, 36, '#ffe27a');
  for (const [outline, width] of [[true, 18], [false, 12]]) {   // 道。ボス1で二またに分かれる
    for (const n of MAP_NODES.slice(1)) {
      const from = MAP_NODES[n.from];
      ctx.strokeStyle = outline ? '#0a1230' : n.open() ? '#e8c98a' : '#6b7180';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(n.x, n.y);
      ctx.stroke();
    }
  }
  MAP_NODES.forEach((n, i) => {
    const open = n.open(), y = n.y;
    disc(i === mapIndex ? '#ffe27a' : '#0a1230', n.x, y, 48);
    disc(open ? { town: '#4f9d69', stage: '#3f7fc4', boss: '#8c4bb0', stage2: '#2c5f9e', boss2: '#33408f', stage3: '#1c7f86', boss3: '#5b3a9e' }[n.area] : '#565c68', n.x, y, 42);
    if (open) drawNodeIcon(n.area, n.x, y);
    else drawLock(n.x, y);
    text(n.name, n.x, y + 76, 22, open ? '#fff' : '#98a1b3');
    if (n.clear && save[n.clear]) text('クリア！', n.x, y + 99, 17, '#ffe27a');
  });
  const node = MAP_NODES[mapIndex];
  const hop = Math.abs(Math.sin(sceneTime / 14)) * 6;
  drawSprite({ x: node.x, y: node.y - 54 - hop, w: 0, h: 0 }, 1, 'idle', Math.floor(sceneTime * ANIM.idleFps / 60) % 4);
  text(node.open() ? `← → ↑ ↓ で えらぶ　　${confirmKeys('Enter', 'Z')} で はいる` : node.hint, VIEW_W / 2, 516, 20, node.open() ? '#fff' : '#ffb13b');
  text('データをけす（キーボードX）', 14, VIEW_H - 12, 12, '#c9d3e6', 'left');
  if (erasing) drawOverlay('データを けしますか？', '#ff5a4a', 'Enter ／ Z で けす　　X で やめる', 'おぼえた技と クリアの記録が なくなります');
}
function drawNodeIcon(kind, x, y) {
  if (kind === 'town') {                                  // 家
    rect('#f2e6cc', x - 17, y - 4, 34, 24);
    rect('#6b4a2f', x - 5, y + 5, 10, 15);
    ctx.fillStyle = '#3a4a63';
    ctx.beginPath();
    ctx.moveTo(x - 27, y - 3);
    ctx.lineTo(x, y - 25);
    ctx.lineTo(x + 27, y - 3);
    ctx.fill();
  } else if (kind.startsWith('stage')) {                  // 鳥居
    const color = { stage: '#ff6a4a', stage2: '#8fe0ff', stage3: '#7dffd8' }[kind];
    rect(color, x - 25, y - 21, 50, 7);
    rect(color, x - 19, y - 8, 38, 5);
    rect(color, x - 16, y - 16, 6, 38);
    rect(color, x + 10, y - 16, 6, 38);
  } else if (kind === 'boss2') {                          // フリーズ忍者の顔（とがった笠と目）
    ctx.fillStyle = '#d8f4ff';
    ctx.beginPath();
    ctx.moveTo(x - 32, y - 14);
    ctx.lineTo(x, y - 22);
    ctx.lineTo(x + 32, y - 14);
    ctx.lineTo(x + 13, y + 4);
    ctx.lineTo(x, y + 22);
    ctx.lineTo(x - 13, y + 4);
    ctx.fill();
    rect('#14204a', x - 13, y - 5, 26, 8);
    rect('#5cc8ff', x - 9, y - 3, 6, 4);
    rect('#5cc8ff', x + 3, y - 3, 6, 4);
  } else if (kind === 'boss3') {                          // ジューマンの顔（紫のかぶとと、金の角）
    disc('#7a55d8', x, y + 2, 21);
    ctx.fillStyle = '#ffc83a';
    ctx.beginPath();
    ctx.moveTo(x - 30, y - 24);
    ctx.lineTo(x, y - 4);
    ctx.lineTo(x + 30, y - 24);
    ctx.lineTo(x, y + 6);
    ctx.fill();
    rect('#ff4a3a', x - 13, y + 5, 10, 5);
    rect('#ff4a3a', x + 3, y + 5, 10, 5);
    rect('#f2f4fa', x - 6, y + 13, 12, 7);
  } else {                                                // ボスの顔（目と口）
    disc('#59d957', x, y, 24);
    ctx.fillStyle = '#10261a';
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + d * 4, y - 1);
      ctx.lineTo(x + d * 17, y - 10);
      ctx.lineTo(x + d * 15, y + 2);
      ctx.fill();
    }
    rect('#10261a', x - 10, y + 9, 20, 4);
  }
}
function drawLock(x, y) {
  ctx.strokeStyle = '#c9ced8';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(x, y - 6, 10, Math.PI, 0);
  ctx.stroke();
  rect('#c9ced8', x - 16, y - 5, 32, 24);
  rect('#3a404c', x - 2, y + 2, 4, 10);
}
function drawTown() {
  ctx.save();
  ctx.translate(0, -Math.round(TOWN.talkBox * talkPan));
  ctx.drawImage(TOWN_BG.canvas, 0, 0);
  const pose = !talk ? 0 : talk.learnT ? 2 : 1;
  drawSprite({ x: TOWN.masterX, y: TOWN.floor, w: 0, h: 0 }, centerX(player) > TOWN.masterX ? 1 : -1, 'master', pose);
  if (nearMaster() && !talk) text('！', TOWN.masterX, TOWN.floor - 94 - Math.abs(Math.sin(sceneTime / 10)) * 5, 34, '#ffe27a');
  drawPlayer(player);
  if (!talk) text('← ステージ選択へ', 14, 395, 16, '#fff', 'left');
  ctx.restore();
  if (talkPan) drawTalk(talk && !talk.learnT ? talk.lines[talk.i] : '');
  if (talk?.learnT) {
    rect('rgba(0,0,0,0.55)', 0, 190, VIEW_W, 130);
    text(`${SKILL_NAMES[talk.learn]} を おぼえた！`, VIEW_W / 2, 274, 54, '#ffe27a');
  }
}
function drawTalk(line) {
  const x = 20, w = VIEW_W - 40, h = TOWN.talkBox, y = VIEW_H - Math.round(h * talkPan);
  rect('#10152a', 0, y, VIEW_W, h);
  rect('#ffe27a', 0, y, VIEW_W, 3);
  text('師匠', x + 24, y + 32, 18, '#ffe27a', 'left');
  wrapText(line, w - 60, 23).forEach((str, i) => text(str, x + 24, y + 66 + i * 34, 23, '#fff', 'left'));
  if (line && sceneTime % 40 < 26) text('▼', x + w - 24, y + h - 14, 16, '#ffe27a');
}
// 幅に収まるように折り返す。行の頭に句読点や閉じかっこを置かない
function wrapText(str, maxW, size) {
  ctx.font = `bold ${size}px ${FONT}`;
  const lines = [''];
  for (const ch of str) {
    if (ctx.measureText(lines.at(-1) + ch).width > maxW && !'。、』」！？'.includes(ch)) lines.push('');
    lines[lines.length - 1] += ch;
  }
  return lines.map(l => l.trim());
}
function draw() {
  if (scene === 'title') drawTitle();
  else if (scene === 'pad') drawPadConfig();
  else if (scene === 'map') drawMap();
  else if (area === 'town') {
    drawTown();
    if (scene === 'pause') drawPause('');
  } else {
    drawBackground(camX, isIce() ? ICE_BG : isWater() ? WATER_BG : BG);
    drawWorld();
    if (boss && boss.state === 'intro') drawCutin(boss.t);
    if (inBattle(boss) || (boss && boss.state === 'dying')) drawBossHud(boss);
    if (notice) {
      rect('rgba(0,0,0,0.6)', 0, 120, VIEW_W, 130);
      text('2段ジャンプ を おぼえた！', VIEW_W / 2, 186, 48, '#ffe27a');
      text('空中で もう1回 ジャンプボタンを おすと、さらに高く とべるぞ', VIEW_W / 2, 228, 20);
    }
    if (scene === 'pause') drawPause('R でリトライ　　');
    if (scene === 'gameover') drawOverlay('ゲームオーバー', '#ff5a4a', 'R ／ Start でリトライ');
    if (scene === 'clear') drawOverlay(isBossRoom() ? 'ボスを たおした！' : `${areaNode().name} クリア！`, '#ffe27a', `${confirmKeys('Enter', 'Z')} でステージ選択へ`);
    drawHud();
  }
  drawPadCorner();
}

// ===== メインループ =====
let lastTime = 0, acc = 0;
function frame(now) {
  let dt = Math.min(now - lastTime, 100);      // 復帰直後の早送りを防ぐ
  lastTime = now;
  if (Math.abs(dt - STEP_MS) < 1.5) dt = STEP_MS;   // 60Hz画面での微小なゆれを吸収
  acc += dt;
  pollGamepads();
  while (acc >= STEP_MS - EPS) {
    step();
    acc -= STEP_MS;
  }
  updateBgm();
  draw();
  requestAnimationFrame(frame);
}
resetGame();
new Set(Object.values(BGM.tracks).flat().filter(Boolean)).forEach(loadBgm);   // 完了を待たずにゲームは始まる
rect('#0b0d12', 0, 0, VIEW_W, VIEW_H);
text('読み込み中…', VIEW_W / 2, VIEW_H / 2, 22);
Promise.all([...Object.values(SHEETS), ...Object.values(TILES), ...Object.values(ICE_TILES), ...Object.values(NINJA_POSES), ...Object.values(WATER_TILES), ...Object.values(JUMAN_POSES), BG, ICE_BG, WATER_BG, TOWN_BG, PORTRAIT].map(loadImage)).then(() => {
  prepareAssets();
  pressed.clear();                             // 読み込み中の入力は捨てる
  requestAnimationFrame(t => { lastTime = t; requestAnimationFrame(frame); });
}, err => {
  rect('#0b0d12', 0, 0, VIEW_W, VIEW_H);
  text(`素材を読み込めませんでした：${err.message}`, VIEW_W / 2, VIEW_H / 2, 20, '#ff5a4a');
});
