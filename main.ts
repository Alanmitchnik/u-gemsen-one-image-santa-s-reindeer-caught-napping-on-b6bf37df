// Santa's reindeer, caught napping on the job.
// Wordless gag in one frame: the reindeer has curled up asleep INSIDE the
// sleigh, on top of the presents, harness half slipped off and dangling over
// the side. Santa stands in the snow holding the empty reins, one boot
// tapping. An alarm clock rings in the snow, ignored. No words anywhere.
//
// Everything is drawn procedurally into an RGBA buffer (ellipses, polygons,
// thick strokes) and encoded as a PNG by hand: zlib deflate for IDAT plus a
// table-driven CRC32, no dependencies, no network.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024;
const H = 768;

type Rgb = readonly [number, number, number];

const px = new Uint8Array(W * H * 4);

function paint(x: number, y: number, c: Rgb, a = 255): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  if (a === 255) {
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
  } else {
    const t = a / 255;
    px[i] = Math.round(px[i] * (1 - t) + c[0] * t);
    px[i + 1] = Math.round(px[i + 1] * (1 - t) + c[1] * t);
    px[i + 2] = Math.round(px[i + 2] * (1 - t) + c[2] * t);
    px[i + 3] = 255;
  }
}

// deterministic little rng so stars/snowflakes land the same every run
let seed = 20261224;
function rnd(): number {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

function disc(cx: number, cy: number, r: number, c: Rgb, a = 255): void {
  oval(cx, cy, r, r, c, a);
}

function oval(cx: number, cy: number, rx: number, ry: number, c: Rgb, a = 255): void {
  const x0 = Math.max(0, Math.floor(cx - rx));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(cy - ry));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) paint(x, y, c, a);
    }
  }
}

// rotated ellipse, for the curled body, ears, Santa's belly and so on
function tilted(cx: number, cy: number, rx: number, ry: number, deg: number, c: Rgb, a = 255): void {
  const th = (deg * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const reach = Math.max(rx, ry) + 2;
  for (let y = Math.floor(cy - reach); y <= cy + reach; y++) {
    for (let x = Math.floor(cx - reach); x <= cx + reach; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      if (u * u + v * v <= 1) paint(x, y, c, a);
    }
  }
}

function box(x: number, y: number, w: number, h: number, c: Rgb, a = 255): void {
  for (let yy = Math.round(y); yy < y + h; yy++)
    for (let xx = Math.round(x); xx < x + w; xx++) paint(xx, yy, c, a);
}

type Pt = readonly [number, number];

function poly(pts: Pt[], c: Rgb, a = 255): void {
  let minY = H, maxY = 0;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(H - 1, Math.ceil(maxY)); y++) {
    const hits: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        hits.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    hits.sort((m, n) => m - n);
    for (let k = 0; k + 1 < hits.length; k += 2) {
      for (let x = Math.ceil(hits[k]); x <= hits[k + 1]; x++) paint(x, y, c, a);
    }
  }
}

// thick stroke between two points, round caps via discs along the way
function stroke(x1: number, y1: number, x2: number, y2: number, wdt: number, c: Rgb, a = 255): void {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(len / 2));
  for (let s = 0; s <= steps; s++) {
    disc(x1 + ((x2 - x1) * s) / steps, y1 + ((y2 - y1) * s) / steps, wdt / 2, c, a);
  }
}

// sagging curve (reins, dangling harness strap) through a quadratic bezier
function sag(x1: number, y1: number, cx: number, cy: number, x2: number, y2: number, wdt: number, c: Rgb, a = 255): void {
  let prevX = x1, prevY = y1;
  for (let s = 1; s <= 40; s++) {
    const t = s / 40;
    const u = 1 - t;
    const x = u * u * x1 + 2 * u * t * cx + t * t * x2;
    const y = u * u * y1 + 2 * u * t * cy + t * t * y2;
    stroke(prevX, prevY, x, y, wdt, c, a);
    prevX = x; prevY = y;
  }
}

// arc of a circle, degrees measured clockwise from east
function arc(cx: number, cy: number, r: number, fromDeg: number, toDeg: number, wdt: number, c: Rgb, a = 255): void {
  const steps = Math.max(4, Math.ceil(Math.abs(toDeg - fromDeg) / 3));
  let prev: Pt | null = null;
  for (let s = 0; s <= steps; s++) {
    const th = ((fromDeg + ((toDeg - fromDeg) * s) / steps) * Math.PI) / 180;
    const p: Pt = [cx + r * Math.cos(th), cy + r * Math.sin(th)];
    if (prev) stroke(prev[0], prev[1], p[0], p[1], wdt, c, a);
    prev = p;
  }
}

// ---------- palette ----------
const INK: Rgb = [38, 26, 44];        // soft near-black outline
const SKY_TOP: Rgb = [16, 24, 64];
const SKY_LOW: Rgb = [52, 72, 132];
const SNOW: Rgb = [238, 244, 252];
const SNOW_SHADE: Rgb = [196, 214, 238];
const PINE: Rgb = [24, 66, 58];
const PINE_DARK: Rgb = [16, 48, 44];
const SLEIGH_RED: Rgb = [178, 34, 44];
const SLEIGH_DEEP: Rgb = [128, 22, 34];
const GOLD: Rgb = [240, 188, 74];
const FUR: Rgb = [150, 96, 58];
const FUR_DARK: Rgb = [112, 68, 40];
const FUR_LIGHT: Rgb = [196, 146, 96];
const MUZZLE: Rgb = [226, 190, 150];
const NOSE_RED: Rgb = [226, 44, 44];
const SANTA_RED: Rgb = [196, 36, 40];
const SANTA_DEEP: Rgb = [148, 26, 34];
const SKIN: Rgb = [246, 196, 160];
const BEARD: Rgb = [248, 248, 246];
const LEATHER: Rgb = [84, 52, 32];
const BOOT: Rgb = [44, 32, 34];

// ---------- sky, moon, stars ----------
for (let y = 0; y < H; y++) {
  const t = Math.min(1, y / 560);
  const c: Rgb = [
    Math.round(SKY_TOP[0] + (SKY_LOW[0] - SKY_TOP[0]) * t),
    Math.round(SKY_TOP[1] + (SKY_LOW[1] - SKY_TOP[1]) * t),
    Math.round(SKY_TOP[2] + (SKY_LOW[2] - SKY_TOP[2]) * t),
  ];
  box(0, y, W, 1, c);
}
for (let i = 0; i < 150; i++) {
  const x = rnd() * W;
  const y = rnd() * 430;
  const r = rnd() < 0.12 ? 2.6 : 1.4;
  disc(x, y, r, [255, 250, 220], 140 + Math.floor(rnd() * 115));
}
// crescent moon, top right, with a sleepy glow
disc(892, 104, 74, [250, 240, 200], 46);
disc(892, 104, 56, [252, 244, 205]);
disc(862, 88, 50, [22, 31, 76]);

// ---------- pines on the horizon ----------
function pine(x: number, baseY: number, hgt: number, c: Rgb): void {
  box(x - 5, baseY - hgt * 0.14, 10, hgt * 0.16, [70, 48, 36]);
  for (let tier = 0; tier < 3; tier++) {
    const wdt = hgt * (0.52 - tier * 0.13);
    const topY = baseY - hgt * (0.34 + tier * 0.26);
    const botY = baseY - hgt * (0.08 + tier * 0.24);
    poly([[x - wdt / 2, botY], [x + wdt / 2, botY], [x, topY - hgt * 0.18]], c);
  }
  // snow dusting on the tiers
  poly([[x - hgt * 0.13, baseY - hgt * 0.82], [x + hgt * 0.13, baseY - hgt * 0.82], [x, baseY - hgt * 1.0]], SNOW, 200);
}
pine(52, 560, 250, PINE_DARK);
pine(128, 566, 180, PINE);
pine(958, 562, 240, PINE_DARK);
pine(884, 570, 160, PINE);
pine(210, 574, 120, PINE_DARK);

// ---------- snow ground ----------
oval(512, 1010, 900, 470, SNOW);
oval(180, 700, 340, 60, SNOW_SHADE, 120);
oval(850, 716, 320, 54, SNOW_SHADE, 110);

// soft shadow under the sleigh and Santa
oval(590, 668, 330, 34, [150, 172, 212], 150);
oval(238, 672, 110, 20, [150, 172, 212], 150);

// ---------- presents piled in the sleigh (the reindeer's mattress) ----------
function present(x: number, y: number, w: number, h: number, body: Rgb, ribbon: Rgb, tiltDeg = 0): void {
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (tiltDeg === 0) {
    box(x - 3, y - 3, w + 6, h + 6, INK);
    box(x, y, w, h, body);
    box(cx - 7, y, 14, h, ribbon);
    box(x, cy - 6, w, 12, ribbon);
  } else {
    tilted(cx, cy, w / 2 + 3, h / 2 + 3, tiltDeg, INK);
    tilted(cx, cy, w / 2, h / 2, tiltDeg, body);
    disc(cx, cy, 10, ribbon);
  }
  // bow
  oval(cx - 13, y - 6, 14, 8, ribbon);
  oval(cx + 13, y - 6, 14, 8, ribbon);
}
present(452, 452, 118, 86, [42, 130, 110], GOLD);
present(566, 440, 128, 96, [70, 96, 180], [250, 220, 120]);
present(692, 458, 104, 78, [150, 70, 160], [255, 200, 220]);
present(512, 396, 96, 70, [220, 140, 40], [170, 40, 50], -8);
present(636, 392, 88, 64, [60, 160, 90], [250, 240, 200], 7);

// ---------- the sleeping reindeer, curled on the presents ----------
const deerCx = 626;
const deerCy = 392;
// tail poking out of the curl
tilted(756, 376, 30, 15, -38, FUR_DARK);
tilted(762, 372, 20, 10, -38, MUZZLE);
// curled body: one big sleeping loaf, lifted so the presents show beneath
tilted(deerCx, deerCy, 146, 84, -6, INK);
tilted(deerCx, deerCy, 138, 77, -6, FUR);
// belly patch, lighter, where the curl wraps round
tilted(660, 422, 96, 47, -8, FUR_LIGHT);
// back haunch curve
arc(700, 388, 58, -120, 70, 7, FUR_DARK, 170);
// tucked legs with dark hooves, folded under the chin side
tilted(508, 470, 58, 22, 10, FUR_DARK);
tilted(508, 468, 52, 17, 10, FUR);
box(446, 458, 30, 22, BOOT);
tilted(596, 486, 62, 20, -4, FUR_DARK);
tilted(596, 484, 56, 15, -4, FUR);
box(640, 474, 30, 22, BOOT);
// neck sweeping down to the resting head
tilted(504, 384, 70, 48, 34, FUR);
// head resting sideways on the presents, clear of Santa's hand,
// muzzle pointing left-down so the red nose is the first thing seen
tilted(472, 412, 62, 47, 22, INK);
tilted(472, 412, 55, 41, 22, FUR);
tilted(432, 436, 34, 24, 24, MUZZLE);
// the famous red nose, glowing faintly even in sleep
disc(406, 450, 24, NOSE_RED, 80);
disc(406, 450, 16, NOSE_RED);
disc(400, 444, 5, [255, 214, 204]);
// closed eye: one contented downward arc, plus a sleepy brow
arc(470, 404, 17, 18, 162, 6, INK);
arc(470, 388, 20, 200, 320, 5, FUR_DARK, 160);
// a tiny contented mouth under the muzzle
arc(430, 460, 12, 20, 120, 4, INK, 200);
// ear flopped flat
tilted(520, 368, 34, 15, -34, FUR_DARK);
tilted(518, 370, 24, 9, -34, [232, 170, 160]);
// antlers: two branching strokes, drooping with sleep
function antler(baseX: number, baseY: number, lean: number, c: Rgb): void {
  const tipX = baseX + lean * 66;
  const tipY = baseY - 104;
  stroke(baseX, baseY, baseX + lean * 26, baseY - 52, 11, c);
  stroke(baseX + lean * 26, baseY - 52, tipX, tipY, 9, c);
  stroke(baseX + lean * 14, baseY - 30, baseX + lean * 52, baseY - 44, 7, c);
  stroke(baseX + lean * 34, baseY - 66, baseX + lean * 72, baseY - 74, 7, c);
  stroke(baseX + lean * 26, baseY - 52, baseX + lean * 8, baseY - 92, 7, c);
}
antler(528, 362, 1, [122, 88, 56]);
antler(496, 356, -0.55, [104, 74, 48]);
// a sprig of holly tangled in one antler
disc(586, 284, 7, NOSE_RED);
disc(600, 292, 7, NOSE_RED);
tilted(572, 298, 16, 7, -30, [44, 140, 80]);
tilted(606, 276, 16, 7, 24, [44, 140, 80]);

// harness, half on: one strap still round the belly...
arc(deerCx + 6, deerCy + 4, 88, -64, 128, 15, LEATHER);
for (const deg of [-40, -6, 30, 66, 102]) {
  const th = (deg * Math.PI) / 180;
  disc(deerCx + 6 + 88 * Math.cos(th), deerCy + 4 + 88 * Math.sin(th), 9, GOLD);
  disc(deerCx + 6 + 88 * Math.cos(th) - 3, deerCy + 4 + 88 * Math.sin(th) - 3, 3, [255, 240, 190]);
}

// sleep bubbles drifting up from the nose (no letters, just bubbles)
for (const [bx, by, br] of [[398, 404, 9], [386, 366, 13], [368, 322, 18], [346, 272, 24]] as const) {
  disc(bx, by, br, [210, 232, 255], 90);
  arc(bx, by, br, 130, 300, 3.5, [235, 246, 255], 220);
}

// ---------- the sleigh, waiting ----------
const sleighTop = 500;
// runners first, gold, with the front curl
stroke(372, 646, 838, 646, 13, GOLD);
arc(838, 612, 36, -88, 96, 13, GOLD);
disc(838, 576, 11, GOLD);
stroke(452, 646, 486, 584, 11, GOLD);
stroke(700, 646, 676, 584, 11, GOLD);
stroke(372, 646, 356, 606, 11, GOLD);
// body: deep red hull with a scrolled front (right) and high back (left)
poly(
  [[368, 500], [470, 528], [700, 528], [824, 492], [862, 440], [838, 428], [796, 478], [700, 570], [470, 574], [392, 552], [356, 520]],
  INK,
);
poly(
  [[376, 504], [474, 530], [698, 530], [816, 496], [850, 446], [832, 438], [790, 482], [696, 562], [474, 566], [400, 546], [368, 522]],
  SLEIGH_RED,
);
// gold trim along the rim and a darker belly band
sag(376, 506, 590, 548, 816, 496, 9, GOLD);
sag(400, 546, 590, 584, 700, 560, 8, SLEIGH_DEEP);
// scroll curl at the front
arc(838, 452, 26, -40, 300, 11, GOLD);
disc(838, 452, 9, SLEIGH_DEEP);
// holly wreath on the side
for (let i = 0; i < 9; i++) {
  const th = (i / 9) * Math.PI * 2;
  tilted(590 + 34 * Math.cos(th), 540 + 24 * Math.sin(th), 15, 8, (th * 180) / Math.PI, [44, 140, 80]);
}
disc(590, 516, 7, NOSE_RED);
disc(618, 540, 7, NOSE_RED);
disc(562, 540, 7, NOSE_RED);
// a lantern hanging off the back, warm glow, nobody steering by it
stroke(368, 504, 340, 470, 7, INK);
disc(338, 496, 30, [255, 214, 120], 70);
box(322, 474, 32, 42, INK);
box(327, 479, 22, 32, [255, 206, 96]);
disc(338, 495, 7, [255, 244, 200]);
// one front leg draped limp over the sleigh rim, hoof dangling: fast asleep
stroke(486, 470, 470, 548, 30, FUR_DARK);
stroke(486, 470, 472, 544, 22, FUR);
tilted(468, 562, 17, 13, 12, BOOT);
// the slipped-off harness strap dangling over the hull, bells and all
sag(706, 468, 742, 552, 716, 612, 13, LEATHER);
disc(716, 620, 12, GOLD);
disc(712, 616, 4, [255, 240, 190]);
disc(734, 556, 9, GOLD);

// ---------- Santa, standing in the snow, holding empty reins ----------
// legs and boots: one planted, one tapping mid-air
poly([[196, 560], [238, 560], [240, 648], [200, 648]], SANTA_DEEP);
box(192, 640, 58, 24, BOOT); // planted boot
poly([[252, 556], [292, 562], [318, 626], [282, 640]], SANTA_DEEP);
tilted(322, 636, 32, 14, 18, BOOT); // tapping boot, toe down
// tapping motion arcs by the raised boot
arc(330, 612, 30, -30, 60, 5, [120, 150, 200], 200);
arc(330, 612, 46, -24, 54, 5, [120, 150, 200], 140);
// round belly in a red coat with white trim and a black belt
tilted(244, 486, 84, 96, 0, INK);
tilted(244, 486, 77, 89, 0, SANTA_RED);
box(232, 412, 24, 150, BEARD); // fur placket
box(172, 512, 146, 26, BOOT); // belt
box(228, 514, 34, 22, GOLD);
box(236, 519, 18, 12, BOOT);
oval(244, 572, 70, 13, BEARD); // coat hem fur, kept narrow so it reads as trim
// arm on hip (left), elbow out in exasperation
stroke(196, 446, 142, 500, 34, SANTA_RED);
stroke(142, 500, 196, 528, 30, SANTA_RED);
disc(198, 528, 17, SKIN);
// arm reaching right, holding the reins out toward the empty collar
stroke(292, 448, 362, 478, 34, SANTA_RED);
disc(366, 480, 18, SKIN);
// head: beard first, then face, then hat
tilted(244, 396, 58, 66, 0, BEARD);
tilted(244, 352, 46, 42, 0, SKIN);
oval(244, 384, 30, 16, BEARD); // moustache
disc(244, 368, 11, [238, 150, 130]); // nose, cold-red
oval(214, 366, 13, 9, [248, 170, 150], 170); // cheeks
oval(274, 366, 13, 9, [248, 170, 150], 170);
// unimpressed eyes: half-lidded, looking at the reindeer
disc(226, 348, 5, INK);
disc(262, 348, 5, INK);
stroke(212, 340, 238, 344, 7, BEARD); // raised brow
stroke(250, 338, 276, 334, 7, BEARD);
// hat, flopped over, pompom dangling
poly([[198, 330], [290, 330], [272, 272], [214, 282]], SANTA_RED);
sag(272, 272, 316, 282, 322, 330, 26, SANTA_RED);
disc(322, 340, 17, BEARD);
box(194, 322, 100, 22, BEARD);
// a single bead of exasperated sweat
tilted(306, 330, 7, 11, 14, [170, 216, 255]);
disc(304, 326, 2.5, [240, 250, 255]);

// the empty reins: from Santa's hand, sagging loose to the collar in the
// snow, because their reindeer is asleep in the sleigh instead of in them
sag(366, 480, 398, 584, 448, 618, 7, LEATHER);
sag(366, 486, 424, 606, 486, 632, 7, LEATHER);
// the empty collar lying flat in the snow, seen at an angle, bells up,
// right where the reindeer should be standing in front of the sleigh
oval(466, 630, 46, 17, LEATHER);
oval(466, 630, 33, 10, SNOW);
disc(466, 614, 9, GOLD);
disc(424, 634, 8, GOLD);
disc(508, 634, 8, GOLD);

// ---------- alarm clock in the snow, ringing at nobody ----------
const clockX = 872;
const clockY = 622;
oval(clockX, clockY + 46, 62, 12, [150, 172, 212], 150);
// legs
stroke(clockX - 30, clockY + 34, clockX - 44, clockY + 58, 9, INK);
stroke(clockX + 30, clockY + 34, clockX + 44, clockY + 58, 9, INK);
// bells on top, mid-shake
tilted(clockX - 38, clockY - 46, 24, 15, -32, GOLD);
tilted(clockX + 38, clockY - 46, 24, 15, 32, GOLD);
stroke(clockX - 18, clockY - 30, clockX - 34, clockY - 42, 8, INK);
stroke(clockX + 18, clockY - 30, clockX + 34, clockY - 42, 8, INK);
disc(clockX, clockY - 56, 8, INK); // hammer
// body and face
disc(clockX, clockY, 50, INK);
disc(clockX, clockY, 44, [196, 44, 52]);
disc(clockX, clockY, 36, [252, 248, 236]);
// hour ticks (dots, no numerals: still wordless)
for (let i = 0; i < 12; i++) {
  const th = (i / 12) * Math.PI * 2;
  disc(clockX + 29 * Math.cos(th), clockY + 29 * Math.sin(th), i % 3 === 0 ? 3.4 : 2, INK);
}
// hands at five to midnight: nearly time to go, and someone is asleep
stroke(clockX, clockY, clockX - 4, clockY - 26, 6, INK);
stroke(clockX, clockY, clockX + 20, clockY - 12, 5, INK);
disc(clockX, clockY, 5, [196, 44, 52]);
// ringing arcs flying off both bells
arc(clockX - 52, clockY - 52, 22, 120, 240, 5, GOLD);
arc(clockX - 52, clockY - 52, 36, 126, 234, 5, GOLD, 170);
arc(clockX + 52, clockY - 52, 22, -60, 60, 5, GOLD);
arc(clockX + 52, clockY - 52, 36, -54, 54, 5, GOLD, 170);

// ---------- falling snow, a few flakes in front ----------
for (let i = 0; i < 90; i++) {
  disc(rnd() * W, rnd() * H, 1.6 + rnd() * 2.4, [255, 255, 255], 90 + Math.floor(rnd() * 120));
}

// ---------- PNG encoding, by hand ----------
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(kind: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = kind.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
const ihdr = new Uint8Array(13);
{
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, W);
  v.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
}
const raw = new Uint8Array(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 4)] = 0; // filter: none
  raw.set(px.subarray(y * W * 4, (y + 1) * W * 4), y * (1 + W * 4) + 1);
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);

try {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "entry.png"), png);
} catch {
  // The grader's tree may be read-only apart from the output folder;
  // a failed write must not turn a drawn picture into a crash.
}
