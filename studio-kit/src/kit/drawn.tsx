// Drawn people: a hand-drawn 2D cartoon figure standing in the 3D world (it always faces the camera, like a paper
// cut-out, and casts a real shadow). Same props as Person — in a drawn look (cartoon, comic, paper, sketch) every
// <Person> and <Crowd> is drawn this way by itself, so a scene is never rewritten to change its style.
import React, { useContext, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { rand } from './stage';
import { Blob, kitWarn, pick, popIn, useKitTag, usePlace, type V3 } from './core3d';
import { RECIPES, ShadeCtx, useLook } from './look';
import { Flight, HOLDS, MOODS, POSES, HAIRS, HATS, OUTFITS, THROWABLE, releasePoint, setDrawnPerson, shade, type PersonProps } from './people';

const INK = '#17141c';
const SPAN = 3.2; // metres the drawing covers, each way
const FOOT = 0.35; // metres of room under the feet
const D2R = Math.PI / 180;
type G = CanvasRenderingContext2D;
type Pt = [number, number];

function fillShape(g: G, lw: number, fill: string, make: () => void, ink = INK) {
  g.beginPath(); make();
  g.fillStyle = fill; g.fill();
  g.strokeStyle = ink; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke();
}
function limb(g: G, lw: number, pts: Pt[], width: number, color: string | null) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const path = () => { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) g.lineTo(p[0], p[1]); };
  if (color) { path(); g.strokeStyle = INK; g.lineWidth = width + lw * 1.8; g.stroke(); path(); g.strokeStyle = color; g.lineWidth = width; g.stroke(); }
  else { path(); g.strokeStyle = INK; g.lineWidth = width; g.stroke(); }
}
const ell = (g: G, x: number, y: number, rx: number, ry: number, rot = 0) => g.ellipse(x, y, Math.max(0.001, rx), Math.max(0.001, ry), rot, 0, Math.PI * 2);
function stroke(g: G, width: number, color: string, make: () => void) { g.beginPath(); make(); g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); }
function dot(g: G, x: number, y: number, rx: number, ry: number, color: string) { g.beginPath(); ell(g, x, y, rx, ry); g.fillStyle = color; g.fill(); }
/** Text the right way up (the drawing's y axis points up). */
function label(g: G, text: string, x: number, y: number, size: number, color: string, maxW: number) {
  g.save(); g.translate(x, y); g.scale(1, -1);
  g.font = `800 ${size}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
  const w = g.measureText(text).width;
  if (w > maxW) g.scale(maxW / w, maxW / w);
  g.fillText(text, 0, 0); g.restore();
}

/** What the hand holds, drawn around the hand (0, 0). `dir` = +1 / -1: the side the figure faces on screen. */
function drawHeld(g: G, lw: number, kind: string, color: string, text: string | undefined, t: number, dir: number) {
  const c = color === '#e8e2d0' ? null : color;
  switch (kind) {
    case 'phone': fillShape(g, lw, '#22252c', () => g.roundRect(-0.05, -0.02, 0.1, 0.19, 0.02)); dot(g, 0, 0.075, 0.032, 0.065, '#7fd2ff'); break;
    case 'cup': fillShape(g, lw, c ?? '#ffffff', () => g.roundRect(-0.06, -0.02, 0.12, 0.15, 0.02)); stroke(g, lw, INK, () => g.arc(0.075 * dir, 0.055, 0.035, -1.4, 1.4, dir < 0)); break;
    case 'bottle': fillShape(g, lw, c ?? '#4fae6a', () => { g.roundRect(-0.045, -0.04, 0.09, 0.2, 0.03); }); fillShape(g, lw, c ?? '#4fae6a', () => g.rect(-0.02, 0.16, 0.04, 0.08)); break;
    case 'bag': stroke(g, lw * 1.2, INK, () => g.arc(0, -0.06, 0.07, Math.PI, 0)); fillShape(g, lw, c ?? '#d9a05b', () => g.roundRect(-0.13, -0.32, 0.26, 0.26, 0.03)); break;
    case 'briefcase': stroke(g, lw * 1.2, INK, () => g.arc(0, -0.05, 0.05, Math.PI, 0)); fillShape(g, lw, c ?? '#6b4a2f', () => g.roundRect(-0.17, -0.28, 0.34, 0.23, 0.03)); dot(g, 0, -0.14, 0.025, 0.02, '#e2bd4f'); break;
    case 'book': fillShape(g, lw, c ?? '#c0392b', () => g.roundRect(-0.09, -0.04, 0.18, 0.24, 0.015)); stroke(g, lw * 0.7, '#ffffff', () => { g.moveTo(-0.05, 0.13); g.lineTo(0.05, 0.13); }); break;
    case 'flowers': {
      fillShape(g, lw, '#efe7d2', () => { g.moveTo(-0.07, 0.14); g.lineTo(0.07, 0.14); g.lineTo(0, -0.08); g.closePath(); });
      [[-0.07, 0.2, c ?? '#e8462f'], [0.07, 0.21, '#ffd34d'], [0, 0.27, '#ff8fb1'], [0, 0.17, '#ffffff']].forEach(([x, y, col]) => fillShape(g, lw * 0.8, col as string, () => ell(g, x as number, y as number, 0.055, 0.055)));
      break;
    }
    case 'box': fillShape(g, lw, c ?? '#c79a5b', () => g.roundRect(-0.24, -0.16, 0.48, 0.36, 0.02)); stroke(g, lw, '#ead9b0', () => { g.moveTo(-0.24, 0.1); g.lineTo(0.24, 0.1); }); break;
    case 'umbrella': {
      stroke(g, lw * 1.3, INK, () => { g.moveTo(0, -0.05); g.lineTo(0, 0.95); });
      fillShape(g, lw, c ?? '#e8462f', () => { g.arc(0, 0.9, 0.62, 0, Math.PI); g.closePath(); });
      break;
    }
    case 'mic': stroke(g, 0.05, '#2a2a30', () => { g.moveTo(0, -0.04); g.lineTo(0, 0.14); }); fillShape(g, lw, '#9aa0aa', () => ell(g, 0, 0.19, 0.06, 0.06)); break;
    case 'sign': {
      stroke(g, 0.045, '#9b7a4f', () => { g.moveTo(0, -0.1); g.lineTo(0, 0.62); });
      fillShape(g, lw, c ?? '#ffffff', () => g.roundRect(-0.42, 0.56, 0.84, 0.42, 0.03));
      label(g, text ?? '!', 0, 0.77, 0.17, '#111111', 0.74);
      break;
    }
    case 'balloon': {
      const sw = Math.sin(t * 2) * 0.05;
      stroke(g, lw * 0.6, '#dddddd', () => { g.moveTo(0, 0); g.quadraticCurveTo(sw, 0.5, sw * 1.4, 0.92); });
      fillShape(g, lw, c ?? '#e8462f', () => ell(g, sw * 1.4, 1.16, 0.2, 0.25)); dot(g, sw * 1.4 - 0.07, 1.26, 0.035, 0.06, 'rgba(255,255,255,.7)');
      break;
    }
    case 'pizza': fillShape(g, lw, '#e3cfa6', () => g.roundRect(-0.2, 0, 0.4, 0.06, 0.01)); fillShape(g, lw, '#e8a23a', () => { g.arc(0, 0.06, 0.16, 0, Math.PI); g.closePath(); }); dot(g, -0.05, 0.11, 0.025, 0.02, '#c0392b'); dot(g, 0.06, 0.1, 0.025, 0.02, '#c0392b'); break;
    case 'money': [-14, 0, 14].forEach((a) => { g.save(); g.rotate(a * D2R); fillShape(g, lw, '#63bd6f', () => g.roundRect(-0.05, 0, 0.1, 0.2, 0.01)); g.restore(); }); break;
    case 'laptop': fillShape(g, lw, '#2a2d33', () => { g.moveTo(-0.2, 0.03); g.lineTo(0.2, 0.03); g.lineTo(0.17, 0.3); g.lineTo(-0.17, 0.3); g.closePath(); }); fillShape(g, lw, '#c2c7d0', () => g.roundRect(-0.23, -0.02, 0.46, 0.05, 0.02)); dot(g, 0, 0.17, 0.035, 0.035, '#7fd2ff'); break;
    case 'ball': fillShape(g, lw, c ?? '#e8462f', () => ell(g, 0, 0, 0.11, 0.11)); break;
    case 'rock': fillShape(g, lw, c ?? '#8a8a85', () => { g.moveTo(-0.09, -0.05); g.lineTo(-0.04, 0.07); g.lineTo(0.06, 0.06); g.lineTo(0.1, -0.03); g.lineTo(0.02, -0.07); g.closePath(); }); break;
    case 'snowball': fillShape(g, lw, '#f6f9fc', () => ell(g, 0, 0, 0.085, 0.085)); break;
    case 'paper': fillShape(g, lw, '#f4f1e6', () => ell(g, 0, 0, 0.065, 0.06)); break;
    default: break;
  }
}

interface Pose2D { sx: number; front: number; t: number; cyc: number; walking: boolean; run: boolean; seed: number }

/** Draws the whole figure. Units are metres, y points up, (0, 0) = the ground between the feet. */
function drawFigure(g: G, o: {
  props: PersonProps; mood: string; pose: string; hairStyle: string; hat: string; outfit: string; hold: string; view: Pose2D;
  white: boolean; stick: boolean; throwU: number | null; headK: number;
}) {
  const { props, mood, pose, hairStyle, hat, outfit, hold, view, white, stick, throwU, headK } = o;
  const { sx, front, t, cyc, walking, run, seed } = view;
  const { shirt = '#3d7dd8', pants = '#2c3e66', shoes = '#f2f2f2', hatColor = '#d23a2f', holdColor = '#e8e2d0', build = 1 } = props;
  const skin = white ? '#fbf8f1' : props.skin ?? '#e9b98f';
  const hairC = props.age === 'elder' && props.hair === undefined ? '#d9d9d9' : props.hair ?? '#5a3b22';
  const lw = 0.034;
  const back = front < -0.62; // a profile still shows the face
  const fs = front >= 0 ? 1 : -1;
  const dir = sx >= 0 ? 1 : -1;
  const side = Math.abs(sx); // 0 = seen from the front or the back, 1 = from the side
  const sit = pose === 'sit';
  const amp = run ? 0.95 : 0.6;
  const swing = walking ? Math.sin(cyc) * amp : 0;
  const dance = pose === 'dance' ? Math.sin(t * 6) : 0;
  const breathe = Math.sin(t * 2.2 + seed * 6) * 0.008;
  const lean = ((run && walking ? 0.2 : 0) + (props.age === 'elder' ? 0.08 : 0)) * sx + dance * 0.06;

  const hipY = sit ? 0.5 : 0.7;
  const shY = hipY + 0.56 + breathe;
  const headR = 0.33 * headK;
  const headY = shY + 0.12 + headR * 0.86;
  const bw = 0.2 * build, hw = (outfit === 'dress' ? 0.36 : 0.265) * build;
  const hem = hipY - (outfit === 'dress' ? 0.22 : outfit === 'coat' ? 0.16 : 0.03);

  g.save();
  g.rotate(-lean);

  // ----- legs -----
  const legColor = stick ? null : outfit === 'dress' ? skin : pants;
  const legW = stick ? 0.056 : 0.1;
  const drawLeg = (s: number) => {
    const hx = s * fs * 0.115 * build * (0.3 + 0.7 * Math.abs(front));
    let knee: Pt, foot: Pt;
    if (sit) {
      knee = [hx + sx * 0.36 + (1 - side) * s * fs * 0.03, hipY - 0.04 - (1 - side) * 0.14];
      foot = [knee[0] + sx * 0.04, 0.07 + (1 - side) * 0.1];
    } else {
      const ph = cyc + (s > 0 ? Math.PI : 0);
      const fwd = walking ? Math.sin(ph) * amp * 0.34 : 0;
      const lift = walking ? Math.max(0, Math.cos(ph)) * (run ? 0.2 : 0.1) : 0;
      const dz = pose === 'dance' ? s * dance * 0.05 : 0;
      foot = [hx + fwd * sx + dz, 0.06 + lift];
      knee = [(hx + foot[0]) / 2 + sx * (lift * 1.3 + 0.015), (hipY + foot[1]) / 2 + 0.02];
    }
    limb(g, lw, [[hx, hipY + 0.03], knee, foot], legW, legColor);
    const shoeDir = side > 0.3 ? dir : s * fs * 0.6;
    fillShape(g, lw, shoes, () => ell(g, foot[0] + shoeDir * 0.045, foot[1] - 0.012, 0.1 - (1 - side) * 0.02, 0.055));
  };
  // the far leg first
  drawLeg(dir * fs > 0 ? 1 : -1); drawLeg(dir * fs > 0 ? -1 : 1);

  // ----- arms: [out, bend] in degrees; out = away from the body, bend < 0 = the forearm folds inwards / up -----
  const U = 0.29, F = 0.27;
  const armPts = (i: number): { pts: Pt[]; hand: Pt; ang: number } => {
    const s = i ? 1 : -1;
    const scr = s * fs; // which side of the picture this arm is on
    const shx = scr * bw * (0.25 + 0.75 * Math.abs(front)) * 1.02;
    let out = 7, bend = 5, abs: number | null = null; // abs: an angle on screen (0 = down, + = picture right) instead of `out`
    if (walking && !sit) abs = -s * swing * 48 * sx + scr * 6 * (1 - side);
    const main = i === 1;
    if (hold !== 'none' && main && !['bag', 'briefcase', 'box'].includes(hold)) { out = 16; bend = hold === 'umbrella' || hold === 'balloon' || hold === 'sign' ? -128 : -84; abs = null; }
    switch (pose) {
      case 'cheer': out = 152 + Math.sin(t * 9 + i) * 12; bend = 14; abs = null; break;
      case 'point': if (main) { if (side > 0.35) { abs = dir * 88; bend = 0; } else { out = 84; bend = 2; abs = null; } } break;
      case 'think': if (main) { out = 58; bend = -166; abs = null; } else { out = 22; bend = -112; abs = null; } break;
      case 'phone': if (main) { out = 62; bend = -170; abs = null; } break;
      case 'text': if (main) { out = 14; bend = -112; abs = null; } break;
      case 'facepalm': if (main) { out = 72; bend = -176; abs = null; } break;
      case 'carry': out = 14; bend = -78; abs = null; break;
      case 'shrug': out = 38; bend = 96; abs = null; break;
      case 'hips': out = 58; bend = -116; abs = null; break;
      case 'sit': out = 14; bend = -34; abs = null; break;
      case 'dance': out = 104 + s * dance * 52; bend = 38; abs = null; break;
      default: break;
    }
    if (props.wave && main) { out = 138; bend = 18 + Math.sin(t * 10) * 26; abs = null; }
    if (throwU !== null) {
      const u = throwU;
      if (main && u > -0.9 && u < 0.8) {
        // the arm goes up and back, over the top, then forward and down (v = degrees turned backwards from hanging)
        const v = u < -0.3 ? 12 + 158 * Math.min(1, (u + 0.9) / 0.6) : u < 0 ? 170 + 100 * ((u + 0.3) / 0.3) : u < 0.3 ? 270 + 65 * (u / 0.3) : 335 + 18 * ((u - 0.3) / 0.5);
        abs = -(side > 0.3 ? dir : scr) * v; bend = 0;
      } else if (!main && u > -0.6 && u < 0.4) { abs = (side > 0.3 ? dir : scr) * 70; bend = 0; }
    }
    const a1 = (abs !== null ? abs : scr * out) * D2R;
    const a2 = a1 + scr * bend * D2R;
    const sh: Pt = [shx, shY - 0.07];
    const el: Pt = [sh[0] + Math.sin(a1) * U, sh[1] - Math.cos(a1) * U];
    const hand: Pt = [el[0] + Math.sin(a2) * F, el[1] - Math.cos(a2) * F];
    return { pts: [sh, el, hand], hand, ang: a2 };
  };
  const long = outfit !== 'tshirt' && outfit !== 'tank' && outfit !== 'dress' && outfit !== 'apron' && outfit !== 'vest';
  const sleeve = outfit === 'tank' ? skin : shirt;
  const drawArm = (i: number) => {
    const a = armPts(i);
    if (long) limb(g, lw, a.pts, 0.105, sleeve);
    else { limb(g, lw, [a.pts[1], a.pts[2]], 0.075, skin); limb(g, lw, [a.pts[0], a.pts[1]], 0.105, sleeve); }
    if (i === 1 && hold !== 'none' && hold !== 'box') {
      g.save(); g.translate(a.hand[0], a.hand[1]);
      if (pose === 'phone' && hold === 'phone') g.rotate(dir * -0.2);
      drawHeld(g, lw, hold, holdColor, props.holdText, t, side > 0.3 ? dir : 1);
      g.restore();
    }
    fillShape(g, lw, skin, () => ell(g, a.hand[0], a.hand[1], 0.06, 0.06));
  };
  // the arm on the far side goes behind the body when seen from the side
  const farArm = dir * fs > 0 ? 1 : 0;
  if (side > 0.6) drawArm(farArm);

  // ----- hood / long hair behind the head -----
  if (outfit === 'hoodie') fillShape(g, lw, shade(shirt, 0.86), () => ell(g, -sx * 0.06, shY + 0.1, 0.24, 0.17));
  const hairOn = hat !== 'helmet' && hat !== 'hardhat' && hairStyle !== 'bald';
  if (hairOn && (hairStyle === 'long' || hairStyle === 'bob')) {
    const len = hairStyle === 'long' ? 0.62 : 0.3;
    fillShape(g, lw, hairC, () => g.roundRect(-headR * 1.02 - sx * 0.04, headY - len, headR * 2.04, len + 0.1, 0.12));
  }
  if (hairOn && hairStyle === 'ponytail') fillShape(g, lw, hairC, () => ell(g, -dir * (headR + 0.06) * Math.max(0.35, side), headY - 0.1 + Math.sin(cyc) * 0.02, 0.09, 0.24, dir * 0.35));

  // ----- body -----
  const body = () => {
    g.moveTo(-bw, shY); g.quadraticCurveTo(0, shY + 0.06, bw, shY);
    g.quadraticCurveTo(hw * 1.02, (shY + hem) / 2, hw, hem);
    g.quadraticCurveTo(0, hem - 0.05, -hw, hem);
    g.quadraticCurveTo(-hw * 1.02, (shY + hem) / 2, -bw, shY);
  };
  if (!stick && outfit !== 'dress') fillShape(g, lw, pants, () => g.roundRect(-hw * 0.92, hipY - 0.06, hw * 1.84, 0.16, 0.05));
  fillShape(g, lw, shirt, body);
  if (!back) {
    g.save(); g.beginPath(); body(); g.clip();
    const fx = sx * 0.1;
    if (outfit === 'suit') {
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(fx - 0.09, shY + 0.05); g.lineTo(fx + 0.09, shY + 0.05); g.lineTo(fx, shY - 0.32); g.fill();
      g.fillStyle = hatColor; g.beginPath(); g.moveTo(fx - 0.03, shY); g.lineTo(fx + 0.03, shY); g.lineTo(fx + 0.04, shY - 0.24); g.lineTo(fx, shY - 0.3); g.lineTo(fx - 0.04, shY - 0.24); g.fill();
      stroke(g, lw * 0.8, INK, () => { g.moveTo(fx - 0.09, shY + 0.05); g.lineTo(fx, shY - 0.32); g.lineTo(fx + 0.09, shY + 0.05); });
    }
    if (outfit === 'apron') { g.fillStyle = '#f6f3ea'; g.fillRect(fx - 0.15 * build, hem - 0.1, 0.3 * build, shY - hem + 0.02); stroke(g, lw * 0.8, INK, () => g.rect(fx - 0.15 * build, hem - 0.1, 0.3 * build, shY - hem + 0.02)); }
    if (outfit === 'vest') { g.fillStyle = '#f5d20a'; g.fillRect(-1, hem + 0.12, 2, 1); g.fillStyle = '#eef2f5'; g.fillRect(-1, shY - 0.2, 2, 0.05); g.fillRect(-1, shY - 0.36, 2, 0.05); }
    if (outfit === 'uniform') { g.fillStyle = '#1b1d22'; g.fillRect(-1, hipY + 0.04, 2, 0.06); dot(g, fx, hipY + 0.07, 0.035, 0.035, '#e2bd4f'); dot(g, fx - 0.1 * fs, shY - 0.14, 0.035, 0.045, '#e2bd4f'); }
    if (outfit === 'hoodie') { stroke(g, lw * 0.8, shade(shirt, 0.7), () => g.roundRect(fx - 0.11, hipY + 0.06, 0.22, 0.13, 0.04)); stroke(g, lw * 0.7, '#f2f2f2', () => { g.moveTo(fx - 0.04, shY); g.lineTo(fx - 0.045, shY - 0.17); g.moveTo(fx + 0.04, shY); g.lineTo(fx + 0.045, shY - 0.17); }); }
    if (outfit === 'coat') { stroke(g, lw * 0.8, shade(shirt, 0.62), () => { g.moveTo(fx, shY + 0.02); g.lineTo(fx, hem); }); [0.14, 0.3].forEach((d) => dot(g, fx + 0.045, shY - d, 0.018, 0.018, shade(shirt, 0.55))); }
    if (outfit === 'tshirt' || outfit === 'tank') stroke(g, lw * 0.8, shade(shirt, 0.7), () => g.arc(fx, shY + 0.07, 0.1, Math.PI * 1.15, Math.PI * 1.85));
    g.restore();
    stroke(g, lw, INK, body);
  }
  if (hold === 'box') { g.save(); g.translate(sx * 0.22, hipY + 0.2); drawHeld(g, lw, 'box', holdColor, undefined, t, dir); g.restore(); }
  // a scarf
  if (props.scarf) {
    const sc = props.scarf;
    fillShape(g, lw, sc, () => g.roundRect(-bw * 0.95, shY - 0.03, bw * 1.9, 0.13, 0.06));
    if (!back) fillShape(g, lw, sc, () => g.roundRect(sx * 0.1 - 0.05 + fs * 0.07, shY - 0.36 + Math.sin(cyc) * 0.01, 0.1, 0.36, 0.03));
  }

  // ----- head -----
  const nod = props.nod ? Math.sin(t * 7) * 0.03 : pose === 'text' ? -0.03 : mood === 'sad' ? -0.02 : 0;
  const shake = props.no ? Math.sin(t * 8) * 0.06 : 0;
  const hx = sx * 0.03 + shake * 0.4, hy = headY + nod;
  const fx = (sx * 0.5 + shake) * headR, fy = hy + nod * 1.2; // where the face sits on the head
  fillShape(g, lw, skin, () => ell(g, hx, hy, headR, headR * 0.97));
  // the hair cap: from behind it covers the head, from the front it ends in a fringe above the eyes
  const drawHair = () => {
    if (!hairOn || hairStyle === 'mohawk') return;
    g.save(); g.beginPath(); ell(g, hx, hy, headR, headR * 0.97); g.clip();
    const cap = () => (back ? ell(g, hx, hy + headR * 0.35, headR * 1.3, headR * 1.1) : ell(g, hx - sx * headR * 0.45, hy + headR * 1.02, headR * 1.25, headR * 0.56));
    g.beginPath(); cap(); g.fillStyle = hairC; g.fill();
    g.beginPath(); cap(); g.strokeStyle = INK; g.lineWidth = lw * 0.85; g.stroke();
    g.restore();
    stroke(g, lw, INK, () => ell(g, hx, hy, headR, headR * 0.97));
  };
  drawHair();
  if (!back) {
    const talking = props.talk === true || (Array.isArray(props.talk) && t >= props.talk[0] && t <= props.talk[1]);
    const blink = mood === 'sleep' || ((t + seed * 3) % 3.1) < 0.12;
    const happy = mood === 'laugh' || mood === 'love';
    const sun = props.glasses === 'sun';
    const ex = headR * 0.36, ey = fy + headR * 0.1, er = headR * 0.105;
    const squash = 1 - side * 0.35;
    [-1, 1].forEach((s) => {
      const x = fx + s * ex * squash;
      if (Math.abs(x - hx) > headR * 0.86) return; // turned away: that eye is out of sight
      if (!sun) {
        if (blink) stroke(g, lw * 0.9, INK, () => { g.moveTo(x - er, ey); g.lineTo(x + er, ey); });
        else if (happy) stroke(g, lw * 0.95, INK, () => g.arc(x, ey - er * 0.7, er * 1.25, Math.PI * 0.12, Math.PI * 0.88));
        else if (mood === 'love') dot(g, x, ey, er * 1.3, er * 1.3, '#ff4f8b');
        else {
          const big = mood === 'surprised' || mood === 'shout' ? 1.35 : 1;
          dot(g, x, ey + (mood === 'sad' ? -er * 0.3 : 0), er * big, er * 1.5 * big, INK);
          dot(g, x + er * 0.3, ey + er * 0.55, er * 0.3, er * 0.36, '#ffffff');
        }
      }
      // brows
      const tilt = mood === 'sad' ? 0.45 : mood === 'angry' || mood === 'shout' ? -0.5 : 0;
      const by = ey + er * (mood === 'surprised' ? 3.6 : 2.7) - (mood === 'angry' ? er * 0.6 : 0);
      if (!happy && (mood !== 'flat' || !white)) stroke(g, lw * 0.95, white ? INK : shade(hairC, 0.6), () => { g.moveTo(x - er * 1.5, by + s * tilt * er * 1.6); g.lineTo(x + er * 1.5, by - s * tilt * er * 1.6); });
    });
    // mouth
    const my = fy - headR * 0.42, mw = headR * 0.3 * (1 - side * 0.25);
    if (talking) { const open = 0.025 + Math.abs(Math.sin(t * 13)) * 0.075; fillShape(g, lw * 0.8, '#6b1f24', () => ell(g, fx, my, mw * 0.72, open * headK)); }
    else switch (mood) {
      case 'smile': case 'love': stroke(g, lw, INK, () => g.arc(fx, my + mw * 0.75, mw, Math.PI * 1.18, Math.PI * 1.82)); break;
      case 'laugh': fillShape(g, lw * 0.8, '#6b1f24', () => { g.arc(fx, my + mw * 0.3, mw * 1.05, Math.PI, 0); g.closePath(); }); g.fillStyle = '#ffffff'; g.fillRect(fx - mw * 0.7, my + mw * 0.08, mw * 1.4, mw * 0.2); break;
      case 'shout': fillShape(g, lw * 0.8, '#6b1f24', () => ell(g, fx, my - mw * 0.1, mw * 0.72, mw * 0.85)); dot(g, fx, my - mw * 0.55, mw * 0.4, mw * 0.25, '#e0596b'); break;
      case 'sad': stroke(g, lw, INK, () => g.arc(fx, my - mw * 0.9, mw, Math.PI * 0.2, Math.PI * 0.8)); break;
      case 'angry': stroke(g, lw * 1.1, INK, () => { g.moveTo(fx - mw * 0.8, my - mw * 0.1); g.lineTo(fx + mw * 0.8, my + mw * 0.05); }); break;
      case 'surprised': fillShape(g, lw * 0.8, '#6b1f24', () => ell(g, fx, my, mw * 0.38, mw * 0.5)); break;
      case 'sleep': stroke(g, lw, INK, () => { g.moveTo(fx - mw * 0.4, my); g.lineTo(fx + mw * 0.4, my); }); break;
      default: stroke(g, lw, INK, () => { g.moveTo(fx - mw * 0.6, my); g.lineTo(fx + mw * 0.6, my); });
    }
    if (props.beard) {
      const bc = typeof props.beard === 'string' ? props.beard : shade(hairC, 0.9);
      g.save(); g.beginPath(); ell(g, hx, hy, headR, headR * 0.97); g.clip();
      g.fillStyle = bc; g.beginPath(); g.rect(hx - headR, hy - headR, headR * 2, headR * 0.5); g.fill();
      g.restore(); stroke(g, lw, INK, () => ell(g, hx, hy, headR, headR * 0.97));
    }
    if (props.glasses) {
      if (sun) { fillShape(g, lw, '#111111', () => g.roundRect(fx - ex * squash - er * 2.2, ey - er * 1.5, (ex * squash + er * 2.2) * 2, er * 3, er)); }
      else { [-1, 1].forEach((s) => stroke(g, lw * 0.9, '#22252b', () => ell(g, fx + s * ex * squash, ey, er * 2.1, er * 2.1))); stroke(g, lw * 0.9, '#22252b', () => { g.moveTo(fx - ex * squash + er * 2.1, ey); g.lineTo(fx + ex * squash - er * 2.1, ey); }); }
    }
    if (props.cry) [-1, 1].forEach((s, i) => [0, 1, 2].forEach((j) => { const a = (t * 1.6 + j / 3 + i * 0.17) % 1; g.globalAlpha = 1 - a; dot(g, fx + s * ex * squash, ey - er * 2 - a * 0.5, 0.025, 0.045, '#6cc3ff'); g.globalAlpha = 1; }));
  }
  // ----- hair on top (the hats come over it) -----
  if (hairOn) {
    if (hairStyle === 'bun') fillShape(g, lw, hairC, () => ell(g, hx - sx * 0.08, hy + headR * 1.08, 0.12, 0.11));
    if (hairStyle === 'curly') [-0.9, -0.5, 0, 0.5, 0.9].forEach((k) => fillShape(g, lw, hairC, () => ell(g, hx + k * headR, hy + headR * (0.98 - Math.abs(k) * 0.42), headR * 0.36, headR * 0.34)));
    if (hairStyle === 'mohawk') fillShape(g, lw, hairC, () => { g.moveTo(hx - 0.08, hy + headR * 0.86); g.lineTo(hx - 0.04, hy + headR * 1.5); g.lineTo(hx + 0.04, hy + headR * 1.45); g.lineTo(hx + 0.09, hy + headR * 0.86); g.closePath(); });
  }
  // ----- hats -----
  const top = hy + headR * 0.55;
  const dome = (color: string, h: number, w = 1.04) => fillShape(g, lw, color, () => { g.ellipse(hx, top, headR * w, h, 0, 0, Math.PI); g.closePath(); });
  switch (hat) {
    case 'cap': dome(hatColor, headR * 0.62); fillShape(g, lw, shade(hatColor, 0.8), () => g.roundRect(side > 0.3 ? hx + (dir > 0 ? headR * 0.5 : -headR * 1.35) : hx - headR * 0.6, top - 0.02, side > 0.3 ? headR * 0.85 : headR * 1.2, 0.055, 0.025)); break;
    case 'helmet': case 'hardhat': { const hc = hat === 'hardhat' && props.hatColor === undefined ? '#f2c230' : hatColor; dome(hc, headR * 0.75, 1.1); fillShape(g, lw, hc, () => g.roundRect(hx - headR * 1.22, top - 0.03, headR * 2.44, 0.06, 0.03)); break; }
    case 'beanie': dome(hatColor, headR * 0.72); fillShape(g, lw, shade(hatColor, 0.78), () => g.roundRect(hx - headR * 1.07, top - 0.05, headR * 2.14, 0.11, 0.05)); fillShape(g, lw, '#ffffff', () => ell(g, hx, top + headR * 0.78, 0.07, 0.07)); break;
    case 'tophat': fillShape(g, lw, hatColor, () => g.rect(hx - headR * 0.72, top + 0.02, headR * 1.44, headR * 1.25)); fillShape(g, lw, '#b8232f', () => g.rect(hx - headR * 0.72, top + 0.02, headR * 1.44, 0.08)); fillShape(g, lw, hatColor, () => g.roundRect(hx - headR * 1.25, top - 0.03, headR * 2.5, 0.06, 0.03)); break;
    case 'chef': fillShape(g, lw, '#ffffff', () => { ell(g, hx - headR * 0.5, top + headR * 0.95, headR * 0.5, headR * 0.45); ell(g, hx + headR * 0.5, top + headR * 0.95, headR * 0.5, headR * 0.45); ell(g, hx, top + headR * 1.15, headR * 0.55, headR * 0.5); }); fillShape(g, lw, '#ffffff', () => g.rect(hx - headR * 0.75, top, headR * 1.5, headR * 0.7)); break;
    case 'crown': fillShape(g, lw, '#f2c230', () => { const b = top + 0.02, w = headR * 0.8; g.moveTo(hx - w, b); g.lineTo(hx - w, b + 0.24); g.lineTo(hx - w * 0.5, b + 0.12); g.lineTo(hx, b + 0.27); g.lineTo(hx + w * 0.5, b + 0.12); g.lineTo(hx + w, b + 0.24); g.lineTo(hx + w, b); g.closePath(); }); dot(g, hx, top + 0.08, 0.03, 0.03, '#e0354b'); break;
    case 'cowboy': fillShape(g, lw, hatColor, () => ell(g, hx, top + 0.02, headR * 1.65, 0.07)); fillShape(g, lw, hatColor, () => g.roundRect(hx - headR * 0.68, top + 0.03, headR * 1.36, headR * 0.72, 0.1)); break;
    case 'party': fillShape(g, lw, hatColor, () => { g.moveTo(hx - headR * 0.45, top + headR * 0.22); g.lineTo(hx + headR * 0.45, top + headR * 0.22); g.lineTo(hx, top + headR * 1.45); g.closePath(); }); fillShape(g, lw, '#ffd34d', () => ell(g, hx, top + headR * 1.48, 0.045, 0.045)); break;
    case 'headphones': stroke(g, 0.05, '#22252b', () => g.arc(hx, hy, headR * 1.08, 0.25, Math.PI - 0.25)); [-1, 1].forEach((s) => fillShape(g, lw, hatColor, () => g.roundRect(hx + s * headR * 1.02 - 0.05, hy - 0.11, 0.1, 0.22, 0.04))); break;
    default: break;
  }
  if (mood === 'sleep') [0, 1, 2].forEach((j) => { const a = (t * 0.5 + j / 3) % 1; g.globalAlpha = 1 - a; label(g, 'z', hx + 0.3 + a * 0.35, hy + 0.35 + a * 0.6, 0.14 + a * 0.12, white ? INK : '#ffffff', 1); g.globalAlpha = 1; });

  // ----- the arms in front -----
  if (side > 0.6) drawArm(1 - farArm); else { drawArm(0); drawArm(1); }
  g.restore();
}

/** A person drawn in 2D inside the 3D world. Usually you do not use it directly: pick a drawn look (meta.look = 'cartoon') and write <Person>. */
export const DrawnPerson: React.FC<PersonProps> = (props) => {
  const { scale = 1, height = 1, build = 1, at, jump, run, shirt = '#3d7dd8', hair = '#5a3b22', holdColor = '#e8e2d0' } = props;
  const look = useLook();
  const recipe = RECIPES[look];
  const age = props.age ?? 'adult';
  const mood = pick('Person mood', props.mood, MOODS, 'flat');
  const pose = pick('Person pose', props.pose, POSES, 'stand');
  const hairStyle = pick('Person hairStyle', props.hairStyle, HAIRS, 'short');
  const hatRaw = pick('Person hat', props.hat, HATS, 'none');
  const hat = hatRaw === 'hair' ? 'none' : hatRaw;
  const outfit = pick('Person outfit', props.outfit, OUTFITS, 'tshirt');
  let hold: string = pick('Person hold', props.hold, HOLDS, 'none');
  if ((pose === 'phone' || pose === 'text') && hold === 'none') hold = 'phone';
  if (pose === 'carry' && hold === 'none') hold = 'box';
  const { p, r, d, moving, t } = usePlace(props);
  const camera = useThree((s) => s.camera);
  const viewH = useThree((s) => s.size.height);
  const allK = scale * (age === 'child' ? 0.62 : 1);
  const tag = useKitTag('person', props, `the person in the ${shirt} shirt`, {
    body: pose === 'lie' ? undefined : [0.52 * allK * build, (pose === 'sit' ? 1.6 : 2.15) * allK * height, 0.36 * allK],
    soft: pose === 'sit' || pose === 'lie',
    air: !!jump,
  });
  let throwAt = props.throwAt;
  if (throwAt === undefined && pose === 'throw') { kitWarn('Person pose "throw" needs throwAt (the second the thing leaves the hand) and throwTo [x, y, z]. Used throwAt 1.'); throwAt = 1; }
  const throwKind = props.throwItem ?? ((THROWABLE as readonly string[]).includes(hold) ? hold : 'ball');
  const thrown = ((THROWABLE as readonly string[]).includes(throwKind) ? throwKind : 'ball') as (typeof HOLDS)[number];
  if (throwAt !== undefined) hold = t < throwAt ? thrown : hold === thrown ? 'none' : hold;
  const k = at === undefined ? 1 : popIn(t, at);

  // the drawing: one canvas per figure, sharp enough for how close the camera is
  const store = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
    return { canvas, tex, mat, depth, edge: document.createElement('canvas') };
  }, []);
  const shadeC = useContext(ShadeCtx);
  if (k <= 0) return null;
  store.mat.color.set(shadeC);

  const all = allK * k;
  const camA = Math.atan2(camera.position.x - p[0], camera.position.z - p[2]);
  const rel = r - camA;
  const sx = Math.sin(rel), front = Math.cos(rel);
  const dist = Math.max(0.5, Math.hypot(camera.position.x - p[0], camera.position.y - p[1] - 1, camera.position.z - p[2]));
  const fov = (camera as THREE.PerspectiveCamera).fov ?? 50;
  const onScreen = (viewH / (2 * dist * Math.tan((fov * Math.PI) / 360))) * all; // px per metre of the figure in the picture
  const px = Math.min(480, Math.max(90, Math.pow(2, Math.ceil(Math.log2(Math.max(1, onScreen * 1.15)) * 2) / 2)));
  const size = Math.round(px * SPAN);
  const { canvas, tex, mat, depth } = store;
  if (canvas.width !== size) { canvas.width = canvas.height = size; tex.dispose(); }
  const g = canvas.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, size, size);
  g.setTransform(px, 0, 0, -px, size / 2, size - FOOT * px);
  const walking = moving && pose !== 'sit' && pose !== 'lie';
  const stride = run ? 4.4 : 3.2;
  const seed = rand(`${shirt}${hair}${props.pos?.join() ?? ''}`);
  if (pose === 'lie') { g.translate(-0.9, 0.24); g.rotate(-Math.PI / 2 * (sx >= 0 ? 1 : -1)); if (sx < 0) g.translate(0, -1.8); }
  g.scale(1, height);
  drawFigure(g, {
    props, mood, pose, hairStyle, hat, outfit, hold,
    view: { sx, front: pose === 'lie' ? 1 : front, t, cyc: d * stride, walking, run: !!run, seed },
    white: recipe.heads !== 'skin', stick: recipe.limbs !== 'tube', throwU: throwAt !== undefined ? t - throwAt : null,
    headK: age === 'child' ? 1.18 : 1,
  });
  if (recipe.sticker) {
    // a white paper edge: the figure's own shape, grown a little, laid under it
    const e = store.edge;
    if (e.width !== size) e.width = e.height = size;
    const eg = e.getContext('2d')!;
    eg.globalCompositeOperation = 'source-over';
    eg.clearRect(0, 0, size, size);
    const rr = 0.045 * px;
    for (let i = 0; i < 12; i++) eg.drawImage(canvas, Math.cos((i / 12) * Math.PI * 2) * rr, Math.sin((i / 12) * Math.PI * 2) * rr);
    eg.globalCompositeOperation = 'source-in';
    eg.fillStyle = '#fffdf6'; eg.fillRect(0, 0, size, size);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-over';
    g.drawImage(e, 0, 0);
    g.globalCompositeOperation = 'source-over';
  }
  tex.needsUpdate = true;

  const bob = walking ? Math.abs(Math.sin(d * stride)) * (run ? 0.1 : 0.05) : 0;
  const hop = jump ? Math.abs(Math.sin(t * 6)) * 0.6 : pose === 'cheer' ? Math.abs(Math.sin(t * 7)) * 0.18 : 0;
  // squash and stretch on the hop: the cartoon bounce
  const st = 1 + (jump || pose === 'cheer' ? (Math.abs(Math.sin(t * (jump ? 6 : 7))) - 0.5) * 0.06 : 0) + (walking ? Math.sin(d * stride * 2) * 0.012 : 0);
  return (
    <group position={[p[0], p[1], p[2]]} userData={tag}>
      {p[1] < 0.5 && <Blob r={(pose === 'lie' ? 0.9 : 0.42) * all} />}
      {throwAt !== undefined && t >= throwAt && <Flight kind={thrown} color={holdColor} t={t} at={throwAt} from={releasePoint(p, r, all, height, build)} to={props.throwTo ?? [p[0] + Math.sin(r) * 5, 0, p[2] + Math.cos(r) * 5]} origin={p} />}
      <group rotation={[0, camA, 0]} scale={[all * (2 - st), all * st, all]}>
        <mesh position={[0, SPAN / 2 - FOOT + (bob + hop) / all, 0]} material={mat} customDepthMaterial={depth} castShadow userData={{ drawn: true }}>
          <planeGeometry args={[SPAN, SPAN]} />
        </mesh>
      </group>
    </group>
  );
};
setDrawnPerson(DrawnPerson);
