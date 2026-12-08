/* The 3D board, city and map imagery share the E8 camera and depth buffer. */
(() => {
  'use strict';
  const bounds = Object.freeze({west:120.6355,east:120.6497,south:24.1558,north:24.1688});
  const center = [(bounds.west+bounds.east)/2,(bounds.south+bounds.north)/2];
  const imagery = 'https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}';
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
  const rad = degrees => degrees * Math.PI / 180;
  const metresLatitude = 6378137 * Math.PI / 180;
  const metresLongitude = metresLatitude * Math.cos(rad(center[1]));
  const offset = (at,east,north) => [at[0]+east/metresLongitude,at[1]+north/metresLatitude];
  // Aim from the park side of 市政北五路 into each block, using offsets in metres.
  const streetShots = [
    {label:'惠來路二段 ～ 惠中三街',button:'看西段',east:-25.6,north:13.6,bearing:86,portraitBearing:101,pitch:83.2,height:2.8,distance:14},
    {label:'惠中三街 ～ 惠中二街',button:'看東段',east:25.9,north:-19,bearing:341,portraitBearing:326,pitch:83.2,height:2.8,distance:14},
    {label:'市政北五路 · 兩段街廓',button:'俯看街廓',east:-11.3,north:7.4,bearing:36,pitch:61,height:9,distance:151}
  ];
  const visibleBuildings = ['!=',['get','hide_3d'],true];
  const closedRing = ({west,east,south,north},pad=0) => [
    [west-pad,south-pad],[east+pad,south-pad],[east+pad,north+pad],
    [west-pad,north+pad],[west-pad,south-pad]
  ];
  // Highest buffered DEM sample (all-taiwan-candidate-20261116-v1, z10–14)
  // inside this envelope is 92.7 m. A footprint reaching its boundary is
  // draped instead, since its extrusion may sample terrain beyond that survey.
  const surveyedEdge={type:'LineString',coordinates:closedRing(bounds,.0005)};

  class MineWorld {
    constructor(container,{onCell,onStatus}={}) {
      this.el=typeof container==='string'?document.querySelector(container):container;
      this.onCell=onCell;
      this.onStatus=onStatus;
      this.el.classList.add('mine-world');
      this.el.tabIndex=0;
      this.el.setAttribute('aria-label','台中地圖棋盤。方向鍵選格，Enter 翻格，F 標記，空白鍵開周邊。');
      this.host=document.createElement('div');
      this.host.className='mine-map-host';
      this.host.id='mine-e8-'+(++MineWorld.serial);
      this.credit=document.createElement('div');
      this.credit.className='mine-world-credit';
      this.credit.innerHTML='<a href="https://maps.nlsc.gov.tw/" target="_blank" rel="noopener">正射影像 © 國土測繪中心</a> · 地形 E8 臺灣 DEM · <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';
      this.el.append(this.host,this.credit);
      this.input=new AbortController();
      this.pointers=new Set();
      this.hover=-1; this.keyboardIndex=-1;
      this.alive=true; this.streetActive=false; this.streetView=0;
      this.reference=window.MineTerrain;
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
        this.e8.setEnvironmentPreset('day',{date:'2026-12-08',timeZone:'Asia/Taipei'});
        this.e8.setTerrain({tiles:[this.reference.terrainUrl],encoding:'mapbox',tileSize:256,minzoom:10,maxzoom:14,exaggeration:1});
        this.map.setSky({'sky-color':'#82b8db','horizon-color':'#deebe3','fog-color':'#c0d5ca','sky-horizon-blend':.43,'horizon-fog-blend':.44,'fog-ground-blend':.22});
        this.map.addSource('aerial',{type:'raster',tiles:[imagery],tileSize:256,minzoom:0,maxzoom:19,attribution:'影像來源：內政部國土測繪中心'});
        const before=this.map.getLayer('map_scene_layer')?'map_scene_layer':undefined;
        this.map.addLayer({id:'photo',type:'raster',source:'aerial',paint:{'raster-saturation':-.08,'raster-contrast':-.03,'raster-brightness-min':.045,'raster-fade-duration':150}},before);
        this.map.addSource('openmaptiles',{type:'vector',url:'https://tiles.openfreemap.org/planet'});
        this.map.setCenterClampedToGround(false);
        this.nativeBoard=new window.MineNativeBoard(this.e8,{bounds,groundAltitude:this.reference.height});
        if(this.board)this.nativeBoard.setBoard(this.board,{reducedMotion:this.reduced});
        this.installBuildings(before);
        this.map.on('move',()=>this.updateBoardFade());
        this.map.on('moveend',()=>this.updatePitchLimit());
        this.cityStreet=new window.E8CityStreet(this.e8,{height:this.reference.height,minZoom:14,onStatus:(text,level)=>{
          if(this.alive&&level==='warning')this.message(text,level);
        }});
        this.cityStreet.setReducedMotion(!!this.pauseStreet);
        this.cityStreet.ready.then(async available=>{
          if(!available||!this.alive)return;
          const mask=await this.cityStreet.footprintMask?.();
          if(mask&&this.alive){this.streetMask=mask;this.updateBuildingFilters();}
        }).catch(error=>console.warn('Street building mask:',error.message));
        this.home(false);
        this.message('台中懸浮棋盤就緒','ready');
        return true;
      }catch(error){
        console.warn('[MineWorld] E8 initialization:',error?.message||error);
        this.message('E8 立體場景無法載入，請切換平面棋盤或重試','warning');
        return false;
      }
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
      if(this.board!==board){this.hover=-1;this.keyboardIndex=-1;}
      this.board=board;
      this.rows=board.rows; this.cols=board.cols;
      this.reduced=event.reducedMotion??matchMedia('(prefers-reduced-motion: reduce)').matches;
      const pauseStreet=event.pauseStreet??this.pauseStreet??false;
      this.nativeBoard?.setBoard(board,{...event,reducedMotion:this.reduced});
      if(resized)this.updateBuildingFilters();
      if(pauseStreet!==this.pauseStreet){
        this.pauseStreet=pauseStreet;
        this.cityStreet?.setReducedMotion(pauseStreet);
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
    shot(target,subjectHeight,bearing,pitch,distance){
      const a=rad(bearing),p=rad(pitch),forward=[Math.sin(a),Math.cos(a)];
      const behind=distance*Math.sin(p),beyond=subjectHeight*Math.tan(p);
      const eye=offset(target,-behind*forward[0],-behind*forward[1]);
      const groundTarget=offset(target,beyond*forward[0],beyond*forward[1]);
      return this.map.calculateCameraOptionsFromTo(eye,this.ground+subjectHeight+distance*Math.cos(p),groundTarget,this.ground);
    }
    cityView(){
      const bearing=75,pitch=62;
      const portrait=this.width<this.height;
      const focal=this.height/(2*Math.tan(rad(this.map.getVerticalFieldOfView())/2));
      const leftSpace=this.width*.43;
      const verticalSpace=this.height*(portrait?.295:.34);
      let distance=0;
      const extent=this.nativeBoard?.bounds||bounds;
      for(const lng of [extent.west,extent.east])for(const lat of [extent.south,extent.north]){
        const east=(lng-center[0])*metresLongitude,north=(lat-center[1])*metresLatitude;
        const right=east*Math.cos(rad(bearing))-north*Math.sin(rad(bearing));
        const forward=east*Math.sin(rad(bearing))+north*Math.cos(rad(bearing));
        distance=Math.max(distance,focal*Math.abs(right)/leftSpace-forward*Math.sin(rad(pitch)),
          focal*Math.abs(forward)*Math.cos(rad(pitch))/verticalSpace-forward*Math.sin(rad(pitch)));
      }
      return this.shot(center,22,bearing,pitch,distance);
    }
    travel(view,ms){
      if(!this.map||!view)return false;
      this.map.stop();
      if(ms&&!this.reduced&&Math.abs(this.map.getCameraTargetElevation()-view.elevation)>.05)this.map.jumpTo({elevation:view.elevation});
      // A street approach needs room to tilt before it reaches the close zoom.
      const maxPitch=this.pitchLimit(Math.max(this.map.getZoom(),view.zoom));
      if(maxPitch>this.map.getMaxPitch())this.map.setMaxPitch(maxPitch);
      if(!ms||this.reduced)this.map.jumpTo(view);
      else {
        // In MapLibre 5.24 easeTo interpolates camera center/zoom/angles;
        // terrain anchoring is separate. Pin it to the sampled datum throughout.
        this.map.easeTo({...view,duration:ms,freezeElevation:true});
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
    updateBoardFade(){
      const eye=this.eyeHeight();
      // Street shots include an elevated view of both blocks. Fade before reaching it.
      const t=this.streetActive?clamp((eye-95)/35,0,1):clamp((eye-12)/51,0,1);
      const opacity=t*t*(3-2*t);
      const fade=this.streetActive?opacity:.18+.82*opacity;
      this.nativeBoard?.setFade(fade);
      if(this.nativeBoard && this.nativeBoard.visible!==(fade>0))this.nativeBoard.setVisible(fade>0);
    }
    home(animated=true){
      this.streetActive=false;this.streetView=0;this.savedCamera=null;this.hover=-1;
      if(this.map)this.travel(this.cityView(),animated?980:0);
      this.request();
    }
    locationOf(index){
      if(!this.board||!Number.isInteger(index)||!this.board.cells[index])return null;
      return this.nativeBoard?.positionOf(index)??null;
    }
    focus(index){return this.detail(index);}
    detail(index){
      if(!this.map||!this.board)return false;
      this.streetActive=false;this.streetView=0;
      const target=this.locationOf(index)||this.streetAnchor();
      const span=Math.max(this.nativeBoard.cellW,this.nativeBoard.cellH);
      const distance=Math.min(360,Math.max(115,span*(this.width<this.height?2.04:1.35)));
      if(Number.isInteger(index))this.keyboardIndex=index;
      this.request();
      return this.travel(this.shot(target,18,76,57,distance),920);
    }
    get nextStreetViewIndex(){return (this.streetView+1)%streetShots.length;}
    get streetViewLabel(){return streetShots[this.streetView].label;}
    get nextStreetViewLabel(){return streetShots[this.nextStreetViewIndex].button;}
    streetCamera(){
      const view=streetShots[this.streetView];
      const aim=offset(this.streetAnchor(),view.east,view.north);
      const bearing=(this.width<this.height?view.portraitBearing:undefined)??view.bearing;
      return this.shot(aim,view.height,bearing,view.pitch,view.distance);
    }
    enterStreet(){
      if(!this.map||!this.nativeBoard)return false;
      if(!this.streetActive)this.savedCamera={center:this.map.getCenter().toArray(),zoom:this.map.getZoom(),pitch:this.map.getPitch(),bearing:this.map.getBearing(),elevation:this.map.getCameraTargetElevation()};
      this.streetActive=true;this.streetView=0;this.hover=-1;this.keyboardIndex=-1;
      this.request();
      return this.travel(this.streetCamera(),1850);
    }
    nextStreetView(){
      if(!this.streetActive)return this.enterStreet();
      this.streetView=this.nextStreetViewIndex;
      return this.travel(this.streetCamera(),900);
    }
    leaveStreet(){
      if(!this.streetActive)return false;
      this.streetActive=false;
      const target=this.savedCamera||this.cityView();this.savedCamera=null;
      this.request();return this.travel(target,1350);
    }
    canPlay(){
      if(!this.board||!this.nativeBoard||this.streetActive)return false;
      return !!this.map && this.eyeHeight()>24;
    }
    getCellPoint(index){return this.nativeBoard?.getCellPoint(index)??null;}
    hitAt(p){return this.canPlay()?this.nativeBoard.hitAt(p):-1;}
    request(){
      this.nativeBoard?.setHover(this.hover);
      this.nativeBoard?.setSelection(this.keyboardIndex);
      this.map?.triggerRepaint();
    }
    skip(){this.nativeBoard?.skip();}
    bindInput() {
      const signal=this.input.signal;
      const listen=(target,name,fn)=>target.addEventListener(name,fn,{capture:true,signal});
      const pos=e=>{const r=this.el.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
      const control=e=>e.target.closest?.('a,button,input,select,.maplibregl-control-container');
      const cancel=()=>{clearTimeout(this.hold); this.hold=0; this.press=null;};
      const act=(i,action)=>{if(i>=0&&this.canPlay())this.onCell?.(i,action);};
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
        if(this.press && Math.hypot(p.x-this.press.p.x,p.y-this.press.p.y)>6) cancel();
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
    destroy(){
      if(!this.alive)return;
      this.alive=false;this.input.abort();this.observer.disconnect();clearTimeout(this.hold);
      this.cityStreet?.destroy();this.nativeBoard?.dispose();this.e8?.destroy();
      this.host.remove();this.credit.remove();
    }
  }
  MineWorld.serial=0;
  window.MineWorld=MineWorld;
})();
