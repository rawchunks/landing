import {
  BoxGeometry,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  GLSL3,
  Group,
  InstancedMesh,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Raycaster,
  RGBAFormat,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  UnsignedByteType,
  Vector3,
  VideoTexture,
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
import { STORYBOARD_FRAG, STORYBOARD_VERT } from './shaders';

const DIRECT_RADIUS = 2.35;
const SHOT_COUNT = 5;
const RAIL_Y = -0.82;
const RAIL_SPAN = 3.36;
const HALF_RAIL = RAIL_SPAN * 0.5;
const MARKER_COUNT = 20;

interface ShotSlot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly seekRatio: number;
}

// 5 Angled 16:9 Cinema Frames in an architectural theater arc (outer extent <= 2.15 <= 2.35)
const SHOT_SLOTS: readonly ShotSlot[] = [
  { x: -1.48, y: 0.12, z: -0.66, rotY: 0.46, seekRatio: 0.04 },
  { x: -0.82, y: 0.17, z: -0.3, rotY: 0.24, seekRatio: 0.24 },
  { x: 0.0, y: 0.22, z: 0.14, rotY: 0.0, seekRatio: 0.46 },
  { x: 0.82, y: 0.17, z: -0.3, rotY: -0.24, seekRatio: 0.68 },
  { x: 1.48, y: 0.12, z: -0.66, rotY: -0.46, seekRatio: 0.86 },
] as const;

const CUT_HEX = [0x00ff41, 0x00ccff, 0xff00a0] as const;

// Zero-GC scratch temps
const dummy = new Object3D();
const tmpColor = new Color();
const tmpShotWorld = new Vector3();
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

function cutStyleToInt(style: string): number {
  if (style === 'whip') return 1;
  if (style === 'punch') return 2;
  return 0;
}

export function createDirect(cb: StageCallbacks): ChapterMesh {
  const group = new Group();
  group.name = 'chapter-direct';
  group.visible = false;

  // Safe 1x1 dummy texture so WebGL2 never samples an unbound or unloaded sampler2D
  const fallbackTex = new DataTexture(
    new Uint8Array([10, 14, 18, 255]),
    1,
    1,
    RGBAFormat,
    UnsignedByteType,
  );
  fallbackTex.minFilter = LinearFilter;
  fallbackTex.magFilter = LinearFilter;
  fallbackTex.wrapS = ClampToEdgeWrapping;
  fallbackTex.wrapT = ClampToEdgeWrapping;
  fallbackTex.needsUpdate = true;

  const texLoader = new TextureLoader();
  texLoader.setCrossOrigin('anonymous');

  // -------------------------------------------------------------------------
  // Off-DOM Lazy-Streamed HTMLVideoElement + THREE.VideoTexture
  // -------------------------------------------------------------------------
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.loop = true;
  video.preload = 'metadata';

  const videoTex = new VideoTexture(video);
  videoTex.colorSpace = SRGBColorSpace;
  videoTex.minFilter = LinearFilter;
  videoTex.magFilter = LinearFilter;
  videoTex.generateMipmaps = false;

  // -------------------------------------------------------------------------
  // 1. 5 Angled 16:9 Obsidian Glass Cinema Frames (hero active plate ~1.48x flanking)
  // -------------------------------------------------------------------------
  const arcGroup = new Group();
  group.add(arcGroup);

  const plateW = 1.04;
  const plateH = plateW * (9 / 16); // exact 16:9 cinema aspect (0.585)
  const plateGeo = new PlaneGeometry(plateW, plateH, 1, 1);
  const housingGeo = new BoxGeometry(plateW + 0.044, plateH + 0.044, 0.032);
  const housingMat = new MeshStandardMaterial({
    color: new Color('#0a0d12'),
    metalness: 0.88,
    roughness: 0.24,
    envMapIntensity: 1.4,
  });

  const shotGroups: Group[] = [];
  const shotMats: ShaderMaterial[] = [];
  const hitTargets: Object3D[] = [];

  for (let i = 0; i < SHOT_COUNT; i++) {
    const slot = SHOT_SLOTS[i];
    const sGroup = new Group();
    sGroup.position.set(slot.x, slot.y, slot.z);
    sGroup.rotation.set(0, slot.rotY, 0);
    arcGroup.add(sGroup);

    const housing = new Mesh(housingGeo, housingMat);
    housing.position.set(0, 0, -0.018);
    sGroup.add(housing);

    const mat = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: STORYBOARD_VERT,
      fragmentShader: STORYBOARD_FRAG,
      transparent: true,
      depthWrite: true,
      side: DoubleSide,
      uniforms: {
        uCoverTex: { value: fallbackTex },
        uHasCover: { value: 0 },
        uVideoTex: { value: fallbackTex },
        uHasVideo: { value: 0 },
        uFrameIndex: { value: i },
        uActive: { value: i === 2 ? 1 : 0 },
        uCutStyle: { value: 0 },
        uCutPulse: { value: 0 },
        uBeatPhase: { value: 0 },
        uSubKick: { value: 0 },
        uLive: { value: 0 },
        uTime: { value: 0 },
        uAlpha: { value: 1 },
      },
    });
    const plate = new Mesh(plateGeo, mat);
    plate.position.set(0, 0, 0.002);
    plate.userData.shotIndex = i;
    sGroup.add(plate);

    shotGroups.push(sGroup);
    shotMats.push(mat);
    hitTargets.push(plate);
  }

  // -------------------------------------------------------------------------
  // 2. Beat-Locked Timeline Rail + 20 Bar Markers + Moving HDR Playhead Cursor
  // -------------------------------------------------------------------------
  const railGroup = new Group();
  railGroup.position.set(0, RAIL_Y, 0.08);
  group.add(railGroup);

  const railBeamGeo = new BoxGeometry(RAIL_SPAN + 0.16, 0.052, 0.22);
  const railBeamMat = new MeshStandardMaterial({
    color: new Color('#0c1015'),
    metalness: 0.85,
    roughness: 0.28,
    envMapIntensity: 1.3,
  });
  const railBeam = new Mesh(railBeamGeo, railBeamMat);
  railGroup.add(railBeam);

  const markerGeo = new BoxGeometry(0.018, 0.14, 0.14);
  const markerMat = new MeshBasicMaterial({
    color: new Color('#ffffff'),
    toneMapped: false,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const markersInst = new InstancedMesh(markerGeo, markerMat, MARKER_COUNT);
  markersInst.instanceMatrix.setUsage(DynamicDrawUsage);
  markersInst.frustumCulled = false;

  tmpColor.setRGB(0.22, 0.55, 0.34);
  for (let i = 0; i < MARKER_COUNT; i++) {
    const u = i / (MARKER_COUNT - 1);
    const isMajor = i % 4 === 0;
    dummy.position.set(-HALF_RAIL + u * RAIL_SPAN, isMajor ? 0.07 : 0.045, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(isMajor ? 1.5 : 0.8, isMajor ? 1.15 : 0.55, 1);
    dummy.updateMatrix();
    markersInst.setMatrixAt(i, dummy.matrix);
    markersInst.setColorAt(i, tmpColor);
  }
  markersInst.instanceMatrix.needsUpdate = true;
  if (markersInst.instanceColor) markersInst.instanceColor.needsUpdate = true;
  railGroup.add(markersInst);

  const cursorGroup = new Group();
  cursorGroup.position.set(0, 0.06, 0);
  railGroup.add(cursorGroup);

  const cursorBladeGeo = new BoxGeometry(0.026, 0.24, 0.26);
  const cursorMat = new MeshBasicMaterial({
    color: new Color(0.12, 3.0, 0.78),
    toneMapped: false,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const cursorBlade = new Mesh(cursorBladeGeo, cursorMat);
  cursorGroup.add(cursorBlade);

  const beamGeo = new BoxGeometry(0.01, 0.56, 0.01);
  const beamMat = new MeshBasicMaterial({
    color: new Color(0.06, 1.8, 0.55),
    toneMapped: false,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const cursorBeam = new Mesh(beamGeo, beamMat);
  cursorBeam.position.set(0, 0.34, 0);
  cursorGroup.add(cursorBeam);

  const fadeMats: Material[] = [housingMat, railBeamMat];
  let matsTransparent = false;

  // Runtime cinematography & video streaming state (zero allocations)
  const shotActiveSmooth = new Float32Array(SHOT_COUNT);
  shotActiveSmooth[2] = 1;
  const shotZSmooth = new Float32Array(SHOT_COUNT);
  const shotScaleSmooth = new Float32Array(SHOT_COUNT);
  shotScaleSmooth.fill(1);

  let coverTex: Texture | null = null;
  let lastCoverUrl: string | null = '\0';
  let coverLoadSeq = 0;
  let activeVideoSrc = '';
  let videoPlayCooldown = 0;
  let videoSeekedInitial = false;
  let disposed = false;

  let activeShot = 2;
  let prevBeatBucket = -1;
  let prevCutStyle = -1;
  let localCutPulse = 0;
  let whipDir = 1;
  let whipOffset = 0;
  let whipBank = 0;
  let latestFrame: Frame | null = null;

  // Auto-pause offscreen decoding immediately even on instant rail jumps away from DIRECT
  const onVideoTimeUpdate = (): void => {
    if (
      disposed ||
      !group.visible ||
      (typeof document !== 'undefined' && document.hidden) ||
      (latestFrame && (latestFrame.paused || Math.abs(latestFrame.scroll - 4) > 1.05))
    ) {
      if (!video.paused) video.pause();
    }
  };
  const onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden && !video.paused) {
      video.pause();
    }
  };
  video.addEventListener('timeupdate', onVideoTimeUpdate);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  function syncCoverTexture(f: Frame): void {
    if (f.coverUrl === lastCoverUrl) return;
    lastCoverUrl = f.coverUrl;
    const seq = ++coverLoadSeq;

    for (let i = 0; i < SHOT_COUNT; i++) {
      shotMats[i].uniforms.uCoverTex.value = fallbackTex;
      shotMats[i].uniforms.uHasCover.value = 0;
    }

    if (coverTex) {
      coverTex.dispose();
      coverTex = null;
    }

    const url = f.coverUrl;
    if (!url) return;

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
        for (let i = 0; i < SHOT_COUNT; i++) {
          shotMats[i].uniforms.uCoverTex.value = tex;
          shotMats[i].uniforms.uHasCover.value = 1;
        }
      },
      undefined,
      () => {
        // Keep dark procedural cinema slate silently on CORS/network failure
      },
    );
  }

  function syncVideoStream(dt: number, weight: number, f: Frame): boolean {
    const isHidden = typeof document !== 'undefined' && document.hidden;
    const url = f.videoUrl;

    // Smart lazy streaming: only attach src when DIRECT chapter is actually in view
    if (weight > 0.08 && url && url !== activeVideoSrc) {
      activeVideoSrc = url;
      videoSeekedInitial = false;
      videoPlayCooldown = 0;
      video.src = url;
      video.load();
    } else if (!url && activeVideoSrc) {
      activeVideoSrc = '';
      if (!video.paused) video.pause();
      video.removeAttribute('src');
      video.load();
    }

    if (!activeVideoSrc) return false;

    const shouldPlay = weight > 0.08 && !f.paused && !f.reduced && !isHidden;
    if (weight <= 0.05 || f.paused || isHidden || f.reduced) {
      if (!video.paused) video.pause();
    } else if (shouldPlay && video.paused) {
      videoPlayCooldown -= dt;
      if (videoPlayCooldown <= 0) {
        videoPlayCooldown = 0.4;
        video.play().catch(() => {
          // Autoplay may wait for gesture on strict browsers; cover art remains crisp
        });
      }
    }

    const hasFrame = video.readyState >= 2;
    if (hasFrame && Number.isFinite(video.duration) && video.duration > 1) {
      const base = f.snippetStart < video.duration - 2 ? Math.max(0, f.snippetStart) : 0;
      const winEnd = Math.min(video.duration - 0.15, base + Math.max(8, f.extractSeconds));

      if (!videoSeekedInitial) {
        videoSeekedInitial = true;
        const initTime = f.playing ? Math.min(winEnd, base + f.telemetry.time) : base;
        if (Math.abs(video.currentTime - initTime) > 0.35) {
          try {
            video.currentTime = initTime;
          } catch {
            // Ignore seek race before buffer ready
          }
        }
      } else if (f.playing) {
        const target = Math.min(winEnd, base + f.telemetry.time);
        if (Math.abs(video.currentTime - target) > 0.55) {
          try {
            video.currentTime = target;
          } catch {
            // Ignore seek race
          }
        }
      } else if (video.currentTime < base - 0.15 || video.currentTime >= winEnd) {
        try {
          video.currentTime = base;
        } catch {
          // Ignore seek race
        }
      }
    }

    return hasFrame;
  }

  return {
    group,
    radius: DIRECT_RADIUS,

    update(dt: number, elapsed: number, weight: number, f: Frame): void {
      latestFrame = f;
      const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
      const visible = weight > 0.004;
      group.visible = visible;
      if (!visible) {
        if (!video.paused) video.pause();
        return;
      }

      syncCoverTexture(f);
      const hasVideo = syncVideoStream(safeDt, weight, f);

      const snapPose = dt === 0 || f.paused;
      const t = f.telemetry;
      const live = t.live;
      const effTime = f.reduced ? 0 : elapsed;
      const progress = clamp(t.progress, 0, 1);
      const styleInt = cutStyleToInt(f.cutStyle);

      // Detect cutStyle button switch -> trigger immediate choreography pulse & sparks
      if (prevCutStyle !== -1 && styleInt !== prevCutStyle) {
        localCutPulse = 1;
        whipDir = -whipDir;
        if (!f.reduced && weight > 0.35) {
          shotGroups[activeShot].getWorldPosition(tmpShotWorld);
          emitSparks(tmpShotWorld.x, tmpShotWorld.y, tmpShotWorld.z + 0.08, CUT_HEX[styleInt], 20, 1.1);
        }
      }
      prevCutStyle = styleInt;

      // Advance active cinema shot cleanly on live bar/beat progression when playing
      if (live > 0.02) {
        const beatBucket = Math.floor(progress * SHOT_COUNT * 2);
        if (beatBucket !== prevBeatBucket) {
          prevBeatBucket = beatBucket;
          activeShot = Math.min(SHOT_COUNT - 1, Math.floor(progress * SHOT_COUNT));
          localCutPulse = 0.85;
          whipDir = -whipDir;
        }
      }

      if (localCutPulse > 0.001) {
        localCutPulse *= Math.exp(-5.4 * safeDt);
        if (localCutPulse < 0.002) localCutPulse = 0;
      }

      const cutPulse = clamp(Math.max(f.cutPulse, localCutPulse), 0, 1);

      // Carried join: fan out from Ch 4 Studio (3.26->3.94), converge into Ch 6 Own (4.24->4.86)
      const enterW = smooth01(3.26, 3.94, f.scroll);
      const exitT = smooth01(4.24, 4.86, f.scroll);
      const fanAmount = enterW * (1 - exitT * 0.78);
      const rootScale = lerp(0.45, 1.0, enterW) * (1 - exitT * 0.25) * (0.45 + 0.55 * weight);
      group.scale.setScalar(rootScale);

      // Smooth fade on housing & rail beam materials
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

      // Real 3D Cut-Style Choreography on the Cinema Arc
      const targetWhipX =
        styleInt === 1 && !f.reduced ? whipDir * cutPulse * 0.36 : 0;
      const targetWhipBank =
        styleInt === 1 && !f.reduced ? -whipDir * cutPulse * 0.14 : 0;
      whipOffset = snapPose ? targetWhipX : settle(whipOffset, targetWhipX, 16, safeDt);
      whipBank = snapPose ? targetWhipBank : settle(whipBank, targetWhipBank, 15, safeDt);

      arcGroup.position.set(whipOffset, 0, 0);
      arcGroup.rotation.set(
        -0.02 - (f.reduced ? 0 : f.pointerY * 0.05),
        f.reduced ? 0 : f.pointerX * 0.08,
        whipBank,
      );

      // Update all 5 cinema glass frames (active hero plate ~1.48x flanking width!)
      const stepLambda = styleInt === 0 ? 34 : 16;
      const punchKick = styleInt === 2 ? clamp(cutPulse + t.subKick * live * 0.65, 0, 1.15) : 0;

      for (let i = 0; i < SHOT_COUNT; i++) {
        const slot = SHOT_SLOTS[i];
        const isAct = i === activeShot ? 1 : 0;
        shotActiveSmooth[i] = snapPose
          ? isAct
          : settle(shotActiveSmooth[i], isAct, stepLambda, safeDt);

        const act = shotActiveSmooth[i];

        const cutAdvanceZ =
          styleInt === 0
            ? act * (0.34 + cutPulse * 0.08)
            : styleInt === 1
              ? act * 0.3
              : act * (0.32 + punchKick * 0.34) - (1 - act) * punchKick * 0.1;

        // Flanking scale = 0.88, Active hero scale = 1.31 (~1.49x flanking width for crisp readability!)
        const targetScale =
          styleInt === 2
            ? lerp(0.88, 1.31 + punchKick * 0.12, act)
            : lerp(0.88, 1.31, act);

        shotZSmooth[i] = snapPose
          ? slot.z + cutAdvanceZ
          : settle(shotZSmooth[i], slot.z + cutAdvanceZ, stepLambda, safeDt);
        shotScaleSmooth[i] = snapPose
          ? targetScale
          : settle(shotScaleSmooth[i], targetScale, stepLambda, safeDt);

        const sGroup = shotGroups[i];
        const floatY = f.reduced ? 0 : Math.sin(effTime * 1.15 + i * 1.1) * 0.016;
        sGroup.position.set(
          slot.x * fanAmount,
          slot.y + act * 0.08 + floatY,
          shotZSmooth[i] * fanAmount + (1 - fanAmount) * (-0.06 * i),
        );
        sGroup.rotation.set(
          0,
          slot.rotY * fanAmount + (styleInt === 1 ? whipBank * 0.65 : 0),
          0,
        );
        sGroup.scale.setScalar(shotScaleSmooth[i]);

        const u = shotMats[i].uniforms;
        u.uVideoTex.value = hasVideo ? videoTex : fallbackTex;
        u.uHasVideo.value = hasVideo ? 1 : 0;
        u.uActive.value = act;
        u.uCutStyle.value = styleInt;
        u.uCutPulse.value = cutPulse;
        u.uBeatPhase.value = t.songPhase;
        u.uSubKick.value = t.subKick;
        u.uLive.value = live;
        u.uTime.value = effTime;
        u.uAlpha.value = weight;
        shotMats[i].depthWrite = wantDepthWrite;
      }

      // Update Beat-Locked Timeline Rail, Bar Markers & Playhead Cursor
      const railW = weight * (1 - exitT * 0.9);
      railGroup.visible = railW > 0.01;
      railGroup.position.set(0, RAIL_Y - (1 - enterW) * 0.25, 0.08);

      const accentR = styleInt === 2 ? 1.85 : 0.08;
      const accentG = styleInt === 0 ? 2.4 : styleInt === 1 ? 1.55 : 0.12;
      const accentB = styleInt === 1 ? 2.1 : styleInt === 2 ? 1.25 : 0.62;

      const cursorX = -HALF_RAIL + progress * RAIL_SPAN;
      cursorGroup.position.set(cursorX, 0.06, 0);
      const curGain = 0.72 + cutPulse * 0.9 + t.subKick * live * 0.75;
      cursorMat.color.setRGB(accentR * curGain, accentG * curGain, accentB * curGain);
      cursorMat.opacity = clamp(railW * 0.95, 0, 0.98);
      beamMat.color.setRGB(accentR * 0.8, accentG * 0.8, accentB * 0.8);
      beamMat.opacity = clamp(railW * (0.28 + cutPulse * 0.45 + live * 0.2), 0, 0.85);

      const headMarker = progress * (MARKER_COUNT - 1);
      for (let i = 0; i < MARKER_COUNT; i++) {
        const isMajor = i % 4 === 0;
        const dist = Math.abs(i - headMarker);
        const prox = Math.max(0, 1 - dist / 2.2);
        const lit = prox * (0.65 + live * 0.9 + cutPulse * 0.6);
        tmpColor.setRGB(
          lerp(isMajor ? 0.22 : 0.1, accentR * 0.85, lit),
          lerp(isMajor ? 0.52 : 0.24, accentG * 0.85, lit),
          lerp(isMajor ? 0.36 : 0.18, accentB * 0.85, lit),
        );
        markersInst.setColorAt(i, tmpColor);
      }
      if (markersInst.instanceColor) markersInst.instanceColor.needsUpdate = true;
      markerMat.opacity = clamp(railW * 0.88, 0, 0.95);
    },

    onClick(raycaster: Raycaster): boolean {
      if (!group.visible) return false;
      tmpHits.length = 0;
      raycaster.intersectObjects(hitTargets, false, tmpHits);
      if (tmpHits.length === 0) return false;

      const idx = tmpHits[0].object.userData.shotIndex;
      if (typeof idx !== 'number' || idx < 0 || idx >= SHOT_COUNT) return false;

      activeShot = idx;
      localCutPulse = 1;
      whipDir = -whipDir;
      const styleInt = cutStyleToInt(latestFrame?.cutStyle ?? 'cut');
      cb.onSeek(SHOT_SLOTS[idx].seekRatio, true);
      if (!latestFrame?.reduced) {
        emitSparks(
          tmpHits[0].point.x,
          tmpHits[0].point.y,
          tmpHits[0].point.z + 0.08,
          CUT_HEX[styleInt],
          18,
          1.0,
        );
      }
      return true;
    },

    dispose(): void {
      disposed = true;
      coverLoadSeq++;
      video.removeEventListener('timeupdate', onVideoTimeUpdate);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
      videoTex.dispose();

      if (coverTex) {
        coverTex.dispose();
        coverTex = null;
      }
      fallbackTex.dispose();
      plateGeo.dispose();
      housingGeo.dispose();
      housingMat.dispose();
      for (let i = 0; i < shotMats.length; i++) {
        shotMats[i].dispose();
      }
      railBeamGeo.dispose();
      railBeamMat.dispose();
      markerGeo.dispose();
      markerMat.dispose();
      cursorBladeGeo.dispose();
      cursorMat.dispose();
      beamGeo.dispose();
      beamMat.dispose();
    },
  };
}
