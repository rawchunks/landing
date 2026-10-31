export declare const GLSL_ISO: string;
export declare const GLSL_TURN: string;
export declare function glslPose(name: string, prefix?: string): string;
export declare function glLayer(opts: {
  canvas: HTMLCanvasElement;
  fragment: string;
  view: [number, number];
  camera: { origin: number[]; k: number; cam: number[] };
  uniforms?: string[];
  fixed?: Record<string, number | number[]>;
  maxRatio?: number;
  onError?: (msg: string) => void;
}): {
  gl: WebGLRenderingContext;
  set: (values: Record<string, number | number[] | Float32Array>) => void;
  draw: (values: Record<string, number | number[] | Float32Array>, time: number) => void;
  clear: () => void;
} | null;
export declare function smooth(a: number, b: number, x: number): number;
export declare function burst(age: number, rise: number, fall: number): number;
export declare function settle(state: { x: number; v: number }, target: number, dt: number, seconds: number, calm: boolean): boolean;
