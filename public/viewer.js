import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildRoom } from './room.js';
import { createFloor, createMap } from './wayfinding.js';

export function createViewer(host, { onMode, onPick, onError, mapCanvas, onWalking }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe2dfd6);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  host.append(renderer.domElement);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', 'Interactive three-dimensional Mera Kapda boutique');
  canvas.tabIndex = 0;

  const room = buildRoom(scene);
  const floor = createFloor([
    ...room.obstacles,
    // Reserve walking clearance for the face-out displays, including during live uploads.
    {minX:-2.32,maxX:-2.07,minZ:-2.0,maxZ:2.65},
    {minX:2.07,maxX:2.32,minZ:-2.0,maxZ:2.65},
    {minX:-.65,maxX:.65,minZ:-1.0,maxZ:.72},
    {minX:-.88,maxX:-.72,minZ:5.98,maxZ:6.85},
    {minX:.72,maxX:.88,minZ:5.98,maxZ:6.85}
  ]);
  if (!scene.environment) {
    const studio = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(studio, 0.035);
    scene.environment = env.texture;
    studio.dispose();
    pmrem.dispose();
  }
  const camera = new THREE.PerspectiveCamera(38, 1, .035, 130);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = false;
  controls.minDistance = 7;
  controls.maxDistance = 62;
  controls.minPolarAngle = .15;
  controls.maxPolarAngle = 1.31;
  controls.rotateSpeed = .55;
  controls.zoomSpeed = .8;
  const display = new THREE.Group();
  display.name = 'Published garments';
  scene.add(display);
  const loader = new GLTFLoader();
  const held = new Set();
  const pointer = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  let mode = 'overview', yaw = 0, pitch = 0, drag = null, frame = 0, dirty = true;
  let lastTime = 0, epoch = 0, referenceAngle = false, needsFirstFit = true;
  const entries = new Map();
  let trail = [], selectedId = null;
  const drawMap = createMap(mapCanvas, goTo);
  const destination = new THREE.Mesh(new THREE.RingGeometry(.105,.136,40),
    new THREE.MeshBasicMaterial({color:0x556b43,transparent:true,opacity:.88,depthWrite:false}));
  destination.rotation.x = -Math.PI/2;
  destination.visible = false;
  scene.add(destination);

  function stop() {
    held.clear();
    if (!trail.length && !destination.visible) return;
    trail = [];
    destination.visible = false;
    onWalking(false);
    invalidate();
  }
  function goTo(goal) {
    if (mode !== 'walk') return;
    stop();
    const path = floor.route(camera.position,goal);
    if (!path.length) { onError('Choose an open spot in an aisle.'); return; }
    selectedId = null;
    trail = path;
    destination.position.set(goal.x,.014,goal.z);
    destination.visible = true;
    onWalking(true);
    onMode('walk','');
    invalidate();
  }
  function followPath(dt) {
    const next = trail[0];
    const dx = next.x - camera.position.x, dz = next.z - camera.position.z;
    const distance = Math.hypot(dx,dz);
    const delta = Math.atan2(-dx,-dz)-yaw;
    const turn = Math.atan2(Math.sin(delta),Math.cos(delta));
    yaw += THREE.MathUtils.clamp(turn,-3.65*dt,3.65*dt);
    pitch += (-.105-pitch)*(1-Math.exp(-5*dt));
    const step = 1.9*dt*Math.max(.12,Math.cos(turn));
    if (step >= distance) {
      camera.position.x=next.x; camera.position.z=next.z;
      trail.shift();
      if (!trail.length) stop();
    } else {
      camera.position.x+=step*dx/distance;
      camera.position.z+=step*dz/distance;
    }
    updateLook();
  }
  function updatePins() {
    const width=host.clientWidth, height=host.clientHeight;
    for (const holder of entries.values()) {
      const {pin,center,front,catalogItem}=holder.userData;
      const offset=camera.position.clone().sub(center);
      const length=offset.length();
      const point=center.clone().project(camera);
      pin.hidden=mode!=='walk' || length>2.65 || offset.dot(front)<.26*length ||
        point.z<0 || point.z>1 || Math.abs(point.x)>.91 || Math.abs(point.y)>.81;
      if(pin.hidden) continue;
      pin.style.left=((point.x+1)*.5*width)+'px';
      pin.style.top=((1-point.y)*.5*height)+'px';
      pin.classList.toggle('selected',selectedId===catalogItem.id);
    }
  }

  function invalidate() {
    dirty = true;
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function paint(time) {
    frame = 0;
    const dt = Math.min((time - lastTime) / 1000, .14);
    lastTime = time;
    if (mode === 'walk' && held.size) advance(dt);
    if (mode === 'walk' && trail.length) followPath(dt);
    if (dirty) {
      renderer.render(scene, camera);
      updatePins();
      if(mode==='walk' && !mapCanvas.hidden) drawMap(camera.position,yaw,trail);
      dirty = false;
    }
    if (mode === 'walk' && (held.size || trail.length)) invalidate();
  }
  function homePose(faceFront = false) {
    referenceAngle = faceFront;
    const target = new THREE.Vector3(0, 1.12, .0);
    const direction = faceFront ? new THREE.Vector3(0, 1.67, 1) : new THREE.Vector3(.90, 1.48, 1.22);
    direction.normalize();
    camera.fov = faceFront ? 28 : 33;
    camera.updateProjectionMatrix();
    controls.target.copy(target);
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0),direction).normalize();
    const up = new THREE.Vector3().crossVectors(direction,right).normalize();
    const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov * .5));
    let distance = 0;
    for (const x of [-3.28,3.28]) for (const y of [-.28,3.43]) for (const z of [-7.02,7.02]) {
      const point = new THREE.Vector3(x,y,z).sub(target);
      const offset = point.dot(direction);
      distance = Math.max(distance, offset + Math.abs(point.dot(up)) / (slope*.86), offset + Math.abs(point.dot(right)) / (camera.aspect*slope*.86));
    }
    camera.position.copy(target).addScaledVector(direction,distance);
    camera.lookAt(target); controls.update(); invalidate();
  }
  function resize() {
    const {width,height} = host.getBoundingClientRect();
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    if (mode === 'overview' && needsFirstFit) homePose(referenceAngle);
    invalidate();
  }
  new ResizeObserver(resize).observe(host);
  controls.addEventListener('change', invalidate);
  controls.addEventListener('start', () => { needsFirstFit = false; });
  function overview(faceFront = true) {
    stop(); selectedId=null; drag = null; mode = 'overview'; needsFirstFit = true;
    controls.enabled = true; room.setView('overview');
    renderer.shadowMap.needsUpdate = true;
    homePose(faceFront); onMode(mode, ''); invalidate();
  }
  function updateLook() {
    camera.rotation.order = 'YXZ';
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    invalidate();
  }
  function walk(category, product) {
    stop(); selectedId=product?.id ?? null; drag = null; controls.enabled = false; mode = 'walk'; room.setView('walk');
    renderer.shadowMap.needsUpdate = true;
    camera.fov = 68; camera.updateProjectionMatrix();
    camera.position.set(.0, 1.57, 6.18);
    yaw = .05; pitch = -.035;
    if (category) {
      const zone = room.zones.find(entry => entry.category === category);
      const place = product ? room.getPlacement(category,product.slot) : null;
      if (zone || place) {
        const aim = entries.get(selectedId)?.userData.center || place || zone;
        const side = aim.x < 0 ? -1 : 1;
        const table = category==='accessories' && Math.abs(aim.x)<.4;
        let x = side*1.46, z = aim.z + .54;
        if (table) { x=.91; z=aim.z+1.12; }
        else if (place) {
          x = side * (category==='bottoms' ? 1.7 : 1.05);
          z = aim.z+.035;
        }
        camera.position.set(x,1.57,z);
        const dx = aim.x - camera.position.x, dz = aim.z - z;
        yaw = Math.atan2(-dx,-dz);
        const focusHeight=aim.y ?? (table?1.04:1.23);
        pitch = Math.atan2(focusHeight - camera.position.y,Math.hypot(dx,dz));
      }
    }
    updateLook(); onMode(mode,category || ''); canvas.focus({preventScroll:true});
  }
  function advance(dt) {
    const forward = Number(held.has('KeyW')||held.has('ArrowUp')) - Number(held.has('KeyS')||held.has('ArrowDown'));
    const side = Number(held.has('KeyD')) - Number(held.has('KeyA'));
    yaw += (Number(held.has('ArrowLeft'))-Number(held.has('ArrowRight'))) * 1.55 * dt;
    const scale = (held.has('ShiftLeft') || held.has('ShiftRight') ? 2.65 : 1.65) * dt / Math.max(1, Math.hypot(forward,side));
    const dx = (-Math.sin(yaw)*forward + Math.cos(yaw)*side)*scale;
    const dz = (-Math.cos(yaw)*forward - Math.sin(yaw)*side)*scale;
    const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.075));
    for(let i=0;i<steps;i++){
      if (!floor.blocked(camera.position.x+dx/steps,camera.position.z)) camera.position.x += dx/steps;
      if (!floor.blocked(camera.position.x,camera.position.z+dz/steps)) camera.position.z += dz/steps;
    }
    updateLook();
  }
  const keys = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','ShiftLeft','ShiftRight']);
  window.addEventListener('keydown', e => {
    if (mode !== 'walk' || document.querySelector('dialog[open]') || !keys.has(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (trail.length) stop();
    if (!held.size) lastTime=performance.now();
    selectedId=null;
    e.preventDefault(); held.add(e.code); invalidate();
  });
  window.addEventListener('keyup', e => held.delete(e.code));
  window.addEventListener('blur', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  new MutationObserver(invalidate).observe(mapCanvas,{attributes:true,attributeFilter:['hidden']});
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    drag = { id:e.pointerId, x:e.clientX, y:e.clientY, startX:e.clientX, startY:e.clientY };
    if (mode === 'walk') canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId || mode !== 'walk') return;
    if(trail.length) stop();
    yaw -= (e.clientX-drag.x)*.0042;
    pitch = THREE.MathUtils.clamp(pitch-(e.clientY-drag.y)*.0042,-1.22,1.20);
    drag.x = e.clientX; drag.y = e.clientY; updateLook();
  });
  canvas.addEventListener('pointerup', e => {
    if (!drag || drag.id !== e.pointerId) return;
    const tapped = Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<5;
    drag = null;
    if (!tapped || mode !== 'walk') return;
    const rect = canvas.getBoundingClientRect();
    pointer.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    ray.setFromCamera(pointer,camera);
    const surfaces=[];
    room.root.traverseVisible(obj=>{if(obj.isMesh && !obj.material.transparent)surfaces.push(obj);});
    const hit = ray.intersectObjects([...surfaces,...display.children],true)[0];
    if (!hit) return;
    if (hit.object.material.name==='Polished cream marble') {
      goTo({x:hit.point.x,z:hit.point.z});
      return;
    }
    let obj = hit.object;
    while (obj && !obj.userData.catalogItem) obj = obj.parent;
    if (obj) onPick(obj.userData.catalogItem);
  });
  canvas.addEventListener('pointercancel', () => { drag=null; });
  function zoom(multiplier) {
    const direction = camera.position.clone().sub(controls.target);
    const distance = THREE.MathUtils.clamp(direction.length()*multiplier,controls.minDistance,controls.maxDistance);
    camera.position.copy(controls.target).addScaledVector(direction.normalize(),distance);
    needsFirstFit = false; controls.update(); invalidate();
  }
  function disposeObject(obj) {
    obj.traverse(n => {
      if (!n.isMesh) return;
      n.geometry.dispose();
      for (const m of [].concat(n.material)) {
        m.map?.dispose(); m.dispose();
      }
    });
  }
  async function setProducts(products) {
    const currentEpoch = ++epoch;
    const current = new Map(products.map(p=>[p.id,p]));
    for (const [id,obj] of entries) {
      const updated=current.get(id), previous=obj.userData.catalogItem;
      if (updated && updated.modelUrl===previous.modelUrl && updated.slot===previous.slot && updated.category===previous.category) continue;
      obj.userData.pin.remove();
      display.remove(obj); disposeObject(obj); entries.delete(id);
    }
    const failed = [];
    await Promise.all(products.map(async product => {
      if (entries.has(product.id)) return;
      try {
        const {scene:asset} = await loader.loadAsync(product.modelUrl);
        if (currentEpoch !== epoch) { disposeObject(asset); return; }
        const place = room.getPlacement(product.category,product.slot);
        if (!place) { disposeObject(asset); return; }
        const bounds = new THREE.Box3().setFromObject(asset);
        const size = bounds.getSize(new THREE.Vector3()), mid = bounds.getCenter(new THREE.Vector3());
        const factor = Math.min(place.width/size.x,place.height/size.y,place.depth/Math.max(size.z,.001));
        asset.scale.multiplyScalar(factor);
        const topAlign = product.category === 'accessories' ? 0 : place.height - size.y*factor;
        asset.position.set(-mid.x*factor,topAlign-bounds.min.y*factor,-mid.z*factor);
        const holder = new THREE.Group(); holder.add(asset);
        holder.position.set(place.x,place.y,place.z); holder.rotation.y = place.rotationY;
        holder.userData.catalogItem=product; holder.name=product.name;
        holder.userData.center=new THREE.Box3().setFromObject(holder).getCenter(new THREE.Vector3());
        holder.userData.front=new THREE.Vector3(0,0,1).applyQuaternion(holder.quaternion);
        const pin=document.createElement('button'),label=document.createElement('span');
        pin.className='piece-pin'; pin.textContent='+'; pin.hidden=true;
        label.textContent=product.name;
        pin.setAttribute('aria-label','Inspect '+product.name);
        pin.append(label);pin.onclick=()=>onPick(product);
        holder.userData.pin=pin;
        host.append(pin);
        display.add(holder); entries.set(product.id,holder);
      } catch (err) { console.error('Could not display garment',product.name,err); failed.push(product.name); }
    }));
    if (currentEpoch !== epoch) return false;
    room.setProductSlots(products.filter(p => entries.has(p.id)));
    renderer.shadowMap.needsUpdate = true;
    if (failed.length) onError('A garment could not be displayed yet. The store will retry.');
    invalidate();
    return failed.length===0;
  }
  room.ready.then(invalidate).catch(err=>{console.error('Room artwork',err);onError('Some room textures could not be loaded.');});
  resize(); overview(); 
  return { overview, walk, zoom, setProducts, stop, hold:(key,value)=>{
    if(value) {
      if(trail.length) stop();
      selectedId=null;
      held.add(key);
    } else held.delete(key);
    invalidate();
  }, get mode(){return mode;} };
}
