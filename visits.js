// Twitch identity and source house are resolved on the server. Never infer control from the URL.
window.houseVisits=(()=>{
 const roster=new Map(),sources=new Map();
 let db,channel,dest,row,room,owner,login,self,frame,busy=false,pending=false,seq=0,motion;
 const idle=()=>({x:owner ? .36:1.62,z:1.26,yaw:.18,clip:'idle',mode:'civilian',seq:++seq});
 function source(id){
   if(id===dest)return row;
   if(!sources.has(id)){
     const record={};sources.set(id,record);
     const apply=d=>{
       if(!d||sources.get(id)!==record||Number(record.ts)>Number(d.ts))return;
       Object.assign(record,d);paint();
     };
     record.channel=db.channel('outfit:'+id).on('postgres_changes',{event:'*',schema:'public',table:'blt_house_public',filter:'house_id=eq.'+id},e=>apply(e.new?.house_id?e.new:{manifest:null}))
       .subscribe(status=>{if(status==='SUBSCRIBED')refresh()});
     async function refresh(){
       try{
         const {data,error}=await db.from('blt_house_public').select('manifest,owner_player_id,ts').eq('house_id',id).maybeSingle();
         if(!error)apply(data||{manifest:null});
       }catch{}
     }
     refresh();
   }
   return sources.get(id);
 }
 window.renderHouseVisitors=()=>{
    const el=document.getElementById('presenceLog');
    if(!el)return;
    const names={hall:'зал',shop:'мастерская',family:'семья',yard:'двор'};
    const active=[...roster.values()].filter(v=>v.motion.clip!=='leave');
    el.style.whiteSpace='pre-line';
    el.textContent=active.map(v=>v.actor+' · '+names[v.room]).join('\n')||'Пока никого';
 };
 function paint(){
   window.renderHouseVisitors();
   if(!frame||!row)return;
   const ours=self&&source(self),guest=!owner&&ours&&ours.owner_player_id===login&&ours.manifest;
   const control=owner||!!guest;
   const publicRoom=!!row.public_house&&row.public_house.AllowForeignViewing!==false,visible=owner||publicRoom;
   const manifest=visible&&(guest||row.manifest);
   const peers=[],keep=new Set([self]);
   if(publicRoom)for(const v of roster.values()){
     if(v.room!==room||v.motion.clip==='leave'||(control&&v.actor===login))continue;
     keep.add(v.source_id);
     const src=source(v.source_id);
     if(src?.manifest&&src.owner_player_id===v.actor)peers.push({id:v.actor,manifest:src.manifest,motion:v.motion});
   }
   for(const [id,s] of sources)if(!keep.has(id)){s.channel.unsubscribe();sources.delete(id)}
   const home=row.owner_house||row.public_house;
   const pets=home?.Pets||[];
   frame.applyPanel({room,owner,control,peers,pets,layout:unsaved||row.layout||{},
     hide:!control&&peers.some(p=>p.id===row.owner_player_id),
     manifest:manifest&&{...manifest,msg:{...manifest.msg,home:{HouseId:dest,HouseLevel:home?.HouseLevel||1}}},
     text:visible?'Ожидаем 3D-модель из игры…':'Владелец закрыл дом'});
 }
 function incoming(v){
   if(!v?.motion||v.house_id!==dest||roster.get(v.actor)?.stamp>v.stamp)return;
   roster.set(v.actor,{...v,expires:Date.now()+75000});paint();
 }
 async function refresh(){
   try{
     const {data}=await db.from('blt_house_visits').select('*').eq('house_id',dest);
     if(data)for(const v of data)incoming(v);
   }catch{}
 }
 function send(){
   if(!login||!row?.public_house||row.public_house.AllowForeignViewing===false||document.hidden)return;
   if(busy){pending=true;return}
   pending=false;busy=true;
   window.houseApi({house_id:dest,op:'visit',room,motion}).then(v=>{
     if(self!==v.source){self=v.source;paint()}
   }).catch(()=>{}).finally(()=>{setTimeout(()=>{busy=false;if(pending)send()},145)});
 }
 window.reportMotion=v=>{
   if(!owner&&!self)return;
   if(Object.keys(v).every(k=>motion[k]===v[k]))return;
   motion={...motion,...v,seq:++seq};send();
 };
 document.addEventListener('visibilitychange',()=>{if(dest&&!document.hidden){send();refresh()}});
 setInterval(()=>{
   if(!dest)return;
   for(const [k,v] of roster)if(v.expires<Date.now())roster.delete(k);
   paint();send();
 },27000);
 return (data,key,mine,target)=>{
   if(!data)return;
   const first=!dest,move=room!==key;
   row=data;frame=target;room=key;owner=mine;
   dest=row.house_id;login=window.BLTHouseTwitch?.user?.login?.toLowerCase();
   if(first){
     db=window.BLTHouseSupabaseGetClient();
     channel=db.channel('visits:'+dest).on('postgres_changes',{event:'*',schema:'public',table:'blt_house_visits',filter:'house_id=eq.'+dest},e=>incoming(e.new))
       .subscribe(s=>{if(s==='SUBSCRIBED')refresh()});
   }
   if(move){motion=idle();send()}
   paint();
 };
})();
