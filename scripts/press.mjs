import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const KIT = resolve(ROOT, "../.agents/skills/anatomy/kit");
const SCRIPTS = resolve(ROOT, "../.agents/skills/anatomy/scripts");

const k = await import(join(KIT, "iso-kit.mjs"));
const G = await import(join(KIT, "lathe.mjs"));
const { tubePieces, tubeSvg } = await import(join(KIT, "tube.mjs"));
const A = await import(join(KIT, "audit.mjs"));
const { turning } = await import(join(KIT, "turn-build.mjs"));
const TA = await import(join(KIT, "turn-audit.mjs"));
const { glCamera } = await import(join(KIT, "gl.mjs"));
const { turnScript, glScript } = await import(join(SCRIPTS, "inline-kit.mjs"));

const argv = process.argv.slice(2);
const theme = argv.includes("--light") ? "light" : "dark";
const verify = argv.includes("--verify");

const WIDTH = 680;
const HEIGHT = 480;
const AZIMUTH = 40;
const ELEVATION = 31;
const D2R = Math.PI / 180;
const RAD_AZ = AZIMUTH * D2R;

// Cast bedplate and main upper studio deck
const BASE = { x: -102, y: -82, w: 204, d: 164, r: 9 };
const BASE_H = 12;
const FOOT_H = 5;
const DECK = { x: -90, y: -70, w: 180, d: 140, r: 7 };
const DECK_Z0 = 9;
const DECK_Z1 = 11.5;

// Turntable platter & geared under-deck diffusion step escapement
const PLATTER = [-12, -6];
const PLATTER_R = 44;
const SKIRT_TOP = 15.6;
const BEVEL_TOP = 17.8;
const VINYL_TOP = 18.6;
const VINYL_R = 41.2;
const LABEL_R = 13.4;
const LABEL_TOP = 19.0;

const PINION_R = 8;
const ESC_R = 30;
const ESC_ANGLE = 114 * D2R;
const ESC_AT = [PLATTER[0] + (PINION_R + ESC_R) * Math.cos(ESC_ANGLE), PLATTER[1] + (PINION_R + ESC_R) * Math.sin(ESC_ANGLE)];
const LOCK_Z0 = 3.4;
const LOCK_Z1 = 7.2;

// Recessed inspection window over the brass diffusion step escapement wheel (aligned right onto the engraved numerals!)
const WIN_C = [ESC_AT[0] + (ESC_R - 8.2) * Math.cos(ESC_ANGLE), ESC_AT[1] + (ESC_R - 8.2) * Math.sin(ESC_ANGLE)];
const WINDOW = { x: Math.round(WIN_C[0] - 7.4), y: Math.round(WIN_C[1] - 5.6), w: 14.8, d: 11.2, r: 2.2 };

// Stage index wedge at the prominent front-left rim of platter
const INDEX_AT = 152 * D2R;

// Tonearm turret (rear-right outside platter cylinder)
const TURRET = [58, -42];
const TURRET_BASE_Z = 17.5;
const TURRET_TOP = 26.5;
const YOKE_TOP = 36.2;
const ARM_Z = 33.4;
const ARM_BASE_ANGLE = 136 * D2R;
const ARM_DIR = [Math.cos(ARM_BASE_ANGLE), Math.sin(ARM_BASE_ANGLE), 0];
const ARM_SIDE = [-Math.sin(ARM_BASE_ANGLE), Math.cos(ARM_BASE_ANGLE), 0];
const BOOM_LEN = 54;

// 4-Channel Stem Fader Bank (front-right, strictly in front of platter along viewer floor dir)
const FADER_BAY = { x: 14, y: 45, w: 66, d: 22, r: 2.6 };
const FADER_BAY_Z1 = DECK_Z1 + 2.2;
const FADER_XS = [23, 39, 55, 71];
const FADER_Y0 = 49;
const FADER_TRAVEL = 11;

export const P = k.fitProjection(
  [
    ...k.boxCorners(BASE, -BASE_H - FOOT_H, 0),
    ...k.boxCorners(DECK, DECK_Z0, DECK_Z1),
    [TURRET[0], TURRET[1], YOKE_TOP + 6],
    [BASE.x, BASE.y, 26],
  ],
  WIDTH,
  HEIGHT,
  { pad: 22, azimuth: AZIMUTH, elevation: ELEVATION },
);

const at = (p) => k.iso(p, P);
const S = (paths, style) => k.solidSvg(paths, style);
const L = (d, style) => k.lineSvg(d, style);
const D = (points, style) => k.dotsSvg(points, style);
const VERT = (x, y) => G.frameOf([x, y, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]);
const byDepth = (points) => [...points].sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P));
const frameOf = (o, a, u) => {
  const axis = G.unit3(a);
  const uu = u ? G.unit3(G.sub3(u, G.mul3(axis, G.dot3(u, axis)))) : G.frameAlong(o, axis).u;
  return { o, a: axis, u: uu, v: G.cross3(axis, uu) };
};

export const R = A.recorder(P);
const put = (item) =>
  R.put({
    ...item,
    shapes: item.route
      ? item.shapes
      : item.shapes.map((shape, index) =>
          R.solid(Object.assign(shape, { name: shape.name ?? (index ? `${item.name}#${index + 1}` : item.name) })),
        ),
  });

// --- STATIC LAYER: BACK (Bedplate, isolation feet, ruler strip, label plate, lower posts, washers) ---
function buildBase() {
  for (const [x, y] of byDepth(k.corners(BASE, 20))) {
    const svg =
      S(k.cylinder(x, y, 7.2, -BASE_H - FOOT_H, 1.6, P, 28), { tone: "lo" }) +
      S(k.cylinder(x, y, 5.4, -BASE_H - FOOT_H + 1.6, FOOT_H - 1.6, P, 28), { tone: "mid" });
    put({
      name: `stand.foot.${x}.${y}`,
      layer: "back",
      at: [x, y, -BASE_H - FOOT_H],
      svg,
      shapes: [
        A.cylinder(x, y, 7.2, -BASE_H - FOOT_H, 1.6, { ground: true }),
        A.cylinder(x, y, 5.4, -BASE_H - FOOT_H + 1.6, FOOT_H - 1.6),
      ],
    });
  }

  const screws = k.corners(BASE, 7.5);
  const baseSvg =
    S(k.slabOf(BASE, -BASE_H, BASE_H, P, 8, 1.6), {
      tone: "mid",
      inner: L(k.sideSeam(BASE, -BASE_H + 4.2, P, 8), { tone: "faint" }),
    }) +
    L(screws.map(([x, y]) => k.ring(x, y, 2.2, 0, P, 16)).join(""), { tone: "lo" }) +
    D(screws.map(([x, y]) => at([x, y, 0])), { size: 0.5 });
  put({
    name: "stand.base",
    layer: "back",
    at: [0, 0, -BASE_H],
    bias: 4,
    svg: baseSvg,
    shapes: [A.slab(BASE, -BASE_H, BASE_H, { ground: true })],
  });

  // Front-left engraved ruler strip sitting cleanly on base apron
  const strip = { x: -82, y: 73, w: 108, d: 6.2, r: 1 };
  const ticks = k.topTicks(strip.x + 4, strip.x + strip.w - 4, 4, 5, strip.y, 0.6, [1.5, 2.5], P);
  const stripSvg =
    S(k.slabOf(strip, 0, 0.6, P, 3), { tone: "lo", crease: "none" }) +
    L(ticks.minor, { tone: "lo" }) +
    L(ticks.major, { tone: "mid" });
  put({
    name: "stand.ruler",
    layer: "back",
    at: [strip.x + strip.w / 2, strip.y + strip.d / 2, 0.3],
    bias: 5,
    svg: stripSvg,
    shapes: [A.slab(strip, 0, 0.6)],
  });

  // Front-right machined spec label plate on base apron
  const label = { x: 42, y: 73, w: 42, d: 6.6, r: 1.2 };
  const labelRules = [
    k.lineOnTop([label.x + 6, label.y + 2.0], [label.x + 31, label.y + 2.0], 0.7, P),
    k.lineOnTop([label.x + 6, label.y + 3.4], [label.x + 25, label.y + 3.4], 0.7, P),
    k.lineOnTop([label.x + 6, label.y + 4.8], [label.x + 19, label.y + 4.8], 0.7, P),
  ].join("");
  const labelScrews = [
    [label.x + 3, label.y + label.d / 2],
    [label.x + label.w - 3, label.y + label.d / 2],
  ];
  const labelSvg =
    S(k.slabOf(label, 0, 0.7, P, 3), { tone: "lo", crease: "none" }) +
    L(k.planOutline(k.insetPlan(label, 1.1), 0.7, P, 3), { tone: "faint" }) +
    L(labelRules, { tone: "lo", free: true }) +
    D(labelScrews.map(([x, y]) => at([x, y, 0.7])), { size: 0.42 });
  put({
    name: "stand.label",
    layer: "back",
    at: [label.x + label.w / 2, label.y + label.d / 2, 0.35],
    bias: 5,
    svg: labelSvg,
    shapes: [A.slab(label, 0, 0.7)],
  });
}

function buildPosts() {
  const V = [Math.cos(RAD_AZ), Math.sin(RAD_AZ)];
  for (const [x, y] of byDepth(k.corners(DECK, 12))) {
    const front = x * V[0] + y * V[1] > 0;
    const svg = S(k.cylinder(x, y, 3.6, 0, DECK_Z0, P, 28), { tone: "mid", crease: "none" });
    put({
      name: `stand.post.${x}.${y}`,
      layer: front ? "mid" : "back",
      at: [x, y, 0],
      svg,
      shapes: [A.cylinder(x, y, 3.6, 0, DECK_Z0)],
    });
  }
  for (const [name, [x, y], r] of [
    ["stand.washer.platter", PLATTER, 4.6],
    ["stand.washer.esc", ESC_AT, 6.2],
  ]) {
    const svg = S(k.cylinder(x, y, r, 0, LOCK_Z0, P, 32), { tone: "lo" });
    put({
      name,
      layer: "back",
      at: [x, y, 0],
      svg,
      shapes: [A.cylinder(x, y, r, 0, LOCK_Z0)],
    });
  }
}

// --- STATIC LAYER: MID (Upper windowed deck, brass stage index, rear-left Vibe Input Patch Console + 3 Coaxial Cables) ---
function buildWindowedDeck() {
  const slab = k.slabOf(DECK, DECK_Z0, DECK_Z1 - DECK_Z0, P, 8, 1.0);
  const ring = k.roundedPlan(WINDOW, 4);
  const hole = k.onTop(ring, DECK_Z1, P, true);
  const V = [Math.cos(RAD_AZ), Math.sin(RAD_AZ)];
  const lx = -Math.sin(RAD_AZ);
  const ly = Math.cos(RAD_AZ);
  const n = ring.length;
  const walls = [[], [], [], []];
  const bottoms = [];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    if (nx * V[0] + ny * V[1] <= 1e-9) continue;
    const shade = Math.min(3, Math.max(0, Math.floor(((nx * lx + ny * ly + 1) / 2) * 4)));
    walls[shade].push(k.pathOf([at([a[0], a[1], DECK_Z1]), at([b[0], b[1], DECK_Z1]), at([b[0], b[1], DECK_Z0]), at([a[0], a[1], DECK_Z0])], true));
    bottoms.push([a, b]);
  }
  const clip = `<clipPath id="rc-window"><path d="${hole}"/></clipPath>`;
  const wallSvg = walls.map((list, shade) => (list.length ? `<path class="iso-shade" data-shade="${shade}" d="${list.join("")}"/>` : "")).join("");
  const under = bottoms.map(([a, b]) => k.pathOf([at([a[0], a[1], DECK_Z0]), at([b[0], b[1], DECK_Z0])])).join("");
  const screws = byDepth(k.corners(DECK, 12));
  const inner = [
    `<g clip-path="url(#rc-window)">${wallSvg}${L(under, { tone: "lo" })}</g>`,
    L(k.planOutline(k.insetPlan(DECK, 4.2), DECK_Z1, P), { tone: "faint" }),
    L(screws.map(([x, y]) => k.ring(x, y, 2.3, DECK_Z1, P, 18)).join(""), { tone: "lo" }),
    L(k.planOutline(k.insetPlan(WINDOW, -1.4), DECK_Z1, P, 4), { tone: "faint" }),
  ].join("");
  const body = `<defs>${clip}</defs><g class="iso-solid"><path class="iso-fill" fill-rule="evenodd" d="${slab.fill}${hole}"/>${slab.shades.map((d, shade) => (d ? `<path class="iso-shade" data-shade="${shade}" d="${d}"/>` : "")).join("")}<path class="iso-top" fill-rule="evenodd" d="${slab.top}${hole}"/><path class="iso-line iso-crease" data-tone="faint" d="${slab.crease}"/><path class="iso-line iso-bevel" data-tone="faint" d="${slab.bevel}"/>${inner}<path class="iso-line iso-edge" data-tone="mid" d="${slab.outline}${hole}"/></g>`;
  const dots = D(screws.map(([x, y]) => at([x, y, DECK_Z1])), { size: 0.48 });
  return `<path class="iso-halo" d="${k.haloOf(k.insetPlan(DECK, 4), DECK_Z0, 0.1, P)}" style="filter:blur(5px)"/>${body}${dots}`;
}

function buildMidStatic() {
  put({
    name: "deck.plate",
    layer: "mid",
    at: [0, 0, DECK_Z0],
    svg: buildWindowedDeck(),
    shapes: [A.slab(DECK, DECK_Z0, DECK_Z1 - DECK_Z0)],
  });

  // Stage Index pointer wedge on deck at prominent front-left rim of platter
  const ci = Math.cos(INDEX_AT);
  const si = Math.sin(INDEX_AT);
  const wedge = [
    [PLATTER_R + 1.4, -0.7],
    [PLATTER_R + 1.4, 0.7],
    [PLATTER_R + 7.2, 2.5],
    [PLATTER_R + 7.2, -2.5],
  ].map(([r, t]) => [PLATTER[0] + ci * r - si * t, PLATTER[1] + si * r + ci * t]);
  put({
    name: "deck.index",
    layer: "mid",
    at: [PLATTER[0] + ci * (PLATTER_R + 4), PLATTER[1] + si * (PLATTER_R + 4), DECK_Z1],
    svg: `<g data-mat="brass">${S(k.extrude(wedge, DECK_Z1, 3.2, P, { bevel: 0.3 }), { tone: "hi", lit: true })}</g>`,
    shapes: [A.extruded(wedge, DECK_Z1, 3.2)],
  });

  // Far-left BPM / Tempo Precision Rotary Encoder Dial (zero screen overlap with platter, behind faders)
  const KNOB_X = -75;
  const KNOB_Y = 14;
  const knobTicks = k.radialTicks(KNOB_X, KNOB_Y, 10.6, 24, 6, DECK_Z1 + 0.1, [1.2, 2.1], P);
  const knobSvg =
    L(k.ring(KNOB_X, KNOB_Y, 10.6, DECK_Z1 + 0.1, P, 48), { tone: "lo" }) +
    L(knobTicks.minor, { tone: "lo" }) +
    L(knobTicks.major, { tone: "mid" }) +
    `<g data-mat="gunmetal">${S(k.cylinder(KNOB_X, KNOB_Y, 8.2, DECK_Z1, 1.8, P, 36, 0.25), { tone: "mid" })}</g>` +
    `<g data-mat="steel">${S(k.cylinder(KNOB_X, KNOB_Y, 6.4, DECK_Z1 + 1.8, 3.8, P, 32, 0.3), {
      tone: "hi",
      crease: "lo",
      inner:
        L(k.knurl(KNOB_X, KNOB_Y, 6.4, DECK_Z1 + 2.3, DECK_Z1 + 5.1, 32, P, 0.28), { tone: "lo" }) +
        L(k.sideArc(KNOB_X, KNOB_Y, 6.4, DECK_Z1 + 2.3, P, 28) + k.sideArc(KNOB_X, KNOB_Y, 6.4, DECK_Z1 + 5.1, P, 28), { tone: "faint" }),
    })}</g>` +
    `<g data-mat="brass">${S(k.cylinder(KNOB_X, KNOB_Y, 2.6, DECK_Z1 + 5.6, 1.0, P, 20, 0.15), { tone: "hi" })}</g>` +
    L(k.lineOnTop([KNOB_X + 2.6, KNOB_Y], [KNOB_X + 5.6, KNOB_Y], DECK_Z1 + 5.6, P), { tone: "hi", free: "end" });
  put({
    name: "deck.tempo",
    layer: "mid",
    at: [KNOB_X, KNOB_Y, DECK_Z1 + 3.0],
    svg: knobSvg,
    shapes: [
      A.cylinder(KNOB_X, KNOB_Y, 8.2, DECK_Z1, 1.8, { name: "deck.tempo.base" }),
      A.cylinder(KNOB_X, KNOB_Y, 6.4, DECK_Z1 + 1.8, 3.8, { name: "deck.tempo.knob" }),
      A.cylinder(KNOB_X, KNOB_Y, 2.6, DECK_Z1 + 5.6, 1.0, { name: "deck.tempo.cap" }),
    ],
  });

  // Rear-left Vibe Input Patch Console (wholly behind platter swept cylinder along viewer floor dir!)
  // Check dot V: max x = -68, max y = -18 -> (-68)*0.766 + (-18)*0.643 = -63.66 < platter min (-12*0.766 - 6*0.643 - 44 = -57.05)
  const VIBE_BOX = { x: -85, y: -62, w: 17, d: 44, r: 2.2 };
  const VIBE_H = 7.2;
  const VIBE_TOP = DECK_Z1 + VIBE_H;
  const vibeScrews = k.corners(VIBE_BOX, 2.6);
  const VIBE_YS = [-51, -40, -29];
  const VIBE_NAMES = ["txt", "img", "hum"];
  const vibeShapes = [A.slab(VIBE_BOX, DECK_Z1, VIBE_H, { name: "vibe.console" })];
  let jacksSvg = "";
  VIBE_YS.forEach((vy, idx) => {
    const cx = VIBE_BOX.x + VIBE_BOX.w / 2;
    jacksSvg +=
      `<g data-mat="brass">${S(k.cylinder(cx, vy, 3.3, VIBE_TOP, 1.8, P, 24, 0.25), { tone: "hi" })}</g>` +
      `<g data-mat="chrome">${S(k.cylinder(cx, vy, 1.7, VIBE_TOP + 1.8, 2.1, P, 20, 0.2), { tone: "hi", lit: idx === 0 })}</g>`;
    vibeShapes.push(
      A.cylinder(cx, vy, 3.3, VIBE_TOP, 1.8, { name: `vibe.jack.${VIBE_NAMES[idx]}.collar` }),
      A.cylinder(cx, vy, 1.7, VIBE_TOP + 1.8, 2.1, { name: `vibe.jack.${VIBE_NAMES[idx]}.pin` }),
    );
  });
  const vibeSvg =
    `<g data-mat="gunmetal">${S(k.slabOf(VIBE_BOX, DECK_Z1, VIBE_H, P, 4, 0.7), {
      tone: "hi",
      inner: L(k.sideSeam(VIBE_BOX, DECK_Z1 + 3.6, P, 4), { tone: "faint" }),
    })}${L(k.planOutline(k.insetPlan(VIBE_BOX, 1.8), VIBE_TOP, P, 3), { tone: "faint" })}${D(vibeScrews.map(([x, y]) => at([x, y, VIBE_TOP])), { size: 0.42 })}</g>` +
    jacksSvg;
  put({
    name: "vibe.console",
    layer: "mid",
    at: [VIBE_BOX.x + VIBE_BOX.w / 2, VIBE_BOX.y + VIBE_BOX.d / 2, DECK_Z1 + VIBE_H / 2],
    svg: vibeSvg,
    shapes: vibeShapes,
  });

  // Signal Bus Junction Block behind platter (x = -54..-44, y = -63..-43 -> max dot V = -44*0.766 - 43*0.643 = -61.35 < -57.05)
  const BUS_BOX = { x: -53, y: -62, w: 10, d: 19, r: 1.4 };
  const BUS_H = 5.4;
  const BUS_TOP = DECK_Z1 + BUS_H;
  const busSvg = `<g data-mat="steel">${S(k.slabOf(BUS_BOX, DECK_Z1, BUS_H, P, 3, 0.5), {
    tone: "mid",
    inner: L(k.sideSeam(BUS_BOX, DECK_Z1 + 2.4, P, 3), { tone: "faint" }),
  })}${D(k.corners(BUS_BOX, 2.1).map(([x, y]) => at([x, y, BUS_TOP])), { size: 0.4 })}</g>`;
  put({
    name: "vibe.bus",
    layer: "mid",
    at: [BUS_BOX.x + BUS_BOX.w / 2, BUS_BOX.y + BUS_BOX.d / 2, DECK_Z1 + BUS_H / 2],
    svg: busSvg,
    shapes: [A.slab(BUS_BOX, DECK_Z1, BUS_H)],
  });

  // 3 Coaxial Patch Cables running cleanly from Vibe Console (+x face) to Signal Bus (-x face)
  const CABLE_R = 0.72;
  const CABLE_Z = DECK_Z1 + 2.6;
  const FERRULE = 1.4;
  const VIBE_PORT_X = VIBE_BOX.x + VIBE_BOX.w;
  const BUS_PORT_X = BUS_BOX.x;
  const BUS_YS = [-57.5, -52.5, -47.5];
  const VIBE_PORT_YS = [-56, -48, -40];
  const VIBE_HUES = ["green", "blue", "red"];

  VIBE_PORT_YS.forEach((sy, idx) => {
    const ty = BUS_YS[idx];
    const name = `vibe.cable.${VIBE_NAMES[idx]}`;
    const start = [VIBE_PORT_X, sy, CABLE_Z];
    const end = [BUS_PORT_X, ty, CABLE_Z];
    const midX = VIBE_PORT_X + 4.5 + idx * 2.5;
    const waypoints = Math.abs(sy - ty) < 1.8 ? [start, end] : [start, [midX, sy, CABLE_Z], [midX, ty, CABLE_Z], end];
    const route = waypoints.length > 2 ? G.fillet(waypoints, Math.max(2.6, CABLE_R * 3.8), 10) : waypoints;
    const total = G.pathLength(route);
    const gaps = [
      [0, FERRULE],
      [total - FERRULE, total],
    ];
    R.route(name, route, CABLE_R, { gaps, limp: true, rims: [1.15, 1.15] });
    tubePieces(route, CABLE_R, P, { maxLength: 10, spacing: 0.9, gaps }).forEach((piece, cIdx) => {
      put({
        name: `${name}:${cIdx}`,
        layer: "mid",
        at: piece.mid,
        route: name,
        chunk: cIdx,
        svg: `<g class="tb" data-hue="${VIBE_HUES[idx]}" data-mat="rubber">${tubeSvg(piece, { tone: "hi" })}</g>`,
        shapes: [A.tube(piece.points, piece.radii)],
      });
    });
    // Brass ferrules at both port faces
    const F0 = frameOf(start, [1, 0, 0], [0, 0, 1]);
    const F1 = frameOf(end, [-1, 0, 0], [0, 0, 1]);
    put({
      name: `${name}.ferrule0`,
      layer: "mid",
      at: G.add3(start, [FERRULE / 2, 0, 0]),
      svg: `<g data-mat="brass">${S(G.disc(0, FERRULE, 1.15, F0, P, { steps: 18, bevel: 0.15 }), { tone: "hi" })}</g>`,
      shapes: [A.disc(F0, 0, FERRULE, 1.15, { owner: name })],
    });
    put({
      name: `${name}.ferrule1`,
      layer: "mid",
      at: G.add3(end, [-FERRULE / 2, 0, 0]),
      svg: `<g data-mat="brass">${S(G.disc(0, FERRULE, 1.15, F1, P, { steps: 18, bevel: 0.15 }), { tone: "hi" })}</g>`,
      shapes: [A.disc(F1, 0, FERRULE, 1.15, { owner: name })],
    });
  });
}

// --- LIVE 3D ENGINE (Turning Platter, Geared Escapement, Gimbal Cutting Arm, 4 Sliding Stem Faders) ---
export const T = turning(P, { recorder: R });

const platter = T.group("platter", { turn: { pivot: PLATTER } });
const esc = T.group("esc", { turn: { pivot: ESC_AT } });
const armYaw = T.group("armYaw", { hinge: { point: [TURRET[0], TURRET[1], TURRET_TOP], axis: [0, 0, 1], range: [-18, 18] } });
const armPitch = T.group("armPitch", { parent: armYaw, hinge: { point: [TURRET[0], TURRET[1], ARM_Z], axis: ARM_SIDE, range: [-5, 4] } });
const faders = FADER_XS.map((_, i) => T.group(`fader${i}`, { slide: { direction: [0, 1, 0], travel: FADER_TRAVEL } }));

const underLayer = T.layer("under");
const platterLayer = T.layer("platter");
const mechLayer = T.layer("mech");
const armLayer = T.layer("arm");
const faderLayer = T.layer("faders");

T.stack(["back", "under", "mid", "platter", "mech", "arm", "faders", "front"]);

export const follow = (values) => {
  const spin = values.platter ?? 0;
  return {
    ...values,
    esc: -(spin / 4),
    armYaw: values.armYaw ?? -14,
    armPitch: values.armPitch ?? 1.5,
    fader0: values.fader0 ?? 8.5,
    fader1: values.fader1 ?? 9.5,
    fader2: values.fader2 ?? 7.5,
    fader3: values.fader3 ?? 8.0,
  };
};

export const poses = () => {
  const out = [];
  for (let i = 0; i < 360; i += 2) {
    const u = i / 360;
    const sweep = -16 + 32 * u;
    const drop = u > 0.25 && u < 0.92 ? -3.4 : 2.0;
    out.push(
      follow({
        platter: i * 2,
        armYaw: sweep,
        armPitch: drop,
        fader0: 2 + 9 * Math.abs(Math.sin(u * Math.PI * 2)),
        fader1: 2 + 9 * Math.abs(Math.cos(u * Math.PI * 2)),
        fader2: 2 + 9 * u,
        fader3: 11 - 9 * u,
      }),
    );
  }
  return out;
};

// Helper for radial face graphics
const tick = (angle, from, to) =>
  `M${(Math.sin(angle) * from).toFixed(3)} ${(-Math.cos(angle) * from).toFixed(3)}L${(Math.sin(angle) * to).toFixed(3)} ${(-Math.cos(angle) * to).toFixed(3)}`;
const ringPath = (r, steps) =>
  Array.from({ length: steps }, (_, j) => `${j ? "L" : "M"}${(r * Math.cos((j / steps) * Math.PI * 2)).toFixed(3)} ${(r * Math.sin((j / steps) * Math.PI * 2)).toFixed(3)}`).join("") + "Z";

// 1. UNDER LAYER: Brass Drive Pinion + Geared Diffusion Step Wheel (visible through deck aperture)
const escFaceMarkup = () => {
  const minor = [];
  const major = [];
  for (let i = 0; i < 50; i++) {
    const angle = (i / 50) * Math.PI * 2;
    (i % 5 ? minor : major).push(tick(angle, ESC_R - 2.4 - (i % 5 ? 1.1 : 2.2), ESC_R - 2.4));
  }
  const numerals = Array.from({ length: 10 }, (_, i) => {
    const angle = (i / 10) * Math.PI * 2;
    const r = ESC_R - 8.0;
    return `<text class="iso-face-text" data-tone="hi" font-size="4.4" text-anchor="middle" transform="translate(${(Math.sin(angle) * r).toFixed(3)} ${(-Math.cos(angle) * r).toFixed(3)}) rotate(${(i * 36).toFixed(1)}) translate(0 1.4)">${String(i * 5).padStart(2, "0")}</text>`;
  }).join("");
  return `<path class="iso-line" data-tone="lo" d="${ringPath(ESC_R - 2.4, 140)}"/><path class="iso-line" data-tone="lo" d="${minor.join("")}"/><path class="iso-line" data-tone="mid" d="${major.join("")}"/>${numerals}`;
};

T.round({
  name: "under.pinion",
  group: platter,
  layer: underLayer,
  F: VERT(PLATTER[0], PLATTER[1]),
  s0: LOCK_Z0,
  s1: LOCK_Z1,
  r: PINION_R,
  tone: "mid",
  material: "brass",
  details: { ribs: { s0: LOCK_Z0 + 0.5, s1: LOCK_Z1 - 0.5, count: 44, seams: true, tone: "lo" } },
});
const escDisc = T.round({
  name: "under.esc",
  group: esc,
  layer: underLayer,
  F: VERT(ESC_AT[0], ESC_AT[1]),
  s0: LOCK_Z0,
  s1: LOCK_Z1,
  r: ESC_R,
  tone: "hi",
  crease: "lo",
  material: "brass",
  details: { ribs: { s0: LOCK_Z0 + 0.5, s1: LOCK_Z1 - 0.5, count: 168, seams: true, tone: "lo" } },
});
T.plane({ part: escDisc, o: [ESC_AT[0], ESC_AT[1], LOCK_Z1], u: [1, 0, 0], v: [0, 1, 0], svg: escFaceMarkup() });
T.round({
  name: "under.esc.hub",
  group: esc,
  layer: underLayer,
  F: VERT(ESC_AT[0], ESC_AT[1]),
  s0: LOCK_Z1,
  s1: LOCK_Z1 + 0.6,
  r: 5.8,
  tone: "mid",
  material: "steel",
  details: { bolts: [{ s: LOCK_Z1 + 0.6, r: 3.6, count: 4, size: 0.45, phase: 0.4 }] },
});

// 2. PLATTER LAYER: Heavy Knurled Strobe Platter + Bevel + Etched Mastering Vinyl Disc
const vinylMarkup = () => {
  const rim = VINYL_R - 0.7;
  const minor = [];
  const major = [];
  for (let i = 0; i < 60; i++) {
    const angle = (i / 60) * Math.PI * 2;
    (i % 12 ? minor : major).push(tick(angle, rim - (i % 12 ? 1.2 : 2.2), rim));
  }
  const grooves = [36.5, 31.5, 26.5, 21.5, 16.8].map((r) => `<path class="iso-line" data-tone="faint" d="${ringPath(r, 140)}"/>`).join("");
  const sectors = ["01 VIBE", "02 DRAFT", "03 DIFFUSE", "04 STEMS", "05 MASTER"]
    .map((label, i) => {
      const angle = (i / 5) * Math.PI * 2 + 0.25;
      const r = rim - 4.8;
      return `<text class="iso-face-text" data-tone="mid" font-size="3.0" text-anchor="middle" transform="translate(${(Math.sin(angle) * r).toFixed(3)} ${(-Math.cos(angle) * r).toFixed(3)}) rotate(${(i * 72 + 14.3).toFixed(1)}) translate(0 1)">${label}</text>`;
    })
    .join("");
  return `<path class="iso-line" data-tone="lo" d="${ringPath(rim, 160)}"/><path class="iso-line" data-tone="lo" d="${minor.join("")}"/><path class="iso-line" data-tone="mid" d="${major.join("")}"/>${grooves}${sectors}`;
};

const PLATTER_F = VERT(PLATTER[0], PLATTER[1]);
T.round({
  name: "platter.skirt",
  group: platter,
  layer: platterLayer,
  F: PLATTER_F,
  s0: DECK_Z1,
  s1: SKIRT_TOP,
  r: PLATTER_R,
  tone: "hi",
  crease: "lo",
  material: "steel",
  details: { ribs: { s0: DECK_Z1 + 0.8, s1: SKIRT_TOP - 0.7, count: 144, fade: [0.08, 0.5], seams: true, tone: "lo" } },
});
T.round({
  name: "platter.bevel",
  group: platter,
  layer: platterLayer,
  F: PLATTER_F,
  s0: SKIRT_TOP,
  s1: BEVEL_TOP,
  r: [PLATTER_R, VINYL_R + 0.8],
  tone: "hi",
  crease: "lo",
  material: "steel",
});
const vinylDisc = T.round({
  name: "platter.vinyl",
  group: platter,
  layer: platterLayer,
  F: PLATTER_F,
  s0: BEVEL_TOP,
  s1: VINYL_TOP,
  r: VINYL_R,
  tone: "hi",
  crease: "lo",
  material: "rubber",
});
T.plane({ part: vinylDisc, o: [PLATTER[0], PLATTER[1], VINYL_TOP], u: [1, 0, 0], v: [0, 1, 0], svg: vinylMarkup(), fade: [0.04, 0.3] });
T.round({
  name: "platter.label",
  group: platter,
  layer: platterLayer,
  F: PLATTER_F,
  s0: VINYL_TOP,
  s1: LABEL_TOP,
  r: LABEL_R,
  tone: "mid",
  material: "gunmetal",
  details: { bolts: [{ s: LABEL_TOP, r: 11.2, count: 6, size: 0.42, tone: "mid" }] },
});

// 3. MECH LAYER: Central Stabilizer Clamp + Articulated 3D Gimbal Cutting Tonearm
// 3A. Central Mastering Weight / Spindle Clamp (coaxial with platter, sits on label)
T.round({
  name: "clamp.ring",
  group: platter,
  layer: mechLayer,
  F: PLATTER_F,
  s0: LABEL_TOP,
  s1: LABEL_TOP + 2.4,
  r: 8.8,
  tone: "hi",
  crease: "lo",
  material: "brass",
  details: { ribs: { s0: LABEL_TOP + 0.4, s1: LABEL_TOP + 2.0, count: 48, seams: true, tone: "lo" } },
});
T.round({
  name: "clamp.puck",
  group: platter,
  layer: mechLayer,
  F: PLATTER_F,
  s0: LABEL_TOP + 2.4,
  s1: LABEL_TOP + 6.4,
  r: [7.2, 5.4],
  tone: "hi",
  crease: "lo",
  material: "chrome",
  details: { seams: [LABEL_TOP + 4.2] },
});
T.round({
  name: "clamp.spindle",
  group: platter,
  layer: mechLayer,
  F: PLATTER_F,
  s0: LABEL_TOP + 6.4,
  s1: LABEL_TOP + 9.4,
  r: 1.5,
  ends: ["flat", "dome"],
  tone: "hi",
  lit: true,
  material: "chrome",
});

// 3B. Rear-Right Gimbal Cutting Tonearm (dedicated armLayer: turret pedestal + armYaw + armPitch)
const TURRET_F = VERT(TURRET[0], TURRET[1]);
T.round({
  name: "turret.flange",
  layer: armLayer,
  F: TURRET_F,
  s0: DECK_Z1,
  s1: DECK_Z1 + 2.2,
  r: 12.6,
  tone: "mid",
  material: "gunmetal",
  details: { bolts: [{ s: DECK_Z1 + 2.2, r: 10.2, count: 6, size: 0.45, phase: 0.3 }] },
});
T.round({
  name: "turret.base",
  layer: armLayer,
  F: TURRET_F,
  s0: DECK_Z1 + 2.2,
  s1: TURRET_BASE_Z,
  r: 9.2,
  tone: "hi",
  crease: "lo",
  material: "steel",
  details: { ribs: { s0: DECK_Z1 + 2.8, s1: TURRET_BASE_Z - 0.6, count: 48, seams: true, tone: "lo" } },
});
T.round({
  name: "turret.pillar",
  layer: armLayer,
  F: TURRET_F,
  s0: TURRET_BASE_Z,
  s1: TURRET_TOP,
  r: 5.8,
  tone: "mid",
  material: "gunmetal",
  details: { seams: [TURRET_BASE_Z + 3.0, TURRET_TOP - 2.6] },
});

// armYaw: Swivel collar + Twin Gimbal Yoke Cheeks
T.round({
  name: "arm.swivel",
  group: armYaw,
  layer: armLayer,
  F: TURRET_F,
  s0: TURRET_TOP,
  s1: TURRET_TOP + 3.2,
  r: 7.4,
  tone: "hi",
  crease: "lo",
  material: "brass",
  details: { ribs: { s0: TURRET_TOP + 0.5, s1: TURRET_TOP + 2.7, count: 42, seams: true, tone: "lo" } },
});
const YOKE_BASE_Z = TURRET_TOP + 3.2;
const YOKE_SIDE_OFFSET = 5.0;
const YOKE_POST_R = 1.5;
for (const side of [-1, 1]) {
  const py = G.add3([TURRET[0], TURRET[1], 0], G.mul3(ARM_SIDE, side * YOKE_SIDE_OFFSET));
  T.round({
    name: `arm.yoke.${side > 0 ? "p" : "n"}`,
    group: armYaw,
    layer: armLayer,
    F: VERT(py[0], py[1]),
    s0: YOKE_BASE_Z,
    s1: YOKE_TOP,
    r: YOKE_POST_R,
    ends: ["flat", "dome"],
    tone: "hi",
    material: "chrome",
    details: { seams: [ARM_Z] },
  });
}

// armPitch: Central Pivot Drum + Coaxial Trunnions + Brass Counterweight + Chrome Boom + Cutter Headshell + Photonic Stylus
const PIVOT_O = [TURRET[0], TURRET[1], ARM_Z];
const ARM_F = frameOf(PIVOT_O, ARM_DIR, [0, 0, 1]);
const DRUM_HALF = 2.2;
const TRUNNION_F = frameOf(PIVOT_O, ARM_SIDE, [0, 0, 1]);

// Coaxial pivot drum + trunnion pins touching both yoke posts flush (distance to yoke inner wall = 5.0 - 1.5 = 3.5)
T.round({
  name: "arm.drum",
  group: armPitch,
  layer: armLayer,
  F: TRUNNION_F,
  s0: -DRUM_HALF,
  s1: DRUM_HALF,
  r: 3.1,
  tone: "hi",
  crease: "lo",
  material: "gunmetal",
});
for (const side of [-1, 1]) {
  T.round({
    name: `arm.trunnion.${side > 0 ? "p" : "n"}`,
    group: armPitch,
    layer: armLayer,
    F: TRUNNION_F,
    s0: side > 0 ? DRUM_HALF : -(YOKE_SIDE_OFFSET - YOKE_POST_R),
    s1: side > 0 ? YOKE_SIDE_OFFSET - YOKE_POST_R : -DRUM_HALF,
    r: 1.45,
    tone: "mid",
    material: "brass",
  });
}

// Rear counterweight stub & knurled brass barrel
T.round({
  name: "arm.rear.rod",
  group: armPitch,
  layer: armLayer,
  F: ARM_F,
  s0: -10.5,
  s1: -3.1,
  r: 1.35,
  tone: "mid",
  material: "steel",
});
T.round({
  name: "arm.weight",
  group: armPitch,
  layer: armLayer,
  F: ARM_F,
  s0: -17.5,
  s1: -10.5,
  r: 4.3,
  tone: "hi",
  crease: "lo",
  material: "brass",
  details: { ribs: { s0: -16.6, s1: -11.4, count: 36, seams: true, tone: "lo" } },
});

// Forward tubular chrome boom extending over the mastering platter
const HEAD_START = BOOM_LEN - 9.0;
T.round({
  name: "arm.boom",
  group: armPitch,
  layer: armLayer,
  F: ARM_F,
  s0: 3.1,
  s1: HEAD_START - 2.6,
  r: 1.25,
  tone: "hi",
  material: "chrome",
  details: { seams: [16, 30] },
});
T.round({
  name: "arm.collar",
  group: armPitch,
  layer: armLayer,
  F: ARM_F,
  s0: HEAD_START - 2.6,
  s1: HEAD_START,
  r: 2.0,
  tone: "mid",
  material: "brass",
});

// Machined cutter headshell block at boom tip
const HEAD_F = frameOf(G.add3(PIVOT_O, G.mul3(ARM_DIR, HEAD_START)), ARM_DIR, ARM_SIDE);
const headPoly = [
  [-2.8, -3.2],
  [2.8, -3.2],
  [2.2, 2.2],
  [-2.2, 2.2],
];
T.prism({
  name: "arm.headshell",
  group: armPitch,
  layer: armLayer,
  F: HEAD_F,
  polygon: headPoly,
  s0: 0,
  s1: 9.8,
  round: 0.45,
  steps: 2,
  bevel: 0.3,
  tone: "hi",
  crease: "lo",
  material: "gunmetal",
  details: { seams: [2.4, 7.6] },
});

// Downward laser/stylus cartridge housing & photonic diamond tip
const STYLUS_XY = G.add3(PIVOT_O, G.mul3(ARM_DIR, HEAD_START + 6.4));
const STYLUS_F = frameOf([STYLUS_XY[0], STYLUS_XY[1], ARM_Z - 3.2], [0, 0, -1], ARM_DIR);
T.round({
  name: "arm.cartridge",
  group: armPitch,
  layer: armLayer,
  F: STYLUS_F,
  s0: 0,
  s1: 4.8,
  r: [2.0, 1.3],
  tone: "hi",
  material: "steel",
});
const stylusTipPart = T.round({
  name: "arm.stylus",
  group: armPitch,
  layer: armLayer,
  F: STYLUS_F,
  s0: 4.8,
  s1: 7.4,
  r: [1.1, 0.45],
  ends: ["flat", "flat"],
  tone: "hi",
  lit: true,
  material: "chrome",
});

const STYLUS_TIP = [STYLUS_XY[0], STYLUS_XY[1], ARM_Z - 3.2 - 7.4];
T.billboard({
  part: stylusTipPart,
  at: STYLUS_TIP,
  normal: [0, 0, -1],
  fade: [0.02, 0.3],
  svg: `<g class="rc-stylus-led"><circle r="2.2" class="rc-led-halo"/><circle r="1.05" class="rc-led-body"/><circle r="0.45" class="rc-led-core"/></g>`,
});

// 4. FADERS (dedicated faderLayer): 4-Channel Live Sliding Stem Fader Bank (VOC, DRM, BAS, SYN)
// Entirely in front of platter along viewer floor dir!
T.prism({
  name: "fader.bay",
  layer: faderLayer,
  plan: FADER_BAY,
  z: DECK_Z1,
  h: FADER_BAY_Z1 - DECK_Z1,
  steps: 3,
  bevel: 0.45,
  tone: "mid",
  material: "gunmetal",
  details: {
    dots: k.corners(FADER_BAY, 2.2).map(([x, y]) => ({ at: [FADER_BAY_Z1, x, y], normal: [0, 0, 1], size: 0.42 })),
  },
});

const STEM_TAGS = ["voc", "drm", "bas", "syn"];
const RAIL_Z0 = FADER_BAY_Z1;
const RAIL_Z1 = RAIL_Z0 + 1.1;
const CAP_Z0 = RAIL_Z1;
const CAP_H = 3.6;

FADER_XS.forEach((fx, i) => {
  // Twin stainless guide rails + front/back brass end stops
  for (const dx of [-2.4, 2.4]) {
    T.prism({
      name: `fader.rail.${i}.${dx > 0 ? "r" : "l"}`,
      layer: faderLayer,
      plan: { x: fx + dx - 0.65, y: FADER_Y0 - 2.2, w: 1.3, d: FADER_TRAVEL + 6.4, r: 0.25 },
      z: RAIL_Z0,
      h: RAIL_Z1 - RAIL_Z0,
      steps: 2,
      tone: "mid",
      material: "steel",
    });
  }
  for (const [tag, sy] of [
    ["back", FADER_Y0 - 3.6],
    ["front", FADER_Y0 + FADER_TRAVEL + 4.2],
  ]) {
    T.prism({
      name: `fader.stop.${i}.${tag}`,
      layer: faderLayer,
      plan: { x: fx - 3.6, y: sy, w: 7.2, d: 1.4, r: 0.3 },
      z: RAIL_Z0,
      h: 2.2,
      steps: 2,
      tone: "mid",
      material: "brass",
    });
  }
  // Sliding machined beveled fader cap riding cleanly on the twin rails
  const capPlan = { x: fx - 4.4, y: FADER_Y0 - 1.6, w: 8.8, d: 4.8, r: 0.7 };
  T.prism({
    name: `fader.cap.${STEM_TAGS[i]}`,
    group: faders[i],
    layer: faderLayer,
    plan: capPlan,
    z: CAP_Z0,
    h: CAP_H,
    steps: 2,
    bevel: 0.45,
    tone: "hi",
    lit: i === 1, // DRM channel carries the lit accent bar
    crease: "lo",
    material: i === 1 ? "chrome" : "steel",
    details: { seams: [CAP_Z0 + 1.8] },
  });
  // Top ridge crest on fader cap
  T.prism({
    name: `fader.ridge.${STEM_TAGS[i]}`,
    group: faders[i],
    layer: faderLayer,
    plan: { x: fx - 3.4, y: FADER_Y0 + 0.35, w: 6.8, d: 0.9, r: 0.2 },
    z: CAP_Z0 + CAP_H,
    h: 0.8,
    steps: 2,
    tone: "hi",
    lit: i === 1,
    material: i === 1 ? "brass" : "chrome",
  });
});

// Master Output & Mode Switch Pod (right-front deck, cleanly in front of platter and below tonearm boom!)
const OUT_POD = { x: 58, y: 8, w: 22, d: 24, r: 2.0 };
const OUT_H = 4.2;
const OUT_TOP = DECK_Z1 + OUT_H;
T.prism({
  name: "out.pod",
  layer: faderLayer,
  plan: OUT_POD,
  z: DECK_Z1,
  h: OUT_H,
  steps: 3,
  bevel: 0.4,
  tone: "mid",
  material: "gunmetal",
  details: {
    seams: [DECK_Z1 + 2.0],
    dots: k.corners(OUT_POD, 2.2).map(([x, y]) => ({ at: [OUT_TOP, x, y], normal: [0, 0, 1], size: 0.42 })),
  },
});
// Dual brass stereo master output TRS collars + mode switch collar
for (const [tag, px, py, r0, r1] of [
  ["L", 64.5, 14.5, 3.0, 1.5],
  ["R", 73.5, 14.5, 3.0, 1.5],
  ["mode", 69.0, 25.2, 3.4, 1.8],
]) {
  T.round({
    name: `out.jack.${tag}.collar`,
    layer: faderLayer,
    F: VERT(px, py),
    s0: OUT_TOP,
    s1: OUT_TOP + 1.6,
    r: r0,
    tone: "hi",
    material: "brass",
  });
  T.round({
    name: `out.jack.${tag}.pin`,
    layer: faderLayer,
    F: VERT(px, py),
    s0: OUT_TOP + 1.6,
    s1: OUT_TOP + 3.4,
    r: r1,
    tone: "hi",
    lit: tag === "mode",
    material: "chrome",
  });
}

// Assemble static parts and solve all separating planes & painter's keys
buildBase();
buildPosts();
buildMidStatic();

const out = T.build({ statics: R.items, poses, verify });
A.settle(R, P);

const layerOf = (name) => R.items.filter((item) => item.layer === name).sort((a, b) => a.key - b.key).map((item) => item.svg);
const BACK = [`<path class="iso-halo" d="${k.haloOf(BASE, -BASE_H - FOOT_H, BASE_H, P)}"/>`, ...layerOf("back")];
const MID = layerOf("mid");
const FRONT = layerOf("front");

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const pitchAt = (t) => {
  const down = smoothstep(0.5, 1.1, t);
  const up = smoothstep(3.2, 3.8, t);
  return 2.0 - 5.4 * down * (1 - up);
};

if (argv.includes("--audit")) {
  A.auditOrExit(R, P);
  TA.orbitOrExit(T, R, P, {
    sweep: { at: (x) => follow({ platter: x, armYaw: -14 + 28 * ((x % 360) / 360), armPitch: -3.2 }), from: 0, to: 360, frame: 1.0 },
    clips: [
      {
        name: "pipeline",
        at: (t) =>
          follow({
            platter: t * 90,
            armYaw: -15 + 30 * (t / 4),
            armPitch: pitchAt(t),
            fader0: 2 + 8 * smoothstep(0, 3, t),
            fader1: 10 - 6 * Math.abs(Math.sin(t)),
            fader2: 3 + 7 * smoothstep(0, 2.5, t),
            fader3: 9 * smoothstep(0, 3.5, t),
          }),
        from: 0,
        to: 4,
        frame: 1 / 30,
      },
    ],
    quick: argv.includes("--quick"),
    only: argv.find((a) => a.startsWith("--only="))?.slice(7).split(",") ?? null,
    log: argv.includes("--verbose") ? (text) => console.log(`  … ${text}`) : null,
  });
}

const SCENE = {
  width: WIDTH,
  height: HEIGHT,
  back: BACK.join(""),
  mid: MID.join(""),
  front: FRONT.join(""),
  layers: {
    under: out.layerSvg("under", { width: WIDTH, height: HEIGHT }),
    platter: out.layerSvg("platter", { width: WIDTH, height: HEIGHT }),
    mech: out.layerSvg("mech", { width: WIDTH, height: HEIGHT }),
    arm: out.layerSvg("arm", { width: WIDTH, height: HEIGHT }),
    faders: out.layerSvg("faders", { width: WIDTH, height: HEIGHT }),
  },
  turn: out.data,
  css: out.css,
  gl: {
    W: WIDTH,
    H: HEIGHT,
    camera: glCamera(P),
    platter: PLATTER,
    faceZ: VINYL_TOP,
    faceR: VINYL_R,
    labelR: LABEL_R,
    stylusTip: STYLUS_TIP,
    stylusDir: [0, 0, -1],
    stylusPart: stylusTipPart.name,
  },
};

const outJsonPath = join(ROOT, "src/anatomy/scene.json");
writeFileSync(outJsonPath, JSON.stringify(SCENE));

// Also write a standalone HTML verification page to /tmp or scratch so scripts/lines.mjs and scripts/capture.mjs can inspect it directly
const LABEL = "Rawchunks Sonic Synthesis Press: an isometric 3D mastering bench with a Vibe input patch console, turning strobe platter, geared brass diffusion step wheel, hinged gimbal laser tonearm, and four sliding stem faders.";
const backSvg = k.figureSvg({ width: WIDTH, height: HEIGHT, label: LABEL, body: BACK });
const staticSvg = (list) => `<svg xmlns="http://www.w3.org/2000/svg" class="iso-svg iso-layer" viewBox="0 0 ${WIDTH} ${HEIGHT}" aria-hidden="true">${list.join("")}</svg>`;
const stage = `<div class="iso-stage iso-turn rc-stage" tabindex="0" role="slider" aria-label="Rawchunks Sonic Synthesis Press" aria-valuemin="0" aria-valuemax="360" aria-valuenow="0">${backSvg}${SCENE.layers.under}${staticSvg(MID)}${SCENE.layers.platter}${SCENE.layers.mech}${SCENE.layers.arm}${SCENE.layers.faders}${staticSvg(FRONT)}</div>`;
const LIVE_TEST = `
const DATA = ${JSON.stringify(SCENE.turn)};
const follow = ${follow.toString()};
const stage = document.querySelector(".rc-stage");
const ctrl = TURN.mount(stage, DATA, { follow });
ctrl.set({ platter: 24, armYaw: -4, armPitch: -3.2, fader0: 8, fader1: 10, fader2: 6.5, fader3: 7.5 });
`;
const page = k.pageHtml({
  title: "Rawchunks Sonic Synthesis Press",
  theme,
  body: k.plateHtml({
    fig: "Fig 01",
    title: "Sonic synthesis press",
    hint: "Drag platter · arrow keys · 1–5 stages",
    readout: "STAGE 03 DIFFUSE · 110 BPM",
    keys: [
      { mark: "raised", label: "Platter, gimbal cutter arm and four sliding stem faders" },
      { mark: "lit", label: "Photonic stylus & active DRM channel" },
    ],
    caption: "Rawchunks music creation pipeline built as a precision isometric 3D mastering instrument.",
    body: `<style>${out.css}\n.rc-stylus-led{fill:#00ff41}</style>${stage}`,
  }),
  script: turnScript() + glScript() + (verify ? `window.__isoVerify = ${JSON.stringify(out.verify)};\n` : "") + LIVE_TEST,
  width: 720,
});

const scratchDir = "/Users/jabyl/.gemini/antigravity/brain/91fab7a7-1546-4b8c-9667-ae8789b9f666/scratch";
if (argv.includes("--html")) {
  writeFileSync(join(scratchDir, `press${theme === "light" ? "-light" : ""}.html`), page);
}

console.log(
  `built scene.json · ${(JSON.stringify(SCENE).length / 1024).toFixed(0)} KB · ${out.report.parts} live parts · ${R.items.length} static items · ${out.report.layers.map((l) => `${l.name}: ${l.planar} planes, ${l.dynamic} dynamic`).join(" · ")} · build ${out.report.seconds.toFixed(1)} s`,
);
