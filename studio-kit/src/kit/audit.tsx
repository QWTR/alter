// The scene check: while a World renders, on every frame it looks for things that go into each other —
// a person walking through a wall, two people inside one another, a car driving through someone, a model sunk
// into a table — and prints a warning (render.mjs shows it as "WARN COLLISION …"). The agent reads it and fixes the scene.
// It also checks the ground (WARN GROUND: sunk into it, or hanging in the air) and the camera (WARN CAMERA: inside a
// thing, behind a wall, or filming nobody). Paths are checked in core3d (WARN PATH: too fast, a vehicle turning on the spot).
//
// Every placed kit thing carries userData.kit (see useKitTag in core3d); walls are Parts with solid="wall".
// Shapes are compared as oriented boxes (separating-axis test on their face axes), which is exact enough for
// figures standing upright and furniture turned around y.
import React, { useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { Internals, useCurrentFrame, useVideoConfig } from 'remotion';
import * as THREE from 'three';
import { kitWarn, type KitTag } from './core3d';

interface Box { c: THREE.Vector3; ax: THREE.Vector3[]; h: number[] }
interface Thing { tag: KitTag; box: Box; obj: THREE.Object3D }
interface Solid { label: string; box: Box; fixed: boolean }
/** a flat thing that must be seen whole: its four corners in the world */
interface Flat { label: string; corners: THREE.Vector3[] }

const TOUCH = 0.06; // metres of overlap that still count as "touching"
const v = () => new THREE.Vector3();

/** An oriented box from a matrix (world) and a box in that matrix's local space. */
function obb(m: THREE.Matrix4, local: THREE.Box3): Box {
  const x = v(), y = v(), z = v();
  m.extractBasis(x, y, z);
  const s = [x.length(), y.length(), z.length()];
  const c = local.getCenter(v()).applyMatrix4(m);
  const size = local.getSize(v());
  return { c, ax: [x.normalize(), y.normalize(), z.normalize()], h: [size.x / 2 * s[0], size.y / 2 * s[1], size.z / 2 * s[2]] };
}
/** How deep two oriented boxes overlap (metres), or 0 when they are apart. */
function depth(a: Box, b: Box): number {
  const d = v().subVectors(b.c, a.c);
  let min = Infinity;
  for (const axis of [...a.ax, ...b.ax]) {
    if (axis.lengthSq() < 1e-9) continue;
    const ra = a.h.reduce((s, h, i) => s + h * Math.abs(a.ax[i].dot(axis)), 0);
    const rb = b.h.reduce((s, h, i) => s + h * Math.abs(b.ax[i].dot(axis)), 0);
    const o = ra + rb - Math.abs(d.dot(axis));
    if (o <= 0) return 0;
    min = Math.min(min, o);
  }
  return min;
}
const inside = (p: THREE.Vector3, b: Box) => {
  const d = v().subVectors(p, b.c);
  return b.ax.every((a, i) => Math.abs(d.dot(a)) <= b.h[i]);
};

/** The box around what a thing draws, in its own frame (position + heading), leaving out flat ground shadows. */
function bodyBox(obj: THREE.Object3D, tag: KitTag): Box | null {
  const frame = new THREE.Matrix4().makeRotationY(tag.yaw).setPosition(tag.pos[0], tag.pos[1], tag.pos[2]);
  const parentWorld = obj.parent ? obj.parent.matrixWorld : new THREE.Matrix4();
  const world = parentWorld.clone().multiply(frame);
  if (tag.body) {
    const [w, h, d] = tag.body;
    return obb(world, new THREE.Box3(new THREE.Vector3(-w / 2, 0, -d / 2), new THREE.Vector3(w / 2, h, d / 2)));
  }
  const inv = world.clone().invert();
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  const m = new THREE.Matrix4();
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return;
    const mat = mesh.material as THREE.Material;
    if (mat && (mat.transparent && (mat as any).opacity < 0.5 || mat.depthWrite === false)) return; // shadows, glass, glows
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    // a drawn 2D figure: only the part of its sheet the figure fills counts (the rest is empty paper)
    const cut = mesh.userData.cut as number[] | undefined;
    if (cut) tmp.set(new THREE.Vector3(cut[0], cut[1], -0.12), new THREE.Vector3(cut[2], cut[3], 0.12)).applyMatrix4(m.multiplyMatrices(inv, mesh.matrixWorld));
    else tmp.copy(mesh.geometry.boundingBox!).applyMatrix4(m.multiplyMatrices(inv, mesh.matrixWorld));
    box.union(tmp);
  });
  return box.isEmpty() ? null : obb(world, box);
}

function collect(scene: THREE.Scene) {
  const things: Thing[] = [];
  const solids: Solid[] = [];
  const flats: Flat[] = [];
  const walk = (o: THREE.Object3D, fixedWalls: boolean) => {
    const tag = o.userData?.kit as KitTag | undefined;
    if (tag && tag.kind !== 'decor') {
      const box = bodyBox(o, tag);
      if (box) {
        if (tag.kind === 'building') solids.push({ label: tag.label, box, fixed: tag.fixed });
        else things.push({ tag, box, obj: o });
      }
      return; // what is inside a thing belongs to it
    }
    if (tag?.kind === 'decor') {
      if (tag.fit) {
        const [fw, fh] = tag.fit;
        flats.push({ label: tag.label, corners: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => new THREE.Vector3(sx * fw / 2, sy * fh / 2, 0).applyMatrix4(o.matrixWorld)) });
      }
      return;
    }
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && o.userData?.solid === 'wall') {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      solids.push({ label: 'a wall', box: obb(mesh.matrixWorld, mesh.geometry.boundingBox!), fixed: fixedWalls || !!o.userData.fixed });
    }
    for (const c of o.children) walk(c, fixedWalls || !!o.userData?.fixed);
  };
  walk(scene, false);
  return { things, solids, flats };
}

const where = (b: Box) => `[${b.c.x.toFixed(1)}, ${b.c.z.toFixed(1)}]`;
const said = new Set<string>();
function report(key: string, msg: string) {
  if (said.has(key)) return;
  said.add(key);
  kitWarn(msg);
}

/** How far a box reaches up and down from its centre, and sideways on the ground. */
const upReach = (b: Box) => b.h.reduce((s, h, i) => s + h * Math.abs(b.ax[i].y), 0);
const sideReach = (b: Box) => Math.max(b.h.reduce((s, h, i) => s + h * Math.abs(b.ax[i].x), 0), b.h.reduce((s, h, i) => s + h * Math.abs(b.ax[i].z), 0));
/** Where a ray from `from` towards `to` enters a box: 0–1 along the way, or -1 when it misses. */
function rayHit(from: THREE.Vector3, to: THREE.Vector3, b: Box): number {
  const dir = v().subVectors(to, from);
  const rel = v().subVectors(b.c, from);
  let tMin = 0, tMax = 1;
  for (let i = 0; i < 3; i++) {
    const e = b.ax[i].dot(rel), f = b.ax[i].dot(dir);
    if (Math.abs(f) > 1e-6) {
      let t1 = (e - b.h[i]) / f, t2 = (e + b.h[i]) / f;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1); tMax = Math.min(tMax, t2);
      if (tMin > tMax) return -1;
    } else if (Math.abs(e) > b.h[i]) return -1;
  }
  return tMin;
}
const STANDS = new Set(['person', 'animal', 'vehicle']);
const ACTORS = new Set(['person', 'animal', 'vehicle', 'model']);

/** The ground: nothing sinks into it, nothing that stands hangs above it with nothing under its feet. */
function checkGround(things: Thing[], solids: Solid[], at: string) {
  for (const a of things) {
    if (a.tag.fixed || a.tag.air || !STANDS.has(a.tag.kind)) continue;
    const up = upReach(a.box);
    const bottom = a.box.c.y - up;
    if (bottom < -0.2) { report(`g|${a.tag.label}`, `GROUND at ${at}: ${a.tag.label} at ${where(a.box)} is ${(-bottom).toFixed(2)} m under the ground. The ground is y = 0: set its pos y to 0 (or to the height of what it stands on).`); continue; }
    if (bottom <= 0.25 || a.tag.soft) continue;
    // something under its feet? (a stage, stairs, a table, a roof, a vehicle it rides)
    const held = [...things.filter((b) => b !== a).map((b) => b.box), ...solids.map((s) => s.box)].some((b) => {
      const top = b.c.y + upReach(b);
      const reach = sideReach(b) + 0.25;
      return Math.abs(b.c.x - a.box.c.x) <= reach && Math.abs(b.c.z - a.box.c.z) <= reach && top >= bottom - 0.35 && b.c.y - upReach(b) <= bottom + 0.1;
    });
    if (!held) report(`f|${a.tag.label}`, `GROUND at ${at}: ${a.tag.label} at ${where(a.box)} hangs ${bottom.toFixed(2)} m in the air with nothing under it. Put it on the ground (pos y = 0) or on something (a Table top is 0.75, a Cabinet 0.96, a Stage3D 0.5) that is really at that place.`);
  }
}

/** The camera: not inside a thing, no wall between it and what it films, and somebody in the picture. */
function checkCamera(camera: THREE.Camera, things: Thing[], solids: Solid[], at: string, shotTime: number) {
  const cam = camera as THREE.PerspectiveCamera;
  const eye = cam.getWorldPosition(v());
  const fwd = cam.getWorldDirection(v());
  const here = `[${eye.x.toFixed(1)}, ${eye.y.toFixed(1)}, ${eye.z.toFixed(1)}]`;
  for (const s of solids) if (inside(eye, s.box)) { report('c|in|' + s.label, `CAMERA at ${at}: the camera at ${here} is inside ${s.label} at ${where(s.box)}. Move cam.pos into the room / out of the building.`); return; }
  for (const a of things) if (a.tag.kind !== 'person' && a.tag.kind !== 'animal' && Math.min(...a.box.h) > 0.15 && inside(eye, a.box)) { report('c|in|' + a.tag.label, `CAMERA at ${at}: the camera at ${here} is inside ${a.tag.label}. Move cam.pos away from it.`); return; }
  cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const actors = things.filter((a) => ACTORS.has(a.tag.kind) && !a.tag.fixed);
  if (!actors.length) return;
  // who is in the picture (the middle of the body inside the frame, in front of the camera)
  const seen = actors.filter((a) => {
    const p = a.box.c.clone().project(cam);
    return p.z < 1 && v().subVectors(a.box.c, eye).dot(fwd) > 0.2 && Math.abs(p.x) < 1.02 && Math.abs(p.y) < 1.05;
  });
  // somebody may still be on the way into the picture in the first second of a shot
  if (!seen.length && shotTime < 1) return;
  if (!seen.length) { report('c|none', `CAMERA at ${at}: the camera at ${here} sees none of the characters or things of this shot (nearest: ${actors[0].tag.label} at ${where(actors[0].box)}). Point cam.look at them and keep cam.pos 3–8 m away.`); return; }
  // a wall between the camera and everything it films
  const blocked = (a: Thing) => solids.find((s) => { const h = rayHit(eye, a.box.c, s.box); return h > 0.02 && h < 0.97; });
  const walls = seen.map(blocked);
  if (walls.every(Boolean)) report('c|wall', `CAMERA at ${at}: ${walls[0]!.label} at ${where(walls[0]!.box)} stands between the camera at ${here} and ${seen[0].tag.label} — the shot shows the wall. Put cam.pos on the same side of the wall as the characters.`);
}

/** The edges of the picture: a screen, big text or a standing character must not be cut in half by them. */
function checkFrame(camera: THREE.Camera, things: Thing[], flats: Flat[], at: string) {
  const cam = camera as THREE.PerspectiveCamera;
  const eye = cam.getWorldPosition(v());
  const fwd = cam.getWorldDirection(v());
  const right = v().crossVectors(fwd, cam.up).normalize();
  const side = (x: number, y: number) => (x < -1 ? 'left' : x > 1 ? 'right' : y > 1 ? 'top' : 'bottom');
  for (const f of flats) {
    if (f.corners.some((c) => v().subVectors(c, eye).dot(fwd) < 0.1)) continue; // behind the camera
    const p = f.corners.map((c) => c.clone().project(cam));
    const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    if (maxX < -1 || minX > 1 || maxY < -1 || minY > 1) continue; // not in this picture at all
    const outX = Math.max(0, -1 - minX, maxX - 1) / Math.max(1e-3, maxX - minX);
    const outY = Math.max(0, -1 - minY, maxY - 1) / Math.max(1e-3, maxY - minY);
    const out = Math.max(outX, outY);
    if (out < 0.04) continue;
    const where = outX >= outY ? (minX < -1 ? 'left' : 'right') : (minY < -1 ? 'bottom' : 'top');
    report(`fr|${f.label}|${where}`, `FRAME at ${at}: ${f.label} is cut off by the ${where} edge of the picture — about ${Math.round(out * 100)}% of it is outside. Everything on it must be readable: move it towards the middle of the picture, make it smaller (w / h / size), or widen the shot (a bigger shot.width). A 9:16 reel is narrow: at shot.width 3 only x from -1.5 to 1.5 around shot.on fits.`);
  }
  for (const a of things) {
    if (a.tag.fixed || a.tag.moving || !(a.tag.kind === 'person' || a.tag.kind === 'animal' || a.tag.label.startsWith('the mascot'))) continue;
    if (v().subVectors(a.box.c, eye).dot(fwd) < 0.3) continue;
    const half = sideReach(a.box) * 0.8;
    const l = a.box.c.clone().addScaledVector(right, -half).project(cam), r = a.box.c.clone().addScaledVector(right, half).project(cam);
    const lo = Math.min(l.x, r.x), hi = Math.max(l.x, r.x);
    if (hi < -1 || lo > 1 || Math.abs(l.y) > 1.2) continue; // out of the picture (or only its feet / head line is)
    const out = Math.max(0, -1 - lo, hi - 1) / Math.max(1e-3, hi - lo);
    if (out < 0.25) continue;
    report(`fr|${a.tag.label}`, `FRAME at ${at}: ${a.tag.label} at ${where(a.box)} is cut by the ${side(lo < -1 ? -2 : 2, 0)} edge of the picture (about ${Math.round(out * 100)}% outside). Show it whole — move it towards the middle or widen the shot (a bigger shot.width) — or move it out of the picture.`);
  }
}

function check(scene: THREE.Scene, camera: THREE.Camera, t: number, shotTime: number) {
  scene.updateMatrixWorld(true);
  const { things, solids, flats } = collect(scene);
  checkFrame(camera, things, flats, `${t.toFixed(1)} s`);
  const at = `${t.toFixed(1)} s`;
  checkGround(things, solids, at);
  checkCamera(camera, things, solids, at, shotTime);
  // into walls and buildings
  for (const a of things) {
    if (Math.min(...a.box.h) < 0.06) continue; // flat things hang on walls on purpose (pictures, signs)
    for (const w of solids) {
      if (a.tag.fixed && w.fixed) continue;
      const dp = depth(a.box, w.box);
      if (dp > TOUCH) report(`w|${a.tag.label}|${w.label}`,
        `COLLISION at ${at}: ${a.tag.label} at ${where(a.box)} goes ${dp.toFixed(2)} m into ${w.label} at ${where(w.box)}. Move it (or its path) clear of the wall; nothing may pass through walls.`);
    }
  }
  // into each other
  for (let i = 0; i < things.length; i++) {
    for (let j = i + 1; j < things.length; j++) {
      const a = things[i], b = things[j];
      if (a.tag.fixed && b.tag.fixed) continue;
      // small dressing of a ready-made set (a mug, an apple on the counter) never blocks what the scene puts there
      const dressing = (x: Thing) => x.tag.fixed && x.tag.kind === 'model' && Math.max(...x.box.h) < 0.3;
      if (dressing(a) || dressing(b)) continue;
      if (!a.tag.moving && !b.tag.moving && a.tag.kind === 'prop' && b.tag.kind === 'prop') continue; // furniture arranged on purpose
      const soft = (x: Thing, y: Thing) => x.tag.soft && (y.tag.kind === 'prop' || y.tag.kind === 'model');
      if (soft(a, b) || soft(b, a)) continue; // sitting on a chair, lying in bed
      const rides = (x: Thing, y: Thing) => (x.tag.kind === 'person' || x.tag.kind === 'animal') && y.tag.kind === 'vehicle' && inside(x.box.c, y.box);
      if (rides(a, b) || rides(b, a)) continue; // a driver or passenger
      // standing on something (stairs, a stage, a box): the feet are above the ground, its box reaches past them
      const onTop = (x: Thing, y: Thing) => (x.tag.kind === 'person' || x.tag.kind === 'animal') && !y.tag.moving &&
        (y.tag.kind === 'prop' || y.tag.kind === 'model') && x.box.c.y - x.box.h[1] > 0.1;
      if (onTop(a, b) || onTop(b, a)) continue;
      const dp = depth(a.box, b.box);
      if (dp > TOUCH) report(`t|${a.tag.label}|${b.tag.label}`,
        `COLLISION at ${at}: ${a.tag.label} at ${where(a.box)} and ${b.tag.label} at ${where(b.box)} go ${dp.toFixed(2)} m into each other. Give them space (people ≈ 0.6 m apart), or change a path or its timing.`);
    }
  }
}

/** Lives inside every World: checks the scene on every frame it draws (each problem is reported once). */
export const Audit: React.FC = () => {
  const { scene, camera } = useThree();
  // the time in the whole video (what render --at takes), not inside the current Scene
  const local = useCurrentFrame();
  let frame = local;
  try { frame = (Internals as any).useTimelinePosition(); } catch { /* older remotion: scene time */ }
  const { fps } = useVideoConfig();
  useLayoutEffect(() => {
    try { check(scene, camera, frame / fps, local / fps); } catch { /* the check must never break a render */ }
  });
  return null;
};
