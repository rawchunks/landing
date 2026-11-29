/**
 * Imperative single-context WebGL2 Stage mounted once on <canvas>.
 *
 * Responsibilities:
 * - Single WebGLRenderer (outputColorSpace: SRGBColorSpace, toneMapping: NoToneMapping
 *   since Post owns ToneMappingMode.AGX).
 * - Zero-KB procedural RoomEnvironment PMREM bake customized with 2 matte-black
 *   negative-fill flags (rgb ~0.02) + 3 sculptural directional/rim studio lights.
 * - Orchestrates Backdrop (-100), Rig (Chaikin + NDC safe-zone), 5 chapter sculptures
 *   (offscreen culled via visible = false when abs(scroll - i) > 1.05), Sparks, and Post.
 * - 45-frame rolling EMA frame-time governor (steps down DPR -> backdrop octaves -> Bloom).
 * - Suspends rAF cleanly on document.hidden or paused; recovers on webglcontextlost/restored.
 * - Routes window pointer/click/dblclick (ignoring UI overlays) with horizontal-lock touch
 *   gating so native mandatory vertical snap-scroll never gets hijacked, plus gentle
 *   permission-free device orientation parallax (<= +-3.5 deg).
 */

import {
  AmbientLight,
  Color,
  DirectionalLight,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { player } from '../lib/audio';
import { Backdrop } from './backdrop';
import { frame, type ChapterMesh, type StageCallbacks } from './bridge';
import { clamp, lerp, Rig, smooth01 } from './camera';
import { createCreate } from './create';
import { createDirect } from './direct';
import { createDisc } from './disc';
import { createOwn } from './own';
import { Post } from './post';
import { createSculpt } from './sculpt';
import { Sparks } from './sparks';
import { createStems } from './stems';
import { mountTune, tune } from './tune';

const UI_IGNORE_SELECTOR = '[data-ui], .header, .rail, .deck, .footer, button, a, input';

function detectCoarse(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

function detectLowTier(isCoarse: boolean): boolean {
  if (!isCoarse || typeof navigator === 'undefined') return false;
  const cores = navigator.hardwareConcurrency || 8;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  return cores <= 4 || mem <= 4;
}

function isUiTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest(UI_IGNORE_SELECTOR) !== null;
}

export class Stage {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly backdrop: Backdrop;
  private readonly rig: Rig;
  private readonly sparks: Sparks;
  private readonly post: Post;
  private readonly chapters: readonly ChapterMesh[];

  private readonly keyLight: DirectionalLight;
  private readonly acidRim: DirectionalLight;
  private readonly cyanRim: DirectionalLight;

  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();

  private readonly isCoarse: boolean;
  private readonly lowTier: boolean;
  private currentDpr: number;
  private width = 1280;
  private height = 720;

  private envTarget: WebGLRenderTarget | null = null;
  private unmountTune: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private rafId = 0;
  private staticRafId = 0;
  private lastTs = 0;
  private elapsed = 0;
  private paused = false;
  private hidden = false;
  private contextLost = false;
  private disposed = false;

  // 45-frame rolling EMA frame-time governor state
  private emaMs = 16.0;
  private warmupFrames = 0;
  private slowAccumS = 0;
  private govStep = 0;

  // Pointer & horizontal-lock gesture state (zero per-event allocations)
  private activeDragChapter: ChapterMesh | null = null;
  private pendingTouch = false;
  private pointerDownId = -1;
  private downX = 0;
  private downY = 0;
  private downTime = 0;
  private dragMoved = false;

  constructor(canvas: HTMLCanvasElement, callbacks: StageCallbacks) {
    this.canvas = canvas;
    this.isCoarse = detectCoarse();
    this.lowTier = detectLowTier(this.isCoarse);

    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.currentDpr = Math.min(nativeDpr, this.lowTier ? 1.0 : this.isCoarse ? 1.5 : 2.0);

    this.renderer = new WebGLRenderer({
      canvas,
      antialias: !this.isCoarse,
      powerPreference: this.isCoarse ? 'default' : 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.shadowMap.enabled = false;
    this.renderer.setPixelRatio(this.currentDpr);

    this.scene = new Scene();
    this.scene.background = new Color(0x000000);

    this.camera = new PerspectiveCamera(32, 16 / 9, 0.1, 120);
    this.camera.position.set(0, 2.5, 6);

    // Sculptural negative-fill studio lighting (max 3 directional lights + soft ambient)
    const ambient = new AmbientLight(0x8aa0b8, 0.14);
    this.scene.add(ambient);

    this.keyLight = new DirectionalLight(0xf5f8ff, tune.keyIntensity);
    this.keyLight.position.set(4.2, 6.2, 5.0);
    this.scene.add(this.keyLight);

    this.acidRim = new DirectionalLight(0x00ff41, tune.rimIntensity);
    this.acidRim.position.set(-6.5, 3.2, -4.5);
    this.scene.add(this.acidRim);

    this.cyanRim = new DirectionalLight(0x00ccff, tune.rimIntensity * 0.85);
    this.cyanRim.position.set(6.0, 2.2, -5.0);
    this.scene.add(this.cyanRim);

    // Bake procedural RoomEnvironment PMREM with 2 matte-black negative-fill flags (0 KB HDR)
    this.bakeEnvironment();

    // Single-context stripped 4-mode Lumenshaders backdrop (-100)
    this.backdrop = new Backdrop(this.isCoarse);
    this.scene.add(this.backdrop.mesh);

    // Zero-GC Chaikin + NDC safe-zone camera rig
    this.rig = new Rig();

    // Event-gated single-draw-call transient spark pool (+12)
    this.sparks = new Sparks(this.isCoarse);
    this.scene.add(this.sparks.mesh);

    // 6 Chapter hero sculptures: SIGNAL -> CREATE -> STEMS -> STUDIO -> DIRECT -> OWN
    this.chapters = [
      createDisc(callbacks),
      createCreate(callbacks),
      createStems(callbacks),
      createSculpt(callbacks, this.renderer),
      createDirect(callbacks),
      createOwn(callbacks),
    ];
    for (let i = 0; i < this.chapters.length; i++) {
      this.chapters[i].group.visible = i === 0;
      this.scene.add(this.chapters[i].group);
    }

    // HalfFloat EffectComposer (Selective HDR Bloom + Merged Seam CMY/IGN/Vignette + AgX)
    this.post = new Post(this.renderer, this.scene, this.camera, this.isCoarse, this.lowTier);

    // Initial sizing & warm async shader compile
    this.resize();
    if (typeof this.renderer.compileAsync === 'function') {
      void this.renderer.compileAsync(this.scene, this.camera).catch(() => {
        // Ignore teardown race
      });
    }

    // Optional dev-only ?tune HUD (0 B in prod)
    this.unmountTune = mountTune(this.renderer);

    // Lifecycle, pointer, gyro & context listeners
    this.hidden = typeof document !== 'undefined' && document.hidden;
    this.paused = frame.paused;
    this.bindEvents();

    // Render initial settled frame immediately, then start loop if active
    this.stepFrame(0.016);
    this.syncLoop();
  }

  private bakeEnvironment(): void {
    if (this.envTarget) {
      this.envTarget.dispose();
      this.envTarget = null;
    }

    const pmrem = new PMREMGenerator(this.renderer);
    const envScene = new RoomEnvironment();

    // 2 matte-black negative-fill studio flags (linear ~0.02) for stark chrome/vinyl contrast
    const flagGeo = new PlaneGeometry(5.5, 4.2);
    const flagMat = new MeshBasicMaterial({ color: 0x060606, side: DoubleSide });

    const flagL = new Mesh(flagGeo, flagMat);
    flagL.position.set(-3.4, 1.6, 3.8);
    flagL.lookAt(0, 0, 0);
    envScene.add(flagL);

    const flagR = new Mesh(flagGeo, flagMat);
    flagR.position.set(3.8, 1.2, 3.4);
    flagR.lookAt(0, 0, 0);
    envScene.add(flagR);

    this.envTarget = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.58;

    flagGeo.dispose();
    flagMat.dispose();
    envScene.dispose();
    pmrem.dispose();
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    frame.paused = paused;
    this.syncLoop();
  }

  public resize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth || 1280);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight || 720);
    this.width = w;
    this.height = h;

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.setSize(w, h, false);
    this.backdrop.setSize(w * this.currentDpr, h * this.currentDpr);
    this.post.setSize(w, h);

    // Re-render one frame immediately if paused so layout resize never leaves stale stretch
    if (this.paused && !this.hidden && !this.contextLost) {
      this.stepFrame(0.016);
    }
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.resize, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibility);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.resize);
      this.resizeObserver.observe(this.canvas);
    }

    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);

    // Attach pointer/click listeners on window (ignoring DOM HUD elements) so .snap-container
    // overlays coexist seamlessly with 3D raycasting & horizontal-lock drags
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this.onPointerUp, { passive: true });
    window.addEventListener('dblclick', this.onDoubleClick);

    // Passive permission-free device orientation (never triggers iOS permission popups)
    if (typeof DeviceOrientationEvent !== 'undefined') {
      window.addEventListener('deviceorientation', this.onDeviceOrientation, { passive: true });
    }
    // Capture scroll while Motion Pause is active so each chapter renders its static pose once
    window.addEventListener('scroll', this.onPausedScroll, { passive: true, capture: true });
  }

  private readonly onPausedScroll = (): void => {
    if (this.disposed || this.hidden || this.contextLost) return;
    if (!this.paused && !frame.paused) return;
    if (this.staticRafId !== 0) return;
    this.staticRafId = requestAnimationFrame(() => {
      this.staticRafId = 0;
      if (!this.disposed && !this.hidden && !this.contextLost) {
        this.stepFrame(0);
      }
    });
  };

  private readonly onVisibility = (): void => {
    this.hidden = document.hidden;
    this.syncLoop();
  };

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.syncLoop();
  };

  private readonly onContextRestored = (): void => {
    this.contextLost = false;
    this.bakeEnvironment();
    frame.waveTex.needsUpdate = true;
    if (typeof this.renderer.compileAsync === 'function') {
      void this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    }
    this.resize();
    this.syncLoop();
  };

  private updateNdc(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(rect.width, 1);
    const h = Math.max(rect.height, 1);
    const nx = ((clientX - rect.left) / w) * 2 - 1;
    const ny = -(((clientY - rect.top) / h) * 2 - 1);
    this.ndc.set(clamp(nx, -1, 1), clamp(ny, -1, 1));
    frame.pointerX = this.ndc.x;
    frame.pointerY = this.ndc.y;
  }

  private getActiveChapter(): ChapterMesh | null {
    const idx = clamp(Math.round(this.rig.getScroll()), 0, this.chapters.length - 1);
    const ch = this.chapters[idx];
    return ch && ch.group.visible ? ch : null;
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.disposed || isUiTarget(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    this.updateNdc(e.clientX, e.clientY);
    this.pointerDownId = e.pointerId;
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.downTime = performance.now();
    this.dragMoved = false;
    frame.pointerDown = true;

    const ch = this.getActiveChapter();
    if (!ch) return;

    if (e.pointerType === 'mouse') {
      this.raycaster.setFromCamera(this.ndc, this.camera);
      if (ch.onPointerDown?.(this.raycaster, this.ndc.x, this.ndc.y)) {
        this.activeDragChapter = ch;
      }
    } else {
      // Touch/pen waits for horizontal-lock before engaging 3D drag so vertical snap stays native
      this.pendingTouch = true;
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.disposed) return;
    this.updateNdc(e.clientX, e.clientY);

    if (this.pointerDownId === e.pointerId) {
      const dx = e.clientX - this.downX;
      const dy = e.clientY - this.downY;
      if (Math.hypot(dx, dy) > 8) {
        this.dragMoved = true;
      }

      if (this.pendingTouch) {
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (absX > 10 && absX > absY * 1.25) {
          // Horizontal lock engaged! Route to active 3D chapter drag
          this.pendingTouch = false;
          const ch = this.getActiveChapter();
          if (ch) {
            this.raycaster.setFromCamera(this.ndc, this.camera);
            if (ch.onPointerDown?.(this.raycaster, this.ndc.x, this.ndc.y)) {
              this.activeDragChapter = ch;
            }
          }
        } else if (absY > 10 && absY >= absX) {
          // Vertical swipe -> yield cleanly to native mandatory snap-scrolling
          this.pendingTouch = false;
        }
      }

      if (this.activeDragChapter) {
        this.raycaster.setFromCamera(this.ndc, this.camera);
        this.activeDragChapter.onPointerMove?.(this.raycaster, this.ndc.x, this.ndc.y);
      }
      return;
    }

    // Desktop hover raycasting for active chapter (e.g. Ch 3 stem highlight, Ch 4 hover bar)
    if (e.pointerType === 'mouse' && !isUiTarget(e.target)) {
      const ch = this.getActiveChapter();
      if (ch?.onPointerMove) {
        this.raycaster.setFromCamera(this.ndc, this.camera);
        ch.onPointerMove(this.raycaster, this.ndc.x, this.ndc.y);
      }
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (this.disposed || this.pointerDownId !== e.pointerId) return;

    this.updateNdc(e.clientX, e.clientY);
    const elapsedMs = performance.now() - this.downTime;
    const wasDrag = this.dragMoved;

    frame.pointerDown = false;
    this.pointerDownId = -1;
    this.pendingTouch = false;

    if (this.activeDragChapter) {
      this.activeDragChapter.onPointerUp?.();
      this.activeDragChapter = null;
    }

    // Clean short tap/click -> trigger chapter click (play disc, toggle stem ring, etc.)
    if (!wasDrag && elapsedMs < 380 && !isUiTarget(e.target)) {
      const ch = this.getActiveChapter();
      if (ch?.onClick) {
        this.raycaster.setFromCamera(this.ndc, this.camera);
        ch.onClick(this.raycaster, this.ndc.x, this.ndc.y);
      }
    }
  };

  private readonly onDoubleClick = (e: MouseEvent): void => {
    if (this.disposed || isUiTarget(e.target)) return;
    this.updateNdc(e.clientX, e.clientY);
    const ch = this.getActiveChapter();
    if (ch?.onDoubleClick) {
      this.raycaster.setFromCamera(this.ndc, this.camera);
      ch.onDoubleClick(this.raycaster, this.ndc.x, this.ndc.y);
    }
  };

  private readonly onDeviceOrientation = (e: DeviceOrientationEvent): void => {
    if (this.disposed || frame.reduced) return;
    if (typeof e.gamma !== 'number' || typeof e.beta !== 'number') return;
    // Gentle normalized tilt (clamped inside Rig to <= +-3.5 deg parallax)
    frame.gyroX = clamp(e.gamma / 32, -1, 1);
    frame.gyroY = clamp((e.beta - 45) / 32, -1, 1);
  };

  private syncLoop(): void {
    const shouldRun =
      !this.disposed &&
      !this.hidden &&
      !this.paused &&
      !frame.paused &&
      !this.contextLost;

    if (shouldRun && this.rafId === 0) {
      this.lastTs = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    } else if (!shouldRun && this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private readonly tick = (now: number): void => {
    this.rafId = 0;
    if (this.disposed || this.hidden || this.paused || frame.paused || this.contextLost) {
      return;
    }

    const rawMs = Math.max(0.5, now - this.lastTs);
    this.lastTs = now;
    const dt = Math.min(rawMs * 0.001, 0.05);

    this.runGovernor(rawMs, dt);
    this.stepFrame(dt);

    if (!this.disposed && !this.hidden && !this.paused && !frame.paused && !this.contextLost) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  /**
   * 45-frame rolling EMA frame-time governor:
   * If avg frame time > 22ms for > 1.5s, steps down ONE lever at a time:
   *   DPR (2.0/1.5 -> 1.25 -> 1.0) -> Backdrop octaves -> Disable Bloom.
   */
  private runGovernor(rawMs: number, dt: number): void {
    if (rawMs >= 250) return;
    this.warmupFrames += 1;
    const alpha = this.warmupFrames < 45 ? 1 / this.warmupFrames : 1 / 45;
    this.emaMs = this.emaMs * (1 - alpha) + rawMs * alpha;
    tune.fps = this.emaMs > 0.1 ? 1000 / this.emaMs : 60;

    if (this.warmupFrames < 45 || this.govStep >= 4) return;

    if (this.emaMs > 22) {
      this.slowAccumS += dt;
      if (this.slowAccumS >= 1.5) {
        this.slowAccumS = 0;
        this.stepDownQuality();
      }
    } else {
      this.slowAccumS = Math.max(0, this.slowAccumS - dt * 0.5);
    }
  }

  private stepDownQuality(): void {
    if (this.currentDpr > 1.26) {
      this.currentDpr = 1.25;
      this.govStep = 1;
      this.resize();
      return;
    }
    if (this.currentDpr > 1.02) {
      this.currentDpr = 1.0;
      this.govStep = 2;
      this.resize();
      return;
    }
    if (this.govStep < 3) {
      this.govStep = 3;
      this.backdrop.setQuality(1.8);
      return;
    }
    if (this.post.isBloomEnabled()) {
      this.govStep = 4;
      this.post.setBloomEnabled(false);
    }
  }

  private stepFrame(dt: number): void {
    if (!frame.reduced) {
      this.elapsed += dt;
    }

    // 1. Sample live Web Audio 4-stem & master FFT telemetry once per frame (zero-GC)
    player.readTelemetry(frame.telemetry);
    frame.waveTex.needsUpdate = true;

    // 2. Compute smooth bounding radius across active chapters for exact safe-zone framing
    const scrollSrc = tune.overrideScroll >= 0 ? tune.overrideScroll : frame.scroll;
    const cScroll = clamp(scrollSrc, 0, this.chapters.length - 1);
    const iA = Math.min(this.chapters.length - 1, Math.floor(cScroll));
    const iB = Math.min(this.chapters.length - 1, iA + 1);
    const blendedRadius = lerp(this.chapters[iA].radius, this.chapters[iB].radius, cScroll - iA);

    // 3. Update Chaikin + analytical NDC safe-zone camera rig
    const effScroll = this.rig.update(
      this.camera,
      frame,
      dt,
      this.width,
      this.height,
      blendedRadius,
      tune.overrideScroll,
    );

    // 4. Sync studio lights with lookdev tune values
    this.keyLight.intensity = tune.keyIntensity;
    this.acidRim.intensity = tune.rimIntensity;
    this.cyanRim.intensity = tune.rimIntensity * 0.85;

    // 5. Update 4-mode Lumenshaders backdrop (-100)
    this.backdrop.update(dt, effScroll, frame);

    // 6. Offscreen chapter culling (visible = false when abs(scroll - i) > 1.05)
    for (let i = 0; i < this.chapters.length; i++) {
      const ch = this.chapters[i];
      const dist = Math.abs(effScroll - i);
      if (dist > 1.05) {
        if (ch.group.visible) {
          ch.group.visible = false;
        }
        continue;
      }
      ch.group.visible = true;
      const weight = 1 - smooth01(0.0, 1.05, dist);
      ch.update(dt, this.elapsed, weight, frame);
    }

    // 7. Update event-gated transient spark pool (+12)
    this.sparks.update(dt, frame);

    // 8. Update Post (Selective HDR Bloom + Velocity CMY Seam + AgX) and render frame
    this.post.update(dt, this.elapsed, frame);
    this.post.render(dt);

    // 9. Clean exponential decay of transient bridge impulses
    if (frame.createPulse > 0) {
      frame.createPulse *= Math.exp(-4.0 * dt);
      if (frame.createPulse < 0.002) frame.createPulse = 0;
    }
    if (frame.cutPulse > 0) {
      frame.cutPulse *= Math.exp(-5.0 * dt);
      if (frame.cutPulse < 0.002) frame.cutPulse = 0;
    }
    if (frame.splitPulse > 0) {
      frame.splitPulse *= Math.exp(-3.2 * dt);
      if (frame.splitPulse < 0.002) frame.splitPulse = 0;
    }
    if (frame.apiPulse > 0) {
      frame.apiPulse = Math.max(0, frame.apiPulse - dt * 2.2);
    }
    const padDecay = Math.exp(-6.5 * dt);
    for (let k = 0; k < 4; k++) {
      if (frame.padPulse[k] > 0) {
        frame.padPulse[k] *= padDecay;
        if (frame.padPulse[k] < 0.002) frame.padPulse[k] = 0;
      }
    }
    if (Math.abs(frame.velocity) > 0) {
      frame.velocity *= Math.exp(-9.0 * dt);
      if (Math.abs(frame.velocity) < 0.005) frame.velocity = 0;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.staticRafId !== 0) {
      cancelAnimationFrame(this.staticRafId);
      this.staticRafId = 0;
    }

    window.removeEventListener('resize', this.resize);
    window.removeEventListener('scroll', this.onPausedScroll, { capture: true });
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('dblclick', this.onDoubleClick);
    if (typeof DeviceOrientationEvent !== 'undefined') {
      window.removeEventListener('deviceorientation', this.onDeviceOrientation);
    }

    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored, false);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.unmountTune) {
      this.unmountTune();
      this.unmountTune = null;
    }

    for (let i = 0; i < this.chapters.length; i++) {
      this.chapters[i].dispose();
    }
    this.backdrop.dispose();
    this.sparks.dispose();
    this.post.dispose();

    this.scene.environment = null;
    if (this.envTarget) {
      this.envTarget.dispose();
      this.envTarget = null;
    }

    this.renderer.dispose();
  }
}
