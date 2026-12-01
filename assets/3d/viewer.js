import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const MODELS = {
  NLM100: { url: 'assets/3d/nlm100.glb?v=2', az: 305, el: 14 },
  NH8000: { url: 'assets/3d/nh8000.glb?v=3', az: 25, el: 16 },
};
let renderer, scene, camera, controls, current, raf, holder, home, idleT = 0;
const cache = {};
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const steel = new THREE.MeshStandardMaterial({ color: 0xb9c0c9, metalness: 0.88, roughness: 0.3, envMapIntensity: 0.85 });

function init() {
  holder = document.getElementById('v3dCanvas');
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.85;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  holder.appendChild(renderer.domElement);
  scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xdfefff, 0x1a2436, 0.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(3, 5, 4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fdfff, 0.8); rim.position.set(-4, 2, -3); scene.add(rim);
  camera = new THREE.PerspectiveCamera(32, 1, 0.01, 200);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
  controls.autoRotate = true; controls.autoRotateSpeed = 0.9;
  controls.addEventListener('start', () => { controls.autoRotate = false; idleT = performance.now(); });
  controls.addEventListener('end', () => { idleT = performance.now(); });
  new ResizeObserver(resize).observe(holder);
}
function resize() {
  if (!renderer) return;
  const w = holder.clientWidth, h = holder.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
function shadowDisc(r) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r, r), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; return m;
}
function frame(cfg, size) {
  const R = size.length() * 0.5;
  const dist = R / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.82;
  const az = THREE.MathUtils.degToRad(cfg.az), el = THREE.MathUtils.degToRad(cfg.el);
  home = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist);
  camera.position.copy(home); controls.target.set(0, 0, 0);
  controls.minDistance = dist * 0.35; controls.maxDistance = dist * 1.6; controls.update();
}
function setStatus(t) { const s = document.getElementById('v3dStatus'); if (s) { s.textContent = t || ''; s.style.display = t ? 'flex' : 'none'; } }

function loop() {
  raf = requestAnimationFrame(loop);
  if (!controls.autoRotate && performance.now() - idleT > 6000) controls.autoRotate = true;
  controls.update(); renderer.render(scene, camera);
}

window.open3D = function (key) {
  const cfg = MODELS[key]; if (!cfg) return;
  document.getElementById('viewer3d').classList.add('show');
  document.getElementById('v3dName').textContent = key;
  if (!renderer) init();
  resize();
  if (current) { scene.remove(current); current = null; }
  controls.autoRotate = true;
  const show = (obj) => {
    current = obj; scene.add(obj); frame(cfg, obj.userData.size); setStatus('');
  };
  if (cache[key]) show(cache[key]);
  else {
    setStatus(window.T3 ? T3('3D 모델 불러오는 중…', 'Loading 3D model…', '正在加载3D模型…') : 'Loading…');
    loader.load(cfg.url, g => {
      const o = g.scene;
      o.traverse(n => { if (n.isMesh && n.material) { const m = n.material; m.envMapIntensity = m.metalness > 0.5 ? 0.9 : 0.6; if (m.transparent) { m.depthWrite = false; n.renderOrder = 2; } } });
      const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
      const grp = new THREE.Group(); o.position.sub(c); grp.add(o);
      const sh = shadowDisc(Math.max(s.x, s.z) * 1.5); sh.position.y = -s.y / 2 - 0.001; grp.add(sh);
      grp.userData.size = s; cache[key] = grp;
      if (document.getElementById('v3dName').textContent === key) show(grp);
    }, undefined, () => setStatus(window.T3 ? T3('3D 모델을 불러오지 못했습니다', 'Could not load the 3D model', '无法加载3D模型') : 'Error'));
  }
  cancelAnimationFrame(raf); loop();
};
window.reset3D = function () {
  if (!home) return; camera.position.copy(home); controls.target.set(0, 0, 0); controls.autoRotate = true; controls.update();
};
window.close3D = function () {
  document.getElementById('viewer3d').classList.remove('show');
  cancelAnimationFrame(raf);
};
