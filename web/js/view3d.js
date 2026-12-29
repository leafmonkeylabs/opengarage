// The 3D viewer: scene, camera, picking, x-ray mode, status highlights, pins and the "point at a
// part" callout. It knows nothing about any kind of vehicle. car3d.js and moto3d.js hand it a kit:
//
//   noun      'car' or 'motorcycle', for messages
//   parts     every part that has a shape: { id: { system, internal } }
//   size      { length, width, height, middle }  metres; middle = x halfway between nose and tail
//   presets   camera views: { name: { pos, target, mode, below } }
//   spares    ids left out completely when the pack does not have them (others become plain trim)
//   xrayOnly  ids hidden in the normal view         fading   RegExp of parts that fade with the skin
//   aim       optional (part, centre) => direction to look from, or null
//   context   extra fields for the builders         build    async (ctx) => void
//   fit       optional (THREE, object) => object, applied to everything not already at its real size
//   grounded  RegExp of parts that stay put when the body is lowered: wheels and brakes
//   place     sizes and points mods3d.js needs to put modifications in the right spot
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createMods } from './mods3d.js';

const STATUS = { ok: '#3ecf8e', advisory: '#f5c542', attention: '#ff8a3d', critical: '#ff4d4f' };
const FLAGGED = new Set(['advisory', 'attention', 'critical']);
const ACCENT = '#4da3ff';
const XRAY_EDGE = 0x7fb8ff;
const CSS = `
.c3d-root { position: absolute; inset: 0; overflow: hidden; touch-action: none; font: 13px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif; }
.c3d-root canvas { display: block; width: 100%; height: 100%; outline: none; }
.c3d-layer { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.c3d-pin { position: absolute; width: 22px; height: 22px; margin: -11px 0 0 -11px; padding: 0; border: 0; background: none; pointer-events: auto; cursor: pointer; }
.c3d-pin::before { content: ""; position: absolute; inset: 5px; border-radius: 50%; background: var(--c); box-shadow: 0 0 0 2px #0b0d10, 0 0 10px var(--c); }
.c3d-pin::after { content: ""; position: absolute; inset: 0; border-radius: 50%; border: 1.5px solid var(--c); opacity: .7; }
.c3d-pin[data-status="attention"]::after, .c3d-pin[data-status="critical"]::after { animation: c3d-pulse 1.6s ease-out infinite; }
.c3d-pin.c3d-occluded { opacity: .45; }
.c3d-pin.c3d-occluded::after { animation: none; }
.c3d-pin:focus-visible { outline: 2px solid ${ACCENT}; border-radius: 50%; }
.c3d-tip { position: absolute; padding: 4px 9px; border-radius: 7px; background: #0d1014; border: 1px solid #2f3743; color: #e6e9ee; white-space: nowrap; transform: translate(14px, 14px); box-shadow: 0 6px 20px rgba(0,0,0,.5); }
.c3d-beacon { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: ${ACCENT}; box-shadow: 0 0 0 2px #0b0d10; }
.c3d-beacon::after { content: ""; position: absolute; inset: -4px; border-radius: 50%; border: 2px solid ${ACCENT}; animation: c3d-pulse 1.4s ease-out infinite; }
.c3d-callout { position: absolute; max-width: 280px; padding: 9px 12px; border-radius: 10px; background: rgba(13,16,20,.94); border: 1px solid ${ACCENT}; color: #e6e9ee; box-shadow: 0 10px 34px rgba(0,0,0,.55); }
.c3d-callout strong { display: block; font-size: 13.5px; }
.c3d-callout span { display: block; color: #c3c9d2; margin-top: 2px; }
.c3d-leader { position: absolute; inset: 0; width: 100%; height: 100%; }
.c3d-leader line { stroke: ${ACCENT}; stroke-width: 1.5; }
.c3d-status { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); color: #8b94a3; text-align: center; }
@keyframes c3d-pulse { from { transform: scale(.6); opacity: .9; } to { transform: scale(2.1); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .c3d-pin::after, .c3d-beacon::after { animation: none; } }
`;

function injectCss() {
  if (document.getElementById('c3d-css')) return;
  const style = document.createElement('style');
  style.id = 'c3d-css';
  style.textContent = CSS;
  document.head.append(style);
}

const el = (tag, cls, parent) => { const n = document.createElement(tag); if (cls) n.className = cls; if (parent) parent.append(n); return n; };
const matsOf = (mesh) => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function radialTexture(stops, size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, colour] of stops) grad.addColorStop(at, colour);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// A photo-studio to reflect in the paint: a dark room with long softboxes, so
// highlights run along the bodywork the way they do in a showroom.
function studioScene() {
  const studio = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(44, 22, 44), new THREE.MeshBasicMaterial({ color: 0x1b1f26, side: THREE.BackSide }));
  room.position.y = 10;
  studio.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(44, 44), new THREE.MeshBasicMaterial({ color: 0x15181d }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.9;
  studio.add(floor);
  const panel = (w, h, pos, look, strength, tint = 0xffffff) => {
    const mat = new THREE.MeshBasicMaterial({ color: tint, side: THREE.DoubleSide });
    mat.color.multiplyScalar(strength);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(...pos);
    mesh.lookAt(...look);
    studio.add(mesh);
  };
  panel(15, 5.5, [0, 9.5, 0], [0, 0, 0], 7);                    // main overhead softbox, along the car
  panel(18, 1.1, [0, 8.5, 4.6], [0, 0.8, 0], 9);                // overhead strips either side: long shoulder highlights
  panel(18, 1.1, [0, 8.5, -4.6], [0, 0.8, 0], 9);
  panel(17, 1.6, [0, 3.0, 11], [0, 0.9, 0], 1.6);               // side walls of light
  panel(17, 1.6, [0, 3.0, -11], [0, 0.9, 0], 1.6);
  panel(7, 2.4, [13, 4.5, 0], [0, 0.9, 0], 2.2, 0xfff4e6);          // front fill, slightly warm
  panel(7, 2.4, [-13, 4.5, 0], [0, 0.9, 0], 1.8, 0xdce8ff);     // rear fill, slightly cool
  return studio;
}

export function createViewer(container, options, kit) {
  injectCss();
  const names = Object.fromEntries((options.parts || []).map((p) => [p.id, p.name]));
  const systems = Object.fromEntries((options.parts || []).map((p) => [p.id, p.system]));
  const KNOWN = kit.parts, PRESETS = kit.presets, SIZE = kit.size;
  const has = (id) => Object.hasOwn(names, id);
  const spares = new Set(kit.spares), xrayOnly = new Set(kit.xrayOnly);
  const unit = SIZE.length / 4.633;          // camera distances were set up on a car this long
  const handlers = { select: new Set(), hover: new Set(), mode: new Set(), ready: new Set() };
  const emit = (event, value) => { for (const fn of handlers[event] || []) fn(value); };

  // ------------------------------------------------------------ renderer & scene
  const root = el('div', 'c3d-root', container);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.setClearColor(0x000000, 0);
  root.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', `Interactive 3D model of the ${kit.noun}`);
  const layer = el('div', 'c3d-layer', root);
  const statusEl = el('div', 'c3d-status', layer);
  statusEl.textContent = `Building the ${kit.noun}…`;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = studioScene();
  const envTexture = pmrem.fromScene(studio, 0.025).texture;
  studio.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  scene.environment = envTexture;
  scene.environmentIntensity = 1.0;
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x15171b, 0.18));
  const key = new THREE.DirectionalLight(0xffffff, 0.8);
  key.position.set(4, 7, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 0.45);
  rim.position.set(-6, 4, -5);
  scene.add(rim);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(16, 64), new THREE.MeshBasicMaterial({
    map: radialTexture([[0, 'rgba(38,46,58,0.95)'], [0.35, 'rgba(24,29,37,0.75)'], [1, 'rgba(11,13,16,0)']]),
    transparent: true, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.004;
  ground.renderOrder = -2;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(SIZE.length * 1.34, SIZE.width * 1.7), new THREE.MeshBasicMaterial({
    map: radialTexture([[0, 'rgba(0,0,0,0.72)'], [0.55, 'rgba(0,0,0,0.42)'], [1, 'rgba(0,0,0,0)']]),
    transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(SIZE.middle, -0.002, 0);
  shadow.renderOrder = -1;
  const grid = new THREE.GridHelper(24, 48, 0x2a3340, 0x1b212a);
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  grid.material.depthWrite = false;
  grid.position.y = -0.006;
  for (const o of [ground, shadow, grid]) { o.raycast = () => {}; scene.add(o); }

  const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 200);
  camera.position.set(...PRESETS.three_quarter.pos);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...PRESETS.three_quarter.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.7 * Math.min(1, unit * 1.3);
  controls.maxDistance = 30;
  controls.maxPolarAngle = Math.PI * 0.497;
  controls.zoomSpeed = 0.9;
  controls.update();

  // ------------------------------------------------------------ materials shared with builders
  const materials = {
    paint: new THREE.MeshPhysicalMaterial({ color: options.paint || '#e9ebee', metalness: 0.28, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.035 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0c1218, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.6, envMapIntensity: 1.3 }),
  };
  const paintColor = new THREE.Color(options.paint || '#e9ebee');
  const paintMats = [];
  let ownPaint = options.paint || '#e9ebee', triedPaint = null;      // the vehicle's own colour, and one being tried on
  function repaint() {
    paintColor.set(triedPaint || ownPaint);
    materials.paint.color.copy(paintColor);
    for (const mat of paintMats) if (mat.userData.c3d.role === 'paint') mat.color.copy(paintColor);
    for (const rec of parts.values()) rec.key = '';
    dirty = true;
  }

  // ------------------------------------------------------------ registry
  const car = new THREE.Group(), body = new THREE.Group();      // `body` is everything that moves when it is lowered
  car.add(body);
  scene.add(car);
  const parts = new Map();   // id -> part record
  const trims = [];
  let mode = options.mode === 'xray' ? 'xray' : 'exterior';
  let selected = null, hovered = null, focus = null, isReady = false;
  const hiddenSystems = new Set();
  const states = {};
  let plain = false;           // true while modifications are being tried: no status colours or pins
  let warnings = true;         // the owner can switch the status colours and pins off

  function adopt(obj, partId, shell) {
    obj.traverse((m) => {
      if (!m.isMesh && !m.isLine && !m.isPoints) return;
      const src = matsOf(m);
      const roles = src.map((mat) => (mat === materials.paint ? 'paint' : mat === materials.glass ? 'glass' : 'other'));
      const clones = src.map((mat) => mat.clone());
      clones.forEach((mat, i) => {
        if (roles[i] === 'paint') paintMats.push(mat);
        mat.userData.c3d = {
          role: roles[i], opacity: mat.opacity, transparent: mat.transparent, depthWrite: mat.depthWrite,
          emissive: mat.emissive ? mat.emissive.clone() : null, emissiveIntensity: mat.emissiveIntensity ?? 1,
          color: mat.color ? mat.color.clone() : null,
        };
      });
      m.material = Array.isArray(m.material) ? clones : clones[0];
      m.userData.c3d = { part: partId, shell: !!shell };
    });
  }

  function discard(obj) { obj.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); }

  function builderContext() {
    const shape = (obj, opts) => (kit.fit && !opts.fitted ? kit.fit(THREE, obj) : obj);
    return {
      THREE, materials, has, ...kit.context,
      part(id, obj, opts = {}) {
        if (!obj || !obj.isObject3D) return;
        const known = KNOWN[id];
        if (!has(id)) {                                       // this vehicle does not have it
          if (!known || known.internal || spares.has(id)) discard(obj); else this.trim(obj, opts);
          return;
        }
        obj = shape(obj, opts);
        const shell = !!opts.shell || kit.fading.test(id);   // lamps fade with the skin so they do not block the view inside
        adopt(obj, id, shell);
        let rec = parts.get(id);
        if (!rec) {
          rec = { id, group: new THREE.Group(), system: systems[id], internal: !!known?.internal, shell: false,
                  center: new THREE.Vector3(), top: new THREE.Vector3(), radius: 0.3, key: '' };
          rec.group.name = id;
          (kit.grounded.test(id) ? car : body).add(rec.group);
          parts.set(id, rec);
        }
        rec.shell = rec.shell || shell;
        rec.group.add(obj);
      },
      trim(obj, opts = {}) {
        if (!obj || !obj.isObject3D) return;
        obj = shape(obj, opts);
        adopt(obj, null, opts.shell);
        body.add(obj);
        trims.push({ obj, shell: !!opts.shell, system: opts.system || (opts.shell ? 'body' : null) });
      },
    };
  }

  function finalize() {
    const box = new THREE.Box3();
    car.updateMatrixWorld(true);
    for (const rec of parts.values()) {
      box.setFromObject(rec.group);
      if (box.isEmpty()) continue;
      box.getCenter(rec.center);
      rec.radius = box.getSize(new THREE.Vector3()).length() / 2;
      rec.top.set(rec.center.x, box.max.y, rec.center.z);
    }
    statusEl.textContent = parts.size ? '' : 'The 3D model could not be built.';
    isReady = true;
    applyMode();
    applyLayers();
    syncPins();
    dirty = true;
    if (selected && parts.has(selected)) { const id = selected; selected = null; api.select(id, { fly: true }); }
    if (pendingFocus) { const f = pendingFocus; pendingFocus = null; api.focus(f.id, f.opts); }
    emit('ready', api.partIds());
  }

  // ------------------------------------------------------------ mode & layers
  function applyMode() {
    const xray = mode === 'xray';
    const each = (obj, shell) => obj.traverse((m) => {
      if (!m.userData.c3d || m.userData.c3dEdge) return;
      if (!shell && !m.userData.c3d.shell) return;
      if (!m.userData.c3d.shell) return;
      for (const mat of matsOf(m)) {
        const base = mat.userData.c3d;
        if (xray) {
          mat.transparent = true;
          mat.depthWrite = false;
          mat.opacity = base.role === 'glass' ? 0.035 : 0.07;
        } else {
          mat.transparent = base.transparent;
          mat.depthWrite = base.depthWrite;
          mat.opacity = base.opacity;
        }
        mat.needsUpdate = true;
      }
      if (m.isMesh) {
        if (xray && !m.userData.c3dEdges && m.geometry && m.geometry.attributes.position) {
          const lines = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 32),
            new THREE.LineBasicMaterial({ color: XRAY_EDGE, transparent: true, opacity: 0.3, depthWrite: false }));
          lines.userData.c3dEdge = true;
          lines.raycast = () => {};
          m.add(lines);
          m.userData.c3dEdges = lines;
        }
        if (m.userData.c3dEdges) m.userData.c3dEdges.visible = xray;
      }
    });
    for (const rec of parts.values()) each(rec.group, rec.shell);
    for (const t of trims) each(t.obj, t.shell);
    shadow.material.opacity = xray ? 0.45 : 1;
    applyLayers();
    for (const rec of parts.values()) rec.key = '';
    dirty = true;
  }

  function applyLayers() {
    for (const rec of parts.values()) rec.group.visible = !hiddenSystems.has(rec.system) && !(mode === 'exterior' && xrayOnly.has(rec.id));
    for (const t of trims) t.obj.visible = !(t.system && hiddenSystems.has(t.system));
    dirty = true;
  }

  // ------------------------------------------------------------ highlights
  const tintColor = new THREE.Color();
  const deepTint = new THREE.Color();
  let dirty = true;

  function tintFor(rec, time) {
    if (rec.id === selected) return { colour: ACCENT, amount: 0.34 };
    const status = plain || !warnings ? null : states[rec.id];
    if (FLAGGED.has(status)) {
      const pulse = status === 'advisory' ? 0 : 0.5 + 0.5 * Math.sin(time * (status === 'critical' ? 5.2 : 3.6));
      const baseAmount = { advisory: 0.3, attention: 0.26, critical: 0.3 }[status];
      return { colour: STATUS[status], amount: baseAmount + pulse * (status === 'critical' ? 0.34 : 0.24), pulsing: status !== 'advisory' };
    }
    if (rec.id === hovered) return { colour: '#9cc9ff', amount: 0.14 };
    return null;
  }

  function setGhost(mat, base, ghost) {
    const opacity = ghost ? base.opacity * 0.2 : base.opacity;
    const transparent = ghost || base.transparent;
    if (mat.opacity === opacity && mat.transparent === transparent) return;
    mat.opacity = opacity;
    mat.transparent = transparent;
    mat.depthWrite = ghost ? false : base.depthWrite;
    mat.needsUpdate = true;
  }

  let trimsGhosted = false;
  function updateHighlights(time) {
    const xray = mode === 'xray';
    // Spotlight: with an internal part selected in x-ray, everything else fades back.
    const spot = xray && !!selected && parts.has(selected) && parts.get(selected).internal;
    if (spot !== trimsGhosted) {
      trimsGhosted = spot;
      for (const t of trims) {
        if (t.shell) continue;
        t.obj.traverse((m) => { if (m.userData.c3d) for (const mat of matsOf(m)) if (mat.userData.c3d) setGhost(mat, mat.userData.c3d, spot); });
      }
    }
    let anyPulse = false;
    for (const rec of parts.values()) {
      const tint = tintFor(rec, time);
      const ghost = spot && rec.id !== selected && !tint;
      if (tint && tint.pulsing) anyPulse = true;
      const key = (tint ? `${tint.colour}|${tint.pulsing ? time.toFixed(2) : tint.amount}` : 'none') + (ghost ? '|g' : '');
      if (key === rec.key) continue;
      rec.key = key;
      if (tint) tintColor.set(tint.colour);
      rec.group.traverse((m) => {
        if (!m.userData.c3d || m.userData.c3dEdge) return;
        for (const mat of matsOf(m)) {
          const base = mat.userData.c3d;
          if (!base) continue;
          if (mat.color && base.color) {
            // Shift the surface colour too: a glow alone does not show on white paint.
            const own = base.role === 'paint' ? paintColor : base.color;
            mat.color.copy(own);
            if (tint) mat.color.lerp(base.role === 'paint' ? deepTint.copy(tintColor).multiplyScalar(0.72) : tintColor, Math.min(0.95, tint.amount * (base.role === 'paint' ? 3.2 : 2.2)));
          }
          if (mat.emissive) {
            if (tint) {
              mat.emissive.copy(tintColor);
              mat.emissiveIntensity = tint.amount * (base.role === 'paint' ? 0.18 : 0.7);
            } else if (base.emissive) {
              mat.emissive.copy(base.emissive);
              mat.emissiveIntensity = base.emissiveIntensity;
            }
          }
          if (m.userData.c3d.shell) {
            if (xray) mat.opacity = tint ? (base.role === 'glass' ? 0.22 : 0.4) : (base.role === 'glass' ? 0.035 : 0.07);
          } else {
            setGhost(mat, base, ghost);
          }
        }
        if (m.userData.c3dEdges) {
          m.userData.c3dEdges.material.color.set(tint ? tint.colour : XRAY_EDGE);
          m.userData.c3dEdges.material.opacity = tint ? 0.9 : 0.3;
        }
      });
    }
    return anyPulse;
  }

  // ------------------------------------------------------------ overlay: pins, tooltip, callout
  const pins = new Map();
  const tip = el('div', 'c3d-tip', layer);
  tip.hidden = true;
  const leader = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  leader.setAttribute('class', 'c3d-leader');
  const leaderLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  leader.append(leaderLine);
  layer.append(leader);
  const beacon = el('div', 'c3d-beacon', layer);
  const callout = el('div', 'c3d-callout', layer);
  leader.style.display = beacon.style.display = callout.style.display = 'none';
  const v = new THREE.Vector3();

  function project(point) {
    v.copy(point).project(camera);
    return { x: (v.x * 0.5 + 0.5) * root.clientWidth, y: (-v.y * 0.5 + 0.5) * root.clientHeight, behind: v.z > 1 || v.z < -1 };
  }

  function syncPins() {
    for (const [id, pin] of pins) {
      if (plain || !warnings || !FLAGGED.has(states[id]) || !parts.has(id)) { pin.remove(); pins.delete(id); }
    }
    for (const [id, status] of Object.entries(states)) {
      if (plain || !warnings || !FLAGGED.has(status) || !parts.has(id)) continue;
      let pin = pins.get(id);
      if (!pin) {
        pin = el('button', 'c3d-pin', layer);
        pin.type = 'button';
        pin.addEventListener('click', (e) => { e.stopPropagation(); userSelect(id, true); });
        pins.set(id, pin);
      }
      pin.dataset.status = status;
      pin.style.setProperty('--c', STATUS[status]);
      const label = `${names[id] || id}: ${status}`;
      pin.title = label;
      pin.setAttribute('aria-label', label);
    }
  }

  const occluded = new Set();
  let lastOcclusion = 0, occlusionStale = false;
  const occRay = new THREE.Raycaster(), occDir = new THREE.Vector3();
  function checkOcclusion(now) {
    if (!pins.size) return;
    if (now - lastOcclusion < 220) { occlusionStale = true; return; }
    lastOcclusion = now;
    occlusionStale = false;
    occluded.clear();
    if (mode === 'xray') return;
    for (const id of pins.keys()) {
      const rec = parts.get(id);
      if (!rec || !rec.group.visible) continue;
      occDir.copy(rec.center).sub(camera.position);
      const dist = occDir.length();
      occRay.set(camera.position, occDir.normalize());
      occRay.far = dist;
      const hit = occRay.intersectObject(car, true).find((h) => h.object.userData.c3d && shown(h.object));
      if (hit && hit.object.userData.c3d.part !== id && hit.distance < dist - rec.radius * 0.6) occluded.add(id);
    }
  }

  function placeOverlay() {
    checkOcclusion(performance.now());
    const top = new THREE.Vector3();
    for (const [id, pin] of pins) {
      const rec = parts.get(id);
      const visible = rec && rec.group.visible;
      if (!visible) { pin.style.display = 'none'; continue; }
      top.copy(rec.top); top.y += 0.07;
      const p = project(top);
      pin.style.display = p.behind ? 'none' : '';
      pin.classList.toggle('c3d-occluded', occluded.has(id));
      pin.style.left = p.x + 'px';
      pin.style.top = p.y + 'px';
    }
    if (focus && parts.has(focus.id)) {
      const rec = parts.get(focus.id);
      const p = project(rec.center);
      const show = !p.behind;
      leader.style.display = beacon.style.display = callout.style.display = show ? '' : 'none';
      if (show) {
        const W = root.clientWidth, H = root.clientHeight;
        const cw = callout.offsetWidth, ch = callout.offsetHeight;
        const right = p.x < W / 2;
        let cx = right ? p.x + 70 : p.x - 70 - cw;
        let cy = p.y - 90 - ch / 2;
        cx = Math.max(10, Math.min(W - cw - 10, cx));
        cy = Math.max(64, Math.min(H - ch - 150, cy));
        beacon.style.left = p.x + 'px';
        beacon.style.top = p.y + 'px';
        callout.style.left = cx + 'px';
        callout.style.top = cy + 'px';
        const ax = Math.max(cx, Math.min(cx + cw, p.x)), ay = cy + ch < p.y ? cy + ch : cy > p.y ? cy : p.y;
        leaderLine.setAttribute('x1', p.x); leaderLine.setAttribute('y1', p.y);
        leaderLine.setAttribute('x2', ax); leaderLine.setAttribute('y2', ay);
      }
    }
  }

  // ------------------------------------------------------------ camera moves
  let fly = null;
  const sphA = new THREE.Spherical(), sphB = new THREE.Spherical();

  function flyTo(pos, target, ms = 900) {
    const fromOffset = camera.position.clone().sub(controls.target);
    const toTarget = new THREE.Vector3(...(target.toArray ? target.toArray() : target));
    const toOffset = new THREE.Vector3(...(pos.toArray ? pos.toArray() : pos)).sub(toTarget);
    sphA.setFromVector3(fromOffset);
    sphB.setFromVector3(toOffset);
    let dTheta = sphB.theta - sphA.theta;
    if (dTheta > Math.PI) dTheta -= 2 * Math.PI;
    if (dTheta < -Math.PI) dTheta += 2 * Math.PI;
    fly = { start: performance.now(), ms, fromTarget: controls.target.clone(), toTarget,
            r0: sphA.radius, r1: sphB.radius, p0: sphA.phi, p1: sphB.phi, t0: sphA.theta, dTheta };
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) fly.ms = 1;
  }

  function stepFly(now) {
    if (!fly) return false;
    const t = Math.min(1, (now - fly.start) / fly.ms), k = ease(t);
    controls.target.lerpVectors(fly.fromTarget, fly.toTarget, k);
    sphA.set(fly.r0 + (fly.r1 - fly.r0) * k, fly.p0 + (fly.p1 - fly.p0) * k, fly.t0 + fly.dTheta * k);
    camera.position.setFromSpherical(sphA).add(controls.target);
    camera.lookAt(controls.target);
    if (t >= 1) fly = null;
    return true;
  }

  function viewFor(rec) {
    const c = rec.center;
    const side = Math.abs(c.z) > 0.066 * SIZE.width ? Math.sign(c.z) : (camera.position.z >= 0 ? 1 : -1);
    const fore = c.x > 0.9 * unit ? 0.8 : c.x < -0.9 * unit ? -0.8 : (camera.position.x >= c.x ? 0.35 : -0.35);
    const special = kit.aim ? kit.aim(rec, c, fore, side) : null;
    const dir = new THREE.Vector3(...(special ? special.dir : [fore, c.y > 0.77 * SIZE.height ? 0.75 : 0.5, side * 0.9]));
    const below = !!special?.below;
    const aspect = root.clientWidth / Math.max(1, root.clientHeight);
    const dist = Math.max(2.9 * unit, Math.min(6.5 * unit, rec.radius * 2.6 + 2.3 * unit)) * (aspect < 0.8 ? 1.15 : 1);
    return { pos: c.clone().addScaledVector(dir.normalize(), dist), target: c.clone(), below };
  }

  // ------------------------------------------------------------ picking
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const shown = (obj) => { for (let o = obj; o; o = o.parent) if (!o.visible) return false; return true; };

  function pick(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    const hits = ray.intersectObject(car, true).filter((hit) => hit.object.userData.c3d && shown(hit.object));
    if (!hits.length) return null;
    if (mode === 'xray') {
      const inner = hits.find((hit) => hit.object.userData.c3d.part && !hit.object.userData.c3d.shell);
      if (inner) return inner.object.userData.c3d.part;
    } else if (!hits[0].object.userData.c3d.part) {
      return null;   // opaque trim is in the way
    }
    const first = hits.find((hit) => hit.object.userData.c3d.part);
    return first ? first.object.userData.c3d.part : null;
  }

  function userSelect(id, flyTo_ = false) {
    api.select(id, { fly: flyTo_ });
    emit('select', id);
  }

  let down = null, hoverQueued = null;
  const dom = renderer.domElement;
  const onDown = (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; fly = null; userMoved = true; };
  const onUp = (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < 600;
    down = null;
    if (moved > 5 || !quick || e.button > 0) return;
    userSelect(pick(e.clientX, e.clientY));
  };
  const onMove = (e) => {
    if (e.pointerType === 'touch' || down) { setHover(null); return; }
    hoverQueued = { x: e.clientX, y: e.clientY };
  };
  const onLeave = () => { hoverQueued = null; setHover(null); };
  function setHover(id, x, y) {
    if (id !== hovered) {
      hovered = id;
      dirty = true;
      dom.style.cursor = id ? 'pointer' : '';
      emit('hover', id);
    }
    tip.hidden = !id;
    if (id) {
      const rect = root.getBoundingClientRect();
      tip.textContent = names[id] || id;
      tip.style.left = Math.min(x - rect.left, rect.width - tip.offsetWidth - 20) + 'px';
      tip.style.top = Math.min(y - rect.top, rect.height - 44) + 'px';
    }
  }
  dom.addEventListener('pointerdown', onDown);
  dom.addEventListener('pointerup', onUp);
  dom.addEventListener('pointermove', onMove);
  dom.addEventListener('pointerleave', onLeave);
  dom.addEventListener('wheel', () => { userMoved = true; fly = null; }, { passive: true });

  // ------------------------------------------------------------ loop
  let covered = 0;                                              // pixels on the left that something lies over
  const freeAspect = () => (root.clientWidth - (root.clientWidth > 700 ? covered : 0)) / Math.max(1, root.clientHeight);
  let frame = 0, disposed = false, needsRender = true, userMoved = false, lastPreset = 'three_quarter';
  controls.addEventListener('change', () => { needsRender = true; });

  function resize() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (covered && w > 700) camera.setViewOffset(w, h, -covered / 2, 0, w, h); else camera.clearViewOffset();
    camera.fov = w / h < 0.8 ? 46 : 34;   // narrow panes: widen the lens so the vehicle stays a useful size
    camera.updateProjectionMatrix();
    needsRender = true;
    if (!userMoved && !fly) frameNow(lastPreset);
  }
  // Whole-vehicle views sit just far enough back for it to fit the pane.
  function presetView(name) {
    const p = PRESETS[name] || PRESETS.three_quarter;
    const target = new THREE.Vector3(...p.target);
    const offset = new THREE.Vector3(...p.pos).sub(target);
    if (!p.close) {
      const aspect = freeAspect();
      const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const { length: L, width: W, height: H } = SIZE;
      const ends = name === 'front' || name === 'rear', sides = name === 'left' || name === 'right';
      const halfWidth = ends ? 0.635 * W : sides ? 0.561 * L : 0.486 * L;
      // Fit at the nearest face, not at the centre.
      const depth = ends ? 0.518 * L : sides ? 0.5 * W : name === 'top' ? 0.7 * H : 0.324 * L;
      const need = (name === 'top' ? Math.max((0.58 * W) / (tan * aspect), (0.54 * L) / tan) : Math.max(halfWidth / (tan * aspect), (0.7 * H) / tan)) * 1.06 + depth;
      offset.setLength(Math.min(controls.maxDistance - 0.5, Math.max(need, 0.69 * L)));
    }
    return { p, pos: target.clone().add(offset), target };
  }
  function frameNow(name) {
    const view = presetView(name);
    camera.position.copy(view.pos);
    controls.target.copy(view.target);
    controls.update();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(root);
  resize();

  function tick(now) {
    if (disposed) return;
    frame = requestAnimationFrame(tick);
    if (!root.clientWidth || !root.offsetParent) return;
    const flying = stepFly(now);
    if (!flying) controls.update();
    if (hoverQueued && isReady) { const q = hoverQueued; hoverQueued = null; setHover(pick(q.x, q.y), q.x, q.y); }
    const pulsing = updateHighlights(now / 1000);
    if (occlusionStale && now - lastOcclusion >= 220) needsRender = true;
    if (flying || pulsing || dirty || needsRender) {
      renderer.render(scene, camera);
      placeOverlay();
      dirty = false;
      needsRender = false;
    }
  }
  frame = requestAnimationFrame(tick);

  function showCallout(id, note) {
    focus = { id };
    callout.replaceChildren();
    const strong = el('strong', '', callout);
    strong.textContent = names[id] || id;
    if (note) { const span = el('span', '', callout); span.textContent = note; }
    dirty = true;
  }

  // ------------------------------------------------------------ public API
  let pendingFocus = null;
  const api = {
    ready: null,
    on(event, fn) { if (handlers[event]) handlers[event].add(fn); return () => handlers[event].delete(fn); },
    getMode: () => mode,
    setMode(next) {
      next = next === 'xray' ? 'xray' : 'exterior';
      if (next === mode) return;
      mode = next;
      if (isReady) applyMode();
      emit('mode', mode);
    },
    setLayerVisible(system, visible) {
      if (visible) hiddenSystems.delete(system); else hiddenSystems.add(system);
      if (isReady) applyLayers();
    },
    setPartStates(map) {
      for (const key of Object.keys(states)) delete states[key];
      for (const [id, status] of Object.entries(map || {})) if (STATUS[status]) states[id] = status;
      if (isReady) syncPins();
      for (const rec of parts.values()) rec.key = '';
      dirty = true;
    },
    select(id, opts = {}) {
      id = id && (parts.has(id) || !isReady) ? id : null;
      if (focus && (!id || focus.id !== id)) api.clearFocus();
      if (id === selected && !opts.force) return;
      selected = id;
      dirty = true;
      if (!id || !isReady) return;
      const rec = parts.get(id);
      if (rec.internal && mode === 'exterior') api.setMode('xray');
      if (hiddenSystems.has(rec.system)) { hiddenSystems.delete(rec.system); applyLayers(); }
      if (opts.fly !== false) {
        userMoved = true;
        const view = viewFor(rec);
        controls.maxPolarAngle = view.below ? Math.PI * 0.985 : Math.PI * 0.497;
        flyTo(view.pos, view.target);
        if (opts.mark !== false) showCallout(id, opts.note);
      }
    },
    focus(id, opts = {}) {
      if (!isReady) { pendingFocus = { id, opts }; selected = id; return; }
      if (!parts.has(id)) return;
      api.select(id, { fly: true, force: true, note: opts.note || '' });
    },
    clearFocus() {
      focus = null;
      leader.style.display = beacon.style.display = callout.style.display = 'none';
      dirty = true;
    },
    setPaint(hex) { ownPaint = hex; repaint(); },
    /** Show these modifications ([{ slot, name, look, colour }]) and nothing else. Resolves to the ones that could not be shown. */
    async setMods(items) {
      await api.ready;
      if (disposed) return null;
      const failed = await mods.apply(items);
      if (failed && !disposed) applyMode();
      return failed;
    },
    /** Something covers this much of the left side: centre the view in what is left. */
    setCovered(pixels) { if (pixels !== covered) { covered = pixels; resize(); } },
    /** No status colours or pins: the vehicle as it would really look. */
    setPlain(on) {
      plain = !!on;
      if (isReady) syncPins();
      for (const rec of parts.values()) rec.key = '';
      dirty = true;
    },
    /** Show or hide the status colours and pins. */
    setWarnings(on) {
      if (warnings === !!on) return;
      warnings = !!on;
      if (isReady) syncPins();
      for (const rec of parts.values()) rec.key = '';
      dirty = true;
    },
    /** Look at the first of these parts the vehicle has, from a direction. `room` steps back. False when it has none. */
    lookAt(ids, dir, room = 1, ms = 900) {
      const rec = ids.map((id) => parts.get(id)).find(Boolean);
      if (!rec) return false;
      const d = new THREE.Vector3(...dir).normalize(), aspect = freeAspect();
      const dist = (rec.radius * 2.2 + 1.5 * unit) * room * Math.max(1, 1.25 / aspect);
      userMoved = true;
      controls.maxPolarAngle = d.y < 0 ? Math.PI * 0.985 : Math.PI * 0.497;
      flyTo(rec.center.clone().addScaledVector(d, dist), rec.center, ms);
      return true;
    },
    /** The view as a picture, on a plain background. */
    picture() {
      renderer.setClearColor(0x141920, 1);
      renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/jpeg', 0.92);
      renderer.setClearColor(0x000000, 0);
      dirty = true;
      return url;
    },
    preset(name) {
      const view = presetView(name);
      if (view.p.mode) api.setMode(view.p.mode);
      controls.maxPolarAngle = view.p.below ? Math.PI * 0.985 : Math.PI * 0.497;
      lastPreset = PRESETS[name] ? name : 'three_quarter';
      userMoved = false;
      flyTo(view.pos, view.target, 1000);
    },
    // Put the camera at an exact spot (metres).
    lookFrom(pos, target = [0, 0.6, 0], ms = 0) {
      userMoved = true;
      controls.maxPolarAngle = Math.PI * 0.985;
      if (ms) { flyTo(pos, target, ms); return; }
      fly = null;
      camera.position.set(...pos); controls.target.set(...target); controls.update(); needsRender = true;
    },
    partIds: () => [...parts.keys()],
    resize,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerleave', onLeave);
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) for (const mat of matsOf(o)) { if (mat.map) mat.map.dispose(); mat.dispose(); }
      });
      envTexture.dispose();
      pmrem.dispose();
      renderer.dispose();
      root.remove();
    },
  };

  const mods = createMods({ THREE, car, body, parts, trims, materials, paintMats, adopt, place: kit.place, paint(hex) { triedPaint = hex; repaint(); } });

  // ------------------------------------------------------------ build the geometry
  api.ready = (async () => {
    try {
      await kit.build(builderContext());
    } catch (err) {
      console.warn('[view3d] part of the model did not build:', err);
    }
    if (disposed) return api;
    finalize();
    return api;
  })();

  return api;
}
