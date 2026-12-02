// Looks: how the whole 3D world is drawn. One word changes every model at once — nothing in a scene is rewritten.
//   standard — clean and bright (the default)            detailed — film-like: soft contact shadows, reflections, glow, depth
//   simple   — flat colours, no shading detail (goofy)    toon     — cartoon: cel shading with ink outlines
//   clay     — soft matte toy / plasticine world          pixel    — chunky retro pixels
//   noir     — black and white, hard contrast
// Drawn looks — the people are hand-drawn 2D cartoon figures standing in the 3D world:
//   cartoon  — doodle people (white round heads, stick legs) in a film-lit 3D world     comic — colour figures, ink outlines everywhere
//   paper    — colour cut-out figures in a flat world                                    sketch — black and white pencil world
// Set it for the whole film in meta ({ look: 'toon' }) or for one shot (<World look="toon">).
//
// How: right before a frame is drawn every model's material is swapped for the look's own version (same colour,
// glow, texture, opacity) and swapped back after; the picture then goes through the look's passes.
import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { RenderPixelatedPass } from 'three/examples/jsm/postprocessing/RenderPixelatedPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export const LOOKS = ['standard', 'detailed', 'simple', 'toon', 'clay', 'pixel', 'noir', 'cartoon', 'comic', 'paper', 'sketch'] as const;
export type Look = (typeof LOOKS)[number];
/** The film's look (meta.look); a World can override it. */
export const LookCtx = createContext<Look>('standard');
export const useLook = () => useContext(LookCtx);
/** How bright the shot is (a colour): drawn 2D people are tinted with it, so they sit in a night scene without glowing. */
export const ShadeCtx = createContext('#ffffff');

interface Recipe {
  /** which material every model gets */
  mat: 'keep' | 'toon' | 'flat' | 'clay';
  /** soft shadows where things touch (0 = off) */
  ao: number;
  /** glow around bright / glowing parts (0 = off) */
  bloom: number;
  /** ink outlines, px on a 1080-wide frame (0 = off) */
  ink: number;
  /** reflections of a soft studio room on shiny things (0 = off) */
  env: number;
  /** chunky pixels: size of one pixel (0 = off) */
  pixel: number;
  saturation: number; contrast: number; vignette: number;
  /** the light: how much fill (amb) and how strong the sun, against the sky's own values */
  amb: number; sun: number;
  /** people are hand-drawn 2D figures standing in the 3D world (drawn.tsx) */
  cast?: 'drawn';
  /** drawn people: white doodle heads and hands, or their skin colour */
  heads?: 'white' | 'skin';
  /** drawn people: thin ink stick legs, or coloured trousers */
  limbs?: 'stick' | 'tube';
  /** drawn people: a white paper edge around the figure, like a sticker */
  sticker?: boolean;
}
export const RECIPES: Record<Look, Recipe> = {
  standard: { mat: 'keep', ao: 0, bloom: 0, ink: 0, env: 0, pixel: 0, saturation: 1, contrast: 1, vignette: 0, amb: 1, sun: 1 },
  detailed: { mat: 'keep', ao: 1, bloom: 0.3, ink: 0, env: 0.16, pixel: 0, saturation: 1.12, contrast: 1.06, vignette: 0.28, amb: 0.62, sun: 1.3 },
  simple: { mat: 'flat', ao: 0, bloom: 0, ink: 0, env: 0, pixel: 0, saturation: 1.1, contrast: 1, vignette: 0, amb: 1.15, sun: 0.8 },
  toon: { mat: 'toon', ao: 0, bloom: 0, ink: 3.2, env: 0, pixel: 0, saturation: 1.18, contrast: 1.04, vignette: 0.12, amb: 0.85, sun: 1.15 },
  clay: { mat: 'clay', ao: 1.2, bloom: 0.15, ink: 0, env: 0.1, pixel: 0, saturation: 1.16, contrast: 1.04, vignette: 0.22, amb: 0.6, sun: 1.35 },
  pixel: { mat: 'flat', ao: 0, bloom: 0, ink: 0, env: 0, pixel: 6, saturation: 1.15, contrast: 1.05, vignette: 0, amb: 1, sun: 1 },
  cartoon: { mat: 'keep', ao: 0.9, bloom: 0.18, ink: 0, env: 0, pixel: 0, saturation: 1.14, contrast: 1.05, vignette: 0.22, amb: 0.72, sun: 1.25, cast: 'drawn', heads: 'white', limbs: 'stick' },
  comic: { mat: 'toon', ao: 0, bloom: 0, ink: 3.4, env: 0, pixel: 0, saturation: 1.22, contrast: 1.06, vignette: 0.1, amb: 0.85, sun: 1.15, cast: 'drawn', heads: 'skin', limbs: 'tube' },
  paper: { mat: 'flat', ao: 0, bloom: 0, ink: 0, env: 0, pixel: 0, saturation: 1.08, contrast: 1, vignette: 0.08, amb: 1.1, sun: 0.85, cast: 'drawn', heads: 'skin', limbs: 'tube', sticker: true },
  sketch: { mat: 'flat', ao: 0, bloom: 0, ink: 2.6, env: 0, pixel: 0, saturation: 0, contrast: 1.18, vignette: 0.1, amb: 1.25, sun: 0.7, cast: 'drawn', heads: 'white', limbs: 'stick' },
  noir: { mat: 'keep', ao: 1, bloom: 0.2, ink: 0, env: 0.1, pixel: 0, saturation: 0, contrast: 1.4, vignette: 0.42, amb: 0.4, sun: 1.6 },
};
/** Looks that keep real sun shadows (the flat ones draw only the soft blob under things). */
export const lookShadows = (look: Look) => look !== 'simple' && look !== 'pixel';

// ---------- materials ----------

let ramp: THREE.DataTexture | null = null;
/** Three flat steps of light: the cartoon shading. */
function toonRamp() {
  if (!ramp) {
    ramp = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 190, 190, 190, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
    ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
    ramp.needsUpdate = true;
  }
  return ramp;
}
type Std = THREE.MeshStandardMaterial;
const twins = new WeakMap<THREE.Material, Map<string, THREE.Material>>();
const hsl = { h: 0, s: 0, l: 0 };
/** The look's version of a model's material, kept in step with the original on every frame. */
function twin(orig: Std, kind: Recipe['mat']): THREE.Material {
  let per = twins.get(orig);
  if (!per) twins.set(orig, per = new Map());
  let m = per.get(kind) as any;
  if (!m) {
    m = kind === 'toon' ? new THREE.MeshToonMaterial({ gradientMap: toonRamp() })
      : kind === 'flat' ? new THREE.MeshLambertMaterial({ flatShading: true })
      : new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    per.set(kind, m);
  }
  m.color.copy(orig.color);
  if (kind === 'clay') { m.color.getHSL(hsl); m.color.setHSL(hsl.h, Math.min(1, hsl.s * 1.08), hsl.l); m.roughness = Math.max(0.55, orig.roughness); }
  m.emissive.copy(orig.emissive);
  m.emissiveIntensity = orig.emissiveIntensity;
  if (m.map !== orig.map) { m.map = orig.map; m.needsUpdate = true; }
  if (m.transparent !== orig.transparent) { m.transparent = orig.transparent; m.needsUpdate = true; }
  m.opacity = orig.opacity;
  m.depthWrite = orig.depthWrite;
  m.side = orig.side;
  m.visible = orig.visible;
  m.fog = orig.fog;
  return m;
}

// ---------- passes ----------

/** Ink outlines: a line wherever the depth or the direction of the surface changes sharply. */
const InkShader = {
  uniforms: { tDiffuse: { value: null }, tNormal: { value: null }, tDepth: { value: null }, px: { value: new THREE.Vector2(1, 1) }, near: { value: 0.1 }, far: { value: 600 }, ink: { value: new THREE.Color('#15131c') } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform sampler2D tNormal; uniform sampler2D tDepth;
    uniform vec2 px; uniform float near; uniform float far; uniform vec3 ink; varying vec2 vUv;
    float lin(vec2 uv) { float z = texture2D(tDepth, uv).x * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float d = lin(vUv);
      vec3 n = texture2D(tNormal, vUv).xyz;
      float dd = 0.0; float nd = 0.0;
      vec2 o[4]; o[0] = vec2(px.x, 0.0); o[1] = vec2(-px.x, 0.0); o[2] = vec2(0.0, px.y); o[3] = vec2(0.0, -px.y);
      for (int i = 0; i < 4; i++) {
        dd = max(dd, abs(lin(vUv + o[i]) - d));
        nd = max(nd, distance(texture2D(tNormal, vUv + o[i]).xyz, n));
      }
      float edge = max(smoothstep(0.04, 0.09, dd / max(d, 0.5)), smoothstep(0.45, 0.75, nd));
      edge *= 1.0 - smoothstep(60.0, 140.0, d); // no scribbles on the far horizon
      gl_FragColor = vec4(mix(c.rgb, ink, edge * 0.92), c.a);
    }`,
};
/** Colour grade: saturation, contrast and a soft dark frame. */
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, saturation: { value: 1 }, contrast: { value: 1 }, vignette: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float saturation; uniform float contrast; uniform float vignette; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 col = mix(vec3(l), c.rgb, saturation);
      col = (col - 0.5) * contrast + 0.5;
      float r = distance(vUv, vec2(0.5)) * 1.35;
      col *= 1.0 - vignette * smoothstep(0.55, 1.05, r);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

/** A fixed stream of numbers while the passes are built, so every render tab makes the same noise (no flicker). */
function seeded<T>(make: () => T): T {
  const real = Math.random;
  let s = 20240229;
  Math.random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  try { return make(); } finally { Math.random = real; }
}

function skyTexture(top: string, bottom: string) {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top); grad.addColorStop(0.62, bottom); grad.addColorStop(1, bottom);
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function build(look: Look, gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, top: string, bottom: string) {
  const r = RECIPES[look];
  const size = gl.getDrawingBufferSize(new THREE.Vector2());
  const W = Math.max(2, size.x), H = Math.max(2, size.y);
  const k = W / 1080; // every pixel size below is given for a 1080-wide frame
  const composer = new EffectComposer(gl);
  composer.setPixelRatio(1);
  composer.setSize(W, H);
  const disposables: { dispose: () => void }[] = [composer];
  const sky = skyTexture(top, bottom);
  disposables.push(sky);

  let env: THREE.Texture | null = null;
  if (r.env > 0) {
    const pm = new THREE.PMREMGenerator(gl);
    env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    disposables.push(env);
  }
  if (r.pixel > 0) composer.addPass(new RenderPixelatedPass(Math.max(2, Math.round(r.pixel * k)), scene, camera, { normalEdgeStrength: 0.25, depthEdgeStrength: 0.35 }));
  else composer.addPass(new RenderPass(scene, camera));
  // what the contact shadows and the outlines are read from: the direction of every surface + how far it is
  // (drawn here without see-through things: glass, soft blob shadows, things still fading in)
  let normals: THREE.WebGLRenderTarget | null = null;
  const normalMat = new THREE.MeshNormalMaterial();
  if (r.ao > 0 || r.ink > 0) {
    normals = new THREE.WebGLRenderTarget(W, H, { depthTexture: new THREE.DepthTexture(W, H), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    disposables.push(normals, normalMat);
  }
  if (r.ao > 0) {
    const ao = seeded(() => new GTAOPass(scene, camera, W, H));
    ao.setGBuffer(normals!.depthTexture, normals!.texture);
    ao.blendIntensity = r.ao;
    ao.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1.2, scale: 1.15, samples: 16 });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 16 });
    composer.addPass(ao);
  }
  let inkPass: ShaderPass | null = null;
  if (r.ink > 0 && normals) {
    inkPass = new ShaderPass(InkShader);
    const t = Math.max(1, r.ink * k) * 0.5;
    inkPass.uniforms.px.value.set(t / W, t / H);
    inkPass.uniforms.tNormal.value = normals.texture;
    inkPass.uniforms.tDepth.value = normals.depthTexture;
    composer.addPass(inkPass);
  }
  if (r.bloom > 0) composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), r.bloom, 0.5, 1.3));
  composer.addPass(new OutputPass());
  if (r.saturation !== 1 || r.contrast !== 1 || r.vignette > 0) {
    const grade = new ShaderPass(GradeShader);
    grade.uniforms.saturation.value = r.saturation;
    grade.uniforms.contrast.value = r.contrast;
    grade.uniforms.vignette.value = r.vignette;
    composer.addPass(grade);
  }

  const swapped: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
  const hidden: THREE.Object3D[] = [];
  // drawn 2D figures (drawn.tsx) are flat cut-outs: in the outline / contact-shadow buffer they count as their own
  // shape, so lines of things behind them are never drawn across them
  const drawn: THREE.Mesh[] = [];
  const others: THREE.Object3D[] = [];
  const cutout = new THREE.ShaderMaterial({
    uniforms: { map: { value: null } }, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { if (texture2D(map, vUv).a < 0.5) discard; gl_FragColor = vec4(0.5, 0.5, 1.0, 1.0); }',
  });
  disposables.push(cutout);
  const frame = () => {
    const cam = camera as THREE.PerspectiveCamera;
    const bg = scene.background, en = scene.environment, ei = scene.environmentIntensity;
    scene.background = sky;
    if (env) { scene.environment = env; scene.environmentIntensity = r.env; }
    if (r.mat !== 'keep') {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const m = mesh.material;
        if (Array.isArray(m)) {
          if (!m.some((x) => (x as Std).isMeshStandardMaterial)) return;
          swapped.push([mesh, m]);
          mesh.material = m.map((x) => ((x as Std).isMeshStandardMaterial ? twin(x as Std, r.mat) : x));
        } else if ((m as Std)?.isMeshStandardMaterial) {
          swapped.push([mesh, m]);
          mesh.material = twin(m as Std, r.mat);
        }
      });
    }
    if (normals) {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !mesh.visible) return;
        if (mesh.userData.drawn) { mesh.visible = false; drawn.push(mesh); return; }
        const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material | undefined;
        if (m && ((m.transparent && (m.opacity < 0.6 || (m as any).map)) || m.alphaTest > 0 || m.depthWrite === false)) { mesh.visible = false; hidden.push(mesh); }
      });
      const over = scene.overrideMaterial;
      scene.overrideMaterial = normalMat;
      scene.background = null;
      const target = gl.getRenderTarget();
      gl.setRenderTarget(normals);
      gl.setClearColor(0x8080ff, 1);
      gl.clear();
      gl.render(scene, camera);
      if (drawn.length) {
        // only the figures, each with its own drawing as the cut-out
        scene.overrideMaterial = null;
        scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) { o.visible = false; others.push(o); } });
        const auto = gl.autoClear;
        gl.autoClear = false;
        for (const mesh of drawn) {
          const own = mesh.material as THREE.MeshBasicMaterial;
          cutout.uniforms.map.value = own.map;
          mesh.material = cutout; mesh.visible = true;
          gl.render(scene, camera);
          mesh.material = own; mesh.visible = false;
        }
        gl.autoClear = auto;
        for (const o of others) o.visible = true;
        for (const mesh of drawn) mesh.visible = true;
        others.length = 0; drawn.length = 0;
      }
      gl.setRenderTarget(target);
      gl.setClearColor(0x000000, 0);
      scene.overrideMaterial = over;
      scene.background = sky;
      for (const o of hidden) o.visible = true;
      hidden.length = 0;
      if (inkPass) { inkPass.uniforms.near.value = cam.near; inkPass.uniforms.far.value = cam.far; }
    }
    try { composer.render(); } finally {
      for (const [mesh, m] of swapped) mesh.material = m;
      swapped.length = 0;
      scene.background = bg; scene.environment = en; scene.environmentIntensity = ei;
    }
  };
  return { frame, dispose: () => { for (const d of disposables) { try { d.dispose(); } catch { /* already gone */ } } } };
}

/** Lives inside a World: draws every frame in the World's look. The standard look needs nothing (the plain renderer). */
export const LookFx: React.FC<{ look: Look; top: string; bottom: string }> = ({ look, top, bottom }) => {
  const { gl, scene, camera, size } = useThree();
  const rig = useMemo(() => build(look, gl, scene, camera, top, bottom), [look, gl, scene, camera, top, bottom, size.width, size.height]);
  useEffect(() => () => rig.dispose(), [rig]);
  useFrame(() => rig.frame(), 1);
  return null;
};
