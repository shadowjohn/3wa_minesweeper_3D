/* The 3D board, city and map imagery share the E8 camera and depth buffer. */
(() => {
  'use strict';
  const bounds = Object.freeze({west:120.6355,east:120.6497,south:24.1558,north:24.1688});
  const center = [(bounds.west+bounds.east)/2,(bounds.south+bounds.north)/2];
  const imagery = 'https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}';
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
  const lerp = (a,b,t) => a+(b-a)*t;
  const smoothstep = (e0,e1,x) => { const t=clamp((x-e0)/(e1-e0),0,1); return t*t*(3-2*t); };
  const hexToRgb = h => [parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
  const lerpColor = (c1,c2,t) => {
    const a=hexToRgb(c1), b=hexToRgb(c2);
    const toHex = v => Math.round(clamp(v,0,255)).toString(16).padStart(2,'0');
    return '#'+toHex(lerp(a[0],b[0],t))+toHex(lerp(a[1],b[1],t))+toHex(lerp(a[2],b[2],t));
  };
  // Continuous 24h Taipei (+08:00) day-night keyframes (cyclic 0.0 == 24.0, zero hard cuts).
  const DAY_NIGHT_KEYS = [
    { h: 0.0,  sky:'#0c172b', hor:'#1c2b45', fog:'#16243a', amb:0.56, pMax:0.42, pSat:-0.26, night:1.00 },
    { h: 4.8,  sky:'#12203a', hor:'#2a3c5c', fog:'#23334e', amb:0.64, pMax:0.48, pSat:-0.22, night:0.94 },
    { h: 6.1,  sky:'#4f6b9a', hor:'#e8ab84', fog:'#c79982', amb:1.28, pMax:0.78, pSat:-0.08, night:0.46 },
    { h: 7.8,  sky:'#7aaad6', hor:'#d8dfe3', fog:'#bfcdd8', amb:1.88, pMax:0.97, pSat:-0.08, night:0.04 },
    { h: 12.5, sky:'#7fb0dc', hor:'#dce3e7', fog:'#c5d2dc', amb:2.12, pMax:1.00, pSat:-0.08, night:0.00 },
    { h: 15.63,sky:'#86b4da', hor:'#d9e1e5', fog:'#c4d0da', amb:2.05, pMax:1.00, pSat:-0.08, night:0.00 },
    { h: 17.85,sky:'#465f8c', hor:'#ea9d62', fog:'#c48d6f', amb:1.26, pMax:0.74, pSat:-0.05, night:0.56 },
    { h: 18.8, sky:'#1b2c4c', hor:'#475273', fog:'#354361', amb:0.78, pMax:0.52, pSat:-0.20, night:0.88 },
    { h: 21.5, sky:'#0c172b', hor:'#1c2b45', fog:'#16243a', amb:0.58, pMax:0.42, pSat:-0.26, night:1.00 },
    { h: 24.0, sky:'#0c172b', hor:'#1c2b45', fog:'#16243a', amb:0.56, pMax:0.42, pSat:-0.26, night:1.00 }
  ];
  function parseHourParam(params) {
    if (!params) return null;
    if (params.has('hour')) {
      const v = parseFloat(params.get('hour'));
      if (Number.isFinite(v)) return ((v % 24) + 24) % 24;
    }
    if (params.has('time')) {
      const m = /^(\d{1,2}):(\d{2})$/.exec(params.get('time') || '');
      if (m) return (((+m[1]) + (+m[2]) / 60) % 24 + 24) % 24;
    }
    return null;
  }
  function formatHourLabel(hour) {
    const h = ((hour % 24) + 24) % 24;
    const minutes = Math.floor(h * 60 + 1e-7) % 1440;
    const hh = Math.floor(minutes / 60), mm = minutes % 60;
    const clock = String(hh).padStart(2,'0') + ':' + String(mm).padStart(2,'0');
    const phase = (h >= 5.2 && h < 7.2) ? '日出' : (h >= 7.2 && h < 16.9) ? '日間' : (h >= 16.9 && h < 18.9) ? '黃昏' : '夜晚';
    return { clock, phase, label: clock + ' ' + phase };
  }
  function formatIsoTaipei(hour) {
    const h = ((hour % 24) + 24) % 24;
    const seconds = Math.round(h * 3600) % 86400;
    const hh = Math.floor(seconds / 3600), mm = Math.floor(seconds / 60) % 60, ss = seconds % 60;
    return `2026-12-08T${String(hh).padStart(2,'0')}:${String(mm).padStart(2,'0')}:${String(ss).padStart(2,'0')}+08:00`;
  }
  function nightEnvelope(h, riseStart, riseEnd, fallStart, fallEnd) {
    // Smooth periodic curve that ramps 0->1 around dusk (riseStart..riseEnd)
    // and ramps 1->0 around dawn (fallStart..fallEnd).
    if (h >= riseStart && h <= riseEnd) return smoothstep(riseStart, riseEnd, h);
    if (h > riseEnd || h < fallStart) return 1;
    if (h >= fallStart && h <= fallEnd) return 1 - smoothstep(fallStart, fallEnd, h);
    return 0;
  }
  function computeDayNight(hour) {
    const h = ((hour % 24) + 24) % 24;
    let a = DAY_NIGHT_KEYS[0], b = DAY_NIGHT_KEYS[DAY_NIGHT_KEYS.length - 1];
    for (let i = 0; i < DAY_NIGHT_KEYS.length - 1; i++) {
      if (h >= DAY_NIGHT_KEYS[i].h && h <= DAY_NIGHT_KEYS[i + 1].h) {
        a = DAY_NIGHT_KEYS[i]; b = DAY_NIGHT_KEYS[i + 1]; break;
      }
    }
    const span = Math.max(1e-5, b.h - a.h);
    const t = smoothstep(0, 1, (h - a.h) / span);
    const nightFactor = lerp(a.night, b.night, t);
    // 4 staggered city lighting layers (never turning on simultaneously!)
    const lampGlow = nightEnvelope(h, 17.15, 18.35, 5.65, 6.75);
    const carLights = nightEnvelope(h, 17.05, 18.00, 5.75, 6.80);
    // Shops open early at dusk, dim slightly in deep late night (01:00-04:30), turn off after sunrise
    const shopBase = nightEnvelope(h, 16.85, 17.80, 5.60, 6.70);
    const lateDim = (h >= 0.5 && h <= 4.8) ? 0.52 : 1.0;
    const shopGlow = shopBase * lateDim;
    // Staggered floor window phases (early office/family -> mid residential -> late night / dawn)
    const winEarlyRaw = nightEnvelope(h, 17.05, 18.10, 5.35, 6.30);
    const winEarlyLateFade = (h >= 22.0) ? (1 - 0.65 * smoothstep(22.0, 23.8, h)) : (h < 5.35 ? 0.35 : 1.0);
    const winEarly = winEarlyRaw * winEarlyLateFade;
    const winMidRaw = nightEnvelope(h, 17.65, 18.85, 5.75, 6.60);
    const winMidLateFade = (h >= 23.2) ? (1 - 0.55 * smoothstep(23.2, 24.0, h)) : (h < 5.0 ? 0.45 : 1.0);
    const winMid = winMidRaw * winMidLateFade;
    const winLate = nightEnvelope(h, 18.35, 19.55, 5.95, 6.90);
    const meta = formatHourLabel(h);
    return {
      hour: h,
      isoTime: formatIsoTaipei(h),
      ...meta,
      skyColor: lerpColor(a.sky, b.sky, t),
      horizonColor: lerpColor(a.hor, b.hor, t),
      fogColor: lerpColor(a.fog, b.fog, t),
      ambientIntensity: +lerp(a.amb, b.amb, t).toFixed(3),
      photoMax: +lerp(a.pMax, b.pMax, t).toFixed(3),
      photoSat: +lerp(a.pSat, b.pSat, t).toFixed(3),
      nightFactor: +nightFactor.toFixed(3),
      lampGlow: +lampGlow.toFixed(3),
      carLights: +carLights.toFixed(3),
      shopGlow: +shopGlow.toFixed(3),
      winEarly: +winEarly.toFixed(3),
      winMid: +winMid.toFixed(3),
      winLate: +winLate.toFixed(3),
    };
  }
  const rad = degrees => degrees * Math.PI / 180;
  const metresLatitude = 6378137 * Math.PI / 180;
  const metresLongitude = metresLatitude * Math.cos(rad(center[1]));
  const offset = (at,east,north) => [at[0]+east/metresLongitude,at[1]+north/metresLatitude];
  // Aim from the park-side sidewalk of 市政北五路 at true human eye height (~1.72 m),
  // positioned clear of streetlamps with foreground park canopy, crosswalk, traffic and three deep-arcade storefronts.
  const streetShots = [
    {label:'惠來路二段 ～ 惠中三街 · 公園人行道',button:'看西段',east:-11.6,north:-2.2,bearing:314,portraitBearing:321,pitch:84.8,height:0.62,distance:12.2},
    {label:'惠中三街 ～ 惠中二街 · 公園人行道',button:'看東段',east:-12.44,north:-0.78,bearing:106,portraitBearing:113,pitch:84.8,height:0.62,distance:12.2},
    {label:'市政北五路 · 兩段街廓',button:'俯看街廓',east:-11.3,north:7.4,bearing:36,pitch:61,height:9,distance:151}
  ];
  const districtAnchors=[
    ['nw','西北街廓',-98.57,646.63,'河南路二段'], ['ne','東北街廓',531.87,447.78,'惠中路'],
    ['sw','西南街廓',-491,-449,'市政南一路'], ['se','東南街廓',510,-314,'大隆路']
  ];
  const theatreView={key:'theatre',label:'國家歌劇院 · 曲牆',button:'國家歌劇院',
    target:[120.640800,24.162780],bearing:289,pitch:80,height:3.6,distance:88};
  const trafficRoads=new Set(['primary','secondary','tertiary','residential','service']);
  const roadMetresLatitude=6371008.8*rad(1);
  const maxRenderPixelRatio=1.5;
  const visibleBuildings = ['!=',['get','hide_3d'],true];
  const playableEyeHeight=24, streetReturnEyeHeight=40;
  const closedRing = ({west,east,south,north},pad=0) => [
    [west-pad,south-pad],[east+pad,south-pad],[east+pad,north+pad],
    [west-pad,north+pad],[west-pad,south-pad]
  ];
  // Highest buffered DEM sample (all-taiwan-candidate-20261116-v1, z10–14)
  // inside this envelope is 92.7 m. A footprint reaching its boundary is
  // draped instead, since its extrusion may sample terrain beyond that survey.
  const surveyedEdge={type:'LineString',coordinates:closedRing(bounds,.0005)};
  const districtEnvelope={type:'Polygon',coordinates:[closedRing(bounds,.001)]};

  class MineWorld {
    constructor(container,{onCell,onStatus,onStreetZoomOut,onBlastImpact,onCascadeEnd,fullMotion=false}={}) {
      this.el=typeof container==='string'?document.querySelector(container):container;
      this.fullMotion=fullMotion;
      this.onCell=onCell;
      this.onStatus=onStatus;this.onStreetZoomOut=onStreetZoomOut;this.onBlastImpact=onBlastImpact;
      this.onCascadeEnd=onCascadeEnd;
      this.cascadeCam=null;this.lastCascadeInterrupt=false;
      this.el.classList.add('mine-world');
      this.el.tabIndex=0;
      this.el.setAttribute('aria-label','台中地圖棋盤。方向鍵選格，Enter 翻格，F 標記，空白鍵開周邊。');
      this.host=document.createElement('div');
      this.host.className='mine-map-host';
      this.host.id='mine-e8-'+(++MineWorld.serial);
      this.credit=document.createElement('div');
      this.credit.className='mine-world-credit';
      this.credit.innerHTML='<a href="https://maps.nlsc.gov.tw/" target="_blank" rel="noopener">正射影像 © 國土測繪中心</a> · 地形 E8 臺灣 DEM · <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> · <a href="attribution.html">整盤圖資來源</a>';
      this.el.append(this.host,this.credit);
      this.input=new AbortController();
      this.pointers=new Set();
      this.hover=-1; this.keyboardIndex=-1;
      this.alive=true; this.streetActive=false; this.streetView=0;
      this.streetZoomOut=false;this.streetZoomInput=false;
      this.streetViews=streetShots.slice();
      this.reference=window.MineTerrain;
      const urlParams=typeof location!=='undefined'?new URLSearchParams(location.search):null;
      const fixedHour=parseHourParam(urlParams);
      this.dayHour=fixedHour??15;
      const cycSec=parseFloat(urlParams?.get('cycleSeconds')||'');
      this.dayCycleSeconds=Number.isFinite(cycSec)&&cycSec>=10?cycSec:96;
      const pauseParam=urlParams?.get('pauseCycle');
      this.dayCyclePaused=pauseParam!==null?(pauseParam!=='0'&&pauseParam!=='false'):(fixedHour!==null);
      this.dayNightTimer=null;
      this.lightingState=computeDayNight(this.dayHour);
      this.onDayNight=null;
      this.onVisibility=()=>{
        this.scheduleDayNight();
        if(document.hidden && this.cascadeCam) this.interruptCascade({keepCamera:false});
      };
      document.addEventListener('visibilitychange',this.onVisibility);
      this.bindInput();
      this.observer=new ResizeObserver(()=>this.resize());
      this.observer.observe(this.el);
      this.resize();
      this.ready=this.openMap();
    }
    message(text,level) {
      if(this.lastStatus===text)return;
      this.lastStatus=text;
      this.onStatus?.(text,level);
    }
    async openMap() {
      try{
        if(!window.Easymap||!this.reference||!Number.isFinite(this.reference.height))throw new Error('E8 runtime or elevation reference unavailable');
        const [z,x,y]=this.reference.tile.split('/');
        const terrainTile=this.reference.terrainUrl
          .replace('{z}',z).replace('{x}',x).replace('{y}',y);
        const streetTerrain=new URL('street/terrain-patch.png',document.baseURI).href;
        this.e8=new Easymap(this.host.id,{
          center:{longitude:center[0],latitude:center[1]},zoom:15,pitch:60,bearing:75,
          // Keep the 3D framebuffer bounded on high-density displays.
          pixelRatio:Math.min(window.devicePixelRatio||1,maxRenderPixelRatio),
          // Only the street DEM tile has a graded display version beneath the GLB.
          transformRequest:(url,type)=>type==='Tile'&&url===terrainTile?{url:streetTerrain}:undefined,
          modelLoading:{decoders:{dracoPath:'/inc/javascript/easymap8/vendor/draco/'}},
          style:{version:8,sources:{},layers:[{id:'backdrop',type:'background',paint:{'background-color':'#8daba9'}}]}
        });
        this.e8.setStatusBarVisible(false);
        this.e8.setScaleLineVisible(false);
        this.e8.attachEvent('resourceerror',error=>{
          if(!this.alive)return;
          if(error?.sourceId==='aerial')this.message('部分正射影像圖磚未載入','warning');
        });
        await this.e8.ready;
        if(!this.alive)return false;
        this.map=this.e8.getNativeContext().maplibre.map;
        this.map.setMaxPitch(66);
        this.map.setMinZoom(8); this.map.setMaxZoom(23);
        this.map.setVerticalFieldOfView(58);
        this.map.doubleClickZoom.disable();
        this.map.keyboard.disable();
        this.map.once('webglcontextlost',()=>this.message('地圖繪圖暫停，請重新載入恢復地圖','warning'));
        this.e8.setTerrain({tiles:[this.reference.terrainUrl],encoding:'mapbox',tileSize:256,minzoom:10,maxzoom:14,exaggeration:1});
        this.map.addSource('aerial',{type:'raster',tiles:[imagery],tileSize:256,minzoom:0,maxzoom:19,attribution:'影像來源：內政部國土測繪中心'});
        const before=this.map.getLayer('map_scene_layer')?'map_scene_layer':undefined;
        this.map.addLayer({id:'photo',type:'raster',source:'aerial',paint:{'raster-saturation':-.08,'raster-contrast':-.03,'raster-brightness-min':.045,'raster-brightness-max':1,'raster-fade-duration':150}},before);
        this.map.addSource('openmaptiles',{type:'vector',url:'https://tiles.openfreemap.org/planet'});
        this.map.setCenterClampedToGround(false);
        this.nativeBoard=new window.MineNativeBoard(this.e8,{bounds,groundAltitude:this.reference.height});
        if(this.board)this.nativeBoard.setBoard(this.board,{reducedMotion:this.reduced});
        this.installBuildings(before);
        this.applyDayNight();
        this.scheduleDayNight();
        this.cascadeFrame=()=>this.tickCascadeCamera();
        this.e8.getNativeContext().three.on('preRender',this.cascadeFrame);
        this.lastZoom=this.map.getZoom();
        this.map.on('move',()=>this.updateBoardFade());
        this.map.on('zoom',event=>this.trackStreetZoom(event));
        this.map.on('moveend',()=>{
          this.updatePitchLimit();
          this.finishStreetZoomOut();
          this.streetZoomOut=false;this.streetZoomInput=false;
        });
        this.cityStreet=new window.E8CityStreet(this.e8,{height:this.reference.height,minZoom:14,onStatus:(text,level)=>{
          if(this.alive&&level==='warning')this.message(text,level);
        }});
        this.cityStreet.setReducedMotion(!!this.pauseStreet);
        this.cityStreet.setLightingState?.(this.lightingState);
        this.cityStreet.ready.then(async available=>{
          if(!available||!this.alive)return;
          this.cityStreet.setLightingState?.(this.lightingState);
          const mask=await this.cityStreet.footprintMask?.();
          if(mask&&this.alive){this.streetMask=mask;this.updateBuildingFilters();}
        }).catch(error=>console.warn('Street building mask:',error.message));
        this.districtReady=this.openDistricts();
        this.home(false);
        this.message('台中懸浮棋盤就緒','ready');
        return true;
      }catch(error){
        console.warn('[MineWorld] E8 initialization:',error?.message||error);
        this.message('E8 立體場景無法載入，請切換平面棋盤或重試','warning');
        return false;
      }
    }
    async openDistricts(){
      if(!window.MineDistrictBuildings||!window.E8DistrictStreets)return false;
      const results=await Promise.allSettled(districtAnchors.map(async ([key])=>{
        const response=await fetch(new URL('full-city/'+key+'.json',document.baseURI),{signal:this.input.signal});
        if(!response.ok)throw new Error(key+' 地圖資料 '+response.status);
        const features=await response.json();
        if(!Array.isArray(features.origin)||!Array.isArray(features.roads)||!Array.isArray(features.buildings))
          throw new Error(key+' 地圖資料格式不符');
        return features;
      }));
      if(!this.alive)return false;
      const data=results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
      if(!data.length)return false;
      try {
        this.districtBuildings=new window.MineDistrictBuildings(this.e8,data,{groundAltitude:this.ground});
        this.districtBuildings.setLightingState?.(this.lightingState);
        this.districtMask=this.districtBuildings.footprintMask();
        if(this.districtMask?.coordinates?.length)this.updateBuildingFilters();
      }catch(error){
        this.districtBuildings?.dispose();
        this.districtBuildings=null;this.districtMask=null;
        console.warn('District buildings:',error.message);
      }
      try {
        this.districtStreets=new window.E8DistrictStreets(this.e8,{data,street:this.cityStreet,reduced:!!this.pauseStreet});
        await this.districtStreets.ready;
        this.districtStreets.setLightingState?.(this.lightingState);
      }catch(error){
        this.districtStreets?.destroy();
        this.districtStreets=null;
        console.warn('District streets:',error.message);
      }
      if(!this.alive||!this.districtStreets)return false;
      this.districtOrigin=data[0].origin;
      this.districtRoads=data.flatMap(district=>district.roads).filter(road=>trafficRoads.has(road.class));
      for(const [key,name,east,north,roadName] of districtAnchors){
        const view=this.districtShot(east,north,name,key,roadName);
        if(view)this.streetViews.push(view);
      }
      this.streetViews.push(theatreView);
      return true;
    }
    districtShot(east,north,label,key,roadName){
      let nearest=Infinity,shot;
      for(const road of this.districtRoads||[]){
        for(let i=1;i<road.points.length;i++){
          const a=road.points[i-1],b=road.points[i],dx=b[0]-a[0],dy=b[1]-a[1];
          const length=Math.hypot(dx,dy);
          if(length<4)continue;
          // Keep the camera off the centre lines of junctions and short stubs.
          const t=clamp(((east-a[0])*dx+(north-a[1])*dy)/(length*length),.15,.85);
          const x=a[0]+dx*t,y=a[1]+dy*t,distance=Math.hypot(x-east,y-north);
          const rank=distance+(roadName&&road.name!==roadName?65:0);
          if(rank>=nearest||distance>265||Math.hypot(x,y)<170)continue;
          let alongX=dx/length,alongY=dy/length;
          if(alongX<0){alongX=-alongX;alongY=-alongY;}
          const eyeDistance=18;
          // Keep the camera just off the centre line so the nearest tree or
          // narrow facade setback stays out of the initial field of view.
          const cross=clamp((road.width||7)*.14/eyeDistance,.10,.24);
          const along=Math.sqrt(1-cross*cross);
          const bearing=Math.atan2(alongX*along-alongY*cross,alongY*along+alongX*cross)/rad(1);
          const [lon,lat]=this.districtOrigin;
          shot={key,label:road.name?label+' · '+road.name:label,button:label,
            target:[lon+x/(roadMetresLatitude*Math.cos(rad(lat))),lat+y/roadMetresLatitude],
            ground:a[2]+(b[2]-a[2])*t,bearing,pitch:84,height:2.2,distance:eyeDistance};
          nearest=rank;
        }
      }
      return shot;
    }
    installBuildings(before){
      const source={source:'openmaptiles','source-layer':'building',minzoom:14};
      const height=['coalesce',['get','render_height'],8];
      const base=['coalesce',['get','render_min_height'],0];
      // Leave 1 m below even the deepest opened-cell floor, 5.81 m below the glass.
      const roofLimit=Math.max(0,this.ground+22-5.81-1-92.7);
      const capped=['min',height,roofLimit];
      const color=['interpolate',['linear'],height,4,'#d4cbb6',45,'#cbd0c7',120,'#a9c0c6'];
      const zoomHeight=value=>['interpolate',['linear'],['zoom'],14,0,15.3,value];
      const ext=(id,roof,foot)=>({id,type:'fill-extrusion',...source,paint:{
        'fill-extrusion-color':color,'fill-extrusion-height':zoomHeight(roof),
        'fill-extrusion-base':foot,'fill-extrusion-opacity':.86}});
      const filters=this.buildingFilters();
      this.map.addLayer({...ext('mine-buildings',height,base),filter:filters['mine-buildings']},before);
      this.map.addLayer({...ext('mine-low-buildings',capped,zoomHeight(['min',base,capped])),filter:filters['mine-low-buildings']},before);
      this.map.addLayer({id:'mine-draped-buildings',type:'fill',...source,filter:filters['mine-draped-buildings'],
        paint:{'fill-color':color,'fill-opacity':.36}},before);
    }
    buildingFilters(){
      const footprint={type:'Polygon',coordinates:[closedRing(this.nativeBoard.bounds)]};
      // Polygon distance is zero for intersection, containment, or a shared edge.
      // Separate layers ensure the tile worker loads geometry for these tests.
      const overlap=['distance',footprint],edge=['distance',surveyedEdge];
      const common=[visibleBuildings];
      if(this.streetMask)common.push(['>',['distance',this.streetMask],0]);
      if(this.districtMask?.coordinates?.length)common.push(
        ['case',['==',['distance',districtEnvelope],0],['>',['distance',this.districtMask],0],true]);
      return {
        'mine-buildings':['all',...common,['>',overlap,0]],
        'mine-low-buildings':['all',...common,['==',overlap,0],['>',edge,0]],
        'mine-draped-buildings':['all',...common,['==',overlap,0],['==',edge,0]]
      };
    }
    updateBuildingFilters(){
      if(!this.map?.getLayer('mine-buildings'))return;
      for(const [id,filter] of Object.entries(this.buildingFilters()))this.map.setFilter(id,filter);
    }
    setBoard(board,event={}) {
      const resized=this.rows!==board.rows||this.cols!==board.cols;
      const isReset=this.board!==board;
      if(isReset){
        this.hover=-1;this.keyboardIndex=-1;this.lastPlayedIndex=-1;
        this.interruptCascade({keepCamera:false,silent:true});
        this.cityStreet?.clearBlastReaction?.();
        this.districtStreets?.clearBlastReaction?.();
      }
      this.board=board;
      this.rows=board.rows; this.cols=board.cols;
      this.reduced=event.reducedMotion??matchMedia('(prefers-reduced-motion: reduce)').matches;
      const pauseStreet=event.pauseStreet??this.pauseStreet??false;
      this.nativeBoard?.setBoard(board,{...event,reducedMotion:this.reduced});
      if(event.cascade?.kind==='cascade' && event.cascade.plan && !this.reduced && !this.streetActive){
        this.startCascadeCamera(event.cascade.plan);
      }
      if(Number.isInteger(event.hit)){
        this.interruptCascade({keepCamera:false,silent:true});
        const hitLngLat=this.nativeBoard?.positionOf(event.hit)??null;
        if(hitLngLat && !this.reduced){
          const now=performance.now();
          this.cityStreet?.triggerBlastReaction?.(hitLngLat,now);
          this.districtStreets?.triggerBlastReaction?.(hitLngLat,now);
          if(event.focusHit && !this.streetActive){
            const view=this.blastObliqueView(event.hit);
            if(this.map.getZoom()<view.zoom-.65)this.travel(view,550);
          }
        }
        this.onBlastImpact?.({index:event.hit,lngLat:hitLngLat,reduced:this.reduced});
      }
      if(resized)this.updateBuildingFilters();
      if(pauseStreet!==this.pauseStreet){
        this.pauseStreet=pauseStreet;
        this.cityStreet?.setReducedMotion(pauseStreet);
        this.districtStreets?.setReducedMotion(pauseStreet);
      }
    }
    resize(){
      const r=this.el.getBoundingClientRect();
      if(r.width<2||r.height<2)return;
      this.width=r.width;this.height=r.height;this.map?.resize();
    }
    streetAnchor(){return this.reference.anchor.slice();}
    get ground(){return this.reference.height;}
    // Translate a desired eye-to-subject shot to a ground-target MapLibre camera.
    // All waypoints share the same target elevation, so a flight never snaps
    // vertically between map terrain, board height, and street eye level.
    shot(target,subjectHeight,bearing,pitch,distance,ground=this.ground){
      const a=rad(bearing),p=rad(pitch),forward=[Math.sin(a),Math.cos(a)];
      const behind=distance*Math.sin(p),beyond=subjectHeight*Math.tan(p);
      const eye=offset(target,-behind*forward[0],-behind*forward[1]);
      const groundTarget=offset(target,beyond*forward[0],beyond*forward[1]);
      return this.map.calculateCameraOptionsFromTo(eye,ground+subjectHeight+distance*Math.cos(p),groundTarget,ground);
    }
    cityViewWith({bearing=87,pitch=65.4,leftFactor=.456,verticalFactor=.366,portraitVertical=.33,offsetEast=-36,offsetNorth=-2}={}){
      const portrait=this.width<this.height;
      const focal=this.height/(2*Math.tan(rad(this.map.getVerticalFieldOfView())/2));
      const leftSpace=this.width*leftFactor;
      const verticalSpace=this.height*(portrait?portraitVertical:verticalFactor);
      let distance=0;
      const extent=this.nativeBoard?.bounds||bounds;
      for(const lng of [extent.west,extent.east])for(const lat of [extent.south,extent.north]){
        const east=(lng-center[0])*metresLongitude,north=(lat-center[1])*metresLatitude;
        const right=east*Math.cos(rad(bearing))-north*Math.sin(rad(bearing));
        const forward=east*Math.sin(rad(bearing))+north*Math.cos(rad(bearing));
        distance=Math.max(distance,focal*Math.abs(right)/leftSpace-forward*Math.sin(rad(pitch)),
          focal*Math.abs(forward)*Math.cos(rad(pitch))/verticalSpace-forward*Math.sin(rad(pitch)));
      }
      return this.shot(offset(center,offsetEast,offsetNorth),22,bearing,pitch,distance);
    }
    cityViewCandidate(index){
      if(index===1)return this.cityViewWith({bearing:88,pitch:65.2,leftFactor:.464,verticalFactor:.378,offsetEast:-32,offsetNorth:0});
      if(index===2)return this.cityViewWith({bearing:85.5,pitch:65.6,leftFactor:.488,verticalFactor:.394,offsetEast:-36,offsetNorth:-5});
      return this.cityView();
    }
    cityView(){
      return this.cityViewWith({bearing:87.5,pitch:65.4,leftFactor:.476,verticalFactor:.388,offsetEast:-33,offsetNorth:-1});
    }
    travel(view,ms){
      if(!this.map||!view)return false;
      this.streetZoomOut=false;this.streetZoomInput=false;
      this.map.stop();
      if(ms&&!this.reduced&&Math.abs(this.map.getCameraTargetElevation()-view.elevation)>.05)this.map.jumpTo({elevation:view.elevation});
      // A street approach needs room to tilt before it reaches the close zoom.
      const maxPitch=this.pitchLimit(Math.max(this.map.getZoom(),view.zoom));
      if(maxPitch>this.map.getMaxPitch())this.map.setMaxPitch(maxPitch);
      if(!ms||this.reduced)this.map.jumpTo(view);
      else {
        // In MapLibre 5.24 easeTo interpolates camera center/zoom/angles;
        // terrain anchoring is separate. Pin it to the sampled datum throughout.
        this.map.easeTo({...view,duration:ms,freezeElevation:true,essential:this.fullMotion});
      }
      return true;
    }
    pitchLimit(zoom){return 66+19*clamp((zoom-17)/2,0,1);}
    updatePitchLimit(){
      const cap=this.pitchLimit(this.map.getZoom());
      if(Math.abs(this.map.getMaxPitch()-cap)>.01)this.map.setMaxPitch(cap);
    }
    eyeHeight(){
      const zoom=this.map.getZoom(),pitch=rad(this.map.getPitch());
      const metresPerPixel=40075016.686*Math.cos(rad(this.map.getCenter().lat))/(512*2**zoom);
      const focal=this.height/(2*Math.tan(rad(this.map.getVerticalFieldOfView())/2));
      return this.map.getCameraTargetElevation()-this.ground+metresPerPixel*focal*Math.cos(pitch);
    }
    trackStreetZoom(event){
      const zoom=this.map.getZoom(),delta=zoom-this.lastZoom;
      this.lastZoom=zoom;
      if(!this.streetActive||Math.abs(delta)<1e-6)return;
      // Wheel easing can omit originalEvent, so keep the DOM gesture as well.
      this.streetZoomOut=delta<0&&(this.streetZoomInput||!!event.originalEvent);
      this.finishStreetZoomOut();
    }
    finishStreetZoomOut(){
      if(this.streetActive&&this.streetZoomOut&&this.eyeHeight()>=streetReturnEyeHeight){
        this.leaveStreet({keepCamera:true});
        this.onStreetZoomOut?.();
      }
    }
    updateBoardFade(){
      const eye=this.eyeHeight();
      // Street shots include an elevated view of both blocks. Fade before reaching it.
      const t=this.streetActive?clamp((eye-95)/35,0,1):clamp((eye-12)/51,0,1);
      const opacity=t*t*(3-2*t);
      const fade=this.streetActive?opacity:.18+.82*opacity;
      this.nativeBoard?.setFade(fade);
      if(this.nativeBoard && this.nativeBoard.visible!==(fade>0))this.nativeBoard.setVisible(fade>0);
    }
    syncStreetShell(){
      this.el.closest?.('.game-shell')?.classList.toggle('is-street',!!this.streetActive);
    }
    home(animated=true){
      this.interruptCascade({keepCamera:false,silent:true});
      this.streetActive=false;this.streetView=0;this.savedCamera=null;this.hover=-1;
      this.syncStreetShell();
      if(this.map)this.travel(this.cityView(),animated?980:0);
      this.request();
    }
    locationOf(index){
      if(!this.board||!Number.isInteger(index)||!this.board.cells[index])return null;
      return this.nativeBoard?.positionOf(index)??null;
    }
    focus(index){return this.detail(index);}
    detailView(index){
      const target=this.locationOf(index)||this.streetAnchor();
      const span=Math.max(this.nativeBoard.cellW,this.nativeBoard.cellH);
      const distance=Math.min(360,Math.max(115,span*(this.width<this.height?2.04:1.38)));
      return this.shot(target,19,74,58.5,distance);
    }
    detail(index){
      if(!this.map||!this.board)return false;
      this.streetActive=false;this.streetView=0;
      this.syncStreetShell();
      if(Number.isInteger(index))this.keyboardIndex=index;
      this.request();
      return this.travel(this.detailView(index),920);
    }
    // Fixed low-oblique three-layer framing: simultaneously frames board-top glass breach,
    // street-level dust / bouncing cars / falling facade slabs, AND tall rooftop-above mushroom cloud cap.
    blastObliqueView(index){
      const target=this.locationOf(index)||this.streetAnchor();
      const portrait=this.width<this.height;
      const distance=portrait?425:345;
      return this.shot(target,38,62,67.5,distance);
    }
    blastOblique(index,ms=0){
      if(!this.map||!this.board)return false;
      this.streetActive=false;this.streetView=0;
      this.syncStreetShell();
      return this.travel(this.blastObliqueView(index),ms);
    }
    cameraState(){
      if(!this.map)return null;
      const c=this.map.getCenter();
      return {lng:+c.lng.toFixed(7),lat:+c.lat.toFixed(7),zoom:+this.map.getZoom().toFixed(4),
        pitch:+this.map.getPitch().toFixed(3),bearing:+this.map.getBearing().toFixed(3)};
    }
    blastDiagnostics(){
      return {
        board:this.nativeBoard?.blastDiagnostics?.()??null,
        cityStreet:this.cityStreet?.blastDiagnostics?.()??null,
        districtStreets:this.districtStreets?.blastDiagnostics?.()??null,
        camera:this.cameraState()
      };
    }
    get nextStreetViewIndex(){return this.streetView<streetShots.length?(this.streetView+1)%streetShots.length:0;}
    get streetViewLabel(){return this.streetViews[this.streetView].label;}
    get nextStreetViewLabel(){return this.streetViews[this.nextStreetViewIndex].button;}
    get districtChoices(){
      const planned=this.streetViews.slice(streetShots.length).filter(view=>view.key!=='cell');
      const cell=this.cellStreetShot();
      return cell?[cell,...planned]:planned;
    }
    cellStreetShot(){
      if(!this.districtOrigin)return undefined;
      const point=this.locationOf(this.lastPlayedIndex);
      if(!point)return undefined;
      const [lng,lat]=this.districtOrigin;
      return this.districtShot((point[0]-lng)*roadMetresLatitude*Math.cos(rad(lat)),
        (point[1]-lat)*roadMetresLatitude,'選格周邊','cell');
    }
    viewDistrict(key){
      if(!this.streetActive)return false;
      if(key==='cell'){
        const view=this.cellStreetShot();
        if(!view)return false;
        const previous=this.streetViews.findIndex(shot=>shot.key==='cell');
        if(previous>=0)this.streetViews[previous]=view;
        else this.streetViews.push(view);
      }
      const index=this.streetViews.findIndex(view=>view.key===key);
      if(index<0)return false;
      this.streetView=index;
      return this.travel(this.streetCamera(),1050);
    }
    streetCamera(){
      const view=this.streetViews[this.streetView];
      const aim=view.target||offset(this.streetAnchor(),view.east,view.north);
      const bearing=(this.width<this.height?view.portraitBearing:undefined)??view.bearing;
      return this.shot(aim,view.height,bearing,view.pitch,view.distance,view.ground);
    }
    enterStreet(){
      if(!this.map||!this.nativeBoard)return false;
      this.interruptCascade({keepCamera:false,silent:true});
      if(!this.streetActive)this.savedCamera={center:this.map.getCenter().toArray(),zoom:this.map.getZoom(),pitch:this.map.getPitch(),bearing:this.map.getBearing(),elevation:this.map.getCameraTargetElevation()};
      this.streetActive=true;this.streetView=0;this.hover=-1;this.keyboardIndex=-1;
      this.syncStreetShell();
      this.request();
      return this.travel(this.streetCamera(),1850);
    }
    nextStreetView(){
      if(!this.streetActive)return this.enterStreet();
      this.streetView=this.nextStreetViewIndex;
      return this.travel(this.streetCamera(),900);
    }
    leaveStreet({keepCamera=false}={}){
      if(!this.streetActive)return false;
      this.streetActive=false;this.streetZoomOut=false;this.streetZoomInput=false;
      this.syncStreetShell();
      const saved=this.savedCamera;this.savedCamera=null;
      if(keepCamera){
        this.updateBoardFade();
        this.request();
        return true;
      }
      this.request();
      return this.travel(saved||this.cityView(),1350);
    }
    canPlay(){
      if(!this.board||!this.nativeBoard||this.streetActive)return false;
      return !!this.map && this.eyeHeight()>playableEyeHeight;
    }
    getCellPoint(index){return this.nativeBoard?.getCellPoint(index)??null;}
    hitAt(p){return this.canPlay()?this.nativeBoard.hitAt(p):-1;}
    request(){
      this.nativeBoard?.setHover(this.hover);
      this.nativeBoard?.setSelection(this.keyboardIndex);
      this.map?.triggerRepaint();
    }
    gridRCToLngLat(row,col){
      const b=this.nativeBoard?.bounds||bounds;
      const rows=this.rows||9, cols=this.cols||9;
      const northing=lat=>Math.asinh(Math.tan(rad(lat)));
      const latAt=y=>Math.atan(Math.sinh(y))/rad(1);
      const top=northing(b.north), bot=northing(b.south);
      return [
        b.west+clamp((col+0.5)/cols,0.02,0.98)*(b.east-b.west),
        latAt(top+clamp((row+0.5)/rows,0.02,0.98)*(bot-top))
      ];
    }
    startCascadeCamera(plan){
      if(!this.map||!this.nativeBoard||this.reduced||this.streetActive)return;
      this.map.stop();
      const c=this.map.getCenter();
      const orig={
        center:[c.lng,c.lat],
        zoom:this.map.getZoom(),
        pitch:this.map.getPitch(),
        bearing:this.map.getBearing(),
        elevation:this.map.getCameraTargetElevation()
      };
      const portrait=this.width<this.height;
      const originLL=this.locationOf(plan.originIndex)||orig.center;
      const centroidLL=this.gridRCToLngLat(plan.centroidRC[0],plan.centroidRC[1]);
      const frontierLL=this.gridRCToLngLat(plan.frontierCentroidRC[0],plan.frontierCentroidRC[1]);
      const stragglerLL=this.locationOf(plan.stragglerIndex)||centroidLL;
      const branchMidIdx=plan.mainBranch?.[Math.min(plan.mainBranch.length-1,Math.floor(plan.mainBranch.length*0.62))]??plan.originIndex;
      const branchMidLL=this.locationOf(branchMidIdx)||centroidLL;

      const span=Math.max(this.nativeBoard.cellW,this.nativeBoard.cellH);
      const baseDist=clamp(span*(portrait?4.6:3.2),320,portrait?690:540);
      const safeShot=(ll,h,brg,pitch,dist)=>{
        const s=this.shot(ll,h,brg,clamp(pitch,38,65.2),dist);
        return {
          center:Array.isArray(s.center)?s.center:[s.center.lng,s.center.lat],
          zoom:clamp(s.zoom,13.5,19.2),
          pitch:clamp(s.pitch,35,65.2),
          bearing:s.bearing,
          elevation:s.elevation
        };
      };

      const aid=plan.anomalyId;
      let keys;
      if(aid==='meteor'){
        keys=[
          {t:0.00, cam:orig},
          {t:0.35, cam:safeShot(originLL,22,orig.bearing-4,Math.min(64,orig.pitch+1.5),baseDist*1.08)},
          {t:0.88, cam:safeShot(originLL,30,orig.bearing-(portrait?10:17),65.0,baseDist*0.92)},
          {t:1.68, cam:safeShot(branchMidLL,22,orig.bearing-(portrait?5:9),64.0,baseDist*1.02)},
          {t:2.58, cam:orig}
        ];
      } else if(aid==='lightning'){
        keys=[
          {t:0.00, cam:orig},
          {t:0.34, cam:safeShot(originLL,16,orig.bearing+(portrait?8:15),64.8,baseDist*0.92)},
          {t:1.36, cam:safeShot(frontierLL,22,orig.bearing+(portrait?4:7),63.6,baseDist*1.04)},
          {t:2.18, cam:orig}
        ];
      } else if(aid==='ufo'){
        keys=[
          {t:0.00, cam:orig},
          {t:0.58, cam:safeShot(originLL,20,orig.bearing-7,63.8,baseDist*1.12)},
          {t:1.52, cam:safeShot(centroidLL,38,orig.bearing-(portrait?12:20),65.2,baseDist*1.02)},
          {t:2.24, cam:safeShot(stragglerLL,28,orig.bearing-10,64.2,baseDist*1.08)},
          {t:2.98, cam:orig}
        ];
      } else if(aid==='mage'){
        const spell=plan.spell;
        const bodyScale=clamp(this.nativeBoard.unit*0.012,0.75,1.08);
        const closeShot=(bearing,distance)=>this.shot(originLL,26+bodyScale*36,bearing,65.2,distance);
        const medium=closeShot(orig.bearing-24,portrait?112:98);
        const portraitStart=closeShot(orig.bearing-18,portrait?78:58);
        const portraitEnd=closeShot(orig.bearing-8,portrait?74:52);
        const boardView=this.cityViewWith({bearing:orig.bearing+(portrait?7:12),pitch:65.2});
        keys=[
          {t:0.00, cam:orig},
          {t:0.40, cam:medium},
          {t:spell.closeup, cam:portraitStart},
          {t:spell.release, cam:portraitEnd},
          {t:spell.board, cam:boardView},
          {t:spell.firstHit+spell.wave+0.28, cam:boardView},
          {t:spell.finish, cam:orig}
        ];
      } else return;
      for(const key of keys){
        const center=key.cam.center;
        if(!Array.isArray(center))key.cam={...key.cam,center:[center.lng,center.lat]};
      }
      this.lastCascadeInterrupt=false;
      const startMs=this.nativeBoard.cascadeFx?.active?.startMs??performance.now();
      this.cascadeCam={startMs,duration:plan.duration,orig,keys,anomalyId:aid};
      this.map.triggerRepaint();
    }
    tickCascadeCamera(){
      const cc=this.cascadeCam;
      if(!cc||!this.alive||!this.map||document.hidden)return;
      const sec=Math.max(0,(performance.now()-cc.startMs)/1000);
      if(sec>=cc.duration){
        const orig=cc.orig;
        this.cascadeCam=null;
        this.map.jumpTo({center:orig.center,zoom:orig.zoom,pitch:orig.pitch,bearing:orig.bearing,elevation:orig.elevation});
        this.onCascadeEnd?.({interrupted:false,anomalyId:cc.anomalyId});
        return;
      }
      const keys=cc.keys;
      let a=keys[0], b=keys[keys.length-1];
      for(let i=0;i<keys.length-1;i++){
        if(sec>=keys[i].t && sec<=keys[i+1].t){ a=keys[i]; b=keys[i+1]; break; }
      }
      const span=Math.max(1e-4,b.t-a.t);
      const u=smoothstep(0,1,(sec-a.t)/span);
      // Shortest-angle bearing interpolation
      let db=((b.cam.bearing-a.cam.bearing+540)%360)-180;
      const pose={
        center:[lerp(a.cam.center[0],b.cam.center[0],u), lerp(a.cam.center[1],b.cam.center[1],u)],
        zoom:lerp(a.cam.zoom,b.cam.zoom,u),
        pitch:lerp(a.cam.pitch,b.cam.pitch,u),
        bearing:a.cam.bearing+db*u,
        elevation:lerp(a.cam.elevation,b.cam.elevation,u)
      };
      this.map.jumpTo(pose);
      this.map.triggerRepaint();
    }
    interruptCascade({keepCamera=true,silent=false}={}){
      const wasActive=!!(this.cascadeCam || this.nativeBoard?.cascadeFx?.isActive());
      if(!wasActive)return false;
      const aid=this.cascadeCam?.anomalyId ?? this.nativeBoard?.cascadeFx?.active?.plan?.anomalyId ?? null;
      const orig=this.cascadeCam?.orig ?? null;
      this.cascadeCam=null;
      this.lastCascadeInterrupt=true;
      if(!keepCamera && orig && this.map){
        this.map.jumpTo({center:orig.center,zoom:orig.zoom,pitch:orig.pitch,bearing:orig.bearing,elevation:orig.elevation});
      }
      this.nativeBoard?.stopCascade();
      if(!silent)this.onCascadeEnd?.({interrupted:true,anomalyId:aid});
      return true;
    }
    isCascadeActive(){
      return !!(this.cascadeCam || this.nativeBoard?.cascadeFx?.isActive());
    }
    cascadeDiagnostics(){
      return {
        cameraActive:!!this.cascadeCam,
        lastInterrupted:this.lastCascadeInterrupt,
        fx:this.nativeBoard?.cascadeDiagnostics?.()??{active:false},
        camera:this.cameraState()
      };
    }
    skip(){
      if(this.board?.status==='lost')this.map?.stop();
      this.interruptCascade({keepCamera:true,silent:true});
      this.nativeBoard?.skip();
      this.cityStreet?.clearBlastReaction?.();
      this.districtStreets?.clearBlastReaction?.();
    }
    bindInput() {
      const signal=this.input.signal;
      const listen=(target,name,fn)=>target.addEventListener(name,fn,{capture:true,signal});
      const pos=e=>{const r=this.el.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
      const control=e=>e.target.closest?.('a,button,input,select,.maplibregl-control-container');
      const cancel=()=>{clearTimeout(this.hold); this.hold=0; this.press=null;};
      const gesture=(name,handler)=>this.host.addEventListener(name,handler,{capture:true,passive:true,signal});
      gesture('wheel',e=>{
        if(this.isCascadeActive()&&!control(e)&&e.deltaY!==0)this.interruptCascade({keepCamera:true});
        if(this.streetActive&&!control(e)&&e.deltaY!==0)this.streetZoomInput=e.deltaY>0;
      });
      let pinchDistance=0;
      const spread=touches=>touches.length===2
        ?Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY):0;
      gesture('touchstart',e=>{
        pinchDistance=spread(e.touches);
        if(this.isCascadeActive()&&e.touches.length>=2)this.interruptCascade({keepCamera:true});
      });
      gesture('touchmove',e=>{
        const distance=spread(e.touches);
        const delta=distance-pinchDistance;
        if(this.isCascadeActive()&&e.touches.length>=2&&Math.abs(delta)>.25)this.interruptCascade({keepCamera:true});
        if(this.streetActive&&pinchDistance&&distance&&Math.abs(delta)>.25)this.streetZoomInput=delta<0;
        pinchDistance=distance;
      });
      gesture('touchend',e=>{pinchDistance=spread(e.touches);});
      gesture('touchcancel',()=>{pinchDistance=0;this.streetZoomInput=false;});
      const act=(i,action)=>{
        if(i<0||!this.canPlay())return;
        this.lastPlayedIndex=i;
        this.onCell?.(i,action);
      };
      listen(this.el,'pointerdown',e=>{
        if(control(e)) return;
        this.pointers.add(e.pointerId);
        if(this.pointers.size!==1){cancel();return;}
        const p=pos(e), i=this.hitAt(p);
        this.press={id:e.pointerId,p,i,button:e.button,chord:e.buttons===3,consumed:false};
        this.keyboardIndex=-1;
        if(e.pointerType==='touch'&&i>=0) this.hold=setTimeout(()=>{
          if(!this.press||this.press.i!==i) return;
          this.press.consumed=true; act(i,'mark');
        },500);
      });
      listen(this.el,'mousedown',e=>{if(this.press&&e.buttons===3)this.press.chord=true;});
      listen(this.el,'pointermove',e=>{
        const p=pos(e);
        if(this.press && Math.hypot(p.x-this.press.p.x,p.y-this.press.p.y)>6){
          if(this.isCascadeActive())this.interruptCascade({keepCamera:true});
          cancel();
        }
        const i=e.pointerType==='mouse'&&!e.buttons&&!control(e)?this.hitAt(p):-1;
        if(i!==this.hover){this.hover=i;this.host.style.cursor=i>=0?'pointer':'';this.request();}
      });
      listen(this.el,'pointerleave',()=>{this.hover=-1;this.request();});
      listen(window,'pointerup',e=>{
        const down=this.press, p=pos(e);
        this.pointers.delete(e.pointerId);cancel();
        if(!down||down.id!==e.pointerId||down.consumed||down.i<0||Math.hypot(p.x-down.p.x,p.y-down.p.y)>6||down.i!==this.hitAt(p)) return;
        if(down.button>2||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey) return;
        const open=this.board.cells[down.i].open;
        const action=down.chord||down.button===1||open&&e.pointerType==='touch'?'chord':down.button===2?'mark':'open';
        act(down.i,action);
      });
      listen(window,'pointercancel',e=>{this.pointers.delete(e.pointerId);cancel();});
      // Focus moving from a HUD control to the map also has a capture-phase blur.
      // Only losing the entire window invalidates a pending pointer gesture.
      window.addEventListener('blur',()=>{this.pointers.clear();cancel();},{signal});
      listen(this.el,'contextmenu',e=>{if(!control(e)&&this.hitAt(pos(e))>=0)e.preventDefault();});
      listen(this.el,'keydown',e=>{
        if(control(e)||!this.board||!this.canPlay()) return;
        const last=this.board.cells.length-1, i=this.keyboardIndex>=0?this.keyboardIndex:Math.floor(last/2);
        const dirs={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
        if(dirs[e.key]){
          const [dc,dr]=dirs[e.key];
          this.keyboardIndex=clamp(Math.floor(i/this.cols)+dr,0,this.rows-1)*this.cols+clamp(i%this.cols+dc,0,this.cols-1);
        } else if(['Enter',' ','f','F'].includes(e.key)){
          this.keyboardIndex=i; if(!e.repeat)act(i,e.key==='Enter'?'open':e.key===' '?'chord':'mark');
        } else return;
        e.preventDefault();e.stopPropagation();this.request();
      });
    }
    setTimeOfDay(hour, { pause } = {}) {
      if (!Number.isFinite(hour)) return this.lightingState;
      this.dayHour = ((hour % 24) + 24) % 24;
      if (pause !== undefined) this.dayCyclePaused = !!pause;
      this.applyDayNight();
      this.scheduleDayNight();
      this.map?.triggerRepaint();
      return this.lightingState;
    }
    getTimeOfDay() { return this.dayHour; }
    getLightingState() { return { ...this.lightingState, paused: this.dayCyclePaused, cycleSeconds: this.dayCycleSeconds }; }
    setCyclePaused(paused) {
      this.dayCyclePaused = !!paused;
      this.scheduleDayNight();
      this.onDayNight?.(this.getLightingState());
      this.map?.triggerRepaint();
    }
    stepDayNightPhase() {
      const stops = [15.63, 17.85, 21.5, 6.1];
      const current = stops.findIndex(hour => formatHourLabel(hour).phase === this.lightingState.phase);
      return this.setTimeOfDay(stops[(current + 1) % stops.length]);
    }
    scheduleDayNight() {
      clearTimeout(this.dayNightTimer);
      this.dayNightTimer = null;
      if (!this.alive || !this.map || this.dayCyclePaused || document.hidden) return;
      // Update the map once per simulated hour, without catching up after a hidden tab.
      const hourMs = Math.min(2147483647, this.dayCycleSeconds * (1000 / 24));
      this.dayNightTimer = setTimeout(() => {
        this.dayNightTimer = null;
        if (!this.alive || !this.map || this.dayCyclePaused || document.hidden) return;
        this.dayHour = (Math.floor(this.dayHour) + 1) % 24;
        this.applyDayNight();
        this.map.triggerRepaint();
        this.scheduleDayNight();
      }, hourMs);
    }
    applyDayNight() {
      if (!this.map) return;
      const st = this.lightingState = computeDayNight(this.dayHour);
      try {
        this.e8.setEnvironment({ time: st.isoTime, lighting: { ambientIntensity: st.ambientIntensity } });
      } catch {}
      try {
        this.map.setSky({
          'sky-color': st.skyColor,
          'horizon-color': st.horizonColor,
          'fog-color': st.fogColor,
          'sky-horizon-blend': 0.40,
          'horizon-fog-blend': 0.38,
          'fog-ground-blend': 0.82
        });
        if (this.map.getLayer('photo')) {
          this.map.setPaintProperty('photo', 'raster-brightness-max', st.photoMax);
          this.map.setPaintProperty('photo', 'raster-saturation', st.photoSat);
        }
        const bLow = lerpColor('#d4cbb6', '#2e3a4e', st.nightFactor * 0.88);
        const bMid = lerpColor('#cbd0c7', '#273448', st.nightFactor * 0.88);
        const bHigh = lerpColor('#a9c0c6', '#202d42', st.nightFactor * 0.88);
        const bExpr = ['interpolate',['linear'],['coalesce',['get','render_height'],8],4,bLow,45,bMid,120,bHigh];
        for (const id of ['mine-buildings','mine-low-buildings']) {
          if (this.map.getLayer(id)) this.map.setPaintProperty(id, 'fill-extrusion-color', bExpr);
        }
      } catch {}
      this.nativeBoard?.setNightFactor?.(st.nightFactor);
      this.cityStreet?.setLightingState?.(st);
      this.districtBuildings?.setLightingState?.(st);
      this.districtStreets?.setLightingState?.(st);
      this.onDayNight?.(this.getLightingState());
    }
    destroy(){
      if(!this.alive)return;
      this.alive=false;this.input.abort();this.observer.disconnect();clearTimeout(this.hold);
      clearTimeout(this.dayNightTimer);
      document.removeEventListener('visibilitychange',this.onVisibility);
      if(this.cascadeFrame)try{this.e8?.getNativeContext()?.three?.off('preRender',this.cascadeFrame);}catch{}
      this.districtStreets?.destroy();this.districtBuildings?.dispose();
      this.cityStreet?.destroy();this.nativeBoard?.dispose();this.e8?.destroy();
      this.host.remove();this.credit.remove();
    }
  }
  MineWorld.serial=0;
  window.MineWorld=MineWorld;
})();
