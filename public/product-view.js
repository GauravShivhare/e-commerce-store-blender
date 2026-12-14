import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export async function displayGarment(host, url, signal) {
  const model = await new GLTFLoader().loadAsync(url);
  const object = model.scene;
  const release = () => object.traverse(n => {
    if (!n.isMesh) return;
    n.geometry.dispose();
    for(const material of [].concat(n.material)){material.map?.dispose();material.dispose();}
  });
  if (signal.aborted) { release(); return; }
  const renderer = new THREE.WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();scene.background=new THREE.Color(0xe6e3d9);
  scene.add(object,new THREE.HemisphereLight(0xfff8eb,0xc8bcb0,1.35));
  const key=new THREE.DirectionalLight(0xffffff,1.95);key.position.set(-2,3,3);scene.add(key);
  const size=new THREE.Box3().setFromObject(object);
  const center=size.getCenter(new THREE.Vector3());
  const radius=Math.max(size.getBoundingSphere(new THREE.Sphere()).radius,.1);
  const camera=new THREE.PerspectiveCamera(35,1,radius*.015,radius*24);
  const controls=new OrbitControls(camera,renderer.domElement);
  controls.target.copy(center);controls.enablePan=false;
  controls.minDistance=radius*1.3;controls.maxDistance=radius*9;
  const draw=()=>renderer.render(scene,camera);
  renderer.domElement.setAttribute('aria-label','3D garment preview. Drag to rotate.');
  host.replaceChildren(renderer.domElement);
  function fit(){
    const width=host.clientWidth,height=host.clientHeight;
    if(!width||!height) return;
    renderer.setSize(width,height,false);camera.aspect=width/height;
    const distance=radius*1.09/Math.sin(THREE.MathUtils.degToRad(camera.fov/2))/Math.min(1,camera.aspect);
    camera.position.copy(center).add(new THREE.Vector3(.20,.035,1).normalize().multiplyScalar(distance));
    camera.updateProjectionMatrix();controls.update();draw();
  }
  controls.addEventListener('change',draw);
  const resize=new ResizeObserver(fit);resize.observe(host);fit();
  signal.addEventListener('abort',()=>{
    resize.disconnect();controls.dispose();release();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();
  },{once:true});
}
