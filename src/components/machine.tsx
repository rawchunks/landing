import React, { useEffect, useRef } from 'react';
import '../anatomy/iso.css';
import scene from '../anatomy/scene.json';
import { TURN, type TurnController } from '../anatomy/turn.mjs';
import { GLSL_TURN, burst, glLayer, glslPose, settle } from '../anatomy/gl.mjs';
import {
  STAGES,
  progressFromAngle,
  stageFromAngle,
  type StageId,
} from '../anatomy/model';
import { player } from '../lib/audio';
import { useStudio } from '../lib/studio';

const GLD = scene.gl;
const VIEW: [number, number] = [scene.width, scene.height];

const PLATTER_FRAG = `${glslPose('Platter')}
uniform vec3 uStylus;
uniform float uProgress;
uniform float uCut;
uniform float uDensity;
uniform float uOn;
uniform vec4 uStems;
uniform vec4 uPulse;

const float FACE_Z = ${GLD.faceZ.toFixed(3)};
const float FACE_R = ${GLD.faceR.toFixed(3)};
const float LABEL_R = ${GLD.labelR.toFixed(3)};
const vec2 PLATTER_C = vec2(${GLD.platter[0].toFixed(3)}, ${GLD.platter[1].toFixed(3)});

void main() {
  vec2 vb = viewOf(gl_FragCoord.xy);
  float px = pixelOf() / uCam.z;
  vec3 p = onFloor(vb, FACE_Z);
  vec3 q = toPlatter(p);
  vec2 rel = q.xy - PLATTER_C;
  float r = length(rel);

  float outer = 1.0 - smoothstep(FACE_R - 1.2 - 0.7 * px, FACE_R - 0.3 + 0.7 * px, r);
  float inner = smoothstep(LABEL_R + 0.2 - 0.7 * px, LABEL_R + 1.3 + 0.7 * px, r);
  float disc = outer * inner;
  if (disc <= 0.001) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float rn = clamp((r - LABEL_R) / max(1.0, FACE_R - LABEL_R), 0.0, 1.0);
  float ang = atan(rel.y, rel.x);
  vec2 dir = rel / max(r, 0.001);

  float freq = mix(4.6, 9.2, uDensity);
  float gPhase = sin(r * freq - uTime * 1.2);
  float groove = smoothstep(-0.2, 0.88, gPhase);
  groove = mix(0.28, 1.0, groove * groove);

  float sVibe = 1.0 - smoothstep(0.14, 0.28, uProgress);
  float sDraft = smoothstep(0.14, 0.26, uProgress) * (1.0 - smoothstep(0.36, 0.48, uProgress));
  float sDiff = smoothstep(0.34, 0.46, uProgress) * (1.0 - smoothstep(0.58, 0.70, uProgress));
  float sStems = smoothstep(0.56, 0.68, uProgress) * (1.0 - smoothstep(0.80, 0.90, uProgress));
  float sMaster = smoothstep(0.78, 0.90, uProgress);

  float grain = noise3(vec3(dir * 3.8, r * 0.14 - uTime * 0.65));
  float sweep = 0.5 + 0.5 * sin(ang * 4.0 + r * 0.32 - uTime * 2.4);

  float bVoc = window(rn, 0.74, 0.96, 0.05) * uStems.x * (0.45 + 0.55 * uPulse.x);
  float bDrm = window(rn, 0.50, 0.72, 0.05) * uStems.y * (0.45 + 0.55 * uPulse.y);
  float bBas = window(rn, 0.26, 0.48, 0.05) * uStems.z * (0.45 + 0.55 * uPulse.z);
  float bSyn = window(rn, 0.04, 0.24, 0.05) * uStems.w * (0.45 + 0.55 * uPulse.w);

  vec3 cGreen = vec3(0.0, 1.0, 0.255);
  vec3 cCyan = vec3(0.0, 0.8, 1.0);
  vec3 cMagenta = vec3(1.0, 0.0, 0.627);
  vec3 cAmber = vec3(1.0, 0.667, 0.0);

  vec3 col = vec3(0.0);
  col += mix(cGreen, cCyan, grain) * (0.14 + 0.36 * grain * sweep) * window(rn, 0.55, 0.98, 0.14) * sVibe;

  float draftRing = smoothstep(0.75, 0.98, 0.5 + 0.5 * sin(rn * 28.0 - uTime * 2.0));
  col += cCyan * (0.14 + 0.42 * draftRing * (0.6 + 0.4 * uPulse.y)) * sDraft;

  float cutR = length(uStylus.xy - PLATTER_C);
  float etched = smoothstep(cutR - 2.4, cutR + 2.4, r);
  float rawNoise = noise3(vec3(dir * 7.5, r * 0.28 + uTime * 2.4));
  vec3 diffEtched = cGreen * (0.16 + 0.58 * groove) * etched;
  vec3 diffRaw = mix(cMagenta, cCyan, rawNoise) * (0.22 * rawNoise) * (1.0 - etched);
  col += (diffEtched + diffRaw) * sDiff;

  vec3 stemCol = cCyan * bVoc + cGreen * bDrm + cMagenta * bBas + cAmber * bSyn;
  col += stemCol * (0.22 + 0.62 * groove) * sStems;

  float masterWave = 0.55 + 0.45 * sin(r * 0.9 - uTime * 3.0);
  col += (cGreen * (0.24 + 0.56 * groove * masterWave) + cCyan * 0.12 * bVoc * groove) * sMaster;
  col += stemCol * 0.11 * groove * (1.0 - sStems);

  vec3 sv = p - uStylus;
  float sd2 = dot(sv, sv);
  float pool = exp(-sd2 / 34.0) * (0.45 + 0.55 * uCut);
  float contact = exp(-sd2 / 4.2) * uCut;
  vec3 beamCol = mix(cCyan, cGreen, smoothstep(0.25, 0.55, uProgress));
  col += beamCol * pool * 0.58 + vec3(0.85, 1.0, 0.92) * contact * 0.92;

  col = tonemap(col * disc * uOn, 1.25);
  float a = max(col.r, max(col.g, col.b));
  float dither = (hash12(gl_FragCoord.xy) - 0.5) / 255.0 * smoothstep(0.0, 1.5 / 255.0, a);
  gl_FragColor = clamp(vec4(col, a) + vec4(dither), 0.0, 1.0);
}`;

const STYLUS_FRAG = `${GLSL_TURN}
uniform vec2 uTipVb;
uniform float uCut;
uniform float uOn;
uniform float uFlash;
uniform vec3 uTint;
uniform vec4 uSpark[20];
uniform float uSparkHeat[20];

void main() {
  vec2 vb = viewOf(gl_FragCoord.xy);
  float px = uView.x / uCanvas.x;
  float soft = 0.7 * px;

  float d = length(vb - uTipVb);
  float halo = exp(-pow(d / (5.4 + 2.4 * uCut), 2.0)) * (0.42 + 0.48 * uCut + 0.35 * uFlash);
  float core = 1.0 - smoothstep(0.7 * px, 2.3 * px, d);
  vec3 ledCol = uTint * halo + mix(uTint, vec3(0.94, 1.0, 0.96), 0.85) * core * (0.7 + 0.3 * uCut);
  float ledA = clamp(max(ledCol.r, max(ledCol.g, ledCol.b)), 0.0, 1.0);

  vec3 spCol = vec3(0.0);
  float spA = 0.0;
  float w = max(0.45 + 0.55 * px, 1.3 * px);
  for (int i = 0; i < 20; i++) {
    float heat = uSparkHeat[i];
    if (heat <= 0.0) continue;
    vec4 s = uSpark[i];
    vec2 a = s.zw;
    vec2 b = s.xy;
    vec2 ab = b - a;
    float l2 = max(dot(ab, ab), 1e-6);
    float t = clamp(dot(vb - a, ab) / l2, 0.0, 1.0);
    float dist = length(vb - a - ab * t);
    float cov = 1.0 - smoothstep(w * 0.45 - 0.5 * px, w * 0.45 + 0.5 * px, dist);
    if (cov <= 0.0) continue;
    vec3 c = mix(vec3(1.0, 0.0, 0.627), mix(vec3(0.0, 1.0, 0.255), vec3(0.95, 1.0, 0.96), t), smoothstep(0.2, 0.8, heat));
    float sa = cov * smoothstep(0.0, 0.3, t) * smoothstep(0.1, 0.45, heat) * 0.9;
    spCol += c * sa;
    spA = max(spA, sa);
  }

  vec3 col = tonemap((ledCol + spCol) * uOn, 1.2);
  float alpha = clamp(max(ledA, spA) * uOn, 0.0, 1.0);
  float occ = 1.0 - coverOf(vb, soft);

  vec2 edge = smoothstep(vec2(0.0), vec2(12.0), vb) * smoothstep(uView, uView - vec2(12.0), vb);
  float mask = occ * edge.x * edge.y;
  col *= mask;
  alpha *= mask;

  float dither = (hash12(gl_FragCoord.xy) - 0.5) / 255.0 * smoothstep(0.0, 1.5 / 255.0, alpha);
  gl_FragColor = clamp(vec4(col, alpha) + vec4(dither), 0.0, 1.0);
}`;

interface Spark {
  p: [number, number, number];
  v: [number, number, number];
  age: number;
  life: number;
}

export interface Props {
  stage: StageId;
  onStageChange: (next: StageId) => void;
}

const SPARKS = 20;

export const Machine: React.FC<Props> = ({ stage, onStageChange }) => {
  const { paused, mode, stems } = useStudio();
  const stageRef = useRef<HTMLDivElement>(null);
  const platterCanvasRef = useRef<HTMLCanvasElement>(null);
  const stylusCanvasRef = useRef<HTMLCanvasElement>(null);
  const kickRef = useRef<(() => void) | null>(null);

  const liveRef = useRef({
    paused,
    mode,
    stems,
    targetStage: stage,
    onStageChange,
    externalJump: null as number | null,
    pulseTrigger: 0,
  });

  useEffect(() => {
    liveRef.current.paused = paused;
    kickRef.current?.();
  }, [paused]);

  useEffect(() => {
    liveRef.current.mode = mode;
    liveRef.current.pulseTrigger += 1;
    kickRef.current?.();
  }, [mode]);

  useEffect(() => {
    liveRef.current.stems = stems;
    kickRef.current?.();
  }, [stems]);

  useEffect(() => {
    liveRef.current.onStageChange = onStageChange;
  }, [onStageChange]);

  useEffect(() => {
    if (liveRef.current.targetStage !== stage) {
      liveRef.current.targetStage = stage;
      const spec = STAGES.find((s) => s.id === stage);
      if (spec) {
        liveRef.current.externalJump = spec.angle;
        liveRef.current.pulseTrigger += 1;
        kickRef.current?.();
      }
    }
  }, [stage]);

  useEffect(() => {
    const el = stageRef.current;
    const platterCanvas = platterCanvasRef.current;
    const stylusCanvas = stylusCanvasRef.current;
    if (!el) return;

    const follow = (values: Record<string, number>) => {
      const spin = values.platter ?? 0;
      return { ...values, esc: -(spin / 4) };
    };

    let angle = 180;
    let targetAngle = 180;
    let armYaw = 0;
    let armPitch = -3.4;
    const faderPos = [9.9, 10.4, 9.3, 9.3];
    const cutEnv = { x: 1, v: 0 };
    const densEnv = { x: liveRef.current.mode === 'master' ? 1 : 0, v: 0 };
    const onEnv = { x: 0, v: 0 };
    let flashAt = -10;
    let lastPulseTrigger = liveRef.current.pulseTrigger;

    let dragging = false;
    let userDriven = false;
    let dragStartAngle = 0;
    let dragStartTarget = 0;
    let dragPointer = -1;
    let moved = false;
    let visible = true;
    let frame = 0;
    let last = 0;
    let clock = 2.0;
    let reportedStage: StageId = stageFromAngle(angle).id;

    const sparkData = new Float32Array(SPARKS * 4);
    const sparkHeat = new Float32Array(SPARKS);
    const sparks: (Spark | null)[] = Array.from({ length: SPARKS }, () => null);
    let seed = 1337;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    const platterGl = platterCanvas
      ? glLayer({
          canvas: platterCanvas,
          fragment: PLATTER_FRAG,
          view: VIEW,
          camera: GLD.camera,
          uniforms: [
            'uStylus',
            'uProgress',
            'uCut',
            'uDensity',
            'uOn',
            'uStems',
            'uPulse',
            'uPlatterX',
            'uPlatterY',
            'uPlatterZ',
            'uPlatterT',
          ],
        })
      : null;

    const stylusGl =
      platterGl && stylusCanvas
        ? glLayer({
            canvas: stylusCanvas,
            fragment: STYLUS_FRAG,
            view: VIEW,
            camera: GLD.camera,
            uniforms: ['uTipVb', 'uCut', 'uOn', 'uFlash', 'uTint', 'uSpark', 'uSparkHeat', 'uCoverEdge', 'uCoverCount'],
          })
        : null;

    if (platterGl && stylusGl) el.setAttribute('data-gl', '');

    let ctrl: TurnController | null = null;

    const emitSparks = (count = 8) => {
      if (!ctrl) return;
      const tip = ctrl.anchor('armPitch', GLD.stylusTip as [number, number, number], [0, 0, -1]).world;
      let spawned = 0;
      for (let i = 0; i < SPARKS && spawned < count; i++) {
        if (sparks[i]) continue;
        const a = rand() * Math.PI * 2;
        const speed = 14 + rand() * 24;
        const lift = 14 + rand() * 20;
        sparks[i] = {
          p: [tip[0], tip[1], tip[2]],
          v: [Math.cos(a) * speed, Math.sin(a) * speed, lift],
          age: -rand() * 0.04,
          life: 0.28 + rand() * 0.36,
        };
        spawned++;
      }
    };

    const stepSparks = (dt: number) => {
      for (let i = 0; i < SPARKS; i++) {
        const s = sparks[i];
        sparkHeat[i] = 0;
        if (!s) continue;
        s.age += dt;
        if (s.age < 0) continue;
        if (s.age > s.life) {
          sparks[i] = null;
          continue;
        }
        s.v[2] -= 96 * dt;
        s.p[0] += s.v[0] * dt;
        s.p[1] += s.v[1] * dt;
        s.p[2] += s.v[2] * dt;
        if (s.p[2] < GLD.faceZ) sparks[i] = null;
      }
    };

    const paintShaders = () => {
      if (!ctrl || !platterGl || !stylusGl) return;
      const st = liveRef.current;
      const prog = progressFromAngle(angle);
      const anchor = ctrl.anchor('armPitch', GLD.stylusTip as [number, number, number], [0, 0, -1]);
      const lvl = player.levels(clock);
      const poseU = TURN.poseUniforms(ctrl, 'platter', 'uPlatter');

      platterGl.draw(
        {
          ...poseU,
          uStylus: anchor.world,
          uProgress: prog,
          uCut: cutEnv.x,
          uDensity: densEnv.x,
          uOn: onEnv.x,
          uStems: [st.stems.voc, st.stems.drm, st.stems.bas, st.stems.syn],
          uPulse: [lvl.voc, lvl.drm, lvl.bas, lvl.syn],
        },
        clock,
      );

      const wCam = ctrl.cams().world;
      for (let i = 0; i < SPARKS; i++) {
        const s = sparks[i];
        if (!s || s.age < 0) {
          sparkHeat[i] = 0;
          continue;
        }
        const tailDt = 0.032;
        const p0 = s.p;
        const p1 = [s.p[0] - s.v[0] * tailDt, s.p[1] - s.v[1] * tailDt, s.p[2] - s.v[2] * tailDt];
        sparkData[i * 4] = wCam.ox + wCam.m[0] * p0[0] + wCam.m[1] * p0[1] + wCam.m[2] * p0[2];
        sparkData[i * 4 + 1] = wCam.oy + wCam.m[3] * p0[0] + wCam.m[4] * p0[1] + wCam.m[5] * p0[2];
        sparkData[i * 4 + 2] = wCam.ox + wCam.m[0] * p1[0] + wCam.m[1] * p1[1] + wCam.m[2] * p1[2];
        sparkData[i * 4 + 3] = wCam.oy + wCam.m[3] * p1[0] + wCam.m[4] * p1[1] + wCam.m[5] * p1[2];
        sparkHeat[i] = Math.max(0, 1 - s.age / s.life);
      }

      const stageInfo = stageFromAngle(angle);
      const tint =
        stageInfo.id === 'generate'
          ? [0.0, 0.8, 1.0]
          : stageInfo.id === 'stems'
            ? [1.0, 0.0, 0.627]
            : [0.0, 1.0, 0.255];

      const cover = TURN.cover(ctrl, [GLD.stylusPart], { layers: ['arm', 'faders'] });
      const flash = st.paused ? 0 : burst(clock - flashAt, 0.06, 0.18);

      stylusGl.draw(
        {
          ...cover,
          uTipVb: anchor.screen,
          uCut: cutEnv.x,
          uOn: onEnv.x,
          uFlash: flash,
          uTint: tint,
          uSpark: sparkData,
          uSparkHeat: sparkHeat,
        },
        clock,
      );
    };

    const updateStageState = () => {
      const st = liveRef.current;
      const norm = ((angle % 360) + 360) % 360;
      const curStage = stageFromAngle(angle);
      if (curStage.id !== reportedStage) {
        if (!userDriven) return;
        reportedStage = curStage.id;
        liveRef.current.targetStage = curStage.id;
        el.setAttribute('aria-valuenow', String(Math.round(norm)));
        el.setAttribute('aria-valuetext', `${curStage.code} ${curStage.label}`);
        st.onStageChange(curStage.id);
      }
    };

    ctrl = TURN.mount(el, scene.turn, {
      follow,
      onFrame: () => paintShaders(),
    });

    let sparkClock = 0;

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
      last = now;
      const st = liveRef.current;
      const calm = st.paused;

      if (!calm) clock += dt;

      if (st.externalJump !== null) {
        const dest = st.externalJump;
        st.externalJump = null;
        userDriven = false;
        reportedStage = st.targetStage;
        const curMod = ((targetAngle % 360) + 360) % 360;
        let diff = dest - curMod;
        if (diff > 180) diff -= 360;
        if (diff < -180) diff += 360;
        targetAngle += diff;
        flashAt = clock;
        if (!calm) emitSparks(10);
      }

      if (st.pulseTrigger !== lastPulseTrigger) {
        lastPulseTrigger = st.pulseTrigger;
        flashAt = clock;
        if (!calm) emitSparks(8);
      }

      const ease = calm ? 1 : 1 - Math.exp(-dt / 0.16);
      angle += (targetAngle - angle) * ease;
      if (Math.abs(targetAngle - angle) < 0.01) angle = targetAngle;

      // Subtle living micro-drift inside the active sector when idle so the machine breathes without stealing stage focus
      const breathe = calm || dragging ? 0 : Math.sin(clock * 0.9) * 3.2;
      const displayAngle = angle + breathe;

      const prog = progressFromAngle(angle);
      const targetYaw = -15 + 30 * prog;
      const cutting = prog >= 0.2 ? 1 : 0;
      const targetPitch = cutting ? -3.4 : 2.0;

      const armEase = calm ? 1 : 1 - Math.exp(-dt / 0.22);
      armYaw += (targetYaw - armYaw) * armEase;
      armPitch += (targetPitch - armPitch) * armEase;

      const targetFaders = [st.stems.voc * 11, st.stems.drm * 11, st.stems.bas * 11, st.stems.syn * 11];
      const faderEase = calm ? 1 : 1 - Math.exp(-dt / 0.14);
      for (let i = 0; i < 4; i++) {
        faderPos[i] += (targetFaders[i] - faderPos[i]) * faderEase;
      }

      settle(cutEnv, cutting, dt, 0.28, calm);
      settle(densEnv, st.mode === 'master' ? 1 : 0, dt, 0.38, calm);
      settle(onEnv, 1, dt, 0.45, calm);

      if (!calm && cutting) {
        sparkClock += dt;
        if (sparkClock > 0.45) {
          sparkClock = 0;
          emitSparks(2);
        }
      }
      stepSparks(calm ? 0 : dt);

      ctrl?.set({
        platter: displayAngle,
        armYaw,
        armPitch,
        fader0: faderPos[0],
        fader1: faderPos[1],
        fader2: faderPos[2],
        fader3: faderPos[3],
      });

      updateStageState();
      frame = visible && !calm ? requestAnimationFrame(tick) : 0;
    };

    const run = () => {
      if (!frame && visible) {
        last = 0;
        frame = requestAnimationFrame(tick);
      }
    };

    const stop = () => {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };

    kickRef.current = () => {
      if (liveRef.current.paused) {
        stop();
        tick(performance.now());
      } else {
        run();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!ctrl || e.button !== 0) return;
      dragging = true;
      userDriven = true;
      moved = false;
      dragPointer = e.pointerId;
      dragStartAngle = ctrl.angleAt(e.clientX, e.clientY, GLD.faceZ, 'platter');
      dragStartTarget = targetAngle;
      el.setAttribute('data-drag', '');
      run();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging || !ctrl || e.pointerId !== dragPointer) return;
      const cur = ctrl.angleAt(e.clientX, e.clientY, GLD.faceZ, 'platter');
      const delta = cur - dragStartAngle;
      if (!moved && Math.abs(delta) > 1.5) {
        moved = true;
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      targetAngle = dragStartTarget + delta;
      if (liveRef.current.paused) {
        angle = targetAngle;
        tick(performance.now());
      } else {
        run();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== dragPointer) return;
      dragging = false;
      el.removeAttribute('data-drag');
      if (moved) {
        try {
          el.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        userDriven = true;
        targetAngle += 72;
        if (liveRef.current.paused) tick(performance.now());
        else run();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        userDriven = true;
        targetAngle -= 72;
        if (liveRef.current.paused) tick(performance.now());
        else run();
      } else if (e.key === 'Home') {
        e.preventDefault();
        userDriven = true;
        targetAngle = 36;
        if (liveRef.current.paused) tick(performance.now());
        else run();
      } else if (e.key >= '1' && e.key <= '5') {
        e.preventDefault();
        const spec = STAGES[Number(e.key) - 1];
        if (spec) {
          liveRef.current.onStageChange(spec.id);
        }
      }
    };

    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    el.addEventListener('keydown', onKeyDown);

    const onCv = (e: Event) => {
      visible = !(e as Event & { skipped?: boolean }).skipped;
      if (visible && !liveRef.current.paused) run();
      else stop();
    };
    el.addEventListener('contentvisibilityautostatechange', onCv);

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[entries.length - 1]?.isIntersecting ?? false;
        if (visible && !liveRef.current.paused) run();
        else stop();
      },
      { rootMargin: '120px 0px' },
    );
    io.observe(el);

    tick(performance.now());

    return () => {
      kickRef.current = null;
      stop();
      io.disconnect();
      el.removeEventListener('contentvisibilityautostatechange', onCv);
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('keydown', onKeyDown);
      ctrl?.destroy();
    };
  }, []);

  return (
    <div className="iso rc-press-host" data-theme="dark">
      <style>{scene.css}</style>
      <div
        ref={stageRef}
        className="iso-stage iso-turn rc-stage"
        tabIndex={0}
        role="slider"
        aria-label="Rawchunks Sonic Synthesis Press"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={180}
        aria-valuetext="DIFFUSE"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="iso-svg"
          viewBox={`0 0 ${scene.width} ${scene.height}`}
          role="img"
          aria-label="Isometric 3D mastering synthesis bench"
          dangerouslySetInnerHTML={{ __html: scene.back }}
        />
        <div className="rc-layer-slot" dangerouslySetInnerHTML={{ __html: scene.layers.under }} />
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="iso-svg iso-layer"
          viewBox={`0 0 ${scene.width} ${scene.height}`}
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: scene.mid }}
        />
        <div className="rc-layer-slot" dangerouslySetInnerHTML={{ __html: scene.layers.platter }} />
        <canvas ref={platterCanvasRef} className="iso-layer rc-gl" data-canvas="platter" aria-hidden="true" />
        <div className="rc-layer-slot" dangerouslySetInnerHTML={{ __html: scene.layers.mech }} />
        <div className="rc-layer-slot" dangerouslySetInnerHTML={{ __html: scene.layers.arm }} />
        <div className="rc-layer-slot" dangerouslySetInnerHTML={{ __html: scene.layers.faders }} />
        <canvas ref={stylusCanvasRef} className="iso-layer rc-gl" data-canvas="stylus" aria-hidden="true" />
        {scene.front ? (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="iso-svg iso-layer"
            viewBox={`0 0 ${scene.width} ${scene.height}`}
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: scene.front }}
          />
        ) : null}
      </div>
    </div>
  );
};
