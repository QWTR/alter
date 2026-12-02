// Drawn animals: the 2D cartoon version of every Animal, for the drawn looks (cartoon, comic, paper, sketch) — so a dog
// next to a drawn person is drawn too. Same props as Animal; you never use this directly.
import React, { useContext, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Blob, pick, popIn, usePlace } from './core3d';
import { RECIPES, ShadeCtx, useLook } from './look';
import { shade } from './people';
import { ANIMALS, QUADS, setDrawnAnimal, type AnimalProps } from './animals';

const INK = '#17141c';
type G = CanvasRenderingContext2D;
const ell = (g: G, x: number, y: number, rx: number, ry: number, rot = 0) => g.ellipse(x, y, Math.max(0.001, rx), Math.max(0.001, ry), rot, 0, Math.PI * 2);
function fillShape(g: G, lw: number, fill: string, make: () => void) { g.beginPath(); make(); g.fillStyle = fill; g.fill(); g.strokeStyle = INK; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
function line(g: G, width: number, color: string, make: () => void) { g.beginPath(); make(); g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); }
function tube(g: G, lw: number, pts: [number, number][], width: number, color: string) {
  const path = () => { g.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) g.lineTo(p[0], p[1]); };
  line(g, width + lw * 1.8, INK, path); line(g, width, color, path);
}
const dot = (g: G, x: number, y: number, r: number, color: string) => { g.beginPath(); ell(g, x, y, r, r); g.fillStyle = color; g.fill(); };

interface Biped2D { h: number; w: number; color: string; belly: string; beak: string; feet: string }
const BIPEDS2D: Record<string, Biped2D> = {
  chicken: { h: 0.46, w: 0.3, color: '#fbf7ee', belly: '#fbf7ee', beak: '#f0a23a', feet: '#f0a23a' },
  duck: { h: 0.42, w: 0.3, color: '#ffd84a', belly: '#ffe680', beak: '#f08a2a', feet: '#f08a2a' },
  penguin: { h: 0.78, w: 0.42, color: '#23252b', belly: '#fbfbf7', beak: '#f0a23a', feet: '#f0a23a' },
  frog: { h: 0.26, w: 0.34, color: '#5fb64a', belly: '#c9ec9a', beak: '', feet: '#4c9a3b' },
  owl: { h: 0.48, w: 0.36, color: '#8a6238', belly: '#e7d3ab', beak: '#f0a23a', feet: '#f0a23a' },
};

/** A four-legged animal seen from its side (dir = +1 looks to the right of the picture), from the front or from behind. */
function drawQuad(g: G, kind: string, o: { sx: number; front: number; t: number; cyc: number; walking: boolean; color?: string; color2?: string; collar?: string; happy?: boolean; sit?: boolean; sleep?: boolean; talk?: boolean }) {
  const q = QUADS[kind];
  const c = o.color ?? q.color, c2 = o.color2 ?? q.belly ?? shade(c, 1.2);
  const [W, H, L] = q.body;
  const lw = Math.max(0.018, Math.min(0.045, (H + L) * 0.022));
  const hr = Math.max(q.head[0], q.head[1]) * 0.62; // the head, a little bigger than life: it is a cartoon
  const legW = Math.max(lw * 1.6, q.legW * 0.62);
  const legH = o.sleep ? 0.02 : q.legH;
  const baseY = legH + H / 2;
  const side = Math.abs(o.sx) > 0.42 || o.front < -0.2 ? Math.abs(o.sx) : 0;
  const dir = o.sx >= 0 ? 1 : -1;
  const back = o.front < -0.55 && Math.abs(o.sx) < 0.55;
  const wag = Math.sin(o.t * (o.happy ? 18 : 3)) * (o.happy ? 0.5 : 0.15);
  const face = (hx: number, hy: number, turn: number) => {
    // turn: 0 = looks at us, ±1 = in profile
    const eyeY = hy + hr * 0.12, ex = hr * 0.42 * (1 - Math.abs(turn) * 0.45);
    const sn = q.snout, sr = Math.max(sn[0], sn[2]) * 0.6;
    const sxp = hx + turn * (hr * 0.72 + (kind === 'horse' || kind === 'zebra' || kind === 'deer' || kind === 'cow' ? sr * 0.5 : 0)), syp = hy - hr * 0.3;
    if (kind === 'elephant') {
      line(g, hr * 0.42 + lw * 1.8, INK, () => { g.moveTo(sxp, syp + hr * 0.1); g.quadraticCurveTo(sxp + turn * hr * 0.5, syp - hr * 0.9, sxp + turn * hr * 0.15 + wag * 0.1, hy - hr * 1.7); });
      line(g, hr * 0.42, c, () => { g.moveTo(sxp, syp + hr * 0.1); g.quadraticCurveTo(sxp + turn * hr * 0.5, syp - hr * 0.9, sxp + turn * hr * 0.15 + wag * 0.1, hy - hr * 1.7); });
    } else {
      fillShape(g, lw, q.belly && kind !== 'cow' ? c2 : shade(c, 1.12), () => ell(g, sxp, syp, sr * (1.05 - Math.abs(turn) * 0.1), sr * 0.78));
      fillShape(g, lw * 0.7, q.nose ?? '#22201f', () => ell(g, sxp + turn * sr * 0.7, syp + sr * 0.3, sr * 0.3, sr * 0.22));
      if (o.talk) fillShape(g, lw * 0.7, '#6b1f24', () => ell(g, sxp + turn * sr * 0.2, syp - sr * 0.5, sr * 0.4, sr * (0.15 + Math.abs(Math.sin(o.t * 13)) * 0.35)));
      else if (o.happy) { line(g, lw * 0.9, INK, () => g.arc(sxp + turn * sr * 0.2, syp - sr * 0.2, sr * 0.5, Math.PI * 1.15, Math.PI * 1.85)); fillShape(g, lw * 0.6, '#ef7f8e', () => ell(g, sxp + turn * sr * 0.2, syp - sr * 0.85, sr * 0.2, sr * 0.3)); }
    }
    [-1, 1].forEach((s) => {
      const x = hx + turn * hr * 0.3 + s * ex;
      if (Math.abs(x - hx) > hr * 0.85) return;
      if (o.sleep) line(g, lw * 0.9, INK, () => g.arc(x, eyeY + hr * 0.08, hr * 0.13, Math.PI * 1.1, Math.PI * 1.9));
      else { dot(g, x, eyeY, hr * 0.12, INK); dot(g, x + hr * 0.035, eyeY + hr * 0.045, hr * 0.04, '#ffffff'); }
    });
    if (q.extra === 'whiskers') [-1, 1].forEach((s) => [0.1, -0.1].forEach((dy) => line(g, lw * 0.45, INK, () => { g.moveTo(sxp + s * sr * 0.8, syp + dy * hr); g.lineTo(sxp + s * (sr + hr * 0.5), syp + dy * hr * 2.2); })));
  };
  const ears = (hx: number, hy: number, turn: number) => {
    [-1, 1].forEach((s) => {
      const x = hx + s * hr * 0.68 * (1 - Math.abs(turn) * 0.35) - turn * hr * 0.2, y = hy + hr * 0.62;
      switch (q.ear) {
        case 'point': fillShape(g, lw, c, () => { g.moveTo(x - hr * 0.3, y - hr * 0.1); g.lineTo(x + s * hr * 0.1, y + hr * 0.62); g.lineTo(x + hr * 0.3, y - hr * 0.1); g.closePath(); }); break;
        case 'flop': fillShape(g, lw, shade(c, 0.72), () => ell(g, x + s * hr * 0.22, y - hr * 0.42, hr * 0.24, hr * 0.5, s * -0.25)); break;
        case 'round': fillShape(g, lw, c, () => ell(g, x, y + hr * 0.1, hr * 0.3, hr * 0.3)); break;
        case 'long': fillShape(g, lw, c, () => ell(g, x - s * hr * 0.2, y + hr * 0.75, hr * 0.2, hr * 0.8, s * 0.12)); break;
        case 'big': fillShape(g, lw, kind === 'elephant' ? shade(c, 0.86) : c, () => ell(g, x + s * hr * 0.35, y - hr * (kind === 'elephant' ? 0.5 : 0), hr * (kind === 'elephant' ? 0.6 : 0.42), hr * (kind === 'elephant' ? 0.8 : 0.42))); break;
        default: break;
      }
    });
    if (q.extra === 'horns') [-1, 1].forEach((s) => line(g, lw * 2.2, '#efe6cf', () => { g.moveTo(hx + s * hr * 0.35, hy + hr * 0.8); g.quadraticCurveTo(hx + s * hr * 0.9, hy + hr * 1.0, hx + s * hr * 0.75, hy + hr * 1.45); }));
    if (q.extra === 'antlers') [-1, 1].forEach((s) => line(g, lw * 1.5, '#8a6a45', () => { g.moveTo(hx + s * hr * 0.3, hy + hr * 0.8); g.lineTo(hx + s * hr * 0.6, hy + hr * 1.8); g.moveTo(hx + s * hr * 0.45, hy + hr * 1.3); g.lineTo(hx + s * hr * 1.0, hy + hr * 1.6); }));
  };
  const coat = (clip: () => void) => {
    // patches, stripes: drawn inside the shape
    if (q.extra !== 'spots' && q.extra !== 'stripes' && !(o.color2 && kind !== 'cow')) return;
    g.save(); g.beginPath(); clip(); g.clip();
    if (q.extra === 'spots') { g.fillStyle = o.color2 ?? '#2b2623'; [[-0.25, 0.2, 0.26], [0.2, -0.1, 0.3], [0.05, 0.35, 0.18]].forEach(([x, y, r]) => { g.beginPath(); ell(g, x * L, baseY + y * H, r * H, r * H * 0.8); g.fill(); }); }
    if (q.extra === 'stripes') { g.strokeStyle = '#1d1b1a'; g.lineWidth = L * 0.045; for (let i = -4; i <= 4; i++) { g.beginPath(); g.moveTo(i * L * 0.13, baseY + H); g.lineTo(i * L * 0.13 + L * 0.05, baseY - H); g.stroke(); } }
    g.restore();
  };
  const collarAt = (x: number, y: number, w: number) => { if (o.collar) fillShape(g, lw, o.collar, () => g.roundRect(x - w / 2, y - hr * 0.12, w, hr * 0.24, hr * 0.1)); };

  if (side === 0 && !back) {
    // ----- from the front -----
    const bw = W * 0.62;
    const sitF = !!o.sit && !o.sleep;
    // the tail shows at the side, wagging
    if (q.tail !== 'none' && q.tail !== 'stub' && q.tail !== 'curl') tube(g, lw, [[bw * 0.7, baseY - H * 0.1], [bw * 1.25, baseY + H * 0.35 + wag * H]], lw * 2.4, c);
    if (sitF) [-1, 1].forEach((s) => fillShape(g, lw, shade(c, 0.85), () => ell(g, s * bw * 0.95, legW * 0.6, legW * 1.1, legW * 0.6)));
    if (!(o.sit && !o.sleep)) [-1, 1].forEach((s) => tube(g, lw, [[s * bw * 0.55, baseY - H * 0.2], [s * bw * 0.55, 0.03]], legW, c));
    const cy = sitF ? (legH + H) * 0.52 : baseY, ry = sitF ? (legH + H) * 0.5 : H * 0.52;
    fillShape(g, lw, c, () => ell(g, 0, cy, bw * (sitF ? 0.92 : 1), ry));
    if (q.belly) fillShape(g, lw * 0.6, c2, () => ell(g, 0, cy - ry * 0.2, bw * 0.55, ry * 0.62));
    if (sitF) [-1, 1].forEach((s) => tube(g, lw, [[s * bw * 0.4, cy], [s * bw * 0.4, 0.03]], legW, c));
    const hy = baseY + H * 0.3 + q.headUp * 0.6 + hr * 0.35;
    if (q.extra === 'lionmane') fillShape(g, lw, '#a9652a', () => ell(g, 0, hy, hr * 1.5, hr * 1.5));
    ears(0, hy, 0);
    fillShape(g, lw, c, () => ell(g, 0, hy, hr, hr * 0.94));
    if (q.extra === 'wool') [-0.6, 0, 0.6].forEach((k) => fillShape(g, lw, c, () => ell(g, k * hr, hy + hr * 0.8, hr * 0.42, hr * 0.36)));
    collarAt(0, hy - hr * 0.98, hr * 1.3);
    face(0, hy, o.sx * 0.6);
    return;
  }
  // ----- from the side (or from behind, a little turned) -----
  g.save();
  g.scale(dir, 1);
  const sitA = o.sit && !o.sleep ? 0.5 : 0;
  // tail
  const tx = sitA ? -L * 0.36 : -L * 0.48, ty = sitA ? legH * 0.55 + H * 0.2 : baseY + H * 0.15;
  const TH = Math.min(H, 0.7);
  const tailTo = (len: number, up: number) => { g.moveTo(tx, ty); g.quadraticCurveTo(tx - len * 0.6, ty + up * 0.3 + wag * len, tx - len, ty + up + wag * len * 1.6); };
  switch (q.tail) {
    case 'thin': tube(g, lw, [[tx, ty], [tx - H * 0.45, ty + H * 0.45 + wag * H]], lw * 2.2, c); break;
    case 'long': line(g, lw * 3 + lw * 1.8, INK, () => tailTo(L * 0.6, H * 0.6)); line(g, lw * 3, c, () => tailTo(L * 0.6, H * 0.6)); break;
    case 'bushy': fillShape(g, lw, kind === 'fox' ? c : shade(c, 0.7), () => ell(g, tx - L * 0.22, ty + wag * 0.1, L * 0.3, H * 0.26, -0.5)); break;
    case 'curl': line(g, lw * 2, shade(c, 0.85), () => g.arc(tx - H * 0.12, ty + H * 0.1, H * 0.13, 0, Math.PI * 1.6)); break;
    case 'stub': fillShape(g, lw, kind === 'rabbit' ? '#ffffff' : c, () => ell(g, tx, ty, H * 0.16, H * 0.16)); break;
    case 'tuft': line(g, lw * 2.4 + lw * 1.6, INK, () => tailTo(TH * 0.5, -TH * 0.6)); line(g, lw * 2.4, c, () => tailTo(TH * 0.5, -TH * 0.6)); fillShape(g, lw, shade(c, 0.5), () => ell(g, tx - TH * 0.5, ty - TH * 0.6 + wag * TH * 0.8, TH * 0.1, TH * 0.14)); break;
    default: break;
  }
  // legs (the far pair a shade darker)
  const leg = (x: number, phase: number, far: boolean) => {
    const sw = o.walking ? Math.sin(o.cyc + phase) * legH * 0.42 : 0;
    const lift = o.walking ? Math.max(0, Math.cos(o.cyc + phase)) * legH * 0.18 : 0;
    const col = far ? shade(c, 0.78) : c;
    if (sitA && x < 0) { tube(g, lw, [[x, legH * 0.5], [x + L * 0.2, 0.04]], legW * 1.25, col); return; }
    tube(g, lw, [[x, baseY - H * 0.25], [x + sw * 0.4, legH * 0.5 + lift], [x + sw, 0.03 + lift]], legW, col);
    if (q.hoof) fillShape(g, lw * 0.7, q.hoof, () => ell(g, x + sw, 0.035 + lift, legW * 0.62, legW * 0.36));
  };
  if (legH > 0.04) { leg(-L * 0.3 + legW * 0.6, Math.PI, true); leg(L * 0.3 + legW * 0.6, 0, true); }
  // body
  g.save();
  // sitting: the back end is on the ground, the chest up
  const bodyPath = () => (sitA ? ell(g, -L * 0.08, legH * 0.55 + H * 0.5, L * 0.44, H * 0.56, 0.6) : ell(g, 0, baseY, L * 0.52, H * 0.54));
  fillShape(g, lw, c, bodyPath);
  if (q.belly && q.extra !== 'spots') { g.save(); g.beginPath(); bodyPath(); g.clip(); g.fillStyle = c2; g.beginPath(); ell(g, L * 0.05, baseY - H * 0.5, L * 0.42, H * 0.3); g.fill(); g.restore(); line(g, lw, INK, bodyPath); }
  coat(bodyPath);
  if (q.extra === 'spots' || q.extra === 'stripes') line(g, lw, INK, bodyPath);
  if (q.extra === 'wool') [-0.36, -0.12, 0.12, 0.36].forEach((k) => fillShape(g, lw, c, () => ell(g, k * L, baseY + H * 0.42, L * 0.15, H * 0.2)));
  // neck + head
  const neck = q.neck ?? 0;
  const hx = L * 0.4 + q.headFwd * 0.35 - (back ? L * 0.2 : 0) - (sitA ? L * 0.16 : 0), hy = baseY + H * 0.2 + q.headUp * 0.62 + hr * 0.1 + (sitA ? H * 0.42 : 0) - (o.sleep ? H * 0.25 : 0);
  tube(g, lw, [[L * 0.3 - (sitA ? L * 0.14 : 0), baseY + H * 0.12 + (sitA ? H * 0.3 : 0)], [hx - hr * 0.25, hy - hr * 0.25]], Math.min(H * 0.5, hr * 1.1) * (neck ? 0.8 : 1), c);
  if (q.extra === 'mane') line(g, lw * 3.2, shade(c, 0.45), () => { g.moveTo(L * 0.3, baseY + H * 0.45); g.lineTo(hx - hr * 0.5, hy + hr * 0.7); });
  if (q.extra === 'lionmane') fillShape(g, lw, '#a9652a', () => ell(g, hx - hr * 0.15, hy, hr * 1.45, hr * 1.45));
  g.scale(dir, 1); // the face is drawn the right way round
  const hX = hx * dir;
  ears(hX, hy, back ? 0 : dir * 0.7);
  fillShape(g, lw, c, () => ell(g, hX, hy, hr, hr * 0.94));
  collarAt(hX - dir * hr * 0.75, hy - hr * 0.8, hr * 0.9);
  if (!back) face(hX, hy, dir * 0.72);
  g.restore();
  // the near legs over the body
  if (legH > 0.04) { leg(-L * 0.3 - legW * 0.3, 0, false); leg(L * 0.3 - legW * 0.3, Math.PI, false); }
  g.restore();
}

function drawBiped(g: G, kind: string, o: { sx: number; front: number; t: number; cyc: number; walking: boolean; color?: string; color2?: string; happy?: boolean; sleep?: boolean; talk?: boolean }) {
  const b = BIPEDS2D[kind];
  const c = o.color ?? b.color, c2 = o.color2 ?? b.belly;
  const lw = Math.max(0.016, b.h * 0.05);
  const turn = Math.max(-1, Math.min(1, o.sx * 1.3));
  const back = o.front < -0.4;
  const frog = kind === 'frog';
  const legH = frog ? 0.02 : b.h * 0.14;
  const wob = o.walking ? Math.sin(o.cyc * 2) * 0.08 : 0;
  g.save(); g.rotate(wob);
  [-1, 1].forEach((s) => { const lift = o.walking ? Math.max(0, Math.sin(o.cyc * 2 + (s > 0 ? Math.PI : 0))) * 0.04 : 0; fillShape(g, lw, b.feet, () => ell(g, s * b.w * 0.24 + turn * 0.03, 0.025 + lift, b.w * (frog ? 0.26 : 0.17), 0.028)); });
  const by = legH + b.h * 0.34, hr = b.w * (frog ? 0.4 : 0.34), hy = legH + b.h * (frog ? 0.62 : 0.78);
  fillShape(g, lw, c, () => ell(g, 0, by, b.w * 0.5, b.h * 0.38));
  if (!back) fillShape(g, lw * 0.6, c2, () => ell(g, turn * b.w * 0.14, by - b.h * 0.03, b.w * 0.3, b.h * 0.28));
  const flap = o.happy || (kind !== 'frog' && o.walking) ? Math.sin(o.t * 14) * 0.5 : 0;
  if (!frog) [-1, 1].forEach((s) => fillShape(g, lw, shade(c, 0.85), () => ell(g, s * b.w * 0.48, by + flap * 0.04, b.w * 0.12, b.h * 0.24, s * (0.2 + flap))));
  fillShape(g, lw, c, () => ell(g, turn * hr * 0.2, hy, hr, hr * (frog ? 0.7 : 0.95)));
  if (kind === 'chicken') fillShape(g, lw, '#e0354b', () => ell(g, turn * hr * 0.2, hy + hr * 0.95, hr * 0.3, hr * 0.26));
  if (kind === 'owl') [-1, 1].forEach((s) => fillShape(g, lw, c, () => { g.moveTo(s * hr * 0.5, hy + hr * 0.6); g.lineTo(s * hr * 0.95, hy + hr * 1.25); g.lineTo(s * hr * 0.9, hy + hr * 0.4); g.closePath(); }));
  if (!back) {
    const fx = turn * hr * 0.55;
    [-1, 1].forEach((s) => {
      const x = fx + s * hr * 0.42 * (1 - Math.abs(turn) * 0.4), y = hy + hr * (frog ? 0.5 : 0.15);
      if (Math.abs(x - turn * hr * 0.2) > hr * 0.92 && !frog) return;
      if (frog || kind === 'owl' || kind === 'penguin') fillShape(g, lw * 0.7, '#ffffff', () => ell(g, x, y, hr * 0.3, hr * 0.3));
      if (o.sleep) line(g, lw, INK, () => { g.moveTo(x - hr * 0.14, y); g.lineTo(x + hr * 0.14, y); }); else dot(g, x, y, hr * 0.13, INK);
    });
    if (b.beak) fillShape(g, lw * 0.8, b.beak, () => { const y = hy - hr * 0.2; const open = o.talk ? Math.abs(Math.sin(o.t * 13)) * hr * 0.2 : 0; g.moveTo(fx - hr * 0.22, y + hr * 0.12 + open); g.lineTo(fx + turn * hr * 0.75 + (turn === 0 ? 0 : 0), y - hr * 0.1 - (Math.abs(turn) < 0.3 ? hr * 0.28 : 0)); g.lineTo(fx + hr * 0.22, y + hr * 0.12 + open); g.closePath(); });
    else line(g, lw, INK, () => g.arc(fx, hy + hr * 0.1, hr * 0.55, Math.PI * 1.15, Math.PI * 1.85));
  }
  g.restore();
}

function drawFish(g: G, o: { sx: number; t: number; color?: string; color2?: string }) {
  const c = o.color ?? '#f08a2a', lw = 0.02, dir = o.sx >= 0 ? 1 : -1;
  g.save(); g.scale(dir, 1);
  const wag = Math.sin(o.t * 8) * 0.3;
  fillShape(g, lw, shade(c, 0.85), () => { g.moveTo(-0.16, 0.2); g.lineTo(-0.36, 0.34 + wag * 0.1); g.lineTo(-0.36, 0.06 + wag * 0.1); g.closePath(); });
  fillShape(g, lw, c, () => ell(g, 0, 0.2, 0.22, 0.13));
  fillShape(g, lw * 0.7, o.color2 ?? shade(c, 1.3), () => { g.moveTo(-0.02, 0.2); g.lineTo(-0.12, 0.12); g.lineTo(-0.12, 0.26); g.closePath(); });
  dot(g, 0.12, 0.23, 0.03, '#ffffff'); dot(g, 0.125, 0.23, 0.016, INK);
  g.restore();
}

/** An animal drawn in 2D inside the 3D world (the drawn looks use it for every <Animal>). */
export const DrawnAnimal: React.FC<AnimalProps> = (props) => {
  const { scale = 1, at, jump, happy, sleep } = props;
  const kind = pick('Animal', props.kind, ANIMALS as unknown as readonly string[], 'dog');
  const recipe = RECIPES[useLook()];
  const { p, r, d, moving, t } = usePlace(props);
  const camera = useThree((s) => s.camera);
  const viewH = useThree((s) => s.size.height);
  const shadeC = useContext(ShadeCtx);
  const store = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = tex.magFilter = THREE.LinearFilter;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
    return { canvas, tex, mat, depth, edge: document.createElement('canvas') };
  }, []);
  const k = at === undefined ? 1 : popIn(t, at);
  if (k <= 0) return null;
  store.mat.color.set(shadeC);
  const q = QUADS[kind];
  const b = BIPEDS2D[kind];
  // how much room the drawing needs, in metres
  const tall = q ? q.legH + q.body[1] + q.headUp + Math.max(q.head[0], q.head[1]) * 1.9 + (q.ear === 'long' ? 0.4 : 0.15) : b ? b.h * 1.5 : 0.6;
  const wide = q ? q.body[2] * 1.5 + q.headFwd + Math.max(q.head[0], q.head[1]) * 2.4 + (kind === 'elephant' ? 1 : 0.3) : b ? b.w * 2.4 : 0.9;
  const span = Math.max(0.9, tall * 1.25, wide * 1.15);
  const half = q ? Math.min(q.body[2] * 0.42, 0.9) : b ? b.w * 0.5 : 0.25; // what the scene check counts as its body
  const foot = span * 0.1;
  const all = scale * k;
  const camA = Math.atan2(camera.position.x - p[0], camera.position.z - p[2]);
  const sx = Math.sin(r - camA), front = Math.cos(r - camA);
  const dist = Math.max(0.5, Math.hypot(camera.position.x - p[0], camera.position.y - p[1] - 0.5, camera.position.z - p[2]));
  const fov = (camera as THREE.PerspectiveCamera).fov ?? 50;
  const onScreen = (viewH / (2 * dist * Math.tan((fov * Math.PI) / 360))) * all;
  const px = Math.min(1500 / span, Math.max(60, Math.pow(2, Math.ceil(Math.log2(Math.max(1, onScreen * 1.15)) * 2) / 2)));
  const size = Math.round(px * span);
  const { canvas, tex, mat, depth } = store;
  if (canvas.width !== size) { canvas.width = canvas.height = size; tex.dispose(); }
  const g = canvas.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, size, size);
  g.setTransform(px, 0, 0, -px, size / 2, size - foot * px);
  const speed = q ? Math.max(3, 2.2 / Math.max(0.15, q.legH)) : 9;
  const view = { sx, front, t, cyc: d * speed, walking: moving && !sleep && !props.sit, color: props.color, color2: props.color2, collar: props.collar, happy, sit: props.sit, sleep, talk: props.talk };
  if (kind === 'fish') drawFish(g, view); else if (b) drawBiped(g, kind, view); else drawQuad(g, kind, view);
  if (recipe.sticker) {
    const e = store.edge;
    if (e.width !== size) e.width = e.height = size;
    const eg = e.getContext('2d')!;
    eg.globalCompositeOperation = 'source-over'; eg.clearRect(0, 0, size, size);
    const rr = Math.max(2, 0.03 * px);
    for (let i = 0; i < 12; i++) eg.drawImage(canvas, Math.cos((i / 12) * Math.PI * 2) * rr, Math.sin((i / 12) * Math.PI * 2) * rr);
    eg.globalCompositeOperation = 'source-in'; eg.fillStyle = '#fffdf6'; eg.fillRect(0, 0, size, size);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-over'; g.drawImage(e, 0, 0); g.globalCompositeOperation = 'source-over';
  }
  tex.needsUpdate = true;
  const hop = jump ? Math.abs(Math.sin(t * 6)) * 0.5 : happy && !props.sit ? Math.abs(Math.sin(t * 8)) * 0.06 : 0;
  const swim = kind === 'fish' ? Math.sin(t * 2) * 0.05 : 0;
  return (
    <group position={[p[0], p[1], p[2]]}>
      {p[1] < 0.5 && kind !== 'fish' && <Blob r={(q ? q.body[2] * 0.5 : 0.22) * all} />}
      <group rotation={[0, camA, 0]} scale={all}>
        <mesh position={[0, span / 2 - foot + (hop + swim) / all, 0]} material={mat} customDepthMaterial={depth} castShadow userData={{ drawn: true, cut: [-half, -(span / 2 - foot), half, -(span / 2 - foot) + tall * 0.78] }}>
          <planeGeometry args={[span, span]} />
        </mesh>
      </group>
    </group>
  );
};
setDrawnAnimal(DrawnAnimal);
