import {
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  ExtrudeGeometry,
  GLSL3,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Raycaster,
  ShaderMaterial,
  Shape,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  Vector4,
  type Intersection,
  type Material,
} from 'three';
import {
  emitSparks,
  settle,
  type ChapterMesh,
  type Frame,
  type StageCallbacks,
} from './bridge';
import { DISC_FRAG, DISC_VERT } from './shaders';

const RPM_33_RAD_S = (33.3333 * Math.PI * 2) / 60;
const STROBE_COUNT = 72;
const PLATTER_OUTER_R = 1.24;
const VINYL_R = 1.116;
const LABEL_R = 0.415;
const DISC_RADIUS = 2.25;

// Module-scope zero-GC scratch temps
const dummy = new Object3D();
const tmpColor = new Color();
const tmpStylusPos = new Vector3();
const tmpLocalHit = new Vector3();
const tmpHits: Intersection[] = [];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smooth01(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / Math.max(e1 - e0, 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

function createPlinthGeometry(): ExtrudeGeometry {
  const w = 3.12;
  const d = 2.42;
  const r = 0.14;
  const hw = w * 0.5;
  const hd = d * 0.5;

  const shape = new Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new ExtrudeGeometry(shape, {
    depth: 0.17,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.04,
    bevelThickness: 0.04,
  });
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createPlatterSkirtGeometry(segs: number): LatheGeometry {
  // Radial brushed-aluminum platter skirt (outer r = 1.24 matches uRadius)
  const pts = [
    new Vector2(0.0, 0.0),
    new Vector2(PLATTER_OUTER_R, 0.0),
    new Vector2(PLATTER_OUTER_R, 0.032),
    new Vector2(1.196, 0.094),
    new Vector2(1.158, 0.106),
    new Vector2(1.116, 0.106),
    new Vector2(0.41, 0.102),
    new Vector2(0.40, 0.092),
    new Vector2(0.0, 0.092),
  ];
  const geo = new LatheGeometry(pts, segs);
  geo.computeVertexNormals();
  return geo;
}

function createSpindleGeometry(): LatheGeometry {
  const pts = [
    new Vector2(0.0, 0.0),
    new Vector2(0.072, 0.0),
    new Vector2(0.072, 0.018),
    new Vector2(0.034, 0.036),
    new Vector2(0.031, 0.112),
    new Vector2(0.016, 0.138),
    new Vector2(0.0, 0.142),
  ];
  const geo = new LatheGeometry(pts, 32);
  geo.computeVertexNormals();
  return geo;
}

function createTonearmTubeGeometry(): TubeGeometry {
  const curve = new CatmullRomCurve3([
    new Vector3(0.0, 0.0, -0.32),
    new Vector3(0.0, 0.0, 0.0),
    new Vector3(0.032, 0.008, 0.48),
    new Vector3(-0.075, 0.004, 0.92),
    new Vector3(-0.23, -0.012, 1.24),
  ]);
  return new TubeGeometry(curve, 36, 0.021, 12, false);
}

function drawLabelCanvas(
  canvas: HTMLCanvasElement,
  title: string,
  creator: string,
  coverImg: HTMLImageElement | null,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const size = canvas.width;
  const cx = size * 0.5;
  const cy = size * 0.5;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#080a0d';
  ctx.fillRect(0, 0, size, size);

  if (coverImg && coverImg.naturalWidth > 0 && coverImg.naturalHeight > 0) {
    // Circular crop of live cover artwork pressed onto the vinyl center label
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 244, 0, Math.PI * 2);
    ctx.clip();

    const iw = coverImg.naturalWidth;
    const ih = coverImg.naturalHeight;
    const minSide = Math.min(iw, ih);
    const sx = (iw - minSide) * 0.5;
    const sy = (ih - minSide) * 0.5;
    ctx.drawImage(coverImg, sx, sy, minSide, minSide, 12, 12, size - 24, size - 24);

    // Subtle dark press glaze so outer acid-green ring & bore read cleanly
    const grad = ctx.createRadialGradient(cx, cy, 34, cx, cy, 244);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
    grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.08)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  } else {
    // Subtle concentric press rings on dark obsidian label stock
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 2;
    for (let r = 82; r <= 236; r += 26) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const cleanTitle = (title || 'RAWCHUNKS').toUpperCase().slice(0, 18);
    const cleanCreator = (creator || '33 1/3 RPM').toUpperCase().slice(0, 20);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = '#ffffff';
    ctx.font = "700 32px 'Courier New', Courier, monospace";
    ctx.fillText(cleanTitle, cx, cy - 112, 332);

    ctx.fillStyle = '#00ff41';
    ctx.font = "700 22px 'Courier New', Courier, monospace";
    ctx.fillText(cleanCreator, cx, cy + 114, 332);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.font = "400 18px 'Courier New', Courier, monospace";
    ctx.fillText('SIDE A', cx - 126, cy);
    ctx.fillText('33\u2153', cx + 126, cy);
  }

  // Outer Acid Green registration ring + 12 o'clock cue notch
  ctx.strokeStyle = '#00ff41';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, 240, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#00ff41';
  ctx.fillRect(cx - 4, 14, 8, 28);

  // Inner spindle bore mask + crisp cyan bore hairline
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.arc(cx, cy, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 204, 255, 0.72)';
  ctx.lineWidth = 3;
  ctx.stroke();
}

export function createDisc(cb: StageCallbacks): ChapterMesh {
  const isCoarse =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
  const segs = isCoarse ? 64 : 96;

  const group = new Group();
  group.name = 'chapter-disc';

  // Geometries
  const plinthGeo = createPlinthGeometry();
  const skirtGeo = createPlatterSkirtGeometry(segs);
  const vinylGeo = new CylinderGeometry(VINYL_R, VINYL_R, 0.018, segs, 1);
  const labelGeo = new CircleGeometry(LABEL_R, 48);
  labelGeo.rotateX(-Math.PI * 0.5);
  const spindleGeo = createSpindleGeometry();
  const strobeDotGeo = new CylinderGeometry(0.015, 0.015, 0.009, 8);
  strobeDotGeo.rotateZ(Math.PI * 0.5);
  const tonearmBaseGeo = new CylinderGeometry(0.22, 0.25, 0.14, 32);
  const tonearmTurretGeo = new CylinderGeometry(0.084, 0.094, 0.16, 24);
  const counterweightGeo = new CylinderGeometry(0.078, 0.078, 0.16, 24);
  counterweightGeo.rotateX(Math.PI * 0.5);
  const tubeGeo = createTonearmTubeGeometry();
  const headshellGeo = new BoxGeometry(0.088, 0.046, 0.2);
  const stylusGeo = new BoxGeometry(0.018, 0.036, 0.018);
  const ledGeo = new BoxGeometry(0.18, 0.014, 0.028);
  const pitchRailGeo = new BoxGeometry(0.06, 0.012, 0.72);
  const pitchKnobGeo = new BoxGeometry(0.09, 0.044, 0.08);
  const hitDiscGeo = new CylinderGeometry(PLATTER_OUTER_R + 0.08, PLATTER_OUTER_R + 0.08, 0.18, 32);

  // Materials
  const plinthMat = new MeshStandardMaterial({
    color: new Color('#0e1116'),
    metalness: 0.76,
    roughness: 0.34,
    envMapIntensity: 1.35,
  });
  const chromeMat = new MeshStandardMaterial({
    color: new Color('#9faab6'),
    metalness: 0.94,
    roughness: 0.21,
    envMapIntensity: 1.5,
  });
  const darkMetalMat = new MeshStandardMaterial({
    color: new Color('#242a32'),
    metalness: 0.86,
    roughness: 0.3,
    envMapIntensity: 1.3,
  });
  const strobeMat = new MeshStandardMaterial({
    color: new Color('#ffffff'),
    metalness: 0.88,
    roughness: 0.24,
    envMapIntensity: 1.35,
  });

  const discMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: DISC_VERT,
    fragmentShader: DISC_FRAG,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uWaveTex: { value: null },
      uRadius: { value: PLATTER_OUTER_R },
      uAngle: { value: 0 },
      uStems: { value: new Vector4(0, 0, 0, 0) },
      uBands: { value: new Vector4(0, 0, 0, 0) },
      uCentroid: { value: 0 },
      uLive: { value: 0 },
      uSeed: { value: 0.42 },
      uTouchUv: { value: new Vector2(0, 0) },
      uTouchAge: { value: 0 },
      uAlpha: { value: 1 },
    },
  });

  // Procedural + CORS cover-art CanvasTexture center label (STRICTLY Courier New)
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 512;
  labelCanvas.height = 512;
  drawLabelCanvas(labelCanvas, '', '', null);
  const labelTex = new CanvasTexture(labelCanvas);
  labelTex.colorSpace = SRGBColorSpace;
  labelTex.anisotropy = 4;

  const labelMat = new MeshStandardMaterial({
    map: labelTex,
    metalness: 0.12,
    roughness: 0.42,
    envMapIntensity: 0.9,
  });

  const stylusMat = new MeshBasicMaterial({
    color: new Color(0.1, 2.8, 0.72),
    toneMapped: false,
    transparent: true,
    opacity: 1,
  });

  const ledMat = new MeshBasicMaterial({
    color: new Color(0.04, 0.6, 0.18),
    toneMapped: false,
    transparent: true,
    opacity: 1,
  });

  const hitMat = new MeshBasicMaterial({
    visible: false,
  });

  const fadeMats: Material[] = [
    plinthMat,
    chromeMat,
    darkMetalMat,
    strobeMat,
    labelMat,
  ];
  let matsTransparent = false;

  // Scene hierarchy: Plinth shifted +0.24 X so spindle sits cleanly at world (0, *, 0)
  const plinthMesh = new Mesh(plinthGeo, plinthMat);
  plinthMesh.position.set(0.24, -0.02, 0);
  group.add(plinthMesh);

  const pitchRail = new Mesh(pitchRailGeo, darkMetalMat);
  pitchRail.position.set(1.48, 0.025, 0.46);
  group.add(pitchRail);

  const pitchKnob = new Mesh(pitchKnobGeo, chromeMat);
  pitchKnob.position.set(1.48, 0.052, 0.46);
  group.add(pitchKnob);

  const ledMesh = new Mesh(ledGeo, ledMat);
  ledMesh.position.set(1.42, 0.028, 1.0);
  group.add(ledMesh);

  // Rotating platter assembly
  const platterGroup = new Group();
  platterGroup.position.set(0, 0.024, 0);
  group.add(platterGroup);

  const skirtMesh = new Mesh(skirtGeo, discMat);
  platterGroup.add(skirtMesh);

  const strobeInst = new InstancedMesh(strobeDotGeo, strobeMat, STROBE_COUNT);
  strobeInst.instanceMatrix.setUsage(DynamicDrawUsage);
  strobeInst.frustumCulled = false;
  tmpColor.setRGB(0.76, 0.81, 0.85);
  for (let i = 0; i < STROBE_COUNT; i++) {
    const a = (i / STROBE_COUNT) * Math.PI * 2;
    const r = 1.212;
    dummy.position.set(Math.cos(a) * r, 0.058, Math.sin(a) * r);
    dummy.rotation.set(0, -a, -0.38);
    const s = i % 3 === 0 ? 1.24 : 0.82;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    strobeInst.setMatrixAt(i, dummy.matrix);
    strobeInst.setColorAt(i, tmpColor);
  }
  strobeInst.instanceMatrix.needsUpdate = true;
  if (strobeInst.instanceColor) strobeInst.instanceColor.needsUpdate = true;
  platterGroup.add(strobeInst);

  const vinylMesh = new Mesh(vinylGeo, discMat);
  vinylMesh.position.set(0, 0.114, 0);
  platterGroup.add(vinylMesh);

  const labelMesh = new Mesh(labelGeo, labelMat);
  labelMesh.position.set(0, 0.125, 0);
  platterGroup.add(labelMesh);

  const spindleMesh = new Mesh(spindleGeo, chromeMat);
  spindleMesh.position.set(0, 0.123, 0);
  platterGroup.add(spindleMesh);

  // Generous invisible hit cylinder covering platter & spindle
  const hitDisc = new Mesh(hitDiscGeo, hitMat);
  hitDisc.position.set(0, 0.09, 0);
  platterGroup.add(hitDisc);

  // Articulated S-shaped tonearm assembly
  const tonearmMount = new Group();
  tonearmMount.position.set(1.34, 0.05, -0.78);
  group.add(tonearmMount);

  const tonearmBase = new Mesh(tonearmBaseGeo, darkMetalMat);
  tonearmBase.position.set(0, 0.05, 0);
  tonearmMount.add(tonearmBase);

  const tonearmYaw = new Group();
  tonearmYaw.position.set(0, 0.14, 0);
  tonearmMount.add(tonearmYaw);

  const tonearmTurret = new Mesh(tonearmTurretGeo, chromeMat);
  tonearmTurret.position.set(0, 0.04, 0);
  tonearmYaw.add(tonearmTurret);

  const tonearmPitch = new Group();
  tonearmPitch.position.set(0, 0.095, 0);
  tonearmYaw.add(tonearmPitch);

  const counterweight = new Mesh(counterweightGeo, darkMetalMat);
  counterweight.position.set(0, 0, -0.26);
  tonearmPitch.add(counterweight);

  const tubeMesh = new Mesh(tubeGeo, chromeMat);
  tonearmPitch.add(tubeMesh);

  const headshellGroup = new Group();
  headshellGroup.position.set(-0.23, -0.018, 1.28);
  headshellGroup.rotation.set(0, -0.34, 0);
  tonearmPitch.add(headshellGroup);

  const headshell = new Mesh(headshellGeo, darkMetalMat);
  headshellGroup.add(headshell);

  const stylusTip = new Mesh(stylusGeo, stylusMat);
  stylusTip.position.set(0, -0.036, 0.068);
  headshellGroup.add(stylusTip);

  // Runtime interaction & animation state
  let lastTitle = '\0';
  let lastCreator = '\0';
  let lastCoverUrl: string | null = '\0';
  let coverLoadSeq = 0;
  let disposed = false;

  let curYaw = -0.03;
  let curPitch = 0.085;
  let pressPulse = 0;
  let sparkCooldown = 0;
  let touchAge = 0;
  let strobeDirtyIdle = false;
  let latestFrame: Frame | null = null;
  let scratchRate = 1;
  let scratchSeekRatio = 0;

  // Horizontal-lock scratch gesture state
  let pointerArmed = false;
  let scratching = false;
  let justScratched = false;
  let startNdcX = 0;
  let startNdcY = 0;
  let lastNdcX = 0;

  const hitTargets: Object3D[] = [hitDisc, vinylMesh, labelMesh, spindleMesh];

  function stampTouch(hitPointWorld: Vector3): void {
    tmpLocalHit.copy(hitPointWorld);
    platterGroup.worldToLocal(tmpLocalHit);
    const ux = clamp(tmpLocalHit.x / PLATTER_OUTER_R, -1, 1);
    const uz = clamp(tmpLocalHit.z / PLATTER_OUTER_R, -1, 1);
    (discMat.uniforms.uTouchUv.value as Vector2).set(ux, uz);
    touchAge = 1;
  }

  function syncTrackLabel(f: Frame): void {
    if (
      f.trackTitle === lastTitle &&
      f.trackCreator === lastCreator &&
      f.coverUrl === lastCoverUrl
    ) {
      return;
    }
    lastTitle = f.trackTitle;
    lastCreator = f.trackCreator;
    lastCoverUrl = f.coverUrl;
    const seq = ++coverLoadSeq;

    // Immediate crisp Courier New label while optional CORS cover loads
    drawLabelCanvas(labelCanvas, f.trackTitle, f.trackCreator, null);
    labelTex.needsUpdate = true;

    const url = f.coverUrl;
    if (!url) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (disposed || seq !== coverLoadSeq) return;
      try {
        drawLabelCanvas(labelCanvas, f.trackTitle, f.trackCreator, img);
        labelTex.needsUpdate = true;
      } catch {
        // Retain crisp procedural Courier New label on tainted canvas
      }
    };
    img.onerror = () => {
      // Keep crisp procedural Courier New label silently
    };
    img.src = url;
  }

  return {
    group,
    radius: DISC_RADIUS,

    update(dt: number, _elapsed: number, weight: number, f: Frame): void {
      latestFrame = f;
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      const visible = weight > 0.004;
      group.visible = visible;
      if (!visible) return;

      syncTrackLabel(f);

      // 1. Platter rotation (33 1/3 RPM + scratch inertia) & tap squash decay
      const spinOmega = f.playing ? RPM_33_RAD_S * scratchRate : 0;
      const totalOmega = f.reduced ? 0 : spinOmega + f.discScratchVel;
      f.discAngle = (f.discAngle + totalOmega * safeDt) % (Math.PI * 2);

      if (!scratching && Math.abs(f.discScratchVel) > 0.001) {
        f.discScratchVel *= Math.exp(-7.5 * safeDt);
        if (Math.abs(f.discScratchVel) < 0.002) f.discScratchVel = 0;
      }
      if (!scratching && Math.abs(scratchRate - 1) > 0.001) {
        scratchRate = settle(scratchRate, 1, 14, safeDt);
      }

      if (pressPulse > 0.001) {
        pressPulse = Math.max(0, pressPulse - safeDt / 0.14);
      }
      if (touchAge > 0.001) {
        touchAge = Math.max(0, touchAge - safeDt / 12);
      }

      const pressSquash = 1 - Math.sin(clamp(pressPulse, 0, 1) * Math.PI) * 0.028;

      // 2. Smooth spindle-dive + opacity/scale handoff into Chapter 2 (zero opaque pop)
      const diveT = smooth01(0.14, 0.88, f.scroll);
      group.position.set(0, -diveT * 0.5, 0);
      const scaleXY = lerp(1.0, 1.15, diveT) * (0.38 + 0.62 * weight);
      group.scale.set(scaleXY, scaleXY * pressSquash, scaleXY);

      platterGroup.rotation.y = -f.discAngle;

      // Pitch knob reflects live scratch modulation
      pitchKnob.position.z = 0.46 + clamp((scratchRate - 1) * 0.24, -0.26, 0.26);

      // Smooth fade on all opaque standard materials at low weight
      const wantTrans = weight < 0.995;
      const wantDepthWrite = weight > 0.58;
      if (wantTrans !== matsTransparent) {
        matsTransparent = wantTrans;
        for (let i = 0; i < fadeMats.length; i++) {
          fadeMats[i].transparent = wantTrans;
          fadeMats[i].needsUpdate = true;
        }
      }
      for (let i = 0; i < fadeMats.length; i++) {
        fadeMats[i].opacity = weight;
        fadeMats[i].depthWrite = wantDepthWrite;
      }
      discMat.depthWrite = wantDepthWrite;

      // 3. Critically damped tonearm articulation onto vinyl groove
      const targetYaw = f.playing ? 0.34 + clamp(f.telemetry.progress, 0, 1) * 0.22 : -0.03;
      const targetPitch = f.playing ? 0.0 : 0.085;
      if (dt === 0 || f.paused) {
        curYaw = targetYaw;
        curPitch = targetPitch;
      } else {
        curYaw = settle(curYaw, targetYaw, 14, safeDt);
        curPitch = settle(curPitch, targetPitch, 22, safeDt);
      }
      tonearmYaw.rotation.y = curYaw;
      tonearmPitch.rotation.x = curPitch;

      // 4. Update DISC shader uniforms (zero per-frame allocations)
      const u = discMat.uniforms;
      const t = f.telemetry;
      u.uWaveTex.value = f.waveTex;
      u.uAngle.value = f.discAngle;
      u.uStems.value.x = t.stems[0]; // drm
      u.uStems.value.y = t.stems[1]; // bas
      u.uStems.value.z = t.stems[2]; // voc
      u.uStems.value.w = t.stems[3]; // syn
      u.uBands.value.x = t.bands[0];
      u.uBands.value.y = t.bands[1];
      u.uBands.value.z = t.bands[2];
      u.uBands.value.w = t.bands[3];
      u.uCentroid.value = t.centroid;
      u.uLive.value = t.live;
      u.uSeed.value = f.trackSeed;
      u.uTouchAge.value = touchAge;
      u.uAlpha.value = weight;

      // 5. Beat-locked strobe timing dots (72 instances, 1 draw call; calm silver when idle)
      if (t.live > 0.005 && !f.reduced) {
        const beatPhase = t.songPhase * 4;
        const beatPulse = Math.exp(-Math.pow((beatPhase - Math.floor(beatPhase)) * 5.2, 2));
        for (let i = 0; i < STROBE_COUNT; i++) {
          const major = i % 3 === 0 ? 1 : 0;
          const phaseSlot = (i / STROBE_COUNT) * 6;
          const lock = 0.5 + 0.5 * Math.cos((phaseSlot - t.songPhase * 6) * Math.PI * 2);
          const lit = major * beatPulse * lock * t.live;
          tmpColor.setRGB(
            0.72 * (1 - lit * 0.65),
            0.78 + lit * 1.45,
            0.82 * (1 - lit * 0.45) + lit * 0.4,
          );
          strobeInst.setColorAt(i, tmpColor);
        }
        if (strobeInst.instanceColor) strobeInst.instanceColor.needsUpdate = true;
        strobeDirtyIdle = true;
      } else if (strobeDirtyIdle) {
        tmpColor.setRGB(0.76, 0.81, 0.85);
        for (let i = 0; i < STROBE_COUNT; i++) {
          strobeInst.setColorAt(i, tmpColor);
        }
        if (strobeInst.instanceColor) strobeInst.instanceColor.needsUpdate = true;
        strobeDirtyIdle = false;
      }

      // 6. HDR acid-green stylus tip & plinth LED
      const energy = (t.bands[0] + t.bands[1] + t.bands[2] + t.bands[3]) * 0.25;
      const styGain = f.playing ? 1.0 + t.transient * 0.85 + energy * 0.45 : 0.32;
      stylusMat.color.setRGB(0.04 * styGain, 2.75 * styGain, 0.68 * styGain);
      stylusMat.opacity = weight;

      const ledGain = f.playing ? 2.2 : 0.35;
      ledMat.color.setRGB(0.02 * ledGain, 1.0 * ledGain, 0.28 * ledGain);
      ledMat.opacity = weight;

      // 7. Emit transient sparks from stylus contact point on real audio transients > 0.25
      sparkCooldown = Math.max(0, sparkCooldown - safeDt);
      if (
        f.playing &&
        t.live > 0.05 &&
        t.transient > 0.25 &&
        weight > 0.45 &&
        !f.reduced &&
        sparkCooldown <= 0
      ) {
        stylusTip.getWorldPosition(tmpStylusPos);
        emitSparks(
          tmpStylusPos.x,
          tmpStylusPos.y,
          tmpStylusPos.z,
          0x00ff41,
          Math.round(8 + t.transient * 14),
          0.65 + t.transient * 0.5,
        );
        sparkCooldown = 0.095;
      }
    },

    onPointerDown(raycaster: Raycaster, ndcX: number, ndcY: number): boolean {
      if (!group.visible) return false;
      tmpHits.length = 0;
      raycaster.intersectObjects(hitTargets, false, tmpHits);
      if (tmpHits.length === 0) return false;

      pointerArmed = true;
      scratching = false;
      justScratched = false;
      startNdcX = ndcX;
      startNdcY = ndcY;
      lastNdcX = ndcX;
      scratchSeekRatio = latestFrame ? latestFrame.telemetry.progress : 0;
      stampTouch(tmpHits[0].point);
      return true;
    },

    onPointerMove(raycaster: Raycaster, ndcX: number, ndcY: number): void {
      if (!pointerArmed) return;

      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
      const dxPx = (ndcX - startNdcX) * vw * 0.5;
      const dyPx = (ndcY - startNdcY) * vh * 0.5;

      if (!scratching) {
        // Yield immediately to vertical swipe so mandatory snap-scroll never jams
        if (Math.abs(dyPx) > 12 && Math.abs(dyPx) > Math.abs(dxPx)) {
          pointerArmed = false;
          return;
        }
        if (Math.abs(dxPx) > 10 && Math.abs(dxPx) > Math.abs(dyPx) * 1.25) {
          scratching = true;
          lastNdcX = ndcX;
        } else {
          return;
        }
      }

      const stepX = ndcX - lastNdcX;
      lastNdcX = ndcX;

      if (latestFrame) {
        latestFrame.discScratchVel = clamp(stepX * 68, -16, 16);
      }

      scratchRate = clamp(1.0 + stepX * 26, 0.25, 2.2);
      cb.onRate(scratchRate);

      scratchSeekRatio = clamp(scratchSeekRatio + stepX * 0.42, 0, 0.995);
      cb.onSeek(scratchSeekRatio, false);

      tmpHits.length = 0;
      raycaster.intersectObjects(hitTargets, false, tmpHits);
      if (tmpHits.length > 0) {
        stampTouch(tmpHits[0].point);
      }
    },

    onPointerUp(): void {
      if (scratching) {
        cb.onRate(1.0);
        scratchRate = 1.0;
        justScratched = true;
      }
      pointerArmed = false;
      scratching = false;
    },

    onClick(raycaster: Raycaster): boolean {
      if (justScratched) {
        justScratched = false;
        return true;
      }
      if (!group.visible) return false;
      tmpHits.length = 0;
      raycaster.intersectObjects(hitTargets, false, tmpHits);
      if (tmpHits.length === 0) return false;

      pressPulse = 1;
      stampTouch(tmpHits[0].point);
      if (!latestFrame?.reduced) {
        emitSparks(tmpHits[0].point.x, tmpHits[0].point.y + 0.04, tmpHits[0].point.z, 0x00ff41, 14, 0.75);
      }
      cb.onTogglePlay();
      return true;
    },

    dispose(): void {
      disposed = true;
      coverLoadSeq++;
      plinthGeo.dispose();
      skirtGeo.dispose();
      vinylGeo.dispose();
      labelGeo.dispose();
      spindleGeo.dispose();
      strobeDotGeo.dispose();
      tonearmBaseGeo.dispose();
      tonearmTurretGeo.dispose();
      counterweightGeo.dispose();
      tubeGeo.dispose();
      headshellGeo.dispose();
      stylusGeo.dispose();
      ledGeo.dispose();
      pitchRailGeo.dispose();
      pitchKnobGeo.dispose();
      hitDiscGeo.dispose();

      plinthMat.dispose();
      chromeMat.dispose();
      darkMetalMat.dispose();
      strobeMat.dispose();
      discMat.dispose();
      labelTex.dispose();
      labelMat.dispose();
      stylusMat.dispose();
      ledMat.dispose();
      hitMat.dispose();
    },
  };
}
