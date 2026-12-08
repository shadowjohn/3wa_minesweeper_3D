/* 3WA Easymap8 projects the board and handles camera movement. The visual overlay
   uses the same geographic corners for picking, drawing, and effect clipping. */
(() => {
  'use strict';
  const bounds = { west:120.548, east:120.758, south:24.102, north:24.239 };
  const center = [(bounds.west + bounds.east) / 2, (bounds.south + bounds.north) / 2];
  const sample = [120.642342, 24.162262];
  const landmarks = [
    {at:[120.6867,24.1366],name:'臺中車站'},
    {at:[120.6155,24.1124],name:'高鐵臺中站'},
    {at:sample,name:'夏綠地公園',gold:true}
  ];
  const colors = ['', '#0c51b2', '#106942', '#bb3635', '#5142ab', '#8f3628', '#06777b', '#253741', '#4e5360'];
  const photoTiles = 'https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}';
  const mix = (a,b,t) => a+(b-a)*t;
  const point = (a,b,t) => ({x:mix(a.x,b.x,t), y:mix(a.y,b.y,t)});
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const smooth = t => t*t*(3-2*t);
  function path(g, vertices) {
    g.beginPath();
    g.moveTo(vertices[0].x, vertices[0].y);
    for(let n=1;n<vertices.length;n++) g.lineTo(vertices[n].x,vertices[n].y);
    g.closePath();
  }
  function contains(q,p) {
    let positive=false, negative=false;
    for(let n=0;n<4;n++){
      const a=q[n], b=q[(n+1)%4];
      const cross=(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
      positive ||= cross>0.001; negative ||= cross<-.001;
    }
    return !(positive && negative);
  }
  function coordinateAt(col,row,cols,rows) {
    return [mix(bounds.west,bounds.east,col/cols),mix(bounds.north,bounds.south,row/rows)];
  }
  function baseStyle() {
    return {
      version:8,
      sources:{aerial:{type:'raster',tiles:[photoTiles],tileSize:256,minzoom:0,maxzoom:19,
        attribution:'影像來源：內政部國土測繪中心'}},
      layers:[
        {id:'backdrop',type:'background',paint:{'background-color':'#344a4c'}},
        {id:'photo',type:'raster',source:'aerial',paint:{'raster-saturation':-.18,'raster-contrast':-.04,
          'raster-brightness-min':.055,'raster-fade-duration':190}}
      ]
    };
  }
  function putGlyph(g,value,x,y,size,color) {
    g.font='800 '+size+'px system-ui,sans-serif';
    g.textAlign='center'; g.textBaseline='middle'; g.lineJoin='round';
    g.lineWidth=Math.max(2,size*.13); g.strokeStyle='rgba(245,250,235,.94)';
    g.strokeText(value,x,y); g.fillStyle=color; g.fillText(value,x,y);
  }
  function flag(g,p,size) {
    const base=p.y+size*.32, top=p.y-size*.55, x=p.x-size*.14;
    g.lineWidth=Math.max(1.7,size*.105); g.strokeStyle='#fff4df';
    g.beginPath(); g.moveTo(x,base); g.lineTo(x,top); g.stroke();
    g.lineWidth=Math.max(.9,size*.055); g.strokeStyle='#283d3a'; g.stroke();
    path(g,[{x,y:top},{x:x+size*.65,y:top+size*.21},{x,y:top+size*.42}]);
    g.fillStyle='#ff765b'; g.fill(); g.lineWidth=1; g.strokeStyle='#733b2b'; g.stroke();
  }

  class MineWorld {
    constructor(container,{onCell,onStatus}={}) {
      this.el=typeof container==='string'?document.querySelector(container):container;
      this.onCell=onCell; this.onStatus=onStatus;
      this.el.classList.add('mine-world');
      this.el.tabIndex=0;
      this.el.setAttribute('aria-label','台中地圖棋盤。方向鍵選格，Enter 翻格，F 標記，空白鍵開周邊。');
      this.host=document.createElement('div');
      this.host.className='mine-map-host';
      this.host.id='mine-e8-'+(++MineWorld.serial);
      this.canvas=document.createElement('canvas');
      this.canvas.className='mine-world-canvas';
      this.canvas.setAttribute('aria-hidden','true');
      this.credit=document.createElement('div'); this.credit.className='mine-world-credit';
      this.credit.innerHTML='<a href="https://maps.nlsc.gov.tw/" target="_blank" rel="noopener">正射影像 © 國土測繪中心</a> · <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';
      this.el.append(this.host,this.canvas,this.credit);
      this.g=this.canvas.getContext('2d');
      this.input=new AbortController();
      this.pointers=new Set(); this.flips=new Map();
      this.hover=-1; this.keyboardIndex=-1; this.dirty=true; this.alive=true;
      this.onMapMove=()=>{this.dirty=true; this.request();};
      this.bindInput();
      this.observer=new ResizeObserver(()=>this.resize()); this.observer.observe(this.el);
      this.resize();
      this.ready=this.openMap();
    }
    message(text,level) {
      if(this.lastStatus===text) return;
      this.lastStatus=text;
      this.onStatus?.(text,level);
    }
    async openMap() {
      try {
        if(!window.Easymap) throw new Error('E8 runtime unavailable');
        // An empty style lets the board initialize even when imagery is unavailable.
        this.e8=new Easymap(this.host.id,{center:{longitude:center[0],latitude:center[1]},zoom:11.5,pitch:32,
          bearing:0,style:{version:8,sources:{},layers:[baseStyle().layers[0]]}});
        this.e8.setStatusBarVisible(false);
        this.e8.setScaleLineVisible(false);
        this.e8.attachEvent('resourceerror',info=>{
          if(!this.alive) return;
          if(info.sourceId==='aerial') this.message('正射影像部分圖磚無法載入，棋盤仍可操作','warning');
        });
        await this.e8.ready;
        if(!this.alive) return false;
        this.map=this.e8.getNativeContext().maplibre.map;
        this.map.setMaxPitch(66); this.map.setMinZoom(8); this.map.setMaxZoom(19);
        this.map.doubleClickZoom.disable();
        this.map.keyboard.disable();
        this.map.on('move',this.onMapMove);
        this.map.on('resize',this.onMapMove);
        this.map.once('webglcontextlost',()=>this.message('地圖繪圖暫停，請重新載入恢復地圖','warning'));
        this.home(false);
        const style=baseStyle();
        this.map.addSource('aerial',style.sources.aerial);
        this.map.addLayer(style.layers[1]);
        this.map.addSource('openmaptiles',{type:'vector',url:'https://tiles.openfreemap.org/planet'});
        this.map.addLayer({id:'mine-buildings',type:'fill-extrusion',source:'openmaptiles','source-layer':'building',
          minzoom:14,filter:['!=',['get','hide_3d'],true],paint:{
            'fill-extrusion-color':['interpolate',['linear'],['coalesce',['get','render_height'],8],4,'#e9ddc9',45,'#c8cbbe',120,'#b5c7c7'],
            'fill-extrusion-height':['interpolate',['linear'],['zoom'],14,0,15.3,['coalesce',['get','render_height'],8]],
            'fill-extrusion-base':['coalesce',['get','render_min_height'],0],
            'fill-extrusion-opacity':.88}});
        this.message('台中棋盤就緒','ready');
        if(this.streetActive) this.positionStreet(false);
        this.request(); return true;
      } catch(error) {
        if(!this.alive) return false;
        console.warn('[MineWorld] Easymap initialization',error?.message||error);
        if(!this.map){ this.host.style.visibility='hidden'; this.el.style.backgroundColor='#283c42'; }
        this.message('E8 地圖無法載入，使用簡化棋盤','warning');
        this.dirty=true; this.request(); return false;
      }
    }
    setBoard(board,event={}) {
      const fresh=this.board!==board || board.status==='ready'||this.rows!==board.rows||this.cols!==board.cols;
      if(fresh) {
        this.flips.clear(); this.blast=null; this.hover=-1; this.keyboardIndex=-1;
        this.dirty=true;
      }
      this.board=board; this.rows=board.rows; this.cols=board.cols;
      this.reduced=event.reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if(this.reduced) { this.flips.clear(); this.blast=null; }
      const cells=event.revealed||[], now=performance.now();
      if(cells.length && !this.reduced) {
        const origin=cells[0], row=Math.floor(origin/this.cols), col=origin%this.cols;
        for(const i of cells) {
          const distance=Math.max(Math.abs(i%this.cols-col),Math.abs(Math.floor(i/this.cols)-row));
          this.flips.set(i,now+Math.min(410,distance*48));
        }
      }
      if(Number.isInteger(event.hit) && event.hit>=0 && !this.reduced) this.blast={i:event.hit,t:now};
      this.request();
    }
    resize() {
      const r=this.el.getBoundingClientRect();
      if(r.width<2 || r.height<2) return;
      const dpr=Math.min(2,window.devicePixelRatio||1);
      this.width=r.width; this.height=r.height;
      this.canvas.width=Math.round(r.width*dpr); this.canvas.height=Math.round(r.height*dpr);
      this.g.setTransform(dpr,0,0,dpr,0,0);
      this.map?.resize(); this.dirty=true; this.request();
    }
    cityView() {
      const w=this.width||800,h=this.height||600, portrait=w<h*.93;
      const padding={top:Math.min(h*.23,120),bottom:Math.min(h*.22,115),left:portrait?w*.055:w*.12,right:portrait?w*.055:w*.12};
      const fit=this.map.cameraForBounds([[bounds.west,bounds.south],[bounds.east,bounds.north]],{padding,bearing:0});
      return {center,zoom:(fit?.zoom??11.3)+(portrait?-.1:.08),pitch:32,bearing:0};
    }
    home(animated=true) {
      this.streetActive=false; this.savedCamera=null; this.dirty=true;
      if(this.map) this.map.easeTo({...this.cityView(), duration:animated&&!this.reduced?480:0});
      this.request();
    }
    focus(index) {
      if(!this.board || !Number.isInteger(index) || !this.board.cells[index]) return;
      this.keyboardIndex=index;
      const at=coordinateAt((index%this.cols)+.5,Math.floor(index/this.cols)+.5,this.cols,this.rows);
      if(this.map) this.map.easeTo({center:at,zoom:Math.max(this.map.getZoom(),this.cityView().zoom+1.5),
        duration:this.reduced?0:420});
      this.request();
    }
    streetAnchor(){ return sample.slice(); }
    enterStreet(){
      if(this.streetActive) return;
      this.streetActive=true;
      if(this.map) {
        this.savedCamera={center:this.map.getCenter().toArray(),zoom:this.map.getZoom(),pitch:this.map.getPitch(),bearing:this.map.getBearing()};
        this.positionStreet(true);
      }
      this.request();
    }
    positionStreet(animated){
      this.map.easeTo({center:sample,zoom:17.2,pitch:59,bearing:17,duration:animated&&!this.reduced?720:0});
    }
    leaveStreet(){
      if(!this.streetActive) return;
      this.streetActive=false;
      if(this.map) this.map.easeTo({...this.savedCamera||this.cityView(),duration:this.reduced?0:420});
      this.savedCamera=null; this.request();
    }
    skip(){ this.flips.clear(); this.blast=null; this.request(); }
    project(lngLat) {
      if(this.map) return this.map.project(lngLat);
      const x=(lngLat[0]-bounds.west)/(bounds.east-bounds.west), y=(bounds.north-lngLat[1])/(bounds.north-bounds.south);
      const wide=Math.min(this.width*.88,this.height*1.12),tall=wide*.61;
      return {x:this.width*.5+(x-.5)*wide*(.82+.18*y),y:this.height*.5+(y-.5)*tall};
    }
    geometry() {
      if(!this.board || !this.width || !this.height) return false;
      if(!this.dirty && this.faces) return true;
      const stride=this.cols+1, verts=[];
      for(let r=0;r<=this.rows;r++) for(let c=0;c<=this.cols;c++) verts.push(this.project(coordinateAt(c,r,this.cols,this.rows)));
      this.frame=[verts[0],verts[this.cols],verts[verts.length-1],verts[this.rows*stride]];
      this.faces=this.board.cells.map((cell,i)=>{
        const c=i%this.cols, r=Math.floor(i/this.cols), a=r*stride+c;
        const q=[verts[a],verts[a+1],verts[a+stride+1],verts[a+stride]];
        const centerPoint=this.project(coordinateAt(c+.5,r+.5,this.cols,this.rows));
        const side=Math.min(Math.hypot(q[0].x-q[1].x,q[0].y-q[1].y),Math.hypot(q[1].x-q[2].x,q[1].y-q[2].y));
        return {q,p:centerPoint,size:side};
      });
      this.dirty=false; return true;
    }
    getCellPoint(index){ return this.geometry()?this.faces[index]?.p:null; }
    hitAt(p) {
      if(this.streetActive||!this.geometry()||!contains(this.frame,p)) return -1;
      if(this.map) {
        const at=this.map.unproject([p.x,p.y]);
        const c=Math.floor(this.cols*(at.lng-bounds.west)/(bounds.east-bounds.west));
        const r=Math.floor(this.rows*(bounds.north-at.lat)/(bounds.north-bounds.south));
        return r>=0&&r<this.rows&&c>=0&&c<this.cols?r*this.cols+c:-1;
      }
      return this.faces.findIndex(({q})=>contains(q,p));
    }
    request() {
      if(!this.alive || this.raf) return;
      this.raf=requestAnimationFrame(time=>{this.raf=0; this.render(time);});
    }
    render(now) {
      const g=this.g;
      g.clearRect(0,0,this.width||0,this.height||0);
      if(!this.geometry() || this.streetActive) return;
      g.save();
      path(g,this.frame);
      g.shadowColor='rgba(0,24,29,.4)'; g.shadowBlur=9; g.shadowOffsetY=5;
      g.strokeStyle='rgba(116,232,203,.75)'; g.lineWidth=2.4; g.stroke();
      g.shadowBlur=0; g.shadowOffsetY=0; g.clip();
      // At street zoom the aerial image and its ground-level actors take priority.
      if(this.map && !this.blast) g.globalAlpha=1-.84*clamp((this.map.getZoom()-14)/3,0,1);
      for(let i=0;i<this.faces.length;i++){
        const {q,p,size}=this.faces[i];
        if(size<.5||q.every(a=>a.x<0)||q.every(a=>a.x>this.width)||q.every(a=>a.y<0)||q.every(a=>a.y>this.height)) continue;
        this.drawCell(g,this.board.cells[i],i,q,p,size,now);
      }
      if(this.map && !this.blast) this.drawPlaces(g);
      if(this.blast) this.drawBlast(g,now);
      g.restore();
      // Expire offscreen animations as well as visible ones.
      for(const [i,start] of this.flips) if(now>start+320) this.flips.delete(i);
      if(this.blast||this.flips.size) this.request();
    }
    drawCell(g,cell,i,q,p,edge,now) {
      const selected=i===this.hover||i===this.keyboardIndex, start=this.flips.get(i);
      const phase=start===undefined?1:clamp((now-start)/320,0,1);
      const opening=cell.open && phase<1, closed=!cell.open&&!cell.exploded;
      const inset=q.map(v=>point(v,p,Math.min(.065,1.35/edge)));
      path(g,inset);
      g.fillStyle=cell.exploded?'rgba(231,139,60,.68)':cell.open?'rgba(240,241,207,.16)':'rgba(12,82,80,.38)';
      g.fill();
      g.lineWidth=selected?2.2:Math.min(1.45,Math.max(.65,edge*.023));
      g.strokeStyle=selected?'#fff7b0':cell.open?'rgba(235,250,215,.59)':'rgba(132,241,211,.77)';
      g.stroke();
      const size=clamp(edge*.58,8,62);
      if(cell.exploded){putGlyph(g,'✷',p.x,p.y,size*1.15,'#b34222');}
      else if(cell.open && cell.adjacent && phase>.1){putGlyph(g,String(cell.adjacent),p.x,p.y,size,colors[cell.adjacent]);}
      else if(!cell.open && cell.mark==='flag'){flag(g,p,size);}
      else if(!cell.open && cell.mark==='question'){putGlyph(g,'?',p.x,p.y,size*.9,'#694623');}
      else if(this.board.status==='lost'&&cell.mine){putGlyph(g,'✷',p.x,p.y,size*.75,'#80301f');}
      if((closed || opening) && !cell.mark && !(this.board.status==='lost'&&cell.mine)){
        const t=opening?smooth(phase):0;
        const lift=opening?Math.sin(t*Math.PI)*Math.min(14,edge*.095):0;
        const facets=['rgba(123,229,204,.14)','rgba(26,104,105,.16)','rgba(5,63,67,.21)','rgba(180,243,220,.15)'];
        for(let side=0;side<4;side++) {
          const a=inset[side],b=inset[(side+1)%4],mid=point(a,b,.5),tip=point(p,mid,t);
          const origin=point(a,mid,t*.84),end=point(b,mid,t*.84);
          tip.y-=lift;
          path(g,[origin,end,tip]); g.fillStyle=facets[side]; g.fill();
          if(edge>16){
            g.lineWidth=Math.min(edge*.016,.9); g.strokeStyle='rgba(207,250,227,'+(opening?.85:.23)+')'; g.stroke();
          }
        }
        if(edge>34 && !opening) {
          g.fillStyle='rgba(190,240,218,.55)';
          g.fillRect(p.x-1,p.y-1,2,2);
          const bevel=Math.min(3,edge*.028);
          path(g,[inset[3],inset[2],{x:inset[2].x,y:inset[2].y+bevel},{x:inset[3].x,y:inset[3].y+bevel}]);
          g.fillStyle='rgba(12,50,48,.66)';g.fill();
        }
      }
    }
    drawPlaces(g) {
      const compact=this.width<600;
      g.font=(compact?'10':'12')+'px system-ui,sans-serif';
      g.textBaseline='middle'; g.textAlign='left';
      for(const place of landmarks){
        if(compact && !place.gold) continue;
        const at=this.project(place.at), i=this.hitAt(at),cell=this.board.cells[i];
        if(!cell||cell.open||cell.mark||i===this.hover||i===this.keyboardIndex) continue;
        const width=g.measureText(place.name).width, x=at.x+7, y=at.y-6;
        if(x<2||x+width>this.width-6||y<12||y>this.height-5)continue;
        g.fillStyle='rgba(8,37,39,.75)';g.fillRect(x-3,y-8,width+6,16);
        g.fillStyle=place.gold?'#ffe5a6':'#e2eee0';
        g.beginPath(); g.arc(at.x,at.y,2.5,0,Math.PI*2);g.fill();
        g.fillText(place.name,x,y);
      }
    }
    drawBlast(g,now) {
      const age=(now-this.blast.t)/1650;
      if(age>=1){this.blast=null; return;}
      const face=this.faces[this.blast.i]; if(!face){this.blast=null; return;}
      const p=face.p, radius=Math.min(this.width,this.height)*.77;
      const halo=g.createRadialGradient(p.x,p.y,0,p.x,p.y,Math.max(1,radius*(.14+.48*age)));
      halo.addColorStop(0,'rgba(255,249,186,'+(.92*(1-age))+')');
      halo.addColorStop(.27,'rgba(255,177,67,'+(.73*(1-age))+')');
      halo.addColorStop(1,'rgba(255,129,35,0)');
      g.fillStyle=halo; g.fillRect(0,0,this.width,this.height);
      for(let n=0;n<3;n++){
        const t=clamp((age-n*.11)/.78,0,1); if(!t||t===1) continue;
        g.strokeStyle='rgba(255,218,133,'+((1-t)*.95)+')'; g.lineWidth=1+(1-t)*5;
        g.beginPath(); g.ellipse(p.x,p.y,t*radius,t*radius*.62,0,0,Math.PI*2); g.stroke();
      }
      for(let n=0;n<35;n++){
        const a=n*2.39996, travel=age*radius*(.16+.08*(n%5)), lift=Math.sin(age*Math.PI)*radius*.2;
        const x=p.x+Math.cos(a)*travel, y=p.y+Math.sin(a)*travel*.54-lift*((n%4+1)/4);
        const s=(2+n%5)*(1-age);
        g.fillStyle='rgba(255,'+(151+n%70)+',77,'+(1-age)+')';
        path(g,[{x:x-s,y:y+s},{x:x+s*1.7,y:y-s},{x:x+s*.5,y:y+s*.6}]);g.fill();
      }
      for(let n=0;n<7;n++){
        const wx=p.x+Math.sin(n*2.3)*radius*.07*age, wy=p.y-radius*(.06+n*.014)*age;
        const r=(10+n*2)*(.5+age);
        const smoke=g.createRadialGradient(wx,wy,0,wx,wy,r);
        smoke.addColorStop(0,'rgba(208,178,135,'+(.21*(1-age))+')');
        smoke.addColorStop(1,'rgba(169,155,138,0)');
        g.fillStyle=smoke; g.fillRect(wx-r,wy-r,r*2,r*2);
      }
    }
    bindInput() {
      const signal=this.input.signal;
      const listen=(target,name,fn)=>target.addEventListener(name,fn,{capture:true,signal});
      const pos=e=>{const r=this.el.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
      const control=e=>e.target.closest?.('a,button,input,select,.maplibregl-control-container');
      const cancel=()=>{clearTimeout(this.hold); this.hold=0; this.press=null;};
      const act=(i,action)=>{if(i>=0&&!this.streetActive)this.onCell?.(i,action);};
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
        if(control(e)||!this.board||this.streetActive) return;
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
      if(!this.alive) return;
      this.alive=false;this.input.abort();this.observer.disconnect();clearTimeout(this.hold);
      if(this.raf)cancelAnimationFrame(this.raf);
      if(this.map){this.map.off('move',this.onMapMove);this.map.off('resize',this.onMapMove);}
      this.e8?.destroy();this.host.remove();this.canvas.remove();this.credit.remove();
    }
  }
  MineWorld.serial=0;
  window.MineWorld=MineWorld;
})();
