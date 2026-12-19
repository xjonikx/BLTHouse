import * as T from 'three';
import {GLTFLoader} from 'loader';
const el=id=>document.getElementById(id);
const stage=el('stage'),scene=new T.Scene(),camera=new T.PerspectiveCamera(33,1,.01,60);
const query=new URLSearchParams(location.search);
const lite=window.small3d;
const quality=lite?'lite':'full';
const r=new T.WebGLRenderer({antialias:true,alpha:true});
r.setPixelRatio(Math.min(lite?1.35:2,devicePixelRatio));stage.append(r.domElement);
const pivot=new T.Group();scene.add(pivot);
scene.add(new T.HemisphereLight(0xfff7f0,0xbcb6ac,1.52));
for(const [x,y,z,c,p] of [[3,5,4,0xffedce,2.25],[-3,1,1,0xc0dbff,1.08],[1,3,-4,0xffe6c0,2.8]]){
 const d=new T.DirectionalLight(c,p);d.position.set(x,y,z);scene.add(d);
}
const loader=new GLTFLoader(),cache=new Map();
let skin,activeRig;
const gradients=window.bundle?.skin||await window.palette;
function asset(file){
 if(!cache.has(file)){
  const job=window.inflate(file).then(b=>loader.parseAsync(b,''));
  cache.set(file,job.catch(e=>{cache.delete(file);throw e}));
 }
 return cache.get(file);
}
function trim(keep){
 for(const [id,p] of cache){
  if(cache.size<=14)break;
  if(keep.includes(id))continue;
  cache.delete(id);
  p.then(g=>g.scene.traverse(n=>{
   if(!n.isMesh)return;
   n.geometry.dispose();
   for(const t of Object.values(n.material))if(t?.isTexture){t.dispose();t.image?.close?.()}
   for(const u of Object.values(n.material.userData.layers||{}))u.value?.dispose?.();
   n.material.dispose();
  })).catch(()=>{});
 }
}
let current='',zoom=1,dist=4.2,drag,closeUp=false,revision=0,latest,mixer;

const home=window.roomMode?await (await import('./home.js?v=9')).createHome({scene,r,pivot,stage,loader,lite,makePeer}):null;
function size(){
 if(home){home.size();return}
 camera.aspect=stage.clientWidth/stage.clientHeight;
 camera.position.z=dist*zoom/Math.min(1,camera.aspect*1.12);
 camera.updateProjectionMatrix();r.setSize(stage.clientWidth,stage.clientHeight);
}
new ResizeObserver(size).observe(stage);
if(!home){stage.onpointerdown=e=>{drag=[e.clientX,e.clientY];stage.setPointerCapture(e.pointerId)};
stage.onpointermove=e=>{if(!drag)return;pivot.rotation.y+=(e.clientX-drag[0])*.009;pivot.rotation.x=T.MathUtils.clamp(pivot.rotation.x+(e.clientY-drag[1])*.007,-1.45,1.45);drag=[e.clientX,e.clientY]};
stage.onpointerup=stage.onpointercancel=()=>drag=null;
stage.onwheel=e=>{e.preventDefault();zoom=T.MathUtils.clamp(zoom*Math.exp(e.deltaY*.001),.32,2.2);size()};
}
function gradient(key,t){
 const list=skin[key+'_color_gradient_points'];
 const x=T.MathUtils.clamp(t,0,1)*(list.length-1);
 const at=i=>new T.Color(...list[i].point.split(',').map(Number));
 return at(Math.floor(x)).lerp(at(Math.ceil(x)),x%1);
}
function mapFrom(value,srgb){
 const tex=new T.TextureLoader().load('data:image/webp;base64,'+value);
 tex.flipY=false;if(srgb)tex.colorSpace=T.SRGBColorSpace;
 return tex;
}
function layer(n,look,item){
 const mat=n.material,extra=n.geometry.userData;
 if(!extra.markColor&&!extra.dyeMask)return;
 if(!mat.userData.layers){
  const u={a:{value:new T.Color()},b:{value:new T.Color()},ink:{value:new T.Color()},paint:{value:0}};
  if(extra.markColor)u.layer={value:mapFrom(extra.markColor,true)};
  if(extra.markNormal)u.relief={value:mapFrom(extra.markNormal,false)};
  if(extra.dyeMask)u.maskDye={value:mapFrom(extra.dyeMask,false)};
  mat.userData.layers=u;
  mat.customProgramCacheKey=()=>Object.keys(u).join('_');
  mat.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,u);
   shader.fragmentShader='uniform vec3 a,b,ink; uniform float paint; uniform sampler2D layer,relief,maskDye;\n'+shader.fragmentShader
    .replace('#include <map_fragment>',`#include <map_fragment>
    ${u.layer?'vec4 m=texture2D(layer,vMapUv); diffuseColor.rgb=mix(diffuseColor.rgb,m.rgb*ink,m.a);':''}
    ${u.maskDye?'vec2 dyes=texture2D(maskDye,vMapUv).rg*paint;diffuseColor.rgb*=mix(mix(vec3(1.),a,dyes.r),b,dyes.g);':''}`)
    .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
    ${u.relief?'#ifdef USE_NORMALMAP_TANGENTSPACE\nvec2 slope=texture2D(relief,vMapUv).rg-vec2(.5);normal=normalize(normal+tbn*vec3(slope.x,-slope.y,0.));\n#endif':''}`);
  };
  mat.needsUpdate=true;
 }
 const u=mat.userData.layers;
 u.a.value.setHex(look.colors[0]&0xffffff);u.b.value.setHex(look.colors[1]&0xffffff);
 u.paint.value=item?.useTeamColor?1:0;
 if(extra.markColor)u.ink.value.copy(look.tags.includes('scar')?new T.Color(1,1,1):gradient('tattoo',look.face.CurrentFaceTattooColorOffset1));
}
function eyeMaterial(n,look){
 const mat=n.material;
 if(!mat.userData.iris){
  const a=n.geometry.attributes.position;
  const side=new Float32Array(a.count);
  for(let i=0;i<a.count;i++)side[i]=a.getX(i)>0?1:-1;
  n.geometry.setAttribute('eyeSide',new T.BufferAttribute(side,1));
  mat.userData.iris={iris:{value:new T.Color()},blind:{value:0}};
  mat.roughness=.29;mat.metalness=0;
  mat.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,mat.userData.iris);
   shader.vertexShader='attribute float eyeSide;varying float side;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nside=eyeSide;');
   shader.fragmentShader='uniform vec3 iris; uniform float blind; varying float side;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
   #include <map_fragment>
   float irisMask=smoothstep(.04,.96,texture2D(map,vMapUv).a);
   diffuseColor.rgb*=mix(vec3(1.),iris*2.0,irisMask);
   if(side*blind>.5)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.39,.36,.30),irisMask*.93);
   `);
  };
  mat.needsUpdate=true;
 }
 mat.userData.iris.iris.value.copy(gradient('eye',look.face.CurrentEyeColorOffset));
 mat.userData.iris.blind.value=look.tags.includes('blindrighteye')?1:look.tags.includes('blindlefteye')?-1:0;
}
const originals=new WeakMap();
function original(n){
 if(!originals.has(n)){
  const rest=n.geometry.userData.rest;
  originals.set(n,rest?new Float32Array(Uint8Array.from(atob(rest),x=>x.charCodeAt(0)).buffer):n.geometry.attributes.position.array.slice());
 }
 return originals.get(n);
}
// Transfer the facial surface displacement to attached brows, hair and beard.
function fit(n,head,flip){
 if(n.userData.fitted===head.uuid+flip)return;
 n.userData.fitted=head.uuid+flip;
 const p=n.geometry.attributes.position,source=original(n),base=original(head),target=head.geometry.attributes.position.array;
 for(let k=0;k<source.length;k+=3){
  let x=source[k]*(flip?-1:1),y=source[k+1],z=source[k+2],best=Infinity,idx=0;
  for(let j=0;j<base.length;j+=3){
   const d=(base[j]-x)**2+(base[j+1]-y)**2+(base[j+2]-z)**2;
   if(d<best){best=d;idx=j}
  }
  p.setXYZ(k/3,x+target[idx]-base[idx],y+target[idx+1]-base[idx+1],z+target[idx+2]-base[idx+2]);
 }
 p.needsUpdate=true;
}
// Rotate the full rig around the head in close-up, independent of the idle pose.
function center(group){
 group.rotation.set(0,0,0);group.position.set(0,-.94*group.scale.y,0);
 if(!closeUp||!activeRig)return;
 const i=activeRig.bones.findIndex(b=>b.name==='head');
 if(i<0)return;
 group.updateWorldMatrix(true,true);
 const transform=group.matrixWorld.clone().invert().multiply(activeRig.bones[i].matrixWorld).multiply(activeRig.boneInverses[i]);
 const rest=new T.Quaternion(0,Math.SQRT1_2,Math.SQRT1_2,0);
 group.quaternion.copy(rest).multiply(new T.Quaternion().setFromRotationMatrix(transform).invert());
 const focal=new T.Vector3(0,.08,1.66).applyMatrix4(transform).applyQuaternion(group.quaternion);
 group.position.copy(focal).multiplyScalar(-group.scale.y);
}
function cameraView(value){
 closeUp=value;zoom=1;dist=value?.83:4.16;
 if(value && mixer)mixer.setTime(2);
 pivot.rotation.set(0,value?0:-.14,0);
 if(pivot.children[0])center(pivot.children[0]);
 size();
}
el('head').onclick=()=>cameraView(true);el('full').onclick=()=>cameraView(false);
function reference(mode,token){
 const canvas=el('ref'),pic=new Image();canvas.hidden=el('caption').hidden=true;
 pic.onload=()=>{
  if(token!==revision)return;
  canvas.width=pic.width;canvas.height=pic.height;canvas.style.width="100%";canvas.style.height="auto";canvas.style.aspectRatio="2";canvas.style.objectFit="fill";
  const ctx=canvas.getContext('2d');ctx.drawImage(pic,0,0);
  const image=ctx.getImageData(0,0,pic.width,pic.height),d=image.data;
  for(let i=0;i<d.length;i+=4){const red=d[i];d[i]=d[i+2];d[i+2]=red}
  ctx.putImageData(image,0,0);canvas.hidden=el('caption').hidden=false;
 };
 pic.src='/'+mode+'.png?t='+Date.now();
}
// Smooth, shared bind-space fit for clothing seams. Bannerlord's native deformation shader
// isn't available in WebGL; the two inputs below come directly from FaceGenerationParams.
function shapeClothing(n,face){
 const w=face.CurrentWeight-.5, b=face.CurrentBuild-.5;
 if(!Number.isFinite(w+b)||n.userData.shape===w+'_'+b)return;
 const pos=n.geometry.attributes.position,rest=original(n);
 const smooth=T.MathUtils.smoothstep;
 for(let i=0;i<pos.count;i++){
  const x=rest[i*3],y=rest[i*3+1],z=rest[i*3+2],width=Math.abs(x);
  const waist=smooth(z,.6,.96)*(1-smooth(z,1.05,1.44));
  const chest=smooth(z,1,1.34)*(1-smooth(z,1.4,1.56));
  const leg=smooth(z,.12,.58)*(1-smooth(z,.65,.95));
  const trunk=1-smooth(width,.24,.42);
  const muscle=chest*b, fat=waist*w;
  const lateral=trunk*(.25*fat+.12*chest*w+.22*muscle+.10*leg*(w+b));
  const depth=trunk*(.36*fat+.18*chest*w+.24*muscle+.14*leg*(w+b))+
    (1-trunk)*(1-smooth(width,.46,.70))*(.12*w+.19*b);
  pos.setXYZ(i,x*(1+lateral),y*(1+depth)+trunk*.025*fat,z);
 }
 pos.needsUpdate=true;n.geometry.computeBoundingSphere();n.userData.shape=w+'_'+b;
}
function assemble(loaded,msg,mode){
  const look=msg.looks[mode],face=look.face;
  skin=gradients[msg.gender];
  const hero=loaded.find(([k])=>k==='face')[1];
  let rig,head;
  hero.scene.traverse(n=>{
   if(!n.isSkinnedMesh||!n.geometry.userData.sculpted)return;
   rig=n.skeleton;if(!n.userData.smooth){n.geometry.computeVertexNormals();n.userData.smooth=true}
   if(n.geometry.userData.rest)head=n;
   if(face&&n.material.name==='eye_mat')eyeMaterial(n,look);
   if(face&&n===head)n.material.color.copy(gradient('skin',face.CurrentSkinColorOffset));
  });
  if(!rig||!head)throw Error('Деформации головы не загружены');
  const group=new T.Group();
  for(const [k,g] of loaded){
   const node=g.scene.children.find(n=>n.userData.slot);
   node.traverse(n=>{
    if(!n.isSkinnedMesh)return;
    layer(n,look,msg.state[mode][k]);
    if(['body','legs','gloves','cape','hands'].includes(k))shapeClothing(n,face);
    if(k!=='face')n.bind(rig,new T.Matrix4());
    if(['hair','beard','brows'].includes(k)){
     n.material.alphaTest=.28;n.material.metalness=0;n.material.roughness=.78;n.material.alphaToCoverage=true;
     if(face){fit(n,head,k==='hair'&&face.IsHairFlipped);n.material.color.copy(gradient('hair',face.CurrentHairColorOffset))}
    }
    if(face&&k==='hands')n.material.color.copy(gradient('skin',face.CurrentSkinColorOffset));
   });
   group.add(g.scene);
  }

  group.scale.setScalar(face?.scale||1);
  return {group,hero,rig};
}
// Every visitor needs its own skeleton, mixer and mutable materials.
async function makePeer(manifest,mode){
 const {msg,assets}=manifest;
 const loaded=await Promise.all(Object.entries(msg.parts[mode]).map(async([k,id])=>{
   const bytes=await window.inflate(assets[quality+'+'+id]);
   return [k,await loader.parseAsync(bytes,'')];
 }));
 return assemble(loaded,msg,mode);
}
async function render(msg,mode,source){
 const tok=++revision,start=performance.now(),parts=msg.parts[mode],look=msg.looks[mode],face=look.face;
 skin=gradients[msg.gender];
 el('error').textContent='';el('retry3d').hidden=true;
 try{
  const files=Object.entries(parts).map(([k,id])=>[k,window.bundle.assets[quality+'+'+id]]);
  const loaded=await Promise.all(files.map(async([k,file])=>[k,await asset(file)]));
  if(tok!==revision)return;
  const {group,hero,rig}=assemble(loaded,msg,mode);
  if(mixer?.getRoot()!==hero.scene){
   mixer=new T.AnimationMixer(hero.scene);
   mixer.clipAction(hero.animations.find(c=>c.name.includes('idle'))).play();
   mixer.setTime(2);
  }
  pivot.clear();pivot.add(group);

  activeRig=rig;if(home){home.setHero(group,mixer,hero,rig,msg);home.panel(panel);}else center(group);
  trim(files.map(([,file])=>file));
  if(!home)pivot.rotation.y=current?pivot.rotation.y:-.14;
  current=mode;size();if(panel?.control)parent.reportMotion({mode});
  for(const k of ['civilian','battle'])el(k).classList.toggle('on',k===mode);
  el('badge').textContent=(mode==='civilian'?'Гражданская одежда':'Боевая экипировка')+(source==='local'?' · предпросмотр':'');
  el('info').textContent=['body','legs','gloves','head','cape'].map(k=>msg.state[mode][k]?.id).filter(Boolean).join('\n')+'\n\n'+[parts.hair,parts.beard,parts.brows].filter(Boolean).join('\n');
  if(!lite&&!query.has("house")&&query.has("compare"))reference(mode,tok);
  else el('ref').hidden=el('caption').hidden=true;
  const elapsed=performance.now()-start;
  r.render(scene,home?.camera||camera);
  failedMode=null;
  if(document.body.dataset.room)el('loading').hidden=true;
  document.body.dataset.ready='true';performance.mark('blt-frame');
  const event={live:msg.live,source,mode,ms:Math.round(elapsed),received:Date.now(),sent:msg.time,body:parts.body,legs:parts.legs};
  window.history3d.push(event);if(window.history3d.length>120)window.history3d.shift();
  console.log(JSON.stringify(event));

 }catch(e){if(tok===revision){fingerprint=stamp='';failedMode=mode;
   el('loading').hidden=true;
   el('error').textContent='Не удалось загрузить персонажа. '+(navigator.onLine?e.message:'Нет подключения.');
   el('retry3d').hidden=false;console.warn(e.message)}}
}
window.history3d=[];
for(const k of ['battle','civilian'])el(k).onclick=()=>{if(latest){fingerprint='';render(latest,k,'local')}};
let fingerprint='',failedMode;
function retry(){
 if(failedMode&&latest&&navigator.onLine)render(latest,failedMode,'retry');
}
addEventListener('online',retry);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)retry()});
el('retry3d').onclick=()=>{if(failedMode&&latest)render(latest,failedMode,'retry');else parent.location.reload()};
r.domElement.addEventListener('webglcontextlost',e=>{
 e.preventDefault();el('error').textContent='Восстанавливаем 3D…';el('retry3d').hidden=false;
});
r.domElement.addEventListener('webglcontextrestored',()=>location.reload());
function accept(msg){
 if(msg.error){
  ++revision;latest=null;fingerprint='';pivot.clear();el('status').textContent=msg.error;
  el('info').textContent='';el('badge').textContent='';el('name').textContent='BLTHouse';return;
 }
 el('name').textContent=msg.state.owner;
 el('status').classList.toggle('live',msg.live);
 el('status').textContent=msg.live?'Игра подключена':'Снимок из игры';
 const changedMode=!latest||latest.state.mode!==msg.state.mode;
 const mode=changedMode?msg.state.mode:(current||msg.state.mode);
 latest=msg;
 const key=JSON.stringify([msg.home,msg.state.hero,msg.parts[mode],msg.looks[mode],mode,Object.values(msg.parts[mode]).map(id=>window.bundle.assets[quality+'+'+id])]);
 if(fingerprint===key)return;
 fingerprint=key;
 render(msg,mode,msg.live?'game':'snapshot');
}
function connect(){
 const ws=window.initialSocket||new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws'+(query.has('house')?'?house='+encodeURIComponent(query.get('house')):''));
 window.initialSocket=null;
 if(window.initialState){accept(window.initialState);window.initialState=null}
 if(ws.readyState===WebSocket.CLOSED){setTimeout(connect,2500);return}
 ws.onmessage=e=>accept(JSON.parse(e.data));
 ws.onclose=()=>{el('status').classList.remove('live');el('status').textContent='Нет связи';setTimeout(connect,2500)};
}
const clock=new T.Clock();
function frame(){
 if(document.hidden){requestAnimationFrame(frame);return}const dt=clock.getDelta();if(home)home.tick(Math.min(.08,dt));else if(mixer&&!closeUp)mixer.update(Math.min(.1,dt));
 if(current)r.render(scene,home?.camera||camera);if(!current||(!home&&query.has('check')))setTimeout(frame,200);else if(lite)setTimeout(()=>requestAnimationFrame(frame),21);else requestAnimationFrame(frame);
}
let panel,stamp;
let missingTimer;
window.applyPanel=(state)=>{
 if(state.manifest||state.hide){clearTimeout(missingTimer);missingTimer=null}
 if(!missingTimer&&!state.manifest && !state.hide)missingTimer=setTimeout(()=>{
   el('retry3d').hidden=false;
   el('error').textContent='Модель ещё не поступила из игры. Можно обновить просмотр.';
 },15000);
 const changed=state.control!==panel?.control||state.owner!==panel?.owner;
 panel=state;
 home.panel(state);
 pivot.visible=!state.hide;
 if(!state.manifest){
   ++revision;latest=null;current=stamp=fingerprint='';pivot.clear();
   failedMode=null;delete document.body.dataset.ready;
   el('loading').hidden=false;el('loading').textContent=state.text;return;
 }
 const {msg,assets}=state.manifest;
 const key=JSON.stringify([msg.state.hero,msg.time,msg.home.HouseLevel,state.control,assets]);
 if(stamp!==key||changed){
   stamp=key;window.bundle.assets=assets;accept(msg);
 }
};
parent.syncScene();frame();
