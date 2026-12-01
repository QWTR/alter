// Motion graphics that live inside the 3D world (the things explainer reels are made of):
//   Panel   — a floating screen / app window / phone with animated content (a number, a list, buttons, a call, a chat, code)
//   Text3D  — huge solid letters standing in the world ("49.5M")
//   Mascot  — a small blocky character with a face: the host of an explainer
//   Podium  — a round glowing base to stand a hero thing on
import React, { useMemo } from 'react';
import * as THREE from 'three';
import { ease, font, mix, ramp, useTheme, useTime } from './stage';
import { deg, kitWarn, Model, P, pick, popIn, usePlace, type ModelProps, type Placed, type V3 } from './core3d';
import { shade } from './people';

// ---------- a canvas that is redrawn every frame and shown on a flat mesh ----------

function useCanvas(wPx: number, hPx: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, alpha = false) {
  const made = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = wPx; c.height = hPx;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return { c, tex };
  }, [wPx, hPx]);
  const g = made.c.getContext('2d')!;
  g.clearRect(0, 0, wPx, hPx);
  g.save();
  try { draw(g, wPx, hPx); } catch { /* a drawing mistake must not stop the render */ }
  g.restore();
  made.tex.needsUpdate = true;
  void alpha;
  return made.tex;
}
function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + k, y); g.arcTo(x + w, y, x + w, y + h, k); g.arcTo(x + w, y + h, x, y + h, k); g.arcTo(x, y + h, x, y, k); g.arcTo(x, y, x + w, y, k);
  g.closePath();
}
/** Text that always fits its box: shrinks the size, then breaks into lines. Returns the height used. */
function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, face: string, weight = 700, align: CanvasTextAlign = 'left', maxLines = 3): number {
  let s = size;
  let lines: string[] = [];
  for (;;) {
    g.font = `${weight} ${s}px ${face}`;
    lines = [];
    let cur = '';
    for (const w of String(text).split(/\s+/)) {
      const next = cur ? cur + ' ' + w : w;
      if (cur && g.measureText(next).width > maxW) { lines.push(cur); cur = w; } else cur = next;
    }
    if (cur) lines.push(cur);
    if ((lines.length <= maxLines && lines.every((l) => g.measureText(l).width <= maxW)) || s <= size * 0.45) break;
    s *= 0.92;
  }
  g.textAlign = align; g.textBaseline = 'top';
  lines.slice(0, maxLines).forEach((l, i) => g.fillText(l, x, y + i * s * 1.18));
  return Math.min(lines.length, maxLines) * s * 1.18;
}

// ---------- Panel ----------

export const PANELS = ['stat', 'list', 'chips', 'window', 'call', 'chat', 'code', 'title'] as const;
export type PanelKind = (typeof PANELS)[number];
export interface PanelProps extends Placed {
  /** stat (a big number) | list (rows ticking off) | chips (buttons) | window (an app window with text) | call (incoming call) | chat (bubbles) | code | title */
  kind?: PanelKind;
  /** card (a rounded screen) | phone | window (a title bar with three dots) */
  frame?: 'card' | 'phone' | 'window';
  title?: string;
  /** stat: the number or word ("32.2k", "€7,808"); a plain number counts up from `from` */
  value?: string | number;
  from?: number;
  /** stat: the small line under the number · call: the phone number */
  label?: string;
  /** list / chips / chat / code: the rows (chat: start a row with ">" for the other side) */
  items?: string[];
  /** window / title: the text (window: it is typed on) */
  text?: string;
  accent?: string;
  /** light instead of dark */
  light?: boolean;
  /** width and height in metres (phone: 1.1 × 2.2) */
  w?: number; h?: number;
  /** leans back / turns a little: degrees */
  tilt?: number;
  /** floats gently (default true) */
  float?: boolean;
  /** seconds between the rows appearing (default 0.35) */
  step?: number;
}
/**
 * A screen floating in the world: an app window, a phone, a card with a number. It pops in at `at` and its content
 * animates by itself (numbers count up, rows appear one by one, text types). Stand it next to a character:
 * `<Panel kind="stat" value={32200} label="stars" pos={[1.2, 1.6, 0]} face={-15} at={0.4} />`.
 */
export const Panel: React.FC<PanelProps> = (props) => {
  const kind = pick('Panel', props.kind, PANELS, 'stat');
  const frame = props.frame ?? (kind === 'call' ? 'phone' : kind === 'window' || kind === 'code' || kind === 'chat' ? 'window' : 'card');
  const { title, value, from = 0, label, items = [], text = '', light, tilt = 0, float = true, step = 0.35, at = 0, scale = 1 } = props;
  const th = useTheme();
  const accent = props.accent ?? th.accent;
  const w = props.w ?? (frame === 'phone' ? 1.1 : 1.9);
  const h = props.h ?? (frame === 'phone' ? 2.2 : kind === 'title' ? 0.7 : 1.2);
  const { p, r, t: now } = usePlace(props);
  const t = now - at;
  const k = popIn(now, at);
  const face = font(th.display), body = font(th.body);
  const bg = light ? '#f4f5f7' : '#101116', ink = light ? '#111318' : '#ffffff', dim = light ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.62)', line = light ? 'rgba(0,0,0,.1)' : 'rgba(255,255,255,.12)', chip = light ? '#ffffff' : '#1d1f27';
  const PX = 380; // pixels per metre
  const tex = useCanvas(Math.round(w * PX), Math.round(h * PX), (g, W, H) => {
    const u = W / (frame === 'phone' ? 420 : 720); // design units
    rrect(g, 0, 0, W, H, (frame === 'phone' ? 54 : 34) * u); g.fillStyle = bg; g.fill(); g.clip();
    let top = 34 * u;
    const pad = 40 * u;
    if (frame === 'window') {
      g.fillStyle = light ? '#e6e8ec' : '#1a1c23'; g.fillRect(0, 0, W, 56 * u);
      ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc((30 + i * 26) * u, 28 * u, 8 * u, 0, 7); g.fill(); });
      if (title) { g.fillStyle = dim; fitText(g, title, W / 2, 16 * u, W - 240 * u, 22 * u, body, 600, 'center', 1); }
      top = 84 * u;
    } else if (title && kind !== 'call') {
      g.fillStyle = dim; top += fitText(g, title, pad, top, W - pad * 2, 26 * u, body, 600, 'left', 1) + 14 * u;
    }
    const shown = (i: number) => ramp(t, 0.25 + i * step, 0.25 + i * step + 0.3);
    if (kind === 'stat') {
      const num = typeof value === 'number';
      const v = num ? mix(from, value as number, ramp(t, 0.15, 1.3, ease.out)) : 0;
      const shownV = num ? ((value as number) % 1 ? v.toFixed(1) : Math.round(v).toLocaleString('en-US')) : String(value ?? '');
      g.fillStyle = accent;
      const used = fitText(g, shownV, W / 2, top + (H - top) * 0.14, W - pad * 2, (H - top) * 0.5, face, 900, 'center', 1);
      if (label) { g.fillStyle = dim; fitText(g, label, W / 2, top + (H - top) * 0.14 + used + 8 * u, W - pad * 2, 34 * u, body, 600, 'center', 2); }
    } else if (kind === 'title') {
      g.fillStyle = ink; fitText(g, text || title || '', W / 2, H * 0.22, W - pad * 2, H * 0.5, face, 900, 'center', 2);
    } else if (kind === 'list') {
      const rowH = Math.min(78 * u, (H - top - 20 * u) / Math.max(1, items.length));
      items.forEach((it, i) => {
        const a = shown(i); if (a <= 0) return;
        const y = top + i * rowH;
        g.globalAlpha = a;
        g.fillStyle = chip; rrect(g, pad, y, W - pad * 2, rowH - 12 * u, 16 * u); g.fill();
        g.fillStyle = accent; g.beginPath(); g.arc(pad + 34 * u, y + (rowH - 12 * u) / 2, 13 * u, 0, 7); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 4 * u; g.lineCap = 'round'; g.beginPath();
        const cx = pad + 34 * u, cy = y + (rowH - 12 * u) / 2;
        g.moveTo(cx - 6 * u, cy); g.lineTo(cx - 1.5 * u, cy + 5 * u); g.lineTo(cx + 7 * u, cy - 5 * u); g.stroke();
        g.fillStyle = ink; fitText(g, it, pad + 64 * u, y + (rowH - 12 * u) / 2 - 15 * u, W - pad * 2 - 84 * u, 28 * u, body, 600, 'left', 1);
        g.globalAlpha = 1;
      });
    } else if (kind === 'chips') {
      const cols = items.length > 4 ? 3 : 2;
      const gap = 16 * u, cw = (W - pad * 2 - gap * (cols - 1)) / cols;
      const rows = Math.ceil(items.length / cols);
      const ch = Math.min(96 * u, (H - top - 24 * u - gap * (rows - 1)) / Math.max(1, rows));
      items.forEach((it, i) => {
        const a = shown(i); if (a <= 0) return;
        const x = pad + (i % cols) * (cw + gap), y = top + Math.floor(i / cols) * (ch + gap) + (1 - a) * 14 * u;
        g.globalAlpha = a;
        g.fillStyle = i === 0 ? accent : chip; rrect(g, x, y, cw, ch, 18 * u); g.fill();
        g.strokeStyle = line; g.lineWidth = 2 * u; g.stroke();
        g.fillStyle = i === 0 ? '#fff' : ink; fitText(g, it, x + cw / 2, y + ch / 2 - 15 * u, cw - 20 * u, 28 * u, body, 700, 'center', 1);
        g.globalAlpha = 1;
      });
    } else if (kind === 'window') {
      const full = text;
      const n = Math.floor(ramp(t, 0.3, 0.3 + Math.min(2.4, full.length * 0.035), ease.linear) * full.length);
      g.fillStyle = chip; rrect(g, pad, top, W - pad * 2, H - top - pad, 18 * u); g.fill();
      g.fillStyle = accent; fitText(g, '>', pad + 22 * u, top + 22 * u, 40 * u, 30 * u, 'monospace', 700, 'left', 1);
      g.fillStyle = ink; fitText(g, full.slice(0, n) + (Math.floor(t * 2.5) % 2 ? '▍' : ''), pad + 56 * u, top + 22 * u, W - pad * 2 - 80 * u, 30 * u, body, 500, 'left', 5);
    } else if (kind === 'code') {
      const rowH = Math.min(44 * u, (H - top - 16 * u) / Math.max(1, items.length));
      items.forEach((it, i) => {
        const a = shown(i * 0.5); if (a <= 0) return;
        g.globalAlpha = a;
        g.fillStyle = dim; g.font = `500 ${rowH * 0.5}px monospace`; g.textAlign = 'right'; g.textBaseline = 'top'; g.fillText(String(i + 1), pad + 18 * u, top + i * rowH);
        g.fillStyle = /^\s*(\/\/|#)/.test(it) ? dim : /\b(const|let|function|return|import|export|await|if|for)\b/.test(it) ? accent : ink;
        g.textAlign = 'left'; g.font = `600 ${rowH * 0.56}px monospace`; g.fillText(it, pad + 36 * u, top + i * rowH, W - pad * 2 - 40 * u);
        g.globalAlpha = 1;
      });
    } else if (kind === 'chat') {
      let y = top;
      items.forEach((raw, i) => {
        const a = shown(i); if (a <= 0) return;
        const them = raw.startsWith('>');
        const it = raw.replace(/^>\s*/, '');
        g.font = `600 ${26 * u}px ${body}`;
        const bw = Math.min(W - pad * 2 - 60 * u, g.measureText(it).width + 44 * u), bh = 58 * u;
        const x = them ? pad : W - pad - bw;
        g.globalAlpha = a;
        g.fillStyle = them ? chip : accent; rrect(g, x, y + (1 - a) * 12 * u, bw, bh, 22 * u); g.fill();
        g.fillStyle = them ? ink : '#fff'; fitText(g, it, x + 22 * u, y + 15 * u + (1 - a) * 12 * u, bw - 40 * u, 26 * u, body, 600, 'left', 1);
        g.globalAlpha = 1;
        y += bh + 14 * u;
      });
    } else if (kind === 'call') {
      const cx = W / 2, cy = H * 0.36;
      g.fillStyle = dim; fitText(g, 'incoming call', cx, 44 * u, W - pad * 2, 22 * u, body, 600, 'center', 1);
      for (let i = 0; i < 3; i++) { const a = (t * 0.7 + i / 3) % 1; g.strokeStyle = accent; g.globalAlpha = (1 - a) * 0.5; g.lineWidth = 5 * u; g.beginPath(); g.arc(cx, cy, (70 + a * 90) * u, 0, 7); g.stroke(); }
      g.globalAlpha = 1;
      g.fillStyle = accent; g.beginPath(); g.arc(cx, cy, 72 * u, 0, 7); g.fill();
      g.fillStyle = '#fff'; fitText(g, (title ?? '?').slice(0, 1).toUpperCase(), cx, cy - 36 * u, 120 * u, 64 * u, face, 900, 'center', 1);
      g.fillStyle = ink; fitText(g, title ?? '', cx, H * 0.56, W - pad * 2, 44 * u, face, 800, 'center', 1);
      if (label) { g.fillStyle = dim; fitText(g, label, cx, H * 0.56 + 58 * u, W - pad * 2, 24 * u, body, 500, 'center', 1); }
      [['#ff4d4f', -1], ['#2fcf6b', 1]].forEach(([c, sd]) => { g.fillStyle = c as string; g.beginPath(); g.arc(cx + (sd as number) * 92 * u, H * 0.84, 44 * u * (sd === 1 ? 1 + Math.sin(t * 6) * 0.05 : 1), 0, 7); g.fill(); });
    }
  });
  if (k <= 0) return null;
  const bob = float ? Math.sin(now * 1.6 + p[0]) * 0.03 : 0;
  const depth = frame === 'phone' ? 0.1 : 0.05;
  return (
    <group position={[p[0], p[1] + bob, p[2]]} rotation={[deg(-tilt), r, 0]} scale={scale * k} userData={{ kit: { kind: 'decor', label: `the ${kind} panel${title ? ` "${title}"` : ''}`, pos: p, yaw: r, moving: false, fixed: false, fit: k > 0.97 ? [w + 0.06, h + 0.06] : undefined } }}>
      <P shape="round" size={[w + 0.06, h + 0.06, depth]} radius={frame === 'phone' ? 0.13 : 0.08} color={frame === 'phone' ? '#b9562e' : light ? '#d9dbe0' : '#23252d'} shine={0.5} />
      <mesh position={[0, 0, depth / 2 + 0.002]}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={tex} transparent toneMapped={false} />
      </mesh>
    </group>
  );
};

// ---------- Text3D ----------

/**
 * Huge solid letters standing in the world: `<Text3D text="49.5M" pos={[0, 0, -2]} size={2.4} color="#ffc400" />`.
 * `size` = the height of the letters in metres. It stands on `pos` (y = 0 → on the ground). Any language works.
 */
export const Text3D: React.FC<Placed & { text: string; size?: number; color?: string; side?: string; depth?: number; rise?: boolean }> = (props) => {
  const { text, size = 2, color = '#ffc400', depth = size * 0.28, rise = true, at = 0, scale = 1 } = props;
  const side = props.side ?? shade(color, 0.55);
  const th = useTheme();
  const face = font(th.display);
  const { p, r, t } = usePlace(props);
  const PXH = 256;
  const measure = useMemo(() => {
    const c = document.createElement('canvas').getContext('2d')!;
    c.font = `900 ${PXH * 0.82}px ${face}`;
    return Math.max(PXH * 0.5, c.measureText(text).width + PXH * 0.16);
  }, [text, face]);
  const wPx = Math.min(4096, Math.round(measure));
  const draw = (fill: string) => (g: CanvasRenderingContext2D, W: number, H: number) => {
    g.font = `900 ${H * 0.82}px ${face}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fill;
    g.fillText(text, W / 2, H * 0.54, W * 0.98);
  };
  const front = useCanvas(wPx, PXH, draw(color), true);
  const back = useCanvas(wPx, PXH, draw(side), true);
  const k = rise ? ramp(t, at, at + 0.55, ease.back) : t >= at ? 1 : 0;
  if (k <= 0) return null;
  const w = size * (wPx / PXH);
  const layers = 14;
  return (
    <group position={[p[0], p[1] + (size / 2) * k * scale, p[2]]} rotation={[0, r, 0]} scale={[scale, scale * k, scale]} userData={{ kit: { kind: 'decor', label: `the big text "${text}"`, pos: p, yaw: r, moving: false, fixed: false, fit: k > 0.97 ? [w * 0.94, size * 0.8] : undefined } }}>
      {Array.from({ length: layers }, (_, i) => (
        <mesh key={i} position={[0, 0, -depth + (depth * i) / (layers - 1)]}>
          <planeGeometry args={[w, size]} />
          <meshBasicMaterial map={i === layers - 1 ? front : back} transparent alphaTest={0.5} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
};

// ---------- Mascot ----------

export const MASCOT_MOODS = ['smile', 'flat', 'sad', 'surprised', 'angry', 'love', 'wink', 'sleep'] as const;
export interface MascotProps extends ModelProps {
  color?: string;
  /** smile | flat | sad | surprised | angry | love | wink | sleep */
  mood?: (typeof MASCOT_MOODS)[number];
  talk?: boolean | [number, number];
  wave?: boolean;
  /** box (wide) | cube | tall */
  shape?: 'box' | 'cube' | 'tall';
  /** where the eyes look: -1 left … 1 right */
  eyes?: number;
  /** a small thing on its head: none | antenna | cap | crown | headphones */
  top?: 'none' | 'antenna' | 'cap' | 'crown' | 'headphones';
}
/**
 * A small blocky character with a big face (about 1 m tall): the host of an explainer reel. It walks a `path` on
 * four stubby legs, talks, waves, blinks. `<Mascot color="#ee8866" mood="smile" talk pos={[0, 0, 0]} />`
 */
export const Mascot: React.FC<MascotProps> = (props) => {
  const { color = '#ee8866', talk, wave, eyes = 0, top = 'none', ...rest } = props;
  const mood = pick('Mascot mood', props.mood, MASCOT_MOODS, 'smile');
  const shape = pick('Mascot shape', props.shape, ['box', 'cube', 'tall'] as const, 'box');
  const { t, d, moving } = usePlace(props);
  const [W, H, D] = shape === 'box' ? [1.0, 0.62, 0.6] : shape === 'cube' ? [0.8, 0.8, 0.7] : [0.66, 1.05, 0.56];
  const leg = 0.24;
  const dark = '#1c1410';
  const speaking = Array.isArray(talk) ? t >= talk[0] && t <= talk[1] : !!talk;
  const blink = mood === 'sleep' || (t * 0.37 + 0.2) % 1 > 0.965;
  const step = moving ? Math.sin(d * 9) : 0;
  const squash = speaking ? Math.sin(t * 13) * 0.012 : Math.sin(t * 2.4) * 0.008;
  const eyeH = blink ? 0.03 : mood === 'surprised' ? 0.26 : mood === 'angry' ? 0.14 : 0.2;
  const eyeW = mood === 'surprised' ? 0.15 : 0.12;
  const ey = leg + H * 0.6, ex = W * 0.2, fz = D / 2 + 0.006;
  const mouthW = speaking ? 0.1 + Math.abs(Math.sin(t * 11)) * 0.08 : mood === 'surprised' ? 0.1 : 0.2;
  const mouthH = speaking ? 0.04 + Math.abs(Math.sin(t * 11)) * 0.1 : mood === 'surprised' ? 0.12 : 0.035;
  const armA = wave ? 2.3 + Math.sin(t * 9) * 0.35 : 0.25 + Math.sin(t * 2) * 0.06;
  return (
    <Model shadow={W * 0.62} kitLabel="the mascot" {...rest} tilt={(rest.tilt ?? 0) + (moving ? step * 3 : 0)}>
      {[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sz], i) => (
        <P key={i} size={[0.17, leg + 0.06, 0.17]} radius={0.05} pos={[sx * W * 0.3, (leg + 0.06) / 2 + Math.max(0, (i % 3 === 0 ? step : -step)) * 0.07, sz * D * 0.26]} color={shade(color, 0.86)} />
      ))}
      <group position={[0, leg + H / 2, 0]} scale={[1 - squash, 1 + squash * 2, 1 - squash]}>
        <P size={[W, H, D]} radius={Math.min(W, H, D) * 0.16} color={color} shine={0.25} />
      </group>
      {[-1, 1].map((sd) => (
        <group key={sd} position={[sd * (W / 2 + 0.02), leg + H * 0.42, 0]} rotation={[0, 0, sd * (sd > 0 ? armA : 0.25)]}>
          <P size={[0.15, 0.3, 0.15]} radius={0.05} pos={[0, 0.13, 0]} color={shade(color, 0.92)} />
        </group>
      ))}
      {[-1, 1].map((sd) => {
        const winking = mood === 'wink' && sd > 0;
        const h = winking ? 0.03 : eyeH;
        return mood === 'love' && !blink
          ? <P key={sd} shape="ball" size={[0.17, 0.17, 0.02]} pos={[sd * ex, ey, fz]} color="#ff3b6b" glow={0.6} noShadow />
          : <P key={sd} size={[eyeW, h, 0.02]} radius={Math.min(eyeW, h) * 0.45} pos={[sd * ex + eyes * 0.035, ey, fz]} rot={[0, 0, mood === 'angry' ? sd * 16 : mood === 'sad' ? -sd * 14 : 0]} color={dark} noShadow />;
      })}
      {!blink && mood !== 'love' && [-1, 1].map((sd) => <P key={`g${sd}`} shape="ball" size={[0.035, 0.035, 0.01]} pos={[sd * ex + eyes * 0.035 + 0.025, ey + eyeH * 0.25, fz + 0.012]} color="#ffffff" noShadow />)}
      {mood === 'smile' && !speaking
        ? <P shape="torus" size={[0.2, 0.035, 0.2]} pos={[0, leg + H * 0.33, fz - 0.012]} rot={[0, 0, 0]} color={dark} noShadow />
        : <P size={[mouthW, mouthH, 0.02]} radius={Math.min(mouthW, mouthH) * 0.48} pos={[0, leg + H * 0.27, fz]} rot={[0, 0, mood === 'sad' && !speaking ? 0 : 0]} color={dark} noShadow />}
      {mood === 'smile' && !speaking && <P shape="box" size={[0.26, 0.12, 0.03]} pos={[0, leg + H * 0.33 + 0.065, fz - 0.004]} color={color} noShadow />}
      {top === 'antenna' && <><P shape="cyl" size={[0.03, 0.22, 0.03]} pos={[0, leg + H + 0.11, 0]} color={dark} /><P shape="ball" size={0.1} pos={[0, leg + H + 0.25, 0]} color="#ffd34d" glow={1.6 + Math.sin(t * 5) * 0.6} /></>}
      {top === 'cap' && <><P shape="dome" size={[W * 0.7, 0.2, D * 0.9]} pos={[0, leg + H, 0]} color="#2d6bff" /><P size={[W * 0.5, 0.04, 0.26]} radius={0.02} pos={[0, leg + H + 0.02, D * 0.5]} color="#2456cc" /></>}
      {top === 'crown' && [-1, 0, 1].map((i) => <P key={i} shape="cone" size={[0.16, 0.24, 0.16]} pos={[i * 0.17, leg + H + 0.12, 0]} color="#ffc400" metal={0.6} shine={0.8} />)}
      {top === 'headphones' && <><P shape="torus" size={[W * 0.98, 0.07, 0]} pos={[0, leg + H * 0.72, 0]} rot={[0, 0, 0]} color="#22252b" />{[-1, 1].map((sd) => <P key={sd} size={[0.12, 0.3, 0.3]} radius={0.05} pos={[sd * (W / 2 + 0.05), leg + H * 0.62, 0]} color="#22252b" />)}</>}
    </Model>
  );
};

// ---------- Podium ----------

/** A round base with a glowing rim: stand the hero (a Mascot, a product, a Panel) on it. Its top is at y = `h` (0.18). */
export const Podium: React.FC<{ pos?: V3; size?: number; h?: number; color?: string; glow?: string; at?: number }> = ({ pos = [0, 0, 0], size = 1.8, h = 0.18, color = '#2a2c36', glow = '#ff8a5c', at }) => {
  const t = useTime();
  const k = at === undefined ? 1 : popIn(t, at);
  if (k <= 0) return null;
  if (size > 12) kitWarn(`Podium size ${size} m is huge — it is the diameter in metres (1.5–3 fits a character).`);
  return (
    <group position={pos} scale={[k, 1, k]} userData={{ kit: { kind: 'prop', label: 'the podium', pos, yaw: 0, moving: false, fixed: false, body: [size, h, size] } }}>
      <P shape="disc" size={[size, h, size]} pos={[0, h / 2, 0]} color={color} shine={0.6} />
      <P shape="torus" size={[size * 1.02, 0.05, 0]} pos={[0, h * 0.9, 0]} rot={[90, 0, 0]} color={glow} glow={1.8 + Math.sin(t * 2.5) * 0.4} noShadow />
    </group>
  );
};
