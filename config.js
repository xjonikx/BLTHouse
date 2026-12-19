window.BLT_HOUSE_EXT={
 twitchClientId:"jikzu97y2o467loo3th2ggw4ihi8xe",
 twitchRedirectUri:"https://xjonikx.github.io/BLTHouse/"
};
// Set only after the hostname, certificate and external reachability are confirmed.
const publicHost="";
window.BLT_HOUSE_LIVE_URL=location.origin==="http://127.0.0.1:18738"
 ? "ws://127.0.0.1:18739/live" : publicHost ? "wss://"+publicHost+"/live" : "";
