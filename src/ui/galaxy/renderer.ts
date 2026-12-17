/**
 * Canvas renderer and gesture handling for the interactive galaxy.
 * Draws on demand (no continuous loop unless something animates).
 */
import type { PlayerView, PlanetView } from '../../engine/intel';
import type { Fleet } from '../../engine/types';

export interface Camera {
  cx: number;
  cy: number;
  scale: number;
}

export interface PendingLine {
  id: string;
  fromId: string;
  toId: string;
  color: string;
  ships: number;
  standing?: boolean;
}

export interface RenderData {
  view: PlayerView;
  colors: Record<string, string>;
  initials: Record<string, string>;
  selectedId: string | null;
  secondaryId: string | null;
  highlightIds: Set<string> | null;
  pendingLines: PendingLine[];
  highlightFleetId: string | null;
  showGrid: boolean;
  showRoutes: boolean;
  animations: boolean;
  /** Hide ship counts of neutral planets (galaxy preview under fog). */
  hideNeutralShips?: boolean;
}

interface Callbacks {
  onTap: (planetId: string | null) => void;
  onCameraChange?: (cam: Camera) => void;
}

const PLANET_R = 0.36;
const NEUTRAL = '#8b95a7';
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif';

let sphereSprite: HTMLCanvasElement | null = null;
function sphere(): HTMLCanvasElement {
  if (sphereSprite) return sphereSprite;
  const size = 160;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const r = size / 2 - 2;
  g.translate(size / 2, size / 2);
  // Body
  const body = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r);
  body.addColorStop(0, '#c9d6ea');
  body.addColorStop(0.25, '#7f93b3');
  body.addColorStop(0.62, '#3a4966');
  body.addColorStop(1, '#141b2b');
  g.fillStyle = body;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
  // Subtle surface bands
  g.save();
  g.clip();
  g.globalAlpha = 0.09;
  g.strokeStyle = '#ffffff';
  g.lineWidth = r * 0.08;
  for (let i = -2; i <= 2; i++) {
    g.beginPath();
    g.ellipse(0, i * r * 0.34, r * 1.1, r * 0.16, -0.25, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
  // Terminator shadow
  const shade = g.createRadialGradient(r * 0.55, r * 0.6, r * 0.2, r * 0.3, r * 0.3, r * 1.4);
  shade.addColorStop(0, 'rgba(2,4,10,0.75)');
  shade.addColorStop(0.6, 'rgba(2,4,10,0.25)');
  shade.addColorStop(1, 'rgba(2,4,10,0)');
  g.fillStyle = shade;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
  // Rim light
  g.strokeStyle = 'rgba(150,190,255,0.35)';
  g.lineWidth = r * 0.05;
  g.beginPath();
  g.arc(0, 0, r * 0.97, Math.PI * 0.95, Math.PI * 1.6);
  g.stroke();
  sphereSprite = c;
  return c;
}

function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export class GalaxyRenderer {
  private ctx: CanvasRenderingContext2D;
  private data: RenderData | null = null;
  private cam: Camera = { cx: 0, cy: 0, scale: 30 };
  private width = 0;
  private height = 0;
  private dpr = 1;
  private stars: HTMLCanvasElement | null = null;
  private frame = 0;
  private dirty = true;
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: { startX: number; startY: number; startTime: number; moved: boolean; pinch: boolean; lastDist: number; lastMid: { x: number; y: number } } | null = null;
  private lastTap: { t: number; x: number; y: number } | null = null;
  private anim: { from: Camera; to: Camera; start: number; dur: number } | null = null;
  private resizeObs: ResizeObserver;
  private fitted = false;

  constructor(private canvas: HTMLCanvasElement, private cb: Callbacks, initialCamera?: Camera | null) {
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    if (initialCamera) {
      this.cam = { ...initialCamera };
      this.fitted = true;
    }
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onCancel);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    this.resize();
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObs.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onCancel);
    this.canvas.removeEventListener('wheel', this.onWheel);
  }

  camera(): Camera {
    return { ...this.cam };
  }

  setData(data: RenderData): void {
    const firstData = !this.data;
    this.data = data;
    if (firstData && !this.fitted) this.fit(false);
    this.invalidate();
  }

  // ------------------------------------------------------------ camera

  private fitCamera(): Camera {
    const g = this.data?.view.galaxy ?? { width: 10, height: 10 };
    const pad = 1.2;
    const w = g.width - 1 + pad * 2;
    const h = g.height - 1 + pad * 2;
    const scale = Math.max(4, Math.min(this.width / w, this.height / h));
    return { cx: (g.width - 1) / 2, cy: (g.height - 1) / 2, scale };
  }

  private limits() {
    const fit = this.fitCamera().scale;
    return { min: fit * 0.7, max: Math.max(fit * 6, 120) };
  }

  fit(animate = true): void {
    if (!this.width) return;
    this.fitted = true;
    this.moveTo(this.fitCamera(), animate);
  }

  centerOn(planetId: string, zoomIn = false): void {
    const p = this.data?.view.planets.find((x) => x.id === planetId);
    if (!p) return;
    const scale = zoomIn ? Math.max(this.cam.scale, Math.min(this.limits().max, this.fitCamera().scale * 2.2)) : this.cam.scale;
    this.moveTo({ cx: p.x, cy: p.y, scale }, true);
  }

  showRoute(aId: string, bId: string): void {
    const a = this.data?.view.planets.find((x) => x.id === aId);
    const b = this.data?.view.planets.find((x) => x.id === bId);
    if (!a || !b) return;
    const w = Math.abs(a.x - b.x) + 3;
    const h = Math.abs(a.y - b.y) + 3;
    const scale = Math.min(this.limits().max, Math.max(this.limits().min, Math.min(this.width / w, this.height / h)));
    this.moveTo({ cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, scale }, true);
  }

  private moveTo(to: Camera, animate: boolean): void {
    if (animate && this.data?.animations) {
      this.anim = { from: { ...this.cam }, to, start: performance.now(), dur: 260 };
    } else {
      this.cam = to;
      this.cb.onCameraChange?.(this.camera());
    }
    this.invalidate();
  }

  private zoomAt(sx: number, sy: number, factor: number): void {
    const { min, max } = this.limits();
    const scale = Math.min(max, Math.max(min, this.cam.scale * factor));
    const wx = this.cam.cx + (sx - this.width / 2) / this.cam.scale;
    const wy = this.cam.cy + (sy - this.height / 2) / this.cam.scale;
    this.cam = { scale, cx: wx - (sx - this.width / 2) / scale, cy: wy - (sy - this.height / 2) / scale };
    this.clampCamera();
  }

  private clampCamera(): void {
    const g = this.data?.view.galaxy;
    if (!g) return;
    this.cam.cx = Math.min(g.width + 1, Math.max(-2, this.cam.cx));
    this.cam.cy = Math.min(g.height + 1, Math.max(-2, this.cam.cy));
  }

  private toScreen(x: number, y: number) {
    return { x: (x - this.cam.cx) * this.cam.scale + this.width / 2, y: (y - this.cam.cy) * this.cam.scale + this.height / 2 };
  }

  // ------------------------------------------------------------ input

  private localPoint(e: PointerEvent | WheelEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown = (e: PointerEvent) => {
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.localPoint(e);
    this.pointers.set(e.pointerId, p);
    this.anim = null;
    if (this.pointers.size === 1) {
      this.gesture = { startX: p.x, startY: p.y, startTime: performance.now(), moved: false, pinch: false, lastDist: 0, lastMid: p };
    } else if (this.pointers.size === 2 && this.gesture) {
      const [a, b] = Array.from(this.pointers.values());
      this.gesture.pinch = true;
      this.gesture.moved = true;
      this.gesture.lastDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.gesture.lastMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  };

  private onMove = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId) || !this.gesture) return;
    const prev = this.pointers.get(e.pointerId) as { x: number; y: number };
    const p = this.localPoint(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size >= 2) {
      const [a, b] = Array.from(this.pointers.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (this.gesture.lastDist > 0) this.zoomAt(mid.x, mid.y, dist / this.gesture.lastDist);
      this.cam.cx -= (mid.x - this.gesture.lastMid.x) / this.cam.scale;
      this.cam.cy -= (mid.y - this.gesture.lastMid.y) / this.cam.scale;
      this.clampCamera();
      this.gesture.lastDist = dist;
      this.gesture.lastMid = mid;
      this.invalidate();
      return;
    }
    if (!this.gesture.moved && Math.hypot(p.x - this.gesture.startX, p.y - this.gesture.startY) > 8) this.gesture.moved = true;
    if (this.gesture.moved && !this.gesture.pinch) {
      this.cam.cx -= (p.x - prev.x) / this.cam.scale;
      this.cam.cy -= (p.y - prev.y) / this.cam.scale;
      this.clampCamera();
      this.invalidate();
    }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.localPoint(e);
    this.pointers.delete(e.pointerId);
    const g = this.gesture;
    if (this.pointers.size === 0) {
      this.gesture = null;
      if (g && !g.moved && performance.now() - g.startTime < 600) this.handleTap(p.x, p.y);
      this.cb.onCameraChange?.(this.camera());
    } else if (g && this.pointers.size === 1) {
      // Continue as a pan with the remaining finger, never as a tap.
      const [rest] = Array.from(this.pointers.values());
      g.lastMid = rest;
      g.lastDist = 0;
    }
  };

  private onCancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) this.gesture = null;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = this.localPoint(e);
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    this.zoomAt(p.x, p.y, Math.exp(-delta * 0.0018));
    this.invalidate();
    this.cb.onCameraChange?.(this.camera());
  };

  private hitTest(sx: number, sy: number): PlanetView | null {
    if (!this.data) return null;
    let best: PlanetView | null = null;
    let bestD = Infinity;
    const r = Math.max(24, this.planetRadius() + 10);
    for (const p of this.data.view.planets) {
      const s = this.toScreen(p.x, p.y);
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d < r && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    return best;
  }

  private handleTap(x: number, y: number): void {
    const now = performance.now();
    const hit = this.hitTest(x, y);
    const last = this.lastTap;
    if (last && now - last.t < 320 && Math.hypot(last.x - x, last.y - y) < 30) {
      this.lastTap = null;
      const wx = this.cam.cx + (x - this.width / 2) / this.cam.scale;
      const wy = this.cam.cy + (y - this.height / 2) / this.cam.scale;
      const target = hit ? { cx: hit.x, cy: hit.y } : { cx: wx, cy: wy };
      this.moveTo({ ...target, scale: this.cam.scale }, true);
      return;
    }
    this.lastTap = { t: now, x, y };
    this.cb.onTap(hit ? hit.id : null);
  }

  // ------------------------------------------------------------ drawing

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    const sizeChanged = Math.round(rect.width) !== this.width || Math.round(rect.height) !== this.height;
    this.width = Math.round(rect.width);
    this.height = Math.round(rect.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    if (sizeChanged) this.stars = null;
    if (!this.fitted && this.data) this.fit(false);
    this.invalidate();
  }

  invalidate(): void {
    this.dirty = true;
    if (!this.frame) this.frame = requestAnimationFrame(this.render);
  }

  private needsContinuousFrames(): boolean {
    return !!this.anim || (!!this.data?.animations && !!this.data?.highlightIds?.size);
  }

  private render = (t: number) => {
    this.frame = 0;
    if (this.anim) {
      const k = Math.min(1, (t - this.anim.start) / this.anim.dur);
      const e = 1 - Math.pow(1 - k, 3);
      const { from, to } = this.anim;
      this.cam = { cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e, scale: from.scale + (to.scale - from.scale) * e };
      if (k >= 1) {
        this.anim = null;
        this.cb.onCameraChange?.(this.camera());
      }
    }
    if (this.dirty || this.needsContinuousFrames()) this.draw(t);
    this.dirty = false;
    if (this.needsContinuousFrames()) this.frame = requestAnimationFrame(this.render);
  };

  private planetRadius(): number {
    return Math.max(8, PLANET_R * this.cam.scale);
  }

  private starLayer(): HTMLCanvasElement {
    if (this.stars) return this.stars;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(this.width * this.dpr));
    c.height = Math.max(1, Math.round(this.height * this.dpr));
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    let seed = 1337;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const count = Math.round((this.width * this.height) / 2600);
    for (let i = 0; i < count; i++) {
      const x = rnd() * c.width;
      const y = rnd() * c.height;
      const s = (rnd() < 0.08 ? 1.6 : 0.9) * this.dpr;
      g.globalAlpha = 0.15 + rnd() * 0.45;
      g.fillStyle = rnd() < 0.15 ? '#9cc4ff' : '#ffffff';
      g.fillRect(x, y, s, s);
    }
    this.stars = c;
    return c;
  }

  private draw(time: number): void {
    const ctx = this.ctx;
    const d = this.data;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#060a15';
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.drawImage(this.starLayer(), 0, 0, this.width, this.height);
    if (!d) return;
    const { view } = d;
    const s = this.cam.scale;
    const byId = new Map(view.planets.map((p) => [p.id, p]));

    // Galaxy bounds
    const tl = this.toScreen(-0.5, -0.5);
    const br = this.toScreen(view.galaxy.width - 0.5, view.galaxy.height - 0.5);
    ctx.fillStyle = 'rgba(40, 70, 130, 0.05)';
    ctx.strokeStyle = 'rgba(120, 160, 230, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y, Math.min(14, s * 0.5));
    ctx.fill();
    ctx.stroke();

    if (d.showGrid && s >= 7) {
      ctx.strokeStyle = 'rgba(120, 160, 230, 0.08)';
      ctx.beginPath();
      for (let x = 0; x < view.galaxy.width; x++) {
        const a = this.toScreen(x, -0.5);
        const b = this.toScreen(x, view.galaxy.height - 0.5);
        ctx.moveTo(Math.round(a.x) + 0.5, a.y);
        ctx.lineTo(Math.round(b.x) + 0.5, b.y);
      }
      for (let y = 0; y < view.galaxy.height; y++) {
        const a = this.toScreen(-0.5, y);
        const b = this.toScreen(view.galaxy.width - 0.5, y);
        ctx.moveTo(a.x, Math.round(a.y) + 0.5);
        ctx.lineTo(b.x, Math.round(b.y) + 0.5);
      }
      ctx.stroke();
    }

    const R = this.planetRadius();

    // Pending orders (dashed)
    for (const line of d.pendingLines) {
      const a = byId.get(line.fromId);
      const b = byId.get(line.toId);
      if (!a || !b) continue;
      const pa = this.toScreen(a.x, a.y);
      const pb = this.toScreen(b.x, b.y);
      const ang = Math.atan2(pb.y - pa.y, pb.x - pa.x);
      const sx = pa.x + Math.cos(ang) * (R + 3);
      const sy = pa.y + Math.sin(ang) * (R + 3);
      const ex = pb.x - Math.cos(ang) * (R + 6);
      const ey = pb.y - Math.sin(ang) * (R + 6);
      ctx.save();
      ctx.strokeStyle = line.color;
      ctx.globalAlpha = line.standing ? 0.45 : 0.85;
      ctx.lineWidth = 1.6;
      ctx.setLineDash(line.standing ? [2, 5] : [6, 5]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);
      this.arrowHead(ex, ey, ang, line.color, 7);
      ctx.restore();
    }

    // Fleets
    for (const f of view.fleets) this.drawFleet(f, byId, d, view.turn);

    // Planets
    const pulse = d.animations ? 0.5 + 0.5 * Math.sin(time / 260) : 0.7;
    for (const p of view.planets) {
      const c = this.toScreen(p.x, p.y);
      if (c.x < -60 || c.y < -60 || c.x > this.width + 60 || c.y > this.height + 60) continue;
      const color = p.ownerId ? d.colors[p.ownerId] ?? NEUTRAL : NEUTRAL;
      if (d.highlightIds?.has(p.id)) {
        ctx.save();
        ctx.strokeStyle = '#6fb6ff';
        ctx.globalAlpha = 0.35 + 0.45 * pulse;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, R + 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (p.id === d.selectedId || p.id === d.secondaryId) {
        const sel = p.id === d.selectedId;
        ctx.save();
        ctx.fillStyle = sel ? 'rgba(255,255,255,0.08)' : 'rgba(255,138,31,0.10)';
        ctx.beginPath();
        ctx.arc(c.x, c.y, R + 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = sel ? '#ffffff' : '#ff8a1f';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(c.x, c.y, R + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.drawImage(sphere(), c.x - R, c.y - R, R * 2, R * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = p.ownerId ? Math.max(2.2, R * 0.16) : 1.5;
      ctx.globalAlpha = p.ownerId ? 1 : 0.8;
      ctx.beginPath();
      ctx.arc(c.x, c.y, R + (p.ownerId ? 1.5 : 1), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      // Owner initial: a second cue besides colour.
      if (p.ownerId && R >= 9) {
        const bx = c.x + R * 0.78;
        const by = c.y - R * 0.78;
        const br2 = Math.max(6.5, R * 0.36);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(bx, by, br2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0a0f1c';
        ctx.font = `700 ${Math.round(br2 * 1.25)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(d.initials[p.ownerId] ?? '', bx, by + 0.5);
      }
    }

    this.drawLabels(d, R);
  }

  private arrowHead(x: number, y: number, ang: number, color: string, size: number) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(ang) * size * 0.6, y + Math.sin(ang) * size * 0.6);
    ctx.lineTo(x + Math.cos(ang + 2.5) * size, y + Math.sin(ang + 2.5) * size);
    ctx.lineTo(x + Math.cos(ang - 2.5) * size, y + Math.sin(ang - 2.5) * size);
    ctx.closePath();
    ctx.fill();
  }

  private drawFleet(f: Fleet, byId: Map<string, PlanetView>, d: RenderData, turn: number) {
    const a = byId.get(f.originId);
    const b = byId.get(f.destinationId);
    if (!a || !b) return;
    const ctx = this.ctx;
    const pa = this.toScreen(a.x, a.y);
    const pb = this.toScreen(b.x, b.y);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const len = Math.hypot(dx, dy) || 1;
    const sign = hash(f.id) % 2 ? 1 : -1;
    const bend = Math.min(len * 0.16, 60) * sign;
    const cx = (pa.x + pb.x) / 2 - (dy / len) * bend;
    const cy = (pa.y + pb.y) / 2 + (dx / len) * bend;
    const t = Math.max(0.02, Math.min(1, (turn - f.departureTurn) / f.duration));
    const at = (k: number) => ({
      x: (1 - k) * (1 - k) * pa.x + 2 * (1 - k) * k * cx + k * k * pb.x,
      y: (1 - k) * (1 - k) * pa.y + 2 * (1 - k) * k * cy + k * k * pb.y,
    });
    const color = d.colors[f.ownerId] ?? '#ffffff';
    const highlighted = d.highlightFleetId === f.id;
    if (d.showRoutes || highlighted) {
      ctx.save();
      // Remaining route
      ctx.strokeStyle = color;
      ctx.globalAlpha = highlighted ? 0.55 : 0.18;
      ctx.lineWidth = highlighted ? 2 : 1.2;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      const steps = 24;
      for (let i = Math.floor(t * steps); i <= steps; i++) {
        const p = at(Math.max(t, i / steps));
        if (i === Math.floor(t * steps)) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      // Travelled trail with fading tail
      const segs = 18;
      for (let i = 0; i < segs; i++) {
        const k0 = (t * i) / segs;
        const k1 = (t * (i + 1)) / segs;
        const p0 = at(k0);
        const p1 = at(k1);
        ctx.globalAlpha = (highlighted ? 0.95 : 0.7) * ((i + 1) / segs);
        ctx.lineWidth = (highlighted ? 3 : 2) * (0.4 + (0.6 * (i + 1)) / segs);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      ctx.restore();
    }
    const pos = at(t);
    const ahead = at(Math.min(1, t + 0.02));
    const ang = Math.atan2(ahead.y - pos.y, ahead.x - pos.x);
    ctx.save();
    if (highlighted) {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 11, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.translate(pos.x, pos.y);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#060a15';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-5, 4.5);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-5, -4.5);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
    if (this.cam.scale >= 24 || highlighted) {
      ctx.font = `600 10px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(String(f.ships), pos.x + 8, pos.y - 8);
    }
  }

  private drawLabels(d: RenderData, R: number) {
    const ctx = this.ctx;
    const placed: Rect[] = [];
    const planets = d.view.planets
      .map((p) => ({ p, c: this.toScreen(p.x, p.y) }))
      .filter(({ c }) => c.x > -80 && c.y > -60 && c.x < this.width + 80 && c.y < this.height + 60);
    // Planet discs are obstacles for labels.
    for (const { c } of planets) placed.push({ x: c.x - R, y: c.y - R, w: R * 2, h: R * 2 });
    const priority = (p: PlanetView) =>
      (p.id === d.selectedId ? 0 : p.id === d.secondaryId ? 1 : p.ownerId && p.ownerId === d.view.viewerId ? 2 : p.ownerId ? 3 : 4);
    planets.sort((a, b) => priority(a.p) - priority(b.p) || a.p.name.localeCompare(b.p.name));

    const countSize = Math.round(Math.max(10, Math.min(13, R * 0.75)));
    const nameSize = Math.round(Math.max(10, Math.min(13, R * 0.7)));

    // Ship counts first (most important), then names.
    for (const { p, c } of planets) {
      const known = p.ships !== null && !(d.hideNeutralShips && !p.ownerId);
      const hist = !known && p.lastShips !== null;
      const text = known ? String(p.ships) : hist ? `${p.lastShips}*` : '?';
      ctx.font = `700 ${countSize}px ${FONT}`;
      const w = ctx.measureText(text).width + 10;
      const h = countSize + 6;
      const box = { x: c.x - w / 2, y: c.y + R + 4, w, h };
      const important = p.id === d.selectedId || p.id === d.secondaryId;
      if (!important && placed.some((r) => overlaps(r, box))) continue;
      placed.push(box);
      ctx.fillStyle = 'rgba(6,10,21,0.78)';
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.w, box.h, h / 2);
      ctx.fill();
      ctx.fillStyle = known ? '#ffffff' : hist ? '#c9b48f' : '#8b95a7';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, c.x, box.y + h / 2 + 0.5);
    }
    for (const { p, c } of planets) {
      ctx.font = `500 ${nameSize}px ${FONT}`;
      const w = ctx.measureText(p.name).width + 4;
      const h = nameSize + 4;
      const box = { x: c.x - w / 2, y: c.y - R - h - 4, w, h };
      const important = p.id === d.selectedId || p.id === d.secondaryId;
      if (!important && placed.some((r) => overlaps(r, box))) continue;
      if (!important && this.cam.scale < 18 && priority(p) > 2) continue;
      placed.push(box);
      ctx.fillStyle = important ? '#ffffff' : 'rgba(205,214,230,0.82)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 4;
      ctx.fillText(p.name, c.x, box.y + h / 2);
      ctx.shadowBlur = 0;
    }
  }
}
