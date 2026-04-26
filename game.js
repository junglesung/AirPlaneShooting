const homeScreen = document.getElementById("home-screen");
const gameScreen = document.getElementById("game-screen");
const playBtn = document.getElementById("play-btn");
const canvas = document.getElementById("game-canvas");
const ctx = canvas.getContext("2d");
const scoreValue = document.getElementById("score-value");
const starValue = document.getElementById("star-value");
const resultOverlay = document.getElementById("result-overlay");
const resultBody = document.getElementById("result-body");
const resultHint = document.getElementById("result-hint");

const keys = { ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false };

const LEVEL_ENEMY_TARGET = 50;
const BASE_VERTICAL_SECONDS = 1.5;
const BASE_HORIZONTAL_SECONDS = 2;
const MAP_SCROLL_MULTIPLIER = 0.25;
const ENEMY_SPEED_MULTIPLIER = 0.5;
const PLAYER_SPEED_MULTIPLIER = 0.7;
const GROUND_SPAWN_INTERVAL = 10;
const GROUND_FIRE_INTERVAL = 2;
const TURRET_ROTATION_SECONDS = 5;
const PLAYER_MAX_HP = 5;
const BOSS_MAX_HP = 50;

const state = {
  mode: "home",
  width: window.innerWidth,
  height: window.innerHeight,
  dpr: Math.max(1, window.devicePixelRatio || 1),
  mapOffset: 0,
  scrollSpeed: 0,
  playerXSpeed: 0,
  playerYSpeed: 0,
  enemySpeed: 0,
  bulletSpeed: 0,
  enemyBulletSpeed: 0,
  player: null,
  bullets: [],
  enemies: [],
  groundUnits: [],
  enemyProjectiles: [],
  stars: [],
  explosions: [],
  conveyor: null,
  conveyorSpawned: false,
  conveyorTriggerTime: 0,
  boss: null,
  touchTarget: null,
  resultReveal: null,
  resultClickReady: false,
  score: 0,
  starCount: 0,
  processedEnemies: 0,
  elapsed: 0,
  fireCooldown: 0,
  spawnCooldown: 0,
  groundSpawnCooldown: 0,
};

const mapLayer = document.createElement("canvas");
const mapCtx = mapLayer.getContext("2d");

let audioCtx = null;
let bgmTimer = null;
let bgmStep = 0;

function ensureAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx) audioCtx = new AudioCtx();
  if (audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}

function playTone({
  type = "sine",
  freqStart = 440,
  freqEnd = freqStart,
  duration = 0.2,
  volume = 0.2,
  when = 0,
}) {
  const ctxAudio = ensureAudioContext();
  if (!ctxAudio) return;
  const now = ctxAudio.currentTime + when;
  const osc = ctxAudio.createOscillator();
  const gain = ctxAudio.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctxAudio.destination);
  osc.start(now);
  osc.stop(now + duration + 0.03);
}

function playImpactSound() {
  playTone({ type: "triangle", freqStart: 150, freqEnd: 60, duration: 0.28, volume: 0.28 });
  playTone({ type: "square", freqStart: 260, freqEnd: 120, duration: 0.16, volume: 0.12, when: 0.03 });
}

function playExplosionSound() {
  playTone({ type: "sawtooth", freqStart: 220, freqEnd: 50, duration: 0.22, volume: 0.24 });
  playTone({ type: "triangle", freqStart: 120, freqEnd: 45, duration: 0.3, volume: 0.15, when: 0.02 });
}

function playBellSound() {
  playTone({ type: "sine", freqStart: 1245, freqEnd: 980, duration: 0.18, volume: 0.15 });
  playTone({ type: "sine", freqStart: 1661, freqEnd: 1320, duration: 0.14, volume: 0.12, when: 0.03 });
}

function playVictorySound() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  for (let i = 0; i < notes.length; i += 1) {
    playTone({
      type: "triangle",
      freqStart: notes[i],
      freqEnd: notes[i] * 1.01,
      duration: 0.2,
      volume: 0.2,
      when: i * 0.11,
    });
  }
}

function playScreamSound() {
  playTone({ type: "square", freqStart: 900, freqEnd: 320, duration: 0.18, volume: 0.2 });
  playTone({ type: "sawtooth", freqStart: 650, freqEnd: 180, duration: 0.22, volume: 0.12, when: 0.02 });
}

function stopBgm() {
  if (!bgmTimer) return;
  clearInterval(bgmTimer);
  bgmTimer = null;
}

function startBgm() {
  stopBgm();
  ensureAudioContext();
  const melody = [523.25, 587.33, 659.25, 587.33, 698.46, 659.25, 587.33, 523.25];
  const bass = [130.81, 146.83, 164.81, 146.83];
  bgmStep = 0;
  bgmTimer = setInterval(() => {
    if (state.mode !== "playing") return;
    const m = melody[bgmStep % melody.length];
    const b = bass[Math.floor(bgmStep / 2) % bass.length];
    playTone({ type: "triangle", freqStart: m, freqEnd: m * 1.003, duration: 0.16, volume: 0.06 });
    if (bgmStep % 2 === 0) {
      playTone({ type: "sine", freqStart: b, freqEnd: b, duration: 0.2, volume: 0.04 });
    }
    bgmStep += 1;
  }, 220);
}

function resetKeys() {
  keys.ArrowUp = false;
  keys.ArrowDown = false;
  keys.ArrowLeft = false;
  keys.ArrowRight = false;
}

function setScreen(mode) {
  state.mode = mode;
  homeScreen.classList.toggle("active", mode === "home");
  gameScreen.classList.toggle("active", mode !== "home");
}

function updateHud() {
  scoreValue.textContent = String(state.score);
  starValue.textContent = String(state.starCount);
}

function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), hi);
}

function canvasPointFromClient(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const rw = rect.width || 1;
  const rh = rect.height || 1;
  const x = ((clientX - rect.left) / rw) * state.width;
  const y = ((clientY - rect.top) / rh) * state.height;
  return { x, y };
}

function clampAllEntities() {
  const w = state.width;
  const h = state.height;
  if (!w || !h) return;

  if (state.player) {
    const p = state.player;
    p.x = clamp(p.x, p.w * 0.5, w - p.w * 0.5);
    p.y = clamp(p.y, p.h * 0.5, h - p.h * 0.5);
  }

  for (const enemy of state.enemies) {
    enemy.x = clamp(enemy.x, enemy.w * 0.5, w - enemy.w * 0.5);
    enemy.y = clamp(enemy.y, -enemy.h, h + enemy.h);
  }

  for (const unit of state.groundUnits) {
    unit.x = clamp(unit.x, unit.w * 0.5, w - unit.w * 0.5);
    unit.y = clamp(unit.y, -unit.h * 1.2, h + unit.h * 1.2);
  }

  if (state.conveyor) {
    const c = state.conveyor;
    const half = c.w * 0.5;
    c.x = clamp(c.x, half, w - half);
    const minOff = c.tankW * 0.5;
    const maxOff = c.w - c.tankW * 0.5;
    c.tankOffset = clamp(c.tankOffset, minOff, maxOff);
    c.y = clamp(c.y, -c.h * 3, h + c.h * 3);
  }

  if (state.boss) {
    const b = state.boss;
    const marginX = b.w * 0.55;
    const marginY = b.h * 0.55;
    b.x = clamp(b.x, marginX, w - marginX);
    b.y = clamp(b.y, marginY, h * 0.45);
  }

  for (const b of state.bullets) {
    const r = b.radius;
    b.x = clamp(b.x, r, w - r);
  }

  for (const p of state.enemyProjectiles) {
    const r = p.radius;
    p.x = clamp(p.x, r, w - r);
    p.y = clamp(p.y, -r * 4, h + r * 4);
  }

  for (const s of state.stars) {
    const pad = s.size * 0.5;
    s.x = clamp(s.x, pad, w - pad);
    s.y = clamp(s.y, -pad * 2, h + pad * 2);
  }

  for (const group of state.explosions) {
    for (const p of group) {
      p.x = clamp(p.x, 0, w);
      p.y = clamp(p.y, 0, h);
    }
  }
}

function resize() {
  state.width = window.innerWidth;
  state.height = window.innerHeight;
  state.dpr = Math.max(1, window.devicePixelRatio || 1);
  canvas.width = Math.floor(state.width * state.dpr);
  canvas.height = Math.floor(state.height * state.dpr);
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  buildMapTexture();
  clampAllEntities();
}

function buildMapTexture() {
  mapLayer.width = 1024;
  mapLayer.height = 1024;
  mapCtx.clearRect(0, 0, mapLayer.width, mapLayer.height);

  mapCtx.fillStyle = "#c9ab63";
  mapCtx.fillRect(0, 0, mapLayer.width / 2, mapLayer.height);
  mapCtx.fillStyle = "#738c42";
  mapCtx.fillRect(mapLayer.width / 2, 0, mapLayer.width / 2, mapLayer.height);

  mapCtx.fillStyle = "#8f7844";
  for (let i = 0; i < 360; i += 1) {
    const x = Math.random() * (mapLayer.width / 2);
    const y = Math.random() * mapLayer.height;
    mapCtx.beginPath();
    mapCtx.arc(x, y, 1 + Math.random() * 2.2, 0, Math.PI * 2);
    mapCtx.fill();
  }

  mapCtx.fillStyle = "#5f7333";
  for (let i = 0; i < 300; i += 1) {
    const x = mapLayer.width / 2 + Math.random() * (mapLayer.width / 2);
    const y = Math.random() * mapLayer.height;
    mapCtx.fillRect(x, y, 2, 8 + Math.random() * 12);
  }
}

function circlesOverlap(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const rr = a.radius + b.radius;
  return dx * dx + dy * dy <= rr * rr;
}

function spawnExplosion(x, y, color) {
  const particles = [];
  for (let i = 0; i < 18; i += 1) {
    const angle = (Math.PI * 2 * i) / 18 + Math.random() * 0.25;
    const speed = 80 + Math.random() * 220;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.35 + Math.random() * 0.35,
      age: 0,
      size: 2 + Math.random() * 4,
      color,
    });
  }
  state.explosions.push(particles);
}

function spawnStarAt(x, y) {
  const isBig = Math.random() >= 0.8;
  const size = isBig ? state.player.h : state.player.h * 0.5;
  state.stars.push({
    x,
    y,
    size,
    radius: size * 0.34,
    value: isBig ? 10 : 1,
    vy: state.scrollSpeed,
  });
}

function spawnEnemyProjectile(x, y, vx, vy, radius = Math.max(4, state.player.w * 0.09)) {
  state.enemyProjectiles.push({
    x,
    y,
    vx,
    vy,
    radius,
  });
}

function spawnBullet() {
  const r = Math.max(3, state.player.w * 0.11);
  state.bullets.push({
    x: state.player.x,
    y: state.player.y - state.player.h * 0.5,
    vy: -state.bulletSpeed,
    radius: r,
    tail: r * 8,
  });
}

function spawnEnemy() {
  const h = state.player.h * 0.95;
  const w = state.player.w * 0.95;
  state.enemies.push({
    type: "enemy",
    hp: 1,
    x: w * 0.5 + Math.random() * (state.width - w),
    y: -h,
    w,
    h,
    radius: h * 0.3,
    vy: state.enemySpeed,
  });
}

function createGroundUnit(kind) {
  const unit = {
    type: "ground",
    kind,
    hp: 1,
    x: 0,
    y: -state.player.h,
    w: state.player.w * 1.1,
    h: state.player.h * 0.95,
    radius: state.player.h * 0.34,
    fireCooldown: 0,
    hasEnteredScreen: false,
    rotation: 0,
  };
  if (kind === "turret") {
    unit.w = state.player.w * 1.05;
    unit.h = state.player.h * 1.05;
    unit.radius = unit.h * 0.42;
    unit.rotation = Math.random() * Math.PI * 2;
  } else if (kind === "tank2") {
    unit.w = state.player.w * 1.28;
    unit.h = state.player.h * 1.02;
    unit.radius = unit.h * 0.38;
  }
  unit.x = unit.w * 0.6 + Math.random() * (state.width - unit.w * 1.2);
  return unit;
}

function spawnGroundUnit() {
  const options = ["turret", "tank1", "tank2"];
  const kind = options[Math.floor(Math.random() * options.length)];
  state.groundUnits.push(createGroundUnit(kind));
}

function fireGroundUnit(unit) {
  if (unit.kind === "turret") {
    const speed = state.enemyBulletSpeed;
    for (const offset of [-0.42, 0, 0.42]) {
      const angle = Math.PI / 2 + unit.rotation + offset;
      spawnEnemyProjectile(
        unit.x + Math.cos(angle) * unit.w * 0.18,
        unit.y + Math.sin(angle) * unit.h * 0.18,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed
      );
    }
    return;
  }
  if (unit.kind === "tank1") {
    spawnEnemyProjectile(unit.x, unit.y + unit.h * 0.42, 0, state.enemyBulletSpeed);
    return;
  }
  const d = unit.w * 0.2;
  spawnEnemyProjectile(unit.x - d, unit.y + unit.h * 0.4, 0, state.enemyBulletSpeed);
  spawnEnemyProjectile(unit.x + d, unit.y + unit.h * 0.4, 0, state.enemyBulletSpeed);
}

function updateGroundUnitFire(unit, dt) {
  if (!unit.hasEnteredScreen && unit.y + unit.h * 0.5 >= 0) {
    unit.hasEnteredScreen = true;
    fireGroundUnit(unit);
    unit.fireCooldown = GROUND_FIRE_INTERVAL;
    return;
  }
  if (!unit.hasEnteredScreen) return;
  unit.fireCooldown -= dt;
  while (unit.fireCooldown <= 0) {
    fireGroundUnit(unit);
    unit.fireCooldown += GROUND_FIRE_INTERVAL;
  }
}

function spawnConveyorEvent() {
  const beltHeight = Math.max(28, state.player.h * 0.5);
  const beltWidth = state.width * (0.35 + Math.random() * 0.5);
  const centerX = beltWidth * 0.5 + Math.random() * (state.width - beltWidth);
  const tankW = state.player.w * 1.28;
  state.conveyor = {
    x: centerX,
    y: -beltHeight * 2.2,
    w: beltWidth,
    h: beltHeight,
    tankAlive: true,
    tankHp: 1,
    tankW,
    tankH: state.player.h * 1.02,
    tankOffset: tankW * 0.5 + Math.random() * Math.max(1, beltWidth - tankW),
    tankDir: Math.random() > 0.5 ? 1 : -1,
    tankSpeed: state.playerXSpeed * 0.1,
    tankFireCooldown: 0,
    tankEnteredScreen: false,
  };
}

function getConveyorTankPosition(conveyor) {
  return {
    x: conveyor.x - conveyor.w * 0.5 + conveyor.tankOffset,
    y: conveyor.y - conveyor.h * 0.5 - conveyor.tankH * 0.44,
  };
}

function fireConveyorTank(conveyor) {
  const pos = getConveyorTankPosition(conveyor);
  const d = conveyor.tankW * 0.2;
  spawnEnemyProjectile(pos.x - d, pos.y + conveyor.tankH * 0.4, 0, state.enemyBulletSpeed);
  spawnEnemyProjectile(pos.x + d, pos.y + conveyor.tankH * 0.4, 0, state.enemyBulletSpeed);
}

function spawnBoss() {
  const w = state.player.w * 3.8;
  const h = state.player.h * 3;
  state.boss = {
    type: "boss",
    hp: BOSS_MAX_HP,
    maxHp: BOSS_MAX_HP,
    x: state.width + w,
    y: state.height * 0.18,
    w,
    h,
    radius: h * 0.42,
    state: "entering",
    targetX: state.width * 0.72,
    moveSpeed: state.playerXSpeed * 0.35,
    enterSpeed: state.playerXSpeed * 0.62,
    burstCooldown: 1.2,
    burstShotsRemaining: 0,
    burstShotTimer: 0,
    burstAimVX: 0,
    burstAimVY: state.enemyBulletSpeed * 1.3,
    deathBlastTimer: 0.45,
    deathBlastsLeft: 5,
    victoryDelay: 5,
  };
}

function fireBossBurstShot(boss) {
  const leftGunX = boss.x - boss.w * 0.28;
  const rightGunX = boss.x + boss.w * 0.28;
  const gunY = boss.y + boss.h * 0.34;
  const radius = Math.max(4, state.player.w * 0.08);
  spawnEnemyProjectile(leftGunX, gunY, boss.burstAimVX, boss.burstAimVY, radius);
  spawnEnemyProjectile(rightGunX, gunY, boss.burstAimVX, boss.burstAimVY, radius);
}

function updateBoss(dt) {
  const boss = state.boss;
  if (!boss) return;

  if (boss.state === "entering") {
    boss.x -= boss.enterSpeed * dt;
    if (boss.x <= boss.targetX) {
      boss.x = boss.targetX;
      boss.state = "active";
      boss.targetX = boss.w * 0.6 + Math.random() * (state.width - boss.w * 1.2);
      boss.burstCooldown = 1;
      boss.burstShotsRemaining = 0;
      boss.burstShotTimer = 0;
    }
    return;
  }

  if (boss.state === "active") {
    const dir = Math.sign(boss.targetX - boss.x);
    boss.x += dir * boss.moveSpeed * dt;
    if (Math.abs(boss.targetX - boss.x) < boss.moveSpeed * dt) {
      boss.targetX = boss.w * 0.6 + Math.random() * (state.width - boss.w * 1.2);
    }
    if (boss.burstShotsRemaining <= 0) {
      boss.burstCooldown -= dt;
      if (boss.burstCooldown <= 0) {
        boss.burstCooldown += 3;
        const leftGunX = boss.x - boss.w * 0.28;
        const gunY = boss.y + boss.h * 0.34;
        const dx = state.player.x - leftGunX;
        const dy = state.player.y - gunY;
        const len = Math.hypot(dx, dy) || 1;
        const speed = state.enemyBulletSpeed * 1.3;
        boss.burstAimVX = (dx / len) * speed;
        boss.burstAimVY = (dy / len) * speed;
        boss.burstShotsRemaining = 5;
        boss.burstShotTimer = 0;
      }
    }

    if (boss.burstShotsRemaining > 0) {
      boss.burstShotTimer -= dt;
      while (boss.burstShotTimer <= 0 && boss.burstShotsRemaining > 0) {
        fireBossBurstShot(boss);
        boss.burstShotsRemaining -= 1;
        boss.burstShotTimer += 0.15;
      }
    }
    return;
  }

  if (boss.state === "dying") {
    boss.deathBlastTimer -= dt;
    if (boss.deathBlastTimer <= 0 && boss.deathBlastsLeft > 0) {
      boss.deathBlastTimer += 0.55;
      boss.deathBlastsLeft -= 1;
      const ex = boss.x + (Math.random() - 0.5) * boss.w * 0.7;
      const ey = boss.y + (Math.random() - 0.5) * boss.h * 0.6;
      spawnExplosion(ex, ey, "#ff8c8c");
      playExplosionSound();
      spawnStarAt(ex, ey);
    }
    boss.victoryDelay -= dt;
    if (boss.victoryDelay <= 0) {
      endGame(true, "恭喜通關");
    }
  }
}

function damagePlayer() {
  if (state.mode !== "playing" || state.player.hp <= 0) return;
  state.player.hp -= 1;
  playScreamSound();
  if (state.player.hp <= 0) {
    spawnExplosion(state.player.x, state.player.y, "#c9f0ff");
    endGame(false, "關卡失敗");
  }
}

function destroyRegularEnemyAt(index) {
  const enemy = state.enemies[index];
  state.enemies.splice(index, 1);
  state.processedEnemies += 1;
  state.score += 1;
  spawnExplosion(enemy.x, enemy.y, "#ff8c8c");
  playExplosionSound();
  spawnStarAt(enemy.x, enemy.y);
  updateHud();
}

function destroyGroundUnitAt(index) {
  const unit = state.groundUnits[index];
  state.groundUnits.splice(index, 1);
  state.score += 1;
  spawnExplosion(unit.x, unit.y, "#ff8c8c");
  playExplosionSound();
  spawnStarAt(unit.x, unit.y);
  updateHud();
}

function startBossDying() {
  if (!state.boss || state.boss.state === "dying") return;
  state.boss.state = "dying";
  state.boss.burstCooldown = Number.POSITIVE_INFINITY;
  state.boss.burstShotsRemaining = 0;
  state.boss.burstShotTimer = Number.POSITIVE_INFINITY;
  state.boss.deathBlastTimer = 0.15;
  state.boss.deathBlastsLeft = 5;
  state.boss.victoryDelay = 5;
}

function endGame(playVictory, titleText) {
  if (state.mode !== "playing") return;
  stopBgm();
  if (playVictory) playVictorySound();
  state.mode = "result";
  state.touchTarget = null;
  state.resultClickReady = false;
  resultBody.textContent = "";
  resultHint.classList.add("hidden");
  resultOverlay.classList.remove("hidden");
  const fullText = `${titleText}\n\n分數：${state.score}\n星星：${state.starCount}`;
  state.resultReveal = {
    fullText,
    shown: 0,
    accum: 0,
  };
}

function startGame() {
  resetKeys();
  const shipSize = Math.min(state.width, state.height) * 0.08;
  const player = {
    x: state.width * 0.5,
    y: state.height - shipSize * 1.25,
    w: shipSize * 0.72,
    h: shipSize,
    radius: shipSize * 0.31,
    hp: PLAYER_MAX_HP,
    maxHp: PLAYER_MAX_HP,
  };
  state.player = player;
  state.touchTarget = null;
  state.resultReveal = null;
  state.resultClickReady = false;
  state.bullets = [];
  state.enemies = [];
  state.groundUnits = [];
  state.enemyProjectiles = [];
  state.stars = [];
  state.explosions = [];
  state.boss = null;
  state.conveyor = null;
  state.conveyorSpawned = false;
  state.conveyorTriggerTime = 12 + Math.random() * 18;
  state.score = 0;
  state.starCount = 0;
  state.processedEnemies = 0;
  state.elapsed = 0;
  state.fireCooldown = 0;
  state.spawnCooldown = 0;
  state.groundSpawnCooldown = GROUND_SPAWN_INTERVAL;
  state.mapOffset = 0;

  const baseVertical = state.height / BASE_VERTICAL_SECONDS;
  state.scrollSpeed = baseVertical * MAP_SCROLL_MULTIPLIER;
  state.playerYSpeed = baseVertical * PLAYER_SPEED_MULTIPLIER;
  state.playerXSpeed = (state.width / BASE_HORIZONTAL_SECONDS) * PLAYER_SPEED_MULTIPLIER;
  state.enemySpeed = baseVertical * ENEMY_SPEED_MULTIPLIER;
  state.bulletSpeed = state.playerYSpeed * 3;
  state.enemyBulletSpeed = state.playerYSpeed * 1.45 * 0.5;

  updateHud();
  resultOverlay.classList.add("hidden");
  setScreen("playing");
  startBgm();
}

function backToHome() {
  resetKeys();
  stopBgm();
  state.touchTarget = null;
  state.resultReveal = null;
  state.resultClickReady = false;
  resultBody.textContent = "";
  resultHint.classList.add("hidden");
  resultOverlay.classList.add("hidden");
  setScreen("home");
}

function updateResultReveal(dt) {
  if (state.mode !== "result" || !state.resultReveal) return;
  const rev = state.resultReveal;
  rev.accum += dt;
  const n = rev.fullText.length;
  const cap = Math.min(3, rev.accum);
  const nextShown = Math.min(n, Math.max(1, Math.ceil((cap / 3) * n)));
  if (nextShown !== rev.shown) {
    rev.shown = nextShown;
    resultBody.textContent = rev.fullText.slice(0, rev.shown);
  }
  if (rev.accum >= 3 && rev.shown >= n) {
    resultHint.classList.remove("hidden");
    state.resultClickReady = true;
    state.resultReveal = null;
  }
}

function syncTouchTargetFromEvent(ev) {
  const t = ev.touches[0] || ev.changedTouches[0];
  if (!t) {
    state.touchTarget = null;
    return;
  }
  const { x, y } = canvasPointFromClient(t.clientX, t.clientY);
  if (x < 0 || x > state.width || y < 0 || y > state.height) {
    state.touchTarget = null;
    return;
  }
  state.touchTarget = { x, y };
}

function updateGame(dt) {
  if (state.mode !== "playing") return;
  const player = state.player;

  state.elapsed += dt;
  state.mapOffset += state.scrollSpeed * dt;

  let moveX = 0;
  let moveY = 0;
  if (keys.ArrowLeft) moveX -= 1;
  if (keys.ArrowRight) moveX += 1;
  if (keys.ArrowUp) moveY -= 1;
  if (keys.ArrowDown) moveY += 1;

  if (state.touchTarget) {
    const tx = state.touchTarget.x;
    const ty = state.touchTarget.y;
    const dx = tx - player.x;
    const dy = ty - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 8) {
      const nx = dx / dist;
      const ny = dy / dist;
      player.x += nx * state.playerXSpeed * dt;
      player.y += ny * state.playerYSpeed * dt;
      if (ny > 0) {
        player.y += ny * state.scrollSpeed * 2 * dt;
      }
    }
  } else {
    player.x += moveX * state.playerXSpeed * dt;
    if (moveY < 0) {
      player.y -= state.playerYSpeed * dt;
    } else if (moveY > 0) {
      player.y += (state.playerYSpeed + state.scrollSpeed * 2) * dt;
    }
  }
  player.x = Math.min(Math.max(player.x, player.w * 0.5), state.width - player.w * 0.5);
  player.y = Math.min(Math.max(player.y, player.h * 0.5), state.height - player.h * 0.5);

  state.fireCooldown -= dt;
  while (state.fireCooldown <= 0) {
    spawnBullet();
    state.fireCooldown += 0.1;
  }

  if (state.processedEnemies < LEVEL_ENEMY_TARGET) {
    if (state.elapsed >= 5) {
      state.spawnCooldown -= dt;
      while (state.spawnCooldown <= 0 && state.processedEnemies + state.enemies.length < LEVEL_ENEMY_TARGET) {
        spawnEnemy();
        state.spawnCooldown += 1;
      }
    }
    state.groundSpawnCooldown -= dt;
    while (state.groundSpawnCooldown <= 0) {
      spawnGroundUnit();
      state.groundSpawnCooldown += GROUND_SPAWN_INTERVAL;
    }
    if (!state.conveyorSpawned && state.elapsed >= state.conveyorTriggerTime) {
      state.conveyorSpawned = true;
      spawnConveyorEvent();
    }
  } else if (!state.boss) {
    spawnBoss();
  }

  for (let i = state.bullets.length - 1; i >= 0; i -= 1) {
    const b = state.bullets[i];
    b.y += b.vy * dt;
    if (b.y < -b.tail) state.bullets.splice(i, 1);
  }

  for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
    const enemy = state.enemies[i];
    enemy.y += enemy.vy * dt;
    if (enemy.y - enemy.h * 0.5 > state.height) {
      state.enemies.splice(i, 1);
      state.processedEnemies += 1;
      continue;
    }
    if (circlesOverlap(enemy, player)) {
      damagePlayer();
      destroyRegularEnemyAt(i);
    }
  }

  for (let i = state.groundUnits.length - 1; i >= 0; i -= 1) {
    const unit = state.groundUnits[i];
    unit.y += state.scrollSpeed * dt;
    if (unit.kind === "turret") {
      unit.rotation += (Math.PI * 2 * dt) / TURRET_ROTATION_SECONDS;
    }
    updateGroundUnitFire(unit, dt);
    if (unit.y - unit.h * 0.5 > state.height) state.groundUnits.splice(i, 1);
  }

  if (state.conveyor) {
    const conveyor = state.conveyor;
    conveyor.y += state.scrollSpeed * dt;
    conveyor.tankOffset += conveyor.tankDir * conveyor.tankSpeed * dt;
    const minOffset = conveyor.tankW * 0.5;
    const maxOffset = conveyor.w - conveyor.tankW * 0.5;
    if (conveyor.tankOffset < minOffset) {
      conveyor.tankOffset = minOffset;
      conveyor.tankDir = 1;
    }
    if (conveyor.tankOffset > maxOffset) {
      conveyor.tankOffset = maxOffset;
      conveyor.tankDir = -1;
    }

    if (conveyor.tankAlive) {
      if (!conveyor.tankEnteredScreen && conveyor.y + conveyor.h * 0.5 >= 0) {
        conveyor.tankEnteredScreen = true;
        fireConveyorTank(conveyor);
        conveyor.tankFireCooldown = GROUND_FIRE_INTERVAL;
      } else if (conveyor.tankEnteredScreen) {
        conveyor.tankFireCooldown -= dt;
        while (conveyor.tankFireCooldown <= 0) {
          fireConveyorTank(conveyor);
          conveyor.tankFireCooldown += GROUND_FIRE_INTERVAL;
        }
      }
    }

    if (conveyor.y - conveyor.h * 0.5 > state.height) state.conveyor = null;
  }

  for (let i = state.enemyProjectiles.length - 1; i >= 0; i -= 1) {
    const p = state.enemyProjectiles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.y < -p.radius * 2 || p.y > state.height + p.radius * 2 || p.x < -p.radius * 2 || p.x > state.width + p.radius * 2) {
      state.enemyProjectiles.splice(i, 1);
      continue;
    }
    if (circlesOverlap(p, player)) {
      state.enemyProjectiles.splice(i, 1);
      damagePlayer();
    }
  }

  for (let i = state.bullets.length - 1; i >= 0; i -= 1) {
    const bullet = state.bullets[i];
    let consumed = false;

    for (let j = state.enemies.length - 1; j >= 0; j -= 1) {
      if (!circlesOverlap(bullet, state.enemies[j])) continue;
      state.enemies[j].hp -= 1;
      if (state.enemies[j].hp <= 0) destroyRegularEnemyAt(j);
      consumed = true;
      break;
    }
    if (consumed) {
      state.bullets.splice(i, 1);
      continue;
    }

    for (let j = state.groundUnits.length - 1; j >= 0; j -= 1) {
      if (!circlesOverlap(bullet, state.groundUnits[j])) continue;
      state.groundUnits[j].hp -= 1;
      if (state.groundUnits[j].hp <= 0) destroyGroundUnitAt(j);
      consumed = true;
      break;
    }
    if (consumed) {
      state.bullets.splice(i, 1);
      continue;
    }

    if (state.conveyor && state.conveyor.tankAlive) {
      const conveyor = state.conveyor;
      const pos = getConveyorTankPosition(conveyor);
      const tankHitbox = { x: pos.x, y: pos.y, radius: conveyor.tankH * 0.36 };
      if (circlesOverlap(bullet, tankHitbox)) {
        conveyor.tankHp -= 1;
        if (conveyor.tankHp <= 0) {
          conveyor.tankAlive = false;
          state.score += 1;
          spawnExplosion(pos.x, pos.y, "#ff8c8c");
          playExplosionSound();
          spawnStarAt(pos.x, pos.y);
          updateHud();
        }
        state.bullets.splice(i, 1);
        continue;
      }
    }

    if (state.boss && state.boss.state !== "dying" && circlesOverlap(bullet, state.boss)) {
      state.boss.hp -= 1;
      if (state.boss.hp <= 0) startBossDying();
      state.bullets.splice(i, 1);
    }
  }

  for (let i = state.stars.length - 1; i >= 0; i -= 1) {
    const star = state.stars[i];
    star.y += star.vy * dt;
    if (star.y - star.size > state.height) {
      state.stars.splice(i, 1);
      continue;
    }
    if (circlesOverlap(star, player)) {
      state.starCount += star.value;
      updateHud();
      state.stars.splice(i, 1);
      playBellSound();
    }
  }

  updateBoss(dt);

  for (let i = state.explosions.length - 1; i >= 0; i -= 1) {
    const particles = state.explosions[i];
    for (let j = particles.length - 1; j >= 0; j -= 1) {
      const p = particles[j];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(j, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.98;
      p.vy *= 0.98;
    }
    if (particles.length === 0) state.explosions.splice(i, 1);
  }

  clampAllEntities();
}

function drawMap() {
  const pattern = ctx.createPattern(mapLayer, "repeat");
  if (!pattern) return;
  ctx.save();
  ctx.translate(0, state.mapOffset % mapLayer.height);
  ctx.fillStyle = pattern;
  ctx.fillRect(0, -mapLayer.height, state.width, state.height + mapLayer.height * 2);
  ctx.restore();
}

function drawPlayer(player) {
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.beginPath();
  ctx.moveTo(0, -player.h * 0.52);
  ctx.lineTo(-player.w * 0.25, -player.h * 0.06);
  ctx.lineTo(-player.w * 0.52, player.h * 0.44);
  ctx.lineTo(-player.w * 0.18, player.h * 0.26);
  ctx.lineTo(0, player.h * 0.08);
  ctx.lineTo(player.w * 0.18, player.h * 0.26);
  ctx.lineTo(player.w * 0.52, player.h * 0.44);
  ctx.lineTo(player.w * 0.25, -player.h * 0.06);
  ctx.closePath();
  ctx.fillStyle = "#9be8ff";
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(2, player.w * 0.05);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, -player.h * 0.34);
  ctx.lineTo(0, player.h * 0.2);
  ctx.moveTo(-player.w * 0.1, -player.h * 0.12);
  ctx.lineTo(-player.w * 0.36, player.h * 0.3);
  ctx.moveTo(player.w * 0.1, -player.h * 0.12);
  ctx.lineTo(player.w * 0.36, player.h * 0.3);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#ffffff";
  ctx.font = `${Math.max(12, player.h * 0.22)}px "Segoe UI", "Microsoft JhengHei", sans-serif`;
  ctx.textBaseline = "middle";
  ctx.fillText(`HP ${player.hp}/${player.maxHp}`, player.x + player.w * 0.62, player.y - player.h * 0.5);
}

function drawEnemy(enemy) {
  ctx.save();
  ctx.translate(enemy.x, enemy.y);
  ctx.beginPath();
  ctx.moveTo(0, enemy.h * 0.52);
  ctx.lineTo(-enemy.w * 0.26, enemy.h * 0.06);
  ctx.lineTo(-enemy.w * 0.5, -enemy.h * 0.42);
  ctx.lineTo(-enemy.w * 0.16, -enemy.h * 0.24);
  ctx.lineTo(0, -enemy.h * 0.09);
  ctx.lineTo(enemy.w * 0.16, -enemy.h * 0.24);
  ctx.lineTo(enemy.w * 0.5, -enemy.h * 0.42);
  ctx.lineTo(enemy.w * 0.26, enemy.h * 0.06);
  ctx.closePath();
  ctx.fillStyle = "#141414";
  ctx.fill();
  ctx.strokeStyle = "#ea4343";
  ctx.lineWidth = Math.max(2, enemy.w * 0.05);
  ctx.beginPath();
  ctx.moveTo(0, enemy.h * 0.34);
  ctx.lineTo(0, -enemy.h * 0.22);
  ctx.moveTo(-enemy.w * 0.08, enemy.h * 0.14);
  ctx.lineTo(-enemy.w * 0.34, -enemy.h * 0.25);
  ctx.moveTo(enemy.w * 0.08, enemy.h * 0.14);
  ctx.lineTo(enemy.w * 0.34, -enemy.h * 0.25);
  ctx.stroke();
  ctx.restore();
}

function drawGroundUnit(unit) {
  ctx.save();
  ctx.translate(unit.x, unit.y);
  if (unit.kind === "turret") {
    ctx.fillStyle = "#3c3c3c";
    ctx.beginPath();
    ctx.arc(0, 0, unit.h * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(unit.rotation);
    ctx.fillStyle = "#1d1d1d";
    ctx.fillRect(-unit.w * 0.08, -unit.h * 0.35, unit.w * 0.16, unit.h * 0.7);
    ctx.fillStyle = "#d74444";
    ctx.fillRect(-unit.w * 0.03, -unit.h * 0.35, unit.w * 0.06, unit.h * 0.7);
    ctx.restore();
    return;
  }
  ctx.fillStyle = "#434343";
  ctx.fillRect(-unit.w * 0.5, -unit.h * 0.34, unit.w, unit.h * 0.68);
  ctx.fillStyle = "#2a2a2a";
  ctx.fillRect(-unit.w * 0.36, -unit.h * 0.44, unit.w * 0.72, unit.h * 0.22);
  ctx.fillStyle = "#151515";
  if (unit.kind === "tank1") {
    ctx.fillRect(-unit.w * 0.06, -unit.h * 0.44, unit.w * 0.12, unit.h * 0.7);
  } else {
    ctx.fillRect(-unit.w * 0.22, -unit.h * 0.44, unit.w * 0.1, unit.h * 0.7);
    ctx.fillRect(unit.w * 0.12, -unit.h * 0.44, unit.w * 0.1, unit.h * 0.7);
  }
  ctx.fillStyle = "#d74444";
  ctx.fillRect(-unit.w * 0.34, -unit.h * 0.03, unit.w * 0.68, unit.h * 0.06);
  ctx.restore();
}

function drawConveyor(conveyor) {
  ctx.save();
  ctx.translate(conveyor.x, conveyor.y);
  ctx.fillStyle = "#4a4f58";
  ctx.fillRect(-conveyor.w * 0.5, -conveyor.h * 0.5, conveyor.w, conveyor.h);
  ctx.fillStyle = "#2d3138";
  ctx.fillRect(-conveyor.w * 0.48, -conveyor.h * 0.24, conveyor.w * 0.96, conveyor.h * 0.48);
  ctx.strokeStyle = "#808894";
  ctx.lineWidth = 2;
  for (let x = -conveyor.w * 0.46; x <= conveyor.w * 0.46; x += Math.max(18, conveyor.w * 0.06)) {
    ctx.beginPath();
    ctx.moveTo(x, -conveyor.h * 0.22);
    ctx.lineTo(x + conveyor.h * 0.3, conveyor.h * 0.22);
    ctx.stroke();
  }

  if (conveyor.tankAlive) {
    const tankPos = getConveyorTankPosition(conveyor);
    ctx.translate(tankPos.x - conveyor.x, tankPos.y - conveyor.y);
    ctx.fillStyle = "#414141";
    ctx.fillRect(-conveyor.tankW * 0.5, -conveyor.tankH * 0.34, conveyor.tankW, conveyor.tankH * 0.68);
    ctx.fillStyle = "#2a2a2a";
    ctx.fillRect(-conveyor.tankW * 0.38, -conveyor.tankH * 0.44, conveyor.tankW * 0.76, conveyor.tankH * 0.24);
    ctx.fillStyle = "#121212";
    ctx.fillRect(-conveyor.tankW * 0.22, -conveyor.tankH * 0.44, conveyor.tankW * 0.1, conveyor.tankH * 0.7);
    ctx.fillRect(conveyor.tankW * 0.12, -conveyor.tankH * 0.44, conveyor.tankW * 0.1, conveyor.tankH * 0.7);
    ctx.fillStyle = "#d74444";
    ctx.fillRect(-conveyor.tankW * 0.34, -conveyor.tankH * 0.03, conveyor.tankW * 0.68, conveyor.tankH * 0.06);
  }
  ctx.restore();
}

function drawBoss(boss) {
  if (boss.state === "dying" && boss.deathBlastsLeft <= 0) return;
  ctx.save();
  ctx.translate(boss.x, boss.y);
  ctx.fillStyle = "#222";
  ctx.beginPath();
  ctx.ellipse(0, 0, boss.w * 0.38, boss.h * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#3a3a3a";
  ctx.fillRect(-boss.w * 0.55, -boss.h * 0.06, boss.w * 1.1, boss.h * 0.12);
  ctx.fillStyle = "#565656";
  ctx.fillRect(-boss.w * 0.2, boss.h * 0.05, boss.w * 0.4, boss.h * 0.3);
  ctx.fillStyle = "#171717";
  ctx.fillRect(-boss.w * 0.35, boss.h * 0.24, boss.w * 0.08, boss.h * 0.36);
  ctx.fillRect(boss.w * 0.27, boss.h * 0.24, boss.w * 0.08, boss.h * 0.36);
  ctx.fillStyle = "#d74444";
  ctx.fillRect(-boss.w * 0.15, boss.h * 0.28, boss.w * 0.3, boss.h * 0.08);
  ctx.restore();

  ctx.fillStyle = "#ffffff";
  ctx.font = `${Math.max(13, boss.h * 0.14)}px "Segoe UI", "Microsoft JhengHei", sans-serif`;
  ctx.textAlign = "center";
  ctx.fillText(`BOSS HP ${Math.max(0, boss.hp)}/${boss.maxHp}`, boss.x, boss.y - boss.h * 0.55);
  ctx.textAlign = "left";
}

function drawBullet(b) {
  const grad = ctx.createLinearGradient(b.x, b.y + b.tail, b.x, b.y);
  grad.addColorStop(0, "rgba(131, 233, 255, 0)");
  grad.addColorStop(1, "rgba(255, 255, 255, 0.95)");
  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(2, b.radius * 1.2);
  ctx.beginPath();
  ctx.moveTo(b.x, b.y + b.tail);
  ctx.lineTo(b.x, b.y + b.radius);
  ctx.stroke();
  ctx.fillStyle = "#d5f9ff";
  ctx.beginPath();
  ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawEnemyProjectile(p) {
  const grad = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.radius * 2.8);
  grad.addColorStop(0, "rgba(255, 214, 128, 0.95)");
  grad.addColorStop(1, "rgba(255, 117, 72, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.radius * 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffdb78";
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawStar(s) {
  const spikes = 5;
  const outer = s.size * 0.36;
  const inner = outer * 0.47;
  let rot = Math.PI / 2 * 3;
  const step = Math.PI / spikes;
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.beginPath();
  ctx.moveTo(0, -outer);
  for (let i = 0; i < spikes; i += 1) {
    ctx.lineTo(Math.cos(rot) * outer, Math.sin(rot) * outer);
    rot += step;
    ctx.lineTo(Math.cos(rot) * inner, Math.sin(rot) * inner);
    rot += step;
  }
  ctx.closePath();
  ctx.fillStyle = "#ffe167";
  ctx.fill();
  ctx.strokeStyle = "#fff5ad";
  ctx.lineWidth = Math.max(1.5, s.size * 0.05);
  ctx.stroke();
  ctx.restore();
}

function drawExplosions() {
  for (const particles of state.explosions) {
    for (const p of particles) {
      const t = 1 - p.age / p.life;
      ctx.globalAlpha = Math.max(0, t);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * t, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function render() {
  ctx.clearRect(0, 0, state.width, state.height);
  if (state.mode === "home") return;

  drawMap();
  if (state.conveyor) drawConveyor(state.conveyor);
  for (const unit of state.groundUnits) drawGroundUnit(unit);
  for (const star of state.stars) drawStar(star);
  for (const bullet of state.bullets) drawBullet(bullet);
  for (const projectile of state.enemyProjectiles) drawEnemyProjectile(projectile);
  for (const enemy of state.enemies) drawEnemy(enemy);
  if (state.boss) drawBoss(state.boss);
  if (state.player) drawPlayer(state.player);
  drawExplosions();
}

let lastTs = performance.now();
function loop(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (state.mode === "playing") updateGame(dt);
  else if (state.mode === "result") updateResultReveal(dt);
  render();
  requestAnimationFrame(loop);
}

playBtn.addEventListener("click", () => {
  ensureAudioContext();
  playImpactSound();
  startGame();
});

window.addEventListener("keydown", (event) => {
  if (event.key in keys) {
    keys[event.key] = true;
    event.preventDefault();
  }
});

window.addEventListener("keyup", (event) => {
  if (event.key in keys) {
    keys[event.key] = false;
    event.preventDefault();
  }
});

function tryDismissResult() {
  if (state.mode === "result" && state.resultClickReady) backToHome();
}

window.addEventListener("mousedown", tryDismissResult);
window.addEventListener("touchend", tryDismissResult, { passive: true });

canvas.addEventListener(
  "touchstart",
  (ev) => {
    if (state.mode !== "playing") return;
    ev.preventDefault();
    syncTouchTargetFromEvent(ev);
  },
  { passive: false }
);

canvas.addEventListener(
  "touchmove",
  (ev) => {
    if (state.mode !== "playing") return;
    ev.preventDefault();
    syncTouchTargetFromEvent(ev);
  },
  { passive: false }
);

canvas.addEventListener(
  "touchend",
  (ev) => {
    if (state.mode !== "playing") return;
    ev.preventDefault();
    if (ev.touches.length === 0) state.touchTarget = null;
  },
  { passive: false }
);

canvas.addEventListener("touchcancel", () => {
  state.touchTarget = null;
});

window.addEventListener("resize", resize);
resize();
setScreen("home");
requestAnimationFrame(loop);
