export interface TurnController {
  values: Record<string, number>;
  set: (values: Record<string, number> | number, opts?: { detail?: number }) => { ms: number; writes: number };
  angleAt: (clientX: number, clientY: number, z: number, group: string) => number;
  anchor: (group: string, restPoint: [number, number, number], restDir?: [number, number, number]) => {
    world: [number, number, number];
    screen: [number, number];
    direction: [number, number, number];
  };
  cams: () => { world: { ox: number; oy: number; m: Float64Array } };
  destroy: () => void;
}

export declare const TURN: {
  mount: (
    stage: HTMLElement,
    data: unknown,
    options?: {
      follow?: (values: Record<string, number>) => Record<string, number>;
      onHold?: () => void;
      onFrame?: (ctrl: TurnController) => void;
    },
  ) => TurnController;
  cover: (
    controller: TurnController,
    names: string[] | string[][],
    options?: { polygons?: number; edges?: number; pad?: number; layers?: string[] },
  ) => { uCoverEdge: Float32Array; uCoverCount: Float32Array };
  poseUniforms: (controller: TurnController, group: string, prefix?: string) => Record<string, number[]>;
};

export declare const TURN_CSS: string;
