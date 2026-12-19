/* BLT House STATE: Supabase actions + panel DTO (postgres_changes).
 * Atmosphere uses a SEPARATE project — see presence-realtime.js / config.js atmosphere*. */
(function () {
  const cfg = () => window.BLT_HOUSE_EXT || {};
  const FETCH_TIMEOUT_MS = 8000;
  const SUBSCRIBE_TIMEOUT_MS = 12000;

  function stateUrl() {
    const c = cfg();
    return String(c.stateSupabaseUrl || c.supabaseUrl || "").trim();
  }
  function stateKey() {
    const c = cfg();
    return String(c.stateSupabaseAnonKey || c.supabaseAnonKey || "").trim();
  }

  function enabled() {
    return !!(stateUrl() && stateKey() && window.supabase);
  }

  let client = null;
  let stateChannel = null;
  let stateHouseId = "";
  let stateHandlers = null;
  let lastStateRow = null, recovery, attempts=0, generation=0, lastRecovery=0;
  // Catch a missed update between the initial REST read and the realtime subscription.
  function recover(delay=450){
    if(recovery||!stateHouseId||document.hidden||!navigator.onLine)return;
    const id=stateHouseId;
    recovery=setTimeout(async()=>{
      recovery=null;
      if(id!==stateHouseId||document.hidden||!navigator.onLine)return;
      lastRecovery=Date.now();
      const packed=await window.BLTHouseSupabaseQueue.fetchState(id);
      if(packed&&id===stateHouseId)stateHandlers?.onState?.(packed);
    },delay);
  }
  function resume(){
    if(Date.now()-lastRecovery>2000){attempts=0;recover()}
  }
  addEventListener('online',resume);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume()});
  function retryMissing(){
    recover([1200,3200,7500,15000,30000][attempts++]||60000);
  }

  function getClient() {
    if (!enabled()) return null;
    if (client) return client;
    client = window.supabase.createClient(stateUrl(), stateKey(), {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "blt-house-state-auth",
      },
      realtime: { params: { eventsPerSecond: 20 } },
    });
    return client;
  }

  /** State client only — atmosphere must NOT use this. */
  window.BLTHouseSupabaseGetClient = getClient;

  function channelKey() {
    return String(cfg().broadcasterId || cfg().channel || "default");
  }

  function fetchWithTimeout(url, options, ms) {
    ms = ms || FETCH_TIMEOUT_MS;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, ms) : null;
    const opts = Object.assign({}, options || {});
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  function subscribeWithTimeout(channel, ms) {
    ms = ms || SUBSCRIBE_TIMEOUT_MS;
    return new Promise(function (resolve) {
      let done = false;
      const finish = function (ok) {
        if (done) return;
        done = true;
        resolve(!!ok);
      };
      const timer = setTimeout(function () { finish(false); }, ms);
      channel.subscribe(function (status) {
        if (status === "SUBSCRIBED") {
          clearTimeout(timer);
          if(channel===stateChannel){checkPulse();recover(250)}
          finish(true);
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          clearTimeout(timer);
          finish(false);
        }
      });
    });
  }

  let live=null,lastCheck=0;
  function pulse(data){
    if(!data||data.channel!==channelKey()||Number(data.beat)<Number(live?.beat||0))return;
    const was=window.houseOnline?.();
    live=data;
    if(was!==window.houseOnline?.()){refreshGameStatusUi();if(window.sceneReady?.())scheduleRenderAll()}
  }
  window.houseOnline=()=>!!live&&!!sceneRow?.run_id&&sceneRow.run_id===live.run_id&&
    sceneRow.owner_house?.ActiveOwner!==false&&Math.abs(Date.now()-Number(live.beat))<45000;
  window.sceneReady=()=>!!sceneRow;
  async function checkPulse(){
    if(!stateHouseId||document.hidden||Date.now()-lastCheck<5000)return;
    lastCheck=Date.now();
    try{const r=await getClient().from('blt5_live').select('*').eq('channel',channelKey()).maybeSingle();pulse(r.data)}catch{}
  }
  setInterval(()=>{if(!live||Date.now()-live.beat>32000)checkPulse()},30000);
  addEventListener('online',checkPulse);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkPulse()});
  function pickHouseFromRow(row, viewer) {
    if (!row) return null;

    const owner = String(row.owner_player_id || "").toLowerCase();
    const who = String(viewer || "").toLowerCase();
    const isOwner = !!(who && owner && who === owner);
    const house = isOwner
      ? (row.owner_house || row.public_house)
      : (row.public_house || row.owner_house);
    if (!house) return null;

    return {
      house: house,
      ts: Number(row.ts || 0) || 0,
      lastActionId: row.last_action_id || "",
      ownerPlayerId: row.owner_player_id || "",
    };
  }

  window.houseApi=async body=>{
    const token=window.BLTHouseTwitch?.token;
    if(!token)throw Error("Войди через Twitch");
    const r=await fetchWithTimeout(stateUrl()+"/functions/v1/house",{method:"POST",
     headers:{"Content-Type":"application/json","apikey":stateKey(),"x-twitch":token},body:JSON.stringify(body)});
    if(r.status===409){const e=Error((await r.json()).error||'Обновите дом');e.status=409;throw e}
    if(!r.ok)throw Error(({401:'Войдите в Twitch заново',403:'Действие доступно владельцу',409:'Обновите связь с игрой'})[r.status]||'Ошибка связи с домом · '+r.status);
    return r.json();
  };
  async function receive(row){
    if(!row){retryMissing();return null}
    const order=++generation;
    const viewer=window.BLTHouseTwitch?.user?.login||"";
    if(viewer&&viewer.toLowerCase()===row.owner_player_id&&window.BLTHouseTwitch?.token){
      try{
        if(row.public_house&&lastStateRow?.owner_house&&row.house_id===lastStateRow.house_id&&row.ts===lastStateRow.ts&&row.run_id===lastStateRow.run_id)
          row={...row,owner_house:lastStateRow.owner_house};
        else row=await window.houseApi({op:"view",house_id:row.house_id});
      }
      catch(e){retryMissing();if(lastStateRow?.owner_house&&lastStateRow.owner_player_id===viewer.toLowerCase())return null;
        if(!window.ownerWarning){window.ownerWarning=true;toast('Доступен только просмотр. '+e.message)}}
    }
    if(!row||row.house_id!==parseRoute().houseId)return null;
    if(viewer!==(window.BLTHouseTwitch?.user?.login||""))return null;
    if(lastStateRow?.house_id===row.house_id){
      const older=Number(row.ts)<Number(lastStateRow.ts);
      const same=Number(row.ts)===Number(lastStateRow.ts);
      if(older||(same&&Number(row.layout_rev||0)<Number(lastStateRow.layout_rev||0))||(same&&order<generation&&Number(row.manifest?.msg?.time||0)<=Number(lastStateRow.manifest?.msg?.time||0)))
        return pickHouseFromRow(lastStateRow,viewer);
    }
    if(!row.manifest&&(row.public_house||row.owner_house))retryMissing();
    else attempts=0;
    lastStateRow=row;
    window.sceneData(row);
    return pickHouseFromRow(row,viewer);
  }
  async function emitState(row){
    try{
      const data=await receive(row);
      if(data)stateHandlers?.onState?.(data);
    }catch(e){console.warn("house update",e.message)}
  }
  async function fetchStateRaw(id){
    if(!id)return null;
    const {data,error}=await getClient().from("blt_house_public").select("*").eq("house_id",id).maybeSingle();
    if(error)throw error;
    return receive(data);
  }

  window.BLTHouseSupabaseQueue = {
    enabled: enabled,
    getClient: getClient,

    async enqueueAction(messageObj) {
      if (typeof window.BLTHouseAssertGameOnlineForAction === "function") {
        const block = window.BLTHouseAssertGameOnlineForAction(messageObj.action);
        if (block) throw block;
      }
      const sb = getClient();
      if (!sb) throw new Error("supabase_not_configured");
      const twitch = window.BLTHouseTwitch || {};
      const login = (twitch.user && twitch.user.login) || messageObj.viewer || "";
      if (!login) {
        const err = new Error("login_required");
        err.code = "login_required";
        throw err;
      }
      const id = messageObj.id || messageObj.actionId || "a" + Date.now();
      const row = {
        id: String(id),
        channel: channelKey(),
        house_id: String(messageObj.houseId || ""),
        viewer: String(login).toLowerCase(),
        action: String(messageObj.action || ""),
        target: String(messageObj.target || ""),
        value: String(messageObj.value || ""),
        run_id: sceneRow.run_id, ts:Number(sceneRow.ts),
      };
      let data;
      try{data=await window.houseApi(row)}
      catch(e){
        if(e.status===409){recover(10);throw e}
        if(!/abort|network|fetch|связи/i.test(String(e)))throw e;
        // A missing HTTP reply is ambiguous. Query the original id, never send a new command.
        data={id};
      }
      return { ok: true, via: "supabase", actionId: (data && data.id) || id, queued: (data && data.id) || id };
    },

    async fetchState(houseId, viewer) {
      try {
        return await fetchStateRaw(houseId, viewer);
      } catch (e) {
        retryMissing();console.warn("fetchStateRaw", e);
        return null;
      }
    },

    async receipt(house_id,id,run_id) {
      const start=Date.now();
      let next=start+2000;
      while(Date.now()-start<32500){
        const row=lastStateRow;
        if(row?.house_id!==house_id||row.run_id!==run_id)break;
        const rec=row.owner_house?.Receipt;
        if(rec?.id===id)return rec;
        if(Date.now()>next){
          try{
            const r=await window.houseApi({op:'result',id,house_id,run_id});
            if(['done','rejected','unknown'].includes(r.status)){recover(20);return r}
          }catch{}
          next=Date.now()+Math.min(8000,2000+(Date.now()-start)/2);
        }
        await new Promise(resolve=>setTimeout(resolve,200));
      }
      recover(20);
      return {status:'unknown',message:'Нет подтверждения игры. Проверьте имущество перед повтором.'};
    },
    async waitState(houseId,opts){
      if(opts?.actionId){
        const r=await this.receipt(houseId,opts.actionId,sceneRow?.run_id);
        if(r.status!=='done')return null;
      }
      return (await this.fetchState(houseId))?.house;
    },

    async subscribeState(houseId, handlers) {
      await this.unsubscribeState();
      stateHandlers = handlers || null;
      stateHouseId = houseId || "";
      const sb = getClient();
      if (!sb || !stateHouseId) return false;

      try {
        const twitch = window.BLTHouseTwitch || {};
        const packed = await this.fetchState(stateHouseId, (twitch.user && twitch.user.login) || "");
        if (packed && handlers && handlers.onState) handlers.onState(packed);
      } catch (e) {}

      checkPulse();
      stateChannel = sb
        .channel("blt-house-state:" + stateHouseId)
        .on("postgres_changes",{event:"*",schema:"public",table:"blt5_live",filter:"channel=eq."+channelKey()},e=>pulse(e.new))
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "blt_house_public",
            filter: "house_id=eq." + stateHouseId,
          },
          function (payload) {
            const row = payload.new || payload.record || null;
            if (row) emitState(row);
          }
        );

      return subscribeWithTimeout(stateChannel);
    },

    async unsubscribeState() {
      if (stateChannel) {
        try {
          await stateChannel.unsubscribe();
        } catch (e) {}
        stateChannel = null;
      }
      clearTimeout(recovery);recovery=null;attempts=0;lastStateRow=null;
      stateHouseId = "";
    },
  };
})();
