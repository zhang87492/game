import { getMechAssetPaths } from '../data/catalog';
import { getTerrainMovementCost, getUnitDerivedStats, isCarrierUnit } from '../engine';
import type { BattleState, GridPosition, StageDef, UnitState } from '../types/game';
import { ImageCache } from './imageCache';
import { paintTerrain } from './terrainTiles';
export interface MapHighlights {
  reachable?: GridPosition[]; targets?: GridPosition[]; repair?: boolean; blast?: GridPosition[];
  teleport?: GridPosition[]; boardable?: GridPosition[]; selected?: GridPosition | null; path?: GridPosition[];
}
interface Effect { position: GridPosition; text?: string; kind: 'text' | 'destruction' | 'mapWeapon'; start: number; duration: number; positive?: boolean }
interface Movement { unitId: string; path: GridPosition[]; start: number; duration: number }
export class MapRenderer {
  tileSize = 44;
  private ctx: CanvasRenderingContext2D;
  private images: ImageCache;
  private stage: StageDef | null = null;
  private battle: BattleState | null = null;
  private highlights: MapHighlights = {};
  private camera = { x: 0, y: 0 };
  private width = 1; private height = 1; private dpr = 1;
  private frame = 0; private effects: Effect[] = []; private movement: Movement | null = null;
  private centerAnimation: { from: GridPosition; to: GridPosition; start: number } | null = null;
  private atlas = new Map<number, HTMLCanvasElement>();
  private pointers = new Map<number, GridPosition>(); private gestureStart = { x: 0, y: 0 }; private last = { x: 0, y: 0 };
  private dragged = false; private pinchDistance = 0; private observer: ResizeObserver;
  private abort = new AbortController();
  private waits = new Set<() => void>();
  constructor(readonly canvas: HTMLCanvasElement, private onTap: (position: GridPosition) => void) {
    const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas 2D is unavailable'); this.ctx = context;
    this.images = new ImageCache(() => this.requestRedraw());
    canvas.setAttribute('role', 'application'); canvas.setAttribute('aria-label', '战术地图，拖动平移，双指缩放，点按选择格子'); canvas.tabIndex = 0;
    const signal = this.abort.signal;
    canvas.addEventListener('pointerdown', this.pointerDown, { signal }); canvas.addEventListener('pointermove', this.pointerMove, { signal });
    canvas.addEventListener('pointerup', this.pointerUp, { signal }); canvas.addEventListener('pointercancel', this.pointerCancel, { signal });
    canvas.addEventListener('wheel', event => { event.preventDefault(); const rect = canvas.getBoundingClientRect(); this.zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12, event.clientX - rect.left, event.clientY - rect.top); }, { passive: false, signal });
    canvas.addEventListener('keydown', event => {
      const step = this.tileSize;
      if (event.key === '+') this.zoomIn(); else if (event.key === '-') this.zoomOut();
      else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
        this.centerAnimation = null; this.camera.x += event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0;
        this.camera.y += event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0; this.clamp(); this.requestRedraw();
      } else return; event.preventDefault();
    }, { signal });
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(canvas); this.resize();
  }
  private reduced(): boolean { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  setScene(stage: StageDef, battle: BattleState): void {
    if (this.stage?.mapStyle !== stage.mapStyle) this.atlas.clear(); this.stage = stage; this.battle = battle; this.clamp(); this.requestRedraw();
  }
  setHighlights(highlights: MapHighlights): void { this.highlights = highlights; this.requestRedraw(); }
  requestRedraw(): void { if (!this.frame) this.frame = requestAnimationFrame(this.draw); }
  private resize(): void {
    const rect = this.canvas.getBoundingClientRect(); this.width = Math.max(1, rect.width); this.height = Math.max(1, rect.height);
    const dpr = Math.min(3, window.devicePixelRatio || 1); if (this.dpr !== dpr) this.atlas.clear(); this.dpr = dpr;
    this.canvas.width = Math.round(this.width * this.dpr); this.canvas.height = Math.round(this.height * this.dpr); this.clamp(); this.requestRedraw();
  }
  zoomIn(): void { this.zoom(1.2); } zoomOut(): void { this.zoom(1 / 1.2); }
  private zoom(factor: number, x = this.width / 2, y = this.height / 2): void {
    this.centerAnimation = null; const size = Math.min(68, Math.max(26, this.tileSize * factor)); const ratio = size / this.tileSize;
    this.camera.x = x - (x - this.camera.x) * ratio; this.camera.y = y - (y - this.camera.y) * ratio; this.tileSize = size; this.clamp(); this.requestRedraw();
  }
  fitOrCenter(x: number, y: number): void {
    if (this.stage) this.tileSize = Math.max(26, Math.min(44, this.width / Math.min(10, this.stage.borderedWidth), this.height / Math.min(9, this.stage.borderedHeight)));
    this.centerOnTile(x, y);
  }
  centerOnTile(x: number, y: number): void {
    const to = { x: this.width / 2 - (x + 0.5) * this.tileSize, y: this.height / 2 - (y + 0.5) * this.tileSize };
    if (this.reduced()) { this.camera = to; this.clamp(); } else this.centerAnimation = { from: { ...this.camera }, to, start: performance.now() };
    this.requestRedraw();
  }
  private clamp(): void {
    if (!this.stage) return;
    const width = this.stage.borderedWidth * this.tileSize; const height = this.stage.borderedHeight * this.tileSize;
    this.camera.x = width <= this.width ? (this.width - width) / 2 : Math.max(this.width - width, Math.min(0, this.camera.x));
    this.camera.y = height <= this.height ? (this.height - height) / 2 : Math.max(this.height - height, Math.min(0, this.camera.y));
  }
  private pointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.canvas.setPointerCapture(event.pointerId); this.centerAnimation = null;
    const p = { x: event.clientX, y: event.clientY }; this.pointers.set(event.pointerId, p);
    if (this.pointers.size === 1) { this.gestureStart = p; this.last = p; this.dragged = false; }
    else { this.dragged = true; const [a, b] = [...this.pointers.values()]; this.pinchDistance = Math.hypot(a.x - b.x, a.y - b.y); }
  };
  private pointerMove = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return;
    const p = { x: event.clientX, y: event.clientY }; this.pointers.set(event.pointerId, p);
    if (this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()]; const distance = Math.hypot(a.x - b.x, a.y - b.y); const rect = this.canvas.getBoundingClientRect();
      if (this.pinchDistance > 0) this.zoom(distance / this.pinchDistance, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      this.pinchDistance = distance; this.dragged = true;
    } else {
      if (!this.dragged && Math.hypot(p.x - this.gestureStart.x, p.y - this.gestureStart.y) >= 8) this.dragged = true;
      if (this.dragged) { this.camera.x += p.x - this.last.x; this.camera.y += p.y - this.last.y; this.clamp(); this.requestRedraw(); }
    }
    this.last = p;
  };
  private pointerUp = (event: PointerEvent): void => {
    if (!this.pointers.has(event.pointerId)) return;
    const tap = !this.dragged && this.pointers.size === 1 && Math.hypot(event.clientX - this.gestureStart.x, event.clientY - this.gestureStart.y) < 8;
    this.pointers.delete(event.pointerId); if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    if (this.pointers.size) this.last = [...this.pointers.values()][0]; this.pinchDistance = 0;
    if (tap && this.stage) {
      const rect = this.canvas.getBoundingClientRect(); const x = Math.floor((event.clientX - rect.left - this.camera.x) / this.tileSize); const y = Math.floor((event.clientY - rect.top - this.camera.y) / this.tileSize);
      if (x >= 0 && y >= 0 && x < this.stage.borderedWidth && y < this.stage.borderedHeight) this.onTap({ x, y });
    }
  };
  private pointerCancel = (event: PointerEvent): void => { this.dragged = true; this.pointers.delete(event.pointerId); this.pinchDistance = 0; };
  async animateMove(unitId: string, path: GridPosition[], teleport = false): Promise<void> {
    if (!path.length) return; this.centerOnTile(path.at(-1)!.x, path.at(-1)!.y);
    if (this.reduced() || teleport) return;
    const duration = Math.min(1100, Math.max(180, path.length * 85)); this.movement = { unitId, path, start: performance.now(), duration }; this.requestRedraw();
    await this.pause(duration); this.movement = null; this.requestRedraw();
  }
  floatText(position: GridPosition, text: string, positive = false): void { this.effects.push({ position: { ...position }, text, positive, kind: 'text', start: performance.now(), duration: this.reduced() ? 300 : 900 }); this.requestRedraw(); }
  burst(position: GridPosition, kind: 'destruction' | 'mapWeapon'): void { this.effects.push({ position: { ...position }, kind, start: performance.now(), duration: this.reduced() ? 150 : 650 }); this.requestRedraw(); }
  private pause(ms: number): Promise<void> { return new Promise(resolve => { const done = () => { clearTimeout(timer); this.waits.delete(done); resolve(); }; const timer = window.setTimeout(done, ms); this.waits.add(done); }); }
  hold(ms: number): Promise<void> { return this.reduced() ? Promise.resolve() : this.pause(ms); }
  skipAnimations(): void { this.movement = null; this.effects = []; this.centerAnimation = null; for (const done of [...this.waits]) done(); this.requestRedraw(); }
  private draw = (now: number): void => {
    this.frame = 0; const ctx = this.ctx; ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const css = getComputedStyle(this.canvas); ctx.fillStyle = css.getPropertyValue('--bg-app').trim() || '#101c30'; ctx.fillRect(0, 0, this.width, this.height);
    if (!this.stage || !this.battle) return;
    if (this.centerAnimation) {
      const a = this.centerAnimation; const t = Math.max(0, Math.min(1, (now - a.start) / 260)); const ease = 1 - (1 - t) ** 3;
      this.camera = { x: a.from.x + (a.to.x - a.from.x) * ease, y: a.from.y + (a.to.y - a.from.y) * ease }; this.clamp(); if (t === 1) this.centerAnimation = null;
    }
    const s = this.tileSize; ctx.save(); ctx.translate(this.camera.x, this.camera.y);
    for (let x = Math.max(0, Math.floor(-this.camera.x / s)); x < Math.min(this.stage.borderedWidth, Math.ceil((this.width - this.camera.x) / s)); x++) {
      for (let y = Math.max(0, Math.floor(-this.camera.y / s)); y < Math.min(this.stage.borderedHeight, Math.ceil((this.height - this.camera.y) / s)); y++) {
        const kind = this.stage.grid[x][y]; let tile = this.atlas.get(kind);
        if (!tile) { tile = document.createElement('canvas'); tile.width = tile.height = Math.ceil(68 * this.dpr); const c = tile.getContext('2d')!; paintTerrain(c, this.stage.mapStyle, kind, tile.width); this.atlas.set(kind, tile); }
        ctx.drawImage(tile, x * s, y * s, s, s);
        if (this.battle?.operation?.drill === 'escort' && x >= 27 && x <= 32 && y > 0 && y <= 15) {
          ctx.fillStyle = 'rgba(20,224,171,.3)'; ctx.fillRect(x * s, y * s, s, s);
        }
      }
    }
    const overlay = (positions: GridPosition[] | undefined, fill: string, stroke: string) => {
      ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = 1.5;
      for (const p of positions ?? []) { ctx.fillRect(p.x * s + 2, p.y * s + 2, s - 4, s - 4); ctx.strokeRect(p.x * s + 3.5, p.y * s + 3.5, s - 7, s - 7); }
    };
    overlay(this.highlights.reachable, 'rgba(44,171,255,0.3)', '#91ddff');
    const mover = this.battle.units.find(u => u.id === this.battle?.selectedUnitId);
    if (mover && this.highlights.reachable?.length) {
      ctx.save();
      const size = Math.max(13, Math.round(s * 0.36));
      ctx.font = `bold ${size - 2}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const p of this.highlights.reachable) {
        if (p.x === mover.x && p.y === mover.y) continue;
        const cost = getTerrainMovementCost(this.stage, p, mover.domain);
        if (cost <= 1) continue;
        const x = p.x * s + 4, y = p.y * s + 4;
        ctx.fillStyle = '#102337';
        ctx.fillRect(x, y, size, size);
        ctx.fillStyle = cost >= 3 ? '#ffce78' : '#d2f3ff';
        ctx.fillText(String(cost), x + size / 2, y + size / 2);
      }
      ctx.restore();
    }
    overlay(this.highlights.boardable, 'rgba(255,189,48,0.4)', '#ffdb7d');
    overlay(this.highlights.blast, 'rgba(159,85,255,0.3)', '#a9eaff');
    overlay(this.highlights.teleport, 'rgba(37,232,237,0.3)', '#8cffff');
    overlay(this.highlights.targets, this.highlights.repair ? 'rgba(33,222,156,0.35)' : 'rgba(255,44,88,0.32)', this.highlights.repair ? '#81ffd5' : '#ffb3c0');
    for (const p of this.highlights.targets ?? []) { ctx.strokeStyle = this.highlights.repair ? '#81ffd5' : '#ffe2e7'; ctx.beginPath(); ctx.arc((p.x + 0.5) * s, (p.y + 0.5) * s, s * 0.3, 0, Math.PI * 2); ctx.stroke(); }
    this.drawPath(this.movement?.path ?? this.highlights.path ?? []);
    for (const unit of this.battle.units) {
      if (unit.hp <= 0 || unit.carrierUnitId !== null) continue;
      let position: GridPosition = unit;
      if (this.movement?.unitId === unit.id) {
        const m = this.movement; const t = Math.max(0, Math.min(1, (now - m.start) / m.duration)) * (m.path.length - 1); const i = Math.min(m.path.length - 1, Math.floor(t)); const a = m.path[i]; const b = m.path[Math.min(i + 1, m.path.length - 1)];
        position = { x: a.x + (b.x - a.x) * (t - i), y: a.y + (b.y - a.y) * (t - i) };
      }
      this.drawUnit(unit, position);
    }
    if (this.highlights.selected) { const p = this.highlights.selected; ctx.strokeStyle = '#fff9cf'; ctx.lineWidth = 2.5; ctx.strokeRect(p.x * s + 2, p.y * s + 2, s - 4, s - 4); }
    this.effects = this.effects.filter(effect => now - effect.start < effect.duration);
    for (const e of this.effects) {
      const t = Math.min(1, (now - e.start) / e.duration); const x = (e.position.x + 0.5) * s; const y = (e.position.y + 0.5) * s; ctx.save(); ctx.globalAlpha = 1 - t;
      if (e.kind === 'text') { ctx.font = `800 ${Math.max(16, s * 0.4)}px system-ui`; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#101b30'; ctx.strokeText(e.text!, x, y - t * s); ctx.fillStyle = e.positive ? '#a4ffe1' : '#ffffff'; ctx.fillText(e.text!, x, y - t * s); }
      else {
        ctx.strokeStyle = e.kind === 'mapWeapon' ? '#b6f5ff' : '#ffd792'; ctx.fillStyle = 'rgba(255,156,63,0.45)'; ctx.lineWidth = 4 * (1 - t) + 1;
        ctx.beginPath(); ctx.arc(x, y, (0.2 + t * (e.kind === 'mapWeapon' ? 5 : 0.9)) * s, 0, Math.PI * 2); ctx.stroke(); if (e.kind === 'destruction') ctx.fill();
      } ctx.restore();
    }
    ctx.restore(); if (this.effects.length || this.movement || this.centerAnimation) this.requestRedraw();
  };
  private drawPath(path: GridPosition[]): void {
    if (path.length < 2) return; const ctx = this.ctx; const s = this.tileSize; ctx.strokeStyle = '#fff4b0'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.beginPath();
    path.forEach((p, i) => i ? ctx.lineTo((p.x + 0.5) * s, (p.y + 0.5) * s) : ctx.moveTo((p.x + 0.5) * s, (p.y + 0.5) * s)); ctx.stroke();
    const end = path.at(-1)!; const previous = path.at(-2)!; const angle = Math.atan2(end.y - previous.y, end.x - previous.x);
    ctx.save(); ctx.translate((end.x + 0.5) * s, (end.y + 0.5) * s); ctx.rotate(angle); ctx.fillStyle = '#fff4b0'; ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -5); ctx.lineTo(-4, 5); ctx.closePath(); ctx.fill(); ctx.restore();
  }
  private drawUnit(unit: UnitState, position: GridPosition): void {
    const c = this.ctx; const s = this.tileSize; c.save(); c.translate(position.x * s, position.y * s);
    c.fillStyle = unit.side === 'ally' ? '#124969' : '#70243f'; c.strokeStyle = unit.side === 'ally' ? '#6de2ff' : '#ff8f9d'; c.lineWidth = 2;
    c.beginPath(); c.ellipse(s / 2, s * 0.69, s * 0.4, s * 0.23, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    const assets = getMechAssetPaths(unit.mechId); const url = unit.side === 'ally' ? assets.allySprite : assets.enemySprite; const image = this.images.get(url);
    if (image && !this.images.isFallback(url)) { const ratio = Math.min(s * 0.8 / image.naturalWidth, s * 0.78 / image.naturalHeight); c.imageSmoothingEnabled = false; c.drawImage(image, (s - image.naturalWidth * ratio) / 2, s * 0.06, image.naturalWidth * ratio, image.naturalHeight * ratio); }
    else {
      c.fillStyle = unit.side === 'ally' ? '#c2edff' : '#ffe0e4'; c.beginPath(); c.moveTo(s * 0.5, s * 0.12); c.lineTo(s * 0.8, s * 0.33); c.lineTo(s * 0.7, s * 0.68); c.lineTo(s * 0.3, s * 0.68); c.lineTo(s * 0.2, s * 0.33); c.closePath(); c.fill();
      c.strokeStyle = '#314365'; c.beginPath(); c.moveTo(s * 0.32, s * 0.37); c.lineTo(s * 0.68, s * 0.37); c.moveTo(s * 0.5, s * 0.4); c.lineTo(s * 0.5, s * 0.6); c.stroke();
    }
    if (unit.hasActed) { c.fillStyle = 'rgba(7,14,29,0.5)'; c.fillRect(s * 0.1, s * 0.06, s * 0.8, s * 0.75); c.fillStyle = '#ffffff'; c.font = `bold ${Math.max(11, s * 0.24)}px system-ui`; c.fillText('待', s * 0.68, s * 0.29); }
    c.fillStyle = '#102337'; c.fillRect(s * 0.08, s * 0.86, s * 0.84, 5); c.fillStyle = '#64f0b6'; c.fillRect(s * 0.08, s * 0.86, s * 0.84 * Math.max(0, Math.min(1, unit.hp / getUnitDerivedStats(unit).maxHp)), 5);
    if (unit.id === this.battle?.operation?.commander) {
      c.strokeStyle = '#ffdc63'; c.lineWidth = 2; c.strokeRect(2, 2, s - 4, s - 4);
      c.fillStyle = '#ffdc63'; c.fillRect(0, 0, 16, 16); c.fillStyle = '#152342'; c.font = 'bold 12px system-ui'; c.fillText('领', 2, 13);
    }
    if (unit.activeSpirits.length) { c.fillStyle = '#f5c5ff'; c.beginPath(); c.arc(s * 0.17, s * 0.18, 3, 0, Math.PI * 2); c.fill(); }
    if (isCarrierUnit(unit)) { const count = this.battle!.units.filter(u => u.hp > 0 && u.carrierUnitId === unit.id).length; if (count) { c.fillStyle = '#ffe3a0'; c.fillRect(s * 0.45, 1, s * 0.53, 15); c.fillStyle = '#17273a'; c.font = 'bold 12px system-ui'; c.fillText(`+${count}`, s * 0.48, 13); } }
    c.restore();
  }
  destroy(): void { this.abort.abort(); this.observer.disconnect(); this.skipAnimations(); cancelAnimationFrame(this.frame); this.images.clear(); }
}
