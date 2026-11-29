import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  GLSL3,
  Group,
  InstancedMesh,
  LatheGeometry,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Raycaster,
  RGBAFormat,
  RingGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  TorusGeometry,
  UnsignedByteType,
  Vector2,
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
import { OWN_FRAG, OWN_VERT, SLEEVE_FRAG, SLEEVE_VERT } from './shaders';

// Strictly respected by camera.ts analytical minZ to guarantee zero nav/rail/footer overlap
const OWN_RADIUS = 2.3;
const SLEEVE_NX = 6;
const SLEEVE_NZ = 6;
const OWN_RING_INNER = 1.52;
const OWN_RING_OUTER = 1.84;
const OWN_RIM_RADIUS = 1.92;

// Zero-GC scratch temps
const dummy = new Object3D();
const tmpColor = new Color();
const tmpSeamWorld = new Vector3();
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

function createMasterBodyGeometry(segs: number): LatheGeometry {
  // Upright chamfered heavy obsidian Master Disc (axis along Y, rotated onto +Z)
  const pts = [
    new Vector2(0.155, -0.046),
    new Vector2(1.01, -0.046),
    new Vector2(1.07, -0.02),
    new Vector2(1.07, 0.02),
    new Vector2(1.01, 0.046),
    new Vector2(0.44, 0.046),
    new Vector2(0.41, 0.035),
    new Vector2(0.155, 0.035),
  ];
  const geo = new LatheGeometry(pts, segs);
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createInnerCollarGeometry(segs: number): LatheGeometry {
  const pts = [
    new Vector2(0.15, -0.054),
    new Vector2(0.425, -0.054),
    new Vector2(0.445, -0.036),
    new Vector2(0.445, 0.042),
    new Vector2(0.418, 0.056),
    new Vector2(0.188, 0.056),
    new Vector2(0.15, 0.04),
  ];
  const geo = new LatheGeometry(pts, segs);
  geo.rotateX(Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function drawMasterLabelCanvas(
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
  ctx.fillStyle = '#07090c';
  ctx.fillRect(0, 0, size, size);

  if (coverImg && coverImg.naturalWidth > 0 && coverImg.naturalHeight > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 242, 0, Math.PI * 2);
    ctx.clip();

    const iw = coverImg.naturalWidth;
    const ih = coverImg.naturalHeight;
    const minSide = Math.min(iw, ih);
    const sx = (iw - minSide) * 0.5;
    const sy = (ih - minSide) * 0.5;
    ctx.drawImage(coverImg, sx, sy, minSide, minSide, 14, 14, size - 28, size - 28);

    const vignette = ctx.createRadialGradient(cx, cy, 38, cx, cy, 244);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
    vignette.addColorStop(0.74, 'rgba(0, 0, 0, 0.08)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.52)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  } else {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 2;
    for (let r = 88; r <= 232; r += 28) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const cleanTitle = (title || 'MASTER').toUpperCase().slice(0, 16);
    const cleanCreator = (creator || '80 / 20 SPLIT').toUpperCase().slice(0, 18);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = '#ffffff';
    ctx.font = "700 30px 'Courier New', Courier, monospace";
    ctx.fillText(cleanTitle, cx, cy - 108, 324);

    ctx.fillStyle = '#00ff41';
    ctx.font = "700 22px 'Courier New', Courier, monospace";
    ctx.fillText(cleanCreator, cx, cy + 112, 324);

    ctx.fillStyle = 'rgba(255, 0, 160, 0.78)';
    ctx.font = "700 18px 'Courier New', Courier, monospace";
    ctx.fillText('80/20', cx - 122, cy);
    ctx.fillStyle = 'rgba(0, 204, 255, 0.78)';
    ctx.fillText('MASTER', cx + 122, cy);
  }

  // Outer precision Acid Green + Magenta 80/20 hairline registration ring
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#00ff41';
  ctx.beginPath();
  ctx.arc(cx, cy, 240, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * 0.79);
  ctx.stroke();

  ctx.strokeStyle = '#ff00a0';
  ctx.beginPath();
  ctx.arc(cx, cy, 240, -Math.PI * 0.5 + Math.PI * 2 * 0.81, Math.PI * 1.49);
  ctx.stroke();

  // Inner dark spindle bore
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.arc(cx, cy, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 204, 255, 0.75)';
  ctx.lineWidth = 3;
  ctx.stroke();
}

export function createOwn(cb: StageCallbacks): ChapterMesh {
  const isCoarse =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
  const segs = isCoarse ? 64 : 96;

  const group = new Group();
  group.name = 'chapter-own';
  group.visible = false;

  // Safe 1x1 dummy cover texture so WebGL2 never sees a null sampler2D
  const fallbackCoverTex = new DataTexture(
    new Uint8Array([12, 15, 18, 255]),
    1,
    1,
    RGBAFormat,
    UnsignedByteType,
  );
  fallbackCoverTex.minFilter = LinearFilter;
  fallbackCoverTex.magFilter = LinearFilter;
  fallbackCoverTex.wrapS = ClampToEdgeWrapping;
  fallbackCoverTex.wrapT = ClampToEdgeWrapping;
  fallbackCoverTex.needsUpdate = true;

  const texLoader = new TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  // 1. Rigid-Foldable Closed-Form 1-DOF Miura-Ori Origami Sleeve (72 tris, 0 KB VAT!)
  const sleeveGeo = new PlaneGeometry(1, 1, SLEEVE_NX, SLEEVE_NZ);
  const sleeveMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: SLEEVE_VERT,
    fragmentShader: SLEEVE_FRAG,
    side: DoubleSide,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uOpen: { value: 0.08 },
      uBass: { value: 0 },
      uLive: { value: 0 },
      uGrid: { value: new Vector2(SLEEVE_NX, SLEEVE_NZ) },
      uFacet: { value: new Vector2(0.41, 0.41) },
      uCoverTex: { value: fallbackCoverTex },
      uHasCover: { value: 0 },
      uTilt: { value: new Vector2(0, 0) },
      uAlpha: { value: 1 },
    },
  });
  const sleeveMesh = new Mesh(sleeveGeo, sleeveMat);
  sleeveMesh.position.set(-0.18, 0, -0.34);
  group.add(sleeveMesh);

  // 2. Upright Cathedral Master Disc Assembly
  const discAssembly = new Group();
  group.add(discAssembly);

  const spinGroup = new Group();
  discAssembly.add(spinGroup);

  const bodyGeo = createMasterBodyGeometry(segs);
  const bodyMat = new MeshPhysicalMaterial({
    color: new Color('#080a0f'),
    metalness: 0.88,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    iridescence: 0.52,
    iridescenceIOR: 1.42,
    envMapIntensity: 1.55,
  });
  const bodyMesh = new Mesh(bodyGeo, bodyMat);
  spinGroup.add(bodyMesh);

  const collarGeo = createInnerCollarGeometry(isCoarse ? 48 : 64);
  const collarMat = new MeshStandardMaterial({
    color: new Color('#b8c6c2'),
    metalness: 0.96,
    roughness: 0.16,
    envMapIntensity: 1.65,
  });
  const collarMesh = new Mesh(collarGeo, collarMat);
  spinGroup.add(collarMesh);

  // Live tilt-reactive cover-art center disc (Courier New fallback + CORS cover crop)
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 512;
  labelCanvas.height = 512;
  drawMasterLabelCanvas(labelCanvas, '', '', null);
  const labelTex = new CanvasTexture(labelCanvas);
  labelTex.colorSpace = SRGBColorSpace;
  labelTex.anisotropy = 4;

  const labelGeo = new CircleGeometry(0.405, 48);
  const labelMat = new MeshPhysicalMaterial({
    map: labelTex,
    metalness: 0.14,
    roughness: 0.28,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
    iridescence: 0.42,
    iridescenceIOR: 1.38,
    envMapIntensity: 1.2,
  });
  const labelMesh = new Mesh(labelGeo, labelMat);
  labelMesh.position.set(0, 0, 0.058);
  spinGroup.add(labelMesh);

  // 64 Radially Engraved Peak Ticks (InstancedMesh, 1 draw call)
  const tickGeo = new BoxGeometry(0.017, 0.22, 0.014);
  const tickMat = new MeshStandardMaterial({
    color: new Color('#ffffff'),
    metalness: 0.9,
    roughness: 0.2,
    envMapIntensity: 1.5,
  });
  const ticksInst = new InstancedMesh(tickGeo, tickMat, PEAK_BARS);
  ticksInst.instanceMatrix.setUsage(DynamicDrawUsage);
  ticksInst.frustumCulled = false;

  tmpColor.setRGB(0.56, 0.68, 0.65);
  for (let i = 0; i < PEAK_BARS; i++) {
    const a = (i / PEAK_BARS) * Math.PI * 2;
    const r = 0.72;
    dummy.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.052);
    dummy.rotation.set(0, 0, a - Math.PI * 0.5);
    dummy.scale.set(1, 0.32, 1);
    dummy.updateMatrix();
    ticksInst.setMatrixAt(i, dummy.matrix);
    ticksInst.setColorAt(i, tmpColor);
  }
  ticksInst.instanceMatrix.needsUpdate = true;
  if (ticksInst.instanceColor) ticksInst.instanceColor.needsUpdate = true;
  spinGroup.add(ticksInst);

  // Subtle HDR inner collar hairline ring
  const innerRingGeo = new TorusGeometry(0.49, 0.006, 8, 64);
  const innerRingMat = new MeshBasicMaterial({
    color: new Color(0.04, 1.05, 1.35),
    toneMapped: false,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const innerRing = new Mesh(innerRingGeo, innerRingMat);
  innerRing.position.set(0, 0, 0.056);
  discAssembly.add(innerRing);

  // 3. Precision CNC-Engraved 80 / 20 Split Ownership Arc Ring (outer radius 1.84 <= 2.30)
  const ownRingGeo = new RingGeometry(OWN_RING_INNER, OWN_RING_OUTER, segs, 2);
  const ownRingMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: OWN_VERT,
    fragmentShader: OWN_FRAG,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uSplit: { value: 0.8 },
      uSplitPulse: { value: 0 },
      uTime: { value: 0 },
      uLive: { value: 0 },
      uEnergy: { value: 0 },
      uAlpha: { value: 1 },
    },
  });
  const ownRingMesh = new Mesh(ownRingGeo, ownRingMat);
  ownRingMesh.position.set(0, 0, 0.02);
  discAssembly.add(ownRingMesh);

  // Crisp outer machined reference hairline (radius = 1.92, strictly inside OWN_RADIUS = 2.30)
  const outerRimGeo = new TorusGeometry(OWN_RIM_RADIUS, 0.007, 8, segs);
  const outerRimMat = new MeshBasicMaterial({
    color: new Color(0.08, 1.25, 0.45),
    toneMapped: false,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const outerRim = new Mesh(outerRimGeo, outerRimMat);
  outerRim.position.set(0, 0, 0.02);
  discAssembly.add(outerRim);

  // Invisible hit disc covering Master Disc for tap-to-play
  const hitGeo = new CircleGeometry(1.12, 32);
  const hitMat = new MeshBasicMaterial({ visible: false, side: DoubleSide });
  const hitDisc = new Mesh(hitGeo, hitMat);
  hitDisc.position.set(0, 0, 0.06);
  discAssembly.add(hitDisc);

  const hitTargets: Object3D[] = [hitDisc];
  const fadeMats: Material[] = [bodyMat, collarMat, labelMat, tickMat];
  let matsTransparent = false;

  // Runtime state
  let coverTex: Texture | null = null;
  let lastTitle = '\0';
  let lastCreator = '\0';
  let lastCoverUrl: string | null = '\0';
  let coverLoadSeq = 0;
  let disposed = false;

  let spinAngle = 0;
  let tiltX = 0;
  let tiltY = 0;
  let apiModeSmooth = 0;
  let splitModeSmooth = 0;
  let prevSplitPulse = 0;
  let prevApiPulse = 0;
  let latestFrame: Frame | null = null;

  function syncCoverArtwork(f: Frame): void {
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

    // Reset immediately to crisp Courier New master label & fallback sleeve texture
    drawMasterLabelCanvas(labelCanvas, f.trackTitle, f.trackCreator, null);
    labelTex.needsUpdate = true;
    sleeveMat.uniforms.uCoverTex.value = fallbackCoverTex;
    sleeveMat.uniforms.uHasCover.value = 0;

    if (coverTex) {
      coverTex.dispose();
      coverTex = null;
    }

    const url = f.coverUrl;
    if (!url) return;

    // Single CORS TextureLoader fetch for both Miura sleeve & Master Disc center art
    texLoader.load(
      url,
      (tex) => {
        if (disposed || seq !== coverLoadSeq) {
          tex.dispose();
          return;
        }
        tex.colorSpace = SRGBColorSpace;
        tex.anisotropy = 4;
        coverTex = tex;
        sleeveMat.uniforms.uCoverTex.value = tex;
        sleeveMat.uniforms.uHasCover.value = 1;

        const img = tex.image as HTMLImageElement | undefined;
        if (img && img.naturalWidth > 0) {
          try {
            drawMasterLabelCanvas(labelCanvas, f.trackTitle, f.trackCreator, img);
            labelTex.needsUpdate = true;
          } catch {
            // Keep crisp Courier New master label if canvas draw is tainted
          }
        }
      },
      undefined,
      () => {
        // Retain procedural Courier New master label & schematic sleeve silently
      },
    );
  }

  return {
    group,
    radius: OWN_RADIUS,

    update(dt: number, elapsed: number, weight: number, f: Frame): void {
      latestFrame = f;
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      const visible = weight > 0.004;
      group.visible = visible;
      if (!visible) return;

      syncCoverArtwork(f);

      const t = f.telemetry;
      const live = t.live;
      const effTime = f.reduced ? 0 : elapsed;
      const energy = (t.bands[0] + t.bands[1] + t.bands[2] + t.bands[3]) * 0.25;

      // Detect fresh license chip pulse -> fire Planck sparks off the 80/20 CNC seam detents
      const pulse = clamp(f.splitPulse, 0, 1);
      if (pulse > 0.72 && prevSplitPulse <= 0.5 && !f.reduced && weight > 0.35) {
        const splitAng = clamp(f.splitRatio, 0.05, 0.95) * Math.PI * 2;
        // Top 12 o'clock seam detent (Acid Green)
        tmpSeamWorld.set(0, (OWN_RING_INNER + OWN_RING_OUTER) * 0.5, 0.05);
        discAssembly.localToWorld(tmpSeamWorld);
        emitSparks(tmpSeamWorld.x, tmpSeamWorld.y, tmpSeamWorld.z, 0x00ff41, 14, 0.95);
        // 80/20 split boundary detent (Magenta)
        const midR = (OWN_RING_INNER + OWN_RING_OUTER) * 0.5;
        tmpSeamWorld.set(Math.sin(splitAng) * midR, Math.cos(splitAng) * midR, 0.05);
        discAssembly.localToWorld(tmpSeamWorld);
        emitSparks(tmpSeamWorld.x, tmpSeamWorld.y, tmpSeamWorld.z, 0xff00a0, 14, 0.95);
      }
      prevSplitPulse = pulse;

      // React to ownTab ('market' | 'api' | 'split') & apiPulse carousel step
      const apiPulse = clamp(f.apiPulse, 0, 1);
      if (apiPulse > 0.72 && prevApiPulse <= 0.5 && !f.reduced && weight > 0.35) {
        tmpSeamWorld.set(-0.92, 0.58, -0.18);
        group.localToWorld(tmpSeamWorld);
        emitSparks(tmpSeamWorld.x, tmpSeamWorld.y, tmpSeamWorld.z, 0x00ccff, 16, 1.05);
      }
      prevApiPulse = apiPulse;

      const targetApiMode = f.ownTab === 'api' ? 1 : 0;
      const targetSplitMode = f.ownTab === 'split' ? 1 : 0;
      if (dt === 0 || f.paused) {
        apiModeSmooth = targetApiMode;
        splitModeSmooth = targetSplitMode;
      } else {
        apiModeSmooth = settle(apiModeSmooth, targetApiMode, 10, safeDt);
        splitModeSmooth = settle(splitModeSmooth, targetSplitMode, 10, safeDt);
      }

      // Smooth pointer + gyro tilt driving lenticular cover art & subtle cathedral tilt
      const rawTiltX = f.reduced ? 0 : clamp(f.pointerX + f.gyroX, -1, 1);
      const rawTiltY = f.reduced ? 0 : clamp(f.pointerY + f.gyroY, -1, 1);
      if (dt === 0 || f.paused) {
        tiltX = rawTiltX;
        tiltY = rawTiltY;
      } else {
        tiltX = settle(tiltX, rawTiltX, 8, safeDt);
        tiltY = settle(tiltY, rawTiltY, 8, safeDt);
      }

      // 1. Unfolding Miura-Ori Sleeve (scroll 4.26 -> 4.96 for Ch 6 index 5)
      // On 'api' tab, boost lenticular tilt & subtle fold crease emphasis to illuminate schematic blueprint!
      const openVal = f.reduced ? 1.0 : smooth01(4.26, 4.96, f.scroll);
      const apiCreasePulse = apiModeSmooth * 0.12 + apiPulse * 0.14;
      const su = sleeveMat.uniforms;
      su.uOpen.value = clamp(lerp(0.06, 1.0, openVal) - apiCreasePulse, 0.06, 1.0);
      su.uBass.value = t.bands[1];
      su.uLive.value = clamp(Math.max(live, apiModeSmooth * 0.72 + apiPulse * 0.6), 0, 1);
      (su.uTilt.value as Vector2).set(
        clamp(tiltX + apiModeSmooth * 0.42 + apiPulse * 0.28, -1, 1),
        clamp(tiltY - apiModeSmooth * 0.18, -1, 1),
      );
      su.uAlpha.value = weight * (0.25 + 0.75 * openVal);
      sleeveMat.depthWrite = weight > 0.58;

      // Sleeve slides gently open behind Master Disc without exceeding OWN_RADIUS
      sleeveMesh.position.set(
        lerp(-0.04, -0.18, openVal) - apiModeSmooth * 0.06,
        0,
        lerp(-0.42, -0.34, openVal) + apiModeSmooth * 0.06,
      );
      sleeveMesh.rotation.set(
        -0.04 - tiltY * 0.08,
        0.12 + tiltX * 0.1 + apiModeSmooth * 0.1,
        0,
      );

      // 2. Upright Cathedral Master Disc emerge, float, spin & tilt
      const emergeScale = lerp(0.62, 1.0, weight);
      const floatY = f.reduced ? 0 : Math.sin(effTime * 1.1) * 0.024;
      discAssembly.position.set(0, floatY, 0);
      discAssembly.scale.setScalar(emergeScale);
      discAssembly.rotation.set(
        -0.05 - tiltY * 0.09 + (f.reduced ? 0 : Math.sin(effTime * 0.55) * 0.022),
        0.07 + tiltX * 0.12 + (f.reduced ? 0 : Math.cos(effTime * 0.48) * 0.04),
        0,
      );

      if (!f.reduced) {
        const omega = 0.2 + (f.playing ? 0.48 : 0) + pulse * 1.6;
        spinAngle = (spinAngle + omega * safeDt) % (Math.PI * 2);
        spinGroup.rotation.z = -spinAngle;
      }

      // Smooth lenticular offset on center cover label
      labelTex.offset.set(tiltX * 0.015, tiltY * 0.015);

      // Smooth opacity handoff on all physical/standard materials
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

      // 3. 64 Radially Engraved Peak Ticks synced to real peaks & playhead
      const peaks = f.peaks;
      const headIdx = clamp(t.progress, 0, 1) * PEAK_BARS;
      for (let i = 0; i < PEAK_BARS; i++) {
        const pk = Number.isFinite(peaks[i]) ? clamp(peaks[i], 0, 1) : 0.16;
        const a = (i / PEAK_BARS) * Math.PI * 2;
        const barLen = 0.24 + pk * 0.96 + pulse * 0.18;
        const r = 0.58 + barLen * 0.11;

        dummy.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.052);
        dummy.rotation.set(0, 0, a - Math.PI * 0.5);
        dummy.scale.set(1, barLen, 1 + pulse * 0.35);
        dummy.updateMatrix();
        ticksInst.setMatrixAt(i, dummy.matrix);

        const dHead = Math.min(Math.abs(i - headIdx), PEAK_BARS - Math.abs(i - headIdx));
        const headHit = live > 0.01 ? Math.max(0, 1 - dHead / 3.2) * live : 0;
        const rC = lerp(0.52, 0.14, pulse) + headHit * 0.08;
        const gC = lerp(0.62 + pk * 0.24, 1.95, pulse * 0.65 + headHit * 0.72);
        const bC = lerp(0.64 + pk * 0.22, 1.25, pulse * 0.35 + headHit * 0.35);
        tmpColor.setRGB(rC, gC, bC);
        ticksInst.setColorAt(i, tmpColor);
      }
      ticksInst.instanceMatrix.needsUpdate = true;
      if (ticksInst.instanceColor) ticksInst.instanceColor.needsUpdate = true;

      // 4. Precision CNC-Engraved 80 / 20 Split Ownership Arc Ring uniforms
      const ou = ownRingMat.uniforms;
      ou.uSplit.value = clamp(f.splitRatio, 0.05, 0.95);
      ou.uSplitPulse.value = pulse;
      ou.uTime.value = effTime;
      ou.uLive.value = live;
      ou.uEnergy.value = clamp(energy + splitModeSmooth * 0.28, 0, 1.2);
      ou.uAlpha.value = weight;

      const rimPower = 0.62 + energy * live * 1.15 + pulse * 1.65 + splitModeSmooth * 0.35 + apiPulse * 0.85;
      outerRimMat.color.setRGB(
        lerp(0.06, 0.04, apiModeSmooth) * rimPower,
        lerp(1.28, 1.18, apiModeSmooth) * rimPower,
        lerp(0.42, 1.52, apiModeSmooth) * rimPower,
      );
      outerRimMat.opacity = clamp(weight * (0.48 + pulse * 0.45 + apiPulse * 0.3), 0, 0.95);

      const innerPower = 0.68 + energy * live * 1.1 + pulse * 1.3 + apiPulse * 0.95;
      innerRingMat.color.setRGB(0.04 * innerPower, 1.0 * innerPower, 1.32 * innerPower);
      innerRingMat.opacity = clamp(weight * 0.82, 0, 0.95);
    },

    onClick(raycaster: Raycaster): boolean {
      if (!group.visible) return false;
      tmpHits.length = 0;
      raycaster.intersectObjects(hitTargets, false, tmpHits);
      if (tmpHits.length === 0) return false;

      if (!latestFrame?.reduced) {
        emitSparks(tmpHits[0].point.x, tmpHits[0].point.y, tmpHits[0].point.z + 0.05, 0x00ff41, 16, 0.9);
      }
      cb.onTogglePlay();
      return true;
    },

    dispose(): void {
      disposed = true;
      coverLoadSeq++;
      if (coverTex) {
        coverTex.dispose();
        coverTex = null;
      }
      fallbackCoverTex.dispose();
      sleeveGeo.dispose();
      sleeveMat.dispose();
      bodyGeo.dispose();
      bodyMat.dispose();
      collarGeo.dispose();
      collarMat.dispose();
      labelGeo.dispose();
      labelTex.dispose();
      labelMat.dispose();
      tickGeo.dispose();
      tickMat.dispose();
      innerRingGeo.dispose();
      innerRingMat.dispose();
      ownRingGeo.dispose();
      ownRingMat.dispose();
      outerRimGeo.dispose();
      outerRimMat.dispose();
      hitGeo.dispose();
      hitMat.dispose();
    },
  };
}
