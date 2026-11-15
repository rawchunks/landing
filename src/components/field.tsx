import React, { useEffect, useRef } from 'react';
import { player } from '../lib/audio';
import { useStudio } from '../lib/studio';

const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;

const FRAG = `precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uMouse;
uniform vec4 uEnergy;
uniform float uBpm;

float hash(vec2 p){
  p=fract(p*vec2(123.34,456.21));
  p+=dot(p,p+45.32);
  return fract(p.x*p.y);
}

float waveLine(vec2 uv, float y, float w){
  return smoothstep(w, 0.0, abs(uv.y - y));
}

void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = uv * 2.0 - 1.0;
  p.x *= uRes.x / max(1.0, uRes.y);

  float t = uTime;
  float beat = t * (uBpm / 60.0);

  // Subtle architectural frequency grid
  vec2 gridUv = uv * vec2(24.0, 14.0);
  vec2 g = abs(fract(gridUv - 0.5) - 0.5) / max(vec2(0.001), vec2(0.025, 0.025));
  float gridLine = 1.0 - min(min(g.x, g.y), 1.0);
  vec3 col = vec3(0.0, 0.16, 0.05) * gridLine * 0.16;

  // Pointer gravity pull
  float mDist = length(uv - uMouse);
  float pull = exp(-mDist * 4.5) * 0.14;

  // 4-stem oscilloscope carrier waves
  float x = uv.x * 6.28318;
  float env = smoothstep(0.0, 0.18, uv.x) * smoothstep(1.0, 0.82, uv.x);

  float yDrm = 0.48 + (sin(x * 2.0 - t * 2.2) * 0.07 + sin(x * 5.0 + t * 3.1) * 0.03) * (0.45 + uEnergy.y * 1.15) * env + pull * sin(x * 3.0);
  float yVoc = 0.54 + (sin(x * 3.0 + t * 1.6) * 0.055 + cos(x * 7.0 - t * 2.0) * 0.02) * (0.35 + uEnergy.x * 1.0) * env;
  float yBas = 0.42 + (sin(x * 1.2 - t * 1.3) * 0.065 + sin(x * 2.4 + beat * 0.5) * 0.025) * (0.4 + uEnergy.z * 1.05) * env;

  // Acid green primary carrier (#00ff41)
  float lDrm = waveLine(uv, yDrm, 0.0055) + waveLine(uv, yDrm, 0.038) * 0.16;
  // Cyber cyan vocal harmonic (#00ccff)
  float lVoc = waveLine(uv, yVoc, 0.0042) + waveLine(uv, yVoc, 0.030) * 0.12;
  // Hot punk magenta bass sub (#ff00a0)
  float lBas = waveLine(uv, yBas, 0.0045) + waveLine(uv, yBas, 0.032) * 0.13;

  col += vec3(0.0, 1.0, 0.255) * lDrm * 0.62;
  col += vec3(0.0, 0.8, 1.0) * lVoc * 0.46;
  col += vec3(1.0, 0.0, 0.627) * lBas * 0.42;

  // Subtle horizontal telemetry micro-ticks
  float slice = floor(uv.y * 96.0);
  float n = hash(vec2(slice, floor(t * 1.6)));
  float chunk = step(0.972, n) * step(0.58, uv.x) * (1.0 - smoothstep(0.94, 1.0, uv.x));
  col += vec3(0.0, 1.0, 0.255) * chunk * 0.055;

  // Vignette keeping left copy crisp & dark (#000000)
  float leftKeep = smoothstep(0.05, 0.62, uv.x);
  float edgeFade = smoothstep(0.0, 0.12, uv.y) * smoothstep(1.0, 0.86, uv.y);
  col *= (0.28 + 0.72 * leftKeep) * edgeFade;

  // Fine dither
  col += (hash(gl_FragCoord.xy + t) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

export const Field: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { paused } = useStudio();
  const pausedRef = useRef(paused);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'uRes');
    const uTime = gl.getUniformLocation(prog, 'uTime');
    const uMouse = gl.getUniformLocation(prog, 'uMouse');
    const uEnergy = gl.getUniformLocation(prog, 'uEnergy');
    const uBpm = gl.getUniformLocation(prog, 'uBpm');

    const mouse = { x: 0.72, y: 0.5, tx: 0.72, ty: 0.5 };
    let clock = 1.4;
    let last = 0;
    let frame = 0;
    let visible = true;

    const fit = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    const draw = (time: number) => {
      fit();
      gl.viewport(0, 0, canvas.width, canvas.height);
      const lvl = player.levels(time);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, time);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.uniform4f(uEnergy, lvl.voc, lvl.drm, lvl.bas, lvl.syn);
      gl.uniform1f(uBpm, 114);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
      last = now;
      if (!pausedRef.current) {
        clock += dt;
        const alpha = 1 - Math.exp(-dt / 0.2);
        mouse.x += (mouse.tx - mouse.x) * alpha;
        mouse.y += (mouse.ty - mouse.y) * alpha;
      }
      draw(clock);
      frame = visible && !pausedRef.current ? requestAnimationFrame(tick) : 0;
    };

    const start = () => {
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

    const onMove = (e: PointerEvent) => {
      mouse.tx = e.clientX / Math.max(1, window.innerWidth);
      mouse.ty = 1 - e.clientY / Math.max(1, window.innerHeight);
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    // Pause rendering cleanly when skipped by browser content-visibility or scrolled offscreen
    const onCv = (e: Event) => {
      const skipped = (e as Event & { skipped?: boolean }).skipped;
      visible = !skipped;
      if (visible) start();
      else stop();
    };
    wrap.addEventListener('contentvisibilityautostatechange', onCv);

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[entries.length - 1]?.isIntersecting ?? false;
        if (visible) start();
        else stop();
      },
      { rootMargin: '120px 0px' },
    );
    io.observe(wrap);

    draw(clock);
    if (!pausedRef.current) start();

    return () => {
      stop();
      io.disconnect();
      wrap.removeEventListener('contentvisibilityautostatechange', onCv);
      window.removeEventListener('pointermove', onMove);
    };
  }, [paused]);

  return (
    <div ref={wrapRef} className="hero-field" aria-hidden="true">
      <canvas ref={canvasRef} className="hero-field-canvas" />
    </div>
  );
};
