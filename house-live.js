/* BLTHouse. No commands are replayed when a socket reconnects. */
const HouseLive = (() => {
  const url = String(window.BLT_HOUSE_LIVE_URL || '').trim();
  const enabled = !!url;
  const images = new Map();
  let active, retry, watchdog, pending, attempt = 0, version = '', online = false;
  function busy(value) {
    document.getElementById('rightContent').inert=value;
    document.getElementById('app').classList.toggle('waiting',value);
  }
  function finish(ok,message) {
    if(!pending)return;
    const action=pending;
    pending=null;
    clearTimeout(action.timer);
    busy(false);
    toast(message);
    setFooter(message);
    action.resolve({ok,msg:message,actionId:action.id});
  }
  function lost(label) {
    online=false;
    window.DirectScene?.reset();
    version='';
    finish(false,'Связь прервалась. Проверьте результат перед повтором.');
    images.clear();
    closeModal();
    closeInteract();
    if(house) {
      house=normalize({HouseId:house.houseId, DisplayName:'BLTHouse', StatusText:label, HouseLevelRoman:'—'});
      renderAll();
    }
    setSync(false,label);
    setFooter('Управление недоступно · '+label);
  }
  function mountPictures(){
    for(const node of document.querySelectorAll('.room-person[data-person-id]')){
      let png=images.get(node.dataset.personId);
      if(!png)continue;
      let img=node.querySelector('img.living');
      if(!img) {
        img=document.createElement('img');img.className='living';img.alt='';
        img.draggable=false;
        img.onload=()=>node.classList.add('rendered');
        img.onerror=()=>{node.classList.remove('rendered');const note=node.querySelector('.no-portrait');if(note)note.textContent='Портрет недоступен';};
        node.prepend(img);
      }
      if(img.src!==png)img.src=png;
    }
    document.querySelectorAll('[data-portrait]').forEach(img=>{
      const png=images.get(img.dataset.portrait);
      if(png && img.src!==png){img.hidden=false;img.src=png;}
    });
  }
  function connect() {
    clearTimeout(retry);
    const {houseId}=parseRoute();
    if(!houseId)return showBoot('Выберите дом','Откройте ссылку своего дома из игры.');
    let endpoint;
    try {
      endpoint=new URL(url);
      if(endpoint.protocol!=='wss:' && !(endpoint.protocol==='ws:' && ['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname)))throw Error();
    } catch {return showBoot('Недоступная точка подключения','Сервер дома ещё не настроен');}
    if(!house){
      house=normalize({HouseId:houseId,DisplayName:'BLTHouse',StatusText:'Ждём ответ игры',HouseLevelRoman:'—'});
      renderAll();
    }
    setSync(false,'Подключение…');
    if(!/^house_[A-Za-z0-9_-]{1,60}$/.test(houseId))return showBoot('Ошибка ссылки','Проверьте адрес дома.');
    let ws;
    try{ws=active=new WebSocket(endpoint);}
    catch{return showBoot('Нет связи','Проверьте адрес WebSocket.');}
    let last=Date.now();
    watchdog=setInterval(()=>{
      if(Date.now()-last>45000) ws.close();
      else if(ws.readyState===1) ws.send('{"type":"pulse"}');
    },15000);
    ws.onopen=()=>ws.send(JSON.stringify({type:'join',house:houseId,token:window.BLTHouseTwitch?.token||''}));
    ws.onmessage=({data})=>{
      if(active!==ws)return;
      last=Date.now();
      let msg;
      try{msg=JSON.parse(data);}catch{return;}
      if(msg.type==='alive')return;
      if(msg.type==='login_failed'){toast('Не удалось подтвердить Twitch. Доступен просмотр.');return;}
      if(msg.type!=='state')window.DirectScene.receive(msg);
      if(msg.type==='ack'){
        if(pending?.id===msg.id)finish(!!msg.ok,msg.message||(msg.ok?'Выполнено':'Игра отклонила действие'));
        return;
      }
      if(msg.type==='portrait' && online && msg.house===houseId && typeof msg.png==='string' && msg.png.length<=350000){
        images.set(msg.hero,'data:image/png;base64,'+msg.png);
        mountPictures();return;
      }
      if(msg.type==='state' && msg.data?.HouseId===houseId && msg.version){
        const next=normalize(msg.data);
        if(next.isOwnerViewer && online)mergeShopFromIncoming(next);
        if(!online)images.clear();
        const currentIds=new Set([next.ownerHeroId,...next.residents.map(p=>p.heroId),...next.guests.map(p=>p.heroId)]);
        for (const id of images.keys()) if(!currentIds.has(id))images.delete(id);
        attempt=0;online=true;version=msg.version;
        house=next;window.DirectScene.receive(msg);
        scheduleRenderAll();
        refreshGameStatusUi();
        if(!pending)setFooter(next.isOwnerViewer?'Вы управляете домом':'Гостевой просмотр');
      }else if(['offline','private','missing'].includes(msg.type)){
        attempt=0;
        lost(({offline:'Кампания не подключена',private:'Дом закрыт для гостей',missing:'Дом не найден'})[msg.type]);
      }
    };
    ws.onclose=()=>{
      if(active!==ws)return;
      clearInterval(watchdog);
      lost('Восстанавливаем связь…');
      retry=setTimeout(connect,Math.min(15000,600*2**Math.min(attempt++,5))+Math.random()*350);
    };
  }
  function action(name,extra={}){
    if (!online || active?.readyState!==1 || !house?.isOwnerViewer || pending) {
      const msg=pending?'Дождитесь ответа игры':!online?'Нет связи с игрой':'Действие доступно владельцу';
      toast(msg);return Promise.resolve({ok:false,msg});
    }
    const id=crypto.randomUUID();
    return new Promise(resolve=>{
      pending={id,resolve,timer:setTimeout(()=>{
        finish(false,'Нет подтверждения. Сверяем состояние дома…');
        active.close();
      },10000)};
      busy(true);
      setFooter('Игра обрабатывает действие…');
      try{active.send(JSON.stringify({type:'action',id,version,action:name,target:String(extra.target??''),value:String(extra.value??'')}));}
      catch {finish(false,'Не удалось передать действие');active.close();}
    });
  }
  function disconnect(){
    const old=active;active=null;
    clearInterval(watchdog);clearTimeout(retry);
    if(old)old.close();
    images.clear();
    lost('Нет соединения');
  }
  if(enabled){
    window.addEventListener('pagehide',disconnect);
    window.addEventListener('pageshow',e=>{if(e.persisted)connect();});
  }
  function send(msg){
    if(!online||active?.readyState!==1||active.bufferedAmount>32768)return false;
    active.send(JSON.stringify(msg));return true;
  }
  return {enabled, connect, disconnect, send, action, mountPictures, images, get online(){return online;}};
})();
