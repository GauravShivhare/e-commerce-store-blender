const $ = id => document.getElementById(id);
const paths = {
  studio:'<path d="M3 19h18M5 16l7-7 7 7H5Zm7-7V7a2.4 2.4 0 1 0-3-2"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',upRight:'<path d="M6 18 18 6M7 6h11v11"/>',
  expand:'<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>',
  shrink:'<path d="M4 9h5V4m6 0v5h5M9 20v-5H4m16 0h-5v5"/>',
  foot:'<ellipse cx="8" cy="8" rx="2.6" ry="4.8" transform="rotate(-18 8 8)"/><path d="m8.5 15.3 2.4-.7.6 2-2.4.7Z"/><ellipse cx="17" cy="13" rx="2.6" ry="4.4" transform="rotate(14 17 13)"/><path d="m14.9 19.1 2.2.5-.5 2-2.2-.5Z"/>',
  minus:'<path d="M5 12h14"/>',plus:'<path d="M5 12h14m-7-7v14"/>',reset:'<path d="M4 11a8 8 0 1 1 2.3 7M4 5v6h6"/>',
  orbit:'<ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-26 12 12)"/><circle cx="12" cy="12" r="5"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4.4 1.8c-1.1.8-1.9 1.2-1.9 3M12 17h.01"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',plan:'<path d="M3 4h18v16h-7m-5 0H3V4Zm8 0v7h4m6 2h-4v7M3 14h4"/>',
  cube:'<path d="m12 3 9 5-9 5-9-5 9-5Zm9 5v9l-9 5-9-5V8m9 5v9"/>',
  tops:'<path d="m8 4-5 3 2 5 3-1v9h8v-9l3 1 2-5-5-3c-1 3-7 3-8 0Z"/>',
  bottoms:'<path d="M7 3h10l2 18h-5l-2-10-2 10H5L7 3Zm0 3h10m-5-3v5"/>',
  dresses:'<path d="M9 3h2l1 3 1-3h2l1 5-2 4 5 9H5l5-9-2-4 1-5Zm1 9h4"/>',
  accessories:'<path d="M5 9h14l1 11H4L5 9Zm3 0V7a4 4 0 0 1 8 0v2"/>',
  chevron:'<path d="m9 5 7 7-7 7"/>'
};
function icon(type){return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">'+(paths[type]||'')+'</svg>';}
function installIcons(root=document){root.querySelectorAll('[data-icon]').forEach(node=>{node.innerHTML=icon(node.dataset.icon);});}
const names={tops:'Tops',bottoms:'Bottoms',dresses:'Dresses',accessories:'Accessories'};
const categories=Object.keys(names);
const dialog=$('sheet'), body=$('sheet-content');
let viewer=null, catalog={products:[]}, mode='overview', refreshKey='', noticeTimer=0, activeSheet='', initFailed=false, inspection=null;
function notice(message){
  const n=$('notice'); n.textContent=message; n.classList.add('visible'); clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>n.classList.remove('visible'),3500);
}
function element(tag,className,text){
  const node=document.createElement(tag); if(className) node.className=className;
  if(text!==undefined) node.textContent=text; return node;
}
function openSheet(key,title){
  inspection?.abort();inspection=null;
  viewer?.stop(); activeSheet=key; $('sheet-title').textContent=title; body.replaceChildren();
  if(!dialog.open) dialog.showModal();
}
$('close-sheet').onclick=()=>dialog.close();
dialog.addEventListener('click',e=>{
  const rect=dialog.getBoundingClientRect();
  if(e.target===dialog&&(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)) dialog.close();
});
dialog.addEventListener('close',()=>{inspection?.abort();inspection=null;activeSheet=''; if(location.hash==='#studio')history.replaceState(null,'',location.pathname+location.search);});
function setMode(next,category){
  mode=next; const walking=mode==='walk';
  $('mode-badge').textContent=walking ? (category?names[category]:'Walkthrough') : '3D overview';
  $('switch-view').innerHTML='<span data-icon="'+(walking?'cube':'foot')+'"></span><span>'+(walking?'Show overview':'Walk inside')+'</span>';
  $('enter').firstElementChild.textContent=walking?'Return to overview':'Enter the boutique';
  $('orbit-tools').hidden=walking; $('walk-pad').hidden=!walking; $('walk-map').hidden=!walking;
  $('hint').textContent=walking?'Tap the floor to walk · Drag to look · WASD':'Drag to orbit · Scroll to zoom';
  installIcons($('switch-view'));
}
function navigate(category,product){
  if(initFailed && category){renderCollection(category);return;}
  if(!viewer){notice(initFailed?'Interactive 3D needs WebGL. The reference and floor plan are available.':'The showroom is loading.');return;}
  if(dialog.open) dialog.close(); viewer.walk(category,product);
  if(matchMedia('(max-width:720px)').matches) $('viewport').scrollIntoView({block:'center'});
}
function renderedView(interior){
  const image=element('img','fallback-photo');
  image.src=interior?'/art/render-interior.webp':'/art/render-cutaway.webp';
  image.alt=interior?'Blender render looking down the boutique aisle':'Blender cutaway of the Mera Kapda boutique';
  mode=interior?'render-interior':'render-cutaway';
  $('canvas-slot').replaceChildren(image);
  $('mode-badge').textContent=interior?'Interior render':'Cutaway render';
  $('enter').firstElementChild.textContent=interior?'View the cutaway':'View the interior';
  $('switch-view').textContent=interior?'Show cutaway':'Show interior';
  $('hint').textContent='Blender render · Interactive walking requires WebGL 2';
}
function switchView(){
  if(initFailed)renderedView(mode!=='render-interior');
  else if(mode==='walk')viewer?.overview();
  else navigate();
}
for(const category of categories){
  const b=element('button','department');
  b.innerHTML='<span data-icon="'+category+'"></span><span>'+names[category]+'</span><span class="tail" data-icon="arrow"></span>';
  b.onclick=()=>navigate(category);$('departments').append(b);
}
installIcons();
function toggleMap(show) {
  $('map-canvas').hidden=!show;
  $('map-toggle').setAttribute('aria-expanded',String(show));
}
toggleMap(!matchMedia('(max-width:720px)').matches);
$('map-toggle').onclick=()=>toggleMap($('map-canvas').hidden);
$('cancel-route').onclick=()=>viewer?.stop();
$('enter').onclick=switchView; $('switch-view').onclick=switchView;
$('reset').onclick=()=>viewer?.overview();
$('zoom-in').onclick=()=>viewer?.zoom(.84); $('zoom-out').onclick=()=>viewer?.zoom(1.19);
$('nav-boutique').onclick=()=>{if(dialog.open)dialog.close();if(initFailed)renderedView(false);else viewer?.overview();};
function expand(){
  const expanded=$('viewport').classList.toggle('expanded');
  $('expand').innerHTML=icon(expanded?'shrink':'expand');
  $('expand').setAttribute('aria-label',expanded?'Reduce viewer':'Expand viewer');
  $('expand').setAttribute('title',expanded?'Reduce viewer':'Expand viewer');
}
$('expand').onclick=expand;
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open&&$('viewport').classList.contains('expanded'))expand();});
document.querySelectorAll('[data-step]').forEach(b=>{
  b.addEventListener('pointerdown',e=>{e.preventDefault(); b.setPointerCapture(e.pointerId);viewer?.hold(b.dataset.step,true);});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(event,()=>viewer?.hold(b.dataset.step,false));
});
$('open-plan').onclick=()=>{
  openSheet('reference','Floor plan & reference');
  const toggle=element('div','filter-row');
  const link=element('a'),image=element('img','reference-img');
  link.target='_blank';link.rel='noopener';link.append(image);
  const views=[
    ['Model comparison','/art/layout-comparison.webp','Photo, Blender cutaway and measured floor plan, side by side'],
    ['Original drawing','/art/store-reference.jpg','Original boutique cutaway and dimensioned floor plan'],
    ['Interior render','/art/render-interior.webp','Eye-level view from the entrance of the modeled boutique']
  ];
  function select(index){
    link.href=image.src=views[index][1];image.alt=views[index][2];
    Array.from(toggle.children).forEach((tab,i)=>tab.setAttribute('aria-pressed',String(i===index)));
  }
  views.forEach(([label],index)=>{
    const tab=element('button','',label);tab.onclick=()=>select(index);toggle.append(tab);
  });
  body.append(element('p','sheet-copy','Compare the supplied view with the 13.70 × 5.98 m model and its projected floor plan.'),toggle,link,element('p','reference-foot','Select the image to inspect it at full size.'));
  select(0);
  if(viewer){
    const b=element('button','text-action','Show the matching angle in 3D');b.onclick=()=>{dialog.close();viewer.overview(true);};body.append(b);
  }
};
$('help').onclick=()=>{
  openSheet('controls','Viewer controls');
  body.innerHTML='<dl class="guide"><dt>Orbit the model</dt><dd>Drag the overview. Scroll or use the + and − buttons to zoom.</dd><dt>Walk the floor</dt><dd>Enter the boutique and choose a spot on the floor or map to walk there. Choose Stop walking or press a movement key to regain control.</dd><dt>Move freely</dt><dd>Use W and S to move forward and back, A and D to step sideways, and drag to look around. The arrow keys also move and turn. On a touchscreen, hold an on-screen arrow to walk.</dd><dt>Visit a department</dt><dd>Select a category in the store directory to move to its display.</dd><dt>Inspect a garment</dt><dd>Select a + marker on a garment to rotate its model. You can also choose Collection, open a garment and visit its display.</dd></dl>';
};
let placementRequest=null;
async function updateCatalog(next,force=false){
  const key=JSON.stringify((next.products||[]).map(p=>[p.id,p.category,p.slot,p.modelUrl]));
  catalog=next;
  if(!viewer)return;
  if(placementRequest?.key===key)return placementRequest.done;
  if(!placementRequest && !force && key===refreshKey)return true;
  const request={key};
  placementRequest=request;
  request.done=viewer.setProducts(next.products).then(ready=>{
    if(placementRequest===request)refreshKey=ready?key:'';
    return ready;
  }).finally(()=>{if(placementRequest===request)placementRequest=null;});
  return request.done;
}
async function refresh(){
  const res=await fetch('/api/catalog',{cache:'no-store'});
  if(!res.ok) throw Error('Could not load the collection'); const next=await res.json();await updateCatalog(next);
}
async function openStudio(){
  openSheet('studio','Garment studio');
  body.append(element('p','sheet-copy','Opening the studio…'));
  try{
    const {mountAdmin}=await import('./admin.js');
    if(activeSheet!=='studio')return;
    const mount=element('div');body.replaceChildren(mount);
    await mountAdmin(mount,{onChange:next=>updateCatalog(next),onInspect:pick});
  }catch(err){
    if(activeSheet==='studio')body.replaceChildren(element('p','sheet-copy','The studio could not be loaded. Start the local server and try again.'));
    console.error(err);
  }
}
$('nav-studio').onclick=openStudio;
function renderCollection(filter='all'){
  openSheet('collection','The collection');
  body.append(element('p','sheet-copy','Browse published garments and visit their displays inside the boutique.'));
  const filters=element('div','filter-row');
  for(const cat of ['all',...categories]){
    const b=element('button','',cat==='all'?'All garments':names[cat]);b.setAttribute('aria-pressed',String(cat===filter));b.onclick=()=>renderCollection(cat);filters.append(b);
  }
  body.append(filters);
  const products=catalog.products.filter(p=>filter==='all'||p.category===filter);
  if(products.length){
    const grid=element('div','collection-grid');
    products.forEach(p=>{
      const b=element('button','product'),img=element('img');
      img.alt=p.name;img.src=p.imageUrl;
      b.append(img,element('h3','',p.name),element('small','',names[p.category]),element('span','see','View garment ↗'));
      b.onclick=()=>pick(p);grid.append(b);
    });
    body.append(grid);
  }else{
    const empty=element('div','empty-collection');
    empty.append(element('h3','','No garments published'+(filter==='all'?'':' in '+names[filter].toLowerCase())+' yet.'));
    empty.append(element('p','','Upload a garment photo in the studio to add the first piece. The store directory also lets you explore the sample displays.'));
    const b=element('button','text-action','Open garment studio');b.onclick=openStudio;empty.append(b);body.append(empty);
  }
}
$('nav-collection').onclick=async()=>{
  try{await refresh();renderCollection();}catch{openSheet('collection','The collection');body.append(element('p','sheet-copy','The catalogue could not be reached. Reopen the local launcher to reconnect.'));}
};
async function pick(product){
  openSheet('item',product.name);
  inspection=new AbortController();const signal=inspection.signal;
  const stage=element('div','item-stage'), surface=element('div','model-surface');
  const image=element('img','product-photo');image.src=product.imageUrl;image.alt=product.name;image.hidden=true;
  surface.append(element('p','sheet-copy','Loading the 3D garment…'));stage.append(surface,image);
  const tabs=element('div','filter-row'), modelTab=element('button','','3D model'), photoTab=element('button','','Source photo');
  const hint=element('p','sheet-copy','Drag to turn the garment. Scroll or pinch to zoom.');
  const toggle=isModel=>{
    surface.hidden=!isModel;image.hidden=isModel;hint.hidden=!isModel;
    modelTab.setAttribute('aria-pressed',String(isModel));photoTab.setAttribute('aria-pressed',String(!isModel));
  };
  toggle(true);modelTab.onclick=()=>toggle(true);photoTab.onclick=()=>toggle(false);tabs.append(modelTab,photoTab);
  const actions=element('div','item-actions'), where=element('p','',names[product.category]+' · Position '+(product.slot+1));
  const visit=element('button','primary','Visit this display →');visit.onclick=()=>navigate(product.category,product);visit.hidden=initFailed;actions.append(where,visit);
  body.append(tabs,stage,hint,actions);
  try {
    const {displayGarment}=await import('./product-view.js');
    if(!signal.aborted)await displayGarment(surface,product.modelUrl,signal);
  } catch(err) {
    if(signal.aborted)return;
    modelTab.disabled=true;toggle(false);notice('3D preview unavailable. Showing the garment photo.');console.error(err);
  }
}
if(location.hash==='#studio')openStudio();
async function start(){
  try{
    const {createViewer}=await import('./viewer.js');
    viewer=createViewer($('canvas-slot'),{onMode:setMode,onPick:pick,onError:notice,
      mapCanvas:$('map-canvas'),onWalking:walking=>{$('cancel-route').hidden=!walking;}});
    $('load-state').hidden=true;
  }catch(err){
    initFailed=true;console.error('Boutique initialization failed',err);
    $('load-state').hidden=true;$('orbit-tools').hidden=true;
    renderedView(false);
  }
  refresh().catch(()=>notice('The catalogue is unavailable.'));
}
start();
window.addEventListener('focus',()=>refresh().catch(()=>{}));
setInterval(()=>{if(!document.hidden)refresh().catch(()=>{});},15000);
