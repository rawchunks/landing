import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  GLSL3,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Raycaster,
  ShaderMaterial,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  Vector4,
  type Intersection,
} from 'three';
import { STEMS, type Stem } from '../lib/audio';
import {
  emitSparks,
  settle,
  type ChapterMesh,
  type Frame,
  type StageCallbacks,
} from './bridge';
import {
  buildTitaniumLut,
  LASER_FRAG,
  LASER_VERT,
  STEM_FRAG,
  STEM_VERT,
} from './shaders';

const STEMS_RADIUS = 2.35;
const DEFAULT_LASER_RGB: readonly [number, number, number] = [0.0, 1.0, 0.255];

interface StemSpec {
  readonly key: Stem;
  readonly telemetryIdx: number; // telemetry.stems order is [drm, bas, voc, syn]
  readonly hex: number;
  readonly rgb: readonly [number, number, number];
  readonly voltage: number;
  readonly desktopY: number;
  readonly portraitY: number;
  readonly spinSpeed: number;
  readonly hitInnerR: number;
  readonly hitOuterR: number;
}

// Ordered top-to-bottom matching STEMS = ['voc', 'drm', 'bas', 'syn']
const STEM_SPECS: readonly StemSpec[] = [
  {
    key: 'voc',
    telemetryIdx: 2,
    hex: 0x00ccff,
    rgb: [0.0, 0.8, 1.0],
    voltage: 0.72,
    desktopY: 0.94,
    portraitY: 0.68,
    spinSpeed: 0.24,
    hitInnerR: 0.88,
    hitOuterR: 1.44,
  },
  {
    key: 'drm',
    telemetryIdx: 0,
    hex: 0x00ff41,
    rgb: [0.0, 1.0, 0.255],
    voltage: 0.48,
    desktopY: 0.31,
    portraitY: 0.23,
    spinSpeed: -0.32,
    hitInnerR: 0.96,
    hitOuterR: 1.56,
  },
  {
    key: 'bas',
    telemetryIdx: 1,
    hex: 0xff00a0,
    rgb: [1.0, 0.0, 0.627],
    voltage: 0.22,
    desktopY: -0.31,
    portraitY: -0.23,
    spinSpeed: 0.16,
    hitInnerR: 1.02,
    hitOuterR: 1.66,
  },
  {
    key: 'syn',
    telemetryIdx: 3,
    hex: 0xffaa00,
    rgb: [1.0, 0.667, 0.0],
    voltage: 0.88,
    desktopY: -0.94,
    portraitY: -0.68,
    spinSpeed: -0.21,
    hitInnerR: 0.94,
    hitOuterR: 1.58,
  },
] as const;

// Zero-GC scratch temps
const tmpHits: Intersection[] = [];
const tmpRingWorld = new Vector3();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smooth01(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / Math.max(e1 - e0, 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * VOC (top): Sculpted fluid harmonic ribbon ring with smooth 3-wave sinusoidal crest.
 */
function createVocalRibbonGeometry(segs: number): BufferGeometry {
  const innerR = 0.98;
  const outerR = 1.38;
  const halfH = 0.042;
  const profile: readonly [number, number][] = [
    [innerR, -halfH * 0.55],
    [outerR - 0.05, -halfH],
    [outerR, 0],
    [outerR - 0.05, halfH],
    [innerR, halfH * 0.55],
    [innerR - 0.03, 0],
  ];
  const pCount = profile.length;
  const positions = new Float32Array(segs * pCount * 3);
  const uvs = new Float32Array(segs * pCount * 2);
  const indices: number[] = [];

  for (let i = 0; i < segs; i++) {
    const u = i / segs;
    const a = u * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const waveY = Math.sin(a * 3) * 0.068 + Math.cos(a * 6) * 0.022;
    const radialBreath = 1 + Math.cos(a * 3) * 0.035;

    for (let j = 0; j < pCount; j++) {
      const vi = i * pCount + j;
      const r = profile[j][0] * radialBreath;
      const y = profile[j][1] + waveY;
      positions[vi * 3] = ca * r;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = sa * r;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = j / pCount;
    }

    const nextI = (i + 1) % segs;
    for (let j = 0; j < pCount; j++) {
      const nextJ = (j + 1) % pCount;
      const a0 = i * pCount + j;
      const a1 = i * pCount + nextJ;
      const b0 = nextI * pCount + j;
      const b1 = nextI * pCount + nextJ;
      indices.push(a0, a1, b0, a1, b1, b0);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createVocalEdgeGeometry(segs: number): TubeGeometry {
  const pts: Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const r = 1.395 * (1 + Math.cos(a * 3) * 0.035);
    const y = Math.sin(a * 3) * 0.068 + Math.cos(a * 6) * 0.022;
    pts.push(new Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  const curve = new CatmullRomCurve3(pts, true);
  return new TubeGeometry(curve, segs, 0.0085, 6, true);
}

/**
 * DRM (upper-mid): Machined rotor ring with crisp percussive radial crenellation ticks.
 */
function createDrumSegmentedGeometry(ticks: number): BufferGeometry {
  const segs = ticks * 4;
  const profile: readonly [number, number][] = [
    [1.06, -0.052],
    [1.38, -0.052],
    [1.42, -0.036],
    [1.42, 0.036],
    [1.38, 0.052],
    [1.06, 0.052],
    [1.02, 0.032],
    [1.02, -0.032],
  ];
  const pCount = profile.length;
  const positions = new Float32Array(segs * pCount * 3);
  const uvs = new Float32Array(segs * pCount * 2);
  const indices: number[] = [];

  for (let i = 0; i < segs; i++) {
    const u = i / segs;
    const a = u * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Crisp square-wave radial transient tooth every 4th angular slice
    const toothSlot = i % 4;
    const isTooth = toothSlot === 1 || toothSlot === 2;
    const toothOut = isTooth ? 0.115 : 0.0;
    const toothLift = isTooth ? 0.012 : 0.0;

    for (let j = 0; j < pCount; j++) {
      const vi = i * pCount + j;
      const isOuter = j >= 1 && j <= 4;
      const r = profile[j][0] + (isOuter ? toothOut : 0);
      const y = profile[j][1] + (isOuter ? Math.sign(profile[j][1]) * toothLift : 0);
      positions[vi * 3] = ca * r;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = sa * r;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = j / pCount;
    }

    const nextI = (i + 1) % segs;
    for (let j = 0; j < pCount; j++) {
      const nextJ = (j + 1) % pCount;
      const a0 = i * pCount + j;
      const a1 = i * pCount + nextJ;
      const b0 = nextI * pCount + j;
      const b1 = nextI * pCount + nextJ;
      indices.push(a0, a1, b0, a1, b1, b0);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * BAS (lower-mid): Heavy monolithic chamfered toroidal sub-ring with recessed port channel.
 */
function createBassSubRingGeometry(segs: number): LatheGeometry {
  const pts = [
    new Vector2(1.12, -0.095),
    new Vector2(1.52, -0.095),
    new Vector2(1.62, -0.056),
    new Vector2(1.62, -0.022),
    new Vector2(1.56, -0.014),
    new Vector2(1.56, 0.014),
    new Vector2(1.62, 0.022),
    new Vector2(1.62, 0.056),
    new Vector2(1.52, 0.095),
    new Vector2(1.12, 0.095),
    new Vector2(1.06, 0.058),
    new Vector2(1.06, -0.058),
    new Vector2(1.12, -0.095),
  ];
  const geo = new LatheGeometry(pts, segs);
  geo.computeVertexNormals();
  return geo;
}

/**
 * SYN (bottom): Sharp faceted 12-gon geometric harmonic lattice ring.
 */
function createSynthLatticeGeometry(): LatheGeometry {
  const pts = [
    new Vector2(1.04, -0.056),
    new Vector2(1.24, -0.056),
    new Vector2(1.30, -0.024),
    new Vector2(1.42, -0.024),
    new Vector2(1.48, -0.058),
    new Vector2(1.56, -0.036),
    new Vector2(1.56, 0.036),
    new Vector2(1.48, 0.058),
    new Vector2(1.42, 0.024),
    new Vector2(1.30, 0.024),
    new Vector2(1.24, 0.056),
    new Vector2(1.04, 0.056),
    new Vector2(0.98, 0.028),
    new Vector2(0.98, -0.028),
    new Vector2(1.04, -0.056),
  ];
  // 12 circumferential sides -> architectural octagonal/dodecagonal harmonic silhouette
  const geo = new LatheGeometry(pts, 12);
  geo.computeVertexNormals();
  return geo;
}

function createHubPlateGeometry(segs: number): LatheGeometry {
  const pts = [
    new Vector2(0.0, -0.04),
    new Vector2(0.46, -0.04),
    new Vector2(0.49, -0.015),
    new Vector2(0.49, 0.022),
    new Vector2(0.44, 0.042),
    new Vector2(0.14, 0.042),
    new Vector2(0.11, 0.068),
    new Vector2(0.0, 0.068),
  ];
  const geo = new LatheGeometry(pts, segs);
  geo.computeVertexNormals();
  return geo;
}

export function createStems(cb: StageCallbacks): ChapterMesh {
  const isCoarse =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768);
  const segs = isCoarse ? 56 : 84;

  const group = new Group();
  group.name = 'chapter-stems';
  group.visible = false;

  // Shared 64x32 TiO2 voltage-anodized titanium interference LUT
  const tiLut = buildTitaniumLut();

  // Center watchmaker perlage hub + vertical guide spindle
  const hubGeo = createHubPlateGeometry(isCoarse ? 40 : 64);
  const spindleRodGeo = new CylinderGeometry(0.038, 0.038, 2.25, 20);
  const hubMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: STEM_VERT,
    fragmentShader: STEM_FRAG,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTiLut: { value: tiLut },
      uVoltage: { value: 0.14 },
      uStemColor: { value: new Vector3(0.75, 0.85, 0.9) },
      uLevel: { value: 0 },
      uMuted: { value: 0 },
      uHighlight: { value: 0 },
      uPerlage: { value: 1 },
      uPhase: { value: 0 },
      uLive: { value: 0 },
      uAlpha: { value: 1 },
    },
  });

  const hubMesh = new Mesh(hubGeo, hubMat);
  group.add(hubMesh);

  const spindleRod = new Mesh(spindleRodGeo, hubMat);
  group.add(spindleRod);

  // 4 Distinct Machined Sculptural Stem Strata
  const ringGeos: BufferGeometry[] = [
    createVocalRibbonGeometry(segs),
    createDrumSegmentedGeometry(24),
    createBassSubRingGeometry(segs),
    createSynthLatticeGeometry(),
  ];

  const edgeGeos: BufferGeometry[] = [
    createVocalEdgeGeometry(segs),
    (() => {
      const g = new TorusGeometry(1.545, 0.009, 6, segs);
      g.rotateX(Math.PI * 0.5);
      return g;
    })(),
    (() => {
      const g = new TorusGeometry(1.632, 0.011, 8, segs);
      g.rotateX(Math.PI * 0.5);
      return g;
    })(),
    (() => {
      const g = new TorusGeometry(1.572, 0.009, 6, 12);
      g.rotateX(Math.PI * 0.5);
      return g;
    })(),
  ];

  const hitMat = new MeshBasicMaterial({ visible: false });
  const ringGroups: Group[] = [];
  const ringMats: ShaderMaterial[] = [];
  const edgeMats: MeshBasicMaterial[] = [];
  const hitGeos: BufferGeometry[] = [];
  const hitMeshes: Mesh[] = [];

  for (let i = 0; i < STEM_SPECS.length; i++) {
    const spec = STEM_SPECS[i];
    const rGroup = new Group();
    rGroup.name = `stem-${spec.key}`;
    group.add(rGroup);

    const mat = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: STEM_VERT,
      fragmentShader: STEM_FRAG,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uTiLut: { value: tiLut },
        uVoltage: { value: spec.voltage },
        uStemColor: { value: new Vector3(spec.rgb[0], spec.rgb[1], spec.rgb[2]) },
        uLevel: { value: 0 },
        uMuted: { value: 0 },
        uHighlight: { value: 0 },
        uPerlage: { value: 0 },
        uPhase: { value: 0 },
        uLive: { value: 0 },
        uAlpha: { value: 1 },
      },
    });
    const mesh = new Mesh(ringGeos[i], mat);
    rGroup.add(mesh);

    // Subtle HDR emissive edge ring (toneMapped: false crosses selective Bloom cleanly!)
    const eMat = new MeshBasicMaterial({
      color: new Color(spec.rgb[0] * 1.4, spec.rgb[1] * 1.4, spec.rgb[2] * 1.4),
      toneMapped: false,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const edgeMesh = new Mesh(edgeGeos[i], eMat);
    rGroup.add(edgeMesh);

    // Generous invisible raycast cylinder for direct single-click / double-click / hover
    const hitGeo = new CylinderGeometry(spec.hitOuterR, spec.hitOuterR, 0.28, 28);
    const hitMesh = new Mesh(hitGeo, hitMat);
    hitMesh.userData.stemIndex = i;
    rGroup.add(hitMesh);

    ringGroups.push(rGroup);
    ringMats.push(mat);
    edgeMats.push(eMat);
    hitGeos.push(hitGeo);
    hitMeshes.push(hitMesh);
  }

  // 1 Clean Scanning Laser Plane slicing the 4 strata (volumes/16, 0 raymarch)
  const laserGeo = new PlaneGeometry(3.85, 2.35, 1, 1);
  const laserMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: LASER_VERT,
    fragmentShader: LASER_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uStems: { value: new Vector4(0, 0, 0, 0) },
      uLive: { value: 0 },
      uScanY: { value: 0 },
      uColor: { value: new Vector3(0.0, 1.0, 0.255) },
      uAlpha: { value: 1 },
    },
  });
  const laserMesh = new Mesh(laserGeo, laserMat);
  laserMesh.position.set(0, 0, 0.14);
  laserMesh.renderOrder = 6;
  group.add(laserMesh);

  // Per-ring smooth animation state (zero allocations)
  const smoothY = new Float32Array(4);
  const smoothLevel = new Float32Array(4);
  const smoothMuted = new Float32Array(4);
  const smoothHighlight = new Float32Array(4);
  const ringAngles = new Float32Array(4);
  let laserColR = 0.0;
  let laserColG = 1.0;
  let laserColB = 0.255;
  let latestFrame: Frame | null = null;

  function findHitStem(raycaster: Raycaster): { index: number; point: Vector3 } | null {
    tmpHits.length = 0;
    raycaster.intersectObjects(hitMeshes, false, tmpHits);
    if (tmpHits.length === 0) return null;
    const idx = tmpHits[0].object.userData.stemIndex;
    if (typeof idx !== 'number' || idx < 0 || idx >= STEM_SPECS.length) return null;
    return { index: idx, point: tmpHits[0].point };
  }

  return {
    group,
    radius: STEMS_RADIUS,

    update(dt: number, elapsed: number, weight: number, f: Frame): void {
      latestFrame = f;
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      const visible = weight > 0.004;
      group.visible = visible;
      if (!visible) return;

      const t = f.telemetry;
      const live = t.live;
      const effTime = f.reduced ? 0 : elapsed;
      const phase = (effTime * 0.12) % 1;

      const isPortrait =
        typeof window !== 'undefined' && window.innerHeight > window.innerWidth * 1.08;

      // Explode vertically from Ch 2 -> Ch 3 and compress into Ch 4 bench
      const explodeW = smooth01(1.28, 1.94, f.scroll);
      const exitT = smooth01(2.2, 2.86, f.scroll);
      const strataSpread = explodeW * (1 - exitT * 0.72);
      const baseScale = (isPortrait ? 0.9 : 1.0) * (0.45 + 0.55 * weight);

      group.scale.setScalar(baseScale);
      group.position.set(0, -exitT * 0.24, 0);

      // Update perlage hub & spindle rod
      const hubTotal = (t.stems[0] + t.stems[1] + t.stems[2] + t.stems[3]) * 0.25;
      const hu = hubMat.uniforms;
      hu.uLevel.value = hubTotal;
      hu.uPhase.value = phase;
      hu.uLive.value = live;
      hu.uAlpha.value = weight;
      hubMat.depthWrite = weight > 0.58;
      spindleRod.scale.set(1, clamp(strataSpread * (isPortrait ? 0.78 : 1.0), 0.08, 1.05), 1);

      // Determine ONE shifting focus highlight (hairline Rule 04: hover wins, else solo)
      const focusIdx = f.hoverStem >= 0 ? f.hoverStem : f.soloIndex;

      // Update each of the 4 independent sculptural stem rings
      for (let i = 0; i < STEM_SPECS.length; i++) {
        const spec = STEM_SPECS[i];
        const rawLevel = t.stems[spec.telemetryIdx] * live;
        const muted = f.stemsMuted[i] > 0.5 ? 1 : 0;
        const highlighted = focusIdx === i ? 1 : 0;

        const snapPose = dt === 0 || f.paused;
        smoothLevel[i] = snapPose
          ? muted
            ? 0
            : rawLevel
          : settle(smoothLevel[i], muted ? 0 : rawLevel, 18, safeDt);
        smoothMuted[i] = snapPose ? muted : settle(smoothMuted[i], muted, 14, safeDt);
        smoothHighlight[i] = snapPose
          ? highlighted
          : settle(smoothHighlight[i], highlighted, 16, safeDt);

        const baseY = (isPortrait ? spec.portraitY : spec.desktopY) * strataSpread;
        const levitateY =
          smoothLevel[i] * 0.14 - smoothMuted[i] * 0.08 + smoothHighlight[i] * 0.045;
        smoothY[i] = snapPose
          ? baseY + levitateY
          : settle(smoothY[i], baseY + levitateY, 15, safeDt);

        const rGroup = ringGroups[i];
        rGroup.position.set(0, smoothY[i], 0);

        const radialExpand =
          (1 + smoothLevel[i] * 0.085 + smoothHighlight[i] * 0.03) * (1 - smoothMuted[i] * 0.04);
        const verticalThickness = 1 + smoothLevel[i] * 0.18 - smoothMuted[i] * 0.22;
        rGroup.scale.set(radialExpand, verticalThickness, radialExpand);

        if (!f.reduced) {
          const speedMult = (1 - smoothMuted[i] * 0.85) * (0.45 + live * 0.65 + smoothLevel[i] * 0.9);
          ringAngles[i] = (ringAngles[i] + spec.spinSpeed * speedMult * safeDt) % (Math.PI * 2);
          rGroup.rotation.y = ringAngles[i];
        }

        // Subtle reactive tilt only on active rings
        const tilt = f.reduced ? 0 : Math.sin(effTime * 0.9 + i * 1.4) * 0.025 * (1 - smoothMuted[i]);
        rGroup.rotation.x = tilt;
        rGroup.rotation.z = -tilt * 0.7;

        const ru = ringMats[i].uniforms;
        ru.uLevel.value = smoothLevel[i];
        ru.uMuted.value = smoothMuted[i];
        ru.uHighlight.value = smoothHighlight[i];
        ru.uPhase.value = phase;
        ru.uLive.value = live;
        ru.uAlpha.value = weight * (1 - smoothMuted[i] * 0.42);
        ringMats[i].depthWrite = weight > 0.58 && smoothMuted[i] < 0.5;

        // HDR emissive edge ring: dims cleanly when muted, ignites cleanly on RMS / solo / hover
        const activeScale = 1 - smoothMuted[i] * 0.82;
        const hdrGain =
          (0.42 + smoothLevel[i] * 1.9 + smoothHighlight[i] * 1.35) * activeScale;
        edgeMats[i].color.setRGB(
          spec.rgb[0] * hdrGain,
          spec.rgb[1] * hdrGain,
          spec.rgb[2] * hdrGain,
        );
        edgeMats[i].opacity = clamp((0.22 + 0.72 * activeScale) * weight, 0, 0.98);
      }

      // Update single scanning laser plane
      const targetColor = focusIdx >= 0 ? STEM_SPECS[focusIdx].rgb : DEFAULT_LASER_RGB;
      laserColR = settle(laserColR, targetColor[0], 10, safeDt);
      laserColG = settle(laserColG, targetColor[1], 10, safeDt);
      laserColB = settle(laserColB, targetColor[2], 10, safeDt);

      const lu = laserMat.uniforms;
      lu.uTime.value = effTime;
      (lu.uStems.value as Vector4).set(t.stems[0], t.stems[1], t.stems[2], t.stems[3]);
      lu.uLive.value = live;
      lu.uScanY.value =
        focusIdx >= 0
          ? clamp(smoothY[focusIdx] / 1.12, -0.88, 0.88)
          : Math.sin(effTime * 0.68) * 0.76;
      (lu.uColor.value as Vector3).set(laserColR, laserColG, laserColB);
      lu.uAlpha.value = weight * strataSpread * (0.45 + 0.45 * live);
    },

    onPointerMove(raycaster: Raycaster): void {
      if (!group.visible || !latestFrame) return;
      const hit = findHitStem(raycaster);
      latestFrame.hoverStem = hit ? hit.index : -1;
    },

    onClick(raycaster: Raycaster): boolean {
      if (!group.visible) return false;
      const hit = findHitStem(raycaster);
      if (!hit) return false;

      const spec = STEM_SPECS[hit.index];
      cb.onToggleStem(STEMS[hit.index]);
      if (!latestFrame?.reduced) {
        emitSparks(hit.point.x, hit.point.y, hit.point.z, spec.hex, 18, 0.9);
      }
      return true;
    },

    onDoubleClick(raycaster: Raycaster): boolean {
      if (!group.visible) return false;
      const hit = findHitStem(raycaster);
      if (!hit) return false;

      const spec = STEM_SPECS[hit.index];
      cb.onSoloStem(STEMS[hit.index]);
      if (!latestFrame?.reduced) {
        ringGroups[hit.index].getWorldPosition(tmpRingWorld);
        emitSparks(tmpRingWorld.x, tmpRingWorld.y, tmpRingWorld.z, spec.hex, 28, 1.35);
      }
      return true;
    },

    dispose(): void {
      tiLut.dispose();
      hubGeo.dispose();
      spindleRodGeo.dispose();
      hubMat.dispose();
      laserGeo.dispose();
      laserMat.dispose();
      hitMat.dispose();
      for (let i = 0; i < STEM_SPECS.length; i++) {
        ringGeos[i].dispose();
        edgeGeos[i].dispose();
        ringMats[i].dispose();
        edgeMats[i].dispose();
        hitGeos[i].dispose();
      }
    },
  };
}
