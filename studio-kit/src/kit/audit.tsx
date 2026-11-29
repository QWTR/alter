// The scene check: while a World renders, on every frame it looks for things that go into each other —
// a person walking through a wall, two people inside one another, a car driving through someone, a model sunk
// into a table — and prints a warning (render.mjs shows it as "WARN COLLISION …"). The agent reads it and fixes the scene.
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
    tmp.copy(mesh.geometry.boundingBox!).applyMatrix4(m.multiplyMatrices(inv, mesh.matrixWorld));
    box.union(tmp);
  });
  return box.isEmpty() ? null : obb(world, box);
}

function collect(scene: THREE.Scene) {
  const things: Thing[] = [];
  const solids: Solid[] = [];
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
    if (tag?.kind === 'decor') return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && o.userData?.solid === 'wall') {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      solids.push({ label: 'a wall', box: obb(mesh.matrixWorld, mesh.geometry.boundingBox!), fixed: fixedWalls || !!o.userData.fixed });
    }
    for (const c of o.children) walk(c, fixedWalls || !!o.userData?.fixed);
  };
  walk(scene, false);
  return { things, solids };
}

const where = (b: Box) => `[${b.c.x.toFixed(1)}, ${b.c.z.toFixed(1)}]`;
const said = new Set<string>();
function report(key: string, msg: string) {
  if (said.has(key)) return;
  said.add(key);
  kitWarn(msg);
}

function check(scene: THREE.Scene, t: number) {
  scene.updateMatrixWorld(true);
  const { things, solids } = collect(scene);
  const at = `${t.toFixed(1)} s`;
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
  const { scene } = useThree();
  // the time in the whole video (what render --at takes), not inside the current Scene
  let frame = useCurrentFrame();
  try { frame = (Internals as any).useTimelinePosition(); } catch { /* older remotion: scene time */ }
  const { fps } = useVideoConfig();
  useLayoutEffect(() => {
    try { check(scene, frame / fps); } catch { /* the check must never break a render */ }
  });
  return null;
};
