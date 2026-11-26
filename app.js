import * as THREE from './three.module.min.js';
import { OrbitControls } from './OrbitControls.js';
import { ORIGIN, PLACES, TIMELINE, REGION, SYR_SCHEMA, QUIZ, TOURIST, TOURIST_CATS, PEOPLE, DISTRICTS, CITY_STATS } from './data.js';

const $ = s => document.querySelector(s);
const KX = Math.cos(ORIGIN.lat * Math.PI / 180) * 111320, KZ = 110540;
const toXZ = (lat, lon) => [(lon - ORIGIN.lon) * KX, -(lat - ORIGIN.lat) * KZ];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- renderer / scene ----------
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const DAY = { sky: new THREE.Color('#f3c98b'), top: new THREE.Color('#5fa8c9'), fog: new THREE.Color('#e9c993'), sun: 2.6, hemi: 1.1, exp: 1.0 };
const NIGHT = { sky: new THREE.Color('#25305e'), top: new THREE.Color('#060a1a'), fog: new THREE.Color('#161c38'), sun: 0.06, hemi: 0.16, exp: 1.15 };
scene.fog = new THREE.Fog(DAY.fog.clone(), 5000, 24000);

const camera = new THREE.PerspectiveCamera(48, 1, 5, 60000);
camera.position.set(5200, 4200, 7200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.46; controls.minDistance = 120; controls.maxDistance = 16000;
controls.target.set(0, 0, 0);

// Sky dome (gradient shader)
const skyU = { cTop: { value: DAY.top.clone() }, cBot: { value: DAY.sky.clone() } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(40000, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
  vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'uniform vec3 cTop,cBot;varying vec3 vP;void main(){float h=clamp(vP.y*2.2,0.,1.);gl_FragColor=vec4(mix(cBot,cTop,pow(h,.7)),1.);}'
}));
scene.add(sky);

const hemi = new THREE.HemisphereLight('#fff3dc', '#a07c4e', DAY.hemi); scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffe2b0', DAY.sun); sun.position.set(-3000, 4000, 2000); scene.add(sun);

// ---------- ground ----------
function groundTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#b8a67c'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) { const v = Math.random(); g.fillStyle = v < .5 ? 'rgba(160,125,80,.10)' : 'rgba(255,240,205,.10)'; g.fillRect(Math.random() * 512, Math.random() * 512, 2 + v * 3, 2 + v * 3); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(60, 60); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), new THREE.MeshLambertMaterial({ map: groundTexture() }));
ground.material.color = new THREE.Color('#ffffff'); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.5; scene.add(ground);

const city = new THREE.Group(); scene.add(city);
const region = new THREE.Group(); region.visible = false; scene.add(region);
const country = new THREE.Group(); country.visible = false; scene.add(country);

// ---------- helpers for geometry ----------
function hash(n) { n = Math.sin(n * 127.1) * 43758.5453; return n - Math.floor(n); }
function ribbon(coords, w, y, out, col) {
  const pts = []; for (let i = 0; i < coords.length; i += 2) pts.push([coords[i], coords[i + 1]]);
  if (pts.length < 2) return;
  const L = [], R = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    L.push([p[0] - dz * w / 2, p[1] + dx * w / 2]); R.push([p[0] + dz * w / 2, p[1] - dx * w / 2]);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const q = [L[i], R[i], L[i + 1], R[i], R[i + 1], L[i + 1]];
    for (const v of q) { out.pos.push(v[0], y, v[1]); if (col) out.col.push(col.r, col.g, col.b); }
  }
}
function polyFill(coords, y, out, col) {
  const pts = []; for (let i = 0; i < coords.length; i += 2) pts.push(new THREE.Vector2(coords[i], coords[i + 1]));
  if (pts.length > 2 && pts[0].equals(pts[pts.length - 1])) pts.pop();
  if (pts.length < 3) return;
  const tris = THREE.ShapeUtils.triangulateShape(pts, []);
  for (const t of tris) for (const k of [t[0], t[2], t[1]]) { out.pos.push(pts[k].x, y, pts[k].y); if (col) out.col.push(col.r, col.g, col.b); }
}
function meshFrom(out, mat) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  if (out.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
  g.computeVertexNormals(); return new THREE.Mesh(g, mat);
}

// ---------- city build from OSM ----------
let riverPts = [], roadPaths = [], lights = null;
const winMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
async function buildCity(progress) {
  const data = await (await fetch('./city.json')).json();
  progress(35, 'Ғимараттар тұрғызылуда…');
  await new Promise(r => setTimeout(r, 20));
  // Buildings: walls + roof, vertex coloured
  const bo = { pos: [], col: [] };
  const palette = ['#fbf4e6', '#f3e6cc', '#ffffff', '#ead9bb', '#f7ecda', '#e9e4dc'].map(c => new THREE.Color(c));
  const roofC = ['#a2533a', '#6f8790', '#3f8f8a', '#8c9496', '#b4683f'].map(c => new THREE.Color(c));
  const tmp = new THREE.Color();
  data.b.forEach((b, idx) => {
    let h = b[0]; const coords = b.slice(1);
    if (!h) h = 3.2 + hash(idx) * 3.6; // OSM-да биіктік жоқ болса — 1 қабатты үй
    const n = coords.length / 2; if (n < 3) return;
    const base = palette[idx % palette.length];
    // walls
    for (let i = 0; i < n; i++) {
      const x1 = coords[i * 2], z1 = coords[i * 2 + 1], j = (i + 1) % n, x2 = coords[j * 2], z2 = coords[j * 2 + 1];
      const v = [[x1, 0, z1], [x2, 0, z2], [x2, h, z2], [x1, 0, z1], [x2, h, z2], [x1, h, z1]];
      for (const p of v) {
        bo.pos.push(p[0], p[1], p[2]);
        tmp.copy(base).multiplyScalar(p[1] === 0 ? 0.72 : 1); // жерге жақын жерде көлеңке
        bo.col.push(tmp.r, tmp.g, tmp.b);
      }
    }
    const rc = h > 12 ? roofC[1] : roofC[idx % roofC.length];
    polyFill(coords, h, bo, rc);
  });
  const bMesh = meshFrom(bo, winMat); city.add(bMesh);
  // Түнгі терезе жарықтары: әр ғимараттың үстінде жылы нүкте
  const lp = [];
  data.b.forEach((b, idx) => { const c = b.slice(1); let x = 0, z = 0; const n = c.length / 2; for (let i = 0; i < n; i++) { x += c[i * 2]; z += c[i * 2 + 1]; } if (hash(idx + 9) < .55) lp.push(x / n, (b[0] || 5) + 1.5, z / n); });
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  lights = new THREE.Points(lg, new THREE.PointsMaterial({ color: '#ffc46b', size: 7, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  city.add(lights);
  progress(65, 'Көшелер салынуда…');
  await new Promise(r => setTimeout(r, 20));
  // Roads
  const ro = { pos: [], col: [] };
  const W = { 1: 18, 2: 15, 3: 11, 4: 7, 5: 6, 6: 4 }, C = { 1: '#35353b', 2: '#3b3b41', 3: '#46464c', 4: '#66625c', 5: '#a08f7a', 6: '#7d766b' };
  const Y = { 1: .9, 2: .8, 3: .7, 4: .5, 5: .45, 6: .35 };
  for (const r of data.r) {
    const k = r[0], c = r.slice(1); ribbon(c, W[k] || 4, Y[k] || .3, ro, new THREE.Color(C[k] || '#888'));
    if (k <= 4 && c.length >= 8) roadPaths.push(c);
  }
  const roads = meshFrom(ro, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })); city.add(roads);
  // Green
  const go = { pos: [], col: [] };
  for (const g of data.g) polyFill(g.slice(2), .25, go, new THREE.Color(g[1] === 'pitch' || g[1] === 'stadium' ? '#5f9e4a' : '#6f9f4f'));
  city.add(meshFrom(go, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  // Rail
  const rl = { pos: [], col: [] };
  for (const r of data.rail) ribbon(r.slice(2), 5, 1.0, rl, new THREE.Color('#3a2f2a'));
  city.add(meshFrom(rl, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  // Water
  const wo = { pos: [], col: [] };
  for (const w of data.w) {
    const c = w.slice(2);
    if (w[1] === 'river') { ribbon(c, w[0] ? 190 : 40, .6, wo); if (w[0]) for (let i = 0; i < c.length; i += 2) riverPts.push([c[i], c[i + 1]]); }
    else if (w[1] === 'canal') ribbon(c, w[0] ? 26 : 12, .6, wo);
    else if (w[1] === 'drain') ribbon(c, 4, .6, wo);
    else polyFill(c, .6, wo);
  }
  const wMesh = meshFrom(wo, waterMat); wMesh.renderOrder = 1; city.add(wMesh);
  // green belt along river
  const belt = { pos: [], col: [] }; const rc = []; riverPts.forEach(p => rc.push(p[0], p[1]));
  ribbon(rc, 420, .1, belt, new THREE.Color('#8fae62')); city.add(meshFrom(belt, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  progress(85, 'Көлік қозғалысы…');
  buildTraffic();
  return data;
}

// Animated water
const waterU = { uTime: { value: 0 }, uNight: { value: 0 } };
const waterMat = new THREE.ShaderMaterial({
  uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, waterU]), fog: true, transparent: true, side: THREE.DoubleSide,
  vertexShader: '#include <fog_pars_vertex>\nvarying vec3 vW;void main(){vec4 mvPosition=modelViewMatrix*vec4(position,1.);vW=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}',
  fragmentShader: '#include <fog_pars_fragment>\nuniform float uTime,uNight;varying vec3 vW;void main(){float w=sin(vW.x*.03+uTime*1.3)*cos(vW.z*.035-uTime)*.5+.5;float s=pow(sin(vW.x*.11+vW.z*.07+uTime*2.)*.5+.5,12.);vec3 c=mix(vec3(.13,.55,.6),vec3(.32,.78,.78),w)+s*.18;c=mix(c,vec3(.06,.12,.22)+s*.25,uNight);gl_FragColor=vec4(c,.93);\n#include <fog_fragment>\n}'
});
waterU.uTime = waterMat.uniforms.uTime; waterU.uNight = waterMat.uniforms.uNight;

// ---------- traffic ----------
let cars;
const carData = [];
function buildTraffic() {
  const N = Math.min(260, roadPaths.length * 2);
  cars = new THREE.InstancedMesh(new THREE.BoxGeometry(4.2, 1.7, 2), new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#000000' }), N);
  const cols = ['#e94f37', '#f6f7eb', '#393e41', '#3f88c5', '#f5b700', '#2a9d8f'].map(c => new THREE.Color(c));
  for (let i = 0; i < N; i++) {
    const path = roadPaths[Math.floor(hash(i + 3) * roadPaths.length)];
    carData.push({ path, seg: Math.floor(hash(i + 7) * (path.length / 2 - 1)), t: hash(i + 11), dir: hash(i) > .5 ? 1 : -1, sp: 9 + hash(i + 5) * 8 });
    cars.setColorAt(i, cols[i % cols.length]);
  }
  city.add(cars);
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
function updateTraffic(dt) {
  if (!cars) return;
  carData.forEach((c, i) => {
    const p = c.path, n = p.length / 2;
    const ax = p[c.seg * 2], az = p[c.seg * 2 + 1], bx = p[c.seg * 2 + 2], bz = p[c.seg * 2 + 3];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    c.t += c.dir * c.sp * dt / len;
    if (c.t > 1) { c.seg++; c.t = 0; if (c.seg >= n - 1) { c.seg = n - 2; c.t = 1; c.dir = -1; } }
    if (c.t < 0) { c.seg--; c.t = 1; if (c.seg < 0) { c.seg = 0; c.t = 0; c.dir = 1; } }
    const x = ax + (bx - ax) * c.t, z = az + (bz - az) * c.t;
    const ang = Math.atan2(-(bz - az), bx - ax);
    const off = c.dir * 1.8; // жолақ бойынша
    _v.set(x + Math.sin(ang) * off, 1.9, z + Math.cos(ang) * off);
    _q.setFromEuler(_e.set(0, ang, 0)); _m.compose(_v, _q, _s); cars.setMatrixAt(i, _m);
  });
  cars.instanceMatrix.needsUpdate = true;
}

// ---------- landmark models ----------
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .7, metalness: .05, ...o });
const gold = M('#d9a441', { metalness: .6, roughness: .3 }), stone = M('#efe6d2'), sand = M('#e2c48f'), bronze = M('#8a5a2b', { metalness: .5, roughness: .4 }), tile = M('#2fa7a0', { metalness: .2, roughness: .35 }), dark = M('#3a3330'), glass = M('#9fd3e0', { metalness: .3, roughness: .1 });
function box(w, h, d, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y + h / 2, z); return o; }
function cyl(r1, r2, h, m, x = 0, y = 0, z = 0, s = 24) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, s), m); o.position.set(x, y + h / 2, z); return o; }
let flameParts = [];
function model(kind) {
  const g = new THREE.Group();
  switch (kind) {
    case 'monument': { // Қорқыт: тұғыр + қобыз пішінді төрт қанат
      g.add(cyl(26, 30, 6, stone)); g.add(cyl(9, 11, 16, stone, 0, 6));
      for (let i = 0; i < 4; i++) {
        const s = new THREE.Shape(); s.moveTo(-5, 0); s.quadraticCurveTo(-9, 22, -4, 40); s.quadraticCurveTo(0, 52, 4, 40); s.quadraticCurveTo(9, 22, 5, 0);
        const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 2.5, bevelEnabled: false }), bronze);
        m.position.y = 22; m.rotation.y = i * Math.PI / 2; m.translateZ(7); g.add(m);
      }
      g.add(cyl(1.2, 1.2, 70, gold, 0, 22, 0, 8)); break;
    }
    case 'flame': {
      g.add(cyl(30, 34, 3, stone)); g.add(box(60, 34, 6, M('#b8a58b'), 0, 3, -26));
      const star = new THREE.Mesh(new THREE.CylinderGeometry(12, 14, 3, 5), M('#7d1f1a')); star.position.y = 4.5; g.add(star);
      for (let i = 0; i < 26; i++) { const f = new THREE.Mesh(new THREE.ConeGeometry(2.2, 7, 6), new THREE.MeshBasicMaterial({ color: i % 2 ? '#ffb02e' : '#ff5a1f', transparent: true, opacity: .9 })); f.userData.o = Math.random() * 6; f.position.set((Math.random() - .5) * 8, 8, (Math.random() - .5) * 8); g.add(f); flameParts.push(f); }
      const pl = new THREE.PointLight('#ff8a3d', 2.5, 220, 1.5); pl.position.y = 14; g.add(pl); break;
    }
    case 'station': {
      g.add(box(120, 16, 30, sand)); g.add(box(36, 26, 32, stone, 0, 0, 0));
      g.add(box(14, 48, 14, stone, 0, 0, 0)); { const c = new THREE.Mesh(new THREE.ConeGeometry(11, 16, 4), tile); c.position.set(0, 56, 0); g.add(c); }
      const clock = cyl(5, 5, 1, M('#fffbe8'), 0, 0, 0); clock.rotation.x = Math.PI / 2; clock.position.set(0, 40, 7.6); g.add(clock);
      for (let i = -4; i <= 4; i++) if (i) g.add(box(7, 9, 1, glass, i * 12, 3, 15.2));
      break;
    }
    case 'rider': {
      g.add(box(22, 14, 12, M('#6d6457'))); const horse = new THREE.Group();
      horse.add(box(18, 8, 5, bronze, 0, 10, 0)); horse.add(box(4, 9, 4, bronze, 9, 15, 0)); horse.add(box(6, 3.5, 3.5, bronze, 12, 22, 0));
      for (const [x, z] of [[-7, -2], [-7, 2], [7, -2], [7, 2]]) horse.add(box(1.6, 8, 1.6, bronze, x, 2, z));
      horse.position.y = 12; g.add(horse); g.add(box(3.6, 10, 3.6, bronze, 0, 30, 0)); g.add(cyl(1.8, 1.8, 3, bronze, 0, 40, 0)); break;
    }
    case 'theatre': {
      g.add(box(90, 6, 60, stone)); g.add(box(80, 26, 50, sand, 0, 6, -4));
      for (let i = 0; i < 8; i++) g.add(cyl(2, 2, 22, stone, -31 + i * 8.85, 6, 26, 12));
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0, 44, 10, 3, 1), stone); ped.rotation.y = Math.PI / 2; ped.scale.z = .35; ped.position.set(0, 33, 26); g.add(ped);
      g.add(box(70, 2.5, 6, gold, 0, 28, 26)); break;
    }
    case 'museum': {
      g.add(box(70, 20, 44, M('#f0e3c6'))); g.add(box(28, 6, 28, tile, 0, 20, 0));
      const d = new THREE.Mesh(new THREE.SphereGeometry(14, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), tile); d.position.y = 26; g.add(d);
      g.add(cyl(.8, .8, 10, gold, 0, 39, 0, 8)); break;
    }
    case 'university': {
      g.add(box(130, 22, 26, M('#e9e2d2'))); g.add(box(26, 40, 28, M('#dfd4bb'))); g.add(box(26, 4, 30, tile, 0, 40, 0));
      for (let i = -5; i <= 5; i++) for (let j = 0; j < 3; j++) if (Math.abs(i) > 1) g.add(box(6, 4, .6, glass, i * 11.5, 3 + j * 6.5, 13.2));
      break;
    }
    case 'stadium': {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(70, 9, 8, 48), M('#c9c4ba')); ring.rotation.x = Math.PI / 2; ring.scale.set(1.3, 1, 1.4); ring.position.y = 9; g.add(ring);
      const pitch = new THREE.Mesh(new THREE.CircleGeometry(66, 48), M('#4c9a3f')); pitch.rotation.x = -Math.PI / 2; pitch.scale.set(1.25, 1, 1); pitch.position.y = 1; g.add(pitch);
      const roof = new THREE.Mesh(new THREE.TorusGeometry(82, 3, 6, 48, Math.PI * .8), M('#e9473a')); roof.rotation.x = Math.PI / 2; roof.scale.set(1.3, 1, 1.4); roof.position.y = 22; roof.rotation.z = Math.PI * .1; g.add(roof);
      for (const [x, z] of [[-95, -95], [95, -95], [-95, 95], [95, 95]]) g.add(cyl(1, 1, 45, dark, x, 0, z, 6));
      break;
    }
    case 'church': {
      g.add(box(30, 18, 40, M('#f4f1ea'))); g.add(box(14, 34, 14, M('#f4f1ea'), 0, 0, 22));
      const dome = (x, y, z, r) => { const d = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 12), gold); d.scale.y = 1.4; d.position.set(x, y, z); g.add(d); { const c = new THREE.Mesh(new THREE.ConeGeometry(r * .4, r * 1.4, 12), gold); c.position.set(x, y + r * 1.6, z); g.add(c); } };
      g.add(cyl(7, 7, 8, M('#f4f1ea'), 0, 18, -4)); dome(0, 30, -4, 7); dome(0, 39, 22, 4.5); break;
    }
    case 'mosque': {
      g.add(box(34, 14, 34, M('#c99a62'))); g.add(cyl(13, 15, 6, M('#c99a62'), 0, 14, 0));
      const d = new THREE.Mesh(new THREE.SphereGeometry(13, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), tile); d.position.y = 20; g.add(d);
      g.add(cyl(.6, .6, 8, gold, 0, 33, 0, 6));
      g.add(cyl(3, 3.6, 34, M('#c99a62'), 20, 0, 20, 12)); { const c = new THREE.Mesh(new THREE.ConeGeometry(3.6, 7, 12), tile); c.position.set(20, 37.5, 20); g.add(c); }
      g.add(box(16, 16, 3, M('#b5834d'), 0, 0, 18)); break;
    }
    case 'statue': {
      g.add(box(12, 12, 12, M('#8d8579'))); g.add(cyl(2.4, 3.4, 14, bronze, 0, 12, 0, 12));
      const h = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 12), bronze); h.position.y = 28.5; g.add(h); break;
    }
  }
  return g;
}

// ---------- markers + labels ----------
const markers = [], labelsEl = $('#labels');
const CAT_COL = { shop: '#e9473a', park: '#43a047', food: '#ff8a3d', coffee: '#a0673b', hotel: '#5c6bc0', spirit: '#2fb8b0', culture: '#ab47bc' };
// opts: { mode:'city'|'region'|'kz', s: scale, color, small }
function addMarker(p, group, pos, h, opts) {
  const s = opts.s || 1, color = opts.color || '#ffb347';
  const pin = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(7 * s, 20, 14), mat);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(4.5 * s, 12 * s, 16), mat); cone.rotation.x = Math.PI; cone.position.y = -8 * s;
  const halo = new THREE.Mesh(new THREE.RingGeometry(9 * s, 13 * s, 40), new THREE.MeshBasicMaterial({ color: '#ffe2b0', transparent: true, opacity: .5, side: THREE.DoubleSide }));
  pin.add(ball, cone, halo); pin.position.set(pos[0], h, pos[1]); group.add(pin);
  let ring = null;
  if (!opts.small) {
    ring = new THREE.Mesh(new THREE.RingGeometry(20 * s, 26 * s, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .6, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(pos[0], 2 + (opts.ringY || 0), pos[1]); group.add(ring);
  }
  const el = document.createElement('button'); el.className = 'lbl' + (opts.small ? ' sm' : '') + (opts.mode !== 'city' ? ' reg' : '');
  el.textContent = p.label || p.name; if (opts.small) el.style.setProperty('--c', color);
  el.addEventListener('click', () => openPlace(p.id)); labelsEl.appendChild(el);
  const m = { p, pin, ring, halo, el, base: h, group, ball, pos, mode: opts.mode, s, small: !!opts.small, cat: opts.cat };
  ball.userData.m = m; cone.userData.m = m; markers.push(m); return m;
}

// ---------- shapes from GeoJSON polygons ----------
function polyShapes(poly, proj) {
  const shapes = [];
  for (const rings of poly) {
    const toV = r => r.map(([lo, la]) => { const p = proj(la, lo); return new THREE.Vector2(p[0], -p[1]); });
    const sh = new THREE.Shape(toV(rings[0]));
    for (const h of rings.slice(1)) sh.holes.push(new THREE.Path(toV(h)));
    shapes.push(sh);
  }
  return shapes;
}
function extrudeArea(poly, proj, depth, color, group, edge) {
  const geo = new THREE.ExtrudeGeometry(polyShapes(poly, proj), { depth, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color }));
  group.add(mesh);
  if (edge) {
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: edge, transparent: true, opacity: .55 }));
    group.add(lines);
  }
  return mesh;
}

// ---------- region map (облыс) ----------
const RS = 0.02; // 1 км → 20 бірлік
const rXZ = (lat, lon) => toXZ(lat, lon).map(v => v * RS);
const DIST_COL = ['#d9b77e', '#cfa86a', '#e0c08c', '#c99e62', '#d6b074', '#e3c592', '#cba46c', '#f0b36a', '#b9c7d6'];
function buildRegion(regions) {
  regions.dist.forEach((d, i) => {
    const col = d.id === 'd-city' ? '#ff8a3d' : d.id === 'd-baikonur' ? '#9fb7d6' : DIST_COL[i % DIST_COL.length];
    const mesh = extrudeArea(d.poly, rXZ, d.id === 'd-city' || d.id === 'd-baikonur' ? 26 : 14, col, region, '#6b4f2a');
    mesh.userData.pid = d.id;
    const p = rXZ(d.lat, d.lon);
    const info = { id: d.id, name: d.name, tag: 'Аудан / әкімшілік бірлік', addr: 'Орталығы: ' + d.center, lat: d.lat, lon: d.lon, text: DISTRICTS[d.id] || '' };
    if (d.id === 'd-city') info.facts = CITY_STATS.slice(0, 2).map(s => s.v + ' — ' + s.l);
    addMarker(info, region, p, 130, { mode: 'region', s: 2.4, color: d.id === 'd-city' ? '#ff5a1f' : '#ffb347', ringY: 26 });
  });
  const ac = rXZ(46.436, 60.6326); const aral = new THREE.Mesh(new THREE.CircleGeometry(440, 40), waterMat);
  aral.rotation.x = -Math.PI / 2; aral.scale.set(1.25, .8, 1); aral.position.set(ac[0], 16, ac[1]); region.add(aral);
  const pts = SYR_SCHEMA.map(([la, lo]) => { const p = rXZ(la, lo); return new THREE.Vector3(p[0], 2, p[1]); });
  const flat = []; new THREE.CatmullRomCurve3(pts).getPoints(220).forEach(v => flat.push(v.x, v.z));
  const wo = { pos: [], col: [] }; ribbon(flat, 70, 18, wo); region.add(meshFrom(wo, waterMat));
  const rail = [[46.798, 61.6612], [45.8518, 62.1578], [45.62, 63.32], [45.484, 64.0849], [45.0672, 64.6628], [44.854, 65.495], [44.176, 66.741], [43.9, 67.3]]
    .map(([a, b]) => rXZ(a, b)).flat(); const ro = { pos: [], col: [] }; ribbon(rail, 14, 17, ro, new THREE.Color('#5a4636'));
  region.add(meshFrom(ro, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  for (const r of REGION) {
    const p = rXZ(r.lat, r.lon);
    if (r.id === 'r-baik') { const rk = new THREE.Group(); rk.scale.setScalar(.4); rk.add(cyl(30, 30, 260, M('#f4f4f4'))); { const c = new THREE.Mesh(new THREE.ConeGeometry(30, 80, 16), M('#e9473a')); c.position.y = 300; rk.add(c); } for (let i = 0; i < 4; i++) { const b = cyl(16, 16, 150, M('#e8e8e8')); b.position.set(Math.cos(i * Math.PI / 2) * 46, 75, Math.sin(i * Math.PI / 2) * 46); rk.add(b); } rk.position.set(p[0], 14, p[1]); region.add(rk); }
    if (r.id === 'r-korkyt') { const k = model('monument'); k.scale.setScalar(1.6); k.position.set(p[0], 14, p[1]); region.add(k); }
    addMarker(r, region, p, r.id === 'r-baik' ? 220 : 150, { mode: 'region', s: 2.4, color: '#2fb8b0', ringY: 14 });
  }
}

// ---------- Kazakhstan map (облыстар) ----------
const KC = 2.4, KLAT = 48.2, KLON = 66.9, KKX = Math.cos(KLAT * Math.PI / 180) * 111.32 * KC, KKZ = 110.54 * KC;
const kXZ = (lat, lon) => [(lon - KLON) * KKX, -(lat - KLAT) * KKZ];
const OB_COL = ['#e7c58f', '#d9b27a', '#efd3a4', '#cfa56d', '#e2bd85', '#f2dcb3', '#d4ab73', '#e9c995'];
let obMeshes = [], hoverMesh = null; const OBL = {};
function buildCountry(regions) {
  const fmt = n => n.toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
  regions.oblys.forEach((o, i) => OBL[o.id] = o);
  regions.oblys.forEach((o, i) => {
    const isK = o.id === 'kyzylorda', city = /қаласы$/.test(o.name);
    const h = 20 + o.pop / 1e6 * 160;
    const col = isK ? '#ff8a3d' : city ? '#2fb8b0' : OB_COL[i % OB_COL.length];
    const mesh = extrudeArea(o.poly, kXZ, h, col, country, '#5b4326'); mesh.userData.pid = 'o-' + o.id; mesh.userData.base = new THREE.Color(col); obMeshes.push(mesh);
    const dens = o.pop / o.area;
    const info = {
      id: 'o-' + o.id, name: o.name, tag: city ? 'Республикалық маңызы бар қала' : 'Облыс', addr: 'Әкімшілік орталығы: ' + o.center, lat: o.lat, lon: o.lon,
      text: (isK ? 'Сен осындасың! ' : '') + `${o.name} — халқы ${fmt(o.pop)} адам (01.12.2024), аумағы ${fmt(o.area)} км², тығыздығы ${dens < 10 ? dens.toFixed(1) : fmt(Math.round(dens))} адам/км². Картадағы биіктік халық санын көрсетеді.`,
      nb: o.nb, label: o.name.replace(' облысы', '').replace(' қаласы', '')
    };
    const p = kXZ(o.lat, o.lon);
    addMarker(info, country, p, h + 60, { mode: 'kz', s: city ? 1.2 : 2, color: isK ? '#ff5a1f' : city ? '#2fb8b0' : '#ffb347', small: city, ringY: h });
  });
}

// ---------- interaction ----------
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
function pick(e) {
  mouse.set(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1); ray.setFromCamera(mouse, camera);
  const objs = markers.filter(m => m.group.visible && m.pin.visible).flatMap(m => [m.ball, m.ball.parent.children[1]]);
  const hit = ray.intersectObjects(objs)[0]; if (hit) return hit.object.userData.m.p.id;
  const areas = mode.view === 'kz' ? obMeshes : mode.view === 'region' ? region.children.filter(o => o.userData.pid) : [];
  const h2 = ray.intersectObjects(areas)[0]; return h2 ? h2.object.userData.pid : null;
}
canvas.addEventListener('pointerdown', e => { canvas._d = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!canvas._d || Math.hypot(e.clientX - canvas._d[0], e.clientY - canvas._d[1]) > 5) return;
  const id = pick(e); if (id) openPlace(id);
});
canvas.addEventListener('pointermove', e => {
  if (mode.view !== 'kz' || e.buttons) return;
  const id = pick(e); const mesh = obMeshes.find(m => m.userData.pid === id) || null;
  if (mesh !== hoverMesh) { if (hoverMesh) hoverMesh.material.color.copy(hoverMesh.userData.base); hoverMesh = mesh; if (mesh) mesh.material.color.set('#fff1c9'); }
  canvas.style.cursor = id ? 'pointer' : '';
});

let fly = null;
function flyTo(pos, target, dur = 2.2) { fly = { t: 0, dur, p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: target }; }
function flyToPlace(m) {
  const [x, z] = m.pos; const d = m.mode === 'kz' ? 2600 : m.mode === 'region' ? 1100 : m.small ? 200 : 260;
  flyTo(new THREE.Vector3(x + d * .9, d * .75, z + d * 1.1), new THREE.Vector3(x, m.mode === 'city' ? 20 : 0, z));
}

const panel = $('#info');
let activeId = null;
function openPlace(id) {
  const m = markers.find(k => k.p.id === id); if (!m) return;
  if (m.mode !== mode.view) setView(m.mode, true);
  if (m.small && m.mode === 'city' && !mode.tourist) setTourist(true);
  flyToPlace(m); activeId = id;
  const p = m.p, ll = p.lat != null ? `${p.lat.toFixed(4)}° с.е., ${p.lon.toFixed(4)}° ш.б.` : '';
  const nb = p.nb ? `<p class="nbh">Көрші өңірлер:</p><div class="nbs">${p.nb.map(n => `<button class="chip2" data-go="o-${n}">${esc(OBL[n].name)}</button>`).join('')}</div>` : '';
  panel.innerHTML = `<button class="x" aria-label="Жабу">×</button><p class="tag">${esc(p.tag || p.type || '')}</p><h3>${esc(p.name)}</h3>
    ${p.addr ? `<p class="addr">${esc(p.addr)}</p>` : ''}<p class="coord">${esc(ll)}</p>
    <p>${esc(p.text || p.note || '')}</p>${p.facts ? '<ul>' + p.facts.map(f => `<li>${esc(f)}</li>`).join('') + '</ul>' : ''}${nb}
    ${p.gis ? `<a class="btn gis" href="${esc(p.gis)}" target="_blank" rel="noopener">2ГИС-те ашу ↗</a>` : ''}
    <div class="row"><button class="btn ghost" data-step="-1">‹ Алдыңғы</button><button class="btn" data-step="1">Келесі ›</button></div>`;
  panel.classList.add('open'); document.body.classList.add('reading');
  panel.querySelector('.x').onclick = closePanel;
  panel.querySelectorAll('[data-step]').forEach(b => b.onclick = () => step(+b.dataset.step));
  panel.querySelectorAll('[data-go]').forEach(b => b.onclick = () => openPlace(b.dataset.go));
  markers.forEach(k => k.el.classList.toggle('on', k === m));
}
function closePanel() { panel.classList.remove('open'); document.body.classList.remove('reading'); activeId = null; markers.forEach(k => k.el.classList.remove('on')); }
function step(d) {
  const list = markers.filter(m => m.mode === mode.view && (!m.small || mode.view !== 'city' || mode.tourist));
  let i = list.findIndex(m => m.p.id === activeId); i = (i + d + list.length) % list.length; openPlace(list[i].p.id);
}

const mode = { view: 'city', night: false, tour: false, tourist: false, cat: 'all' };
const VIEWS = {
  city: { pos: [2600, 2600, 3800], tgt: [0, 0, 0], fog: [5000, 24000] },
  region: { pos: [-2600, 5600, 6000], tgt: [-2800, 0, -900], fog: [9000, 32000] },
  kz: { pos: [-1300, 4400, 4700], tgt: [-1300, 0, -150], fog: [12000, 40000] }
};
function setView(v, quiet) {
  mode.view = v; city.visible = v === 'city'; region.visible = v === 'region'; country.visible = v === 'kz';
  document.body.dataset.view = v;
  scene.fog.near = VIEWS[v].fog[0]; scene.fog.far = VIEWS[v].fog[1];
  document.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === v));
  if (!quiet) { closePanel(); flyTo(new THREE.Vector3(...VIEWS[v].pos), new THREE.Vector3(...VIEWS[v].tgt), 2.6); }
}
function setTourist(on) {
  mode.tourist = on; $('#tourist-btn').setAttribute('aria-pressed', on); $('#tourist-btn').textContent = on ? 'Туристік орындарды жасыру' : 'Туристік орындар';
}
document.querySelectorAll('.seg button').forEach(b => b.onclick = () => setView(b.dataset.view));
$('#tourist-btn').onclick = () => { if (mode.view !== 'city') setView('city'); setTourist(!mode.tourist); };
$('#night-btn').onclick = () => { mode.night = !mode.night; $('#night-btn').setAttribute('aria-pressed', mode.night); $('#night-btn').textContent = mode.night ? 'Күндіз' : 'Түнгі қала'; };
let tourTimer = null;
$('#tour-btn').onclick = () => {
  mode.tour = !mode.tour; $('#tour-btn').textContent = mode.tour ? 'Турды тоқтату' : 'Автотур';
  clearInterval(tourTimer); if (mode.tour) { step(1); tourTimer = setInterval(() => step(1), 7000); }
};

// ---------- loop ----------
let nightK = 0; const clock = new THREE.Clock();
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pv = new THREE.Vector3();
function loop() {
  const dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime;
  if (fly) { fly.t += dt / (reduce ? .01 : fly.dur); const k = ease(Math.min(fly.t, 1)); camera.position.lerpVectors(fly.p0, fly.p1, k); controls.target.lerpVectors(fly.t0, fly.t1, k); if (fly.t >= 1) fly = null; }
  else if (!activeId && !mode.tour && !reduce && idle > 6) controls.autoRotate = true;
  controls.autoRotateSpeed = .35; controls.update();
  nightK += ((mode.night ? 1 : 0) - nightK) * Math.min(1, dt * 2);
  skyU.cTop.value.lerpColors(DAY.top, NIGHT.top, nightK); skyU.cBot.value.lerpColors(DAY.sky, NIGHT.sky, nightK);
  scene.fog.color.lerpColors(DAY.fog, NIGHT.fog, nightK);
  sun.intensity = DAY.sun + (NIGHT.sun - DAY.sun) * nightK; hemi.intensity = DAY.hemi + (NIGHT.hemi - DAY.hemi) * nightK;
  winMat.emissive.setRGB(.10 * nightK, .07 * nightK, .03 * nightK); ground.material.color.setScalar(1 - .55 * nightK);
  if (lights) lights.material.opacity = nightK * .95;
  if (cars) cars.material.emissive.setRGB(.9 * nightK, .75 * nightK, .4 * nightK);
  waterMat.uniforms.uTime.value = t; waterMat.uniforms.uNight.value = nightK;
  if (!reduce && city.visible) updateTraffic(dt);
  flameParts.forEach(f => { const k = (t * 1.6 + f.userData.o) % 1; f.position.y = 8 + k * 16; f.scale.setScalar(1.3 - k); f.material.opacity = 1 - k; });
  const W = innerWidth, H = innerHeight;
  for (const m of markers) {
    const show = m.mode === mode.view && (!m.small || m.mode !== 'city' || mode.tourist);
    m.pin.visible = show; if (m.ring) m.ring.visible = show;
    if (!show) { m.el.style.display = 'none'; continue; }
    m.el.style.display = '';
    m.pin.position.y = m.base + Math.sin(t * 2 + m.pos[0]) * 4 * m.s; m.halo.lookAt(camera.position);
    if (m.ring) { const k = (t * .6 + m.pos[1] * .001) % 1; m.ring.scale.setScalar(1 + k * 2.2); m.ring.material.opacity = .6 * (1 - k); }
    pv.set(m.pos[0], m.pin.position.y + 18 * m.s, m.pos[1]).project(camera);
    const lim = m.mode === 'city' ? (m.small ? 2600 : 5200) : 1e9;
    const far = m.p.id !== activeId && camera.position.distanceTo(m.pin.position) > lim;
    const vis = !far && pv.z < 1 && Math.abs(pv.x) < 1.1 && Math.abs(pv.y) < 1.1;
    m.el.style.opacity = vis ? 1 : 0; m.el.style.pointerEvents = vis ? '' : 'none';
    m.el.style.transform = `translate(${(pv.x * .5 + .5) * W}px,${(-pv.y * .5 + .5) * H}px) translate(-50%,-100%)`;
  }
  renderer.render(scene, camera); requestAnimationFrame(loop);
}
let idle = 0; setInterval(() => idle++, 1000);
['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, () => { idle = 0; controls.autoRotate = false; }, { passive: true }));

// ---------- UI pages ----------
const gisA = u => u ? `<a class="btn ghost sm" href="${esc(u)}" target="_blank" rel="noopener">2ГИС ↗</a>` : '';
function renderPages() {
  $('#cards').innerHTML = PLACES.map(p => `<div class="card"><span class="tag">${esc(p.tag)}</span><b>${esc(p.name)}</b><span class="mut">${esc(p.short)}</span><span class="addr">${esc(p.addr)}</span><div class="acts"><button class="btn sm" data-id="${p.id}">Картадан көру</button>${gisA(p.gis)}</div></div>`).join('');
  $('#quick').innerHTML = [['korkyt', 'Қорқыт ата'], ['aitbai', 'Айтбай мешіті'], ['station', 'Вокзал'], ['syr', 'Сырдария']].map(([id, n]) => { const p = PLACES.find(x => x.id === id); return `<button class="chip" data-id="${id}"><b>${n}</b><span>${esc(p.tag)}</span></button>`; }).join('');
  $('#tl').innerHTML = TIMELINE.map(e => `<li><b>${esc(e.y)}</b><p>${esc(e.t)}</p></li>`).join('');
  $('#stats').innerHTML = CITY_STATS.map(s => `<div class="fact"><b>${esc(s.v)}</b><span>${esc(s.l)}</span></div>`).join('');
  $('#people').innerHTML = PEOPLE.map(g => `<h3>${esc(g.era)}</h3><div class="grid">${g.list.map(x => `<div class="card person"><span class="ava" aria-hidden="true">${esc(x.n.split(' ').map(w => w[0]).slice(0, 2).join(''))}</span><b>${esc(x.n)}</b><span class="tag">${esc(x.y)}</span><span class="mut">${esc(x.r)}</span></div>`).join('')}</div>`).join('');
  $('#tcats').innerHTML = TOURIST_CATS.map(c => `<button class="chip2" data-cat="${c.id}" aria-pressed="${c.id === 'all'}">${esc(c.name)}</button>`).join('');
  drawTourist();
  document.querySelectorAll('#tcats [data-cat]').forEach(b => b.onclick = () => { mode.cat = b.dataset.cat; document.querySelectorAll('#tcats [data-cat]').forEach(x => x.setAttribute('aria-pressed', x === b)); drawTourist(); });
  bindIds(document);
}
function drawTourist() {
  const list = TOURIST.filter(t => mode.cat === 'all' || t.cat === mode.cat);
  $('#tlist').innerHTML = list.map(t => `<div class="card tcard" style="--c:${CAT_COL[t.cat]}"><span class="tag">${esc(t.type)}</span><b>${esc(t.name)}</b><span class="mut">${esc(t.note)}</span><span class="addr">${esc(t.addr)}</span><div class="acts">${t.lat ? `<button class="btn sm" data-id="${t.id}">Картадан көру</button>` : ''}${gisA(t.gis)}</div></div>`).join('');
  bindIds($('#tlist'));
}
function bindIds(root) { root.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { location.hash = '#home'; openPlace(b.dataset.id); }); }
function renderRegionPages(regions) {
  $('#distcards').innerHTML = regions.dist.map(d => `<button class="card" data-id="${d.id}"><span class="tag">Орталығы: ${esc(d.center)}</span><b>${esc(d.name)}</b><span class="mut">${esc(DISTRICTS[d.id] || '')}</span></button>`).join('');
  $('#regcards').innerHTML = REGION.map(r => `<button class="card" data-id="${r.id}"><span class="tag">${esc(r.tag)}</span><b>${esc(r.name)}</b><span class="mut">${esc(r.text)}</span></button>`).join('');
  const fmt = n => n.toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
  const rows = [...regions.oblys].sort((a, b) => b.pop - a.pop);
  $('#kztable').innerHTML = `<table class="stack"><thead><tr><th>Өңір</th><th>Орталығы</th><th class="n">Халқы</th><th class="n">Аумағы, км²</th><th>Көршілері</th></tr></thead><tbody>${rows.map(o => `<tr class="${o.id === 'kyzylorda' ? 'me' : ''}"><td><button class="lnk" data-id="o-${o.id}">${esc(o.name)}</button></td><td>${esc(o.center)}</td><td class="n">${fmt(o.pop)}</td><td class="n">${fmt(o.area)}</td><td>${o.nb.map(n => esc(OBL[n].name.replace(' облысы', ' обл.').replace(' қаласы', ' қ.'))).join(', ')}</td></tr>`).join('')}</tbody></table>`;
  bindIds($('#p-oblys')); bindIds($('#p-kz'));
}
function route() {
  const h = (location.hash || '#home').slice(1);
  document.querySelectorAll('.page').forEach(p => p.hidden = p.id !== 'p-' + h);
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + h));
  document.body.classList.toggle('overlay', h !== 'home');
  if (h === 'quiz') startQuiz(); if (h === 'rating') renderRating();
}
addEventListener('hashchange', route);
document.querySelectorAll('[data-view-go]').forEach(b => b.onclick = () => { location.hash = '#home'; setView(b.dataset.viewGo); });

// ---------- quiz + rating ----------
let qs = [], qi = 0, score = 0;
function startQuiz() { qs = [...QUIZ].sort(() => Math.random() - .5).slice(0, 10); qi = 0; score = 0; drawQ(); }
function drawQ() {
  const box = $('#quizbox');
  if (qi >= qs.length) {
    box.innerHTML = `<h3>Нәтиже: ${score} / ${qs.length}</h3><p>${score >= 8 ? 'Керемет! Сен — нағыз Сыр білгірісің.' : score >= 5 ? 'Жақсы! Тарих пен Тұлғалар бөлімін тағы бір қарап шық.' : 'Қызылорда туралы бөлімдерді оқып, қайта байқап көр.'}</p>
      <form id="saveform"><label for="nm">Есіміңді жаз, рейтингке қосамыз</label><div class="row"><input id="nm" maxlength="24" required placeholder="Мысалы: Айгерім"><button class="btn">Сақтау</button></div></form>
      <button class="btn ghost" id="again">Қайта бастау</button>`;
    $('#again').onclick = startQuiz;
    $('#saveform').onsubmit = e => { e.preventDefault(); const r = loadR(); r.push({ n: $('#nm').value.trim().slice(0, 24), s: score, of: qs.length, d: new Date().toLocaleDateString('kk-KZ') }); try { localStorage.setItem('kzo-rating', JSON.stringify(r)); } catch { } location.hash = '#rating'; };
    return;
  }
  const q = qs[qi];
  box.innerHTML = `<p class="tag">Сұрақ ${qi + 1} / ${qs.length} · Ұпай: ${score}</p><div class="bar"><i style="width:${qi / qs.length * 100}%"></i></div><h3>${esc(q.q)}</h3>
    <div class="answers">${q.a.map((a, i) => `<button class="ans" data-i="${i}">${esc(a)}</button>`).join('')}</div>`;
  box.querySelectorAll('.ans').forEach(b => b.onclick = () => {
    const i = +b.dataset.i; box.querySelectorAll('.ans').forEach(x => { x.disabled = true; if (+x.dataset.i === q.c) x.classList.add('ok'); });
    if (i === q.c) score++; else b.classList.add('bad');
    setTimeout(() => { qi++; drawQ(); }, 1100);
  });
}
function loadR() { try { return JSON.parse(localStorage.getItem('kzo-rating') || '[]'); } catch { return []; } }
function renderRating() {
  const r = loadR().sort((a, b) => b.s / b.of - a.s / a.of).slice(0, 15);
  $('#ratebox').innerHTML = r.length ? `<table><thead><tr><th>#</th><th>Есімі</th><th class="n">Ұпай</th><th>Күні</th></tr></thead><tbody>${r.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.n)}</td><td class="n">${x.s}/${x.of}</td><td>${esc(x.d)}</td></tr>`).join('')}</tbody></table>`
    : '<p>Әзірге ешкім жоқ. <a href="#quiz">Білімді тексер</a> бөлімінен бастап, бірінші бол!</p>';
}

// ---------- boot ----------
const prog = (p, t) => { $('#load i').style.width = p + '%'; $('#load span').textContent = t; };
renderPages(); route();
loop();
Promise.all([buildCity(prog), fetch('./regions.json').then(r => r.json())]).then(([, regions]) => {
  for (const p of PLACES) {
    let pos;
    if (p.kind === 'river') {
      let best = riverPts[0]; for (const q of riverPts) if (Math.hypot(...q) < Math.hypot(...best)) best = q; pos = best;
      p.lat = ORIGIN.lat - pos[1] / KZ; p.lon = ORIGIN.lon + pos[0] / KX;
    } else { pos = toXZ(p.lat, p.lon); const mdl = model(p.kind); mdl.position.set(pos[0], 0, pos[1]); mdl.rotation.y = hash(pos[0]) * Math.PI; city.add(mdl); }
    addMarker(p, city, pos, p.kind === 'river' ? 60 : p.kind === 'station' ? 100 : 90, { mode: 'city' });
  }
  for (const t of TOURIST) if (t.lat) addMarker(t, city, toXZ(t.lat, t.lon), 55, { mode: 'city', small: true, s: 1.1, color: CAT_COL[t.cat], cat: t.cat });
  buildCountry(regions); buildRegion(regions); renderRegionPages(regions);
  setView('city', true);
  camera.position.set(7000, 6500, 10000); flyTo(new THREE.Vector3(2600, 2200, 3600), new THREE.Vector3(0, 0, 0), 4);
  prog(100, 'Дайын'); setTimeout(() => $('#load').classList.add('done'), 400);
  if (location.hash === '#home' || !location.hash) { /* stay */ }
}).catch(e => { $('#load span').textContent = 'Деректер жүктелмеді: ' + e.message; console.error(e); });
