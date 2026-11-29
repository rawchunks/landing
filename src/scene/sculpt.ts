import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  GLSL3,
  Group,
  HalfFloatType,
  InstancedMesh,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Raycaster,
  RedFormat,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
  type Intersection,
} from 'three';
import { PEAK_BARS } from '../lib/audio';
import {
  emitSparks,
  settle,
  type ChapterMesh,
  type Frame,
  type StageCallbacks,
} from './bridge';
import {
  BAR_FRAG,
  BAR_VERT,
  BENCH_FRAG,
  BENCH_VERT,
  CAUSTIC_FRAG,
  CAUSTIC_VERT,
} from './shaders';

const SCULPT_RADIUS = 2.45;
const SPAN_WIDTH = 4.24;
const HALF_SPAN = SPAN_WIDTH * 0.5;
const BENCH_Y = -0.54;
const CAUSTIC_SIZE = 256;
const PAD_CENTERS = [0.14, 0.38, 0.62, 0.86] as const;
const PAD_COLORS = [0x00ff41, 0x00ccff, 0xffaa00, 0xff00a0] as const;

// 6 EDIT surgical tool focus spans [lo, hi] across the 64-bar optical bench
const EDIT_SPANS: readonly (readonly [number, number])[] = [
  [0.24, 0.44], // 0: Rework (regenerate selected bars)
  [0.12, 0.88], // 1: Layer & Accompany (full-band span)
  [0.68, 0.98], // 2: Extend & Restyle (tail continuation)
  [0.36, 0.64], // 3: Wave Sculpt (center peaks/curves)
  [0.08, 0.34], // 4: Synced Lyrics (vocal phrase range)
  [0.48, 0.78], // 5: Takes & Commits (A/B take slice)
] as const;

// Zero-GC scratch temps
const dummy = new Object3D();
const tmpColor = new Color();
const savedClearColor = new Color();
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

export function createSculpt(cb: StageCallbacks, renderer: WebGLRenderer): ChapterMesh {
  const isCoarse =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
  const causticGrid = isCoarse ? 64 : 128;

  const group = new Group();
  group.name = 'chapter-sculpt';
  group.visible = false;

  // 1. Offscreen 256x256 RGBA16F GPU Caustics Render Target & GL_POINTS Splat Pass
  const causticRT = new WebGLRenderTarget(CAUSTIC_SIZE, CAUSTIC_SIZE, {
    type: HalfFloatType,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  });
  causticRT.texture.generateMipmaps = false;

  const peaksBytes = new Uint8Array(PEAK_BARS);
  peaksBytes.fill(64);
  const peaksTex = new DataTexture(peaksBytes, PEAK_BARS, 1, RedFormat, UnsignedByteType);
  peaksTex.minFilter = LinearFilter;
  peaksTex.magFilter = LinearFilter;
  peaksTex.wrapS = ClampToEdgeWrapping;
  peaksTex.wrapT = ClampToEdgeWrapping;
  peaksTex.generateMipmaps = false;
  peaksTex.needsUpdate = true;

  const causticGeo = new BufferGeometry();
  causticGeo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(causticGrid * causticGrid * 3), 3),
  );
  const causticMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: CAUSTIC_VERT,
    fragmentShader: CAUSTIC_FRAG,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    uniforms: {
      uGrid: { value: causticGrid },
      uMapSize: { value: CAUSTIC_SIZE },
      uPeaksTex: { value: peaksTex },
      uPlayhead: { value: 0 },
      uSubKick: { value: 0 },
      uCentroid: { value: 0 },
      uLive: { value: 0 },
      uPadPulse: { value: new Vector4(0, 0, 0, 0) },
      uTime: { value: 0 },
    },
  });
  const causticPoints = new Points(causticGeo, causticMat);
  causticPoints.frustumCulled = false;

  const causticScene = new Scene();
  causticScene.add(causticPoints);
  const causticCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // 2. 64 Instanced Fluted Dichroic Waveform Monoliths (1 draw call)
  const barGeo = new CylinderGeometry(0.032, 0.035, 1.0, isCoarse ? 20 : 30, 1);
  const barMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: BAR_VERT,
    fragmentShader: BAR_FRAG,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uPlayhead: { value: 0 },
      uLoopStart: { value: 0 },
      uLoopEnd: { value: 1 },
      uLoopActive: { value: 0 },
      uSubKick: { value: 0 },
      uCentroid: { value: 0 },
      uLive: { value: 0 },
      uCutoff: { value: 1 },
      uDrive: { value: 0 },
      uHoverBar: { value: -1 },
      uPadPulse: { value: new Vector4(0, 0, 0, 0) },
      uAlpha: { value: 1 },
    },
  });

  const barsInst = new InstancedMesh(barGeo, barMat, PEAK_BARS);
  barsInst.instanceMatrix.setUsage(DynamicDrawUsage);
  barsInst.frustumCulled = false;

  tmpColor.setRGB(0.84, 0.92, 0.98);
  for (let i = 0; i < PEAK_BARS; i++) {
    const ratio = i / (PEAK_BARS - 1);
    dummy.position.set(-HALF_SPAN + ratio * SPAN_WIDTH, BENCH_Y + 0.06, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 0.12, 1);
    dummy.updateMatrix();
    barsInst.setMatrixAt(i, dummy.matrix);
    barsInst.setColorAt(i, tmpColor);
  }
  barsInst.instanceMatrix.needsUpdate = true;
  if (barsInst.instanceColor) barsInst.instanceColor.needsUpdate = true;
  group.add(barsInst);

  // 3. Deep Brushed Obsidian Optical Bench receiving dynamic RGB GPU Floor Caustics
  const benchGroup = new Group();
  benchGroup.position.set(0, BENCH_Y - 0.055, 0);
  group.add(benchGroup);

  const benchSlabGeo = new BoxGeometry(4.76, 0.095, 1.56);
  const benchSlabMat = new MeshStandardMaterial({
    color: new Color('#080a0e'),
    metalness: 0.84,
    roughness: 0.34,
    envMapIntensity: 1.2,
    transparent: true,
    opacity: 1,
  });
  const benchSlab = new Mesh(benchSlabGeo, benchSlabMat);
  benchGroup.add(benchSlab);

  const benchTopGeo = new PlaneGeometry(4.72, 1.52, 1, 1);
  benchTopGeo.rotateX(-Math.PI * 0.5);
  const benchTopMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: BENCH_VERT,
    fragmentShader: BENCH_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uCausticTex: { value: causticRT.texture },
      uTime: { value: 0 },
      uPlayhead: { value: 0 },
      uLoopStart: { value: 0 },
      uLoopEnd: { value: 1 },
      uLoopActive: { value: 0 },
      uSubKick: { value: 0 },
      uTransient: { value: 0 },
      uLive: { value: 0 },
      uDrive: { value: 0 },
      uHoverRatio: { value: -1 },
      uPadPulse: { value: new Vector4(0, 0, 0, 0) },
      uAlpha: { value: 1 },
    },
  });
  const benchTop = new Mesh(benchTopGeo, benchTopMat);
  benchTop.position.set(0, 0.052, 0);
  benchGroup.add(benchTop);

  // 4. HDR Acid-Green Laser Playhead & Emitter Sled
  const playheadGroup = new Group();
  playheadGroup.position.set(-HALF_SPAN, BENCH_Y + 0.78, 0);
  group.add(playheadGroup);

  const laserBladeGeo = new BoxGeometry(0.015, 1.56, 0.28);
  const laserMat = new MeshBasicMaterial({
    color: new Color(0.14, 3.2, 0.82),
    toneMapped: false,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const laserBlade = new Mesh(laserBladeGeo, laserMat);
  playheadGroup.add(laserBlade);

  const sledGeo = new BoxGeometry(0.08, 0.036, 0.44);
  const sledMat = new MeshStandardMaterial({
    color: new Color('#192028'),
    metalness: 0.9,
    roughness: 0.22,
    transparent: true,
    opacity: 1,
  });
  const sledMesh = new Mesh(sledGeo, sledMat);
  sledMesh.position.set(0, -0.77, 0);
  playheadGroup.add(sledMesh);

  // 5. VFD Cyan Loop Calipers (framing active loop OR gently previewing inspected EDIT range)
  const caliperGeo = new BoxGeometry(0.022, 1.42, 0.28);
  const caliperMat = new MeshBasicMaterial({
    color: new Color(0.08, 2.25, 2.95),
    toneMapped: false,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const loopLeft = new Mesh(caliperGeo, caliperMat);
  loopLeft.visible = false;
  group.add(loopLeft);

  const loopRight = new Mesh(caliperGeo, caliperMat);
  loopRight.visible = false;
  group.add(loopRight);

  // Invisible hit plane spanning all 64 bars for direct 3D hover & loop drag
  const hitPlaneGeo = new PlaneGeometry(SPAN_WIDTH + 0.16, 1.75);
  const hitMat = new MeshBasicMaterial({ visible: false, side: DoubleSide });
  const hitPlane = new Mesh(hitPlaneGeo, hitMat);
  hitPlane.position.set(0, BENCH_Y + 0.72, 0);
  group.add(hitPlane);

  const hitTargets: Object3D[] = [hitPlane, benchTop];

  // Runtime state (zero per-frame heap allocations)
  const smoothPeaks = new Float32Array(PEAK_BARS);
  const prevPadPulse = new Float32Array(4);
  let lastEditFocus = 0;
  let editFocusPulse = 0;
  let editLoSmooth = EDIT_SPANS[0][0];
  let editHiSmooth = EDIT_SPANS[0][1];

  let hoverBar = -1;
  let hoverRatio = -1;
  let pointerArmed = false;
  let draggingLoop = false;
  let justDraggedLoop = false;
  let startNdcX = 0;
  let startNdcY = 0;
  let loopAnchorRatio = 0;
  let latestFrame: Frame | null = null;

  function ratioFromWorldPoint(worldPt: Vector3): number {
    tmpLocalHit.copy(worldPt);
    group.worldToLocal(tmpLocalHit);
    return clamp((tmpLocalHit.x + HALF_SPAN) / SPAN_WIDTH, 0, 1);
  }

  return {
    group,
    radius: SCULPT_RADIUS,

    update(dt: number, elapsed: number, weight: number, f: Frame): void {
      latestFrame = f;
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      const visible = weight > 0.004;
      group.visible = visible;
      if (!visible) return;

      const snapPose = dt === 0 || f.paused;
      const t = f.telemetry;
      const live = t.live;
      const effTime = f.reduced ? 0 : elapsed;
      const playhead = clamp(t.progress, 0, 1);

      // Track EDIT tool inspection highlight (0..5) -> pulse caliper range & subtle bench spark
      const editIdx = clamp(Math.round(f.editFocus), 0, EDIT_SPANS.length - 1);
      if (editIdx !== lastEditFocus) {
        lastEditFocus = editIdx;
        editFocusPulse = 1;
        if (!f.reduced && weight > 0.35 && f.studioTab === 'edit') {
          const span = EDIT_SPANS[editIdx];
          const midX = -HALF_SPAN + (span[0] + span[1]) * 0.5 * SPAN_WIDTH;
          emitSparks(midX, BENCH_Y + 0.52, 0.06, 0x00ccff, 12, 0.8);
        }
      }
      if (editFocusPulse > 0.001) {
        editFocusPulse *= Math.exp(-5.0 * safeDt);
        if (editFocusPulse < 0.002) editFocusPulse = 0;
      }

      const tgtSpan = EDIT_SPANS[editIdx];
      editLoSmooth = snapPose ? tgtSpan[0] : settle(editLoSmooth, tgtSpan[0], 14, safeDt);
      editHiSmooth = snapPose ? tgtSpan[1] : settle(editHiSmooth, tgtSpan[1], 14, safeDt);

      // Track fresh drum/synth pad hits -> emit caustic shock sparks (stage.ts owns decay)
      const pp = f.padPulse;
      for (let k = 0; k < 4; k++) {
        if (pp[k] > 0.72 && prevPadPulse[k] <= 0.5 && !f.reduced && weight > 0.35) {
          const sx = -HALF_SPAN + PAD_CENTERS[k] * SPAN_WIDTH;
          emitSparks(sx, BENCH_Y + 0.45, 0.05, PAD_COLORS[k], 16, 0.95);
        }
        prevPadPulse[k] = pp[k];
      }

      // Carried join: enter from Ch 3 Stems (2.30 -> 2.94) and hand off cleanly into Ch 5 Direct (3.12 -> 3.88)
      const enterW = smooth01(2.3, 2.94, f.scroll);
      const exitT = smooth01(3.12, 3.88, f.scroll);
      const exitW = 1 - exitT;
      const benchW = enterW * (1 - smooth01(3.14, 3.68, f.scroll)) * weight;

      group.position.set(0, -exitT * 0.24, -exitT * 0.22);

      // Update optical bench plate
      benchGroup.visible = benchW > 0.008;
      benchGroup.position.y = BENCH_Y - 0.055 - (1 - benchW) * 0.42;
      benchGroup.scale.set(1, Math.max(0.01, benchW), 1);
      benchSlabMat.opacity = benchW;
      benchSlabMat.depthWrite = benchW > 0.6;

      // Update 64 fluted dichroic bars (1 draw call!)
      const peaks = f.peaks;
      const headBar = playhead * (PEAK_BARS - 1);
      const smoothRate = 1 - Math.exp(-16 * safeDt);
      const energy = (t.bands[0] + t.bands[1] + t.bands[2] + t.bands[3]) * 0.25;
      const drive = clamp(f.drive, 0, 1);
      const loopOn = f.loopActive;
      const loopLo = Math.min(f.loopStart, f.loopEnd);
      const loopHi = Math.max(f.loopStart, f.loopEnd);
      const showEditFocus = !loopOn && f.studioTab === 'edit';

      for (let i = 0; i < PEAK_BARS; i++) {
        const ratio = i / (PEAK_BARS - 1);
        const targetPeak = Number.isFinite(peaks[i]) ? clamp(peaks[i], 0, 1) : 0.14;
        smoothPeaks[i] = snapPose
          ? targetPeak
          : smoothPeaks[i] + (targetPeak - smoothPeaks[i]) * smoothRate;

        // Upload live smoothed peak into 64x1 caustic photon texture
        peaksBytes[i] = Math.round(clamp(smoothPeaks[i], 0, 1) * 255);

        const inLoop = !loopOn || (ratio >= loopLo - 0.003 && ratio <= loopHi + 0.003);
        const inEditFocus =
          showEditFocus && ratio >= editLoSmooth - 0.004 && ratio <= editHiSmooth + 0.004;
        const distHead = Math.abs(i - headBar);
        const headProx = Math.max(0, 1 - distHead / 2.4);
        const isHov = hoverBar === i && exitT < 0.2;

        // Real playhead energy lift (strictly 0 when paused/silent)
        const liveLift =
          live > 0.01 ? headProx * (0.28 * energy + 0.24 * t.transient) * live : 0;

        // 4-pad shockwave ripples propagating across neighboring bars
        let padWave = 0;
        for (let k = 0; k < 4; k++) {
          if (pp[k] > 0.01) {
            const dPad = Math.abs(ratio - PAD_CENTERS[k]);
            const ringFront = (1 - pp[k]) * 0.34;
            padWave += Math.exp(-Math.pow((dPad - ringFront) / 0.07, 2)) * pp[k] * 0.44;
          }
        }

        const driveJitter =
          drive > 0.02 && !f.reduced && live > 0.01
            ? Math.sin(effTime * 26 + i * 2.13) * 0.05 * drive * (0.3 + energy) * live
            : 0;

        const editLift = inEditFocus ? 0.08 + editFocusPulse * 0.16 : 0;
        const loopScale = inLoop ? 1.0 : 0.26;
        const baseH =
          (0.1 + smoothPeaks[i] * 1.28 + liveLift + padWave + driveJitter + editLift) * loopScale;
        const h = Math.max(0.05, baseH) * enterW * (0.28 + 0.72 * exitW);

        const linX = -HALF_SPAN + ratio * SPAN_WIDTH;
        const linY = BENCH_Y + h * 0.5;
        const linZ = isHov ? 0.06 : inEditFocus ? 0.025 : 0;

        dummy.position.set(linX, linY, linZ);
        dummy.rotation.set(0, 0, 0);
        const scaleXZ = 0.45 + 0.55 * exitW;
        dummy.scale.set(scaleXZ, h, scaleXZ);
        dummy.updateMatrix();
        barsInst.setMatrixAt(i, dummy.matrix);

        // Per-instance tint modulating BAR_FRAG airyDichroic (crisp highlight on inspected EDIT range)
        let r = 0.76 + smoothPeaks[i] * 0.26;
        let g = 0.82 + smoothPeaks[i] * 0.28;
        let b = 0.9 + smoothPeaks[i] * 0.22;
        if (inEditFocus) {
          const boost = 0.35 + editFocusPulse * 0.55;
          r = lerp(r, 0.35, boost * 0.5);
          g = lerp(g, 1.45, boost);
          b = lerp(b, 1.65, boost);
        }
        tmpColor.setRGB(r, g, b);
        barsInst.setColorAt(i, tmpColor);
      }

      barsInst.instanceMatrix.needsUpdate = true;
      if (barsInst.instanceColor) barsInst.instanceColor.needsUpdate = true;
      peaksTex.needsUpdate = true;

      // Update BAR shader uniforms (matches updated shaders.ts cleanly)
      const bu = barMat.uniforms;
      bu.uTime.value = effTime;
      bu.uPlayhead.value = playhead;
      bu.uLoopStart.value = loopLo;
      bu.uLoopEnd.value = loopHi;
      bu.uLoopActive.value = loopOn ? 1 : 0;
      bu.uSubKick.value = t.subKick;
      bu.uCentroid.value = t.centroid;
      bu.uLive.value = live;
      bu.uCutoff.value = clamp(f.cutoff, 0, 1);
      bu.uDrive.value = drive;
      bu.uHoverBar.value = exitT < 0.2 ? hoverBar : -1;
      (bu.uPadPulse.value as Vector4).set(pp[0], pp[1], pp[2], pp[3]);
      bu.uAlpha.value = weight * exitW;
      barMat.depthWrite = weight * exitW > 0.55;

      // Update BENCH shader uniforms
      const btu = benchTopMat.uniforms;
      btu.uTime.value = effTime;
      btu.uPlayhead.value = playhead;
      btu.uLoopStart.value = loopOn ? loopLo : editLoSmooth;
      btu.uLoopEnd.value = loopOn ? loopHi : editHiSmooth;
      btu.uLoopActive.value = loopOn ? 1 : showEditFocus ? 0.55 + editFocusPulse * 0.45 : 0;
      btu.uSubKick.value = t.subKick;
      btu.uTransient.value = Math.max(t.transient, editFocusPulse * 0.65);
      btu.uLive.value = live;
      btu.uDrive.value = drive;
      btu.uHoverRatio.value = exitT < 0.2 ? hoverRatio : -1;
      (btu.uPadPulse.value as Vector4).set(pp[0], pp[1], pp[2], pp[3]);
      btu.uAlpha.value = benchW;

      // Render dynamic RGB GPU floor caustics into 256x256 RGBA16F RT (skipped when weight <= 0.01)
      if (weight > 0.01 && benchW > 0.02) {
        const cu = causticMat.uniforms;
        cu.uPlayhead.value = playhead;
        cu.uSubKick.value = t.subKick;
        cu.uCentroid.value = t.centroid;
        cu.uLive.value = live;
        (cu.uPadPulse.value as Vector4).set(pp[0], pp[1], pp[2], pp[3]);
        cu.uTime.value = effTime;

        const prevTarget = renderer.getRenderTarget();
        const prevAutoClear = renderer.autoClear;
        const prevClearAlpha = renderer.getClearAlpha();
        renderer.getClearColor(savedClearColor);

        renderer.setRenderTarget(causticRT);
        renderer.autoClear = true;
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(causticScene, causticCam);

        renderer.setRenderTarget(prevTarget);
        renderer.setClearColor(savedClearColor, prevClearAlpha);
        renderer.autoClear = prevAutoClear;
      }

      // Update HDR acid-green playhead laser & sled
      const headX = -HALF_SPAN + playhead * SPAN_WIDTH;
      playheadGroup.visible = benchW > 0.04;
      playheadGroup.position.set(headX, BENCH_Y + 0.78, 0);
      playheadGroup.scale.set(1, Math.max(0.01, benchW), 1);
      const laserGain = live > 0.01 ? 1.0 + energy * 0.65 + drive * 0.55 : 0.45;
      laserMat.color.setRGB(
        lerp(0.12, 1.9, drive * 0.5) * laserGain,
        lerp(3.1, 0.9, drive * 0.5) * laserGain,
        lerp(0.82, 1.35, drive * 0.5) * laserGain,
      );
      laserMat.opacity = clamp(benchW * 0.9, 0, 0.95);
      sledMat.opacity = benchW;

      // VFD Cyan calipers: full brightness on active real loop, subtle guide markers on EDIT focus
      const showCalipers = (loopOn || showEditFocus) && benchW > 0.1;
      loopLeft.visible = showCalipers;
      loopRight.visible = showCalipers;
      if (showCalipers) {
        const lo = loopOn ? loopLo : editLoSmooth;
        const hi = loopOn ? loopHi : editHiSmooth;
        loopLeft.position.set(-HALF_SPAN + lo * SPAN_WIDTH, BENCH_Y + 0.71, 0);
        loopRight.position.set(-HALF_SPAN + hi * SPAN_WIDTH, BENCH_Y + 0.71, 0);
        const calGain = loopOn ? 1.0 : 0.36 + editFocusPulse * 0.55;
        caliperMat.color.setRGB(0.08 * calGain, 2.25 * calGain, 2.95 * calGain);
        caliperMat.opacity = clamp(benchW * (loopOn ? 0.9 : 0.42 + editFocusPulse * 0.4), 0, 0.95);
      }
    },

    onPointerDown(raycaster: Raycaster, ndcX: number, ndcY: number): boolean {
      if (!group.visible) return false;
      tmpHits.length = 0;
      raycaster.intersectObjects(hitTargets, false, tmpHits);
      if (tmpHits.length === 0) return false;

      pointerArmed = true;
      draggingLoop = false;
      justDraggedLoop = false;
      startNdcX = ndcX;
      startNdcY = ndcY;
      loopAnchorRatio = ratioFromWorldPoint(tmpHits[0].point);
      hoverRatio = loopAnchorRatio;
      hoverBar = Math.min(PEAK_BARS - 1, Math.floor(loopAnchorRatio * PEAK_BARS));
      return true;
    },

    onPointerMove(raycaster: Raycaster, ndcX: number, ndcY: number): void {
      if (!group.visible) return;
      tmpHits.length = 0;
      raycaster.intersectObjects(hitTargets, false, tmpHits);

      if (tmpHits.length > 0) {
        const ratio = ratioFromWorldPoint(tmpHits[0].point);
        hoverRatio = ratio;
        hoverBar = Math.min(PEAK_BARS - 1, Math.floor(ratio * PEAK_BARS));
      } else if (!draggingLoop) {
        hoverRatio = -1;
        hoverBar = -1;
      }

      if (!pointerArmed) return;

      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
      const dxPx = (ndcX - startNdcX) * vw * 0.5;
      const dyPx = (ndcY - startNdcY) * vh * 0.5;

      if (!draggingLoop) {
        if (Math.abs(dyPx) > 12 && Math.abs(dyPx) > Math.abs(dxPx)) {
          pointerArmed = false;
          return;
        }
        if (Math.abs(dxPx) > 10 && Math.abs(dxPx) > Math.abs(dyPx) * 1.25) {
          draggingLoop = true;
        } else {
          return;
        }
      }

      if (tmpHits.length > 0) {
        const curRatio = ratioFromWorldPoint(tmpHits[0].point);
        const lo = Math.min(loopAnchorRatio, curRatio);
        const hi = Math.max(loopAnchorRatio, curRatio);
        if (hi - lo >= 0.04) {
          cb.onSetLoop(lo, hi);
        }
      }
    },

    onPointerUp(): void {
      if (draggingLoop) {
        justDraggedLoop = true;
      }
      pointerArmed = false;
      draggingLoop = false;
    },

    onClick(raycaster: Raycaster): boolean {
      if (justDraggedLoop) {
        justDraggedLoop = false;
        return true;
      }
      if (!group.visible) return false;
      tmpHits.length = 0;
      raycaster.intersectObjects(hitTargets, false, tmpHits);
      if (tmpHits.length === 0) return false;

      const ratio = ratioFromWorldPoint(tmpHits[0].point);
      cb.onSeek(ratio, true);
      if (!latestFrame?.reduced) {
        emitSparks(tmpHits[0].point.x, tmpHits[0].point.y + 0.1, tmpHits[0].point.z, 0x00ccff, 14, 0.8);
      }
      return true;
    },

    dispose(): void {
      causticRT.dispose();
      peaksTex.dispose();
      causticGeo.dispose();
      causticMat.dispose();
      barGeo.dispose();
      barMat.dispose();
      benchSlabGeo.dispose();
      benchSlabMat.dispose();
      benchTopGeo.dispose();
      benchTopMat.dispose();
      laserBladeGeo.dispose();
      laserMat.dispose();
      sledGeo.dispose();
      sledMat.dispose();
      caliperGeo.dispose();
      caliperMat.dispose();
      hitPlaneGeo.dispose();
      hitMat.dispose();
    },
  };
}
