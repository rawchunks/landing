import React, { useEffect, useRef } from 'react';
import '../anatomy/iso.css';
import data from '../anatomy/core.json';
import { TURN, type TurnController } from '../anatomy/turn.mjs';
import { GLSL_TURN, glLayer, glslPose } from '../anatomy/gl.mjs';
import { player } from '../lib/audio';
import { useStudio } from '../lib/studio';

const GLD = data.gl;
const VIEW: [number, number] = [data.width, data.height];

const DISC_FRAG = `${glslPose('Core')}
uniform vec4 uPulse;
uniform float uSpin;

const float FACE_Z = ${GLD.faceZ.toFixed(3)};
const float FACE_R = ${GLD.faceR.toFixed(3)};
const float HUB_R = ${GLD.hubR.toFixed(3)};

void main() {
  vec2 vb = viewOf(gl_FragCoord.xy);
  float px = pixelOf() / uCam.z;
  vec3 p = onFloor(vb, FACE_Z);
  vec3 q = toCore(p);
  float r = length(q.xy);

  float outer = 1.0 - smoothstep(FACE_R - 1.2 - 0.7 * px, FACE_R - 0.3 + 0.7 * px, r);
  float inner = smoothstep(HUB_R + 0.2 - 0.7 * px, HUB_R + 1.4 + 0.7 * px, r);
  float disc = outer * inner;
  if (disc <= 0.001) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float rn = clamp((r - HUB_R) / max(1.0, FACE_R - HUB_R), 0.0, 1.0);
  float ang = atan(q.y, q.x);
  vec2 dir = q.xy / max(r, 0.001);

  // Smooth concentric harmonic grooves driven by the 4 stems
  float g = smoothstep(-0.15, 0.88, sin(r * 5.8 - uTime * 1.8));
  g = mix(0.26, 1.0, g * g);

  float w1 = 0.5 + 0.5 * sin(ang * 3.0 + r * 0.26 - uTime * 2.2);
  float w2 = 0.5 + 0.5 * cos(ang * 5.0 - r * 0.18 + uTime * 1.6);
  float n = noise3(vec3(dir * 3.2, r * 0.09 - uTime * 0.5));

  float bVoc = window(rn, 0.72, 0.96, 0.07) * (0.4 + 0.6 * uPulse.x);
  float bDrm = window(rn, 0.46, 0.72, 0.07) * (0.45 + 0.55 * uPulse.y);
  float bBas = window(rn, 0.22, 0.48, 0.07) * (0.4 + 0.6 * uPulse.z);
  float bSyn = window(rn, 0.02, 0.24, 0.06) * (0.35 + 0.65 * uPulse.w);

  vec3 col =
    vec3(0.0, 0.8, 1.0) * bVoc * (0.45 + 0.55 * w1) +
    vec3(0.0, 1.0, 0.255) * bDrm * (0.55 + 0.45 * w2) +
    vec3(1.0, 0.0, 0.627) * bBas * (0.45 + 0.55 * n) +
    vec3(1.0, 0.667, 0.0) * bSyn * 0.65;

  // Sweep radar highlight rotating subtly with spin
  float radar = pow(max(0.0, 0.5 + 0.5 * cos(ang - uSpin * 0.01745)), 8.0);
  col += vec3(0.0, 1.0, 0.255) * radar * 0.32 * (0.4 + 0.6 * uPulse.y);

  col = tonemap(col * g * disc, 1.25);
  float a = max(col.r, max(col.g, col.b));
  float dither = (hash12(gl_FragCoord.xy) - 0.5) / 255.0 * smoothstep(0.0, 1.5 / 255.0, a);
  gl_FragColor = clamp(vec4(col, a) + vec4(dither), 0.0, 1.0);
}`;

const BEACON_FRAG = `${GLSL_TURN}
uniform vec2 uTipVb;
uniform float uPulse;

void main() {
  vec2 vb = viewOf(gl_FragCoord.xy);
  float px = uView.x / uCanvas.x;
  float d = length(vb - uTipVb);

  float halo = exp(-pow(d / (7.5 + 3.5 * uPulse), 2.0)) * (0.48 + 0.42 * uPulse);
  float core = 1.0 - smoothstep(0.9 * px, 2.6 * px, d);
  vec3 col = vec3(0.0, 1.0, 0.255) * halo + vec3(0.88, 1.0, 0.92) * core * 0.95;

  float a = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
  vec2 edge = smoothstep(vec2(0.0), vec2(12.0), vb) * smoothstep(uView, uView - vec2(12.0), vb);
  float mask = edge.x * edge.y * (1.0 - coverOf(vb, 0.7 * px));
  col *= mask;
  a *= mask;

  float dither = (hash12(gl_FragCoord.xy) - 0.5) / 255.0 * smoothstep(0.0, 1.5 / 255.0, a);
  gl_FragColor = clamp(vec4(col, a) + vec4(dither), 0.0, 1.0);
}`;

export const Core: React.FC = () => {
  const { paused } = useStudio();
  const stageRef = useRef<HTMLDivElement>(null);
  const discGlRef = useRef<HTMLCanvasElement>(null);
  const beaconGlRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef({ paused });
  const kickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    stateRef.current = { paused };
    kickRef.current?.();
  }, [paused]);

  useEffect(() => {
    const el = stageRef.current;
    const discCanvas = discGlRef.current;
    const beaconCanvas = beaconGlRef.current;
    if (!el) return;

    const follow = (values: Record<string, number>) => ({
      ...values,
      ring: -(values.core ?? 0) * 1.5,
    });

    let angle = 24;
    let target = 24;
    let clock = 1.4;
    let last = 0;
    let frame = 0;
    let visible = true;
    let dragging = false;
    let dragStart = 0;
    let dragTarget = 0;
    let dragId = -1;

    const discGl = discCanvas
      ? glLayer({
          canvas: discCanvas,
          fragment: DISC_FRAG,
          view: VIEW,
          camera: GLD.camera,
          uniforms: ['uPulse', 'uSpin', 'uCoreX', 'uCoreY', 'uCoreZ', 'uCoreT'],
        })
      : null;

    const beaconGl =
      discGl && beaconCanvas
        ? glLayer({
            canvas: beaconCanvas,
            fragment: BEACON_FRAG,
            view: VIEW,
            camera: GLD.camera,
            uniforms: ['uTipVb', 'uPulse', 'uCoverEdge', 'uCoverCount'],
          })
        : null;

    let ctrl: TurnController | null = null;

    const paint = () => {
      if (!ctrl || !discGl || !beaconGl) return;
      const lvl = player.levels(clock);
      const poseU = TURN.poseUniforms(ctrl, 'core', 'uCore');
      discGl.draw(
        {
          ...poseU,
          uPulse: [lvl.voc, lvl.drm, lvl.bas, lvl.syn],
          uSpin: angle,
        },
        clock,
      );
      const tip = ctrl.anchor('core', GLD.tip as [number, number, number], [0, 0, 1]);
      const cover = TURN.cover(ctrl, [GLD.tipPart], { layers: ['spire'] });
      beaconGl.draw(
        {
          ...cover,
          uTipVb: tip.screen,
          uPulse: lvl.drm,
        },
        clock,
      );
    };

    ctrl = TURN.mount(el, data.turn, {
      follow,
      onFrame: () => paint(),
    });

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
      last = now;
      const calm = stateRef.current.paused;
      if (!calm) {
        clock += dt;
        if (!dragging) {
          target += 14 * dt;
        }
      }
      const ease = calm ? 1 : 1 - Math.exp(-dt / 0.14);
      angle += (target - angle) * ease;
      ctrl?.set({ core: angle });
      frame = visible && !calm ? requestAnimationFrame(tick) : 0;
    };

    const run = () => {
      if (!frame && visible && !stateRef.current.paused) {
        last = 0;
        frame = requestAnimationFrame(tick);
      }
    };

    kickRef.current = () => {
      if (stateRef.current.paused) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else {
        run();
      }
    };

    const onDown = (e: PointerEvent) => {
      if (!ctrl || e.button !== 0) return;
      dragging = true;
      dragId = e.pointerId;
      dragStart = ctrl.angleAt(e.clientX, e.clientY, GLD.faceZ, 'core');
      dragTarget = target;
      el.setAttribute('data-drag', '');
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    const onMove = (e: PointerEvent) => {
      if (!dragging || !ctrl || e.pointerId !== dragId) return;
      target = dragTarget + (ctrl.angleAt(e.clientX, e.clientY, GLD.faceZ, 'core') - dragStart);
      if (stateRef.current.paused) {
        angle = target;
        ctrl.set({ core: angle });
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== dragId) return;
      dragging = false;
      el.removeAttribute('data-drag');
      try {
        el.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    const onCv = (e: Event) => {
      visible = !(e as Event & { skipped?: boolean }).skipped;
      if (visible) run();
      else {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    el.addEventListener('contentvisibilityautostatechange', onCv);

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[entries.length - 1]?.isIntersecting ?? false;
        if (visible) run();
        else {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      },
      { rootMargin: '100px 0px' },
    );
    io.observe(el);

    ctrl.set({ core: angle });
    run();

    return () => {
      kickRef.current = null;
      cancelAnimationFrame(frame);
      io.disconnect();
      el.removeEventListener('contentvisibilityautostatechange', onCv);
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      ctrl?.destroy();
    };
  }, []);

  return (
    <div className="iso rc-hero-core" data-theme="dark">
      <style>{data.css}</style>
      <div
        ref={stageRef}
        className="iso-stage iso-turn rc-core-stage"
        aria-label="Rawchunks 3D Signal Core"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="iso-svg"
          viewBox={`0 0 ${data.width} ${data.height}`}
          role="img"
          aria-label="3D isometric Rawchunks acoustic signal monolith"
          dangerouslySetInnerHTML={{ __html: data.back }}
        />
        <div className="rc-layer-slot" dangerouslySetInnerHTML={{ __html: data.layers.disc }} />
        <canvas ref={discGlRef} className="iso-layer rc-gl" aria-hidden="true" />
        <div className="rc-layer-slot" dangerouslySetInnerHTML={{ __html: data.layers.spire }} />
        <canvas ref={beaconGlRef} className="iso-layer rc-gl" aria-hidden="true" />
        {data.front ? (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="iso-svg iso-layer"
            viewBox={`0 0 ${data.width} ${data.height}`}
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: data.front }}
          />
        ) : null}
      </div>
    </div>
  );
};
