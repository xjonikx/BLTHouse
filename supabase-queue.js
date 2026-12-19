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
    if(attempts<4)recover([1000,2500,6000,14000][attempts++]);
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
          if(channel===stateChannel)recover(100);
          finish(true);
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          clearTimeout(timer);
          finish(false);
        }
      });
    });
  }

  function stripJsonArrayField(text, field) {
    const key = '"' + field + '"';
    let out = String(text || "");
    let idx = 0;
    let guard = 0;
    while (idx < out.length && guard++ < 500) {
      const k = out.indexOf(key, idx);
      if (k < 0) break;
      const colon = out.indexOf(":", k + key.length);
      if (colon < 0) break;
      let i = colon + 1;
      while (i < out.length && /\s/.test(out[i])) i++;
      if (out[i] !== "[") {
        idx = i + 1;
        continue;
      }
      let depth = 0;
      let j = i;
      for (; j < out.length; j++) {
        const c = out[j];
        if (c === "[") depth++;
        else if (c === "]") {
          depth--;
          if (depth === 0) {
            j++;
            break;
          }
        } else if (c === '"') {
          j++;
          while (j < out.length) {
            if (out[j] === "\\") {
              j += 2;
              continue;
            }
            if (out[j] === '"') break;
            j++;
          }
        }
      }
      out = out.slice(0, i) + "[]" + out.slice(j);
      idx = i + 2;
    }
    return out;
  }

  function stripHeavyStateJson(text) {
    let out = String(text || "");
    if (out.length > 100000) {
      out = stripJsonArrayField(out, "ShopItems");
      out = stripJsonArrayField(out, "shopItems");
    }
    if (out.length > 280000) {
      out = stripJsonArrayField(out, "StorageItems");
      out = stripJsonArrayField(out, "storageItems");
      out = stripJsonArrayField(out, "HeroInventory");
      out = stripJsonArrayField(out, "heroInventory");
    }
    return out;
  }

  const ARRAY_CAPS = {
    ShopItems: 180,
    shopItems: 180,
    StorageItems: 90,
    storageItems: 90,
    StorageGoods: 90,
    storageGoods: 90,
    HeroInventory: 90,
    heroInventory: 90,
    History: 35,
    history: 35,
  };

  function neuterHouseInPlace(h) {
    if (!h || typeof h !== "object") return h;
    Object.keys(ARRAY_CAPS).forEach(function (key) {
      if (Array.isArray(h[key]) && h[key].length > ARRAY_CAPS[key]) {
        h[key] = h[key].slice(0, ARRAY_CAPS[key]);
      }
    });
    return h;
  }

  function neuterRow(row) {
    if (!row) return row;
    if (row.owner_house) neuterHouseInPlace(row.owner_house);
    if (row.public_house) neuterHouseInPlace(row.public_house);
    return row;
  }

  function pickHouseFromRow(row, viewer) {
    if (!row) return null;
    neuterRow(row);
    const owner = String(row.owner_player_id || "").toLowerCase();
    const who = String(viewer || "").toLowerCase();
    const isOwner = !!(who && owner && who === owner);
    const house = isOwner
      ? (row.owner_house || row.public_house)
      : (row.public_house || row.owner_house);
    if (!house) return null;
    neuterHouseInPlace(house);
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
    if(!r.ok)throw Error(({401:'Войдите в Twitch заново',403:'Действие доступно владельцу',409:'Обновите связь с игрой'})[r.status]||'Ошибка связи с домом · '+r.status);
    return r.json();
  };
  async function receive(row){
    if(!row){retryMissing();return null}
    const order=++generation;
    const viewer=window.BLTHouseTwitch?.user?.login||"";
    if(viewer&&viewer.toLowerCase()===row.owner_player_id&&window.BLTHouseTwitch?.token){
      try{row=await window.houseApi({op:"view",house_id:row.house_id})}
      catch(e){if(!window.ownerWarning){window.ownerWarning=true;toast('Доступен только просмотр. '+e.message)}}
    }
    if(!row||row.house_id!==parseRoute().houseId)return null;
    if(viewer!==(window.BLTHouseTwitch?.user?.login||""))return null;
    if(lastStateRow?.house_id===row.house_id){
      const older=Number(row.ts)<Number(lastStateRow.ts);
      const same=Number(row.ts)===Number(lastStateRow.ts);
      if(older||(same&&order<generation&&Number(row.manifest?.msg?.time||0)<=Number(lastStateRow.manifest?.msg?.time||0)))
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
        status: "pending",
        payload: messageObj,
      };
      const data=await window.houseApi(row);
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

    async waitState(houseId, opts) {
      opts = opts || {};
      const actionId = opts.actionId || "";
      const prevTs = opts.prevTs != null ? opts.prevTs : null;
      const limit = opts.timeoutMs || 10000;
      const viewer = window.BLTHouseTwitch?.user?.login || "";
      const t0 = Date.now();
      let last =
        lastStateRow && lastStateRow.house_id === houseId
          ? pickHouseFromRow(lastStateRow, viewer)
          : null;
      while (Date.now() - t0 < limit) {
        if (last && last.house) {
          if (actionId && String(last.lastActionId || "") === String(actionId)) return last.house;
          if (!actionId && (prevTs == null || last.ts !== prevTs)) return last.house;
        }
        await new Promise(r=>setTimeout(r,220));
        const latest=lastStateRow&&pickHouseFromRow(lastStateRow,viewer);
        if(actionId&&latest?.lastActionId===actionId)return latest.house;
        if(Date.now()-t0<1800)continue;
        const packed = await this.fetchState(houseId, viewer);
        if (packed) {
          last = packed;
          if (actionId && String(packed.lastActionId || "") === String(actionId)) return packed.house;
          if (!actionId && (prevTs == null || packed.ts !== prevTs)) return packed.house;
        }
        await new Promise(function (r) { setTimeout(r, 450); });
      }
      return !actionId && last && last.house ? last.house : null;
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

      stateChannel = sb
        .channel("blt-house-state:" + stateHouseId)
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
