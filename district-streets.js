/* Seven District streets use the existing E8 terrain, scene and frame clock. */
(() => {
  'use strict';
  const rad=Math.PI/180, metres=6371008.8*rad;
  const anchor=[120.6423417,24.1622620], eastDegree=metres*Math.cos(anchor[1]*rad);
  const lngLat=(x,y)=>[anchor[0]+x/eastDegree,anchor[1]+y/metres];
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const lerp=(a,b,f)=>a+(b-a)*f;
  const bearing=Math.atan2((120.6428679-120.6415581)*Math.cos(anchor[1]*rad),24.1619756-24.1626921);
  const along=Math.sin(bearing), across=Math.cos(bearing);
  const local=(x,y)=>[x*along+y*across,-x*across+y*along];
  // The park-edge GLB has a long main road, one through road and two T arms.
  // Keep unmodeled blocks in between those strips available to the district.
  const strips=[[-265,265,-111.5,18.2],[-99.5,-87.45,-123,123],[-4.5,4.9,0,123],[57.1,68.1,0,123]];
  function inSample(x,y,margin=0){
    const [u,v]=local(x,y);
    return strips.some(([l,r,b,t])=>u>=l-margin&&u<=r+margin&&v>=b-margin&&v<=t+margin);
  }
  function occupiedBySample(x,y){
    const [u,v]=local(x,y);
    return (Math.abs(u)<177&&v>-119&&v<107)||inSample(x,y,2);
  }
  // Cut a road at the actual footprint. An endpoint test would drop a whole
  // traversing road or leave part of its pavement overlaying the hero sample.
  function outsidePieces(a,b) {
    const [x,y]=local(a[0],a[1]),[ex,ey]=local(b[0],b[1]);
    const dx=ex-x,dy=ey-y, stops=[0,1];
    for(const [l,r,bot,top] of strips){
      for(const v of [l,r])if(dx!==0){const t=(v-x)/dx;if(t>0&&t<1&&y+t*dy>=bot&&y+t*dy<=top)stops.push(t);}
      for(const v of [bot,top])if(dy!==0){const t=(v-y)/dy;if(t>0&&t<1&&x+t*dx>=l&&x+t*dx<=r)stops.push(t);}
    }
    stops.sort((u,v)=>u-v);
    const at=t=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
    const result=[];
    for(let k=1;k<stops.length;k++){
      const lo=stops[k-1],hi=stops[k];
      if(hi-lo<.00001)continue;
      const m=at((lo+hi)/2);
      if(!inSample(m[0],m[1]))result.push([lo===0?a:at(lo),hi===1?b:at(hi)]);
    }
    return result;
  }
  function rand(n){
    let v=Math.imul(n^0x6d2b79f5,0x45d9f3b);v=Math.imul(v^(v>>>16),0x45d9f3b);
    return ((v^(v>>>16))>>>0)/4294967296;
  }
  function hash(text){
    let h=2166136261;for(const c of String(text))h=Math.imul(h^c.charCodeAt(0),16777619);return h;
  }
  const atNode=p=>Math.round(p[0]*2)+','+Math.round(p[1]*2);
  const motor=c=>!['path','footway','cycleway','pedestrian','steps'].includes(c);
  const avenue=c=>['primary','secondary','tertiary','trunk'].includes(c);
  const rank=c=>({motorway:8,trunk:7,primary:6,secondary:5,tertiary:4,residential:3,service:2}[c]||1);
  function inside(x,y,ring){
    let yes=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[i],b=ring[j];
      if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])yes=!yes;
    }
    return yes;
  }
  class SpatialIndex{
    constructor(size=40){this.size=size;this.cells=new Map();}
    key(x,y){return Math.floor(x/this.size)+','+Math.floor(y/this.size);}
    insert(minX,minY,maxX,maxY,value){
      for(let x=Math.floor(minX/this.size);x<=Math.floor(maxX/this.size);x++)
        for(let y=Math.floor(minY/this.size);y<=Math.floor(maxY/this.size);y++){
          const key=x+','+y,list=this.cells.get(key)||[];list.push(value);this.cells.set(key,list);
        }
    }
    at(x,y){return this.cells.get(this.key(x,y))||[];}
  }
  const fc=features=>({type:'FeatureCollection',features});
  const feature=(geometry,properties)=>({type:'Feature',geometry,properties});
  const unique=(chunks,key)=>[...new Map(chunks.flatMap(c=>(c[key]||[]).map(f=>[String(f.id),f]))).values()];

  class E8DistrictStreets{
    constructor(e8,{data,street,terrain,reduced=false}={}){
      this.e8=e8;this.street=street;this.terrainInput=terrain;this.reduced=!!reduced;this.theme='day';
      const ctx=e8.getNativeContext();this.map=ctx.maplibre.map;this.native=ctx.three;this.T=this.native.THREE;
      this.root=new this.T.Group();this.root.name='district-street-furniture-and-actors';
      const tr=this.native.SceneTransform,o=tr.lngLatToVector3([...anchor,0]);
      this.root.position.copy(o);this.root.rotation.z=Math.PI;
      this.root.scale.set(o.x-tr.lngLatToVector3([...lngLat(1,0),0]).x,o.y-tr.lngLatToVector3([...lngLat(0,1),0]).y,tr.projectedUnitsPerMeter(anchor[1]));
      this.native.root.add(this.root);
      this.pose=new this.T.Object3D();this.batches={};this.geometries=new Set();this.materials=new Set();
      this.layers=[];this.sources=[];this.roads=[];this.paths=[];this.trees=[];this.lamps=[];this.traffic=[];this.people=[];
      this.network=new Map();this.roadIndex=new SpatialIndex();this.walls=new SpatialIndex();
      this.last=0;this.clock=0;this.elevations=new Map();this.disposed=false;
      this.blast=null;this.lastBlastDiag={active:false,reactingVehicles:0,maxVehicleBounce:0};
      this.refresh=()=>{this.eye=null;this.last=0;this.map.triggerRepaint();};
      this.frame=()=>this.render();this.end=()=>this.destroy();
      this.native.on('preRender',this.frame);this.e8.attachEvent('destroy',this.end);
      document.addEventListener('visibilitychange',this.refresh);
      this.ready=this.load(data);
    }
    async load(data){
      const chunks=await data;if(this.disposed)return false;
      if(!Array.isArray(chunks)||!chunks.length)throw new Error('街廓分區資料未載入');
      this.indexBuildings(unique(chunks,'buildings'));
      const roads=unique(chunks,'roads'),parks=unique(chunks,'parks');
      this.makeRoads(roads);
      this.parks=parks;
      const greens=this.makeParks(parks);
      this.parkCount=greens.length;
      this.placeStreetFurniture();
      const crossings=unique(chunks,'crossings');
      this.buildSignals(crossings);
      const treeSites=new SpatialIndex(18);
      this.trees=this.trees.filter(p=>{
        if(treeSites.at(p.x,p.y).some(q=>(p.x-q.x)**2+(p.y-q.y)**2<13.5**2))return false;
        treeSites.insert(p.x-14,p.y-14,p.x+14,p.y+14,p);return true;
      });
      this.installMapLayers(greens,crossings);
      this.createFurniture();
      this.readyToDraw=true;this.refresh();
      const terrain=this.terrainInput||fetch(new URL('full-city/terrain.json',document.baseURI)).then(r=>r.ok?r.json():null);
      Promise.resolve(terrain).then(t=>{
        if(!this.disposed&&t?.heights){this.terrain=t;this.buildPavement();this.refresh();}
      }).catch(e=>console.warn('[District streets] 路面高程',e.message));
      if(this.street?.ready)Promise.resolve(this.street.ready).then(async ok=>{
        if(!ok||this.disposed)return;
        this.borrowActors(this.street.object);this.refresh();
        await this.street.detailsReady;
        if(!this.disposed)this.borrowTree(this.street.models?.trees?.model);
      }).catch(e=>console.warn('[District streets] 樣區細緻模型',e.message));
      return true;
    }
    indexBuildings(buildings){
      for(const b of buildings){
        const raw=b.rings?.[0]||b.ring||b.footprint;
        if(!Array.isArray(raw)||raw.length<3||!Array.isArray(raw[0]))continue;
        const xs=raw.map(p=>p[0]),ys=raw.map(p=>p[1]);
        this.walls.insert(Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys),raw);
      }
    }
    makeRoads(roads){
      for(const road of roads){
        if(!road.points?.length)continue;
        const cls=road.class||'residential',width=clamp(+road.width||6,1.4,44);
        const p={id:String(road.id),name:road.name||'',cls,width,rank:rank(cls),path:!motor(cls),oneway:Number(road.oneway)||0,
          sidewalk:motor(cls)&&!['service','motorway','trunk'].includes(cls)?(avenue(cls)?2.5:1.15):0};
        let chain=[];
        const flush=()=>{
          if(chain.length<2)return;
          this.paths.push(feature({type:'LineString',coordinates:chain.map(a=>lngLat(a[0],a[1]))},p));
          const edges=[];let length=0;
          for(let j=1;j<chain.length;j++){
            const a=chain[j-1],b=chain[j],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
            if(len<.35)continue;
            const e={a,b,dx:dx/len,dy:dy/len,len,s:length,road:p};length+=len;edges.push(e);
            const pad=width/2+3;
            this.roadIndex.insert(Math.min(a[0],b[0])-pad,Math.min(a[1],b[1])-pad,Math.max(a[0],b[0])+pad,Math.max(a[1],b[1])+pad,e);
            if(!p.path)for(const dir of [1,-1]){
              if(p.oneway===-dir)continue;
              const k=atNode(dir>0?a:b),exits=this.network.get(k)||[];exits.push({e,dir});this.network.set(k,exits);
            }
          }
          if(length>2)this.roads.push({p,edges,length,seed:hash(p.id)^Math.round(chain[0][0])});
        };
        for(let i=1;i<road.points.length;i++){
          const a=road.points[i-1],b=road.points[i];if(!a.every(Number.isFinite)||!b.every(Number.isFinite))continue;
          const pieces=outsidePieces(a,b);
          for(const [u,v] of pieces){
            if(chain.length&&atNode(chain.at(-1))!==atNode(u)){flush();chain=[];}
            if(!chain.length)chain=[u];chain.push(v);
          }
        }
        flush();
      }
    }
    makeParks(parks){
      const features=[];
      for(const p of parks){
        const rings=p.rings?.filter(r=>r.length>=3);if(!rings?.length)continue;
        const poly=rings.map(r=>{
          const pts=r.map(v=>lngLat(v[0],v[1]));if(atNode(r[0])!==atNode(r.at(-1)))pts.push(pts[0]);return pts;
        });
        features.push(feature({type:'Polygon',coordinates:poly},{id:String(p.id),cls:p.class||'park'}));
        if(['water','pond','basin','pitch','sports_centre','playground'].includes(p.class))continue;
        const outer=rings[0],xs=outer.map(a=>a[0]),ys=outer.map(a=>a[1]);
        const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
        const seed=hash(p.id), step=23;
        for(let x=minX+step/2;x<maxX;x+=step)for(let y=minY+step/2;y<maxY;y+=step){
          const k=seed^Math.imul(Math.round(x),73856093)^Math.round(y);
          const e=x+(rand(k)-.5)*14,n=y+(rand(k+1)-.5)*14;
          if(!inside(e,n,outer)||rings.slice(1).some(r=>inside(e,n,r))||occupiedBySample(e,n)||this.blocked(e,n))continue;
          let nearest=outer[0],d=Infinity;
          for(const v of outer){const t=(e-v[0])**2+(n-v[1])**2;if(t<d){d=t;nearest=v;}}
          this.trees.push({x:e,y:n,z:nearest[2],seed:k});
        }
      }
      return features;
    }
    blocked(x,y,own,checkBuilding=true){
      if(checkBuilding&&this.walls.at(x,y).some(r=>inside(x,y,r)))return true;
      return this.roadIndex.at(x,y).some(e=>{
        if(e.road.id===own)return false;
        const t=clamp((x-e.a[0])*e.dx+(y-e.a[1])*e.dy,0,e.len);
        return (x-e.a[0]-t*e.dx)**2+(y-e.a[1]-t*e.dy)**2<(e.road.width*.5+1.1)**2;
      });
    }
    sample(line,s){
      const edges=line.edges;let l=0,r=edges.length-1;
      while(l<r){const m=(l+r)>>1;if(s>edges[m].s+edges[m].len)l=m+1;else r=m;}
      const e=edges[l],u=clamp((s-e.s)/e.len,0,1);
      return {x:lerp(e.a[0],e.b[0],u),y:lerp(e.a[1],e.b[1],u),z:lerp(e.a[2],e.b[2],u),e,u};
    }
    placeStreetFurniture(){
      for(const line of this.roads){
        const {p,seed,length}=line;
        if(p.path||p.sidewalk){
          const spacing=p.path?110:avenue(p.cls)?85:135;
          for(let s=rand(seed+3)*spacing;s<length;s+=spacing){
            if(length<14)break;
            const side=rand(seed+Math.floor(s))>.5?1:-1;
            this.people.push({line,s,side,speed:.8+rand(seed+Math.floor(s)+7)*.55,seed:seed^Math.floor(s)});
          }
        }
        if(p.path)continue;
        if(p.cls!=='service'&&length>12){
          const spacing=avenue(p.cls)?74:136;
          for(let s=rand(seed+5)*spacing;s<length;s+=spacing){
            const v=this.sample(line,s),dir=p.oneway||(rand(seed+Math.floor(s)+13)>.5?1:-1);
            this.traffic.push({e:v.e,dir,s:v.u*v.e.len,seed:seed^Math.floor(s),speed:avenue(p.cls)?5.4+rand(seed)*3.8:3.1+rand(seed)*2.8,
              bus:avenue(p.cls)&&p.width>13&&rand(seed+Math.floor(s)+9)<.065});
          }
        }
        if(!p.sidewalk)continue;
        for(let i=0,s=9+rand(seed)*22;s<length;s+=avenue(p.cls)?28:46,i++){
          const q=this.sample(line,s);
          for(const side of [-1,1]){
            const distance=(p.width/2+p.sidewalk*.62)*side,x=q.x+q.e.dy*distance,y=q.y-q.e.dx*distance;
            if(occupiedBySample(x,y)||this.blocked(x,y,p.id))continue;
            const k=seed^Math.imul(i+1,12289)^side;
            if(rand(k)>(avenue(p.cls)?.24:.60))this.trees.push({x,y,z:q.z,seed:k});
            if(i%3===0&&(avenue(p.cls)||side>0)){
              const lx=x+q.e.dx*3,ly=y+q.e.dy*3;
              if(!this.blocked(lx,ly,p.id))this.lamps.push({x:lx,y:ly,z:q.z,angle:Math.atan2(q.e.dx*side,-q.e.dy*side),seed:k});
            }
          }
        }
      }
    }
    crossingMarks(crossings){
      const marks=[];this.stripes=[];
      for(const c of crossings){
        const a=c.point;
        if(c.kind!=='crossing'||!a||occupiedBySample(a[0],a[1]))continue;
        let nearest,dist=Infinity;
        for(const e of this.roadIndex.at(a[0],a[1])){
          if(e.road.path)continue;
          const t=clamp((a[0]-e.a[0])*e.dx+(a[1]-e.a[1])*e.dy,0,e.len);
          const ds=(a[0]-e.a[0]-t*e.dx)**2+(a[1]-e.a[1]-t*e.dy)**2;
          if(ds<dist&&ds<(e.road.width/2+1)**2){nearest=e;dist=ds;}
        }
        if(!nearest)continue;
        const e=nearest;
        const t=clamp((a[0]-e.a[0])*e.dx+(a[1]-e.a[1])*e.dy,0,e.len);
        const x=e.a[0]+t*e.dx,y=e.a[1]+t*e.dy,hw=e.road.width*.5-.45;
        if(hw<1)continue;
        const bars=[];
        for(let s=-hw+.3;s<hw;s+=.84){
          const bx=x+e.dy*s,by=y-e.dx*s;
          bars.push([lngLat(bx-e.dx*1.35,by-e.dy*1.35),lngLat(bx+e.dx*1.35,by+e.dy*1.35)]);
          this.stripes.push({x:bx,y:by,dx:e.dx,dy:e.dy});
        }
        marks.push(feature({type:'MultiLineString',coordinates:bars},{id:String(c.id)}));
      }
      return marks;
    }
    buildSignals(crossings){
      this.signals=[];this.approaches=[];
      for(const c of crossings){
        if(!['signal','traffic_signals'].includes(c.kind)||!c.point)continue;
        const [x,y,z]=c.point;
        if(occupiedBySample(x,y)||this.signals.some(s=>(x-s.x)**2+(y-s.y)**2<12**2))continue;
        const edges=new Set();
        for(const u of [-10,0,10])for(const v of [-10,0,10])for(const e of this.roadIndex.at(x+u,y+v))if(!e.road.path)edges.add(e);
        const candidates=[];
        for(const e of edges)for(const dir of [-1,1]){
          if(e.road.oneway===-dir)continue;
          const dx=e.dx*dir,dy=e.dy*dir;
          const t=(x-e.a[0])*e.dx+(y-e.a[1])*e.dy;
          const lateral=Math.abs((x-e.a[0])*e.dy-(y-e.a[1])*e.dx);
          if(lateral>e.road.width*.55+3.0)continue;
          const s=t-dir*(Math.min(11,Math.max(4,e.road.width*.46))+1.7);
          if(s<0||s>e.len)continue;
          candidates.push({e,dir,dx,dy,s,score:lateral-e.road.rank*.35});
        }
        candidates.sort((a,b)=>a.score-b.score);
        const dirs=[];
        for(const a of candidates){
          if(dirs.some(q=>q.dx*a.dx+q.dy*a.dy>.90))continue;
          dirs.push(a);if(dirs.length===4)break;
        }
        if(!dirs.length)continue;
        const main=dirs.reduce((a,b)=>a.e.road.rank>=b.e.road.rank?a:b);
        const sig={x,y,z,offset:rand(hash(c.id))*26,heads:[]};
        for(const a of dirs){
          const {e,dir,s,dx,dy}=a;
          const group=Math.abs(dx*main.dx+dy*main.dy)>.74?0:1;
          const stopX=e.a[0]+s*e.dx,stopY=e.a[1]+s*e.dy;
          const side=e.road.width*.5+.52,over=Math.min(side-.36,2.5);
          const hx=stopX+dx*1.0+dy*side,hy=stopY+dy*1.0-dx*side;
          const head={x:hx,y:hy,z,dx,dy,group,sig,over,stopX,stopY,width:e.road.width};
          (e.stops??=[]).push({dir,s,sig,group});sig.heads.push(head);this.approaches.push(head);
        }
        this.signals.push(sig);
      }
    }
    signalColor(sig,group){
      const t=(this.clock+sig.offset)%26;
      return group===0?(t<11?2:t<14?1:0):(t>=15&&t<22?2:t>=22&&t<25?1:0);
    }
    installMapLayers(parks,crossings){
      const m=this.map, before=['mine-buildings','map_scene_layer'].find(id=>m.getLayer(id));
      const addSource=(id,features)=>{
        m.addSource(id,{type:'geojson',data:fc(features),maxzoom:18,tolerance:.3});this.sources.push(id);
      };
      const add=layer=>{m.addLayer(layer,before);this.layers.push(layer.id);};
      // MapLibre drapes these surfaces onto the same DEM as the aerial image.
      // Width is ground metres converted to CSS pixels for each zoom level.
      const pixels=1/(78271.516964*Math.cos(anchor[1]*rad));
      const metric=value=>{
        const exp=['interpolate',['exponential',2],['zoom']];
        for(const z of [13,23])exp.push(z,['*',value,2**z*pixels]);
        return exp;
      };
      const opacity=(far,near)=>['interpolate',['linear'],['zoom'],14,far,16.6,near*.85,18,near];
      addSource('district-greenland',parks);addSource('district-centerlines',this.paths);
      const marks=this.crossingMarks(crossings);addSource('district-crossings',marks);
      this.crossingCount=marks.length;
      add({id:'district-park-surface',type:'fill',source:'district-greenland',minzoom:14,paint:{
        'fill-color':['match',['get','cls'],['water','pond','basin'],'#75978e','pitch','#8a9d76','#899b70'],
        'fill-opacity':opacity(.06,.45)}});
      const layout={'line-join':'round','line-cap':'round','line-sort-key':['get','rank']};
      const line=(id,paint,filter)=>add({id,type:'line',source:'district-centerlines',minzoom:14,layout,paint,...(filter?{filter}:{})});
      line('district-sidewalks',{'line-color':'#c7c1ae','line-width':metric(['+',['get','width'],['*',2,['get','sidewalk']]]),
        'line-opacity':opacity(.08,.94)},['>',['get','sidewalk'],0]);
      line('district-asphalt',{'line-color':['case',['get','path'],'#b3a992','#555b5b'],'line-width':metric(['get','width']),
        'line-opacity':opacity(.15,.93)});
      line('district-centre-paint',{'line-color':'#ddad48','line-width':metric(.16),'line-opacity':opacity(.05,.86)},
        ['all',['>=',['get','rank'],4],['==',['get','oneway'],0],['>=',['get','width'],8]]);
      // White separators in multi-lane roads follow their mapped centerlines.
      for(const side of [-1,1])line('district-lanes-'+(side<0?'left':'right'),{
        'line-color':'#dedbd2','line-width':metric(.14),'line-offset':metric(['*',side*.235,['get','width']]),
        'line-dasharray':[20,28],'line-opacity':opacity(.03,.84)},['all',['>=',['get','rank'],4],['>=',['get','width'],13]]);
      add({id:'district-crossing-paint',type:'line',source:'district-crossings',minzoom:15,
        layout:{'line-cap':'butt'},paint:{'line-color':'#e4e0d2','line-width':metric(.43),'line-opacity':opacity(.08,.93)}});
    }
    heightAt(x,y,fallback){
      const g=this.terrain;
      if(g){
        const u=clamp((x-g.west)/g.step,0,g.cols-1),v=clamp((y-g.south)/g.step,0,g.rows-1);
        const i=Math.min(Math.floor(u),g.cols-2),j=Math.min(Math.floor(v),g.rows-2),k=j*g.cols+i;
        return lerp(lerp(g.heights[k],g.heights[k+1],u-i),lerp(g.heights[k+g.cols],g.heights[k+g.cols+1],u-i),v-j)*g.scale;
      }
      return Number.isFinite(fallback)?fallback:80.83;
    }
    buildPavement(){
      const T=this.T,groups=new Map(),colors=new Map(),canvas=document.createElement('canvas');
      canvas.width=canvas.height=96;
      const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(96,96);
      for(let i=0;i<96*96;i++){
        const v=213+Math.round(rand(i)*38);pixels.data.set([v,v,v,255],4*i);
      }
      ctx.putImageData(pixels,0,0);
      this.pavementTex=new T.CanvasTexture(canvas);this.pavementTex.colorSpace=T.SRGBColorSpace;
      this.pavementTex.wrapS=this.pavementTex.wrapT=T.RepeatWrapping;
      this.pavementTex.anisotropy=Math.min(4,this.native.renderer.capabilities.getMaxAnisotropy());
      const mat=new T.MeshBasicMaterial({map:this.pavementTex,vertexColors:true,side:T.DoubleSide});
      this.materials.add(mat);
      const tileSize=144,quad=(cx,cy,dx,dy,length,left,right,lift,hex)=>{
        if(right<=left||length<=0)return;
        const tx=Math.floor(cx/tileSize),ty=Math.floor(cy/tileSize),key=tx+','+ty;
        let g=groups.get(key);
        if(!g){g={x:(tx+.5)*tileSize,y:(ty+.5)*tileSize,pos:[],col:[],uv:[],ix:[]};groups.set(key,g);}
        const tint=colors.get(hex)||new T.Color(hex);colors.set(hex,tint);
        const k=g.pos.length/3;
        for(const [t,s] of [[-.5,left],[-.5,right],[.5,right],[.5,left]]){
          const x=cx+t*length*dx+s*dy,y=cy+t*length*dy-s*dx;
          g.pos.push(x,y,this.heightAt(x,y,0)+lift);g.col.push(tint.r,tint.g,tint.b);g.uv.push(x*.48,y*.48);
        }
        g.ix.push(k,k+1,k+2,k,k+2,k+3);
      };
      for(const line of this.roads){
        const p=line.p,hw=p.width/2;
        for(const e of line.edges){
          const count=Math.ceil(e.len/5),span=e.len/count;
          for(let i=0;i<count;i++){
            const mid=(i+.5)*span,x=e.a[0]+e.dx*mid,y=e.a[1]+e.dy*mid;
            quad(x,y,e.dx,e.dy,span+.13,-hw-.03,hw+.03,.15,p.path?'#b6aa94':'#4a4c4a');
            if(p.path)continue;
            for(const side of [-1,1]){
              if(!p.sidewalk)break;
              const shoulder=side*(hw+p.sidewalk*.50),sx=x+e.dy*shoulder,sy=y-e.dx*shoulder;
              if(this.blocked(sx,sy,p.id,false))continue;
              const near=side*hw,far=side*(hw+p.sidewalk),curb=near+side*.23;
              quad(x,y,e.dx,e.dy,span+.045,Math.min(near,far),Math.max(near,far),.26,'#c9c1ad');
              quad(x,y,e.dx,e.dy,span+.06,Math.min(near,curb),Math.max(near,curb),.274,'#e0d8c6');
              quad(x,y,e.dx,e.dy,.039,Math.min(curb,far),Math.max(curb,far),.278,'#a39e8d');
            }
            if(p.rank>=4&&p.width>=8&&!p.oneway)quad(x,y,e.dx,e.dy,span+.025,-.088,.088,.188,'#dab454');
            if(p.rank>=4&&p.width>=13&&Math.floor((e.s+mid)/6)%2===0){
              for(const side of [-1,1]){
                const lane=side*p.width*.245;
                quad(x,y,e.dx,e.dy,span*.70,lane-.075,lane+.075,.19,'#e7e6da');
              }
            }
          }
        }
      }
      for(const b of this.stripes)quad(b.x,b.y,b.dx,b.dy,2.7,-.215,.215,.208,'#ebe9de');
      for(const h of this.approaches){
        quad(h.stopX,h.stopY,h.dx,h.dy,.22,.06,h.width*.46,.205,'#eee9db');
      }
      this.surfaceChunks=[];
      for(const g of groups.values()){
        const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(g.pos,3));
        geo.setAttribute('color',new T.Float32BufferAttribute(g.col,3));geo.setAttribute('uv',new T.Float32BufferAttribute(g.uv,2));geo.setIndex(g.ix);
        geo.computeBoundingSphere();this.geometries.add(geo);
        const mesh=new T.Mesh(geo,mat);mesh.name='district-asphalt-sidewalk-and-markings';mesh.visible=false;
        this.root.add(mesh);this.surfaceChunks.push({x:g.x,y:g.y,mesh});
      }
      this.buildLawns();
    }
    buildLawns(){
      const T=this.T,mat=new T.MeshBasicMaterial({color:'#8b9e68',map:this.pavementTex,transparent:true,opacity:.52,depthWrite:false,side:T.DoubleSide});
      this.materials.add(mat);
      const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
      const ds=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2;
      for(const park of this.parks){
        const rings=(park.rings||[]).filter(r=>r.length>=3).map(r=>atNode(r[0])===atNode(r.at(-1))?r.slice(0,-1):r);
        if(!rings.length)continue;
        const flat=rings.flat(),v=rings.map(r=>r.map(a=>new T.Vector2(a[0],a[1])));
        const faces=T.ShapeUtils.triangulateShape(v[0],v.slice(1)),pos=[],uv=[];
        const subdivide=(a,b,c)=>{
          const ab=ds(a,b),bc=ds(b,c),ca=ds(c,a);
          if(Math.max(ab,bc,ca)>18**2){
            if(ab>=bc&&ab>=ca){const m=mid(a,b);subdivide(a,m,c);subdivide(m,b,c);}
            else if(bc>=ca){const m=mid(b,c);subdivide(b,m,a);subdivide(m,c,a);}
            else {const m=mid(c,a);subdivide(c,m,b);subdivide(m,a,b);}
            return;
          }
          if([a,b,c].some(p=>inSample(p[0],p[1],1)))return;
          for(const p of [a,b,c]){pos.push(p[0],p[1],this.heightAt(p[0],p[1],0)+.079);uv.push(p[0]*.30,p[1]*.30);}
        };
        for(const [i,j,k] of faces)subdivide(flat[i],flat[j],flat[k]);
        if(!pos.length)continue;
        const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
        geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.computeBoundingSphere();this.geometries.add(geo);
        const mesh=new T.Mesh(geo,mat);mesh.name='district-real-park-surface';mesh.renderOrder=-3;mesh.visible=false;this.root.add(mesh);
        const {x,y}=geo.boundingSphere.center;
        this.surfaceChunks.push({x,y,extra:geo.boundingSphere.radius,mesh});
      }
    }
    batch(name,geometry,material,capacity){
      this.geometries.add(geometry);this.materials.add(material);
      const mesh=new this.T.InstancedMesh(geometry,material,capacity);
      mesh.name='district-'+name;mesh.count=0;mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(this.T.DynamicDrawUsage);this.root.add(mesh);this.batches[name]=mesh;return mesh;
    }
    addInstance(mesh,x,y,z,angle,sx=1,sy=1,sz=1,color,tilt=0){
      if(!mesh||mesh.count>=mesh.instanceMatrix.count)return;
      const p=this.pose;p.position.set(x,y,z);p.rotation.set(0,tilt,angle,'ZYX');p.scale.set(sx,sy,sz);p.updateMatrix();
      mesh.setMatrixAt(mesh.count,p.matrix);
      if(color)mesh.setColorAt(mesh.count,color);
      mesh.count++;
    }
    createFurniture(){
      const T=this.T,mat=(c,rough=.9)=>new T.MeshStandardMaterial({color:c,roughness:rough});
      const vertical=(g)=>g.rotateX(Math.PI/2);
      this.treeShades=['#567d47','#6c864d','#557343','#6c8956','#789157'].map(c=>new T.Color(c));
      this.carColors=['#e2ded2','#c9ced0','#727e82','#9daeb0','#c1ac91','#525e69','#c9b2ae'].map(c=>new T.Color(c));
      this.walkColors=['#fbf2dc','#c8d9e2','#e3cbb0','#e7d3c6'].map(c=>new T.Color(c));
      this.batch('trunks',vertical(new T.CylinderGeometry(.18,.29,1,7)),mat('#685b4f'),220);
      const crown=new T.IcosahedronGeometry(1,1),pos=crown.attributes.position;
      for(let i=0;i<pos.count;i++){
        const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
        const r=1+.13*Math.sin(5*x+2*y)*Math.cos(5*z-3*y);
        pos.setXYZ(i,x*r,y*r,z*(r*.8)+.06*Math.sin(6*y));
      }
      crown.computeVertexNormals();this.batch('canopies',crown,mat('#ffffff'),220);
      this.batch('posts',vertical(new T.CylinderGeometry(.075,.135,1,7)),mat('#657069',.65),120);
      this.batch('arms',new T.BoxGeometry(1,1,1),mat('#657069',.65),120);
      this.batch('lanterns',new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial({color:'#e5dcc2',toneMapped:false}),120);
      // Warm amber streetlamp pools & moving vehicle headlights / taillights / cones (shared day-night timeline)
      const pc=document.createElement('canvas');pc.width=pc.height=64;
      const pctx=pc.getContext('2d');
      const pg=pctx.createRadialGradient(32,32,2,32,32,31);
      pg.addColorStop(0,'rgba(255,214,142,0.58)');pg.addColorStop(0.5,'rgba(255,192,102,0.28)');pg.addColorStop(1,'rgba(245,170,80,0)');
      pctx.fillStyle=pg;pctx.fillRect(0,0,64,64);
      this.lampPoolTex=new T.CanvasTexture(pc);
      const poolMat=new T.MeshBasicMaterial({map:this.lampPoolTex,transparent:true,opacity:0,depthWrite:false,blending:T.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-3});
      const poolMesh=this.batch('lamp-pools',new T.PlaneGeometry(1,1),poolMat,120);
      poolMesh.renderOrder=2;poolMesh.visible=false;
      const dotGeo=new T.BoxGeometry(.22,.34,.18);
      const hlMesh=this.batch('car-headlights',dotGeo,new T.MeshBasicMaterial({color:'#fff4d4',transparent:true,opacity:0,depthWrite:false,toneMapped:false}),140);
      const tlMesh=this.batch('car-taillights',dotGeo.clone(),new T.MeshBasicMaterial({color:'#ff3428',transparent:true,opacity:0,depthWrite:false,toneMapped:false}),140);
      hlMesh.renderOrder=3;tlMesh.renderOrder=3;hlMesh.visible=false;tlMesh.visible=false;
      const bc=document.createElement('canvas');bc.width=bc.height=64;
      const bctx=bc.getContext('2d');
      const bg=bctx.createRadialGradient(8,32,2,34,32,32);
      bg.addColorStop(0,'rgba(255,244,210,0.52)');bg.addColorStop(0.55,'rgba(255,232,175,0.20)');bg.addColorStop(1,'rgba(255,220,150,0)');
      bctx.fillStyle=bg;bctx.beginPath();bctx.moveTo(4,24);bctx.lineTo(62,6);bctx.lineTo(62,58);bctx.lineTo(4,40);bctx.closePath();bctx.fill();
      this.beamTex=new T.CanvasTexture(bc);
      const beamGeo=new T.PlaneGeometry(1,1);beamGeo.translate(.5,0,0);
      const bmMesh=this.batch('car-beams',beamGeo,new T.MeshBasicMaterial({map:this.beamTex,transparent:true,opacity:0,depthWrite:false,blending:T.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-3}),70);
      bmMesh.renderOrder=2;bmMesh.visible=false;
      this.lanternDayColor=new T.Color('#d8d4c4');this.lanternNightColor=new T.Color('#ffe09e');
      this.lightingState={nightFactor:0,lampGlow:0,carLights:0};
      this.batch('signal-posts',vertical(new T.CylinderGeometry(.075,.12,1,7)),mat('#68736b',.66),60);
      this.batch('signal-arms',new T.BoxGeometry(1,1,1),mat('#626b64',.66),60);
      this.batch('signal-housings',new T.BoxGeometry(1,1,1),mat('#323c3a',.68),60);
      this.batch('signal-lenses',new T.CircleGeometry(.166,14).rotateX(Math.PI/2),new T.MeshBasicMaterial({color:0xffffff,toneMapped:false}),180);
      this.lensDark=['#472522','#483a1d','#1e3932'].map(c=>new T.Color(c));
      this.lensLit=['#ff4a37','#ffbe2e','#43ff9b'].map(c=>new T.Color(c));
      const c=document.createElement('canvas');c.width=c.height=96;
      const ctx=c.getContext('2d');
      for(let i=0;i<68;i++){
        const a=rand(i*4)*Math.PI*2,rr=Math.sqrt(rand(i*4+1))*31;
        const x=48+Math.cos(a)*rr,y=48+Math.sin(a)*rr*.82,r=6+rand(i*4+2)*13;
        const grad=ctx.createRadialGradient(x,y,0,x,y,r);grad.addColorStop(0,'rgba(25,34,25,.27)');grad.addColorStop(1,'rgba(25,34,25,0)');
        ctx.fillStyle=grad;ctx.fillRect(x-r,y-r,2*r,2*r);
      }
      this.shadowTex=new T.CanvasTexture(c);
      const shade=new T.MeshBasicMaterial({map:this.shadowTex,transparent:true,opacity:.43,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3});
      this.batch('canopy-shadows',new T.PlaneGeometry(1,1),shade,220).renderOrder=-2;
    }
    borrowActors(object){
      if(!object)return;
      const own=(key,label,limit)=>{
        const n=object.getObjectByName(label);
        if(!n?.geometry||Array.isArray(n.material))return;
        this.batch(key,n.geometry.clone().rotateX(Math.PI/2),n.material.clone(),limit);
      };
      own('cars','Car',66);own('buses','Bus',13);own('walkers','Body_0',65);
      for(let i=0;i<2;i++){own('legs'+i,'Leg0'+i,65);own('arms'+i,'Arm0'+i,65);}
    }
    borrowTree(model){
      const tree=model?.getObjectByName('tree_umbrella_canopy');if(!tree)return;
      tree.updateWorldMatrix(true,true);const inv=tree.matrixWorld.clone().invert();
      this.leafParts=[];
      tree.traverse(n=>{
        if(!n.isMesh||Array.isArray(n.material))return;
        const g=n.geometry.clone().applyMatrix4(inv.clone().multiply(n.matrixWorld)).rotateX(Math.PI/2);
        this.leafParts.push(this.batch('mytree-'+this.leafParts.length,g,n.material.clone(),56));
      });
      this.refresh();
    }
    camera(){
      const p=this.map.getCenter(),x=(p.lng-anchor[0])*eastDegree,y=(p.lat-anchor[1])*metres;
      // E8 injects the camera matrix directly. Updating it from the camera's
      // local transform would replace the map view with the identity matrix.
      const eye=this.cameraPoint??=new this.T.Vector3();
      eye.setFromMatrixPosition(this.native.camera.matrixWorld);
      this.root.worldToLocal(eye);
      return {x,y,z:this.map.getZoom(),mobile:this.map.getCanvas().clientWidth<650,eyeX:eye.x,eyeY:eye.y};
    }
    nearest(items,eye,limit,radius){
      const rr=radius*radius;
      return items.map(p=>({p,d:(p.x-eye.x)**2+(p.y-eye.y)**2})).filter(v=>v.d<rr)
        .sort((a,b)=>a.d-b.d).slice(0,limit);
    }
    clear(keys){for(const k of keys){if(this.batches[k])this.batches[k].count=0;}}
    changed(keys){
      for(const k of keys){
        const m=this.batches[k];if(!m)continue;
        m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;
      }
    }
    drawFurniture(eye){
      const b=this.batches,near=this.leafParts||[];
      for(const t of this.surfaceChunks||[])t.mesh.visible=eye.z>=16.6&&(t.x-eye.x)**2+(t.y-eye.y)**2<((eye.mobile?285:355)+(t.extra||0))**2;
      const keys=['trunks','canopies','posts','arms','lanterns','lamp-pools','canopy-shadows','signal-posts','signal-arms','signal-housings',...near.map(m=>m.name.slice(9))];
      this.clear(keys);
      const radius=eye.z<16?1030:eye.z<18?520:255;
      for(const {p,d} of this.nearest(this.trees,eye,eye.mobile?108:196,radius)){
        // Reserve the immediate lens space at sidewalk height. A full canopy
        // around the camera obscures the street even when its trunk is off-frame.
        if(eye.z>=19.4&&Math.hypot(p.x-eye.eyeX,p.y-eye.eyeY)<4.8)continue;
        const angle=rand(p.seed+2)*2*Math.PI,base=this.heightAt(p.x,p.y,p.z);
        const h=Math.max(2.6,Math.min(4.4+rand(p.seed+1)*2.3,96-base)),canopy=h*(.28+rand(p.seed+5)*.10);
        if(near.length&&eye.z>16.4&&d<95**2&&near[0].count<(eye.mobile?24:48)){
          for(const m of near)this.addInstance(m,p.x,p.y,base+.045,angle,canopy/2.8,canopy/2.8,h/5.8);
        }else{
          this.addInstance(b.trunks,p.x,p.y,base+h*.28,angle,.92,.92,h*.55);
          this.addInstance(b.canopies,p.x,p.y,base+h*.72,angle,canopy*1.13,canopy,h*.35,
            this.treeShades[Math.floor(rand(p.seed)*this.treeShades.length)]);
        }
        if(eye.z>16.2){
          const x=p.x+h*.23,y=p.y+h*.18;
          this.addInstance(b['canopy-shadows'],x,y,this.heightAt(x,y,base)+.295,.38,canopy*3.22,canopy*2.3,1);
        }
      }
      for(const {p} of this.nearest(this.lamps,eye,eye.mobile?52:92,radius)){
        const z=this.heightAt(p.x,p.y,p.z);
        const h=Math.max(3.1,Math.min(7.4+rand(p.seed)*.65,96-z)),cs=Math.cos(p.angle),sn=Math.sin(p.angle);
        const lx=p.x+cs*1.58,ly=p.y+sn*1.58;
        this.addInstance(b.posts,p.x,p.y,z+h/2,p.angle,1,1,h);
        this.addInstance(b.arms,p.x+cs*.77,p.y+sn*.77,z+h-.10,p.angle,1.68,.10,.12);
        this.addInstance(b.lanterns,lx,ly,z+h-.18,p.angle,.85,.34,.13);
        this.addInstance(b['lamp-pools'],lx,ly,this.heightAt(lx,ly,z)+.26,0,10.5,10.5,1);
      }
      this.visibleSignals=this.nearest(this.approaches,eye,eye.mobile?28:52,radius).map(v=>v.p);
      for(const h of this.visibleSignals){
        const z=this.heightAt(h.x,h.y,h.z),angle=Math.atan2(-h.dx,h.dy);
        const dx=-h.dy,dy=h.dx;
        this.addInstance(b['signal-posts'],h.x,h.y,z+2.83,0,1,1,5.66);
        this.addInstance(b['signal-arms'],h.x+dx*h.over*.5,h.y+dy*h.over*.5,z+5.44,angle,h.over,.12,.12);
        this.addInstance(b['signal-housings'],h.x+dx*h.over,h.y+dy*h.over,z+5.20,angle,1.27,.39,.53);
      }
      this.changed(keys);
      this.lastLight=-1;
    }
    drawLenses(){
      const index=Math.floor(this.clock*8);if(index===this.lastLight)return;
      this.lastLight=index;
      const k='signal-lenses',b=this.batches[k];b.count=0;
      for(const h of this.visibleSignals||[]){
        const z=this.heightAt(h.x,h.y,h.z),angle=Math.atan2(h.dy,h.dx)-Math.PI/2;
        const active=this.signalColor(h.sig,h.group);
        for(let i=0;i<3;i++){
          const left=h.over+(1-i)*.39;
          this.addInstance(b,h.x-h.dy*left-h.dx*.22,h.y+h.dx*left-h.dy*.22,z+5.20,angle,1,1,1,
            (i===active?this.lensLit:this.lensDark)[i]);
        }
      }
      this.changed([k]);
    }
    exitFor(seed,e,dir){
      const key=dir>0?'forward':'reverse';
      const cache=e[key]??=new Map(),variant=seed&7;
      if(cache.has(variant))return cache.get(variant);
      const exits=this.network.get(atNode(dir>0?e.b:e.a))||[];
      let best=-Infinity,choice=null;
      for(const o of exits){
        const straight=dir*o.dir*(o.e.dx*e.dx+o.e.dy*e.dy);
        const continuity=e.road.name&&o.e.road.name===e.road.name;
        const score=(o.e===e?-5:0)+straight*2+(continuity ? .5 : 0)+rand(variant^hash(o.e.road.id))*.85;
        if(score>best){best=score;choice=o;}
      }
      cache.set(variant,choice);return choice;
    }
    gapAhead(v){
      let e=v.e,dir=v.dir,s=v.s,dist=0,best=Infinity,red=false;
      const front=v.bus?5.62:2.31;
      for(let i=0;i<12&&dist<26&&dist<best;i++){
        for(const h of e.stops||[]){
          if(h.dir!==dir)continue;
          const projection=dist+dir*(h.s-s);
          if(projection<-.1)continue;
          const gap=projection-front-.55,color=this.signalColor(h.sig,h.group);
          if(gap<-.2||color===2||v.clearing===h)continue;
          if(color===1&&v.velocity>.25&&gap<v.velocity*v.velocity/6+v.velocity*.18){v.clearing=h;continue;}
          if(gap<best){best=Math.max(0,gap);red=true;}
        }
        for(const lead of this.occupied.get(e)||[]){
          const gap=dist+dir*(lead.s-s);
          if(lead.v!==v&&lead.dir===dir&&gap>.12){
            const free=gap-front-(lead.v.bus?5.62:2.31)-1.1;
            if(free<best){best=Math.max(0,free);red=false;}
          }
        }
        dist+=dir>0?e.len-s:s;if(dist>=26)break;
        const next=this.exitFor(v.seed,e,dir);if(!next||next.e===v.e)break;
        e=next.e;dir=next.dir;s=dir>0?0:e.len;
      }
      v.atSignal=red&&best<.1;return best;
    }
    trafficStep(dt){
      this.occupied=new Map();
      for(const v of this.traffic)if(!v.terminal){
        const lane=this.occupied.get(v.e)||[];lane.push({s:v.s,dir:v.dir,v});this.occupied.set(v.e,lane);
      }
      for(const v of this.traffic)if(!v.terminal)this.advanceCar(v,dt);
    }
    advanceCar(v,dt){
      v.velocity??=v.speed;
      const gap=this.gapAhead(v),target=Math.min(v.speed,Math.sqrt(6*gap));
      const velocity=clamp(target,v.velocity-3*dt,v.velocity+1.75*dt);
      let step=(velocity+v.velocity)*.5*dt;
      if(step+.012>=gap){step=gap;v.velocity=0;}else v.velocity=velocity;
      v.s+=step*v.dir;
      let guard=0;
      while((v.s<0||v.s>v.e.len)&&guard++<15){
        const over=v.dir>0?v.s-v.e.len:-v.s,next=this.exitFor(v.seed,v.e,v.dir);
        if(!next){v.s=v.dir>0?v.e.len:0;v.terminal=true;return;}
        if(v.e.stops?.includes(v.clearing))v.clearing=null;
        v.e=next.e;v.dir=next.dir;v.s=v.dir>0?over:v.e.len-over;
      }
    }
    carPose(v){
      const e=v.e,f=clamp(v.s/e.len,0,1),dir=v.dir;
      const lane=e.road.oneway?0:Math.min(3.15,Math.max(1.1,e.road.width*.245))*dir;
      return {x:lerp(e.a[0],e.b[0],f)+e.dy*lane,y:lerp(e.a[1],e.b[1],f)-e.dx*lane,
        z:lerp(e.a[2],e.b[2],f),angle:Math.atan2(dir*e.dy,dir*e.dx),v};
    }
    walkerPose(w){
      const n=w.line.length,pause=1.1;
      const s=(w.s+this.clock*w.speed)%(2*n+2*pause),back=s>=n+pause;
      const at=back?Math.max(0,2*n+pause-s):Math.min(n,s);
      const q=this.sample(w.line,at),p=w.line.p;
      const side=p.path?w.side*p.width*.23:w.side*(p.width/2+p.sidewalk*.54);
      const turn=s<n?0:s<n+pause?Math.PI*(s-n)/pause:s<2*n+pause?Math.PI:Math.PI*(1+(s-2*n-pause)/pause);
      return {x:q.x+q.e.dy*side,y:q.y-q.e.dx*side,z:q.z,angle:Math.atan2(q.e.dy,q.e.dx)+turn,
        stride:(s<=n||back&&s<=2*n+pause)?Math.sin(s*5.7)*.43:0,w};
    }
    triggerBlastReaction(lngLatPoint, startMs = performance.now()){
      if(!Array.isArray(lngLatPoint)||lngLatPoint.length<2)return;
      const bx=(lngLatPoint[0]-anchor[0])*eastDegree;
      const by=(lngLatPoint[1]-anchor[1])*metres;
      this.blast={x:bx,y:by,startMs};
      this.last=0;
      this.map.triggerRepaint();
    }
    clearBlastReaction(){
      this.blast=null;
      this.lastBlastDiag={active:false,reactingVehicles:0,maxVehicleBounce:0};
      this.last=0;
      if(this.readyToDraw&&!this.disposed){
        const eye=this.camera();
        if(eye)this.drawActors(eye);
      }
      this.map.triggerRepaint();
    }
    blastDiagnostics(){return {...this.lastBlastDiag};}
    drawActors(eye){
      const b=this.batches,keys=['cars','buses','car-headlights','car-taillights','car-beams','walkers','legs0','legs1','arms0','arms1'];this.clear(keys);
      const radius=eye.z<16?1000:eye.z<18?500:250;
      const blastSec=this.blast&&!this.reduced?Math.max(0,(performance.now()-this.blast.startMs)/1000):0;
      const blastOn=!!(this.blast&&!this.reduced&&blastSec>0&&blastSec<2.55);
      let reacting=0, maxBounce=0;
      const cars=this.traffic.filter(v=>!v.terminal).map(v=>this.carPose(v)).filter(p=>!occupiedBySample(p.x,p.y));
      for(const {p} of this.nearest(cars,eye,eye.mobile?27:53,radius)){
        const vehicle=p.v.bus?b.buses:b.cars;
        let bounceZ=0, tilt=0, pushX=0, pushY=0;
        if(blastOn){
          const dx=p.x-this.blast.x, dy=p.y-this.blast.y;
          const dist=Math.hypot(dx,dy)||1;
          if(dist<420){
            const delay=clamp(dist/180,0.10,0.68);
            const lt=blastSec-delay;
            if(lt>0&&lt<1.75){
              const u=lt/1.75, falloff=Math.max(0.35,1-dist/420);
              const amp=(p.v.bus?4.2:9.5)*falloff;
              bounceZ=amp*Math.abs(Math.sin(u*Math.PI*1.65))*Math.exp(-u*1.85);
              const push=(p.v.bus?4.0:11.0)*falloff*Math.sin(u*Math.PI)*Math.exp(-u*0.9);
              pushX=(dx/dist)*push; pushY=(dy/dist)*push;
              tilt=Math.sin(u*Math.PI*3.1)*Math.exp(-u*1.9)*(p.v.bus?0.5:1.55)*falloff;
              if(bounceZ>0.02)reacting++;
              if(bounceZ>maxBounce)maxBounce=bounceZ;
            }
          }
        }
        const vx=p.x+pushX, vy=p.y+pushY;
        const z=this.heightAt(p.x,p.y,p.z)+.17+bounceZ;
        this.addInstance(vehicle,vx,vy,z,p.angle,1,1,1,p.v.bus?null:this.carColors[Math.floor(rand(p.v.seed+17)*7)],tilt);
        const halfL=p.v.bus?5.55:2.25, halfW=p.v.bus?.92:.66, hZ=p.v.bus?.86:.64;
        const fx=Math.cos(p.angle),fy=Math.sin(p.angle),rx=-fy,ry=fx;
        for(const side of [-1,1]){
          this.addInstance(b['car-headlights'],p.x+fx*halfL+rx*halfW*side,p.y+fy*halfL+ry*halfW*side,z+hZ,p.angle,1,1,1);
          this.addInstance(b['car-taillights'],p.x-fx*halfL+rx*halfW*side,p.y-fy*halfL+ry*halfW*side,z+hZ,p.angle,1,1,1);
        }
        this.addInstance(b['car-beams'],p.x+fx*(halfL-.1),p.y+fy*(halfL-.1),z-bounceZ+.12,p.angle,p.v.bus?12.5:9.5,halfW*4.2,1);
      }
      this.lastBlastDiag={active:blastOn,reactingVehicles:reacting,maxVehicleBounce:+maxBounce.toFixed(3)};
      const people=this.people.map(v=>this.walkerPose(v)).filter(p=>!occupiedBySample(p.x,p.y));
      for(const {p} of this.nearest(people,eye,eye.mobile?25:50,radius*.82)){
        const z=this.heightAt(p.x,p.y,p.z)+(p.w.line.p.path?.17:.28);
        const tint=this.walkColors[Math.floor(rand(p.w.seed+12)*4)],ang=p.angle;
        this.addInstance(b.walkers,p.x,p.y,z,ang,1,1,1,tint);
        for(const j of [0,1]){
          const side=j?1:-1,lateral=(offset,along)=>[
            p.x+Math.cos(ang)*along-Math.sin(ang)*side*offset,
            p.y+Math.sin(ang)*along+Math.cos(ang)*side*offset];
          const [lx,ly]=lateral(.091,0),[ax,ay]=lateral(.185,-.012);
          this.addInstance(b['legs'+j],lx,ly,z+.89,ang,1,1,1,tint,side*p.stride);
          this.addInstance(b['arms'+j],ax,ay,z+1.345,ang,1,1,1,tint,-side*p.stride*.70);
        }
      }
      this.changed(keys);
    }
    render(){
      if(this.disposed||!this.readyToDraw)return;
      const eye=this.camera(),active=eye.z>=14&&Math.abs(eye.x)<1800&&Math.abs(eye.y)<1800;
      this.root.visible=active;
      if(!active||document.hidden){this.last=0;this.eye=null;return;}
      const now=performance.now();
      const changed=!this.eye||Math.hypot(this.eye.x-eye.x,this.eye.y-eye.y)>16||Math.abs(this.eye.z-eye.z)>.15||this.eye.mobile!==eye.mobile;
      if(changed){this.drawFurniture(eye);this.eye=eye;}
      const blastActive=!!(this.blast&&!this.reduced&&(performance.now()-this.blast.startMs)<2600);
      const animate=!this.reduced&&(eye.z>=14.5||blastActive);
      // Far aerial views need fewer animation frames; during blast, animate smoothly at ~30fps.
      const period=blastActive?30:(eye.z>=17?45:100);
      if(changed||(!this.reduced&&now-(this.last||0)>=period)){
        const dt=animate&&this.last?Math.min((now-this.last)/1000,.3):0;
        this.last=now;this.clock+=dt;
        if(dt)this.trafficStep(dt);
        this.drawActors(eye);this.drawLenses();
      }
      if(animate)this.map.triggerRepaint();
    }
    setReducedMotion(value){if(this.reduced!==!!value){this.reduced=!!value;this.refresh();}}
    setLightingState(state){
      if(this.disposed||!state)return;
      this.lightingState=state;
      const {nightFactor=0,lampGlow=0,carLights=0}=state;
      const shade=this.batches['canopy-shadows'];
      if(shade)shade.material.opacity=Math.max(.04,.43*(1-nightFactor*.85));
      const lanterns=this.batches.lanterns;
      if(lanterns&&this.lanternDayColor)lanterns.material.color.copy(this.lanternDayColor).lerp(this.lanternNightColor,lampGlow);
      const pools=this.batches['lamp-pools'];
      if(pools){pools.material.opacity=lampGlow*.85;pools.visible=lampGlow>.015;}
      const hl=this.batches['car-headlights'],tl=this.batches['car-taillights'],bm=this.batches['car-beams'];
      const carsOn=carLights>.015;
      if(hl){hl.material.opacity=Math.min(1,carLights*1.05);hl.visible=carsOn;}
      if(tl){tl.material.opacity=Math.min(1,carLights*1.05);tl.visible=carsOn;}
      if(bm){bm.material.opacity=carLights*.74;bm.visible=carsOn;}
    }
    setTheme(value){
      this.theme=value;
      this.setLightingState({nightFactor:value==='night'?1:0,lampGlow:value==='night'?1:0,carLights:value==='night'?1:0});
      this.refresh();
    }
    diagnostics(){
      return {routes:this.roads.length,parkPolygons:this.map.getSource('district-greenland')?this.parkCount:0,
        terrainChunks:this.surfaceChunks?.length||0,visibleTerrainChunks:this.surfaceChunks?.filter(t=>t.mesh.visible).length||0,
        signalGroups:this.signals?.length||0,signaledApproaches:this.approaches?.length||0,
        stoppedAtSignal:this.traffic.filter(v=>v.atSignal).length,
        paintedCrossings:this.crossingCount,trees:this.trees.length,lamps:this.lamps.length,vehicles:this.traffic.length,
        walkers:this.people.length,terrain:!!this.terrain,time:this.clock,
        instances:Object.fromEntries(Object.entries(this.batches).map(([k,m])=>[k,m.count]))};
    }
    destroy(){
      if(this.disposed)return;this.disposed=true;
      document.removeEventListener('visibilitychange',this.refresh);this.e8.detachEvent('destroy',this.end);
      this.native.off('preRender',this.frame);this.root.removeFromParent();
      for(const m of Object.values(this.batches))m.dispose();
      for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();this.shadowTex?.dispose();this.pavementTex?.dispose();this.lampPoolTex?.dispose();this.beamTex?.dispose();
      for(const id of this.layers.reverse())if(this.map.getLayer(id))this.map.removeLayer(id);
      for(const id of this.sources.reverse())if(this.map.getSource(id))this.map.removeSource(id);
      this.batches={};
    }
  }
  window.E8DistrictStreets=E8DistrictStreets;
})();
