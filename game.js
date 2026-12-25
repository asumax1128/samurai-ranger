'use strict';
// サムライレンジャー 段階7：BGM（ゴールは仮の色ブロック）

// ===== 調整用パラメータ（単位：px, フレーム, px/フレーム） =====
const VIEW_W = 960, VIEW_H = 540, TILE = 48, STEP_MS = 1000 / 60;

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
  claw: { range: 140, windup: 18, active: 10, recover: 30, w: 100, h: 90, top: 18 },   // top: 体の上端からの位置
  fire: { min: 160, max: 380, pose: 16, size: 26, speed: 3.2, reach: 420, height: 44 },   // height: 足元から弾の中心まで
  heal: { at: 10, cast: 70, amount: 6 },
  death: 60,
};

const ROOM = {                   // ボス部屋（最終スクリーン）
  col: 100,                      // シャッターの列。部屋の左端でもある
  closeX: 4896,                  // プレイヤーの中心がここを越えたら閉まる
  dropTime: 16,                  // シャッターが下りる見た目の時間（当たり判定は即座に固体）
  panTime: 24,                   // カメラが部屋の固定位置へ動く時間
};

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
  [ // 5: 飛び石
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '.........F..........',
    '....................',
    '...........###......',
    '......###...........',
    '####............####',
    '####............####',
  ],
  [ // 6: ボス部屋（左端にシャッター）、ゴール
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....................',
    '....##.......B...G..',
    '####################',
    '####################',
  ],
];
const STAGE = SCREENS[0].map((_, r) => SCREENS.map(s => s[r]).join(''));
const ROWS = STAGE.length, COLS = STAGE[0].length;
const STAGE_W = COLS * TILE, STAGE_H = ROWS * TILE;
const CAM_Y = STAGE_H - VIEW_H;   // 縦は下端合わせで固定
const HINTS = [
  { x: 7 * TILE, y: 330, text: 'ジャンプは長押しで高く' },
  { x: 65.5 * TILE, y: 330, text: 'ジャンプ中にダッシュで飛び越える →' },
];

const isTile = (c, r) => r >= 0 && r < ROWS && STAGE[r][c] === '#';
function isSolid(c, r) {
  if (c < 0 || c >= COLS) return true;    // 左右の端は壁
  if (roomTime && c === ROOM.col) return true;   // 閉まったシャッター
  if (r < 0 || r >= ROWS) return false;   // 上は開放、下は落下
  return isTile(c, r);
}
const toTile = v => Math.floor(v / TILE);
const EPS = 0.001;

// 軸ごとに移動して地形に押し戻す。壁に当たったら true
function moveX(o, dx) {
  o.x += dx;
  if (!dx) return false;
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
  const r = toTile(dy > 0 ? o.y + o.h - EPS : o.y);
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
const SHEETS = {
  run:    { src: 'assets/hero-run.png',     w: 222, h: 236, base: 228, faces: 1, feet: [92, 109, 114, 92, 114, 111] },
  idle:   { src: 'assets/hero-idle.png',    w: 145, h: 236, base: 228, faces: 1, feet: [73, 73, 73, 73] },
  slash:  { src: 'assets/hero-slash.png',   w: 281, h: 236, base: 228, faces: 1, feet: [147, 106, 95, 132] },
  slashB: { src: 'assets/hero-slash-b.png', w: 213, h: 236, base: 228, faces: 1, feet: [104, 83, 105, 107] },
  jump:   { src: 'assets/hero-jump.png',    w: 182, h: 236, base: 228, faces: 1, feet: [95, 70, 95] },
  hurt:   { src: 'assets/hero-hurt.png',    w: 264, h: 236, base: 228, faces: 1, feet: [150, 132, 132] },
  dash:   { src: 'assets/hero-dash.png',    w: 237, h: 206, base: 198, faces: 1, feet: [147, 146] },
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
const PORTRAIT = { src: 'assets/boss-recycle-portrait.png' };
const BG = { src: 'assets/stage-bg3.jpg', parallax: 0.3 };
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
  KeyC: 'dash', KeyL: 'dash', Enter: 'pause', KeyR: 'retry',
};
// 実機に合わせた割り当て：B=0・A=3 はジャンプ、X=2・Y=1 は斬撃、R=5
const PADMAP = { 14: 'left', 15: 'right', 0: 'jump', 3: 'jump', 2: 'attack', 1: 'attack', 5: 'dash', 9: 'pause' };
const STICK_DEADZONE = 0.35;

const keysDown = new Set();       // 押下中の KeyboardEvent.code
let padHeld = new Set();          // 押下中のアクション（全パッド合算）
let pressed = new Set();          // 次のステップで消費する「押した瞬間」
const pads = new Map();           // index -> { id, standard, held }
let padName = null;               // 表示用。未接続なら null
let padStandard = true;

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
});
addEventListener('keyup', e => keysDown.delete(e.code));
addEventListener('pointerdown', unlockAudio);
addEventListener('click', unlockAudio);
addEventListener('blur', () => {
  keysDown.clear();
  if (scene === 'play') scene = 'pause';
});

// 毎フレーム呼ぶ。接続・切断もここで検出する
function pollGamepads() {
  let list = [];
  try { list = navigator.getGamepads ? [...navigator.getGamepads()] : []; } catch { /* 権限なし */ }
  const live = list.filter(p => p && p.connected);
  for (const index of pads.keys()) {
    if (!live.some(p => p.index === index)) pads.delete(index);
  }
  padHeld = new Set();
  let active = null;
  for (const p of live) {
    const now = new Set();
    for (const i in PADMAP) if (p.buttons[i] && p.buttons[i].pressed) now.add(PADMAP[i]);
    if (p.axes[0] < -STICK_DEADZONE) now.add('left');
    if (p.axes[0] > STICK_DEADZONE) now.add('right');
    const prev = pads.get(p.index);
    // 認識のために押された最初のボタンは「押した瞬間」として扱わない
    if (prev && prev.id === p.id) {
      for (const a of now) if (!prev.held.has(a)) { pressed.add(a); active = p; }
    } else active = p;
    pads.set(p.index, { id: p.id, standard: p.mapping === 'standard', held: now });
    now.forEach(a => padHeld.add(a));
  }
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
function showPad(name, standard) { padName = name; padStandard = standard; }

// ===== 効果音（Web Audio 簡易合成） =====
let audio = null;
function unlockAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!audio) audio = new AC();
  if (audio.state !== 'running') audio.resume().catch(() => {});
}
function envelope(vol, dur) {
  const g = audio.createGain(), t = audio.currentTime;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  g.connect(audio.destination);
  return g;
}
function tone(type, from, to, dur, vol) {
  const o = audio.createOscillator(), t = audio.currentTime;
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  o.connect(envelope(vol, dur));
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
  bossKill: () => { noise('lowpass', 3000, 70, 1.4, 0.55); tone('triangle', 240, 28, 1.4, 0.35); },
};
function sfx(name) {
  if (audio && audio.state === 'running') SFX[name]();
}

// ===== BGM =====
const BGM = {
  volume: 0.45, fade: 0.08,        // fade: 曲を切り替えるときに前の曲を消す秒数
  tracks: {                        // [1回だけ鳴らすイントロ, ループ]。イントロなしは null
    title: [null, 'title_loop'],
    stage: ['stage_intro', 'stage_loop'],
    boss: ['boss_intro', 'boss_loop'],
    cleared: [null, 'stage_loop'],
  },
};
const bgmUrl = name => `bgm/${name}.ogg`;
const bgmData = {};                // 曲名 -> AudioBuffer。読めなかった曲は null
let bgmKey = null;                 // 鳴らしている（読み込み待ちを含む）曲
let bgmStop = null;                // 鳴っている曲を止める関数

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
  if (scene === 'title' || scene === 'gameover') return 'title';
  if (!boss || boss.state === 'dying') return 'cleared';
  return roomTime ? 'boss' : 'stage';
}
function updateBgm() {
  if (!audio || audio.state !== 'running') return;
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
  const list = names.filter(Boolean).map(name => {
    const el = new Audio(bgmUrl(name));
    el.volume = BGM.volume;
    return el;
  });
  let stopped = false;
  const play = i => { if (!stopped) list[i].play().catch(() => {}); };
  list.at(-1).loop = true;
  if (list.length > 1) list[0].onended = () => play(1);
  play(0);
  return () => { stopped = true; list.forEach(el => el.pause()); };
}

// ===== ゲーム状態 =====
let scene = 'title';              // title / play / pause / down（倒れる演出） / gameover / clear
let sceneTime = 0;
let player, enemies, goal, trails, camX;
let boss;                         // 撃破後（またはボスのいないステージ）は null
let bossBeaten, fireball, goalMsg;
let waves;                        // 飛んでいる斬撃波
let roomTime = 0;                 // シャッターが閉まってからのフレーム数。0 なら開いている
let panFrom = 0;                  // 閉まった瞬間のカメラ位置

function resetGame() {
  enemies = [];
  trails = [];
  waves = [];
  boss = fireball = null;
  bossBeaten = false;
  goalMsg = roomTime = 0;
  STAGE.forEach((row, r) => [...row].forEach((ch, c) => {
    const x = c * TILE, bottom = (r + 1) * TILE;
    if (ch === 'P') player = createPlayer(x + 10, bottom - 44);
    if (ch === 'E') enemies.push(createWalker(x + 6, bottom));
    if (ch === 'B') boss = createBoss(x + TILE / 2, bottom);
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
    safeX: x, safeY: y,
    anim: { sheet: 'idle', frame: 0, t: 0, land: 0, wasAir: false },   // 表示専用。挙動には使わない
  };
}
function setScene(name) { scene = name; sceneTime = 0; }
function startPlay() {
  resetGame();
  setScene('play');
  bgmKey = null;                   // リトライでも曲をイントロから始める
}
// 入口を越えたらシャッターを閉める
function updateRoom() {
  if (roomTime) roomTime++;
  else if (centerX(player) > ROOM.closeX) { roomTime = 1; panFrom = camX; }
}
function updateCamera() {
  if (roomTime) {
    const t = Math.min(1, roomTime / ROOM.panTime);
    camX = panFrom + (ROOM.col * TILE - panFrom) * t * (2 - t);
    return;
  }
  camX = Math.max(0, Math.min(STAGE_W - VIEW_W, player.x + player.w / 2 - VIEW_W / 2));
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
// 近接の斬撃と斬撃波が target に新しく当たった数と、押す向き。1振りにつき同じ相手へは1度だけ
function slashHits(target) {
  const box = attackBox(player), res = { count: 0, dir: 0 };
  const hit = (hits, dir) => {
    if (hits.has(target)) return;
    hits.add(target);
    res.count++;
    res.dir = dir;
  };
  if (box && overlap(box, target)) hit(player.atk.hits, player.dir);
  for (const w of waves) {
    if (w.dead || !overlap(w, target)) continue;
    w.dead = true;
    hit(w.hits, w.dir);
  }
  return res;
}
function hurtPlayer(p, damage, dir) {
  p.hp = Math.max(0, p.hp - damage);
  p.invuln = HURT.invuln;
  p.stun = HURT.stun;
  p.vx = dir * HURT.knockX;
  p.vy = HURT.knockY;
  p.dash = p.atkBuf = p.jumpBuf = p.dashBuf = p.combo = p.comboTimer = 0;
  p.atk = null;
  p.jumping = false;
  sfx('hurt');
  if (p.hp === 0) setScene('down');
}
const tick = v => Math.max(0, v - 1);

function updatePlayer(p) {
  p.invuln = tick(p.invuln);
  p.dashCd = tick(p.dashCd);
  p.comboTimer = tick(p.comboTimer);
  p.jumpBuf = pressed.has('jump') ? PHYS.jumpBuffer : tick(p.jumpBuf);
  p.dashBuf = pressed.has('dash') ? PHYS.dashBuffer : tick(p.dashBuf);
  p.atkBuf = pressed.has('attack') ? ATTACK.buffer : tick(p.atkBuf);
  p.coyote = p.onGround ? PHYS.coyote : tick(p.coyote);
  if (p.onGround) p.airDashUsed = false;

  if (p.stun > 0) {
    p.stun--;
    moveX(p, p.vx);
    applyGravity(p);
    return;
  }

  const input = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);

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
  } else if (p.jumping && p.vy < 0 && !held('jump')) {
    p.vy *= PHYS.jumpCut;
    p.jumping = false;
  }

  if (p.atkBuf && !p.atk && !p.dash) {
    if (input) p.dir = input;
    startAttack(p);
  }

  // 横移動
  if (p.dash) {
    p.vx = p.dir * PHYS.dashSpeed;
    if (p.dash % 2 === 0) trails.push({ x: p.x, y: p.y, w: p.w, h: p.h, dir: p.dir, frame: dashFrame(PHYS.dashTime - p.dash), life: 14 });
  } else if (p.atk && !p.atk.air) {
    p.vx = p.atk.t < ATTACK.lungeTime ? p.dir * ATTACK.lunge[p.atk.step - 1] / ATTACK.lungeTime : 0;
  } else {
    p.vx = input * PHYS.moveSpeed;
    if (input && !p.atk) p.dir = input;
  }
  moveX(p, p.vx);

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

  if (p.atk) {
    still(p.atk.step === 2 ? 'slashB' : 'slash', ANIM.slashStarts.findLastIndex(start => p.atk.t >= start));
  } else if (p.stun) still('hurt', 0);
  else if (Math.abs(p.vx) === PHYS.dashSpeed) still('dash', dashFrame(PHYS.dashTime - p.dash - 1));   // ダッシュ中
  else if (!p.onGround) still('jump', p.vy < 0 ? 0 : 1);
  else if (a.land) still('jump', 2);
  else if (p.vx) loop('run', ANIM.runFps);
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
  if (p.y < STAGE_H + 40) return;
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
    const { count, dir } = slashHits(e);
    if (count) {
      e.hp -= ATTACK.damage * count;
      e.stun = ENEMY.stun;
      e.knockDir = dir;
      sfx('hit');
      if (e.hp <= 0) sfx('kill');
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
// state: wait（待機）→ intro（カットイン）→ walk ⇄ windup→claw→recover / fire / heal → dying
function createBoss(centerX, bottom) {
  return {
    x: centerX - BOSS.w / 2, y: bottom - BOSS.h, w: BOSS.w, h: BOSS.h, vy: 0, onGround: true,
    dir: -1, hp: BOSS.hp, state: 'wait', t: 0, rest: 0,
    climb: 0, healed: false, hurtPose: 0,
  };
}
const centerX = o => o.x + o.w / 2;
function setBossState(b, state) {
  b.state = state;
  b.t = b.climb = 0;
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
    if (b.t >= BOSS.death) { boss = null; bossBeaten = true; }
    return;
  }
  if (gap) b.dir = Math.sign(gap);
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
      else if (dist >= fire.min && dist <= fire.max && !fireball) setBossState(b, 'fire');
    }
  } else if (b.state === 'windup') {
    if (b.t >= claw.windup) setBossState(b, 'claw');
  } else if (b.state === 'claw') {
    if (b.t >= claw.active) setBossState(b, 'recover');
  } else if (b.state === 'recover') {
    if (b.t >= claw.recover) setBossState(b, 'walk');
  } else if (b.state === 'fire') {
    if (b.t >= fire.pose) {
      fireball = {
        x: (b.dir > 0 ? b.x + b.w : b.x) - fire.size / 2, y: b.y + b.h - fire.height - fire.size / 2,
        w: fire.size, h: fire.size, dir: b.dir, moved: 0,
      };
      setBossState(b, 'walk');
    }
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
  const { count } = slashHits(b);
  if (count) {
    b.hp -= ATTACK.damage * count;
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

// ===== 1ステップ（1/60秒） =====
function step() {
  sceneTime++;
  const start = pressed.has('pause');
  if (scene === 'title') {
    if (start || pressed.has('jump')) startPlay();
  } else if (scene === 'pause') {
    if (start) setScene('play');
    else if (pressed.has('retry')) startPlay();
  } else if (scene === 'gameover' || scene === 'clear') {
    if (pressed.has('retry') || (start && sceneTime > 30)) startPlay();
  } else if (pressed.has('retry')) {
    startPlay();
  } else if (scene === 'down') {
    enemies.forEach(updateEnemy);
    updateDown(player);
    updateWaves(player);
    if (roomTime) roomTime++;
    updateCamera();
  } else if (start) {
    setScene('pause');
  } else {
    updatePlayer(player);
    updateRoom();
    enemies.forEach(updateEnemy);
    if (boss) updateBoss(boss, player);
    updateFireball();
    updateWaves(player);
    resolveCombat();
    if (scene === 'play') resolveBossCombat(boss, player);
    clearWaves();
    if (scene === 'play') updateAnim(player);
    advanceAttack(player);
    updateSafePoint(player);
    checkPit(player);
    trails.forEach(t => t.life--);
    trails = trails.filter(t => t.life > 0);
    updateCamera();
    goalMsg = tick(goalMsg);
    if (scene === 'play' && overlap(player, goal)) {
      if (!boss) setScene('clear');
      else if (boss.state !== 'dying') goalMsg = 60;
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
  const { naturalWidth: w, naturalHeight: h } = BG.img;
  BG.canvas = prerender(BG.img, [0, 0, w, h], Math.round(w * VIEW_H / h), VIEW_H);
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
function drawBackground(scroll) {
  const w = BG.canvas.width;
  const offset = Math.round(scroll * BG.parallax);
  for (let i = Math.floor(offset / w); i * w - offset < VIEW_W; i++) {
    const flip = i % 2 === 1;                  // 奇数番目は左右反転して継ぎ目をなくす
    ctx.save();
    ctx.translate(i * w - offset + (flip ? w : 0), 0);
    ctx.scale(flip ? -1 : 1, 1);
    ctx.drawImage(BG.canvas, 0, 0);
    ctx.restore();
  }
}
// 当たり判定ボックス o の底辺中央に、足元中央を合わせて描く（ドローンは中心どうしを合わせる）
function drawSprite(o, dir, sheet, frame, white = false) {
  const s = SHEETS[sheet], k = SPRITE_SCALE;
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
  const c0 = toTile(camX);
  for (let r = 0; r < ROWS; r++) {
    for (let c = c0; c <= c0 + VIEW_W / TILE + 1 && c < COLS; c++) {
      if (!isTile(c, r)) continue;
      ctx.drawImage((isFloating(c, r) ? TILES.grass : TILES.metal).canvas, c * TILE, r * TILE);
    }
  }
  for (const h of HINTS) text(h.text, h.x, h.y, 16, '#c9d3e6');

  drawShutter();

  const g = goal;                       // 鳥居（ボス撃破までは薄く表示）
  ctx.globalAlpha = boss ? 0.45 : 1;
  rect('#d9482b', g.x + 10, g.y + 12, 12, g.h - 12);
  rect('#d9482b', g.x + g.w - 22, g.y + 12, 12, g.h - 12);
  rect('#d9482b', g.x - 8, g.y, g.w + 16, 14);
  rect('#d9482b', g.x + 2, g.y + 32, g.w - 4, 9);
  ctx.globalAlpha = 1;

  if (boss) drawBoss(boss);
  for (const e of enemies) {
    const sheet = e.fly ? 'enemyFly' : 'enemyWalk', fps = e.fly ? ANIM.flyFps : ANIM.walkFps;
    const frame = Math.floor(e.animT * fps / 60) % SHEETS[sheet].feet.length;
    drawSprite(e, e.dir, sheet, frame, e.stun > ENEMY.stun - 6);
    const top = e.fly ? e.y - 22 : e.y + e.h - 80;          // 残りHP
    const left = e.x + e.w / 2 - e.hp * 6 + 1;
    if (e.hp > 0) rect('#0a1230', left - 1, top - 1, e.hp * 12, 6);          // 縁取り
    for (let i = 0; i < e.hp; i++) rect('#1f6bff', left + i * 12, top, 10, 4);
  }

  const p = player;
  for (const t of trails) {
    ctx.globalAlpha = t.life / 14 * 0.5;
    drawSprite(t, t.dir, 'dash', t.frame);
  }
  ctx.globalAlpha = 1;
  if (!(p.invuln && scene === 'play' && p.invuln % 8 < 4)) {
    drawSprite(p, p.dir, p.anim.sheet, p.anim.frame);
  }
  waves.forEach(drawWave);
  if (fireball) drawFireball(fireball);
  ctx.restore();
}
// ボス部屋の入口。開いているときは天井側に巻き上がっている
function drawShutter() {
  const x = ROOM.col * TILE, top = CAM_Y, floor = 10 * TILE, open = top + 90;
  const t = Math.min(1, roomTime / ROOM.dropTime), bottom = open + (floor - open) * t * t;
  for (let y = bottom - 28; y > top - 16; y -= 16) {      // 横板
    rect('#5b6472', x + 4, y, TILE - 8, 16);
    rect('#8b95a5', x + 4, y, TILE - 8, 3);
    rect('#3a414c', x + 4, y + 14, TILE - 8, 2);
  }
  ctx.save();                                             // 下端の警告しま模様
  ctx.beginPath();
  ctx.rect(x + 2, bottom - 14, TILE - 4, 14);
  ctx.clip();
  rect('#f2c230', x, bottom - 14, TILE, 14);
  ctx.fillStyle = '#23262d';
  for (let i = -1; i < 4; i++) {
    const sx = x + i * 16;
    ctx.beginPath();
    ctx.moveTo(sx, bottom);
    ctx.lineTo(sx + 14, bottom - 14);
    ctx.lineTo(sx + 22, bottom - 14);
    ctx.lineTo(sx + 8, bottom);
    ctx.fill();
  }
  ctx.restore();
  rect('#2f3540', x - 6, top, TILE + 12, 34);             // 巻き上げ箱
  rect('#c8a24a', x - 6, top + 30, TILE + 12, 4);
  disc(roomTime ? '#ff5a4a' : '#5fd66a', x + TILE / 2, top + 16, 6);   // 閉=赤、開=緑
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
    case 'fire': return ['bossAttack', 2];
    case 'heal': return ['bossAttack', 3];
    default: return ['boss', 0];                     // 待機・カットイン・ツメの後隙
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
// 登場カットイン：立ち絵と名前の帯
function drawCutin(t) {
  const top = 90, h = 200;
  const slide = Math.max(0, 1 - t / 12) + Math.max(0, (t - (BOSS.intro - 10)) / 10);   // 入りと抜け
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, VIEW_W, h);
  ctx.clip();
  ctx.globalAlpha = 1 - Math.min(1, slide);
  rect('rgba(6,28,18,0.88)', 0, top, VIEW_W, h);
  rect('#6dff6a', 0, top, VIEW_W, 4);
  rect('#6dff6a', 0, top + h - 4, VIEW_W, 4);
  ctx.globalAlpha = 1;
  const img = PORTRAIT.img, w = 250;
  ctx.drawImage(img, 610 + slide * 400, top + 8, w, w * img.naturalHeight / img.naturalWidth);
  text(BOSS.name, 330 - slide * 700, top + 122, 60, '#d6ffc4');
  ctx.restore();
}
function drawBossHud(b) {
  const w = 400, x = (VIEW_W - w) / 2;
  text(BOSS.name, VIEW_W / 2, 492, 18, '#d6ffc4');
  rect('#000', x - 2, 500, w + 4, 20);
  rect('#6b2020', x, 502, w, 16);
  rect(b.healed ? '#ffb13b' : '#59d957', x, 502, w * Math.max(0, b.hp) / BOSS.hp, 16);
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
function drawTitle() {
  drawBackground(0);
  rect('rgba(8,10,18,0.68)', 0, 0, VIEW_W, VIEW_H);
  text('サムライレンジャー', VIEW_W / 2, 120, 56, '#ff5a4a');
  const rows = [
    ['', 'キーボード', 'ゲームパッド'],
    ['移動', '← → ／ A D', '左スティック ／ 十字キー'],
    ['ジャンプ', 'Z ／ K', 'B ／ A'],
    ['斬撃', 'X ／ J', 'Y ／ X'],
    ['ダッシュ', 'C ／ L', 'R'],
    ['ポーズ', 'Enter', 'Start'],
    ['リトライ', 'R', 'Start（ゲームオーバー・クリア時）'],
  ];
  rows.forEach((row, i) => {
    const y = 185 + i * 30, color = i ? '#fff' : '#98a1b3';
    text(row[0], 200, y, 17, '#ffe27a', 'left');
    text(row[1], 340, y, 17, color, 'left');
    text(row[2], 520, y, 17, color, 'left');
  });
  const pad = padName
    ? `接続中のゲームパッド：${padName}${padStandard ? '' : '（非標準配列）'}`
    : 'ゲームパッド：未接続（接続してボタンを押すと認識します）';
  text(pad, VIEW_W / 2, 425, 16, padName ? '#9fe8a8' : '#98a1b3', 'center', 900);
  if (sceneTime % 60 < 40) text('Enter ／ Z ／ Start ／ B（A）でスタート', VIEW_W / 2, 485, 22);
  text('BGM：hitoshi by Senses Circuit', VIEW_W - 14, VIEW_H - 14, 12, '#c9d3e6', 'right');
}
function draw() {
  if (scene === 'title') drawTitle();
  else {
    drawBackground(camX);
    drawWorld();
    if (boss && boss.state === 'intro') drawCutin(boss.t);
    if (inBattle(boss) || (boss && boss.state === 'dying')) drawBossHud(boss);
    if (goalMsg && scene === 'play') text('ボスを たおそう！', VIEW_W / 2, 200, 32, '#ffe27a');
    if (scene === 'pause') drawOverlay('ポーズ', '#fff', 'Enter ／ Start で再開　　R でリトライ');
    if (scene === 'gameover') drawOverlay('ゲームオーバー', '#ff5a4a', 'R ／ Start でリトライ');
    if (scene === 'clear') drawOverlay('クリア！', '#ffe27a', 'R ／ Start でもう一度', bossBeaten && `${BOSS.name}を たおした！`);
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
Promise.all([...Object.values(SHEETS), ...Object.values(TILES), BG, PORTRAIT].map(loadImage)).then(() => {
  prepareAssets();
  pressed.clear();                             // 読み込み中の入力は捨てる
  requestAnimationFrame(t => { lastTime = t; requestAnimationFrame(frame); });
}, err => {
  rect('#0b0d12', 0, 0, VIEW_W, VIEW_H);
  text(`素材を読み込めませんでした：${err.message}`, VIEW_W / 2, VIEW_H / 2, 20, '#ff5a4a');
});
