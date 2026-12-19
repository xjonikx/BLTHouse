// The WSS address is always read from the static site release. Never take it from a URL parameter.
window.DirectScene=(()=>{
 if(!window.BLT_HOUSE_LIVE_URL){window.syncScene=()=>{};return {reset(){},receive(){}}}
 const models=new Map(),people=new Map();
 let layout={},mine='',login='',state,room='',motion={},ready=false,seq=0,pendingLayout='',delay,timeout,timer;
 const rooms={hall:'зал',shop:'мастерская',family:'семья',yard:'двор'};
 const endpoint=new URL(window.BLT_HOUSE_LIVE_URL);
 endpoint.protocol=endpoint.protocol==='wss:'?'https:':'http:';
 window.sceneRoot=endpoint.origin+'/models/';
 function send(type,body){return HouseLive.send({type,...body})}
 function move(payload){
   if(!ready)return;
   motion={...motion,...payload};
   if(!timer)timer=setTimeout(()=>{timer=null;send('motion',{room,motion})},130);
 }
 window.reportMotion=move;
 window.saveLayout=value=>{
   if(!state?.IsOwnerViewer)return;
   layout=structuredClone(value);
   pendingLayout=String(++seq);
   clearTimeout(delay);clearTimeout(timeout);
   delay=setTimeout(()=>{
     send('layout',{layout,revision:pendingLayout});
     timeout=setTimeout(()=>{if(pendingLayout){pendingLayout='';toast('Нет подтверждения сохранения мебели. Проверь соединение.')}},5000);
   },350);
 };
 window.renderHouseVisitors=()=>{
   const el=document.getElementById('presenceLog');
   if(!el)return;
   el.style.whiteSpace='pre-line';
   el.textContent=[...(ready?[login+' · '+rooms[room]]:[]),...[...people.values()].map(v=>v.actor+' · '+rooms[v.room])].join('\n')||'Пока никого';
 };
 function paint(){
   const frame=document.getElementById('homeFrame')?.contentWindow;
   if(!frame?.applyPanel)return;
   const dest=state?.HouseId,owner=!!state?.IsOwnerViewer;
   const key=({workshop:'shop',family:'family',yard:'yard',shop_clothes:'yard',shop_goods:'yard'})[window.panelRoom]||'hall';
   const control=!!state&&!!mine&&models.has(mine);
   const main=models.get(control?mine:dest);
   const peers=[];
   for(const v of people.values()){
     if(v.room!==key||!models.has(v.source)||v.actor===login)continue;
     peers.push({id:v.actor,manifest:models.get(v.source),motion:v.motion});
   }
   if((!ready||room!==key)&&control){
     ready=true;room=key;
     move({x:owner ? .36 : 1.62,z:1.26,yaw:.18,clip:'idle',mode:motion.mode||'civilian'});
   }
   ready=control;room=key;
   window.renderHouseVisitors();
   frame.applyPanel({room,owner,control,peers,pets:state?.Pets||[],layout,
     hide:!control&&peers.some(v=>v.id===state?.OwnerPlayerId),
     manifest:main&&{...main,msg:{...main.msg,home:{HouseId:dest,HouseLevel:state.HouseLevel||1}}},
     text:state?'Загружаем внешний вид из игры…':'Ждём игру…'});
 }
 window.syncScene=paint;
 function reset(){
   ready=false;state=null;room=login=mine=pendingLayout='';motion={};layout={};models.clear();people.clear();
   clearTimeout(timeout);clearTimeout(delay);clearTimeout(timer);timer=null;paint();
 }
 function receive(m){
   if(m.type==='model')models.set(m.house,m.manifest);
   else if(m.type==='identity'){mine=m.source;login=m.login}
   else if(m.type==='state')state=m.data;
   else if(m.type==='layout'){
     if(pendingLayout&&pendingLayout!==m.revision)return;
     if(pendingLayout){pendingLayout='';clearTimeout(timeout);setFooter('Расстановка сохранена в доме')}
     layout=m.layout;
   }else if(m.type==='motion')people.set(m.actor,m);
   else if(m.type==='leave'){
     const src=people.get(m.actor)?.source;
     people.delete(m.actor);
     if(src!==state?.HouseId&&src!==mine)models.delete(src);
   }else return;
   paint();
 }
 return {receive,reset};
})();
