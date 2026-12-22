import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const DIMS = { NLM100: [583, 576, 435, 45, true], NH500: [850, 800, 1500, 600], NH8000: [3100, 1100, 2100, 2500] };
const VIEWS = {   // 모델 좌표 기준 포인트 뷰 [대상, 카메라 오프셋, 커버 열기]
  NH500: [
    { id: 'core', ko: '⚙️ 핵심 구조 보기', en: '⚙️ Core structure', zh: '⚙️ 核心结构', t: [-0.02, 1.12, -0.05], c: [0.10, 0.58, 1.15], hide: true, open: true },
  ],
  NH8000: [
    { id: 'core', ko: '⚙️ 핵심 구조 보기', en: '⚙️ Core structure', zh: '⚙️ 核心结构', t: [0.50, 0.94, 0.66], c: [0.0, 1.50, 0.85], hide: true, open: true },
  ],
};
const MODELS = {
  NLM100: { url: 'assets/3d/nlm100.glb?v=10', az: 305, el: 14,
    covers: [{ node: 'MOV_COVER', pivot: [0.162, 0.110, 0], axis: [0, 0, 1], open: -103.5 }] },
  NH500: { url: 'assets/3d/nh500.glb?v=6', az: 25, el: 14,
    covers: [{ node: 'MOV_LID', pivot: [0, 1.403, 0.25], axis: [1, 0, 0], open: -100 }] },
  NH8000: { url: 'assets/3d/nh8000.glb?v=10', az: 25, el: 16,
    covers: [{ node: 'MOV_LIDF', pivot: [0, 1.650, 0.285], axis: [1, 0, 0], open: 75 },
             { node: 'MOV_LIDB', pivot: [0, 1.650, 0.665], axis: [1, 0, 0], open: -75 }] },
};
let renderer, scene, camera, controls, current, raf, holder, home, idleT = 0;
let composer, aoPass, key, ground;
let coverT = 0, coverTarget = 0, lastT = 0;
const cache = {};
const ENV = new URLSearchParams(location.search).get('env') || 'studio';
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);

function init() {
  holder = document.getElementById('v3dCanvas');
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  holder.appendChild(renderer.domElement);
  scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;   // 로딩 전 임시
  new EXRLoader().load('assets/3d/env/' + ENV + '.exr', t => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pm.fromEquirectangular(t).texture; t.dispose();
  });
  scene.environmentIntensity = 0.75;
  key = new THREE.DirectionalLight(0xffffff, 1.7);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
  scene.add(key); scene.add(key.target);
  const fill = new THREE.DirectionalLight(0xbfe6ff, 0.5); fill.position.set(-4, 2, -3); scene.add(fill);
  ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.45 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  camera = new THREE.PerspectiveCamera(30, 1, 0.01, 200);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
  controls.maxPolarAngle = Math.PI * 0.53;
  controls.autoRotate = true; controls.autoRotateSpeed = 0.8;
  controls.addEventListener('start', () => { controls.autoRotate = false; idleT = performance.now(); });
  controls.addEventListener('end', () => { idleT = performance.now(); });
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  aoPass = new GTAOPass(scene, camera, 4, 4);
  aoPass.blendIntensity = 0.9;
  composer.addPass(aoPass);
  composer.addPass(new OutputPass());
  new ResizeObserver(resize).observe(holder);
}
function resize() {
  if (!renderer) return;
  const w = holder.clientWidth, h = holder.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
function contactDisc(r) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 8, 128, 128, 128);
  gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r, r), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; return m;
}
// 헤어라인(브러시드) 스테인리스 질감: UV 없이 월드 좌표로 줄무늬·얼룩 생성
function brushed(p, strength) {
  p.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWP; varying vec3 vWN;
float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x){ float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{ vec3 an = abs(vWN);
  vec2 uv = (an.x > an.y && an.x > an.z) ? vWP.zy : ((an.y > an.z) ? vWP.xz : vWP.xy);
  float line = n1(uv.y * 320.0 + n2(uv * 4.0) * 12.0);
  float blot = n2(uv * 5.0) * 0.6 + n2(uv * 17.0) * 0.4;
  roughnessFactor = clamp(roughnessFactor + (line - 0.5) * ${(0.07 * strength).toFixed(3)} + (blot - 0.5) * ${(0.10 * strength).toFixed(3)}, 0.05, 1.0);
  diffuseColor.rgb *= 0.96 + 0.06 * blot; }`);
  };
  p.customProgramCacheKey = () => 'brushed' + strength;
}
// 재질을 사실적으로 보정 (도장면은 클리어코트, 금속은 반사 강화)
function upgrade(m) {
  if (!m || !m.isMeshStandardMaterial) return m;
  const p = new THREE.MeshPhysicalMaterial({
    color: m.color.clone(), metalness: m.metalness, roughness: m.roughness, transparent: m.transparent,
    opacity: m.opacity, side: m.side, emissive: m.emissive.clone(), emissiveIntensity: m.emissiveIntensity,
    map: m.map, emissiveMap: m.emissiveMap, alphaTest: m.alphaTest });
  if (/smoked/i.test(m.name)) {             // 덮개 창: 검은 반투명(스모크) 아크릴 — 안이 어둡게 비침
    p.color.setRGB(0.01, 0.01, 0.012); p.metalness = 0; p.roughness = 0.04; p.clearcoat = 1; p.clearcoatRoughness = 0.03;
    p.transparent = true; p.opacity = 0.9; p.depthWrite = false; p.envMapIntensity = 1.0;
    return p;
  }
  if (m.map) {                              // 글자·라벨 텍스처는 그대로 (유리 처리 제외)
    p.roughness = Math.max(m.roughness, 0.35); p.metalness = 0; p.envMapIntensity = 0.6;
    if (m.transparent) { p.depthWrite = false; p.polygonOffset = true; p.polygonOffsetFactor = -2; p.polygonOffsetUnits = -2; }
    return p;
  }
  if (m.transparent) {                      // 유리
    p.opacity = 0.1; p.roughness = 0.03; p.metalness = 0;
    p.envMapIntensity = 0.7; p.depthWrite = false;
  } else if (m.metalness > 0.5) {           // 스테인리스
    p.metalness = 1.0; p.roughness = Math.max(Math.min(m.roughness, 0.26) + 0.08, 0.3); p.envMapIntensity = 0.85; p.color.multiplyScalar(0.82); brushed(p, 1.0);
  } else {                                  // 분체도장·플라스틱
    p.clearcoat = 0.35; p.clearcoatRoughness = 0.35; p.roughness = Math.max(m.roughness, 0.45); p.envMapIntensity = 0.8; brushed(p, 0.0);
  }
  return p;
}
function frame(cfg, size) {
  const R = size.length() * 0.5;
  const dist = R / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.82;
  const az = THREE.MathUtils.degToRad(cfg.az), el = THREE.MathUtils.degToRad(cfg.el);
  home = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist);
  camera.position.copy(home); camera.near = dist / 100; camera.far = dist * 10; camera.updateProjectionMatrix();
  controls.target.set(0, 0, 0);
  controls.minDistance = dist * 0.12; controls.maxDistance = dist * 1.6; controls.update();
  const s = Math.max(size.x, size.z) * 0.9, L = size.length();
  key.position.set(L * 0.8, L * 1.6, L * 0.9);
  key.target.position.set(0, -size.y / 2, 0);
  const sc = key.shadow.camera; sc.left = -s; sc.right = s; sc.top = s; sc.bottom = -s; sc.near = 0.01; sc.far = L * 5; sc.updateProjectionMatrix();
  ground.scale.set(s * 4, s * 4, 1); ground.position.y = -size.y / 2;
  aoPass.updateGtaoMaterial({ radius: R * 0.06, distanceExponent: 1.5, thickness: R * 0.03, scale: 1.0, samples: 16 });
}
function setStatus(t) { const s = document.getElementById('v3dStatus'); if (s) { s.textContent = t || ''; s.style.display = t ? 'flex' : 'none'; } }

function loop() {
  raf = requestAnimationFrame(loop);
  if (!controls.autoRotate && performance.now() - idleT > 6000) controls.autoRotate = true;
  const now = performance.now(), dt = Math.min((now - (lastT || now)) / 1000, 0.25); lastT = now;
  if (current && coverT !== coverTarget) {
    coverT += Math.sign(coverTarget - coverT) * Math.min(Math.abs(coverTarget - coverT), dt / 1.6);
    const e = coverT < 0.5 ? 4 * coverT ** 3 : 1 - Math.pow(-2 * coverT + 2, 3) / 2;
    current.userData.pivots.forEach(p => p.pv.quaternion.setFromAxisAngle(p.axis, p.open * e));
  }
  stepFly(); controls.update(); composer.render();
  if (current && current.userData.dims && current.userData.dims.visible) {   // 치수는 효과 없이 맨 위에 따로 그림
    const ac = renderer.autoClear, tm = renderer.toneMapping; renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping;
    camera.layers.set(1); renderer.render(scene, camera); camera.layers.set(0);
    renderer.autoClear = ac; renderer.toneMapping = tm;
  }
}
function coverLabel() {
  const b = document.getElementById('v3dCoverBtn'); if (!b) return;
  const k = coverTarget ? 'v3d_shut' : 'v3d_open'; b.setAttribute('data-i18n', k);
  try { b.innerHTML = I18N[currentLang][k]; } catch (e) {}
}
window.toggleCover3D = function () { coverTarget = coverTarget ? 0 : 1; if (current) current.userData.pivots.forEach(p => p.pv.visible = true); coverLabel(); };
function setCover(v, instant) {
  coverTarget = v; if (instant) { coverT = v; if (current) current.userData.pivots.forEach(p => p.pv.quaternion.setFromAxisAngle(p.axis, p.open * v)); }
  coverLabel();
}

window.open3D = function (k) {
  const cfg = MODELS[k]; if (!cfg) return;
  document.getElementById('viewer3d').classList.add('show');
  document.getElementById('v3dName').textContent = k;
  if (!renderer) init();
  resize();
  if (current) { scene.remove(current); current = null; }
  controls.autoRotate = true;
  const show = (obj) => { current = obj; scene.add(obj); setCover(0, true); frame(cfg, obj.userData.size); setStatus(''); refreshDims(); renderViews(k);
    document.getElementById('v3dCoverBtn').style.display = obj.userData.pivots.length ? '' : 'none'; };
  if (cache[k]) show(cache[k]);
  else {
    setStatus((typeof T3 === 'function') ? T3('3D 모델 불러오는 중…', 'Loading 3D model…', '正在加载3D模型…') : 'Loading…');
    loader.load(cfg.url, g => {
      const o = g.scene, done = new Map();
      o.traverse(n => {
        if (!n.isMesh) return;
        if (!n.geometry.attributes.normal) n.geometry.computeVertexNormals();
        if (!done.has(n.material)) done.set(n.material, upgrade(n.material));
        n.material = done.get(n.material);
        n.castShadow = !n.material.transparent; n.receiveShadow = true;
        if (n.material.transparent) n.renderOrder = 2;
      });
      const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
      const grp = new THREE.Group(); o.position.sub(c); grp.add(o); grp.updateMatrixWorld(true);
      grp.userData.pivots = (cfg.covers || []).map(cv => {
        const nd = o.getObjectByName(cv.node); if (!nd) return null;
        const pv = new THREE.Group(); pv.position.fromArray(cv.pivot); o.add(pv); pv.updateMatrixWorld(true);
        pv.attach(nd);
        return { pv, axis: new THREE.Vector3().fromArray(cv.axis).normalize(), open: THREE.MathUtils.degToRad(cv.open) };
      }).filter(Boolean);
      const sh = contactDisc(Math.max(s.x, s.z) * 1.4); sh.position.y = -s.y / 2 + 0.001; grp.add(sh);
      grp.userData.size = s; grp.userData.center = c.clone(); cache[k] = grp;
      if (document.getElementById('v3dName').textContent === k) show(grp);
    }, undefined, (e) => { console.error('3D', e); setStatus((typeof T3 === 'function') ? T3('3D 모델을 불러오지 못했습니다', 'Could not load the 3D model', '无法加载3D模型') : 'Error'); });
  }
  cancelAnimationFrame(raf); loop();
};
// ---------- 치수 표시 ----------
let dimOn = false;
function labelSprite(text, h) {
  const c = document.createElement('canvas'), g = c.getContext('2d'); const fs = 64;
  g.font = `800 ${fs}px Pretendard, 'Noto Sans KR', sans-serif`; const w = Math.ceil(g.measureText(text).width) + 48;
  c.width = w; c.height = fs + 36; g.font = `800 ${fs}px Pretendard, 'Noto Sans KR', sans-serif`;
  g.fillStyle = 'rgba(4,20,40,0.85)'; g.strokeStyle = '#3FD8FF'; g.lineWidth = 5;
  g.beginPath(); g.roundRect(3, 3, w - 6, c.height - 6, 18); g.fill(); g.stroke();
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, c.height / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, depthWrite: false, transparent: true }));
  sp.scale.set(h * w / c.height, h, 1); sp.renderOrder = 10; return sp;
}
function dimLine(a, b, tick, L, text, grp, off) {
  const mat = new THREE.LineBasicMaterial({ color: 0x3FD8FF, depthTest: false, depthWrite: false, transparent: true });
  const pts = [a, b, a.clone().add(tick), a.clone().sub(tick), b.clone().add(tick), b.clone().sub(tick)];
  const segs = [a, b, a.clone().add(tick), a.clone().sub(tick), b.clone().add(tick), b.clone().sub(tick)];
  const geo = new THREE.BufferGeometry().setFromPoints(segs);
  const ln = new THREE.LineSegments(geo, mat); ln.renderOrder = 9; grp.add(ln);
  const sp = labelSprite(text, L); sp.position.copy(a).add(b).multiplyScalar(0.5).add(off); grp.add(sp);
}
function buildDims(obj, k) {
  const d = DIMS[k]; if (!d) return null;
  const s = obj.userData.size, x = s.x / 2, y = s.y / 2, z = s.z / 2, o = Math.max(s.x, s.z) * 0.06, L = Math.max(s.x, s.y, s.z) * 0.045;
  const g = new THREE.Group(), V = (a, b, c) => new THREE.Vector3(a, b, c), f = n => n.toLocaleString('en-US') + ' mm';
  const sw = !!d[4], tx = sw ? 'D ' + f(d[1]) : 'W ' + f(d[0]), tz = sw ? 'W ' + f(d[0]) : 'D ' + f(d[1]);
  dimLine(V(-x, -y, z + o), V(x, -y, z + o), V(0, 0, o * 0.4), L, tx, g, V(0, -L * 0.9, o * 0.6));
  dimLine(V(x + o, -y, -z), V(x + o, -y, z), V(o * 0.4, 0, 0), L, tz, g, V(o * 0.9, -L * 0.9, 0));
  dimLine(V(x + o, -y, z + o), V(x + o, y, z + o), V(o * 0.4, 0, 0), L, 'H ' + f(d[2]), g, V(o * 0.4 + L * 2.6, y - L * 0.8, 0));
  return g;
}
function refreshDims() {
  const b = document.getElementById('v3dDimBtn'); if (b) b.classList.toggle('on', dimOn);
  if (!current) return;
  const k = document.getElementById('v3dName').textContent;
  if (current.userData.dims && current.userData.dimsLang !== currentLangSafe()) { current.remove(current.userData.dims); current.userData.dims = null; }
  if (dimOn && !current.userData.dims) { current.userData.dims = buildDims(current, k); current.userData.dimsLang = currentLangSafe(); if (current.userData.dims) { current.userData.dims.traverse(o => o.layers.set(1)); current.add(current.userData.dims); } }
  if (current.userData.dims) current.userData.dims.visible = dimOn;
  const kg = document.getElementById('v3dKg'), d = DIMS[k];
  if (kg) { kg.style.display = d ? '' : 'none'; if (d) kg.textContent = '⚖ ' + ((typeof T3 === 'function') ? T3('약 ', 'Approx. ', '约 ') : '') + d[3].toLocaleString('en-US') + ' kg'; }
}
function currentLangSafe() { try { return currentLang; } catch (e) { return 'ko'; } }
window.toggleDims3D = function () { dimOn = !dimOn; refreshDims(); };
// ---------- 포인트 뷰 ----------
let fly = null;
function renderViews(k) {
  const box = document.getElementById('v3dViews'); if (!box) return;
  const vs = VIEWS[k] || [], L = currentLangSafe();
  box.innerHTML = vs.map((v, i) => `<button class="v3d-view" onclick="view3D(${i})">${v[L] || v.ko}</button>`).join('');
  box.style.display = vs.length ? '' : 'none';
}
window.view3D = function (i) {
  const k = document.getElementById('v3dName').textContent, v = (VIEWS[k] || [])[i]; if (!v || !current) return;
  const off = current.userData.center, T = new THREE.Vector3(...v.t).sub(off), P = T.clone().add(new THREE.Vector3(...v.c));
  controls.autoRotate = false; idleT = performance.now() + 60000;
  fly = { t0: performance.now(), p0: camera.position.clone(), q0: controls.target.clone(), p1: P, q1: T };
  if (v.open !== undefined) setCover(v.open ? 1 : 0);
  if (v.hide) current.userData.pivots.forEach(p => p.pv.visible = false);
  document.querySelectorAll('.v3d-view').forEach((b, j) => b.classList.toggle('on', j === i));
};
function stepFly() {
  if (!fly) return;
  const u = Math.min((performance.now() - fly.t0) / 1400, 1), e = u < 0.5 ? 4 * u ** 3 : 1 - Math.pow(-2 * u + 2, 3) / 2;
  camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.q0, fly.q1, e);
  if (u >= 1) fly = null;
}
window.reset3D = function () {
  document.querySelectorAll('.v3d-view').forEach(b => b.classList.remove('on')); fly = null;
  if (current) current.userData.pivots.forEach(p => p.pv.visible = true);
  setCover(0);
  if (!home) return; camera.position.copy(home); controls.target.set(0, 0, 0); controls.autoRotate = true; controls.update();
};
window.close3D = function () {
  document.getElementById('viewer3d').classList.remove('show');
  cancelAnimationFrame(raf);
};
window.refreshDims3D = () => { refreshDims(); try { renderViews(document.getElementById('v3dName').textContent); } catch (e) {} };
