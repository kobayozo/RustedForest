import * as THREE from 'three';
import { getGroundHeight, resolveCircleColliders } from '../physics/collision.js';
import { damp, dampAngle, lerp, accumulateKnockback } from '../utils/math.js';
import { SoulsMeleeBrain } from './soulsCombat.js';
import { clampMove } from '../utils/animation.js';
import { createFireBreath } from '../combat/fireBreath.js';
import { CASTLE_ANCHOR, DRAGON_FIELD_ARENA } from '../world/terrain.js';

// ドラゴン基本パラメータ
const DETECT_RADIUS = 22;
const LOSE_RADIUS = 30;
const WANDER_RADIUS = 5;
const BODY_RADIUS = 2.2;

// エンカウント演出: 初回発見時に城の外へ飛び立ち、外周を旋回してから
// 野外アリーナ(DRAGON_FIELD_ARENA)付近へ降り立つ
const FLY_INTRO_DURATION = 7.5;
const FLY_TAKEOFF_FRAC = 0.16;
const FLY_ARC_END_FRAC = 0.78;
const FLY_RADIUS_MARGIN = 14; // 城壁(CASTLE_ANCHOR.radius)からどれだけ外を飛ぶか
const FLY_ALTITUDE = 16;
const FLY_TURN_LAMBDA = 3.2;
// ルート回転のピン留め(pinRootRotation)が骨ごとの対応表を使うよう修正されたことで
// 追加補正が不要になった(実測で内積0.97、旧+90°補正を残すと横向きになるため撤去)
const FLY_YAW_CORRECTION = 0;

const WALK_SPEED = 2.8;
const CHASE_SPEED = 5.0;
const CHASE_SPEED_P2 = 6.8;
const TURN_LAMBDA = 3.5;
const ACCEL_LAMBDA = 5;
const IDLE_PAUSE_RANGE = [1.5, 3.0];

// walk/run は同一クリップ(dragon_walk)の使い回しのため、実速度に応じてtimeScaleを
// 連続的に変える(WALK_SPEEDで再生倍率1.1になるよう校正)。固定倍率だと実移動量と
// 歩行サイクルがズレて足が滑って見える
const WALK_ANIM_REF_SPEED = WALK_SPEED;
const WALK_ANIM_REF_TIMESCALE = 1.1;

const ENEMY_MAX_HP = 280;

// ---- 攻撃パラメータ ----
// 薙ぎ(skill05)／旧skill08 は使わず、噛みつき／爪／叩きつけ／前足接地の吠えブレス／尻尾なぎ払い

const BITE_DAMAGE = 28;
const BITE_RANGE = 5.2;
const BITE_COOLDOWN = 2.4;
// bite は頭ボーンの短い噛みつき窓。clip 再切り出し後の正規化時刻
const BITE_IMPACT_T = 0.72;
const BITE_IMPACT_END = 0.98;
const BITE_HEAD_RADIUS = 1.55;

const CLAW_DAMAGE = 24;
const CLAW_RANGE = 6.2;
const CLAW_COOLDOWN = 2.8;
// clip 再切り出し後も「右腕が伸び切る」実測区間に合わせる
const CLAW_IMPACT_T = 0.76;
const CLAW_IMPACT_END = 0.98;
const CLAW_ARM_RADIUS = 2.15;

const SLAM_DAMAGE = 45;
const SLAM_RANGE = 5.5;
const SLAM_COOLDOWN = 5.5;
const SLAM_IMPACT_T = 0.62;
const SLAM_IMPACT_END = 0.9;
const SLAM_ARM_RADIUS = 2.5;
const SLAM_MAX_HAND_Y = 2.6;
const SLAM_TELEGRAPH_T = 0.22; // 振り上げ中の地面予兆

const ROAR_DAMAGE = 22;
const ROAR_RANGE = 10.0;
const ROAR_COOLDOWN = 6.5;
// 口全開〜ブレス継続中を着弾。炎可視中は薄い DoT
const ROAR_IMPACT_T = 0.42;
const ROAR_IMPACT_END = 1.0;
const ROAR_CONE_LENGTH = 12.0;
const ROAR_CONE_HALF = 0.55;
const ROAR_DOT_TICK = 0.4;
const ROAR_DOT_DAMAGE = 8;
// 口が前へ開いたポーズを長く見せ、そのあいだ口先から炎を吐き続ける
const ROAR_SCALE = 0.4;

// 前方ライン炎(旧: 周囲バースト)。roar の頭円錐と視覚・判定を分ける
const TAIL_DAMAGE = 30;
const TAIL_RANGE = 9.0;
const TAIL_COOLDOWN = 6.0;
const TAIL_IMPACT_T = 0.42;
const TAIL_IMPACT_END = 1.0;
const TAIL_CONE_HALF = 0.32; // 細い前方ライン
const TAIL_SCALE = 0.4;

// 尻尾なぎ払い攻撃。専用クリップが無く、skill05は途中で前脚が浮くため使わない。
// idle 接地ポーズのまま尻尾ボーンだけをコードで振ってなぎ払いを作る
const TAILSWING_DAMAGE = 26;
const TAILSWING_RANGE = 7.6;
const TAILSWING_COOLDOWN = 5.0;
const TAILSWING_IMPACT_T = 0.36;
const TAILSWING_IMPACT_END = 0.78;
const TAILSWING_RADIUS = 1.45;
const TAILSWING_SWEEP = Math.PI * 0.95;
const TAILSWING_YAW_WINDUP = 0.38;

// フェーズ2移行: 口が前へ開く攻撃モーションで、その向きに炎を吐く
const ENRAGE_DAMAGE = 30;
const ENRAGE_DOT_DAMAGE = 12;
const ENRAGE_DOT_TICK = 0.4;
const ENRAGE_SCALE = 0.4;

// P2 限定: slam 着弾に短い衝撃波を足してルール変化を明示
const P2_STOMP_RADIUS = 4.4;
const P2_STOMP_DAMAGE = 20;

// 攻撃を出すにはこれ以上プレイヤー方向を向いていないといけない(理不尽な瞬間
// 振り向きを防ぎ、背後・側面に回られたら旋回で向き直ってから攻撃させる)
const FACING_ATTACK_MIN_DOT = 0.82; // 約35度以内
const FACE_TURN_LAMBDA = 4.2;

const MAX_MOVE_SPEED = 8.0;

const ATTACK_TIME_SCALE = 1.9;
const CHAIN_HIT_CHANCE = 0.34;
const CHAIN_HIT_CHANCE_P2 = 0.46;
const CHAIN_RECOVER = 0.16;
const RECOVER_BY_TYPE = {
  bite: [0.22, 0.32],
  claw: [0.24, 0.36],
  slam: [0.4, 0.55],
  roar: [0.28, 0.4],
  tailSwipe: [0.3, 0.42],
  tailSwing: [0.26, 0.38],
};
const HIT_STUN_DURATION = 0.7;
const PLAYER_HURTBOX_HEIGHT = 1.0;
const PLAYER_HURTBOX_RADIUS = 0.4;
const STOMP_INTERVAL = 0.52;

/** 攻撃タイプ → 再生するアニメートステート */
const ATTACK_ANIM = {
  bite: 'attack',
  claw: 'attack2',
  slam: 'attackSlam',
  roar: 'attackRoar',
  tailSwipe: 'attackTail',
  // skill05(attackSwipe)は途中で前脚が浮くため使わず、idle上で尻尾だけ手続き的に振る
  tailSwing: 'idle',
};
const TAILSWING_ANIM_DURATION = 1.55;

function randRange([min, max]) {
  return min + Math.random() * (max - min);
}

function findBoneByIncludes(root, needles) {
  let found = null;
  root.traverse((obj) => {
    if (found || !obj.isBone) return;
    const n = obj.name || '';
    if (needles.some((s) => n.includes(s))) found = obj;
  });
  return found;
}

function collectBonesByIncludes(root, needles) {
  const out = [];
  root.traverse((obj) => {
    if (!obj.isBone) return;
    const n = obj.name || '';
    if (needles.some((s) => n.includes(s))) out.push(obj);
  });
  return out;
}

/** 点と線分の最短距離 */
function distPointToSegment(p, a, b, tmp = new THREE.Vector3()) {
  tmp.subVectors(b, a);
  const lenSq = tmp.lengthSq();
  if (lenSq < 1e-8) return p.distanceTo(a);
  let t = ((p.x - a.x) * tmp.x + (p.y - a.y) * tmp.y + (p.z - a.z) * tmp.z) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + tmp.x * t;
  const cy = a.y + tmp.y * t;
  const cz = a.z + tmp.z * t;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const dz = p.z - cz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export const MODEL_YAW_OFFSET = Math.PI;

// ドラゴンAI。フェーズ移行・複数攻撃パターン・突進を持つ
export class DragonAI {
  constructor(root, animator, homePosition) {
    this.root = root;
    this.animator = animator;
    this.home = homePosition.clone();
    this.position = homePosition.clone();
    this.yaw = Math.random() * Math.PI * 2;
    this.speed = 0;
    this.state = 'idle';

    this.wanderTarget = null;
    this.idleTimer = randRange(IDLE_PAUSE_RANGE);

    this.hp = ENEMY_MAX_HP;
    this.maxHp = ENEMY_MAX_HP;
    this.alive = true;
    this.name = 'ドラゴン';
    this.bodyRadius = BODY_RADIUS;

    // 頭・両腕チェーン（指先まで）・尻尾チェーン
    this.headBone = findBoneByIncludes(root, ['Head_011', 'Head']);
    // 頭の子、鼻先ヘルパー。ローカル+Xが吻の向き
    this.mouthBone = findBoneByIncludes(root, ['Point021_018', 'Point021']);
    this.leftArmBones = collectBonesByIncludes(root, [
      'L-UpperArm',
      'L-Forearm',
      'L-Hand',
      'L-Finger',
      'L-Thumb',
    ]);
    this.rightArmBones = collectBonesByIncludes(root, [
      'R-UpperArm',
      'R-Forearm',
      'R-Hand',
      'R-Finger',
      'R-Thumb',
      'R-Wing',
      'R_Wing',
    ]);
    if (this.leftArmBones.length === 0) {
      this.leftArmBones = [
        findBoneByIncludes(root, ['L-UpperArm_038', 'L-UpperArm']),
        findBoneByIncludes(root, ['L-Forearm_039', 'L-Forearm']),
        findBoneByIncludes(root, ['L-Hand_040', 'L-Hand']),
      ].filter(Boolean);
    }
    if (this.rightArmBones.length === 0) {
      this.rightArmBones = [
        findBoneByIncludes(root, ['R-UpperArm_053', 'R-UpperArm']),
        findBoneByIncludes(root, ['R-Forearm_054', 'R-Forearm']),
        findBoneByIncludes(root, ['R-Hand_055', 'R-Hand']),
      ].filter(Boolean);
    }
    this.armBones = [...this.leftArmBones, ...this.rightArmBones];
    const leftClav = findBoneByIncludes(root, ['L-Clavicle']);
    this._leftHoldBones = [leftClav, ...this.leftArmBones].filter(Boolean);
    this._spineBone = findBoneByIncludes(root, ['Spine2_07', 'Spine2', 'Spine1']);
    // 噛みつき/爪(前足の掴みかかり)は手〜指先だけを判定に使う(上腕・前腕は
    // ほとんど動かず、含めると当たり判定が実際の爪より広く/長く残ってしまう)
    this._clawTipBonesL = this.leftArmBones.filter((b) => /Forearm|Hand|Finger/.test(b.name || ''));
    this._clawTipBonesR = this.rightArmBones.filter((b) => /Forearm|Hand|Finger/.test(b.name || ''));
    if (this._clawTipBonesR.length === 0) this._clawTipBonesR = this.rightArmBones.slice(-3);
    this.tailBones = collectBonesByIncludes(root, [
      'Bone001_0147',
      'Bone002_0148',
      'Bone003_0149',
      'Bone004_0150',
      'Bone005_0151',
      'Bone006_0152',
      'Bone007_0153',
      'Bone008_0154',
    ]);
    if (this.tailBones.length === 0) {
      const tip = findBoneByIncludes(root, ['Bone008_0154', 'Bone008']);
      if (tip) this.tailBones = [tip];
    }
    this._plantBones = [
      findBoneByIncludes(root, ['L-Foot_0118', 'L-Foot']),
      findBoneByIncludes(root, ['R-Foot_0133', 'R-Foot']),
      findBoneByIncludes(root, ['L-Hand_040', 'L-Hand']),
      findBoneByIncludes(root, ['R-Hand_055', 'R-Hand']),
    ].filter(Boolean);
    this._mesh = root.children[0] || null;
    this._meshBaseY = this._mesh ? this._mesh.position.y : 0;
    this._bonePos = new THREE.Vector3();
    this._bonePosB = new THREE.Vector3();
    this._playerCenter = new THREE.Vector3();
    this._qA = new THREE.Quaternion();
    this._qB = new THREE.Quaternion();
    this._qC = new THREE.Quaternion();
    this._captureLeftArmRest();

    this.action = null;
    this.attackType = null;
    this._attackAnimKey = 'attack';
    this._hitApplied = false;
    this._savedPlayerPos = new THREE.Vector3();

    this._cooldowns = {
      bite: 0,
      claw: 1.2,
      slam: 3.5,
      roar: 4.0,
      tailSwipe: 2.5,
      tailSwing: 1.8,
    };
    this._tailSwingSign = 1;

    this.knockback = new THREE.Vector3();
    this.deathTimer = 0;
    this.deathDuration = 7.0;

    // ソウル系: 間合い・溜め・ロール狩り・攻撃後隙
    this._patience = 0;
    this._strafeSign = Math.random() < 0.5 ? 1 : -1;
    this._strafeTimer = 0;
    this._recoverTimer = 0;
    this._comboLeft = 0;
    this._preferType = null;
    this._hitLanded = false;
    this._trackLock = false;
    this._maxKnock = 2.5;
    this._up = new THREE.Vector3(0, 1, 0);
    this._breath = null;
    this._tailBreathStarted = false;
    this._roarBreathStarted = false;
    this._sfx = null;
    this._stompTimer = 0;
    this._slamStompPlayed = false;
    this._aggroGrowled = false;

    // エンカウント時の飛行演出
    this._hasFlownIntro = false;
    this._flyElapsed = 0;
    this._flyDuration = FLY_INTRO_DURATION;
    this._hasEnraged = false;
    this._enrageClipDuration = 1;
    this._flyStartAngle = 0;
    this._flySweep = 0;
    this._flyRadius = 0;
    this._flyAltitude = 0;
    this._flyStart = new THREE.Vector3();
    this._flyCenter = new THREE.Vector3();
    this._flyLandPos = new THREE.Vector3();
    this._flyTmp = new THREE.Vector3();

    this.brain = new SoulsMeleeBrain({
      preferredRange: 5.2,
      attackRange: 6.0,
      closeRange: 3.2,
      engageRange: 14,
      aggression: 0.78,
      patienceMin: 0.12,
      patienceMax: 0.35,
      poiseMax: 120,
      rollCatchChance: 0.7,
      punishChance: 0.55,
      delayedChance: 0.35,
      recoverTime: [0.22, 0.4],
      repositionChance: 0.28,
      facingYawOffset: Math.PI,
    });

    this._hyperArmorUntilT = 0;
    this._hyperArmorEndT = 0;
    this._lastAttackT = 0;
    this._breathDotTimer = 0;
    this._p2ShockDone = false;
    this._slamTelegraph = null;
    this._tailYawBase = 0;
    this._headFwd = new THREE.Vector3();
    this._openingDuel = 0;
  }

  /** 着弾窓内だけハイパーアーマー。予備・後隙は怯み可 */
  inHyperArmorWindow() {
    if (this.action === 'enrage') return true;
    if (this.action !== 'attack') return false;
    const t = this._lastAttackT ?? 0;
    return t >= this._hyperArmorUntilT && t <= this._hyperArmorEndT;
  }

  /** 鼻先のワールド座標。Point021 は頭の子で吻の先端 */
  _mouthOrigin(out) {
    const bone = this.mouthBone || this.headBone;
    if (bone) bone.getWorldPosition(out);
    else out.set(this.position.x, this.position.y + 3.2, this.position.z);
    return out;
  }

  /** 頭の中心から鼻先へ。炎と円錐判定の向き */
  _mouthForward() {
    if (this.mouthBone && this.headBone) {
      this.mouthBone.getWorldPosition(this._bonePos);
      this.headBone.getWorldPosition(this._bonePosB);
      this._headFwd.subVectors(this._bonePos, this._bonePosB);
      if (this._headFwd.lengthSq() > 0.04) return this._headFwd.normalize();
    }
    this._headFwd.set(-Math.sin(this.yaw), -0.2, -Math.cos(this.yaw));
    return this._headFwd.normalize();
  }

  /** 口先が胴の正面を向いている（上を向く咆哮では炎を出さない） */
  _mouthAimsForward() {
    const f = this._mouthForward();
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const horiz = Math.hypot(f.x, f.z) || 1;
    const dot = (f.x * fx + f.z * fz) / horiz;
    return f.y < 0.42 && dot > 0.62;
  }

  setSfxHandler(fn) {
    this._sfx = fn;
  }

  _playSfx(kind) {
    this._sfx?.(kind);
  }

  get phase() {
    return this.hp / this.maxHp < 0.5 ? 2 : 1;
  }

  update(dt, playerPosition, onPlayerHit, playerCtx = null) {
    if (this.action === 'dead') {
      this._updateDeath(dt);
      return;
    }
    if (this.action === 'fly') {
      this._updateFlyIntro(dt, playerPosition);
      return;
    }
    if (this.action === 'enrage') {
      this._updateEnrage(dt, playerPosition, onPlayerHit);
      return;
    }

    for (const k of Object.keys(this._cooldowns)) {
      if (this._cooldowns[k] > 0) this._cooldowns[k] -= dt;
    }
    if (this._recoverTimer > 0) this._recoverTimer -= dt;
    if (this._patience > 0) this._patience -= dt;
    if (this._openingDuel > 0) this._openingDuel -= dt;

    if (this.knockback.lengthSq() > 1e-4) {
      if (this.knockback.length() > this._maxKnock) this.knockback.setLength(this._maxKnock);
      const step = this.knockback.clone().multiplyScalar(dt);
      const capped = clampMove(step.x, step.z, MAX_MOVE_SPEED * dt);
      this.position.x += capped.dx;
      this.position.z += capped.dz;
      this.knockback.multiplyScalar(Math.max(0, 1 - 14 * dt));
    }

    this._updateBreath(dt);

    if (this.action === 'attack') {
      this.animator.update(dt);
      this._syncRoot();
      this.root.updateMatrixWorld(true);
      this._updateAttack(dt, playerPosition, onPlayerHit, playerCtx);
      this.position.y = getGroundHeight(this.position.x, this.position.z);
      const resolved = resolveCircleColliders(this.position.x, this.position.z, BODY_RADIUS);
      this.position.x = resolved.x;
      this.position.z = resolved.z;
      this._syncRoot();
      return;
    } else if (this.action === 'hit') {
      this._updateHit();
    } else {
      this._updateMove(dt, playerPosition, playerCtx);
      this._updateMoveSfx(dt);
    }

    // _updateMove内でこのフレーム中に飛行演出が始まった場合、地面/コライダー
    // 拘束をかけると離陸できないためスキップする(次フレームは冒頭のfly分岐で処理)
    if (this.action !== 'fly') {
      this.position.y = getGroundHeight(this.position.x, this.position.z);
      const resolved = resolveCircleColliders(this.position.x, this.position.z, BODY_RADIUS);
      this.position.x = resolved.x;
      this.position.z = resolved.z;
    }
    this.animator.update(dt);
    this._syncRoot();
  }

  _updateMove(dt, playerPosition, playerCtx = null) {
    const dist = this.position.distanceTo(playerPosition);

    if (this.state === 'chase') {
      if (dist > LOSE_RADIUS) {
        this.state = 'idle';
        this.idleTimer = randRange(IDLE_PAUSE_RANGE);
        this.brain.resetCombat();
        this._aggroGrowled = false;
      }
    } else if (dist < DETECT_RADIUS) {
      this.state = 'chase';
      this.brain.resetCombat();
      this._patience = randRange([0.3, 0.8]);
      if (!this._aggroGrowled) {
        this._aggroGrowled = true;
        this._playSfx('growl');
        // 初回エンカウントのみ、地上戦の前に城の外を飛んで野外アリーナへ移動する
        if (!this._hasFlownIntro) {
          this._startFlyIntro(playerPosition);
          return;
        }
      }
    }

    if (this.state === 'chase') {
      this._updateChase(dt, playerPosition, dist, playerCtx);
      return;
    }

    if (this.idleTimer > 0) {
      this.idleTimer -= dt;
      this.speed = damp(this.speed, 0, ACCEL_LAMBDA, dt);
      this.animator.setState('idle');
      if (this.idleTimer <= 0) {
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * WANDER_RADIUS;
        this.wanderTarget = new THREE.Vector3(
          this.home.x + Math.cos(ang) * r,
          0,
          this.home.z + Math.sin(ang) * r,
        );
      }
      return;
    }

    if (!this.wanderTarget) {
      this.idleTimer = randRange(IDLE_PAUSE_RANGE);
      return;
    }

    const toTarget = new THREE.Vector3().subVectors(this.wanderTarget, this.position);
    toTarget.y = 0;
    if (toTarget.length() < 0.6) {
      this.wanderTarget = null;
      this.idleTimer = randRange(IDLE_PAUSE_RANGE);
      this.speed = damp(this.speed, 0, ACCEL_LAMBDA, dt);
      this.animator.setState('idle');
      return;
    }
    toTarget.normalize();
    this._moveTowards(toTarget, WALK_SPEED, dt);
    this._setLocomotionAnim('walk');
  }

  /** 実速度に合わせて歩行/走行アニメの再生速度を連続的に追随させる(足の滑り防止) */
  _setLocomotionAnim(state) {
    const ratio = (this.speed / WALK_ANIM_REF_SPEED) * WALK_ANIM_REF_TIMESCALE;
    this.animator.setLocomotionSpeed(state, ratio);
  }

  _updateChase(dt, playerPosition, dist, playerCtx = null) {
    const chaseSpeed = this.phase === 2 ? CHASE_SPEED_P2 : CHASE_SPEED;
    const ctx = playerCtx || { position: playerPosition };

    // ロール着地 / 攻撃後隙を見て優先攻撃をキュー
    this._considerPlayerReads(ctx, dist);

    if (this._recoverTimer > 0) {
      // 攻撃後は回り込みで間合いを取り直す
      this._strafeAround(dt, playerPosition, WALK_SPEED * 0.9);
      this._setLocomotionAnim('walk');
      return;
    }

    // 攻撃を出したいのに正面を向けていない場合、瞬間振り向きはせずその場で
    // 旋回してから改めてコミットする(背後を取られても即座に反撃してくる理不尽を防ぐ)。
    // ただし尻尾は体の後方に生えているため、側面〜背後に回られている間だけは
    // 旋回の代わりに尻尾なぎ払いで狩れるようにする(旋回でしか狩れないと逆に理不尽)
    const wantsCombo = this._comboLeft > 0 && dist <= CLAW_RANGE + 0.5;
    const inThreat = dist <= CLAW_RANGE + 0.8;
    const wantsAttack = wantsCombo || (inThreat && (this._patience <= 0 || this._preferType));
    if (wantsAttack && this._facingDot(playerPosition) < FACING_ATTACK_MIN_DOT) {
      if (dist <= TAILSWING_RANGE && this._cooldowns.tailSwing <= 0 && this._preferType !== 'tailSwing') {
        this._startAttack(playerPosition, 'tailSwing');
        return;
      }
      this._turnToFace(playerPosition, dt);
      this.animator.setState('idle');
      return;
    }

    // コンボ継続
    if (wantsCombo) {
      if (this._tryPickAttack(playerPosition, dist, true)) return;
    }

    // 間合い内でもすぐ殴らず、溜めてからコミット（FromSoft的な溜め）
    if (inThreat && (this._patience <= 0 || this._preferType)) {
      if (this._tryPickAttack(playerPosition, dist, false)) return;
    }

    if (dist > BITE_RANGE + 1.2) {
      const dir = new THREE.Vector3().subVectors(playerPosition, this.position);
      dir.y = 0;
      if (dir.lengthSq() > 1e-4) {
        dir.normalize();
        this._moveTowards(dir, chaseSpeed, dt);
      }
      this._setLocomotionAnim('run');
      return;
    }

    // 好みの間合いでストレイフ
    this._strafeAround(dt, playerPosition, WALK_SPEED * 1.15);
    this._setLocomotionAnim('walk');
  }

  /** 初回エンカウント演出: 離陸→城の外周を旋回→野外アリーナ付近へ着地 */
  _startFlyIntro(playerPosition) {
    this.action = 'fly';
    this._hasFlownIntro = true;
    this._flyElapsed = 0;
    this.speed = 0;

    this._flyStart.set(this.position.x, 0, this.position.z);
    this._flyCenter.set(CASTLE_ANCHOR.x, 0, CASTLE_ANCHOR.z);
    const toStart = this._flyTmp.subVectors(this._flyStart, this._flyCenter);
    this._flyStartAngle = Math.atan2(toStart.z, toStart.x);
    this._flySweep = (Math.PI * (1.1 + Math.random() * 0.5)) * (Math.random() < 0.5 ? 1 : -1);
    this._flyRadius = CASTLE_ANCHOR.radius + FLY_RADIUS_MARGIN;
    this._flyAltitude = getGroundHeight(this.position.x, this.position.z) + FLY_ALTITUDE;

    // 着地目標はアリーナ範囲内に収める(城内やアリーナ外にプレイヤーがいても
    // 城壁の中に降りてしまわないようにする)
    this._pickLandingSpot(playerPosition);

    this.animator.trigger('fly');
    this._playSfx('roar');
  }

  /** アリーナ範囲内でプレイヤー方向に一番近い地点を着地目標にする */
  _pickLandingSpot(playerPosition) {
    const ax = DRAGON_FIELD_ARENA.x;
    const az = DRAGON_FIELD_ARENA.z;
    const dx = playerPosition.x - ax;
    const dz = playerPosition.z - az;
    const dist = Math.hypot(dx, dz);
    if (dist <= DRAGON_FIELD_ARENA.radius || dist < 1e-4) {
      this._flyLandPos.set(playerPosition.x, 0, playerPosition.z);
    } else {
      const s = DRAGON_FIELD_ARENA.radius / dist;
      this._flyLandPos.set(ax + dx * s, 0, az + dz * s);
    }
  }

  _updateFlyIntro(dt, playerPosition) {
    this._flyElapsed += dt;
    const u = Math.min(1, this._flyElapsed / this._flyDuration);

    // 着地間際まではプレイヤーの動きを追って着地目標を更新し続ける
    if (u < FLY_ARC_END_FRAC) {
      this._pickLandingSpot(playerPosition);
    }

    const prevX = this.position.x;
    const prevZ = this.position.z;

    if (u < FLY_TAKEOFF_FRAC) {
      // 離陸: その場から上昇しつつ旋回開始地点(城の外周上空)へ移動する
      const p = u / FLY_TAKEOFF_FRAC;
      const ease = p * p * (3 - 2 * p);
      const arcX = this._flyCenter.x + Math.cos(this._flyStartAngle) * this._flyRadius;
      const arcZ = this._flyCenter.z + Math.sin(this._flyStartAngle) * this._flyRadius;
      const startGroundY = getGroundHeight(this._flyStart.x, this._flyStart.z);
      this.position.x = lerp(this._flyStart.x, arcX, ease);
      this.position.z = lerp(this._flyStart.z, arcZ, ease);
      this.position.y = lerp(startGroundY, this._flyAltitude, ease);
    } else if (u < FLY_ARC_END_FRAC) {
      // 城の外周を大きく旋回する
      const p = (u - FLY_TAKEOFF_FRAC) / (FLY_ARC_END_FRAC - FLY_TAKEOFF_FRAC);
      const ang = this._flyStartAngle + this._flySweep * p;
      this.position.x = this._flyCenter.x + Math.cos(ang) * this._flyRadius;
      this.position.z = this._flyCenter.z + Math.sin(ang) * this._flyRadius;
      this.position.y = this._flyAltitude + Math.sin(p * Math.PI * 3) * 0.8;
    } else {
      // 着地: 旋回終了地点からアリーナの着地目標へ降下する
      const p = (u - FLY_ARC_END_FRAC) / (1 - FLY_ARC_END_FRAC);
      const ease = p * p * (3 - 2 * p);
      const endAngle = this._flyStartAngle + this._flySweep;
      const arcX = this._flyCenter.x + Math.cos(endAngle) * this._flyRadius;
      const arcZ = this._flyCenter.z + Math.sin(endAngle) * this._flyRadius;
      const landGroundY = getGroundHeight(this._flyLandPos.x, this._flyLandPos.z);
      this.position.x = lerp(arcX, this._flyLandPos.x, ease);
      this.position.z = lerp(arcZ, this._flyLandPos.z, ease);
      this.position.y = lerp(this._flyAltitude, landGroundY, ease);
    }

    const dx = this.position.x - prevX;
    const dz = this.position.z - prevZ;
    if (dx * dx + dz * dz > 1e-6) {
      const targetYaw = Math.atan2(-dx, -dz);
      this.yaw = dampAngle(this.yaw, targetYaw, FLY_TURN_LAMBDA, dt);
    }

    this.animator.update(dt);
    this._syncRoot();

    if (u >= 1) this._finishFlyIntro();
  }

  _finishFlyIntro() {
    this.action = null;
    this.position.y = getGroundHeight(this.position.x, this.position.z);
    const resolved = resolveCircleColliders(this.position.x, this.position.z, BODY_RADIUS);
    this.position.x = resolved.x;
    this.position.z = resolved.z;
    this._playSfx('stomp');
    this.state = 'chase';
    this.brain.resetCombat();
    // 着地直後は単発の読みやすい攻撃だけ。連撃は解禁まで待つ
    this._openingDuel = 4;
    this._patience = randRange([0.7, 1.15]);
    this._comboLeft = 0;
  }

  /** フェーズ2移行: HP半分を切った瞬間に一度だけ、怯まず咆哮して奮起する */
  _startEnrage() {
    this.action = 'enrage';
    this._hasEnraged = true;
    this._hitApplied = false;
    this.speed = 0;
    this.knockback.set(0, 0, 0);
    this._stopBreath();
    this._comboLeft = 0;
    this.brain.resetCombat();

    const dur = this.animator.getClipDuration('enrage');
    this._enrageClipDuration = dur > 0.05 ? dur : 1.0;
    this.animator.trigger('enrage');
    const a = this.animator.actions.enrage;
    if (a) a.timeScale = ENRAGE_SCALE;
    this.attackDuration = this._enrageClipDuration / ENRAGE_SCALE;
    this._enrageBreathStarted = false;
    this._breathDotTimer = 0;
    this._stopBreath();
    this._playSfx('roar');
  }

  _updateEnrage(dt, playerPosition, onPlayerHit) {
    // update()の'enrage'分岐は_updateBreath(dt)の手前でreturnするため、ここで呼ぶ
    this._updateBreath(dt);
    const action = this.animator.actions.enrage;
    const clipDur = this._enrageClipDuration || 1;
    const t = action ? Math.min(action.time / clipDur, 1.5) : 1;

    this._playerCenter.set(
      playerPosition.x,
      playerPosition.y + PLAYER_HURTBOX_HEIGHT,
      playerPosition.z,
    );

    this.position.y = getGroundHeight(this.position.x, this.position.z);
    const resolved = resolveCircleColliders(this.position.x, this.position.z, BODY_RADIUS);
    this.position.x = resolved.x;
    this.position.z = resolved.z;
    this.animator.update(dt);
    this._syncRoot();

    if (this._breathDotTimer > 0) this._breathDotTimer -= dt;
    if (
      !this._enrageBreathStarted &&
      ((t >= 0.34 && this._mouthAimsForward()) || t >= 0.8)
    ) {
      this._startBreath('cone');
      this._enrageBreathStarted = true;
    }
    if (
      this._breath &&
      t >= 0.4 &&
      this._breathDotTimer <= 0 &&
      this._breathConeHitsPlayer()
    ) {
      onPlayerHit?.(this._hitApplied ? ENRAGE_DOT_DAMAGE : ENRAGE_DAMAGE);
      this._hitApplied = true;
      this._breathDotTimer = ENRAGE_DOT_TICK;
    }

    if (t >= 1 && !this._breath) {
      if (action) action.timeScale = 1;
      this.action = null;
      this.state = 'chase';
      this.brain.resetCombat();
      this._patience = randRange([0.35, 0.7]);
      this._recoverTimer = randRange([0.4, 0.65]);
      // 直後に同じ咆哮を連発しないよう、通常roarにも少しクールダウンを掛ける
      this._cooldowns.roar = Math.max(this._cooldowns.roar, 1.5);
      // P2: 奮起後はブレス頻度を上げつつ、予兆付きで明示
      if (this.phase === 2) {
        this._cooldowns.roar = Math.min(this._cooldowns.roar, 2.2);
        this._cooldowns.tailSwipe = Math.min(this._cooldowns.tailSwipe, 2.5);
        this._preferType = Math.random() < 0.55 ? 'roar' : 'slam';
      }
    }
  }

  _updateMoveSfx(dt) {
    if (this.state !== 'chase' && this.speed < 0.8) {
      this._stompTimer = 0;
      return;
    }
    if (this.speed < 0.6) return;
    this._stompTimer -= dt;
    if (this._stompTimer <= 0) {
      this._playSfx('stomp');
      this._stompTimer = this.speed > 4 ? STOMP_INTERVAL * 0.75 : STOMP_INTERVAL;
    }
  }

  _strafeAround(dt, playerPosition, speed) {
    this._strafeTimer -= dt;
    if (this._strafeTimer <= 0) {
      this._strafeSign *= -1;
      this._strafeTimer = 0.8 + Math.random() * 1.2;
    }
    const toPlayer = new THREE.Vector3().subVectors(playerPosition, this.position);
    toPlayer.y = 0;
    if (toPlayer.lengthSq() < 1e-4) return;
    toPlayer.normalize();
    const side = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x).multiplyScalar(this._strafeSign);
    const dist = this.position.distanceTo(playerPosition);
    const radial = dist > 5.5 ? 0.4 : dist < 4.0 ? -0.5 : 0.05;
    const move = toPlayer.multiplyScalar(radial).add(side);
    if (move.lengthSq() > 1e-4) move.normalize();
    this._moveTowards(move, speed, dt);
  }

  /** 正面方向とプレイヤー方向の内積(1=正面, 0=真横, -1=真後ろ) */
  _facingDot(playerPosition) {
    const dx = playerPosition.x - this.position.x;
    const dz = playerPosition.z - this.position.z;
    const len = Math.hypot(dx, dz) || 1;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    return (fx * dx + fz * dz) / len;
  }

  /** その場で旋回してプレイヤー方向へ向き直る(攻撃の瞬間振り向きを禁止するため) */
  _turnToFace(playerPosition, dt, lambda = FACE_TURN_LAMBDA) {
    const dx = playerPosition.x - this.position.x;
    const dz = playerPosition.z - this.position.z;
    if (dx * dx + dz * dz > 1e-6) {
      const targetYaw = Math.atan2(-dx, -dz);
      this.yaw = dampAngle(this.yaw, targetYaw, lambda, dt);
    }
    this.speed = damp(this.speed, 0, ACCEL_LAMBDA, dt);
  }

  _considerPlayerReads(playerCtx, dist) {
    if (!playerCtx || this._preferType) return;
    if (playerCtx.rollEndedAgo < 0.7 && dist <= CLAW_RANGE + 1.5 && Math.random() < 0.14) {
      this._preferType = Math.random() < 0.55 ? 'claw' : 'bite';
      this._patience = 0;
      return;
    }
    if (playerCtx.attackEndedAgo < 0.55 && dist <= BITE_RANGE + 1 && Math.random() < 0.12) {
      this._preferType = 'bite';
      this._patience = 0;
      return;
    }
    if (playerCtx.blocking && dist <= SLAM_RANGE && this._cooldowns.slam <= 0 && Math.random() < 0.06) {
      this._preferType = this.phase === 2 ? 'slam' : 'claw';
      this._patience = 0;
    }
  }

  _tryPickAttack(playerPosition, dist, forceCombo = false) {
    const prefer = this._preferType;
    this._preferType = null;

    if (prefer && this._cooldowns[prefer] <= 0) {
      this._startAttack(playerPosition, prefer);
      return true;
    }

    if (forceCombo) {
      const chain = ['claw', 'bite', 'slam'].find((t) => this._cooldowns[t] <= 0);
      if (chain) {
        this._startAttack(playerPosition, chain);
        return true;
      }
    }

    // tailSwingは正面を向いた状態からは選ばない(尻尾は背面にあり届かないため。
    // _updateChase側の旋回ゲートで、側面/背後にいるときだけ例外的に発動する)
    if (dist <= ROAR_RANGE && this._cooldowns.roar <= 0 && Math.random() < (this.phase === 2 ? 0.62 : 0.34)) {
      this._startAttack(playerPosition, 'roar');
      return true;
    }
    // P2: slam を優先して着地衝撃波ルールを見せる
    if (this.phase === 2 && dist <= SLAM_RANGE && this._cooldowns.slam <= 0 && Math.random() < 0.62) {
      this._startAttack(playerPosition, 'slam');
      return true;
    }
    if (dist <= CLAW_RANGE && this._cooldowns.claw <= 0 && Math.random() < 0.42) {
      this._startAttack(playerPosition, 'claw');
      return true;
    }
    if (dist <= BITE_RANGE && this._cooldowns.bite <= 0) {
      this._startAttack(playerPosition, 'bite');
      return true;
    }
    if (dist <= SLAM_RANGE && this._cooldowns.slam <= 0 && Math.random() < 0.25) {
      this._startAttack(playerPosition, 'slam');
      return true;
    }
    // 出せる技が無いときは間を置いてから再判定
    this._patience = randRange([0.35, 0.7]);
    return false;
  }

  _moveTowards(dir, targetSpeed, dt) {
    const targetYaw = Math.atan2(-dir.x, -dir.z);
    this.yaw = dampAngle(this.yaw, targetYaw, TURN_LAMBDA, dt);
    const speed = Math.min(targetSpeed, MAX_MOVE_SPEED);
    this.speed = damp(this.speed, speed, ACCEL_LAMBDA, dt);
    const step = this.speed * dt;
    const capped = clampMove(dir.x * step, dir.z * step, MAX_MOVE_SPEED * dt);
    this.position.x += capped.dx;
    this.position.z += capped.dz;
  }

  _startAttack(playerPosition, type, playerCtx = null) {
    this.action = 'attack';
    this.attackType = type;
    this.actionStartedAt = performance.now();
    this._hitApplied = false;
    this._hitLanded = false;
    this._trackLock = false;
    this._slamStompPlayed = false;
    this.speed = 0;
    this._savedPlayerPos.copy(playerPosition);
    this.brain.beginAttack('normal');

    // ここで瞬間的に正面を向き直すことはしない(_updateChase側で既にほぼ
    // 正面(FACING_ATTACK_MIN_DOT以内)を確認済み。以降は_updateAttackの
    // 追尾フェーズで微調整するだけにとどめ、不自然な瞬間振り向きを避ける)

    const animKey = ATTACK_ANIM[type] || 'attack';
    this._attackAnimKey = animKey;

    // 溜め攻撃: 出だしを遅らせてから着弾窓で加速する(緩急のあるテレグラフ)。
    // t はミキサーの実再生時間から算出するため、ここで timeScale を動的に変えても
    // 当たり判定のタイミングは常に見た目のポーズと一致する(_updateAttack参照)
    const delayed = type === 'bite' || type === 'claw' || type === 'slam' || type === 'tailSwing';
    const scale =
      type === 'roar'
        ? ROAR_SCALE
        : type === 'tailSwipe'
          ? TAIL_SCALE
          : type === 'tailSwing'
            ? 1.0
            : ATTACK_TIME_SCALE;
    this._telegraphType = delayed ? type : null;
    this._baseAttackScale = scale;
    if (type === 'tailSwing') {
      this._tailSwingSign = Math.random() < 0.5 ? 1 : -1;
      this._tailYawBase = this.yaw;
      this._tailRestQ = null;
    }
    this._breathDotTimer = 0;
    this._p2ShockDone = false;

    const dur =
      type === 'tailSwing'
        ? TAILSWING_ANIM_DURATION
        : this.animator.getClipDuration(animKey);
    this._attackClipDuration = dur > 0.05 ? dur : this.animator.getClipDuration('attack');
    this.attackDuration = this._attackClipDuration / scale;
    // tailSwing は idle 接地ポーズ上で尻尾だけ振る。LoopOnceにすると終了後に
    // idle が固まるため、ループのまま短時間だけ使う
    this.animator.trigger(
      animKey,
      type === 'tailSwing' ? { loopOnce: false } : undefined,
    );
    const a = this.animator.actions[animKey];
    if (a) a.timeScale = scale;

    // ハイパーアーマー窓は各攻撃の実際の着弾フレームに合わせて動的に設定する。
    // 固定窓のままだとslam/roarのような大振りの着弾直前〜最中に怯み判定が解けてしまう
    const window = this._impactWindow(type);
    this._hyperArmorUntilT = Math.max(0.04, window.start - 0.12);
    this._hyperArmorEndT = Math.min(1.0, window.end + 0.06);

    if (type === 'roar') {
      this._roarBreathStarted = false;
      this._playSfx('roar');
    } else if (type === 'tailSwipe') {
      // 身体周囲の炎は予備動作(構え)なしにいきなり出ると不自然なので、
      // 咆哮音だけ先に鳴らして溜めを見せ、炎自体はTAIL_IMPACT_Tまで遅らせる
      // (_updateAttackでt>=TAIL_IMPACT_T到達時に着火する。1回限りなので毎回リセット)
      this._tailBreathStarted = false;
      this._playSfx('roar');
    } else if (type === 'slam') {
      this._playSfx('roar');
    } else {
      this._playSfx('growl');
    }
  }

  _updateAttack(dt, playerPosition, onPlayerHit, playerCtx = null) {
    const action = this.animator.actions[this._attackAnimKey];
    const clipDur = this._attackClipDuration || this.attackDuration || 1;
    // ヒットストップ/スローモーション中も見た目とズレないよう、実際に再生されている
    // ミキサー時間を基準にtを算出する(wall-clockだと演出中の一瞬で判定が先行してしまう)
    const t = action
      ? Math.min(action.time / clipDur, 1.5)
      : Math.min((performance.now() - this.actionStartedAt) / 1000 / this.attackDuration, 1.5);
    this._lastAttackT = t;
    const ctx = playerCtx || { position: playerPosition };

    // 溜め攻撃のテレグラフ: 着弾窓に入るまでは遅く、窓内〜直後は加速して力強く見せる
    if (action && this._telegraphType === this.attackType) {
      const w = this._impactWindow(this.attackType);
      if (t < w.start) action.timeScale = this._baseAttackScale * 0.78;
      else if (t <= w.end) action.timeScale = this._baseAttackScale * 1.15;
      else action.timeScale = this._baseAttackScale;
    }

    // 尻尾なぎ払い: 少し身をかわしてから、尻尾の根元を水平に振る
    if (this.attackType === 'tailSwing') {
      const windT = Math.min(1, t / Math.max(0.01, TAILSWING_IMPACT_T));
      const yawOff =
        Math.sin(windT * Math.PI) * TAILSWING_YAW_WINDUP * -this._tailSwingSign * (1 - Math.min(1, t));
      this.yaw = this._tailYawBase + yawOff;
      this._applyTailSweep(t);
    }

    this._playerCenter.set(
      playerPosition.x,
      playerPosition.y + PLAYER_HURTBOX_HEIGHT,
      playerPosition.z,
    );

    // 出始めだけ軽く追尾、その後ロック（移動はしない）
    if (!this._trackLock && t < 0.22 && this.attackType !== 'tailSwing') {
      const targetYaw = Math.atan2(
        -(ctx.position.x - this.position.x),
        -(ctx.position.z - this.position.z),
      );
      this.yaw = dampAngle(this.yaw, targetYaw, TURN_LAMBDA * 1.5, dt);
    } else if (t >= 0.22) {
      this._trackLock = true;
    }

    // slam 地面予兆 → 着地の地響き(+ P2 衝撃波)
    if (this.attackType === 'slam') {
      if (t >= SLAM_TELEGRAPH_T && t < SLAM_IMPACT_T) {
        this._updateSlamTelegraph(t);
      }
      if (!this._slamStompPlayed && t >= SLAM_IMPACT_T) {
        this._slamStompPlayed = true;
        this._playSfx('stomp');
        this._clearSlamTelegraph();
        if (this.phase === 2 && !this._p2ShockDone) {
          this._p2ShockDone = true;
          this._applyP2Stomp(onPlayerHit);
        }
      }
    }

    // !this._breath だけを条件にすると、炎が寿命で消えた直後にt>=TAIL_IMPACT_Tが
    // まだ真のままなので即座に再着火してしまい、_finishAttackに永久に到達できなくなる
    // (炎演出が無限ループしてドラゴンが止まって見える不具合)。1回限りのフラグで防ぐ
    if (
      this.attackType === 'tailSwipe' &&
      !this._tailBreathStarted &&
      t >= 0.28 &&
      (this._mouthAimsForward() || t >= 0.55)
    ) {
      this._startBreath('cone');
      this._tailBreathStarted = true;
    }
    if (
      this.attackType === 'roar' &&
      !this._roarBreathStarted &&
      t >= 0.28 &&
      (this._mouthAimsForward() || t >= 0.62)
    ) {
      this._startBreath('cone');
      this._roarBreathStarted = true;
    }

    if (this._breathDotTimer > 0) this._breathDotTimer -= dt;

    // roar: 炎可視中は薄い継続 DoT。その他は着弾窓のワンショット
    if (this.attackType === 'roar') {
      if (
        this._breath &&
        t >= ROAR_IMPACT_T &&
        this._breathDotTimer <= 0 &&
        this._breathConeHitsPlayer()
      ) {
        this._hitLanded = true;
        onPlayerHit?.(this._hitApplied ? ROAR_DOT_DAMAGE : ROAR_DAMAGE);
        this._hitApplied = true;
        this._breathDotTimer = ROAR_DOT_TICK;
      }
    } else if (this.attackType === 'tailSwipe') {
      if (
        this._breath &&
        t >= TAIL_IMPACT_T &&
        this._breathDotTimer <= 0 &&
        this._breathConeHitsPlayer()
      ) {
        this._hitLanded = true;
        onPlayerHit?.(this._hitApplied ? ROAR_DOT_DAMAGE : TAIL_DAMAGE);
        this._hitApplied = true;
        this._breathDotTimer = ROAR_DOT_TICK;
      }
    } else if (!this._hitApplied) {
      const window = this._impactWindow(this.attackType);
      if (t >= window.start && t <= window.end && this._checkAttackBones(onPlayerHit)) {
        this._hitApplied = true;
      }
    }

    if (t >= 1) {
      if (action) action.timeScale = 1;
      // 咆哮系(roar/tailSwipe)は短いクリップを再生し終えたあとも炎が消えるまで
      // 攻撃を継続する。他の攻撃はクリップの終了=攻撃終了でよい
      if (this.attackType === 'roar' || this.attackType === 'tailSwipe') {
        if (!this._breath) this._finishAttack(this.attackType);
      } else {
        this._finishAttack(this.attackType);
      }
    }
  }

  _impactWindow(type) {
    switch (type) {
      case 'slam':
        return { start: SLAM_IMPACT_T, end: SLAM_IMPACT_END };
      case 'claw':
        return { start: CLAW_IMPACT_T, end: CLAW_IMPACT_END };
      case 'roar':
        return { start: ROAR_IMPACT_T, end: ROAR_IMPACT_END };
      case 'tailSwipe':
        return { start: TAIL_IMPACT_T, end: TAIL_IMPACT_END };
      case 'tailSwing':
        return { start: TAILSWING_IMPACT_T, end: TAILSWING_IMPACT_END };
      default:
        return { start: BITE_IMPACT_T, end: BITE_IMPACT_END };
    }
  }

  _boneHitsPlayer(bone, radius) {
    if (!bone) return false;
    bone.getWorldPosition(this._bonePos);
    return this._bonePos.distanceTo(this._playerCenter) <= radius + PLAYER_HURTBOX_RADIUS;
  }

  /**
   * 前足ひっかき。爪がプレイヤーの頭上を通過しても届くよう、
   * 高さ差は圧縮して前腕〜指先の弧で判定する。
   */
  _frontSwipeHitsPlayer() {
    const bones = this._clawTipBonesR?.length ? this._clawTipBonesR : this.rightArmBones;
    if (!bones?.length) return false;
    const reach = CLAW_ARM_RADIUS + PLAYER_HURTBOX_RADIUS;
    for (let i = 0; i < bones.length; i++) {
      bones[i].getWorldPosition(this._bonePos);
      if (this._looseDist(this._playerCenter, this._bonePos) <= reach) return true;
      if (i + 1 < bones.length) {
        bones[i + 1].getWorldPosition(this._bonePosB);
        const d = distPointToSegment(this._playerCenter, this._bonePos, this._bonePosB);
        const dy = Math.abs(this._playerCenter.y - (this._bonePos.y + this._bonePosB.y) * 0.5);
        if (d <= reach + 0.35 || (d <= reach + 1.1 && dy < 2.4)) return true;
      }
    }
    return false;
  }

  _looseDist(p, bonePos) {
    const dx = p.x - bonePos.x;
    const dy = (p.y - bonePos.y) * 0.4;
    const dz = p.z - bonePos.z;
    return Math.hypot(dx, dy, dz);
  }

  /** ボーン鎖に沿ったカプセル判定（上腕〜前腕〜手全体をカバー） */
  _chainHitsPlayer(bones, radius) {
    if (!bones || bones.length === 0) return false;
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i];
      bone.getWorldPosition(this._bonePos);
      if (this._bonePos.distanceTo(this._playerCenter) <= radius + PLAYER_HURTBOX_RADIUS) {
        return true;
      }
      if (i + 1 < bones.length) {
        bones[i + 1].getWorldPosition(this._bonePosB);
        const d = distPointToSegment(this._playerCenter, this._bonePos, this._bonePosB);
        if (d <= radius + PLAYER_HURTBOX_RADIUS) return true;
      }
    }
    return false;
  }

  _checkAttackBones(onPlayerHit) {
    const type = this.attackType;
    const land = (dmg) => {
      this._hitLanded = true;
      onPlayerHit?.(dmg);
      return true;
    };
    if (type === 'bite' || type === 'claw') {
      if (type === 'bite' && this._boneHitsPlayer(this.headBone, BITE_HEAD_RADIUS)) {
        return land(BITE_DAMAGE);
      }
      if (this._frontSwipeHitsPlayer()) {
        return land(type === 'bite' ? BITE_DAMAGE : CLAW_DAMAGE);
      }
    } else if (type === 'slam') {
      // 胴体中心からの距離だけで判定すると腕が届いていない前方まで広く当たってしまうため、
      // 実際に振り下ろされている腕ボーン鎖への近接のみで判定する
      if (this._slamHandsLow() && this._chainHitsPlayer(this.rightArmBones, SLAM_ARM_RADIUS)) {
        return land(SLAM_DAMAGE);
      }
    } else if (type === 'roar') {
      if (this._breathConeHitsPlayer()) return land(ROAR_DAMAGE);
    } else if (type === 'tailSwipe') {
      // 前方ライン炎: VFX と同じ胴 forward の細い円錐
      if (this._breathLineHitsPlayer()) return land(TAIL_DAMAGE);
    } else if (type === 'tailSwing') {
      if (this._tailSweepHitsPlayer()) return land(TAILSWING_DAMAGE);
    }
    return false;
  }

  /** 右腕の振り下ろし時だけ手が低い（左腕は接地ポーズに固定している） */
  _slamHandsLow() {
    const hands = [];
    const rightHand = this.rightArmBones.find((b) => /R-Hand/.test(b.name || ''));
    if (rightHand) hands.push(rightHand);
    else if (this.rightArmBones.length) hands.push(this.rightArmBones[this.rightArmBones.length - 1]);
    if (hands.length === 0) return true;
    let low = false;
    for (const h of hands) {
      h.getWorldPosition(this._bonePos);
      if (this._bonePos.y <= this.position.y + SLAM_MAX_HAND_Y) low = true;
    }
    return low;
  }

  /** 身体周囲からの炎バースト判定(リング拡大半径に追従) */
  _breathRadialHitsPlayer(fallbackRange) {
    const origin = this._bonePos;
    this.root.getWorldPosition(origin);
    origin.y += 2.6;
    const range =
      this._breath && typeof this._breath.getRadialRadius === 'function'
        ? this._breath.getRadialRadius()
        : fallbackRange;
    const dist = Math.hypot(
      this._playerCenter.x - origin.x,
      this._playerCenter.y - origin.y,
      this._playerCenter.z - origin.z,
    );
    return dist <= range + PLAYER_HURTBOX_RADIUS;
  }

  /** 前方吠えブレスの円錐判定(鼻先とVFXの向きを共有) */
  _breathConeHitsPlayer() {
    const origin = this._mouthOrigin(this._bonePos).clone();
    const fwd = this._mouthForward();
    const dx = this._playerCenter.x - origin.x;
    const dy = this._playerCenter.y - origin.y;
    const dz = this._playerCenter.z - origin.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > ROAR_CONE_LENGTH || dist < 1e-4) return false;
    const dot = (fwd.x * dx + fwd.y * dy + fwd.z * dz) / dist;
    return dot >= Math.cos(ROAR_CONE_HALF);
  }

  /** 胴からの細い前方ライン炎判定 */
  _breathLineHitsPlayer() {
    const origin = this._bonePos;
    this.root.getWorldPosition(origin);
    origin.y += 1.8;
    const dx = this._playerCenter.x - origin.x;
    const dy = this._playerCenter.y - origin.y;
    const dz = this._playerCenter.z - origin.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > TAIL_RANGE) return false;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const lenXZ = Math.hypot(dx, dz) || 1;
    const dot = (fx * dx + fz * dz) / lenXZ;
    return dot >= Math.cos(TAIL_CONE_HALF) && Math.abs(dy) < 2.8;
  }

  /** P2 slam 着弾時の短い衝撃波(本編 breath と独立した地面リング) */
  _applyP2Stomp(onPlayerHit) {
    const dx = this._playerCenter.x - this.position.x;
    const dz = this._playerCenter.z - this.position.z;
    if (Math.hypot(dx, dz) <= P2_STOMP_RADIUS + PLAYER_HURTBOX_RADIUS) {
      onPlayerHit?.(P2_STOMP_DAMAGE);
      this._hitLanded = true;
    }
    // 着弾衝撃の見た目: 予兆リングを一瞬大きくして消す
    if (!this._slamTelegraph) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff4400,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.8, 3.6, 48), mat);
      mesh.rotation.x = -Math.PI / 2;
      (this.root.parent || this.root).add(mesh);
      this._slamTelegraph = { mesh, mat };
    }
    const { mesh, mat } = this._slamTelegraph;
    const groundY = getGroundHeight(this.position.x, this.position.z) + 0.08;
    mesh.position.set(this.position.x, groundY, this.position.z);
    mesh.scale.set(1.6, 1.6, 1);
    mat.opacity = 0.65;
    mat.color.setHex(0xff3300);
  }

  _updateSlamTelegraph(t) {
    if (!this._slamTelegraph) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff6622,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.6, 2.8, 48), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.name = 'slamTelegraph';
      this.root.parent?.add(mesh) || this.root.add(mesh);
      this._slamTelegraph = { mesh, mat };
    }
    const u = (t - SLAM_TELEGRAPH_T) / Math.max(0.01, SLAM_IMPACT_T - SLAM_TELEGRAPH_T);
    const { mesh, mat } = this._slamTelegraph;
    const groundY = getGroundHeight(this.position.x, this.position.z) + 0.06;
    mesh.position.set(this.position.x, groundY, this.position.z);
    const s = 0.55 + u * 1.15;
    mesh.scale.set(s, s, 1);
    mat.opacity = 0.15 + u * 0.4;
  }

  _clearSlamTelegraph() {
    if (!this._slamTelegraph) return;
    const { mesh, mat } = this._slamTelegraph;
    if (mesh.parent) mesh.parent.remove(mesh);
    mesh.geometry.dispose();
    mat.dispose();
    this._slamTelegraph = null;
  }

  _finishAttack(type) {
    this.action = null;
    this.brain.endAttack(this._hitLanded);
    const cd = {
      bite: BITE_COOLDOWN,
      claw: CLAW_COOLDOWN,
      slam: SLAM_COOLDOWN,
      roar: ROAR_COOLDOWN,
      tailSwipe: TAIL_COOLDOWN,
      tailSwing: TAILSWING_COOLDOWN,
    };
    this._cooldowns[type] = cd[type] ?? 3.0;
    const recover = RECOVER_BY_TYPE[type] || [0.5, 0.7];
    this._recoverTimer = randRange(recover);
    this._patience = randRange([0.3, 0.8]);
    this._slamStompPlayed = false;
    this._p2ShockDone = false;
    this._clearSlamTelegraph();
    this._stopBreath();
    if (type === 'tailSwing') this._restoreTailSwing();

    const chainChance = this._openingDuel > 0
      ? 0
      : this.phase === 2
        ? CHAIN_HIT_CHANCE_P2
        : CHAIN_HIT_CHANCE;
    if (this._hitLanded && Math.random() < chainChance) {
      this._comboLeft = 1;
      // 連鎖でも短い後隙を挟み、即連撃を抑える
      this._recoverTimer = CHAIN_RECOVER;
      this._patience = 0.08;
    } else {
      this._comboLeft = 0;
    }
  }

  _updateHit() {
    const t = (performance.now() - this.actionStartedAt) / 1000 / HIT_STUN_DURATION;
    if (t >= 1) this.action = null;
  }

  takeDamage(amount, { stagger = true, forceStagger = false, knockback = null } = {}) {
    if (!this.alive || this.action === 'dead') return;
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp <= 0) {
      this._startDeath();
      return;
    }
    // HPが半分を切った瞬間、一度だけ怯まずに咆哮して奮起する(フェーズ移行演出)
    if (!this._hasEnraged && this.hp / this.maxHp <= 0.5) {
      this._startEnrage();
      return;
    }
    if (!stagger && !forceStagger) return;
    // 着弾窓中のみハイパーアーマー。予備・後隙は怯み可(強攻撃は forceStagger で貫通)
    if (this.inHyperArmorWindow() && !forceStagger) return;
    if (this.brain.absorbHit(amount, { forceStagger })) {
      if (knockback) accumulateKnockback(this.knockback, knockback, this._maxKnock);
      this._stopBreath();
      this._clearSlamTelegraph();
      if (this.attackType === 'tailSwing') this._restoreTailSwing();
      this.action = 'hit';
      this.actionStartedAt = performance.now();
      this.speed = 0;
      this._comboLeft = 0;
      this.attackType = null;
    }
  }

  _startDeath() {
    this.alive = false;
    this.action = 'dead';
    this.speed = 0;
    this.deathTimer = 0;
    this._stopBreath();
    this._clearSlamTelegraph();
    this.animator.trigger('death');
  }

  _updateDeath(dt) {
    this.deathTimer += dt;
    this.animator.update(dt);
    this._syncRoot();

    const fadeStart = this.deathDuration * 0.6;
    if (this.deathTimer >= fadeStart) {
      const u = Math.min(1, (this.deathTimer - fadeStart) / (this.deathDuration - fadeStart));
      this.root.traverse((obj) => {
        if (!obj.isMesh) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat) continue;
          mat.transparent = true;
          mat.opacity = 1 - u;
          mat.depthWrite = u < 0.8;
          mat.needsUpdate = true;
        }
      });
    }
    if (this.deathTimer >= this.deathDuration) {
      this.root.visible = false;
      if (this.root.parent) this.root.parent.remove(this.root);
    }
  }

  _syncRoot() {
    this._holdLeftArm();
    this.root.position.copy(this.position);
    const extra = this.action === 'fly' ? FLY_YAW_CORRECTION : 0;
    this.root.rotation.y = this.yaw + MODEL_YAW_OFFSET + extra;
    if (this.action !== 'fly') this._plantFeet();
  }

  /** 待機中の左前足を、胸に対する向きとして覚えておく */
  _captureLeftArmRest() {
    const mixer = this.animator?.mixer;
    const idle = this.animator?.actions?.idle;
    if (idle && mixer) {
      idle.reset();
      idle.enabled = true;
      idle.setEffectiveWeight(1);
      idle.play();
      mixer.setTime(0.25);
    }
    this.root.updateMatrixWorld(true);
    const spine = this._spineBone;
    this._leftArmRest = [];
    if (spine && this._leftHoldBones?.length) {
      spine.getWorldQuaternion(this._qA);
      const invSpine = this._qA.clone().invert();
      for (const bone of this._leftHoldBones) {
        bone.getWorldQuaternion(this._qB);
        this._leftArmRest.push({ bone, rel: invSpine.clone().multiply(this._qB) });
      }
    }
    if (idle) idle.stop();
    if (mixer) mixer.setTime(0);
  }

  /**
   * 攻撃クリップは鎖骨が後ろへ抜ける。胸に対する待機の向きへ戻し、
   * 左前足が体の横や後ろを向かないようにする。
   */
  _holdLeftArm() {
    if (this.action !== 'attack' && this.action !== 'enrage') return;
    if (this.attackType === 'tailSwing') return;
    const spine = this._spineBone;
    if (!spine || !this._leftArmRest?.length) return;
    this.root.updateMatrixWorld(true);
    spine.getWorldQuaternion(this._qA);
    for (const { bone, rel } of this._leftArmRest) {
      this._qB.copy(this._qA).multiply(rel);
      const parent = bone.parent;
      if (parent) {
        parent.updateMatrixWorld(true);
        parent.getWorldQuaternion(this._qC);
        this._qC.invert().multiply(this._qB);
        bone.quaternion.copy(this._qC);
      } else {
        bone.quaternion.copy(this._qB);
      }
      bone.updateMatrixWorld(true);
    }
  }

  /** 予備で逆側へためてから、水平に薙ぎ切って戻す */
  _tailSweepAngle(t) {
    const sign = this._tailSwingSign || 1;
    const full = TAILSWING_SWEEP * sign;
    const cock = -full * 0.42;
    if (t < 0.24) return cock * Math.sin((t / 0.24) * Math.PI * 0.5);
    if (t < 0.8) {
      const u = (t - 0.24) / 0.56;
      const e = 0.5 - 0.5 * Math.cos(Math.min(1, u) * Math.PI);
      return cock + (full - cock) * e;
    }
    const u = Math.min(1, (t - 0.8) / 0.2);
    return full * (1 - u);
  }

  /** 尻尾の根元だけをワールドの上方向へ回し、先は形を保ったまま追従させる */
  _applyTailSweep(t) {
    const bones = this.tailBones;
    if (!bones.length) return;
    if (!this._tailRestQ) this._tailRestQ = bones.map((b) => b.quaternion.clone());
    const rootBone = bones[0];
    const parent = rootBone.parent || this.root;
    parent.updateWorldMatrix(true, false);
    parent.getWorldQuaternion(this._qA);
    this._qB.copy(this._qA).multiply(this._tailRestQ[0]);
    this._qC.setFromAxisAngle(this._up, this._tailSweepAngle(t));
    this._qC.multiply(this._qB);
    this._qA.invert().multiply(this._qC);
    rootBone.quaternion.copy(this._qA);
    for (let i = 1; i < bones.length; i++) bones[i].quaternion.copy(this._tailRestQ[i]);
    this.root.updateMatrixWorld(true);
  }

  /** 薙いでいる尻尾の中間〜先端だけ。根元の胴体付近では当てない */
  _tailSweepHitsPlayer() {
    const bones = this.tailBones;
    if (bones.length < 3) return this._chainHitsPlayer(bones, TAILSWING_RADIUS);
    for (let i = 2; i < bones.length; i++) {
      bones[i].getWorldPosition(this._bonePos);
      if (this._bonePos.distanceTo(this._playerCenter) <= TAILSWING_RADIUS + PLAYER_HURTBOX_RADIUS) {
        return true;
      }
      if (i + 1 < bones.length) {
        bones[i + 1].getWorldPosition(this._bonePosB);
        const d = distPointToSegment(this._playerCenter, this._bonePos, this._bonePosB);
        if (d <= TAILSWING_RADIUS + PLAYER_HURTBOX_RADIUS) return true;
      }
    }
    return false;
  }

  _restoreTailSwing() {
    if (!this._tailRestQ) return;
    for (let i = 0; i < this.tailBones.length; i++) {
      if (this._tailRestQ[i]) this.tailBones[i].quaternion.copy(this._tailRestQ[i]);
    }
    this._tailRestQ = null;
  }

  /** 一番低い足を地面まで下ろし、攻撃中に胴体が浮くのを防ぐ */
  _plantFeet() {
    const mesh = this._mesh;
    if (!mesh || !this._plantBones?.length) return;
    mesh.position.y = this._meshBaseY;
    this.root.updateMatrixWorld(true);
    let minY = Infinity;
    for (const bone of this._plantBones) {
      bone.getWorldPosition(this._bonePos);
      if (this._bonePos.y < minY) minY = this._bonePos.y;
    }
    if (!Number.isFinite(minY)) return;
    const delta = minY - this.position.y;
    if (Math.abs(delta) > 0.03) mesh.position.y = this._meshBaseY - delta;
  }

  /** デバッグ用: 現在の攻撃ヒットボリューム */
  getDebugHitVolumes() {
    if (this.action !== 'attack' || !this.attackType) return [];
    const t = this._lastAttackT ?? 0;
    // tailSwipeは炎の演出そのものが判定タイミングなので、窓ではなく_breathの有無で見せる
    const active =
      this.attackType === 'tailSwipe'
        ? !!this._breath
        : (() => {
            const window = this._impactWindow(this.attackType);
            return t >= window.start && t <= window.end;
          })();
    const out = [];

    const pushChain = (bones, radius) => {
      if (!bones?.length) return;
      const pts = bones.map((b) => {
        const p = new THREE.Vector3();
        b.getWorldPosition(p);
        return p;
      });
      for (let i = 0; i < pts.length; i++) {
        if (i + 1 < pts.length) {
          out.push({
            kind: 'capsule',
            a: pts[i],
            b: pts[i + 1],
            radius,
            team: 'enemy',
            active,
          });
        } else if (pts.length === 1) {
          out.push({ kind: 'sphere', center: pts[0], radius, team: 'enemy', active });
        }
      }
    };

    const type = this.attackType;
    if (type === 'bite') {
      if (this.headBone) {
        const c = new THREE.Vector3();
        this.headBone.getWorldPosition(c);
        out.push({ kind: 'sphere', center: c, radius: BITE_HEAD_RADIUS, team: 'enemy', active });
      }
    } else if (type === 'claw') {
      pushChain(this._clawTipBonesR, CLAW_ARM_RADIUS);
    } else if (type === 'slam') {
      pushChain(this.rightArmBones, SLAM_ARM_RADIUS);
      if (this.phase === 2 && this._p2ShockDone) {
        out.push({
          kind: 'sphere',
          center: new THREE.Vector3(this.position.x, this.position.y + 0.5, this.position.z),
          radius: P2_STOMP_RADIUS,
          team: 'enemy',
          active: true,
        });
      }
    } else if (type === 'tailSwing') {
      pushChain(this.tailBones.slice(2), TAILSWING_RADIUS);
    } else if (type === 'roar' || type === 'tailSwipe') {
      const origin = this._mouthOrigin(new THREE.Vector3());
      out.push({
        kind: 'cone',
        origin,
        dir: this._mouthForward().clone(),
        length: ROAR_CONE_LENGTH,
        halfAngle: ROAR_CONE_HALF,
        team: 'enemy',
        active: active || !!this._breath,
      });
    }
    return out;
  }

  /**
   * mode='cone' は口(頭ボーン)から前方へ吐く指向性ブレス。
   * mode='line' は胴からの細い前方ライン炎(tailSwipe)。
   * mode='radial' は身体中心から周囲へ広がるバースト(P2 衝撃波用)
   */
  _startBreath(mode = 'cone') {
    this._stopBreath();
    const radial = mode === 'radial';
    const line = mode === 'line';
    const originRef = radial || line
      ? {
          getWorldPosition: (out) => {
            this.root.getWorldPosition(out);
            out.y += line ? 1.8 : 2.6;
            return out;
          },
        }
      : this.mouthBone || this.headBone;
    const duration = radial
      ? 0.55
      : mode === 'cone'
        ? Math.max(4.8, this.attackDuration * 2.2)
        : Math.max(1.25, this.attackDuration * 0.9);
    const fromMouth = mode === 'cone';
    this._breath = createFireBreath(this.root, fromMouth ? (this.mouthBone || this.headBone) : originRef, {
      duration,
      intensity: this.phase === 2 ? 1.45 : 1.2,
      mode: radial ? 'radial' : 'cone',
      length: fromMouth ? 12 : 7,
      getForward: () => {
        if (!fromMouth) {
          return new THREE.Vector3(-Math.sin(this.yaw), radial ? -0.05 : -0.15, -Math.cos(this.yaw)).normalize();
        }
        return this._mouthForward().clone();
      },
    });
  }

  _updateBreath(dt) {
    if (!this._breath) return;
    this._breath.update(dt);
    if (!this._breath.alive) this._breath = null;
  }

  _stopBreath() {
    if (!this._breath) return;
    this._breath.dispose();
    this._breath = null;
  }
}
