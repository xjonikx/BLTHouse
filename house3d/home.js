import * as T from 'three';
const $=id=>document.getElementById(id);
const PI=Math.PI,vec=(x,y,z)=>new T.Vector3(x,y,z),dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const labels={hall:'Большой зал',yard:'Двор',family:'Семья',shop:'Мастерская'};
const clips={clap:'applauder',dance:'tavern_dance_norse',surprise:'convo_greeting_surprise',taunt:'taunts_5',pat:'villager_pick_2',crouch:'crouch_idle',drink:'chair_tavern_drink_forward',toast:'drinker_idle',cheer:'cheering',walk:'walk_forward_unarmed',sit:'chair_sit_idles',greet:'greetings_front_villager',forge:'merchant_smithing_machine_character',reach:'villager_pick_1'};
const rooms={
 hall:[
 ['table','Обеденный стол','bd_table_kitchen_a',-1.6,-1.03,0,.62,'reach'],
 ['seat','Скамья','winterfell_bench_a',-1.62,.12,1,1,'sit'],
 ['chest','Сундук','vlandia_chest_c',2.30,-1.95,0,.91,'chest'],
 ['hearth','Очаг','bd_kitchen_stove_sturgia',-3.22,1.48,0,.71,'fire'],
 ['pot','Горшок','bd_battania_pot_on_trunk_a',3,.97,0,.7,'reach']
 ],
 family:[
 ['beds','Кровать','bed_wodden_straw_b',-2,-1.48,0,.90,'rest'],
 ['cradle','Колыбель','cradle',2.46,-1.4,0,.91,'rock'],
 ['family_table','Семейный стол','bd_table_small_a',2.33,1.5,0,1,'reach'],
 ['seat','Скамья','winterfell_bench_a',-2.37,1.28,1,1,'sit']
 ],
 shop:[
 ['cabinet','Кабинет · рабочий стол','bd_sturgia_table_workstation_b',-2.23,-1.9,1,1.1,'reach'],
 ['anvil','Наковальня','bd_anvil',1.0,-.55,0,.90,'forge'],
 ['chest','Сундук','vlandia_chest_c',2.45,-1.97,0,.86,'chest'],
 ['seat','Скамья','winterfell_bench_a',-2.28,1.5,1,1,'sit'],
 ['fireplace','Горн','bd_kitchen_stove_vlandia',2.94,1.15,0,.82,'fire']
 ],
 yard:[
 ['well','Колодец','bd_waterwell_a',-2.60,-.45,0,.64,'reach'],
 ['rose','Золотая роза','rose1',1.25,-1.73,0,.074,'rose'],
 ['wood','Сено','bd_straw_b_dark',3,-1.56,1,.54,'reach'],
 ['seat','Скамья','winterfell_bench_a',1.93,1.5,1,1.05,'sit'],
 ['pot','Костёр','bd_kitchen_stove_battania',-2.44,1.8,0,.41,'fire']
 ]};
const effects={clap:'Аплодирует',dance:'Танцует',surprise:'Удивляется',taunt:'Вызывает на бой',pat:'Гладит питомца',crouch:'Приседает',feed:'Кормит питомца',rose:'Ухаживает за розой',drink:'За столом',toast:'Поднимает кубок',greet:'Приветствует',cheer:'Ликует',sit:'Сидит',rest:'Отдыхает',fire:'Разводит огонь',chest:'Открывает сундук',forge:'Куёт металл',rock:'Качает колыбель',reach:'Осматривает'};
const cache=new Map();
export async function createHome({scene,r,pivot,stage,loader,lite,makePeer}){
 const camera=new T.OrthographicCamera(-5,5,4,-4,.1,80);
 let azimuth=.252,elevation=.49;
 function orbit(){
  const x=Math.sin(azimuth),z=Math.cos(azimuth),d=15.2*Math.cos(elevation);
  camera.position.set(x*d,1.26+15.2*Math.sin(elevation),z*d);
  camera.lookAt(0,1.26,0);camera.updateMatrixWorld();
  // Cut away walls facing the camera. Furniture stays pickable.
  for(const node of world.children){
   if(node.userData.object||node.isLight)continue;
   const p=node.position;
   const back=p.z<-2.37,side=Math.abs(p.x)>=3.84;
   if(back||side)node.visible=!(back&&z<-.08||side&&Math.sign(p.x)*x>.54);
  }
 }
 const world=new T.Group();scene.add(world);
 const size=()=>{
  const aspect=stage.clientWidth/stage.clientHeight;
  const width=Math.max(10.72,aspect*8.15);
  camera.left=-width/2;camera.right=width/2;camera.top=width/aspect/2;camera.bottom=-camera.top;
  camera.updateProjectionMatrix();r.setSize(stage.clientWidth,stage.clientHeight);
 };
 size();orbit();
 scene.children.filter(n=>n.isLight).forEach(n=>scene.remove(n));
 r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;
 const ambient=new T.HemisphereLight(0xffefd7,0x897461,1.55);
 const sun=new T.DirectionalLight(0xffdeb0,2.1);
 sun.position.set(-4,8,4);sun.castShadow=true;
 Object.assign(sun.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.1,far:23});
 sun.shadow.camera.updateProjectionMatrix();sun.shadow.mapSize.setScalar(lite?512:1024);sun.shadow.bias=-.00032;sun.shadow.normalBias=.018;
 const rim=new T.DirectionalLight(0xc3deff,1.5);rim.position.set(4,4,-7);scene.add(ambient,sun,rim);
 let room='hall',level=1,actual=1,editing=false,selected=null,objects=[],version=0,loaded=false;
 let mixer,hero,rig,playing,goal=[],target=null,act=null,t=0,yaw=0,localKey='',stamp='',saved={},fresh=false,hammer;
 const say=s=>$('hint').textContent=s;
 const normalHint=()=>say(!control?'Просмотр · для прогулки нужен свой открытый дом и вход через Twitch':editing?'Выбери предмет и нажми на свободное место.':((room==='yard'&&actual<4?'Предпросмотр двора · IV уровень. ':room==='shop'&&actual<3?'Предпросмотр мастерской · III уровень. ':'')+'Нажми на пол или предмет.'));
 async function loadRoom(path){
   for(let i=0;;i++)try{
     const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),18000);
     try{
       const r=await fetch('./room/'+path+'.glb',{signal:abort.signal,cache:i?'reload':'default'});
       if(!r.ok)throw Error('HTTP '+r.status);
       const bytes=await r.arrayBuffer();
       if(abort.signal.aborted)throw Error('Истекло время загрузки комнаты');
       return await Promise.race([loader.parseAsync(bytes,''),new Promise((_,fail)=>abort.signal.addEventListener('abort',()=>fail(Error('Повторите загрузку комнаты')),{once:true}))]);
     }finally{clearTimeout(timer)}
   }catch(e){
     if(i>=2||!navigator.onLine)throw e;
     await new Promise(resolve=>setTimeout(resolve,450*3**i));
   }
 }
 const source=(key,path)=>{if(!cache.has(key))cache.set(key,loadRoom(path).catch(e=>{cache.delete(key);throw e}));return cache.get(key)};
 const prop=name=>source(name,'prop-'+name);
 const motion=key=>source(key,'motion-anim_'+clips[key]);
 const tiles=new Map(),texture=new T.TextureLoader();
 function tex(name){
  if(!tiles.has(name)){
   const map=texture.load('./room/tile-'+name+'_d.webp');
   map.wrapS=map.wrapT=T.RepeatWrapping;map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
   tiles.set(name,map);
  }
  return tiles.get(name);
 }
 const cube=new T.BoxGeometry(1,1,1),mats=new Map();
 function box(w,h,d,x,y,z,material,color=0xffffff,repeat=1,parent=world){
  const key=[material,color,repeat].join('/');
  if(!mats.has(key)){
   const map=material?texture.load('./room/tile-'+material+'_d.webp'):null;
   if(map){map.colorSpace=T.SRGBColorSpace;map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(repeat,1);map.anisotropy=4}
   mats.set(key,new T.MeshStandardMaterial({color,map,roughness:.94}));
  }
  const mesh=new T.Mesh(cube,mats.get(key));mesh.scale.set(w,h,d);mesh.position.set(x,y,z);
  mesh.receiveShadow=true;mesh.castShadow=true;parent.add(mesh);return mesh;
 }
 function architecture(){
  const yard=room==='yard',plank=level>=4?'plank_fine_b':'plank_b',floor=yard?'ground_floor_a':room==='shop'?'floor_2':level===1?'plank_b':'plank_floor_a';
  const wall=level===1?'loam_stone_wall':level===2?'adobe_stone_wall_a':'stucco_9';
  box(8.7,.32,6.35,0,-.24,0,'stone_wall_2',0x716356,4);
  for(let i=0;i<3;i++)box(8.42,.09,2.02,0,-.045,(i-1)*2.02,floor,yard?0xe0efc9:0xe1caaa,4);
  const wood=(w,h,d,x,y,z)=>box(w,h,d,x,y,z,plank,level>=4?0x9b6b42:0x967555,Math.max(1,Math.round(w/2)));
  if(yard){
   for(const side of [-1,1]){
    for(let i=0;i<=6;i++)wood(.12,1.04,.14,4.14*side,.5,i-3);
    for(const y of [.28,.78])wood(.11,.18,6,4.09*side,y,0);
   }
   for(let i=-4;i<=4;i++)wood(.11,1,.11,i,.5,-2.93);
   for(const y of [.27,.78])wood(8.34,.16,.12,0,y,-2.85);
   box(4.5,2.7,.25,0,1.35,-3,wall,0xc0ad8e,2);
   for(let i of [-2.2,2.2])wood(.21,2.86,.28,i,1.4,-2.88);
   box(5.2,.22,1.65,0,3,-2.86,level>=4?'plank_fine_b':'thatched_roof_b',0xdbb585,3).rotation.x=.42;
  }else{
   box(8.5,2.88,.18,0,1.43,-3.02,wall,0xd1b793,4);
   for(const x of [-4.16,4.16]){
    box(.16,2.88,3.8,x,1.43,-1.17,wall,0xcbb18a);
    wood(.24,2.96,.21,x,1.47,.72);wood(.24,.18,3.96,x,2.87,-1.18);
    wood(.19,.12,6,x,.12,0);
   }
   for(let i=-4;i<=4;i+=2)wood(.17,2.91,.2,i,1.45,-2.88);
   wood(8.56,.21,.23,0,2.86,-2.9);wood(8.45,.17,.26,0,.18,-2.86);
   if(level>=2)wood(8.44,.115,.18,0,.94,-2.89);
   for(let x of [-2.93,2.93]){
    const pane=box(1.05,1.18,.06,x,1.83,-2.9,null,0xbfd8d2);pane.material.emissive.set(0xa6c8c0);
    for(let dx of [-.57,0,.57])wood(.075,1.35,.17,x+dx,1.8,-2.82);
    for(let y of [1.18,1.87,2.45])wood(1.26,.08,.2,x,y,-2.84);
    if(level>=3)for(let dx of [-.82,.82])wood(.36,1.24,.08,x+dx,1.83,-2.85);
   }
   if(level>=4)for(const x of [-1.52,1.52])wood(1.35,.14,.12,x,2.44,-2.75).rotation.z=Math.sign(x)*.66;
   if(level>=5)for(let i=-4;i<=4;i+=.5)wood(.21,.29,.45,i,2.71,-2.79);
  }
  if(!yard){
   for(const side of [-1,1]){
    for(const z of [-1.77,-.36])wood(.16,2.95,.17,4.03*side,1.43,z);
    for(const z of [-1.15,.12])wood(.13,1.32,.14,4.01*side,2.36,z).rotation.x=.89*side;
    wood(.17,.18,3.8,4.01*side,.62,-1.15);
    wood(.2,.15,3.77,4.01*side,1.97,-1.17);
    wood(.22,.15,3.85,4.01*side,2.66,-1.15);
    wood(8.42,.09,.16,0,.53,-2.83);
    for(const x of [side*2.39,side*3.47])wood(.04,1.22,.12,x,1.83,-2.78);
    wood(1.38,.1,.36,2.93*side,1.16,-2.77);
    for(let i=0;i<4;i++)wood(.04,1.13,.08,side*2.93-.39+i*.26,1.82,-2.81);
   }
   for(let z of [-2.34,-1.38,-.42])wood(.24,.23,.22,-4,z*.05+2.81,z);
  }
  const x=yard?0:1.04;
  wood(1.18,2.13,.13,x,1.05,-2.79);
  for(const s of [-1,1])wood(.13,2.3,.19,x+.65*s,1.13,-2.74);
  wood(1.46,.17,.22,x,2.22,-2.74);
  for(let y of [.34,1.79])wood(1.17,.11,.14,x,y,-2.72);
  wood(1.74,.11,.09,x,1.07,-2.69).rotation.z=.88;
  box(.08,.13,.1,x+.45,1.03,-2.67,null,0x50371b);
 }
 function placeModel(model,parent,x,y,z,scale=1,angle=0,base=true){
  const clone=model.scene.clone(true);clone.scale.setScalar(scale);clone.rotation.y=angle;
  const bounds=new T.Box3().setFromObject(clone),mid=bounds.getCenter(new T.Vector3());
  clone.position.set(x-mid.x,y-(base?bounds.min.y:mid.y),z-mid.z);
  clone.traverse(m=>{if(m.isMesh){m.castShadow=true;m.receiveShadow=true}});
  parent.add(clone);return clone;
 }
 function resizeObject(obj){
  const original=obj.group.scale.x;obj.group.scale.setScalar(1);
  const bounds=new T.Box3().setFromObject(obj.group);
  obj.dx=(bounds.max.x-bounds.min.x)/2;obj.dz=(bounds.max.z-bounds.min.z)/2;
  obj.h=bounds.max.y;obj.group.scale.setScalar(original);
 }
 function save(){
  saved[room]=Object.fromEntries(objects.map(o=>[o.id,[o.group.position.x,o.group.position.z,o.quarter]]));
  parent.saveLayout(saved);try{localStorage.setItem(localKey,JSON.stringify(saved))}catch{say('Браузер запретил сохранение расстановки.')}
 }
 let cup;
 const actions={};
 function prepare(key){
  const current=mixer;
  motion(key).then(g=>{if(current===mixer)actions[key]=mixer.clipAction(g.animations[0])}).catch(e=>say(e.message));
 }
 let control=false,owner=false,desired=[],petSpec,pet,pendingPet,petRetry,petFailures=0;
 let hasCabinet=false,petGoal=null;
 function followPetGoal(){
   if(!pet||!petGoal||room!=='yard')return;
   const dest=nearest({x:petGoal.x,z:petGoal.z});
   pet.route=path(vec(dest.x,.02,dest.z),pet.root.position);
   if(pet.route.length){pet.idle?.stop();pet.walk?.play()}
 }
 const peers=new Map();
 function report(clip='idle',point=pivot.position,item=''){
   if(control)parent.reportMotion({x:point.x,z:point.z,yaw,clip,item});
 }
 function grip(model,hand,tool){
   // In the game rig X points from wrist to knuckles and Z follows the thumb.
   const finger=hand.children.find(n=>n.name==='r_finger0');
   model.position.copy(finger?.position||vec(.084,.015,-.008)).multiplyScalar(.85);
   model.position.y+=tool ? .021:.048;
   model.rotation.set(tool?1.13:PI/2,tool?PI/2:0,0);
   hand.add(model);
 }
 function disposeModel(obj){
   obj.removeFromParent();
   obj.traverse(n=>{
    if(!n.isMesh)return;
    n.skeleton?.dispose();n.geometry.dispose();
    for(const t of Object.values(n.material))if(t?.isTexture)t.dispose();
    for(const u of Object.values(n.material.userData.layers||{}))u.value?.dispose?.();
    n.material.dispose();
   });
 }
 function forget(p){
   p.item?.removeFromParent();p.mix?.stopAllAction();
   if(p.root)disposeModel(p.root);
   peers.delete(p.id);
 }
 function pose(p,key){
   if(p.key===key)return;
   p.key=key;p.item?.removeFromParent();p.item=null;
   const show=clip=>{
     if(!p.root||p.key!==key||peers.get(p.id)!==p)return;
     p.playing?.fadeOut(.16);
     const a=p.playing=p.mix.clipAction(clip).reset().fadeIn(.16).play();
     a.time=({sit:2.86,reach:3.2,forge:.38,idle:2})[key]||0;
     const hand=p.rig.bones.find(n=>n.name==='r_hand');
     if(!hand)return;
     if(key==='forge'&&hammer){
       p.item=hammer.clone();p.item.visible=true;grip(p.item,hand,true);
     }else if(key==='drink'||key==='toast'){
       prop('bd_sturgia_horn_cup').then(g=>{
         if(p.key!==key||peers.get(p.id)!==p)return;
         p.item=new T.Group();placeModel(g,p.item,0,0,0,.85,0,false);grip(p.item,hand,false);
       }).catch(console.warn);
     }
   };
   if(!clips[key])show(p.idle);
   else motion(key).then(g=>show(g.animations[0])).catch(console.warn);
 }
 function applyMotion(p,v){
   if(!p.root||p.seq===v.seq)return;
   const dest=vec(v.x,.02,v.z);
   p.yaw=v.yaw;
   if(p.seq==null)p.root.position.copy(v.clip==='walk'?nearest({x:0,z:1.26}):dest);
   p.seq=v.seq;
   p.route=v.clip==='walk'?path(dest,p.root.position):[];
   p.to=p.route.length?null:dest;
   pose(p,v.clip);
 }
 function syncPeers(){
   if(!loaded)return;
   const byId=new Map(desired.map(d=>[d.id,d]));
   for(const p of peers.values())if(!byId.has(p.id))forget(p);
   for(const d of desired){
     const key=d.id,mode=d.motion.mode||'civilian',msg=d.manifest.msg;
     const outfit=JSON.stringify([msg.state.hero,msg.parts[mode],msg.looks[mode],mode,d.manifest.assets]);
     let p=peers.get(key);
     if(p?.outfit!==outfit){
       if(p)forget(p);
       p={id:key,outfit};peers.set(key,p);
       makePeer(d.manifest,mode).then(({group,hero,rig})=>{
         if(peers.get(key)!==p){disposeModel(group);return}
         p.root=new T.Group();p.root.add(group);scene.add(p.root);
         p.mix=new T.AnimationMixer(hero.scene);p.idle=hero.animations.find(c=>c.name.includes('idle'))||hero.animations[0];p.rig=rig;
         p.playing=p.mix.clipAction(p.idle).play();
         applyMotion(p,p.motion);
       }).catch(e=>{if(peers.get(key)===p)forget(p);console.warn('Гость',e.message)});
     }
     p.motion=d.motion;applyMotion(p,p.motion);
   }
 }
 function advance(p,dt,speed){
   const dest=p.route[0];
   if(!dest)return;
   const pt=p.root.position,d=dist(pt,dest);
   if(!Number.isFinite(p.yaw))p.yaw=0;
   if(d>.001)p.yaw=Math.atan2(dest.x-pt.x,dest.z-pt.z);
   if(d<=dt*speed+.005){pt.copy(dest);p.route.shift()}
   else pt.lerp(dest,dt*speed/d);
   p.root.rotation.y+=Math.atan2(Math.sin(p.yaw-p.root.rotation.y),Math.cos(p.yaw-p.root.rotation.y))*Math.min(1,dt*12);
 }
 // Native clips can include neutral bind frames at either end.
 function idleTick(action,dt){
   if(!action)return;
   const duration=action.getClip().duration;
   if(duration>1.3){
     const margin=Math.min(duration*.21,.65);
     if(action.time<margin||action.time+dt>=duration-margin)action.time=margin;
   }
   if(!action.enabled||!action.isRunning())action.stopFading().setEffectiveWeight(1).setLoop(T.LoopRepeat,Infinity).play();
 }
 function otherTick(dt){
   for(const p of peers.values())if(p.root){
     if(p.playing?.getClip()===p.idle)idleTick(p.playing,dt);
     p.mix.update(dt);
     if(p.route.length){
       advance(p,dt,1.65);if(!p.route.length)pose(p,'idle');
     }else{
       if(p.to)p.root.position.lerp(p.to,Math.min(1,dt*8));
       p.root.rotation.y+=Math.atan2(Math.sin(p.yaw-p.root.rotation.y),Math.cos(p.yaw-p.root.rotation.y))*Math.min(1,dt*12);
     }
     if(p.key==='forge'&&p.playing.time>1.67)p.playing.time=.4;
     if(p.key==='sit'&&p.playing.time>19)p.playing.time=3.12;
   }
   if(!pet)return;
   if(pet.route.length){
     advance(pet,dt,1.55);
     if(!pet.route.length){pet.walk?.stop();pet.idle?.play()}
   }
   pet.mix.update(dt);
 }
 function summon(){
   if(!owner||!pet)return;
   const dest=nearest({x:pivot.position.x-.76,z:pivot.position.z+.1});
   petGoal={x:+dest.x.toFixed(3),z:+dest.z.toFixed(3)};
   followPetGoal();
   parent.reportMotion({pet:petGoal});
 }
 function yardPet(){
   const kind=room==='yard'&&petSpec?.Kind;
   if(pet&&pet.kind!==kind){pet.mix.stopAllAction();disposeModel(pet.root);pet=null}
   if(!kind){clearTimeout(petRetry);petRetry=null;petFailures=0;return}
   if(!loaded||!['dog','cat','chicken','goose'].includes(kind)||pet||pendingPet||petRetry)return;
   pendingPet=true;
   loadRoom(kind).then(g=>{
      if(room!=='yard'||kind!==petSpec?.Kind){disposeModel(g.scene);return}
      const root=new T.Group();root.add(g.scene);
      g.scene.scale.multiplyScalar(kind==='dog' ? .73:.94);
      const mix=new T.AnimationMixer(g.scene);
      const action=k=>{const a=g.animations.find(c=>c.name.includes(k));return a&&mix.clipAction(a)};
      const idle=action('idle'),walk=action('walk');
      if(idle)idle.play();else if(walk){walk.play();walk.paused=true}
      mix.update(0);g.scene.position.y-=new T.Box3().setFromObject(g.scene,true).min.y;
      if(!idle&&walk){walk.stop();walk.paused=false}
      root.position.copy(nearest({x:-1,z:.6}));scene.add(root);
      g.scene.traverse(n=>{if(n.isSkinnedMesh)n.frustumCulled=false});
      root.userData.pet=true;
      pet={root,mix,kind,idle,walk,route:[],yaw:0};followPetGoal();
      petFailures=0;
   }).catch(e=>{
      console.warn('Питомец',e.message);
      if(room==='yard'&&kind===petSpec?.Kind){
        petRetry=setTimeout(()=>{petRetry=null;yardPet()},Math.min(30000,1200*2**Math.min(5,petFailures++)));
      }
   }).finally(()=>{pendingPet=false;if(kind!==petSpec?.Kind)yardPet()});
 }
 function holdCup(){
  const owner=act;
  prop('bd_sturgia_horn_cup').then(g=>{
   const hand=rig?.bones.find(b=>b.name==='r_hand');
   if(!hand||owner!==act)return;
   cup=new T.Group();placeModel(g,cup,0,0,0,.85,0,false);grip(cup,hand,false);cup.visible=false;
  }).catch(e=>say(e.message));
 }
 function animate(key,fade=.25){
  const next=actions[key]||actions.idle;if(!next||next===playing)return;
  if(playing)playing.fadeOut(fade);
  next.reset().fadeIn(fade).play();
  next.time=({sit:2.86,reach:3.2,forge:.38,idle:2})[key]||0;
  playing=next;
 }
 function stop(){
  goal=[];target=null;
  if(act){
   const o=act.obj;
   if(cup){cup.removeFromParent();cup=null}
   if(o?.lid)o.lid.rotation.x=0;
   if(o?.kind==='rock')o.model.rotation.z=0;
   if(act.returnPos)pivot.position.copy(act.returnPos);
   if(hammer)hammer.visible=false;
   act=null;
  }
  animate('idle');
 }
 const invalid=(o,x,z)=>Math.abs(x)+o.dx>4.01||Math.abs(z)+o.dz>2.82||
  objects.some(other=>other!==o&&Math.abs(other.group.position.x-x)<o.dx+other.dx+.06&&Math.abs(other.group.position.z-z)<o.dz+other.dz+.06)||
  Math.abs(pivot.position.x-x)<o.dx+.26&&Math.abs(pivot.position.z-z)<o.dz+.26;
 function move(o,x,z){
  if(invalid(o,x,z)){say('Мало места. Выбери свободный участок пола.');return false}
  o.group.position.set(x,0,z);save();say(o.title+' · сохраняем расстановку…');return true;
 }
 function rotate(){
  if(!selected){say('Сначала выбери мебель.');return}
  const o=selected,{x,z}=o.group.position;
  o.group.rotation.y+=PI/2;resizeObject(o);
  if(invalid(o,x,z)){o.group.rotation.y-=PI/2;resizeObject(o);say('Недостаточно места для поворота.');return}
  o.quarter=(o.quarter+1)%4;save();say(o.title+' · поворот сохранён');
 }
 function select(o){
  if(selected)selected.group.scale.setScalar(1);
  selected=o;if(selected)selected.group.scale.setScalar(1.025);
  $('turn').disabled=!o;
  if(o)say(o.title+' · укажи место на полу или поверни предмет.');
 }
 function edit(value){
  stop();editing=value;select(null);$('turn').hidden=$('reset').hidden=!editing;
  $('edit').classList.toggle('on',editing);$('edit').textContent=editing?'Готово':'Переставить';normalHint();
 }
 const bulbs=[];
 const ember=new T.IcosahedronGeometry(.6,0),fireMats=[0xff6723,0xffbc47,0xffdd85].map(color=>new T.MeshBasicMaterial({color,transparent:true,opacity:.83}));
 async function change(key){
  const seq=++version;for(const p of peers.values())forget(p);
  loaded=false;edit(false);world.clear();objects=[];bulbs.length=0;room=key;yardPet();
  $('error').textContent='';$('retry3d').hidden=true;camera.zoom=1;camera.updateProjectionMatrix();
  $('loading').hidden=false;$('loading').textContent='Открываем · '+labels[room];
  for(let b of $('rooms').children)b.classList.toggle('on',b.dataset.room===key);
  const yard=key==='yard';
  sun.color.set(yard?0xffecd4:0xffdfad);sun.intensity=yard?2.55:2.08;ambient.intensity=yard?2.16:1.8;
  const list=rooms[key].filter(a=>a[0]!=='cabinet'||hasCabinet).map(a=>a.slice());
  if(level>=4&&key==='family')list[0][2]='bed_tavern_a';
  const need=[...list.map(row=>row[2]),'bd_lantern_sturgia_a','bd_sturgia_pot_b'];
  if(list.some(x=>x[7]==='chest'))need.push('vlandia_chest_c_lid');
  if(level>=3&&!yard)need.push('carpet_empire_a');
  if(key==='hall')need.push('bd_aserai_plate_cupper','bd_sturgia_horn_cup');
  if(key==='yard')need.push('bd_cart_wheel_b','bd_sturgian_buttertub_a','bd_roasting_spit_b');
  if(key==='family')need.push('bd_yarn_a','bd_pillow_d');
  if(key!=='yard')need.push('bd_sturgian_buttertub_a');
  if(key==='shop')need.push('bd_pickaxe_a','bd_kitchen_stove_vlandia','blacksmith_hammer_handle','blacksmith_hammer_tip');
  try{
   const models=Object.fromEntries(await Promise.all([...new Set(need)].map(async id=>[id,await prop(id)])));
   if(seq!==version)return;
   architecture();
   if(level>=3&&!yard)placeModel(models.carpet_empire_a,world,0,.012,.36,.83,PI/2);
   if(key==='yard'){
    placeModel(models.bd_cart_wheel_b,world,-3.16,0,-2.55,.76);
    placeModel(models.bd_sturgian_buttertub_a,world,1.33,0,-2.37,1.1);
    placeModel(models.bd_sturgian_buttertub_a,world,1.82,0,-2.40,.75);
   }else{
    for(const side of [-1,1]){
     box(1.33,.07,.35,-.92,side<0?1.18:2.22,-2.64,'plank_b',0x89582e);
     for(const i of [0,1,2])placeModel(models.bd_sturgia_pot_b,world,-1.31+i*.41,side<0?1.22:2.26,-2.61,.62+((i+(side===1?1:0))%3)*.17,0);
    }
    placeModel(models.bd_sturgian_buttertub_a,world,3.58,0,-.52,1);
    if(key==='shop')placeModel(models.bd_pickaxe_a,world,-3.73,0,-.47,.96,1.5);
   }
   for(const [id,title,file,x,z,q,scale,kind] of list){
    const group=new T.Group();world.add(group);
    const model=placeModel(models[file],group,0,0,0,scale,q*PI/2);
    const o={id,title,group,model,kind,quarter:0};group.userData.object=o;
    if(kind==='chest'){
     const hinge=new T.Group();hinge.position.set(0,.69*scale,-.3*scale);group.add(hinge);
     placeModel(models.vlandia_chest_c_lid,hinge,0,-.045,.29*scale,scale,0);o.lid=hinge;
    }
    if(id==='table'||id==='family_table'){
     placeModel(models.bd_sturgia_pot_b,group,.12,.805*scale,0,.8);
     if(id==='table'){
      for(const x of [-.98,.97]){
       placeModel(models.bd_aserai_plate_cupper,group,x,.804*scale,0,.85);
       placeModel(models.bd_sturgia_horn_cup,group,x-.26,.81*scale,-.17);
      }
     }
     if(level>=2)placeModel(models.bd_lantern_sturgia_a,group,-.36,.805*scale,.05,.79);
    }
    if(id==='beds')placeModel(models.bd_pillow_d,group,-.96,level<4?.45:.49,0,.57,PI/2);
    if(id==='family_table')placeModel(models.bd_yarn_a,group,-.32,.69,0,.51,PI/2);
    if(kind==='fire'){
     if(key==='yard')placeModel(models.bd_roasting_spit_b,group,0,.18,0,.61);

     const light=new T.PointLight(0xff8024,2,2.7);light.position.set(0,.61,.41);group.add(light);o.fire=light;
     o.flames=[];o.burning=true;o.base=key==='yard'?.22:.60*scale;
     for(let i=0;i<9;i++){
      const flame=new T.Mesh(ember,fireMats[i%3]);
      flame.scale.set(.12,.2,.11);flame.position.set(Math.sin(2.4*i)*.21,o.base,.16+Math.cos(2.4*i)*.1);
      o.flames.push(flame);group.add(flame);
     }
    }
    const a=saved[room]?.[id]||[x,z,0];
    group.position.set(a[0],0,a[1]);o.quarter=a[2];group.rotation.y=a[2]*PI/2;
    resizeObject(o);objects.push(o);
   }
   for(const x of (yard?[1.32]:[-1.27,2.02])){
    const lantern=placeModel(models.bd_lantern_sturgia_a,world,x,1.58,-2.61,.98);
    const l=new T.PointLight(0xffa143,3.8,3.4);l.position.set(x,1.79,-2.28);world.add(l);bulbs.push(l);
   }
   if(key==='shop'){
    if(hammer)hammer.removeFromParent();
    hammer=new T.Group();
    placeModel(models.blacksmith_hammer_handle,hammer,0,.104,0,1,0,false);
    placeModel(models.blacksmith_hammer_tip,hammer,0,.305,0,1,0,false);
    hammer.visible=false;
   }
   orbit();
   const pos=nearest({x:control&&!owner?1.62:.36,z:1.26});
   pivot.position.set(pos.x,.02,pos.z);pivot.rotation.y=yaw=.18;
   if(pet){
     pet.route=[];pet.walk?.stop();pet.idle?.play();
     pet.root.position.copy(nearest(pet.root.position));
   }
   loaded=true;$('loading').hidden=true;document.body.dataset.room=key;syncPeers();yardPet();report();
   normalHint();
  }catch(e){if(seq===version){$('loading').hidden=true;$('error').textContent='Не удалось открыть комнату. '+e.message;$('retry3d').hidden=false;console.warn(e.message)}}
 }
 const step=.18;
 function free(x,z){
  return Math.abs(x)<3.86&&Math.abs(z)<2.57&&!objects.some(o=>Math.abs(x-o.group.position.x)<o.dx+.24&&Math.abs(z-o.group.position.z)<o.dz+.24);
 }
 function nearest(p){
  let min=Infinity,best=null;
  for(let x=-21;x<=21;x++)for(let z=-14;z<=14;z++){
   const v=vec(x*step,.02,z*step),d=dist(v,p);
   if(d<min&&free(v.x,v.z)){min=d;best=v}
  }
  return best||pivot.position.clone();
 }
 function path(to,origin=pivot.position){
  const start=nearest(origin),end=nearest(to);
  const id=p=>Math.round(p.x/step)+Math.round(p.z/step)*100;
  const queue=[start],came=new Map([[id(start),null]]);
  for(let k=0;k<queue.length;k++){
   const cur=queue[k];
   if(id(cur)===id(end)){
    const plan=[];let p=cur;
    while(p){plan.unshift(p);p=came.get(id(p))}
    return plan;
   }
   for(let [x,z] of [[1,0],[0,1],[-1,0],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){
    const next=vec(cur.x+x*step,.02,cur.z+z*step);
    if(came.has(id(next))||!free(next.x,next.z))continue;
    if(x&&z&&(!free(cur.x,next.z)||!free(next.x,cur.z)))continue;
    came.set(id(next),cur);queue.push(next);
   }
  }
  return [];
 }
 const seatTaken=o=>o&&['seat','beds'].includes(o.id)&&desired.some(v=>v.motion.item===o.id&&['walk','sit','drink'].includes(v.motion.clip));
 window.seatBusy=id=>{
   if((target?.id||act?.obj?.id)!==id)return;
   stop();report();say('Место уже занято');
 };
 window.petInteraction=action=>{
   if(!pet||!owner||room!=='yard'||!control)return;
   pet.route=[];pet.walk?.stop();pet.idle?.play();
   go(null,{id:'pet',kind:action==='pet_feed'?'feed':'pat',title:petSpec.Name,group:pet.root,quarter:0,dx:.15,dz:.15});
 };
 function go(p,o){
  if(!control){say('Только просмотр · для прогулки нужен свой открытый дом и вход через Twitch.');return}
  stop();
  if(o?.id==='table'||o?.id==='family_table'){
   const seat=objects.find(i=>i.kind==='sit');
   if(seat&&dist(seat.group.position,o.group.position)<2.05){
    const v=o.group.position.clone().sub(seat.group.position);
    const angle=seat.quarter*PI/2;
    if(Math.abs(Math.cos(angle)*v.z+Math.sin(angle)*v.x)>.65){
     const dir=Math.sign(Math.cos(angle)*v.z+Math.sin(angle)*v.x);
     o={...seat,kind:'drink',title:o.title,dir};
    }
   }
  }
  if(o){
   if(seatTaken(o)){report();say('Место уже занято');return}
   p=o.group.position.clone();
   const q=o.quarter*PI/2+(o.kind==='drink'&&o.dir===1?PI:0)+(o.kind==='forge'||o.id==='well'?PI/2:0);
   p.x+=Math.sin(q)*(o.dx+.33);p.z+=Math.cos(q)*(o.dz+.34);
  }
  let route=path(p);
  if(o&&o.kind!=='sit'&&o.kind!=='rest'&&(!route.length||dist(route.at(-1),p)>.68)){
   for(const [x,z] of [[-1,0],[1,0],[0,-1],[0,1]]){
    p=vec(o.group.position.x+x*(o.dx+.34),.02,o.group.position.z+z*(o.dz+.34));
    route=path(p);if(route.length&&dist(route.at(-1),p)<.49)break;
   }
  }
  if(!route.length||o&&dist(route.at(-1),p)>.68){report();say('К предмету не подойти. Освободи место перед ним.');return}
  goal=route;target=o;report('walk',route.at(-1),o?.id);
  if(o){
   const key=({feed:'pat',pat:'pat',rose:'pat',drink:'drink',sit:'sit',rest:'sit',forge:'forge',rock:'reach',reach:'reach',chest:'reach',fire:'reach'})[o.kind];
   prepare(key);
  }
  say(o?'Идёт · '+o.title:'Идёт');animate('walk',.13);
 }
 function interact(o){
  if(seatTaken(o)){window.seatBusy(o.id);return}
  const pos=o.group.position;
  act={obj:o,time:0};target=null;
  let clip=['feed','pat','rose'].includes(o.kind)?'pat':'reach';
  if(o.kind==='chest'&&owner&&room==='hall')parent.switchTab?.('storage');
  yaw=Math.atan2(pos.x-pivot.position.x,pos.z-pivot.position.z);
  if(o.kind==='sit'||o.kind==='rest'||o.kind==='drink'){
   act.returnPos=pivot.position.clone();yaw=o.quarter*PI/2;
   if(o.dir===-1)yaw+=PI;
   const offset=o.kind==='rest'?o.dz-.08:.075;
   act.end=vec(pos.x+Math.sin(yaw)*offset,.015,pos.z+Math.cos(yaw)*offset);clip=o.kind==='drink'?'drink':'sit';
   if(clip==='drink')holdCup();
  }else if(o.kind==='forge'){
   clip='forge';const hand=rig?.bones.find(b=>b.name==='r_hand');
   if(hand&&hammer){grip(hammer,hand,true);hammer.visible=false}
  }else if(o.kind==='fire'){o.burning=!o.burning}
  act.clip=clip;animate(clip);report(clip,act.end||pivot.position,o.id);
  say(effects[o.kind]+' · '+o.title);
 }
 function tick(dt){
  t+=dt;
  for(let i=0;i<bulbs.length;i++)bulbs[i].intensity=3.5+.23*Math.sin(t*7+i)+.17*Math.sin(t*13);
  if(!loaded||!mixer)return;
  if(playing===actions.idle)idleTick(playing,dt);
  mixer.update(dt);otherTick(dt);
  for(const o of objects)if(o.fire){
   const heat=o.burning?1:.32;
   o.fire.intensity=heat*(4+Math.sin(11*t)+.47*Math.cos(23*t));
   o.flames.forEach((f,i)=>{
    const phase=i*1.93+t*(3+i%3);f.scale.y=(.08+.21*(1+Math.sin(phase)))*heat;
    f.rotation.z=Math.sin(phase)*.31;f.position.y=o.base+f.scale.y*.38;
   });
  }
  if(goal.length){
   const p=goal[0],d=dist(p,pivot.position);
   if(d>.001)yaw=Math.atan2(p.x-pivot.position.x,p.z-pivot.position.z);
   if(d<=dt*1.65+.005){pivot.position.copy(p);goal.shift()}
   else pivot.position.lerp(p,dt*1.65/d);
   if(!goal.length){if(target){const call=target.id!=='pet';interact(target);if(call)summon()}else{animate('idle');report();summon();normalHint()}}
   else animate('walk',.13);
  }
  if(act){
   act.time+=dt;
   const o=act.obj,elapsed=act.time;
   if(act.end)pivot.position.lerpVectors(act.returnPos,act.end,T.MathUtils.smoothstep(elapsed,0,.45));
   if(o?.lid)o.lid.rotation.x=-1.42*T.MathUtils.smoothstep(elapsed,.1,.76);
   if(o?.kind==='rock')o.model.rotation.z=Math.sin(elapsed*3.3)*.10;
   if(actions[act.clip])animate(act.clip);
   const held=playing===actions[act.clip]&&playing.getEffectiveWeight()>.6;
   if(cup)cup.visible=held;
   if(hammer)hammer.visible=held&&act.clip==='forge';
   if(act.clip==='forge'&&playing===actions.forge&&playing.time>1.67)playing.time=.4;
   if(act.clip==='sit'&&playing===actions.sit&&playing.time>19)playing.time=3.12;
   if(!act.end&&elapsed>(act.clip==='toast'?11:act.clip==='dance'?14:act.clip==='cheer'?7:4.3)){stop();report();normalHint()}
  }
  pivot.rotation.y+=Math.atan2(Math.sin(yaw-pivot.rotation.y),Math.cos(yaw-pivot.rotation.y))*Math.min(1,dt*12);
 }
 const ray=new T.Raycaster(),ground=new T.Plane(vec(0,1,0),0);
 function hit(e){
  const bounds=stage.getBoundingClientRect();
  ray.setFromCamera(new T.Vector2((e.clientX-bounds.left)/bounds.width*2-1,1-(e.clientY-bounds.top)/bounds.height*2),camera);
  const p=ray.ray.intersectPlane(ground,new T.Vector3());
  const targets=objects.map(o=>o.group);
  if(pet&&owner&&!editing&&room==='yard')targets.push(pet.root);
  let obj=ray.intersectObjects(targets,true)[0]?.object;
  while(obj&&!obj.userData.object&&!obj.userData.pet)obj=obj.parent;
  if(obj?.userData.pet)return {p,o:{id:'pet',title:'Погладить · '+petSpec.Name}};
  return {p,o:obj?.userData.object};
 }
 const touch=new Map();
 let down,startDistance=0,baseZoom=1;
 const zoom=z=>{camera.zoom=T.MathUtils.clamp(z,.8,2.4);camera.updateProjectionMatrix()};
 stage.onwheel=e=>{e.preventDefault();zoom(camera.zoom*Math.exp(-.001*e.deltaY))};
 stage.onpointermove=e=>{
  if(touch.has(e.pointerId))touch.set(e.pointerId,{x:e.clientX,z:e.clientY});
  if(touch.size===2&&startDistance>0){
   const [a,b]=[...touch.values()];zoom(baseZoom*dist(a,b)/startDistance);
  }
  if(down&&!editing&&touch.size===1){
   const dx=e.clientX-down.x,dy=e.clientY-down.y;
   if(down.drag||Math.hypot(dx,dy)>6){
    down.drag=true;azimuth=down.az-dx*.009;
    elevation=T.MathUtils.clamp(down.el+dy*.006,.19,1.24);orbit();
   }
  }
  if(!down&&e.pointerType==='mouse'&&loaded){
   const {o}=hit(e);stage.title=o?o.title:'';
  }
 };
 stage.onpointerdown=e=>{
  if(!loaded||!mixer)return;
  stage.setPointerCapture(e.pointerId);touch.set(e.pointerId,{x:e.clientX,z:e.clientY});
  if(touch.size>=2){const [a,b]=[...touch.values()];baseZoom=camera.zoom;startDistance=dist(a,b);down=null;return}
  const {o}=hit(e);
  down={o,az:azimuth,el:elevation,x:e.clientX,y:e.clientY};if(editing&&o)select(o);
 };
 stage.onpointerup=e=>{
  touch.delete(e.pointerId);if(!down||!loaded)return;
  const {p,o}=hit(e),a=down;down=null;
  if(a.drag)return;
  if(editing){
   if(selected&&p&&(Math.hypot(e.clientX-a.x,e.clientY-a.y)>5||!o))move(selected,Math.round(p.x*10)/10,Math.round(p.z*10)/10);
   else if(o)select(o);
  }else if(o?.id==='pet')parent.strokePet?.(petSpec.PetId);
  else if(o||p)go(p,o);
 };
 stage.onpointercancel=e=>{touch.delete(e.pointerId);down=null};
 $('camera').onclick=()=>{azimuth=.252;elevation=.49;zoom(1);orbit()};
 $('pose').onchange=e=>{
  const key=e.target.value;e.target.value='';
  if(!control||!loaded||!key)return;
  edit(false);report(key);if(key==='idle')return;
  act={clip:key,time:0};say(effects[key]);prepare(key);
  if(key==='toast')holdCup();
 };
 $('edit').onclick=()=>{edit(!editing);report()};$('turn').onclick=rotate;
 $('reset').onclick=()=>{delete saved[room];parent.saveLayout(saved);try{localStorage.setItem(localKey,JSON.stringify(saved))}catch{}change(room)};
 $('rooms').onclick=e=>{if(e.target.dataset.room)change(e.target.dataset.room)};
 $('level').onchange=()=>{level=+$('level').value||actual;change(room)};
 $('inspect').href='./'+location.search;
 function setHero(group,next,g,rigNext,msg){
  const newHero=mixer!==next;
  mixer=next;rig=rigNext;
  group.position.set(0,0,0);group.traverse(n=>{if(n.isMesh){n.castShadow=true;n.receiveShadow=true}});
  if(newHero){
   if(act)stop();
   for(const k of Object.keys(actions))delete actions[k];
   playing=actions.idle=mixer.clipAction(g.animations.find(c=>c.name.includes('idle'))||g.animations[0]).reset().setLoop(T.LoopRepeat,Infinity).play();
   playing.time=Math.min(2,playing.getClip().duration/2);
   motion('walk').then(x=>{if(next===mixer)actions.walk=mixer.clipAction(x.animations[0])}).catch(e=>say(e.message));
  }
  const key='blthouse.layout.v1.'+(msg.home?.HouseId||msg.state.hero);
  const props=msg.home||{};
  if(localKey!==key||actual!==(props.HouseLevel||1)){
   localKey=key;actual=props.HouseLevel||1;level=+$('level').value||actual;
   $('level').firstElementChild.textContent='Дом '+['','I','II','III','IV','V'][actual];
   // The parent already supplied the latest server layout or the pending draft.
   change(room);
  }
 }
 if(location.search.includes('check'))window.houseQA=()=>({room,loaded,control,peers:[...peers.values()].map(p=>[p.id,!!p.root,p.key,p.root?.position.toArray()]),pet:pet?.kind,petVisible:!!pet&&pet.root.parent===scene&&pet.root.matrixWorld.elements.every(Number.isFinite),petPos:pet?.root.position.toArray(),petMoving:!!pet?.route.length,grip:cup?.visible||hammer?.visible,azimuth,elevation,walking:goal.length,action:act?.clip,playing:playing?.getClip()?.name,pelvis:rig?.bones[0].position.z,at:playing?.time,position:pivot.position.toArray(),items:objects.map(o=>{
  const p=o.group.position.clone();p.y=o.h*.48;p.project(camera);const b=stage.getBoundingClientRect();return [o.id,b.left+(p.x+1)*b.width/2,b.top+(1-p.y)*b.height/2,o.group.position.toArray()];})});
 return {size,camera,tick,setHero,panel(state){
   const {room:key,layout,pets}=state;
   const cabinetChanged=hasCabinet!==!!state.cabinet;
   hasCabinet=!!state.cabinet;
   if(!state.owner&&state.petGoal&&JSON.stringify(state.petGoal)!==JSON.stringify(petGoal)){
     petGoal=state.petGoal;followPetGoal();
   }
   const changedControl=control!==state.control;
   control=state.control;owner=state.owner;desired=state.peers;petSpec=pets[0];
   $('pose').disabled=!control;
   if(changedControl)stop();
   if(control&&key===room&&((target&&seatTaken(target))||(act?.obj&&seatTaken(act.obj))))window.seatBusy(target?.id||act?.obj?.id);
   $('edit').hidden=!owner;
   if(!owner&&editing)edit(false);
   const next=JSON.stringify(layout||{});
   const changed=next!==JSON.stringify(saved);
   if(changed&&!editing)saved=JSON.parse(next);
   if(localKey&&(changedControl||(cabinetChanged&&key==="shop")||key!==room||(changed&&!editing)))change(key);else{syncPeers();yardPet()}
 }}
}