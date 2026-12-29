/**
 * Dependency-free, projected 3D schematic of an aortic network.
 *
 * Geometry is procedural and is NOT patient anatomy. Colour modes illustrate
 * branch-level trends; they do not contain CFD, wall velocity or wall shear.
 * All mesh projection and lighting are performed on a Canvas 2D context.
 */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, s) => a.map(v => v * s);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => mul(a, 1 / Math.max(1e-8, Math.hypot(...a)));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function samplePath(points, t) {
  const f = clamp(t, 0, 1) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(f));
  const u = f - i;
  const p0 = points[Math.max(0, i - 1)];
  const p1 = points[i];
  const p2 = points[i + 1];
  const p3 = points[Math.min(points.length - 1, i + 2)];
  return p1.map((v, j) => 0.5 * (
    2 * v + (-p0[j] + p2[j]) * u
    + (2 * p0[j] - 5 * v + 4 * p2[j] - p3[j]) * u * u
    + (-p0[j] + 3 * v - 3 * p2[j] + p3[j]) * u * u * u
  ));
}

function frameAt(points, t) {
  const p = samplePath(points, t);
  const tangent = norm(sub(samplePath(points, Math.min(1, t + 0.002)), samplePath(points, Math.max(0, t - 0.002))));
  const n = norm(cross(tangent, Math.abs(tangent[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1]));
  return { p, tangent, n, b: norm(cross(tangent, n)) };
}

function makeVessels() {
  return [
    {
      id: 'aorta', radius: [0.18, 0.12], fraction: 1, distal: 0, steps: 74,
      points: [[-0.82, -0.16, 0.26], [-0.9, 0.43, 0.19], [-0.79, 1.03, 0.07], [-0.4, 1.3, -0.06], [0.14, 1.25, -0.17], [0.49, 0.86, -0.23], [0.55, 0.21, -0.17], [0.52, -0.52, -0.07], [0.42, -1.28, 0.08]]
    },
    {
      id: 'brachiocephalic', radius: [0.096, 0.066], fraction: 0.16, distal: 0.27, steps: 25,
      points: [[-0.59, 1.22, -0.02], [-0.72, 1.53, -0.02], [-1.05, 1.77, 0.06], [-1.31, 1.94, 0.13]]
    },
    {
      id: 'carotid', radius: [0.072, 0.048], fraction: 0.1, distal: 0.34, steps: 22,
      points: [[-0.22, 1.32, -0.1], [-0.22, 1.58, -0.09], [-0.32, 1.88, -0.01], [-0.39, 2.07, 0.03]]
    },
    {
      id: 'subclavian', radius: [0.082, 0.055], fraction: 0.13, distal: 0.39, steps: 24,
      points: [[0.11, 1.24, -0.17], [0.24, 1.54, -0.26], [0.57, 1.71, -0.31], [0.88, 1.81, -0.26]]
    },
    {
      id: 'iliac-left', radius: [0.098, 0.067], fraction: 0.3, distal: 0.8, steps: 23,
      points: [[0.42, -1.27, 0.08], [0.15, -1.57, 0.12], [-0.13, -1.87, 0.18], [-0.28, -2.1, 0.22]]
    },
    {
      id: 'iliac-right', radius: [0.098, 0.067], fraction: 0.31, distal: 0.8, steps: 23,
      points: [[0.42, -1.27, 0.08], [0.69, -1.59, -0.02], [0.97, -1.9, -0.07], [1.12, -2.13, -0.1]]
    }
  ];
}

function buildMesh(vessels) {
  const vertices = [];
  const faces = [];
  vessels.forEach((vessel, vi) => {
    const sides = vi === 0 ? 18 : 12;
    const start = vertices.length;
    for (let j = 0; j <= vessel.steps; j++) {
      const t = j / vessel.steps;
      const f = frameAt(vessel.points, t);
      const radius = vessel.radius[0] + (vessel.radius[1] - vessel.radius[0]) * t;
      for (let k = 0; k < sides; k++) {
        const a = k / sides * TAU;
        const normal = add(mul(f.n, Math.cos(a)), mul(f.b, Math.sin(a)));
        vertices.push({ position: add(f.p, mul(normal, radius)), normal, t, vi, radius });
      }
    }
    for (let j = 0; j < vessel.steps; j++) {
      for (let k = 0; k < sides; k++) {
        const a = start + j * sides + k;
        const b = start + j * sides + (k + 1) % sides;
        const c = b + sides;
        const d = a + sides;
        faces.push([a, b, d], [b, c, d]);
      }
    }
    // Cap the illustrative tubes so that rotations do not reveal hollow meshes.
    for (const end of [0, 1]) {
      const t = end;
      const f = frameAt(vessel.points, t);
      const center = vertices.length;
      vertices.push({ position: f.p, normal: mul(f.tangent, end ? 1 : -1), t, vi, radius: vessel.radius[end] });
      const ring = start + end * vessel.steps * sides;
      for (let k = 0; k < sides; k++) faces.push([center, ring + k, ring + (k + 1) % sides]);
    }
  });
  return { vertices, faces };
}

export class VascularView {
  constructor(canvas, { compact = false, mode = 'velocity', flow = 5 } = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') throw new TypeError('VascularView needs a canvas element.');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    if (!this.ctx) throw new Error('Canvas 2D is unavailable.');
    this.compact = compact;
    this.mode = ['velocity', 'pressure', 'geometry'].includes(mode) ? mode : 'velocity';
    this.flow = Number.isFinite(Number(flow)) ? clamp(Number(flow), 0, 30) : 5;
    this.rotation = { x: -0.06, y: -0.34 };
    this.zoom = 1;
    this.disposed = false;
    this.visible = true;
    this.drag = null;
    this.clock = 0;
    this.lastTime = null;
    this.frameId = 0;
    this.vessels = makeVessels();
    this.mesh = buildMesh(this.vessels);
    this.buffer = document.createElement('canvas');
    this.bufferCtx = this.buffer.getContext('2d');
    this.listeners = [];
    this.motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.reduceMotion = this.motionQuery?.matches ?? false;
    this.original = { touchAction: canvas.style.touchAction, cursor: canvas.style.cursor, tabindex: canvas.getAttribute('tabindex'), aria: canvas.getAttribute('aria-label') };
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = 0;
    if (!canvas.hasAttribute('aria-label')) canvas.setAttribute('aria-label', 'Schematic aortic network. Drag or use arrow keys to rotate; scroll or use plus and minus to zoom. Home resets the view.');
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    if (typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver(entries => {
        this.visible = entries[0]?.isIntersecting ?? true;
        this.schedule();
      });
      this.intersectionObserver.observe(canvas);
    }
    this.resize();
  }

  listen(target, type, fn, options) {
    target.addEventListener(type, fn, options);
    this.listeners.push(() => target.removeEventListener(type, fn, options));
  }

  bindEvents() {
    const c = this.canvas;
    this.listen(c, 'pointerdown', e => {
      if (e.button !== 0) return;
      this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      c.setPointerCapture?.(e.pointerId);
      c.style.cursor = 'grabbing';
      c.focus({ preventScroll: true });
    });
    this.listen(c, 'pointermove', e => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      this.rotation.y += (e.clientX - this.drag.x) * 0.008;
      this.rotation.x = clamp(this.rotation.x + (e.clientY - this.drag.y) * 0.007, -1.2, 1.2);
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      this.renderBase();
      this.draw();
    });
    const release = e => {
      if (!this.drag || (e.pointerId !== undefined && e.pointerId !== this.drag.id)) return;
      const pointerId = this.drag.id;
      this.drag = null;
      if (c.hasPointerCapture?.(pointerId)) c.releasePointerCapture(pointerId);
      c.style.cursor = 'grab';
    };
    this.listen(c, 'pointerup', release);
    this.listen(c, 'pointercancel', release);
    this.listen(c, 'lostpointercapture', release);
    this.listen(c, 'wheel', e => {
      e.preventDefault();
      this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.001), 0.65, 2.5);
      this.renderBase();
      this.draw();
    }, { passive: false });
    this.listen(c, 'dblclick', () => this.reset());
    this.listen(c, 'keydown', e => {
      let used = true;
      if (e.key === 'ArrowLeft') this.rotation.y -= 0.12;
      else if (e.key === 'ArrowRight') this.rotation.y += 0.12;
      else if (e.key === 'ArrowUp') this.rotation.x = clamp(this.rotation.x - 0.1, -1.2, 1.2);
      else if (e.key === 'ArrowDown') this.rotation.x = clamp(this.rotation.x + 0.1, -1.2, 1.2);
      else if (e.key === '+' || e.key === '=') this.zoom = clamp(this.zoom * 1.12, 0.65, 2.5);
      else if (e.key === '-') this.zoom = clamp(this.zoom / 1.12, 0.65, 2.5);
      else if (e.key === 'Home') { this.reset(); e.preventDefault(); return; }
      else used = false;
      if (used) { e.preventDefault(); this.renderBase(); this.draw(); }
    });
    if (this.motionQuery?.addEventListener) this.listen(this.motionQuery, 'change', e => {
      this.reduceMotion = e.matches;
      this.draw();
      this.schedule();
    });
    this.listen(document, 'visibilitychange', () => this.schedule());
  }

  rotate(p) {
    const sy = Math.sin(this.rotation.y), cy = Math.cos(this.rotation.y);
    const sx = Math.sin(this.rotation.x), cx = Math.cos(this.rotation.x);
    const x = p[0] * cy + p[2] * sy;
    const z = -p[0] * sy + p[2] * cy;
    return [x, p[1] * cx - z * sx, p[1] * sx + z * cx];
  }

  project(p) {
    const r = this.rotate(p);
    const perspective = 8 / (8 - r[2]);
    const s = this.scale * perspective;
    return [this.width / 2 + (r[0] - 0.02) * s, this.height * 0.49 - r[1] * s, r[2], perspective];
  }

  resize() {
    if (this.disposed) return;
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width || this.canvas.clientWidth || (this.compact ? 340 : 650));
    this.height = Math.max(1, rect.height || this.canvas.clientHeight || (this.compact ? 170 : 400));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const canvas of [this.canvas, this.buffer]) {
      canvas.width = Math.round(this.width * this.dpr);
      canvas.height = Math.round(this.height * this.dpr);
    }
    this.renderBase();
    this.draw();
    this.schedule();
  }

  color(vertex, lighting) {
    const vessel = this.vessels[vertex.vi];
    let palette, value;
    if (this.mode === 'pressure') {
      value = clamp(1 - (vertex.vi === 0 ? vertex.t : vessel.distal + vertex.t * 0.2), 0, 1);
      palette = [[79, 145, 190], [48, 180, 178], [84, 207, 182]];
    } else if (this.mode === 'geometry') {
      value = 0.5;
      palette = [[83, 155, 165], [111, 185, 190], [142, 206, 206]];
    } else {
      // A branch bulk-flow illustration, not velocity at the vessel wall.
      value = clamp((0.16 / vertex.radius) ** 2 * vessel.fraction * this.flow / 10, 0, 1);
      palette = [[26, 130, 154], [36, 182, 179], [110, 218, 190]];
    }
    const base = value < 0.5 ? mix(palette[0], palette[1], value * 2) : mix(palette[1], palette[2], (value - 0.5) * 2);
    const rgb = base.map(v => Math.round(clamp(v * lighting + Math.max(0, lighting - 0.95) * 48, 0, 255)));
    return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  }

  renderBase() {
    if (this.disposed || !this.width) return;
    const c = this.bufferCtx, w = this.width, h = this.height;
    this.scale = Math.min(w / 3.8, h / (this.compact ? 4.7 : 4.65)) * this.zoom;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const background = c.createRadialGradient(w * 0.51, h * 0.42, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
    background.addColorStop(0, '#edf8f7');
    background.addColorStop(0.68, '#f6fafb');
    background.addColorStop(1, '#f9fbfc');
    c.fillStyle = background;
    c.fillRect(0, 0, w, h);
    const grid = this.compact ? 28 : 36;
    c.fillStyle = 'rgba(85,139,151,0.13)';
    for (let x = grid / 2; x < w; x += grid) for (let y = grid / 2; y < h; y += grid) {
      c.beginPath(); c.arc(x, y, 0.65, 0, TAU); c.fill();
    }
    c.save();
    c.translate(w / 2, h * 0.91);
    c.scale(1, 0.12);
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, h * 0.31);
    glow.addColorStop(0, 'rgba(51,134,145,0.11)');
    glow.addColorStop(1, 'rgba(51,134,145,0)');
    c.fillStyle = glow; c.beginPath(); c.arc(0, 0, h * 0.31, 0, TAU); c.fill(); c.restore();

    const light = norm([-0.5, 0.8, 1.5]);
    const verts = this.mesh.vertices.map(v => {
      const p = this.project(v.position);
      const n = this.rotate(v.normal);
      const diffuse = Math.max(0, dot(n, light));
      const specular = Math.max(0, dot(n, norm([-0.25, 0.4, 2]))) ** 15;
      return { p, color: this.color(v, 0.65 + diffuse * 0.43 + specular * 0.22) };
    });
    const faces = this.mesh.faces.map(indices => ({ indices, z: indices.reduce((sum, i) => sum + verts[i].p[2], 0) / 3 }));
    faces.sort((a, b) => a.z - b.z);
    c.lineJoin = 'round';
    c.lineWidth = 0.55;
    for (const face of faces) {
      const a = verts[face.indices[0]], b = verts[face.indices[1]], d = verts[face.indices[2]];
      c.beginPath(); c.moveTo(a.p[0], a.p[1]); c.lineTo(b.p[0], b.p[1]); c.lineTo(d.p[0], d.p[1]); c.closePath();
      c.fillStyle = b.color; c.strokeStyle = b.color;
      c.fill(); c.stroke();
    }
  }

  draw() {
    if (this.disposed || !this.width) return;
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.buffer, 0, 0);
    if (this.mode === 'geometry' || this.reduceMotion || this.flow === 0) return;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (let vi = 0; vi < this.vessels.length; vi++) {
      const vessel = this.vessels[vi];
      const count = vi === 0 ? (this.compact ? 9 : 15) : (this.compact ? 2 : 4);
      for (let i = 0; i < count; i++) {
        const t = (i / count + this.clock * (vi === 0 ? 0.095 : 0.17) + vi * 0.137) % 1;
        const f = frameAt(vessel.points, t);
        const radius = vessel.radius[0] + (vessel.radius[1] - vessel.radius[0]) * t;
        const offset = Math.sin(i * 2.399 + vi) * radius * 0.36;
        const p = this.project(add(f.p, mul(f.n, offset)));
        const size = (this.compact ? 1.2 : 1.65) * p[3];
        c.beginPath(); c.arc(p[0], p[1], size * 2.8, 0, TAU);
        c.fillStyle = 'rgba(224,255,250,0.12)'; c.fill();
        c.beginPath(); c.arc(p[0], p[1], size, 0, TAU);
        c.fillStyle = 'rgba(234,255,251,0.82)'; c.fill();
      }
    }
  }

  schedule() {
    if (this.disposed) return;
    const animate = !this.reduceMotion && this.visible && !document.hidden && this.mode !== 'geometry' && this.flow > 0;
    if (!animate) {
      if (this.frameId) cancelAnimationFrame(this.frameId);
      this.frameId = 0;
      this.lastTime = null;
      return;
    }
    if (this.frameId) return;
    this.frameId = requestAnimationFrame(time => {
      this.frameId = 0;
      if (this.disposed) return;
      const dt = this.lastTime === null ? 0 : Math.min((time - this.lastTime) / 1000, 0.08);
      this.lastTime = time;
      this.clock += dt * clamp(this.flow / 5, 0.1, 3);
      this.draw();
      this.schedule();
    });
  }

  setMode(mode) {
    if (!['velocity', 'pressure', 'geometry'].includes(mode)) throw new RangeError('Mode must be velocity, pressure or geometry.');
    this.mode = mode;
    this.renderBase();
    this.draw();
    this.schedule();
  }

  setFlow(flow) {
    const value = Number(flow);
    if (!Number.isFinite(value)) throw new TypeError('Flow must be a finite number.');
    const next = clamp(value, 0, 30);
    if (next === this.flow) return;
    this.flow = next;
    this.renderBase();
    this.draw();
    this.schedule();
  }

  reset() {
    this.rotation = { x: -0.06, y: -0.34 };
    this.zoom = 1;
    this.renderBase();
    this.draw();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.frameId) cancelAnimationFrame(this.frameId);
    this.resizeObserver?.disconnect();
    this.intersectionObserver?.disconnect();
    this.listeners.forEach(remove => remove());
    this.listeners = [];
    this.canvas.style.touchAction = this.original.touchAction;
    this.canvas.style.cursor = this.original.cursor;
    if (this.original.tabindex === null) this.canvas.removeAttribute('tabindex');
    else this.canvas.setAttribute('tabindex', this.original.tabindex);
    if (this.original.aria === null) this.canvas.removeAttribute('aria-label');
    else this.canvas.setAttribute('aria-label', this.original.aria);
    this.buffer.width = 1;
    this.buffer.height = 1;
  }
}

export default VascularView;
