import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const KIT = resolve(ROOT, "../.agents/skills/anatomy/kit");
const SCRIPTS = resolve(ROOT, "../.agents/skills/anatomy/scripts");

const k = await import(join(KIT, "iso-kit.mjs"));
const G = await import(join(KIT, "lathe.mjs"));
const A = await import(join(KIT, "audit.mjs"));
const { turning } = await import(join(KIT, "turn-build.mjs"));
const TA = await import(join(KIT, "turn-audit.mjs"));
const { glCamera } = await import(join(KIT, "gl.mjs"));
const { turnScript, glScript } = await import(join(SCRIPTS, "inline-kit.mjs"));

const argv = process.argv.slice(2);

const WIDTH = 560;
const HEIGHT = 480;
const AZIMUTH = 40;
const ELEVATION = 31;

// Heavy rounded obsidian plinth on 4 flanged feet
const PLINTH = { x: -74, y: -74, w: 148, d: 148, r: 16 };
const PLINTH_H = 12;
const FOOT_H = 5;
const DECK_Z = 0;

// Turning 3D resonant mastering disc + stepped acoustic spire
const DISC_R = 54;
const SKIRT_Z1 = 4.4;
const BEVEL_Z1 = 7.2;
const FACE_Z = 8.2;
const FACE_R = 50.5;
const HUB_R = 16;

export const P = k.fitProjection(
  [
    ...k.boxCorners(PLINTH, -PLINTH_H - FOOT_H, 0),
    [0, 0, 44],
    [-DISC_R, -DISC_R, FACE_Z],
    [DISC_R, DISC_R, FACE_Z],
  ],
  WIDTH,
  HEIGHT,
  { pad: 24, azimuth: AZIMUTH, elevation: ELEVATION },
);

const at = (p) => k.iso(p, P);
const S = (paths, style) => k.solidSvg(paths, style);
const L = (d, style) => k.lineSvg(d, style);
const D = (points, style) => k.dotsSvg(points, style);
const VERT = (x, y) => G.frameOf([x, y, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]);
const byDepth = (points) => [...points].sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P));

export const R = A.recorder(P);
const put = (item) =>
  R.put({
    ...item,
    shapes: item.shapes.map((shape, index) =>
      R.solid(Object.assign(shape, { name: shape.name ?? (index ? `${item.name}#${index + 1}` : item.name) })),
    ),
  });

function buildPlinth() {
  for (const [x, y] of byDepth(k.corners(PLINTH, 22))) {
    const svg =
      S(k.cylinder(x, y, 7.0, -PLINTH_H - FOOT_H, 1.8, P, 28), { tone: "lo" }) +
      S(k.cylinder(x, y, 5.2, -PLINTH_H - FOOT_H + 1.8, FOOT_H - 1.8, P, 28), { tone: "mid" });
    put({
      name: `plinth.foot.${x}.${y}`,
      layer: "back",
      at: [x, y, -PLINTH_H - FOOT_H],
      svg,
      shapes: [
        A.cylinder(x, y, 7.0, -PLINTH_H - FOOT_H, 1.8, { ground: true }),
        A.cylinder(x, y, 5.2, -PLINTH_H - FOOT_H + 1.8, FOOT_H - 1.8),
      ],
    });
  }

  const screws = k.corners(PLINTH, 12);
  const outerR = DISC_R + 5.2;
  const calTicks = k.radialTicks(0, 0, outerR, 48, 6, DECK_Z + 0.05, [1.2, 2.1], P);
  const plinthSvg =
    S(k.slabOf(PLINTH, -PLINTH_H, PLINTH_H, P, 8, 1.8), {
      tone: "mid",
      inner: L(k.sideSeam(PLINTH, -PLINTH_H + 4.4, P, 8), { tone: "faint" }),
    }) +
    L(k.planOutline(k.insetPlan(PLINTH, 5.5), DECK_Z, P, 6), { tone: "faint" }) +
    L(k.ring(0, 0, outerR, DECK_Z + 0.05, P, 72), { tone: "lo" }) +
    L(calTicks.minor, { tone: "lo" }) +
    L(calTicks.major, { tone: "mid" }) +
    L(screws.map(([x, y]) => k.ring(x, y, 2.4, DECK_Z, P, 18)).join(""), { tone: "lo" }) +
    D(screws.map(([x, y]) => at([x, y, DECK_Z])), { size: 0.5 });

  put({
    name: "plinth.base",
    layer: "back",
    at: [0, 0, -PLINTH_H],
    bias: 4,
    svg: plinthSvg,
    shapes: [A.slab(PLINTH, -PLINTH_H, PLINTH_H, { ground: true })],
  });

  // 4 corner acoustic pickup posts on plinth (3 behind/clear in back, near corner in front)
  for (const [idx, [px, py, layer]] of [
    [-56, -56, "back"],
    [56, -56, "back"],
    [-56, 56, "back"],
    [56, 56, "front"],
  ].entries()) {
    const postSvg =
      `<g data-mat="gunmetal">${S(k.cylinder(px, py, 4.4, DECK_Z, 3.2, P, 28, 0.25), { tone: "mid" })}</g>` +
      `<g data-mat="steel">${S(k.cylinder(px, py, 2.0, DECK_Z + 3.2, 8.6, P, 24, 0.2), {
        tone: "hi",
        inner: L(k.sideArc(px, py, 2.0, DECK_Z + 7.5, P, 20), { tone: "faint" }),
      })}</g>` +
      `<g data-mat="brass">${S(k.cylinder(px, py, 2.7, DECK_Z + 11.8, 2.2, P, 24, 0.2), { tone: "hi", lit: idx === 1 })}</g>`;
    put({
      name: `post.${idx}`,
      layer,
      at: [px, py, DECK_Z + 7.0],
      bias: 6,
      svg: postSvg,
      shapes: [
        A.cylinder(px, py, 4.4, DECK_Z, 3.2, { name: `post.base.${idx}` }),
        A.cylinder(px, py, 2.0, DECK_Z + 3.2, 8.6, { name: `post.stem.${idx}` }),
        A.cylinder(px, py, 2.7, DECK_Z + 11.8, 2.2, { name: `post.cap.${idx}` }),
      ],
    });
  }
}

// Live 3D Turning Signal Core
export const T = turning(P, { recorder: R });
const core = T.group("core", { turn: { pivot: [0, 0] } });
const ring = T.group("ring", { turn: { pivot: [0, 0] } });

const discLayer = T.layer("disc");
const spireLayer = T.layer("spire");
T.stack(["back", "disc", "mid", "spire", "front"]);

export const follow = (values) => ({
  ...values,
  ring: -(values.core ?? 0) * 1.5,
});

export const poses = () => Array.from({ length: 180 }, (_, i) => follow({ core: i * 2 }));

const tick = (angle, from, to) =>
  `M${(Math.sin(angle) * from).toFixed(3)} ${(-Math.cos(angle) * from).toFixed(3)}L${(Math.sin(angle) * to).toFixed(3)} ${(-Math.cos(angle) * to).toFixed(3)}`;
const ringPath = (r, steps) =>
  Array.from({ length: steps }, (_, j) => `${j ? "L" : "M"}${(r * Math.cos((j / steps) * Math.PI * 2)).toFixed(3)} ${(r * Math.sin((j / steps) * Math.PI * 2)).toFixed(3)}`).join("") + "Z";

const faceMarkup = () => {
  const rim = FACE_R - 0.8;
  const minor = [];
  const major = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    (i % 8 ? minor : major).push(tick(a, rim - (i % 8 ? 1.1 : 1.9), rim));
  }
  const grooves = [44.5, 38.5, 32.5, 26.5, 20.5]
    .map((r) => `<path class="iso-line" data-tone="faint" d="${ringPath(r, 140)}"/>`)
    .join("");
  return `<path class="iso-line" data-tone="lo" d="${ringPath(rim, 160)}"/><path class="iso-line" data-tone="lo" d="${minor.join("")}"/><path class="iso-line" data-tone="mid" d="${major.join("")}"/>${grooves}`;
};

const CORE_F = VERT(0, 0);

// DISC LAYER: Heavy knurled turning mastering platter
T.round({
  name: "core.skirt",
  group: core,
  layer: discLayer,
  F: CORE_F,
  s0: DECK_Z,
  s1: SKIRT_Z1,
  r: DISC_R,
  tone: "hi",
  crease: "lo",
  material: "steel",
  details: { ribs: { s0: DECK_Z + 0.8, s1: SKIRT_Z1 - 0.7, count: 160, fade: [0.08, 0.5], seams: true, tone: "lo" } },
});
T.round({
  name: "core.bevel",
  group: core,
  layer: discLayer,
  F: CORE_F,
  s0: SKIRT_Z1,
  s1: BEVEL_Z1,
  r: [DISC_R, FACE_R + 0.8],
  tone: "hi",
  crease: "lo",
  material: "steel",
});
const faceDisc = T.round({
  name: "core.vinyl",
  group: core,
  layer: discLayer,
  F: CORE_F,
  s0: BEVEL_Z1,
  s1: FACE_Z,
  r: FACE_R,
  tone: "hi",
  crease: "lo",
  material: "rubber",
});
T.plane({ part: faceDisc, o: [0, 0, FACE_Z], u: [1, 0, 0], v: [0, 1, 0], svg: faceMarkup(), fade: [0.04, 0.3] });

// SPIRE LAYER: Counter-rotating machined brass/gunmetal acoustic turret + 4 orbital harmonic resonator lugs
T.round({
  name: "spire.collar",
  group: ring,
  layer: spireLayer,
  F: CORE_F,
  s0: FACE_Z,
  s1: FACE_Z + 3.4,
  r: HUB_R,
  tone: "hi",
  crease: "lo",
  material: "brass",
  details: {
    ribs: { s0: FACE_Z + 0.5, s1: FACE_Z + 2.9, count: 64, seams: true, tone: "lo" },
    bolts: [{ s: FACE_Z + 3.4, r: 13.4, count: 8, size: 0.45 }],
  },
});

for (let i = 0; i < 4; i++) {
  const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
  const cx = Math.cos(a) * 11.2;
  const cy = Math.sin(a) * 11.2;
  T.round({
    name: `spire.lug.${i}`,
    group: ring,
    layer: spireLayer,
    F: VERT(cx, cy),
    s0: FACE_Z + 3.4,
    s1: FACE_Z + 8.0,
    r: 2.3,
    tone: "hi",
    lit: i === 0,
    material: i % 2 === 0 ? "chrome" : "gunmetal",
    details: { seams: [FACE_Z + 5.6] },
  });
}

T.round({
  name: "spire.drum",
  group: core,
  layer: spireLayer,
  F: CORE_F,
  s0: FACE_Z + 3.4,
  s1: FACE_Z + 12.6,
  r: [8.4, 6.8],
  tone: "hi",
  crease: "lo",
  material: "gunmetal",
  details: { seams: [FACE_Z + 6.4, FACE_Z + 9.6] },
});
T.round({
  name: "spire.ring",
  group: core,
  layer: spireLayer,
  F: CORE_F,
  s0: FACE_Z + 12.6,
  s1: FACE_Z + 16.0,
  r: 8.6,
  tone: "hi",
  crease: "lo",
  material: "brass",
  details: { ribs: { s0: FACE_Z + 13.1, s1: FACE_Z + 15.5, count: 48, seams: true, tone: "lo" } },
});
T.round({
  name: "spire.crown",
  group: core,
  layer: spireLayer,
  F: CORE_F,
  s0: FACE_Z + 16.0,
  s1: FACE_Z + 22.8,
  r: [5.4, 3.2],
  tone: "hi",
  crease: "lo",
  material: "chrome",
  details: { seams: [FACE_Z + 19.2] },
});
const tipPart = T.round({
  name: "spire.beacon",
  group: core,
  layer: spireLayer,
  F: CORE_F,
  s0: FACE_Z + 22.8,
  s1: FACE_Z + 27.0,
  r: 1.65,
  ends: ["flat", "dome"],
  tone: "hi",
  lit: true,
  material: "chrome",
});

buildPlinth();
const out = T.build({ statics: R.items, poses });
A.settle(R, P);

const layerOf = (name) => R.items.filter((item) => item.layer === name).sort((a, b) => a.key - b.key).map((item) => item.svg);
const BACK = [`<path class="iso-halo" d="${k.haloOf(PLINTH, -PLINTH_H - FOOT_H, PLINTH_H, P)}"/>`, ...layerOf("back")];
const MID = layerOf("mid");
const FRONT = layerOf("front");

if (argv.includes("--audit")) {
  A.auditOrExit(R, P);
  TA.orbitOrExit(T, R, P, {
    sweep: { at: (x) => follow({ core: x }), from: 0, to: 360, frame: 1.0 },
    quick: argv.includes("--quick"),
  });
}

const CORE = {
  width: WIDTH,
  height: HEIGHT,
  back: BACK.join(""),
  mid: MID.join(""),
  front: FRONT.join(""),
  layers: {
    disc: out.layerSvg("disc", { width: WIDTH, height: HEIGHT }),
    spire: out.layerSvg("spire", { width: WIDTH, height: HEIGHT }),
  },
  turn: out.data,
  css: out.css,
  gl: {
    W: WIDTH,
    H: HEIGHT,
    camera: glCamera(P),
    faceZ: FACE_Z,
    faceR: FACE_R,
    hubR: HUB_R,
    tip: [0, 0, FACE_Z + 27.0],
    tipPart: tipPart.name,
  },
};

writeFileSync(join(ROOT, "src/anatomy/core.json"), JSON.stringify(CORE));

if (argv.includes("--html")) {
  const backSvg = k.figureSvg({ width: WIDTH, height: HEIGHT, label: "Rawchunks 3D Signal Core", body: BACK });
  const frontSvg = `<svg xmlns="http://www.w3.org/2000/svg" class="iso-svg iso-layer" viewBox="0 0 ${WIDTH} ${HEIGHT}" aria-hidden="true">${FRONT.join("")}</svg>`;
  const stage = `<div class="iso-stage iso-turn rc-core-stage">${backSvg}${CORE.layers.disc}${CORE.layers.spire}${frontSvg}</div>`;
  const page = k.pageHtml({
    title: "Rawchunks Signal Core",
    theme: "dark",
    body: k.plateHtml({
      fig: "",
      title: "",
      hint: "",
      readout: "",
      keys: [],
      caption: "",
      body: `<style>${out.css}</style>${stage}`,
    }),
    script:
      turnScript() +
      glScript() +
      `const ctrl = TURN.mount(document.querySelector(".rc-core-stage"), ${JSON.stringify(CORE.turn)}, { follow: ${follow.toString()} }); ctrl.set({ core: 28 });`,
    width: 600,
  });
  writeFileSync("/Users/jabyl/.gemini/antigravity/brain/91fab7a7-1546-4b8c-9667-ae8789b9f666/scratch/core.html", page);
}

console.log(`built core.json · ${(JSON.stringify(CORE).length / 1024).toFixed(0)} KB · ${out.report.parts} live parts · build ${out.report.seconds.toFixed(1)} s`);
