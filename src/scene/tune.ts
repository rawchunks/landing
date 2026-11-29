/**
 * Dev-only lookdev tuner strictly gated behind import.meta.env.DEV && ?tune.
 * Dynamic import guarantees 0 B of tweakpane ships in production builds.
 */

import type { WebGLRenderer } from 'three';
import { frame } from './bridge';

export interface Tune {
  bloomIntensity: number;
  seamGain: number;
  grain: number;
  vignette: number;
  backdropGain: number;
  keyIntensity: number;
  rimIntensity: number;
  overrideScroll: number;
  fps: number;
  drawCalls: number;
  triangles: number;
  dpr: number;
  scroll: number;
}

export const tune: Tune = {
  bloomIntensity: 0.32,
  seamGain: 1.0,
  grain: 0.016,
  vignette: 0.20,
  backdropGain: 0.048,
  keyIntensity: 2.6,
  rimIntensity: 1.8,
  overrideScroll: -1,
  fps: 60,
  drawCalls: 0,
  triangles: 0,
  dpr: 1,
  scroll: 0,
};

interface Folder {
  addBinding(target: object, key: string, params?: Record<string, unknown>): unknown;
}

interface Panel extends Folder {
  addFolder(params: { title: string; expanded?: boolean }): Folder;
  dispose(): void;
}

export function mountTune(gl: WebGLRenderer): (() => void) | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  if (!new URLSearchParams(window.location.search).has('tune')) return null;

  let disposed = false;
  let timerId: number | null = null;
  let disposePane: (() => void) | null = null;

  void import('tweakpane').then(({ Pane }) => {
    if (disposed) return;

    const pane = new Pane({ title: 'Rawchunks Stage', expanded: true }) as unknown as Panel;
    disposePane = () => pane.dispose();

    const stats = pane.addFolder({ title: 'Telemetry' });
    stats.addBinding(tune, 'fps', { readonly: true, format: (v: number) => `${v.toFixed(0)} fps` });
    stats.addBinding(tune, 'drawCalls', { readonly: true, format: (v: number) => `${Math.round(v)}` });
    stats.addBinding(tune, 'triangles', { readonly: true, format: (v: number) => `${Math.round(v)}` });
    stats.addBinding(tune, 'dpr', { readonly: true, format: (v: number) => `${v.toFixed(2)}x` });
    stats.addBinding(tune, 'scroll', { readonly: true, format: (v: number) => v.toFixed(3) });

    const cam = pane.addFolder({ title: 'Camera' });
    cam.addBinding(tune, 'overrideScroll', {
      label: 'scroll (-1 live)',
      min: -1,
      max: 5,
      step: 0.01,
    });

    const post = pane.addFolder({ title: 'Post & Void' });
    post.addBinding(tune, 'bloomIntensity', { min: 0, max: 1.2, step: 0.02 });
    post.addBinding(tune, 'seamGain', { min: 0, max: 2.5, step: 0.05 });
    post.addBinding(tune, 'grain', { min: 0, max: 0.03, step: 0.001 });
    post.addBinding(tune, 'vignette', { min: 0, max: 0.5, step: 0.02 });
    post.addBinding(tune, 'backdropGain', { min: 0, max: 0.14, step: 0.002 });

    const lights = pane.addFolder({ title: 'Studio Rig' });
    lights.addBinding(tune, 'keyIntensity', { min: 0, max: 5, step: 0.1 });
    lights.addBinding(tune, 'rimIntensity', { min: 0, max: 4, step: 0.1 });

    timerId = window.setInterval(() => {
      tune.drawCalls = gl.info.render.calls;
      tune.triangles = gl.info.render.triangles;
      tune.dpr = gl.getPixelRatio();
      tune.scroll = frame.scroll;
    }, 250);
  });

  return () => {
    disposed = true;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (disposePane) {
      disposePane();
      disposePane = null;
    }
  };
}

export const attachTune = mountTune;
