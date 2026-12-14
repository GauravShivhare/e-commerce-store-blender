import * as THREE from 'three';

// Dimensions are in metres. The reference photograph looks down the positive-Z entrance.
const HALF_WIDTH = 2.99;
const HALF_LENGTH = 6.85;
const HEIGHT = 3.05;
const PI = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const identity = new THREE.Quaternion();
const unit = V(1, 1, 1);
const up = V(0, 1, 0);
const cube = new THREE.BoxGeometry(1, 1, 1);
const cylinder = new THREE.CylinderGeometry(1, 1, 1, 10);
const ball = new THREE.SphereGeometry(1, 10, 7);
const flat = new THREE.PlaneGeometry(1, 1);
const horizontal = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -PI / 2);
const axisY = angle => new THREE.Quaternion().setFromAxisAngle(up, angle);

function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Merge repeated details within each independently selectable architectural assembly.
// This preserves local coordinates and names in a review export and keeps draw calls low.
class Assembly {
  constructor(name, parent) {
    this.group = new THREE.Group();
    this.group.name = name;
    parent.add(this.group);
    this.parts = new Map();
  }
  add(geometry, material, position, size = unit, rotation = identity) {
    const matrix = new THREE.Matrix4().compose(position, rotation, size);
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push([geometry, matrix]);
  }
  box(x, y, z, w, h, d, material, yaw = 0) {
    this.add(cube, material, V(x,y,z), V(w,h,d), axisY(yaw));
  }
  sphere(x, y, z, rx, ry, rz, material) {
    this.add(ball, material, V(x,y,z), V(rx,ry,rz));
  }
  rod(a, b, radius, material) {
    const axis = b.clone().sub(a);
    this.add(cylinder, material, a.clone().lerp(b,.5), V(radius,axis.length(),radius),
      new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()));
  }
  line(points, radius, material) {
    for (let i=1; i<points.length; i++) this.rod(points[i-1],points[i],radius,material);
  }
  finish() {
    const v = new THREE.Vector3();
    for (const [mat, parts] of this.parts) {
      let vertices = 0, triangles = 0;
      for (const [geo] of parts) {
        vertices += geo.attributes.position.count;
        triangles += geo.index ? geo.index.count : geo.attributes.position.count;
      }
      const pos = new Float32Array(vertices*3), norm = new Float32Array(vertices*3);
      const uv = new Float32Array(vertices*2);
      const indices = vertices>65535 ? new Uint32Array(triangles) : new Uint16Array(triangles);
      let start=0, at=0;
      for (const [geo,matrix] of parts) {
        const p=geo.attributes.position, n=geo.attributes.normal, u=geo.attributes.uv;
        const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
        for(let i=0;i<p.count;i++) {
          v.fromBufferAttribute(p,i).applyMatrix4(matrix).toArray(pos,(start+i)*3);
          if(n) v.fromBufferAttribute(n,i).applyNormalMatrix(normalMatrix).toArray(norm,(start+i)*3);
          if(u) { uv[(start+i)*2]=u.getX(i); uv[(start+i)*2+1]=u.getY(i); }
        }
        const count=geo.index ? geo.index.count:p.count;
        for(let i=0;i<count;i++) indices[at++]=start+(geo.index ? geo.index.getX(i):i);
        start+=p.count;
      }
      const meshGeo=new THREE.BufferGeometry();
      meshGeo.setAttribute('position',new THREE.BufferAttribute(pos,3));
      meshGeo.setAttribute('normal',new THREE.BufferAttribute(norm,3));
      meshGeo.setAttribute('uv',new THREE.BufferAttribute(uv,2));
      meshGeo.setIndex(new THREE.BufferAttribute(indices,1));
      meshGeo.computeBoundingSphere();
      const mesh=new THREE.Mesh(meshGeo,mat);
      mesh.name=this.group.name+' · '+mat.name;
      mesh.castShadow=!mat.transparent; mesh.receiveShadow=true;
      this.group.add(mesh);
    }
    this.parts.clear();
    return this.group;
  }
}

function lathe(rows, segments=16, wave=0, seed=0) {
  // [height, radius x, radius z, x offset, z offset]; folds follow the hanging axis.
  const p=[], uv=[], ix=[];
  for(let j=0;j<rows.length;j++){
    const [y,rx,rz,cx=0,cz=0]=rows[j];
    for(let i=0;i<=segments;i++){
      const a=i*2*PI/segments, c=Math.cos(a), s=Math.sin(a);
      const fold=1+wave*(.65*Math.sin(6*a+seed+.45*j/rows.length)+.35*Math.sin(9*a-seed));
      p.push(cx+rx*c*fold,y,cz+rz*s*fold);
      uv.push(i/segments,j/(rows.length-1));
    }
  }
  for(let j=0;j<rows.length-1;j++)for(let i=0;i<segments;i++){
    const a=j*(segments+1)+i,b=a+1,c=a+segments+1,d=c+1;
    ix.push(a,c,b,b,c,d);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(ix); geometry.computeVertexNormals(); return geometry;
}

function surface(points, indices) {
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function roundedDeck(batch,x,y,z,w,h,d,r,mat) {
  const s=new THREE.Shape(), l=-w/2,b=-d/2,R=w/2,t=d/2;
  s.moveTo(l+r,b);s.lineTo(R-r,b);s.quadraticCurveTo(R,b,R,b+r);
  s.lineTo(R,t-r);s.quadraticCurveTo(R,t,R-r,t);s.lineTo(l+r,t);
  s.quadraticCurveTo(l,t,l,t-r);s.lineTo(l,b+r);s.quadraticCurveTo(l,b,l+r,b);
  const g=new THREE.ExtrudeGeometry(s,{depth:h,bevelEnabled:false,curveSegments:4});
  batch.add(g,mat,V(x,y-h/2,z),unit,horizontal);
}

function materials() {
  const manager=new THREE.LoadingManager();
  const ready=new Promise((resolve,reject)=>{
    manager.onLoad=resolve;
    manager.onError=url=>reject(new Error('Could not load boutique material '+url));
  });
  const loader=new THREE.TextureLoader(manager);
  const image = name => {
    const t=loader.load(new URL('./art/'+name,import.meta.url).href);
    t.name=name; t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=8;
    return t;
  };
  const make=(name,color,roughness=.65,metalness=0,extra={})=>{
    const m=new THREE.MeshStandardMaterial({color,roughness,metalness,...extra});m.name=name;return m;
  };
  const stoneMap=image('honed-travertine.jpg');
  stoneMap.wrapS=stoneMap.wrapT=THREE.RepeatWrapping;
  const wordmark=new THREE.MeshStandardMaterial({map:image('boutique-wordmark.png'),roughness:.55,metalness:.01});
  wordmark.name='Silkscreen wordmark';
  const m={
    wall:make('Warm lime plaster',0xe9e1d2,.87),
    cap:make('Ivory cut edge',0xf5eee0,.70),
    base:make('Limestone foundation',0x817869,.8),
    floor:make('Polished cream marble',0xece6df,.21,.048,{map:image('boutique-stone-floor.jpg')}),
    stone:make('Honed countertop stone',0xf4eee6,.36,.025,{map:stoneMap}),
    gold:make('Brushed champagne brass',0xb28d4d,.25,.73),
    glint:make('Polished gold bead',0xf0cb85,.15,.82),
    darkGold:make('Antique brass',0x705539,.46,.62),
    wood:make('Smoked oak',0x66503b,.55),
    oak:make('Honey oak fluting',0x987d5e,.61),
    oakLight:make('Natural oak fluting',0xb89f7d,.68),
    ebony:make('Charcoal lacquer',0x191816,.39,.25),
    screen:make('Monitor glass',0x2c3030,.18,.20),
    glass:make('Clear architectural glazing',0xcbd9cf,.12,.15,{transparent:true,opacity:.13,depthWrite:false,side:THREE.DoubleSide}),
    smokedGlass:make('Smoked entry glazing',0x514f48,.19,.18,{transparent:true,opacity:.43,depthWrite:false,side:THREE.DoubleSide}),
    ceramic:make('Unglazed porcelain',0xe8dfcb,.65),
    earth:make('Potting soil',0x342e23,.98),
    leaf:make('Olive foliage',0x34472a,.58,0,{side:THREE.DoubleSide}),
    leafLight:make('Sage foliage',0x596b37,.61,0,{side:THREE.DoubleSide}),
    leafDark:make('Deep myrtle foliage',0x20301c,.65,0,{side:THREE.DoubleSide}),
    flower:make('Gardenia petals',0xf2eada,.66,0,{side:THREE.DoubleSide}),
    stripe:make('Silk piping',0xa78a6a,.63),
    binding:make('Espresso edge paint',0x332b24,.47),
    caramel:make('Saddle leather',0x987252,.46,.02),
    leather:make('Black grained leather',0x211e1b,.35,.035),
    clay:make('Putty leather',0xae9783,.49),
    curtain:make('Taupe fitting room linen',0x675847,.89,0,{side:THREE.DoubleSide}),
    stool:make('Bone bouclé',0xc9b89a,.93),
    backdrop:make('Gallery plinth ground',0x978f85,.92),
    glow:make('Warm opal diffuser',0xffebc2,.35,0,{emissive:0xffcf88,emissiveIntensity:3.5}),
    wordmark
  };
  m.fabric=[0xe3d5bf,0xc9b499,0x94765b,0x67554a,0x231e1b,0x121214,0xeae1d3,0xc3a38d,0x856e64,0xaf8a86,0xafaf9f,0x725340].map(
    (c,i)=>make('Hanging fabric '+String(i+1).padStart(2,'0'),c,.92,.01,{side:THREE.DoubleSide}));
  const environment=image('gallery-reflections.jpg');environment.mapping=THREE.EquirectangularReflectionMapping;
  return {m,environment,ready};
}

function boxFrame(a,cx,cy,cz,w,h,d,t,mat,includeCross=true) {
  for(const dx of [-1,1]) for(const dz of [-1,1])
    a.box(cx+dx*w/2,cy,cz+dz*d/2,t,h,t,mat);
  for(const dy of includeCross ? [-1,1]:[1]){
    for(const dx of [-1,1])a.box(cx+dx*w/2,cy+dy*h/2,cz,t,t,d+t,mat);
    for(const dz of [-1,1])a.box(cx,cy+dy*h/2,cz+dz*d/2,w+t,t,t,mat);
  }
}

function shell(root,m) {
  const a = new Assembly('Shell | ivory perimeter and marble field',root);
  a.box(0,-.14,0,6.30,.28,14.02,m.base);
  a.add(flat,m.floor,V(0,.004,0),V(5.98,13.70,1),horizontal);
  for(const side of [-1,1]){
    a.box(side*(HALF_WIDTH+.08),HEIGHT/2,0,.16,HEIGHT,14.02,m.wall);
    a.box(side*(HALF_WIDTH+.08),HEIGHT+.008,0,.16,.016,14.02,m.cap);
    a.box(side*(HALF_WIDTH-.009),.057,0,.026,.114,13.70,m.stone);
  }
  a.box(0,HEIGHT/2,-HALF_LENGTH-.08,5.98,HEIGHT,.16,m.wall);
  a.box(0,HEIGHT+.008,-HALF_LENGTH-.08,6.30,.016,.16,m.cap);
  a.finish();
  const f=new Assembly('Shopfront | recessed double entrance and sidelights',root);
  for(const side of [-1,1]){
    f.box(side*2.754,1.525,6.83,.472,HEIGHT,.36,m.wall);
    f.box(side*2.754,HEIGHT+.008,6.83,.472,.016,.36,m.cap);
    f.box(side*1.647,1.245,6.78,1.56,2.37,.026,m.glass);
    f.box(side*1.647,.051,6.78,1.64,.102,.15,m.ebony);
    f.box(side*2.46,1.48,6.78,.12,2.96,.16,m.ebony);
    f.box(side*.836,1.48,6.78,.09,2.96,.15,m.ebony);
    f.box(side*1.647,2.47,6.78,1.64,.085,.14,m.ebony);
    f.box(side*1.647,2.73,6.78,1.56,.45,.022,m.glass);
    f.box(side*1.163,2.724,6.788,.062,.447,.10,m.ebony);
  }
  f.box(0,2.98,6.78,5.04,.15,.18,m.ebony);
  f.box(0,2.5,6.78,1.65,.08,.13,m.ebony);
  f.box(0,2.74,6.78,1.61,.4,.022,m.glass);
  f.box(0,.013,6.79,1.67,.026,.23,m.darkGold);
  f.finish();
  // Leaves are closed for the reference elevation and pivot inward upon entering.
  const doors=[];
  for(const s of [-1,1]) {
    const door=new Assembly('Entrance leaf '+(s<0?'left':'right'),root);
    const c=-s*.399;
    door.box(c,1.24,0,.788,2.43,.019,m.smokedGlass);
    for(const bx of [c-.387,c+.387])door.box(bx,1.24,0,.032,2.43,.054,m.ebony);
    for(const y of [.035,2.443])door.box(c,y,0,.797,.061,.064,m.ebony);
    door.rod(V(-s*.702,.92,.046),V(-s*.702,1.32,.046),.013,m.darkGold);
    const group=door.finish();group.position.set(s*.804,0,6.78);doors.push([s,group]);
  }
  return doors;
}

function plant(a,x,base,z,h,seed,m,flowering=false) {
  const r=random(seed), potH=h*(flowering?.34:.32), potR=h*(flowering?.19:.135);
  const origin=V(x,base,z);
  a.add(lathe([[0,0,0],[.012,potR*.73,potR*.73],[potH*.12,potR*.78,potR*.78],
    [potH*.88,potR,potR],[potH,potR*.98,potR*.98],[potH,potR*.88,potR*.88],
    [potH*.92,potR*.85,potR*.85]],24),m.ceramic,origin);
  a.add(cylinder,m.earth,V(x,base+potH*.94,z),V(potR*.88,.012,potR*.88));
  const stemBase=V(x,base+potH*.93,z);
  for(let i=0;i<(flowering?13:27);i++) {
    const angle=i*2.39996+r()*.23,cs=Math.cos(angle),sn=Math.sin(angle);
    const height=h*(.26+.39*r()), reach=h*(.035+.20*r());
    const start=stemBase.clone().add(V(cs*potR*r()*.35,0,sn*potR*r()*.35));
    const mid=start.clone().add(V(cs*reach*.34,height*.58,sn*reach*.34));
    const end=start.clone().add(V(cs*reach,height,sn*reach));
    a.line([start,mid,end],h*.0055,m.leafDark);
    const side=V(-sn,0,cs);
    for(let j=0;j<(flowering?3:4);j++){
      const t=.40+j*.19, center=start.clone().lerp(end,t);
      const ang=angle+((j%2)*2-1)*(.32+r()*.48);
      const dir=V(Math.cos(ang),0,Math.sin(ang));
      const cross=V(-dir.z,0,dir.x),len=h*(flowering?.12:.175)*(1+r()*.45), width=len*(flowering?.19:.205);
      const lift=.18+r()*.65, points=[],indices=[];
      for(let k=0;k<=6;k++){
        const t=k/6,bulge=Math.sin(PI*t),spread=width*(.014+Math.pow(bulge,.89));
        const spine=center.clone().addScaledVector(dir,len*t).addScaledVector(up,len*(lift*t+.23*bulge));
        for(const across of [-1,0,1]){
          points.push(spine.clone().addScaledVector(cross,spread*across).addScaledVector(up,-Math.abs(across)*spread*.28).toArray());
        }
        if(k<6){const q=k*3;indices.push(q,q+3,q+1,q+1,q+3,q+4,q+1,q+4,q+2,q+2,q+4,q+5);}
      }
      a.add(surface(points,indices),
        [m.leaf,m.leafDark,m.leafLight][(i+j)%3],V(0,0,0));
    }
    if(flowering && i%3!==0){
      const b=h*.045;
      for(let k=0;k<5;k++){
        const theta=k*2*PI/5;
        a.sphere(end.x+b*.66*Math.cos(theta),end.y+b*.15,end.z+b*.66*Math.sin(theta),b*.67,b*.37,b*.67,m.flower);
      }
      a.sphere(end.x,end.y+b*.38,end.z,b*.27,b*.30,b*.27,m.glint);
    }
  }
}

function handbag(a,x,y,z,w,yaw,skin,m,style=0) {
  const h=w*(style===1?.80:.67),d=w*(style===1?.44:.40);
  const rot=axisY(yaw),origin=V(x,y,z);
  const to=(xx,yy,zz)=>V(xx,yy,zz).applyQuaternion(rot).add(origin);
  const rows=[[.012,.92,.82],[h*.12,1,1],[h*.62,.94,.96],[h,.80,.76]];
  const p=[],ix=[];
  for(const [yy,sx,sz] of rows){
    const rx=w*sx/2, rz=d*sz/2, r=Math.min(rz*.30,rx*.15);
    for(const [cx,cz,start] of [[rx-r,rz-r,0],[-rx+r,rz-r,PI/2],[-rx+r,-rz+r,PI],[rx-r,-rz+r,1.5*PI]])
      for(let i=0;i<4;i++){const t=start+i*PI/6;p.push([cx+r*Math.cos(t),yy,cz+r*Math.sin(t)]);}
  }
  for(let j=0;j<3;j++)for(let i=0;i<16;i++){
    const a=j*16+i,b=j*16+(i+1)%16;
    ix.push(a,a+16,b,b,a+16,b+16);
  }
  for(let i=1;i<15;i++)ix.push(48,48+i+1,48+i,0,i,i+1);
  a.add(surface(p,ix),skin,origin,unit,rot);
  for(const side of [-1,1]){
    const dz=side*d*.29;
    const handle=[];
    for(let i=0;i<=10;i++){const t=i*PI/10;
      handle.push(to(w*.225*Math.cos(t),h+w*.30*Math.sin(t),dz));
    }
    a.line(handle,w*.018,m.binding);
    for(const dx of [-1,1]){
      const pt=to(dx*w*.226,h-.011,dz);
      a.sphere(pt.x,pt.y,pt.z,w*.032,w*.037,w*.022,m.glint);
    }
  }
  a.add(cube,skin,to(0,h*.68,d*.467),V(w*.78,h*.32,.009),rot);
  a.add(cube,m.darkGold,to(0,h*.52,d*.49),V(w*.75,.009,.009),rot);
  a.add(cube,m.glint,to(0,h*.543,d*.514),V(w*.105,w*.051,.008),rot);
  for(const dx of [-1,1]){
    a.line([to(dx*w*.459,h*.12,d*.403),to(dx*w*.438,h*.62,d*.422),
      to(dx*w*.39,h*.94,d*.319)],.003,m.binding);
  }
}

function curtain(root,x,z,w,m,seed) {
  const a=new Assembly('Fitting room '+seed+' | gathered linen, brass track and stool',root);
  const floor=.035, top=2.53, trackY=top+.03, d=1.45;
  a.box(x,top*.5,z-d+.02,w,top,.05,m.curtain);
  for(const side of [-1,1]){
    a.box(x+side*w/2,top*.5,z-d/2,.026,top,d,m.curtain);
    const radius=.125;
    a.rod(V(x+side*w/2,trackY,z-d),V(x+side*w/2,trackY,z-radius),.022,m.glint);
    const arc=[];
    for(let k=0;k<=7;k++){
      const t=k*PI/14;
      arc.push(V(x+side*(w/2-radius+radius*Math.cos(t)),trackY,z-radius+radius*Math.sin(t)));
    }
    a.line(arc,.022,m.glint);
    a.rod(V(x+side*(w/2-.035),.008,z-.08),V(x+side*(w/2-.035),trackY,z-.08),.016,m.gold);
  }
  a.rod(V(x-w/2+.125,trackY,z),V(x+w/2-.125,trackY,z),.022,m.glint);
  a.box(x,trackY+.02,z-.46,w-.045,.12,.08,m.gold);
  a.box(x,trackY+.034,z-.414,w-.094,.054,.012,m.glow);
  const backFold=[],backIndices=[];
  for(let row=0;row<2;row++)for(let k=0;k<=64;k++){
    const t=k/64,eddy=Math.sin(t*PI*14+row*.22);
    backFold.push([x+w*(t-.50),row*(top-.012)+.012,z-d+.086+.038*eddy]);
    if(!row&&k<64){const q=k;backIndices.push(q,q+1,q+65,q+1,q+66,q+65);}
  }
  a.add(surface(backFold,backIndices),m.curtain,V(0,0,0));
  const pw=w*(seed===1?.66:.72), left=x-w*.47, layers=7, steps=84;
  const pos=[],uv=[],idx=[];
  for(let j=0;j<=layers;j++)for(let k=0;k<=steps;k++){
    const t=k/steps, v=j/layers;
    const phase=t*PI*2*6.4+Math.sin(v*2+t*7)*.44;
    const fold=Math.sin(phase)*(.041+.043*(1-v))+Math.sin(phase*2)*.012;
    const xx=left+pw*t+(1-v)*(.015*Math.sin(phase*.62)+.018*t);
    const yy=floor+(top-floor)*v+(1-v)**5*(.017*Math.cos(phase)+.008*Math.sin(phase*2));
    pos.push(xx,yy,z+fold+.012*Math.sin(v*PI));uv.push(t,v);
    if(j<layers&&k<steps){const n=j*(steps+1)+k;idx.push(n,n+1,n+steps+1,n+1,n+steps+2,n+steps+1);}
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  a.add(g,m.curtain,V(0,0,0));
  for(let k=0;k<14;k++){
    const rx=left+k*pw/13;
    a.add(new THREE.TorusGeometry(.027,.0045,5,10),m.glint,V(rx,top+.009,z),unit,axisY(PI/2));
  }
  const sx=x+w*.228,sz=z-.55;
  for(const dx of [-1,1])for(const dz of [-1,1]){
    a.rod(V(sx+dx*.16,.014,sz+dz*.16),V(sx+dx*.144,.40,sz+dz*.144),.013,m.gold);
  }
  a.add(lathe([[0,.235,.23],[.035,.27,.255],[.12,.27,.255],[.145,.24,.225],[.147,0,0]],26),m.stool,V(sx,.382,sz));
  a.finish();
}

function backWall(root,m) {
  const a=new Assembly('Reception | fluted oak, lit stone sign and cash desk',root);
  a.box(0,2.944,-6.714,5.96,.163,.19,m.ebony);
  for(const x of [-2.35,.74,2.21]){
    a.add(cylinder,m.ebony,V(x,2.839,-6.621),V(.058,.092,.058));
    a.add(cylinder,m.glow,V(x,2.787,-6.621),V(.043,.014,.043));
  }
  a.box(-1.37,1.52,-6.798,3.20,2.95,.08,m.wood);
  for(let i=0;i<75;i++){
    const x=-2.945+i*.0425;
    a.box(x,1.51,-6.739,.027,2.93,.053,i%3===0?m.oakLight:m.oak);
  }
  const px=-1.33,py=1.81,pz=-6.69,pw=2.06,ph=1.78;
  a.box(px,py,pz,pw+.096,ph+.096,.042,m.glow);
  a.box(px,py,pz+.026,pw,ph,.045,m.stone);
  a.add(flat,m.wordmark,V(px,py,-6.631),V(pw,ph,1));
  for(const side of [-1,1]){
    a.box(px+side*(pw/2+.014),py,-6.634,.023,ph+.05,.014,m.glow);
    a.box(px,py+side*(ph/2+.014),-6.634,pw,.023,.014,m.glow);
  }
  const cx=-1.33,cz=-5.61;
  roundedDeck(a,cx,.054,cz,1.92,.106,.664,.10,m.gold);
  roundedDeck(a,cx,.134,cz,1.91,.056,.65,.085,m.glow);
  roundedDeck(a,cx,.60,cz,1.91,.89,.635,.075,m.stone);
  roundedDeck(a,cx,1.067,cz,1.995,.053,.69,.071,m.stone);
  for(let i=0;i<13;i++)a.box(cx+.61+i*.024,.591,cz+.324,.014,.84,.014,i%2?m.oakLight:m.oak);
  const mx=cx+.58;
  roundedDeck(a,mx,1.112,cz,.32,.035,.17,.023,m.ebony);
  a.box(mx,1.221,cz-.017,.052,.22,.05,m.ebony);
  a.box(mx,1.375,cz,.408,.252,.048,m.ebony);
  a.box(mx,1.374,cz-.025,.381,.222,.004,m.screen);
  a.box(mx,1.11,cz-.173,.289,.014,.082,m.ebony);
  plant(a,cx-.65,1.095,cz,.36,833,m,true);
  plant(a,-2.51,.006,-5.82,1.70,722,m);
  a.finish();
  curtain(root,.88,-5.33,1.22,m,1);
  curtain(root,2.22,-5.33,1.22,m,2);
}

function hanger(a,x,y,z,w,yaw,m){
  const q=axisY(yaw),to=(dx,dy,dz=0)=>V(dx,dy,dz).applyQuaternion(q).add(V(x,y,z));
  const points=[];
  for(let i=0;i<=7;i++){
    const t=-PI*.48+i*PI*1.56/7;
    points.push(to(0,-.032+.033*Math.cos(t),.032*Math.sin(t)));
  }
  a.line(points,.0037,m.darkGold);
  a.rod(to(0,-.036),to(0,-.077),.004,m.darkGold);
  const scale=w*.48;
  a.line([to(-scale,-.174),to(-scale*.58,-.133),to(-scale*.18,-.082),to(0,-.08),
    to(scale*.22,-.085),to(scale*.55,-.133),to(scale,-.174)],.0125,m.oak);
  a.rod(to(-scale,-.17),to(scale,-.17),.005,m.wood);
}

const clothShapes=new Map();
function clothingShape(kind,seed) {
  const key=kind+':'+seed;
  if(clothShapes.has(key))return clothShapes.get(key);
  const shape=[],detail=[],small=[], seams=[];
  const r=random(seed*17+358), sway=(r()-.5)*.054;
  if(kind==='bottoms') {
    for(const side of [-1,1]) {
      const c=side*.21;
      shape.push(lathe([[0,.225,.27,c+sway,0],[.035,.227,.27,c+sway*.88,0],
        [.27,.206,.24,c*.96+sway*.4,.035],[.47,.194,.24,c*.88,-.015],
        [.72,.233,.31,c*.80,-.005],[.83,.248,.31,c*.69,0],[.93,.19,.23,c*.67,0]],18,.12,seed+side));
      seams.push([[c-.015,.04,.266],[c,.48,.238],[c*.74,.79,.31]]);
    }
    shape.push(lathe([[.78,.375,.328],[.87,.407,.35],[.98,.388,.34],[1,.374,.324]],22,.045,seed));
    detail.push(lathe([[.932,.39,.346],[.996,.387,.343]],20,.025,seed));
  } else {
    const dress=kind==='dresses',coat=kind==='coats',blazer=kind==='blazers';
    const bottom=dress?.47:(coat?.405:.351);
    shape.push(lathe([[.004,.001,.001,sway,0],[.004,bottom*.98,.34,sway,-.025],
      [.025,bottom,.35,sway,-.025],[.25,bottom*.92,.335,sway*.5,.01],
      [.48,dress?.29:.326,.30,0,.015],[.68,.31,.365,0,.025],
      [.808,.331,.36,0,0],[.888,.333,.29,0,0],[.953,.217,.24,0,-.03],
      [.991,.137,.22,0,-.05],[.968,.125,.174,0,-.047]],20,dress?.23:.155,seed));
    for(const side of [-1,1]) {
      const cuff=(dress?.28:(blazer?.18:.115))+(seed%4)*.011;
      shape.push(lathe([
        [cuff,.073,.209,side*.427,.072],[cuff+.026,.076,.207,side*.427,.067],
        [.38,.083,.239,side*.437,.033],[.61,.096,.264,side*.405,-.028],
        [.79,.109,.291,side*.355,-.05],[.872,.106,.28,side*.309,-.009],
        [.923,.055,.22,side*.273,-.006]],12,.09,seed+side));
      if(blazer||coat){
        detail.push(surface([[side*.124,.977,.174],[side*.255,.904,.264],
          [side*.166,.845,.359],[side*.20,.798,.371],[side*.032,.669,.384]],
          [0,1,2,0,2,4,2,3,4]));
        seams.push([[side*.188,.38,.284],[side*.302,.41,.19]]);
      }else{
        detail.push(surface([[0,.936,.217],[side*.132,.978,.188],[side*.226,.922,.221],[side*.106,.856,.337]],
          [0,1,3,1,2,3]));
      }
    }
    if(!dress){
      seams.push([[.02,.05,.344],[.015,.39,.312],[.012,.67,.39],[.012,.89,.30]]);
      for(let j=0;j<3;j++)small.push([.028,.35+j*.135,.34]);
    }else{
      detail.push(lathe([[.476,.297,.308],[.497,.298,.307]],20,.09,seed));
    }
  }
  const result={shape,detail,small,seams};clothShapes.set(key,result);return result;
}

function garment(a,x,bottomY,z,w,h,depth,yaw,kind,fabric,seed,m){
  const q=axisY(yaw),origin=V(x,bottomY,z),size=V(w,h,depth);
  const to=(p)=>V(...p).multiply(size).applyQuaternion(q).add(origin);
  const {shape,detail,small,seams}=clothingShape(kind,seed%7);
  for(const g of shape)a.add(g,fabric,origin,size,q);
  for(const g of detail)a.add(g,fabric,origin,size,q);
  for(const p of small){
    const v=to(p);a.sphere(v.x,v.y,v.z,.006,.006,.004,m.darkGold);
  }
  for(const path of seams)a.line(path.map(to),.0024,m.stripe);
}

function setting(x,y,z,yaw,width,height,depth){
  return {x,y,z,rotationY:yaw,width,height,depth};
}
function addSlot(ledger,category,index,placement,group,support=null) {
  ledger[category][index]={placement,group,support};
}

// A face-out arm replaces the sample hanger only when a garment occupies this bay.
function faceOut(supports,m,category,index,placement,railX,railY){
  const a=new Assembly(category+' · face-out hanger '+(index+1),supports);
  const {x,z,width,rotationY}=placement;
  const direction=Math.sign(x-railX);
  a.rod(V(railX,railY,z),V(x+direction*.035,railY,z),.013,m.glint);
  a.sphere(railX,railY,z,.024,.024,.024,m.gold);
  a.sphere(x+direction*.035,railY,z,.018,.018,.018,m.gold);
  hanger(a,x,railY,z,width*.92,rotationY,m);
  const group=a.finish();
  group.visible=false;
  return group;
}

function sideDisplays(root,m,slots,obstacles,supports){
  const bayZ=[-3.67,-1.08,1.51,4.10],length=2.43;
  for(const side of [-1,1])for(let b=0;b<bayZ.length;b++){
    const sideName=side<0?'West':'East', z=bayZ[b],x=side*2.779;
    const a=new Assembly(sideName+' wall display · bay '+(b+1),root);
    const railX=side*2.556,railY=1.707,top=2.195,w=.315;
    boxFrame(a,x,top*.5,z,w,top,length,.027,m.gold,false);
    for(const shelfZ of [z-.60,z+.60]){
      a.box(x,top-.017,shelfZ,w,.041,.90,m.stone);
      a.box(x-side*w*.49,top-.044,shelfZ,.017,.021,.90,m.glow);
      a.box(x-side*w*.49,top+.009,shelfZ,.017,.023,.90,m.glint);
      for(const end of [-1,1]){
        a.box(x,top+.009,shelfZ+end*.449,w,.023,.017,m.gold);
      }
    }
    a.box(side*2.962,.15,z,.038,.23,length,m.oakLight);
    a.rod(V(railX,railY,z-length*.495),V(railX,railY,z+length*.495),.017,m.glint);
    for(const v of [-1,1]){
      a.rod(V(railX,railY,z+v*length*.475),V(railX,top-.025,z+v*length*.475),.012,m.gold);
      a.rod(V(railX,top-.025,z+v*length*.475),V(side*2.987,top-.025,z+v*length*.475),.014,m.gold);
      a.box(x,.12,z+v*(length/2-.03),w,.025,.15,m.gold);
    }
    if (b===1){
      const name=side<0?2:3;
      const s=new Assembly('Replaceable handbag · '+(name+1),root);
      handbag(s,x,top+.006,z-.57,.33,-side*PI/2,side<0?m.clay:m.leather,m,b%2);
      addSlot(slots,'accessories',name,setting(x,top+.006,z-.57,-side*PI/2,.32,.33,.14),s.finish());
      plant(a,x,top+.006,z+.54,.43,39+side,m,true);
    } else {
      handbag(a,x,top+.006,z-.57,.30,-side*PI*.45,(side+b)%2?m.leather:m.caramel,m,b%2);
      if(b%2)plant(a,x,top+.006,z+.51,.40,70+b+side,m,true);
      else handbag(a,x,top+.006,z+.48,.275,-side*PI*.52,b===0?m.clay:m.leather,m,1);
    }
    const palette=side<0?[6,0,1,4,5,5,9,7,3,4,5,4,1]:[0,1,4,3,4,5,5,7,9,8,6,4,5];
    const types=side<0?['tops','blazers','tops','coats']:['dresses','coats','dresses','blazers'];
    for(let i=0;i<13;i++){
      const zz=z+(i-6)*.163, yy=railY-.108;
      const kind=types[(i+b)%4], category=side<0?'tops':'dresses';
      const h=kind==='dresses'?1.32:kind==='coats'?1.22:kind==='blazers'?1.09:.94;
      const yaw=-side*.18+Math.sin(i*1.3+b)*.066;
      const idx=(b===1 || b===2) && [3,7,11].includes(i)?(b-1)*3+[3,7,11].indexOf(i):-1;
      const fill=idx===-1?a:new Assembly('Replaceable '+category+' · '+(idx+1),root);
      hanger(fill,railX,railY,zz,.57,yaw,m);
      garment(fill,railX,yy-h,zz,.637,h,.193,yaw,kind,m.fabric[palette[(i+b*2)%13]],i+b*3,m);
      if(idx!==-1){
        const targetH=side<0?.88:1.28;
        const p=setting(side*2.175,yy-targetH,zz,-side*PI/2,.55,targetH,.142);
        addSlot(slots,category,idx,p,fill.finish(),faceOut(supports,m,category,idx,p,railX,railY));
      }
    }
    obstacles.push({minX:side<0?-2.99:2.27,maxX:side<0?-2.27:2.99,minZ:z-length/2,maxZ:z+length/2});
    a.finish();
  }
}

function centerRacks(root,m,slots,obstacles,supports){
  for(const [n,z] of [-2.63,-.14].entries()){
    const a=new Assembly('Island '+(n+1)+' | double-sided brass garment rail',root);
    const w=.82,d=1.76,top=1.64;
    boxFrame(a,0,top/2+.025,z,w,top,d,.032,m.gold);
    roundedDeck(a,0,.085,z,w-.025,.071,d-.032,.025,m.stone);
    for(const dx of [-1,1])for(const dz of [-1,1])
      a.add(cylinder,m.darkGold,V(dx*w*.5,.019,z+dz*d*.5),V(.030,.038,.030));
    for(const railX of [-.29,.29])a.rod(V(railX,top+.025,z-d/2),V(railX,top+.025,z+d/2),.018,m.glint);
    for(const dz of [-1,1])a.box(0,top+.023,z+dz*d/2,w+.025,.035,.035,m.glint);
    const palette=[0,1,3,1,6,2,0,1,8,2,1,6];
    for(let i=0;i<11;i++){
      const zz=z+(i-5)*.147, upper=top-.092, yaw=.07*Math.sin(i*2.3+n);
      const kind=n===0?(i%3===0?'coats':'blazers'):(i%4===0?'blazers':'bottoms');
      const h=kind==='bottoms'?1.20:kind==='coats'?1.29:1.10;
      for(const side of [-1,1]){
        const railX=side*.29;
        const face=[1,5,9].indexOf(i);
        const idx=n===1 && face!==-1 ? face+(side===1?0:3) : -1;
        const fill=idx===-1?a:new Assembly('Replaceable bottoms · '+(idx+1),root);
        hanger(fill,railX,top+.025,zz,.465,yaw,m);
        garment(fill,railX,upper-h,zz,.458,h,.173,yaw,kind,m.fabric[palette[(i+n*2+(side+1)*2)%12]],i*2+n,m);
        if(idx!==-1){
          const p=setting(side*.56,upper-1.04,z+(face-1)*.54,side*PI/2,.49,1.04,.135);
          addSlot(slots,'bottoms',idx,p,fill.finish(),faceOut(supports,m,'bottoms',idx,p,railX,top+.025));
        }
      }
      // A narrow run of folded dark trousers on the middle bar follows the
      // dark centre and pale shoulders visible down both racks in the reference.
      const trouserH=1.10+.024*(i%4);
      const folded=lathe([[0,.102,.047],[.025,.104,.047],[trouserH*.55,.101,.052],[trouserH,.115,.056]],18,.11,i);
      a.add(folded,m.fabric[i%3===0?4:5],V(0,top-trouserH-.04,zz),unit,axisY(.06));
    }
    a.rod(V(0,top-.024,z-d/2),V(0,top-.024,z+d/2),.014,m.darkGold);
    if(n===1){
      const tz=z-.57;
      a.box(0,top+.066,tz,.673,.049,.37,m.stone);
      for(const s of [-1,1])a.box(s*.331,top+.097,tz,.014,.032,.37,m.gold);
      plant(a,.047,top+.092,tz,.35,924,m,true);
    }
    obstacles.push({minX:-.48,maxX:.48,minZ:z-d*.5,maxZ:z+d*.5});
    a.finish();
  }
  const z=2.42,a=new Assembly('Island 3 | leather goods and flowers',root),w=.80,d=1.68,top=.855;
  boxFrame(a,0,.455,z,w,.86,d,.028,m.gold);
  roundedDeck(a,0,.13,z,w-.024,.042,d-.024,.015,m.stone);
  roundedDeck(a,0,top,z,w-.025,.05,d-.025,.015,m.stone);
  for(const side of [-1,1])a.box(side*w*.5,.52,z,.022,.022,d,m.gold);
  plant(a,-.005,top+.026,z-.53,.61,54,m,true);
  for(let i=0;i<2;i++){
    const zz=z+(i===0?-.04:.51),y=top+.026,yaw=i===0?-.14:.085;
    const bag=new Assembly('Replaceable handbag · '+(i+1),root);
    handbag(bag,0,y,zz,i===0?.422:.392,yaw,m.leather,m,i);
    addSlot(slots,'accessories',i,setting(0,y,zz,yaw,.33,.315,.14),bag.finish());
  }
  a.finish();
  obstacles.push({minX:-w/2,maxX:w/2,minZ:z-d/2,maxZ:z+d/2});
}

function ceiling(root,m) {
  const a=new Assembly('Ceiling | walk mode only',root);
  a.box(0,HEIGHT+.08,0,6.30,.16,14.02,m.wall);
  for(const s of [-1,1]){
    a.box(s*2.78,HEIGHT-.045,0,.42,.09,13.70,m.cap);
    a.box(s*2.54,HEIGHT-.043,0,.035,.018,13.70,m.glow);
  }
  for(const x of [-1.45,1.45]){
    a.box(x,HEIGHT-.023,-.02,.048,.046,12.85,m.ebony);
    for(const z of [-5.66,-3.50,-1.34,.82,2.98,5.14]){
      a.add(cylinder,m.ebony,V(x,HEIGHT-.070,z),V(.058,.095,.058));
      a.add(cylinder,m.glow,V(x,HEIGHT-.119,z),V(.045,.006,.045));
    }
  }
  const group=a.finish();group.visible=false;
  return group;
}

function lightScene(scene,root,m,environment) {
  if(!scene.environment) {scene.environment=environment;scene.environmentIntensity=.65;}
  const lights=new THREE.Group();lights.name='Lighting | boutique daylight and warm wall wash';root.add(lights);
  const ambient=new THREE.HemisphereLight(0xfff5e1,0xc0a78b,1.37);
  ambient.name='Diffuse interior bounce';lights.add(ambient);
  const key=new THREE.DirectionalLight(0xffefd6,2.05);
  key.position.set(-3.3,9.6,6.1);key.name='Entrance daylight';key.castShadow=true;
  key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-8;key.shadow.camera.right=8;
  key.shadow.camera.top=9;key.shadow.camera.bottom=-9;key.shadow.camera.near=.1;key.shadow.camera.far=25;
  key.shadow.normalBias=.018;key.shadow.bias=-.00016;lights.add(key);
  const fill=new THREE.DirectionalLight(0xe6eeff,.50);
  fill.position.set(4,4,-4);fill.name='Cool display fill';lights.add(fill);
  const wash=new THREE.PointLight(0xffda9f,12,6,2);
  wash.position.set(-1.30,2.64,-5.68);wash.name='Reception wall wash';lights.add(wash);
  return {key,ambient,lights};
}

export function buildRoom(scene) {
  const root=new THREE.Group();root.name='Mera Kapda | boutique design review';scene.add(root);
  const supports=new THREE.Group();supports.name='Upload supports';scene.add(supports);
  const {m,environment,ready}=materials();
  const slots={tops:[],bottoms:[],dresses:[],accessories:[]};
  const obstacles=[];
  const doors=shell(root,m);
  backWall(root,m);
  centerRacks(root,m,slots,obstacles,supports);
  sideDisplays(root,m,slots,obstacles,supports);
  const planted=new Assembly('Window display | paired olive planters',root);
  for(const side of [-1,1]){
    plant(planted,side*1.78,.007,6.415,1.15,side+894,m);
    obstacles.push({minX:side*1.78-.215,maxX:side*1.78+.215,minZ:6.20,maxZ:6.63});
  }
  planted.finish();
  obstacles.push({minX:-2.344,maxX:-.316,minZ:-5.97,maxZ:-5.25},
    {minX:.255,maxX:2.84,minZ:-6.85,maxZ:-5.27},
    {minX:-2.74,maxX:-2.28,minZ:-6.06,maxZ:-5.58});
  const roof=ceiling(root,m);
  const exterior=new Assembly('Exterior studio | overview only',root);
  exterior.box(0,-.301,0,68,.038,68,m.backdrop);
  const ground=exterior.finish();
  const lights=lightScene(scene,root,m,environment);
  const zones=[
    {category:'tops',label:'Tops',x:-2.58,z:-1.08},
    {category:'bottoms',label:'Bottoms',x:0,z:-.14},
    {category:'dresses',label:'Dresses',x:2.58,z:1.51},
    {category:'accessories',label:'Accessories',x:0,z:2.42}
  ];
  function setView(mode){
    const walk=mode==='walk';
    roof.visible=walk;ground.visible=!walk;
    for(const [sign,door] of doors)door.rotation.y=-sign*(walk?1.48:0);
    lights.ambient.intensity=walk?1.58:1.37;
    // The ceiling carries the interior's luminous fixtures. The exterior sun is
    // still a soft fill in first-person mode, where a full ceiling is present.
    lights.key.intensity=walk?1.40:2.05;
  }
  function getPlacement(category,index){
    const entry=slots[category]?.[index];
    return entry ? {...entry.placement}:null;
  }
  function setProductSlots(products=[]){
    for(const item of Object.values(slots).flat()){
      item.group.visible=true;
      if(item.support)item.support.visible=false;
    }
    for(const product of products){
      const entry=slots[product.category]?.[product.slot];
      if(entry){
        entry.group.visible=false;
        if(entry.support)entry.support.visible=true;
      }
    }
  }
  return {root,setView,zones,obstacles,getPlacement,setProductSlots,ready};
}
