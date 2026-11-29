import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  GLSL3,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Raycaster,
  ShaderMaterial,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Intersection,
  type Material,
} from 'three';
import { PEAK_BARS } from '../lib/audio';
import {
  emitSparks,
  settle,
  type ChapterMesh,
  type Frame,
  type StageCallbacks,
} from './bridge';
import { BLUEPRINT_FRAG, BLUEPRINT_VERT } from './shaders';

const CREATE_RADIUS = 2.25;
const RIBBON_Y = -0.82;
const RIBBON_SPAN = 3.24;

interface SectionSpec {
  readonly x: number;
  readonly w: number;
  readonly h: number;
  readonly d: number;
  readonly seekRatio: number;
}

// 5 Architectural Song Sections: [INTRO] [VERSE] [CHORUS] [DROP] [OUTRO]
const SECTION_SPECS: readonly SectionSpec[] = [
  { x: -1.32, w: 0.42, h: 0.58, d: 0.36, seekRatio: 0.04 },
  { x: -0.68, w: 0.54, h: 0.9, d: 0.42, seekRatio: 0.22 },
  { x: 0.0, w: 0.58, h: 1.2, d: 0.46, seekRatio: 0.44 },
  { x: 0.68, w: 0.52, h: 1.38, d: 0.44, seekRatio: 0.66 },
  { x: 1.32, w: 0.42, h: 0.72, d: 0.38, seekRatio: 0.84 },
] as const;

// Focus accents: 0=Songwriter (Acid), 1=Lyrics (Cyan), 2=Voices (Magenta), 3=Render (Amber)
const FOCUS_RGB: readonly (readonly [number, number, number])[] = [
  [0.0, 1.0, 0.255],
  [0.0, 0.8, 1.0],
  [1.0, 0.0, 0.627],
  [1.0, 0.667, 0.0],
] as const;

const FOCUS_HEX: readonly number[] = [0x00ff41, 0x00ccff, 0xff00a0, 0xffaa00] as const;

// Zero-GC scratch temps
const tmpHits: Intersection[] = [];
const tmpWorld = new Vector3();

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

function createVoiceContourTubeGeometry(segs: number): TubeGeometry {
  const pts: Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const r = 1.42 + Math.cos(a * 3) * 0.065;
    const y = Math.sin(a * 3) * 0.095 + Math.cos(a * 5) * 0.032;
    pts.push(new Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  const curve = new CatmullRomCurve3(pts, true);
  return new TubeGeometry(curve, segs, 0.014, 8, true);
}

function createConduitLinesGeometry(): BufferGeometry {
  // 5 vertical architectural energy conduits linking base spark ribbon up into each section block
  const verts = new Float32Array(SECTION_SPECS.length * 2 * 3);
  for (let i = 0; i < SECTION_SPECS.length; i++) {
    const s = SECTION_SPECS[i];
    const base = i * 6;
    verts[base] = s.x;
    verts[base + 1] = RIBBON_Y;
    verts[base + 2] = 0;
    verts[base + 3] = s.x;
    verts[base + 4] = RIBBON_Y + 0.28;
    verts[base + 5] = 0;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(verts, 3));
  return geo;
}

function drawBlueprintCoverCanvas(
  canvas: HTMLCanvasElement,
  title: string,
  creator: string,
  coverImg: HTMLImageElement | null,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#070a0e';
  ctx.fillRect(0, 0, w, h);

  if (coverImg && coverImg.naturalWidth > 0 && coverImg.naturalHeight > 0) {
    const iw = coverImg.naturalWidth;
    const ih = coverImg.naturalHeight;
    const minSide = Math.min(iw, ih);
    const sx = (iw - minSide) * 0.5;
    const sy = (ih - minSide) * 0.5;
    ctx.drawImage(coverImg, sx, sy, minSide, minSide, 14, 14, w - 28, h - 28);

    // Subtle dark architectural vignette so corner registration marks stay crisp
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.fillRect(14, 14, w - 28, h - 28);
  } else {
    // Crisp architectural Songwriter blueprint card (strictly Courier New)
    ctx.strokeStyle = 'rgba(0, 255, 65, 0.14)';
    ctx.lineWidth = 1.5;
    for (let x = 32; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 14);
      ctx.lineTo(x, h - 14);
      ctx.stroke();
    }
    for (let y = 32; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(w - 14, y);
      ctx.stroke();
    }

    const cleanTitle = (title || 'SONG BLUEPRINT').toUpperCase().slice(0, 18);
    const cleanCreator = (creator || 'RAWCHUNKS').toUpperCase().slice(0, 20);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#00ff41';
    ctx.font = "700 20px 'Courier New', Courier, monospace";
    ctx.fillText('SONGWRITER // RENDER', 36, 62);

    ctx.fillStyle = '#ffffff';
    ctx.font = "700 34px 'Courier New', Courier, monospace";
    ctx.fillText(cleanTitle, 36, h * 0.5 - 16, w - 72);

    ctx.fillStyle = '#00ccff';
    ctx.font = "400 22px 'Courier New', Courier, monospace";
    ctx.fillText(cleanCreator, 36, h * 0.5 + 32, w - 72);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.font = "400 16px 'Courier New', Courier, monospace";
    ctx.fillText('[INTRO] [VERSE] [CHORUS] [DROP] [OUTRO]', 36, h - 54, w - 72);
  }

  // Crisp precision outer hairline & registration corner brackets
  ctx.strokeStyle = 'rgba(0, 255, 65, 0.65)';
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  const corner = 24;
  ctx.strokeStyle = '#00ff41';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(14, 14 + corner);
  ctx.lineTo(14, 14);
  ctx.lineTo(14 + corner, 14);
  ctx.moveTo(w - 14 - corner, 14);
  ctx.lineTo(w - 14, 14);
  ctx.lineTo(w - 14, 14 + corner);
  ctx.moveTo(14, h - 14 - corner);
  ctx.lineTo(14, h - 14);
  ctx.lineTo(14 + corner, h - 14);
  ctx.moveTo(w - 14 - corner, h - 14);
  ctx.lineTo(w - 14, h - 14);
  ctx.lineTo(w - 14, h - 14 - corner);
  ctx.stroke();
}

export function createCreate(cb: StageCallbacks): ChapterMesh {
  const isCoarse =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
  const segs = isCoarse ? 56 : 84;

  const group = new Group();
  group.name = 'chapter-create';
  group.visible = false;

  // -------------------------------------------------------------------------
  // LAYER 0: Base Spark Ribbon (64-point real-time waveform energy filament)
  // -------------------------------------------------------------------------
  const sparkLayer = new Group();
  group.add(sparkLayer);

  const baseRailGeo = new BoxGeometry(RIBBON_SPAN + 0.16, 0.036, 0.52);
  const baseRailMat = new MeshStandardMaterial({
    color: new Color('#0c1015'),
    metalness: 0.84,
    roughness: 0.3,
    envMapIntensity: 1.3,
  });
  const baseRail = new Mesh(baseRailGeo, baseRailMat);
  baseRail.position.set(0, RIBBON_Y - 0.04, 0);
  sparkLayer.add(baseRail);

  const wavePositions = new Float32Array(PEAK_BARS * 3);
  const waveAttr = new BufferAttribute(wavePositions, 3);
  waveAttr.setUsage(DynamicDrawUsage);
  const waveGeo = new BufferGeometry();
  waveGeo.setAttribute('position', waveAttr);
  const waveMat = new LineBasicMaterial({
    color: new Color(0.05, 2.2, 0.58),
    toneMapped: false,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const waveLine = new Line(waveGeo, waveMat);
  sparkLayer.add(waveLine);

  const waveEchoPositions = new Float32Array(PEAK_BARS * 3);
  const waveEchoAttr = new BufferAttribute(waveEchoPositions, 3);
  waveEchoAttr.setUsage(DynamicDrawUsage);
  const waveEchoGeo = new BufferGeometry();
  waveEchoGeo.setAttribute('position', waveEchoAttr);
  const waveEchoMat = new LineBasicMaterial({
    color: new Color(0.02, 0.95, 1.35),
    toneMapped: false,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const waveEchoLine = new Line(waveEchoGeo, waveEchoMat);
  sparkLayer.add(waveEchoLine);

  const conduitGeo = createConduitLinesGeometry();
  const conduitMat = new LineBasicMaterial({
    color: new Color('#00ff41'),
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const conduitLines = new LineSegments(conduitGeo, conduitMat);
  sparkLayer.add(conduitLines);

  // -------------------------------------------------------------------------
  // LAYER 1: 5 Machined Structural Section Blocks ([INTRO..OUTRO])
  // -------------------------------------------------------------------------
  const blocksLayer = new Group();
  group.add(blocksLayer);

  const blockGeos: BoxGeometry[] = [];
  const blockMats: ShaderMaterial[] = [];
  const blockMeshes: Mesh[] = [];
  const blockHitTargets: Object3D[] = [];

  for (let i = 0; i < SECTION_SPECS.length; i++) {
    const s = SECTION_SPECS[i];
    const geo = new BoxGeometry(s.w, s.h, s.d);
    const mat = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: BLUEPRINT_VERT,
      fragmentShader: BLUEPRINT_FRAG,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uTime: { value: 0 },
        uSection: { value: i },
        uActive: { value: 0 },
        uFocus: { value: 0 },
        uPulse: { value: 0 },
        uAccent: { value: new Vector3(0.0, 1.0, 0.255) },
        uLive: { value: 0 },
        uEnergy: { value: 0 },
        uAlpha: { value: 1 },
      },
    });
    const mesh = new Mesh(geo, mat);
    mesh.position.set(s.x, RIBBON_Y + 0.28 + s.h * 0.5, 0);
    mesh.userData.sectionIndex = i;
    blocksLayer.add(mesh);

    blockGeos.push(geo);
    blockMats.push(mat);
    blockMeshes.push(mesh);
    blockHitTargets.push(mesh);
  }

  // -------------------------------------------------------------------------
  // LAYER 2: Voice Harmonic Halo (Cyan / Magenta tilted contour orbit)
  // -------------------------------------------------------------------------
  const voiceLayer = new Group();
  voiceLayer.position.set(0, 0.08, 0);
  group.add(voiceLayer);

  const voiceTubeGeo = createVoiceContourTubeGeometry(segs);
  const voiceTubeMat = new MeshBasicMaterial({
    color: new Color(0.04, 1.35, 1.8),
    toneMapped: false,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const voiceTube = new Mesh(voiceTubeGeo, voiceTubeMat);
  voiceLayer.add(voiceTube);

  const voiceRefGeo = new TorusGeometry(1.56, 0.006, 8, segs);
  voiceRefGeo.rotateX(Math.PI * 0.5);
  const voiceRefMat = new MeshBasicMaterial({
    color: new Color(1.45, 0.06, 0.92),
    toneMapped: false,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const voiceRefRing = new Mesh(voiceRefGeo, voiceRefMat);
  voiceLayer.add(voiceRefRing);

  // -------------------------------------------------------------------------
  // LAYER 3: Live Cover Art Plate & Master Render Frame
  // -------------------------------------------------------------------------
  const renderLayer = new Group();
  renderLayer.position.set(0, 0.26, -0.58);
  group.add(renderLayer);

  const coverCanvas = document.createElement('canvas');
  coverCanvas.width = 512;
  coverCanvas.height = 512;
  drawBlueprintCoverCanvas(coverCanvas, '', '', null);
  const coverTex = new CanvasTexture(coverCanvas);
  coverTex.colorSpace = SRGBColorSpace;
  coverTex.anisotropy = 4;

  const frameBackGeo = new BoxGeometry(1.14, 1.14, 0.048);
  const frameBackMat = new MeshStandardMaterial({
    color: new Color('#0c1016'),
    metalness: 0.88,
    roughness: 0.24,
    envMapIntensity: 1.4,
  });
  const frameBack = new Mesh(frameBackGeo, frameBackMat);
  renderLayer.add(frameBack);

  const coverPlaneGeo = new PlaneGeometry(1.06, 1.06);
  const coverPlaneMat = new MeshStandardMaterial({
    map: coverTex,
    metalness: 0.12,
    roughness: 0.36,
    envMapIntensity: 1.0,
    side: DoubleSide,
  });
  const coverPlane = new Mesh(coverPlaneGeo, coverPlaneMat);
  coverPlane.position.set(0, 0, 0.028);
  renderLayer.add(coverPlane);

  const frameRimGeo = new BoxGeometry(1.18, 1.18, 0.018);
  const frameRimMat = new MeshBasicMaterial({
    color: new Color(1.5, 1.0, 0.08),
    toneMapped: false,
    transparent: true,
    opacity: 0.45,
    wireframe: true,
    depthWrite: false,
  });
  const frameRim = new Mesh(frameRimGeo, frameRimMat);
  frameRim.position.set(0, 0, 0.015);
  renderLayer.add(frameRim);

  const fadeMats: Material[] = [baseRailMat, frameBackMat, coverPlaneMat];
  let matsTransparent = false;

  // Runtime state (zero per-frame heap allocations)
  const focusWeights = new Float32Array(4);
  focusWeights[0] = 1;
  const blockActive = new Float32Array(SECTION_SPECS.length);
  const blockHeightScale = new Float32Array(SECTION_SPECS.length);
  blockHeightScale.fill(1);

  let accentR = 0.0;
  let accentG = 1.0;
  let accentB = 0.255;
  let lastFocus = 0;
  let lastTitle = '\0';
  let lastCreator = '\0';
  let lastCoverUrl: string | null = '\0';
  let coverLoadSeq = 0;
  let disposed = false;
  let latestFrame: Frame | null = null;

  function syncCoverArt(f: Frame): void {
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

    drawBlueprintCoverCanvas(coverCanvas, f.trackTitle, f.trackCreator, null);
    coverTex.needsUpdate = true;

    const url = f.coverUrl;
    if (!url) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (disposed || seq !== coverLoadSeq) return;
      try {
        drawBlueprintCoverCanvas(coverCanvas, f.trackTitle, f.trackCreator, img);
        coverTex.needsUpdate = true;
      } catch {
        // Keep crisp Courier New Songwriter card on CORS taint
      }
    };
    img.onerror = () => {
      // Keep crisp Courier New Songwriter card silently
    };
    img.src = url;
  }

  return {
    group,
    radius: CREATE_RADIUS,

    update(dt: number, elapsed: number, weight: number, f: Frame): void {
      latestFrame = f;
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      const visible = weight > 0.004;
      group.visible = visible;
      if (!visible) return;

      syncCoverArt(f);

      const snapPose = dt === 0 || f.paused;
      const t = f.telemetry;
      const live = t.live;
      const effTime = f.reduced ? 0 : elapsed;
      const energy = (t.bands[0] + t.bands[1] + t.bands[2] + t.bands[3]) * 0.25;
      const vocRms = t.stems[2] * live;

      const focus = clamp(f.createFocus, 0, 3);
      const pulse = clamp(f.createPulse, 0, 1);

      // Fire crisp spark burst when user switches createFocus tab (Rule 04 focal shift)
      if (focus !== lastFocus) {
        lastFocus = focus;
        if (!f.reduced && weight > 0.35) {
          const sy = focus === 0 ? RIBBON_Y : focus === 2 ? 0.15 : focus === 3 ? 0.32 : 0.0;
          emitSparks(0, sy, focus === 3 ? -0.32 : 0.1, FOCUS_HEX[focus], 18, 1.05);
        }
      }

      // Smooth per-layer focal weights via critically damped settle()
      for (let k = 0; k < 4; k++) {
        const tgt = k === focus ? 1 : 0;
        focusWeights[k] = snapPose ? tgt : settle(focusWeights[k], tgt, 12, safeDt);
      }

      const tgtRgb = FOCUS_RGB[focus];
      if (snapPose) {
        accentR = tgtRgb[0];
        accentG = tgtRgb[1];
        accentB = tgtRgb[2];
      } else {
        accentR = settle(accentR, tgtRgb[0], 11, safeDt);
        accentG = settle(accentG, tgtRgb[1], 11, safeDt);
        accentB = settle(accentB, tgtRgb[2], 11, safeDt);
      }

      // Carried join: emerge smoothly out of Ch 1 spindle, hand off cleanly to Ch 3 Stems
      const enterW = smooth01(0.28, 0.94, f.scroll);
      const exitT = smooth01(1.22, 1.88, f.scroll);
      const rootScale = lerp(0.32, 1.0, enterW) * (1 - exitT * 0.22) * (0.45 + 0.55 * weight);
      group.scale.setScalar(rootScale);
      group.position.set(0, lerp(-0.22, 0.04, enterW) - exitT * 0.18, 0);

      // Gentle focus-driven architectural rotation
      const targetRotY =
        (focus === 1 ? 0.04 : focus === 2 ? -0.18 : focus === 3 ? 0.14 : -0.06) +
        (f.reduced ? 0 : Math.sin(effTime * 0.35) * 0.045);
      group.rotation.y = snapPose ? targetRotY : settle(group.rotation.y, targetRotY, 7, safeDt);

      // Smooth fade on standard materials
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

      // -----------------------------------------------------------------------
      // 1. Base Spark Ribbon (64-point live waveform + track peaks filament)
      // -----------------------------------------------------------------------
      const fw0 = focusWeights[0];
      sparkLayer.position.y = fw0 * 0.08;
      const waveBytes = t.wave;
      const peaks = f.peaks;
      for (let i = 0; i < PEAK_BARS; i++) {
        const u = i / (PEAK_BARS - 1);
        const x = (u - 0.5) * RIBBON_SPAN;
        const wSample = (waveBytes[i * 2] - 128) / 128;
        const pk = Number.isFinite(peaks[i]) ? clamp(peaks[i], 0, 1) : 0.14;
        const liveWave = live > 0.01 ? wSample * 0.24 * live : 0;
        const calmContour = Math.sin(u * Math.PI * 4 + effTime * 1.1) * 0.025 * (0.35 + fw0 * 0.65);
        const y = RIBBON_Y + 0.04 + pk * (0.14 + fw0 * 0.16) + liveWave + calmContour;
        const idx = i * 3;
        wavePositions[idx] = x;
        wavePositions[idx + 1] = y;
        wavePositions[idx + 2] = 0.24;

        waveEchoPositions[idx] = x;
        waveEchoPositions[idx + 1] = RIBBON_Y + 0.04 + pk * 0.1 - liveWave * 0.65;
        waveEchoPositions[idx + 2] = -0.24;
      }
      waveAttr.needsUpdate = true;
      waveEchoAttr.needsUpdate = true;

      const ribbonBoost = 0.65 + fw0 * 1.45 + energy * live * 0.95 + pulse * 0.65;
      waveMat.color.setRGB(0.05 * ribbonBoost, 1.95 * ribbonBoost, 0.52 * ribbonBoost);
      waveMat.opacity = clamp((0.45 + fw0 * 0.5) * weight, 0, 0.98);
      waveEchoMat.opacity = clamp((0.28 + fw0 * 0.42 + live * 0.22) * weight, 0, 0.85);
      conduitMat.color.setRGB(accentR, accentG, accentB);
      conduitMat.opacity = clamp((0.24 + fw0 * 0.52 + pulse * 0.25) * weight, 0, 0.9);

      // -----------------------------------------------------------------------
      // 2. 5 Architectural Song Section Blocks ([INTRO][VERSE][CHORUS][DROP][OUTRO])
      // -----------------------------------------------------------------------
      const fw1 = focusWeights[1];
      blocksLayer.position.y = fw1 * 0.11;
      blocksLayer.position.z = fw1 * 0.12;

      const playingSection =
        live > 0.01
          ? Math.min(SECTION_SPECS.length - 1, Math.floor(clamp(t.progress, 0, 0.999) * SECTION_SPECS.length))
          : -1;

      for (let i = 0; i < SECTION_SPECS.length; i++) {
        const s = SECTION_SPECS[i];
        const isStep = playingSection === i ? 1 : 0;
        const targetAct = clamp(isStep * 0.9 + fw1 * 0.65 + (focus === 0 ? 0.2 : 0), 0, 1);
        blockActive[i] = snapPose ? targetAct : settle(blockActive[i], targetAct, 14, safeDt);

        const targetScaleY =
          1.0 +
          blockActive[i] * 0.1 +
          (isStep ? t.bands[Math.min(3, i % 4)] * live * 0.22 : 0) +
          pulse * 0.06;
        blockHeightScale[i] = snapPose
          ? targetScaleY
          : settle(blockHeightScale[i], targetScaleY, 16, safeDt);

        const mesh = blockMeshes[i];
        const sy = blockHeightScale[i];
        mesh.scale.set(1, sy, 1 + fw1 * 0.08);
        mesh.position.set(
          s.x,
          RIBBON_Y + 0.28 + s.h * sy * 0.5 + (isStep ? 0.04 : 0),
          isStep ? 0.06 : 0,
        );

        const u = blockMats[i].uniforms;
        u.uTime.value = effTime;
        u.uActive.value = blockActive[i];
        u.uFocus.value = focus;
        u.uPulse.value = pulse;
        (u.uAccent.value as Vector3).set(accentR, accentG, accentB);
        u.uLive.value = live;
        u.uEnergy.value = energy;
        u.uAlpha.value = weight;
        blockMats[i].depthWrite = wantDepthWrite;
      }

      // -----------------------------------------------------------------------
      // 3. Voice Harmonic Halo (VOICES focus = 2)
      // -----------------------------------------------------------------------
      const fw2 = focusWeights[2];
      const haloScale = 0.92 + fw2 * 0.14 + vocRms * 0.1;
      voiceLayer.scale.setScalar(haloScale);
      voiceLayer.position.y = 0.06 + fw2 * 0.18;
      voiceLayer.rotation.x = lerp(0.46, 0.24, fw2);
      voiceLayer.rotation.z = lerp(-0.22, -0.08, fw2);
      if (!f.reduced) {
        voiceLayer.rotation.y = effTime * (0.2 + fw2 * 0.22 + vocRms * 0.45);
      }

      const vGain = 0.48 + fw2 * 1.65 + vocRms * 1.4 + pulse * 0.45;
      voiceTubeMat.color.setRGB(
        lerp(0.04, 1.45, fw2 * 0.55) * vGain,
        lerp(1.25, 0.45, fw2 * 0.55) * vGain,
        lerp(1.65, 1.15, fw2 * 0.55) * vGain,
      );
      voiceTubeMat.opacity = clamp((0.32 + fw2 * 0.62 + vocRms * 0.3) * weight, 0, 0.96);
      voiceRefMat.opacity = clamp((0.2 + fw2 * 0.65 + vocRms * 0.25) * weight, 0, 0.92);

      // -----------------------------------------------------------------------
      // 4. Live Cover Art Frame & Master Render Plate (RENDER focus = 3)
      // -----------------------------------------------------------------------
      const fw3 = focusWeights[3];
      renderLayer.position.set(
        lerp(0.0, 0.06, fw3),
        lerp(0.24, 0.36, fw3) + (f.reduced ? 0 : Math.sin(effTime * 1.1) * 0.025),
        lerp(-0.62, -0.26, fw3),
      );
      renderLayer.scale.setScalar(lerp(0.92, 1.12, fw3));
      renderLayer.rotation.y = lerp(-0.1, 0.04, fw3) + f.pointerX * 0.08;
      renderLayer.rotation.x = -0.04 - f.pointerY * 0.06;

      const rRimGain = 0.35 + fw3 * 1.75 + energy * live * 0.65 + pulse * 0.6;
      frameRimMat.color.setRGB(1.45 * rRimGain, 0.98 * rRimGain, 0.08 * rRimGain);
      frameRimMat.opacity = clamp((0.18 + fw3 * 0.72) * weight, 0, 0.95);
    },

    onClick(raycaster: Raycaster): boolean {
      if (!group.visible) return false;
      tmpHits.length = 0;
      raycaster.intersectObjects(blockHitTargets, false, tmpHits);
      if (tmpHits.length === 0) return false;

      const idx = tmpHits[0].object.userData.sectionIndex;
      if (typeof idx !== 'number' || idx < 0 || idx >= SECTION_SPECS.length) return false;

      const spec = SECTION_SPECS[idx];
      cb.onSeek(spec.seekRatio, true);
      if (!latestFrame?.reduced) {
        blockMeshes[idx].getWorldPosition(tmpWorld);
        emitSparks(tmpWorld.x, tmpWorld.y + 0.15, tmpWorld.z + 0.12, 0x00ccff, 16, 0.9);
      }
      return true;
    },

    dispose(): void {
      disposed = true;
      coverLoadSeq++;
      baseRailGeo.dispose();
      baseRailMat.dispose();
      waveGeo.dispose();
      waveMat.dispose();
      waveEchoGeo.dispose();
      waveEchoMat.dispose();
      conduitGeo.dispose();
      conduitMat.dispose();
      for (let i = 0; i < blockGeos.length; i++) {
        blockGeos[i].dispose();
        blockMats[i].dispose();
      }
      voiceTubeGeo.dispose();
      voiceTubeMat.dispose();
      voiceRefGeo.dispose();
      voiceRefMat.dispose();
      frameBackGeo.dispose();
      frameBackMat.dispose();
      coverPlaneGeo.dispose();
      coverTex.dispose();
      coverPlaneMat.dispose();
      frameRimGeo.dispose();
      frameRimMat.dispose();
    },
  };
}
