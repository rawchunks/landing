/**
 * Restrained pmndrs/postprocessing EffectComposer (HalfFloatType).
 *
 * Pass 1 (Desktop & High Mobile, dynamically toggleable by frame-time governor):
 *   Selective HDR Mipmap Bloom (luminanceThreshold 0.95, smoothing 0.04, intensity 0.32).
 * Pass 2 (All Tiers — single merged full-screen triangle EffectPass):
 *   1. Custom Seam Effect:
 *      - <= 0.018 24fps quantized IGN grain (kills 8-bit dark banding, preserves pure #000000)
 *      - 0.20 soft studio vignette
 *      - Velocity/gesture-gated 3-tap Beer-Lambert CMY seam splice (print/06):
 *        STRICTLY 0.0 at rest and 0.0 under prefers-reduced-motion, WCAG 2.3.1 safe!
 *   2. ToneMappingEffect({ mode: ToneMappingMode.AGX }) — always last.
 *
 * Attribution:
 * - Beer-Lambert CMY overprint adapted from glsl-studies/print/06 — MIT (2026 Gokay Aydogan).
 * - Interleaved Gradient Noise (IGN) — Jorge Jimenez (SIGGRAPH 2014).
 */

import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectAttribute,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import {
  HalfFloatType,
  Uniform,
  type Camera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { settle, type Frame } from './bridge';
import { tune } from './tune';

const SEAM_FRAGMENT = /* glsl */ `
uniform float uSeam;
uniform float uTime;
uniform float uGrain;
uniform float uVignette;

float seamHash(float n) {
  n = fract(n * 0.1031);
  n *= n + 33.33;
  n *= n + n;
  return fract(n);
}

// Jorge Jimenez — Interleaved Gradient Noise (SIGGRAPH 2014)
float seamIgn(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 col = inputColor.rgb;

  // Velocity / scratch-gated 3-tap Beer-Lambert CMY splice (strictly 0.0 at rest!)
  float s = clamp(uSeam, 0.0, 1.0);
  if (s > 0.002) {
    // 15fps quantized sparse horizontal tracking slip (<= 1.2% UV, zero full-screen strobe)
    float qt = floor(uTime * 15.0);
    float bandIdx = floor(uv.y * 20.0);
    float bandGate = seamHash(bandIdx * 13.7 + qt * 7.3);
    float sliceMask = step(1.0 - s * 0.24, bandGate);
    float dir = seamHash(bandIdx * 29.1 + qt * 3.1) * 2.0 - 1.0;
    vec2 baseUv = vec2(clamp(uv.x + dir * sliceMask * s * 0.012, 0.0, 1.0), uv.y);

    // 3 non-collinear CMY misregistration offsets (print/06)
    float shift = s * 0.0045;
    vec2 uvC = clamp(baseUv + vec2(-shift, shift * 0.35), vec2(0.0), vec2(1.0));
    vec2 uvM = clamp(baseUv + vec2(shift * 0.9, -shift * 0.45), vec2(0.0), vec2(1.0));
    vec2 uvY = clamp(baseUv + vec2(shift * 0.3, shift * 0.55), vec2(0.0), vec2(1.0));

    vec3 tapC = texture2D(inputBuffer, uvC).rgb;
    vec3 tapM = texture2D(inputBuffer, uvM).rgb;
    vec3 tapY = texture2D(inputBuffer, uvY).rgb;

    // Beer-Lambert subtractive channel separation weighted cleanly for linear HDR
    vec3 separated = vec3(
      mix(tapM.r, tapY.r, 0.35),
      mix(tapC.g, tapY.g, 0.50),
      mix(tapC.b, tapM.b, 0.40)
    );
    col = mix(col, separated, clamp(s * 0.78, 0.0, 0.78));
  }

  // Soft studio vignette (0.20 darkness)
  vec2 centered = (uv - 0.5) * 2.0;
  float r2 = dot(centered, centered);
  col *= 1.0 - uVignette * smoothstep(0.28, 1.45, r2);

  // 24fps quantized IGN micro-grain (<= 0.018): kills dark gradient banding while
  // keeping pure #000000 void pixels truly jet-black!
  float gStep = floor(uTime * 24.0);
  float noise = seamIgn(gl_FragCoord.xy + vec2(gStep * 11.3, gStep * 7.1)) - 0.5;
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float darkGuard = smoothstep(0.0004, 0.014, lum);
  col = max(col + noise * uGrain * darkGuard, vec3(0.0));

  outputColor = vec4(col, inputColor.a);
}
`;

export class Seam extends Effect {
  constructor() {
    super('Seam', SEAM_FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform<number>>([
        ['uSeam', new Uniform(0)],
        ['uTime', new Uniform(0)],
        ['uGrain', new Uniform(0.016)],
        ['uVignette', new Uniform(0.20)],
      ]),
    });
  }

  public setParams(seam: number, time: number, grain: number, vignette: number): void {
    const uSeam = this.uniforms.get('uSeam');
    const uTime = this.uniforms.get('uTime');
    const uGrain = this.uniforms.get('uGrain');
    const uVig = this.uniforms.get('uVignette');
    if (uSeam) uSeam.value = seam;
    if (uTime) uTime.value = time;
    if (uGrain) uGrain.value = grain;
    if (uVig) uVig.value = vignette;
  }
}

export class Post {
  public readonly composer: EffectComposer;
  private readonly bloom: BloomEffect;
  private readonly bloomPass: EffectPass;
  private readonly seam: Seam;
  private readonly finalPass: EffectPass;
  private smoothSeam = 0;

  constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    isCoarse: boolean,
    lowTier = false,
  ) {
    this.composer = new EffectComposer(renderer, {
      frameBufferType: HalfFloatType,
      multisampling: isCoarse ? 0 : 4,
    });

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    // Pass 1: Selective HDR Mipmap Bloom (disabled cleanly on Low/Governor tier)
    this.bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.95,
      luminanceSmoothing: 0.04,
      intensity: 0.32,
      levels: isCoarse ? 4 : 5,
    });
    this.bloomPass = new EffectPass(camera, this.bloom);
    this.bloomPass.enabled = !lowTier;
    this.composer.addPass(this.bloomPass);

    // Pass 2: Single merged EffectPass (Seam CMY/grain/vignette + AgX ToneMapping last)
    this.seam = new Seam();
    const toneMapping = new ToneMappingEffect({
      mode: ToneMappingMode.AGX,
    });
    this.finalPass = new EffectPass(camera, this.seam, toneMapping);
    this.composer.addPass(this.finalPass);
  }

  public isBloomEnabled(): boolean {
    return this.bloomPass.enabled;
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomPass.enabled = enabled;
  }

  public setSize(width: number, height: number): void {
    this.composer.setSize(Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)));
  }

  public update(dt: number, elapsed: number, f: Frame): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

    if (f.reduced) {
      this.smoothSeam = 0;
    } else {
      // Strictly velocity, scratch & whip-pan gesture gated — settles cleanly to 0.0 at rest!
      const velDrive = Math.min(1, Math.abs(f.velocity) * 0.24);
      const scratchDrive = Math.min(0.85, Math.abs(f.discScratchVel) * 0.16);
      const whipDrive = f.cutStyle === 'whip' ? Math.min(0.6, f.cutPulse * 0.45) : 0;
      const rawTarget = Math.min(1, Math.max(velDrive, scratchDrive, whipDrive) * tune.seamGain);
      const target = rawTarget < 0.025 ? 0 : rawTarget;
      // Smooth rise + crisp <=320ms decay guarantees zero harsh WCAG flashing
      const lambda = target > this.smoothSeam ? 18 : 11;
      this.smoothSeam = settle(this.smoothSeam, target, lambda, safeDt);
      if (this.smoothSeam < 0.002) this.smoothSeam = 0;
    }

    this.bloom.intensity = tune.bloomIntensity;
    this.seam.setParams(
      this.smoothSeam,
      f.reduced ? 0 : elapsed,
      tune.grain,
      tune.vignette,
    );
  }

  public render(dt: number): void {
    this.composer.render(dt);
  }

  public dispose(): void {
    this.composer.dispose();
  }
}
