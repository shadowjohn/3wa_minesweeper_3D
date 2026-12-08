/* Application-owned Three r178 geometry. All dimensions below are local metres
   on the E8 west/south/up frame. Neither canvas nor camera is owned here. */
(() => {
  'use strict';
  const defaultBounds = { west:120.6355, east:120.6497, south:24.1558, north:24.1688 };
  const elevation = 22;
  const openDuration = 390;
  const blastDuration = 1720;
  const stillHitDuration = 780;
  const maxActiveShards = 260;
  const radians = Math.PI/180;
  const glyphSampleMs=200, glyphTurnCos=Math.cos(4*radians);
  const northing = lat => Math.asinh(Math.tan(lat*radians));
  const latitudeAt = y => Math.atan(Math.sinh(y))/radians;
  const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
  const smooth = t => t*t*(3-2*t);

  // Independent FX PRNG (completely decoupled from MineGame mine placement / scoring).
  function hashSeed(seed) {
    let h = 2166136261 >>> 0;
    const s = String(seed);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) || 0x9e3779b9;
  }
  function createFxRng(seed) {
    let a = hashSeed(seed);
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Exact 3-material-group beveled glass shard geometry (matching street/build_glass_shards.py):
  // group 0 = translucent glass face, group 1 = dark emerald cut-wall thickness,
  // group 2 = crisp bright narrow bevel rim highlight.
  const SHARD_PROFILES = [
    { name: 'glass-shard-wedge',     pts: [[-.52,-.34],[.56,-.22],[.28,.36],[-.18,.44]], thick: .145, inset: .89 },
    { name: 'glass-shard-trapezoid', pts: [[-.46,-.28],[.42,-.36],[.50,.18],[-.06,.34],[-.42,.14]], thick: .128, inset: .90 },
    { name: 'glass-shard-sliver',    pts: [[-.62,-.14],[.58,-.09],[.34,.16],[-.38,.19]], thick: .112, inset: .91 }
  ];

  function makeBeveledGlassGeo(T, pts2d, thickness, insetScale = .92) {
    const n = pts2d.length;
    let cx = 0, cy = 0;
    for (const [px, py] of pts2d) { cx += px; cy += py; }
    cx /= n; cy /= n;
    const hz = thickness * .5, zb = hz * .64;
    const shrink = p => [cx + (p[0] - cx) * insetScale, cy + (p[1] - cy) * insetScale];
    const botIn = pts2d.map(p => { const q = shrink(p); return [q[0], q[1], -hz]; });
    const botOut = pts2d.map(p => [p[0], p[1], -zb]);
    const topOut = pts2d.map(p => [p[0], p[1], zb]);
    const topIn = pts2d.map(p => { const q = shrink(p); return [q[0], q[1], hz]; });

    const g0 = [], g1 = [], g2 = [];
    const tri = (arr, a, b, c) => arr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    const quad = (arr, a, b, c, d) => { tri(arr, a, b, c); tri(arr, a, c, d); };

    // Top & bottom translucent faces (fan from centroid)
    const tc = [cx, cy, hz], bc = [cx, cy, -hz];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tri(g0, tc, topIn[i], topIn[j]);
      tri(g0, bc, botIn[j], botIn[i]);
      quad(g1, botOut[i], botOut[j], topOut[j], topOut[i]);
      quad(g2, topOut[i], topOut[j], topIn[j], topIn[i]);
      quad(g2, botIn[i], botIn[j], botOut[j], botOut[i]);
    }
    const total = g0.length + g1.length + g2.length;
    const pos = new Float32Array(total);
    pos.set(g0, 0);
    pos.set(g1, g0.length);
    pos.set(g2, g0.length + g1.length);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.addGroup(0, g0.length / 3, 0);
    geo.addGroup(g0.length / 3, g1.length / 3, 1);
    geo.addGroup((g0.length + g1.length) / 3, g2.length / 3, 2);
    geo.computeVertexNormals();
    return geo;
  }
  const numberColors = ['','#1d5ae0','#167f54','#d43d35','#5e3fa3','#99372a','#148188','#26444a','#5e686d'];
  const segmentDigits = ['','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg'];
  const skew = .05;
  const strokes = {
    a:[-.24,.43,.24,.43], b:[.28,.37,.28,.06], c:[.28,-.06,.28,-.37],
    d:[.24,-.43,-.24,-.43], e:[-.28,-.37,-.28,-.06], f:[-.28,.06,-.28,.37], g:[-.22,0,.22,0]
  };

  function polygon(T,points) {
    const s=new T.Shape(); s.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)s.lineTo(...points[i]);
    s.closePath(); return s;
  }
  function stroke(T,coords,radius) {
    const [x,y,x2,y2]=coords;
    const d=Math.hypot(x2-x,y2-y), dx=(x2-x)/d,dy=(y2-y)/d;
    const u=-dy*radius,v=dx*radius,cap=radius*.82;
    const pts=[[x-dx*cap,y-dy*cap],[x+u,y+v],[x2+u,y2+v],
      [x2+dx*cap,y2+dy*cap],[x2-u,y2-v],[x-u,y-v]];
    return polygon(T,pts.map(([px,py])=>[px+skew*py,py]));
  }
  function glyph(T,value) {
    let shapes;
    if(value==='?') {
      shapes=[[-.21,.29,-.12,.42],[-.11,.42,.12,.42],[.12,.42,.23,.29],
        [.23,.29,.20,.15],[.20,.15,.01,.02],[.01,.02,.01,-.12],
        [.01,-.37,.01,-.405]].map(s=>stroke(T,s,.077));
    } else if(value==='mine') {
      const p=[];
      for(let i=0;i<16;i++){const a=i*Math.PI/8,r=i%2?.20:.42;p.push([Math.cos(a)*r,Math.sin(a)*r]);}
      shapes=[polygon(T,p)];
    } else if(value===1) {
      // Classic bold numeral '1' with crisp top flag and wide architectural base.
      const pts=[
        [-.25,-.45],[.27,-.45],[.27,-.29],[.11,-.29],[.11,.46],[-.04,.46],
        [-.25,.26],[-.15,.15],[-.07,.23],[-.07,-.29],[-.25,-.29]
      ].map(([px,py])=>[px+skew*py,py]);
      shapes=[polygon(T,pts)];
    } else {
      shapes=[...segmentDigits[value]].map(id=>stroke(T,strokes[id],.078));
    }
    return new T.ExtrudeGeometry(shapes,{depth:.082,bevelEnabled:true,bevelThickness:.018,
      bevelSize:.015,bevelSegments:2,curveSegments:2});
  }

  class MineNativeBoard {
    static fitBounds(envelope,rows,cols) {
      const {west,east,south,north}=envelope;
      const lower=northing(south),upper=northing(north);
      const size=Math.min((east-west)*radians/cols,(upper-lower)/rows);
      const cx=(west+east)*.5,cy=(lower+upper)*.5;
      const dx=size*cols/(2*radians),dy=size*rows*.5;
      return {west:cx-dx,east:cx+dx,south:latitudeAt(cy-dy),north:latitudeAt(cy+dy)};
    }
    constructor(e8,{bounds=defaultBounds,groundAltitude=0,fxSeed}={}) {
      this.e8=e8; this.envelope={...bounds}; this.bounds={...bounds}; this.h0=Number.isFinite(groundAltitude)?groundAltitude:0;
      const context=e8.getNativeContext();
      this.map=context.maplibre.map; this.native=context.three;
      const T=this.T=this.native.THREE;
      this.root=new T.Group(); this.root.name='app-mine2-board-H0-plus-22m';
      this.native.root.add(this.root);
      this.center=[(bounds.west+bounds.east)/2,(bounds.north+bounds.south)/2];
      const transform=this.native.SceneTransform;
      this.scale=transform.projectedUnitsPerMeter(this.center[1]);
      this.root.scale.setScalar(this.scale);
      this.point=new T.Vector3(); this.raycaster=new T.Raycaster();
      this.rayLocal=new T.Ray();this.inverse=new T.Matrix4();this.ndc=new T.Vector2();
      this.glyphRight={value:new T.Vector2(-1,0)};
      this.cameraRight=new T.Vector3();
      this.glyphPending=true;this.glyphExact=true;this.glyphSampledAt=-Infinity;
      this.turning=()=>{this.glyphPending=true;};
      this.turned=()=>{this.glyphPending=true;this.glyphExact=true;this.request();};
      this.map.on('rotate',this.turning);
      this.map.on('rotateend',this.turned);
      this.pose=new T.Object3D(); this.flatPlane=new T.Plane(new T.Vector3(0,0,1),0);
      this.xEdges=[];this.yEdges=[];this.cells=[];this.tweens=new Map();
      this.openShards=[];this.shardBatches=[];this.peakShards=0;this.lastSpawnSummary=null;
      const urlFx = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('fxSeed') : null;
      this.setFxSeed(fxSeed ?? urlFx ?? ('fx-' + Date.now() + '-' + Math.floor(Math.random() * 1e6)));
      this.geometries=new Set();this.materials=new Set();this.batches=[];
      this.hover=-1;this.selected=-1;this.visible=true;this.fade=1;this.dirty=false;this.blast=null;
      this.setGroundAltitude(this.h0);
      this.frame=()=>this.update(performance.now());
      this.resume=()=>{if(!document.hidden && (this.blast||this.tweens.size||this.openShards.length))this.request();};
      this.destroyed=()=>this.dispose();
      this.native.on('preRender',this.frame);
      e8.attachEvent('destroy',this.destroyed);
      document.addEventListener('visibilitychange',this.resume);
    }
    setFxSeed(seed) {
      this.fxSeed = String(seed);
      this.fxRng = createFxRng(this.fxSeed);
    }
    setGroundAltitude(h0) {
      if(!Number.isFinite(h0))return;
      this.h0=h0;
      const pos=this.native.SceneTransform.lngLatToVector3([...this.center,this.h0+elevation]);
      this.root.position.copy(pos);
      this.root.updateWorldMatrix(true,false);this.request();
    }
    request(){if(!this.disposed)this.map.triggerRepaint();}
    material(type,values) {
      const mat=new this.T[type](values);
      mat.userData.boardStyle={opacity:mat.opacity,transparent:mat.transparent,depthWrite:mat.depthWrite};
      this.materials.add(mat);this.fadeMaterial(mat);return mat;
    }
    fadeMaterial(mat){
      const style=mat.userData.boardStyle;
      const transparent=style.transparent||this.fade<.999;
      if(transparent!==mat.transparent){mat.transparent=transparent;mat.needsUpdate=true;}
      mat.depthWrite=style.depthWrite&&this.fade>=.999;
      mat.opacity=style.opacity*this.fade;
      if(mat.uniforms?.boardFade)mat.uniforms.boardFade.value=this.fade;
    }
    setNightFactor(value){
      const n=clamp(Number(value)||0,0,1);
      if(Math.abs(n-(this.nightFactor||0))<.015)return;
      this.nightFactor=n;
      // Gently boost grid seam, rim and numeral contrast at night so cells, roads and numbers stay crisp.
      if(this.seams?.material){
        this.seams.material.userData.boardStyle.opacity=.63+.22*n;
        this.fadeMaterial(this.seams.material);
      }
      if(this.frameRim?.material){
        this.frameRim.material.userData.boardStyle.opacity=.91+.08*n;
        this.fadeMaterial(this.frameRim.material);
      }
      if(this.floorBatch?.material){
        this.floorBatch.material.userData.boardStyle.opacity=.15+.06*n;
        this.fadeMaterial(this.floorBatch.material);
      }
      this.request();
    }
    setFade(value){
      if(!Number.isFinite(value))return;
      const factor=clamp(value,0,1);
      if(factor===this.fade || (factor!==1 && factor!==0 && Math.abs(factor-this.fade)<.003))return;
      this.fade=factor;
      for(const material of this.materials)this.fadeMaterial(material);
      this.request();
    }
    geometry(g){this.geometries.add(g);return g;}
    orientGlyph(shader) {
      // Each body and outline shares one board-local screen-right vector.
      // Rotate after applying its XY scale, keeping its instance centre fixed.
      shader.uniforms.mineGlyphRight=this.glyphRight;
      shader.vertexShader='uniform vec2 mineGlyphRight;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec2 glyphScale=vec2(instanceMatrix[0][0],instanceMatrix[1][1]);
        mat2 glyphYaw=mat2(mineGlyphRight,vec2(-mineGlyphRight.y,mineGlyphRight.x));
        transformed.xy=(glyphYaw*(transformed.xy*glyphScale))/glyphScale;
      `);
    }
    updateGlyphYaw(now) {
      if(!this.glyphPending || (!this.glyphExact && now-this.glyphSampledAt<glyphSampleMs))return;
      const exact=this.glyphExact;
      this.glyphPending=false;this.glyphExact=false;this.glyphSampledAt=now;
      this.root.updateWorldMatrix(true,false);
      this.inverse.copy(this.root.matrixWorld).invert();
      this.cameraRight.setFromMatrixColumn(this.native.camera.matrixWorld,0).transformDirection(this.inverse);
      const {x,y}=this.cameraRight, length=Math.hypot(x,y);
      if(length<1e-8)return;
      const right=this.glyphRight.value,dx=x/length,dy=y/length;
      if(!exact && right.x*dx+right.y*dy>glyphTurnCos)return;
      if(Math.abs(right.x-dx)+Math.abs(right.y-dy)>1e-12)right.set(dx,dy);
    }
    batch(name,geometry,material,capacity,order=0){
      const mesh=new this.T.InstancedMesh(geometry,material,Math.max(1,capacity));
      mesh.name=name;mesh.count=0;mesh.frustumCulled=false;mesh.renderOrder=order;
      mesh.instanceMatrix.setUsage(this.T.DynamicDrawUsage);
      this.batches.push(mesh); this.root.add(mesh); return mesh;
    }
    place(mesh,x,y,z,sx=1,sy=1,sz=1,rz=0,rx=0,ry=0) {
      const p=this.pose;p.position.set(x,y,z);p.rotation.set(rx,ry,rz,'XYZ');
      p.scale.set(sx,sy,sz);p.updateMatrix();mesh.setMatrixAt(mesh.count++,p.matrix);
    }
    clearShards(){
      this.openShards.length=0;
      for(const b of this.shardBatches){
        b.count=0;
        b.instanceMatrix.needsUpdate=true;
      }
    }
    clearResources(){
      this.root.clear();
      for(const mesh of this.batches)mesh.dispose();
      for(const g of this.geometries)g.dispose();
      for(const m of this.materials)m.dispose();
      this.batches.length=0;this.shardBatches.length=0;this.geometries.clear();this.materials.clear();
      this.stopBlast();this.tweens.clear();this.openShards.length=0;this.peakShards=0;
    }
    build(board) {
      this.clearResources();
      this.rows=board.rows;this.cols=board.cols;
      const T=this.T,n=board.cells.length;
      const b=this.bounds=MineNativeBoard.fitBounds(this.envelope,this.rows,this.cols);
      const top=northing(b.north),bottom=northing(b.south);
      const transform=this.native.SceneTransform;
      const pos0=transform.lngLatToVector3([...this.center,this.h0+elevation]);
      this.xEdges=Array.from({length:this.cols+1},(_,i)=>
        (transform.lngLatToVector3([b.west+(b.east-b.west)*i/this.cols,this.center[1],0]).x-pos0.x)/this.scale);
      this.yEdges=Array.from({length:this.rows+1},(_,i)=>
        (transform.lngLatToVector3([this.center[0],latitudeAt(top+(bottom-top)*i/this.rows),0]).y-pos0.y)/this.scale);
      this.w=this.xEdges[0]-this.xEdges[this.cols];this.h=this.yEdges[this.rows]-this.yEdges[0];
      this.cellW=this.w/this.cols;this.cellH=this.h/this.rows;
      this.unit=Math.min(this.cellW,this.cellH);
      this.thick=clamp(this.unit*.032,1.35,4.35);
      this.floor=-this.thick-1.3;
      this.cells=board.cells.map((_,i)=>{
        const x=i%this.cols,y=Math.floor(i/this.cols);
        return {x:(this.xEdges[x]+this.xEdges[x+1])/2,y:(this.yEdges[y]+this.yEdges[y+1])/2};
      });
      const basic=v=>this.material('MeshBasicMaterial',v);
      const glassFace=['#3d9c8e','#358d82','#52aa9c','#439a8c'];
      const leafCut=basic({color:'#12544f',transparent:true,opacity:.86,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
      const leafRim=basic({color:'#dffef6',transparent:true,opacity:.84,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
      const inner=.972, halfW=this.cellW*.5*inner,halfH=this.cellH*.5*inner;
      const corners=[[halfW,-halfH],[-halfW,-halfH],[-halfW,halfH],[halfW,halfH]];
      this.leaves=corners.map((corner,i)=>{
        const next=corners[(i+1)%4];
        const c=[(corner[0]+next[0])*.5,(corner[1]+next[1])*.5];
        const center=[c[0]*.04,c[1]*.04];
        const a=[corner[0]*.974+next[0]*.026,corner[1]*.974+next[1]*.026];
        const d=[next[0]*.974+corner[0]*.026,next[1]*.974+corner[1]*.026];
        const geo=this.geometry(makeBeveledGlassGeo(T,[center,a,d],this.thick*1.08,.955));
        const cap=basic({color:glassFace[i],transparent:true,opacity:.28,depthWrite:false,
          side:T.DoubleSide,forceSinglePass:true});
        return {mesh:this.batch('glass-leaf-'+i,geo,[cap,leafCut,leafRim],n,5),c,dir:[Math.sign(c[0]),Math.sign(c[1])]};
      });
      // 3 reusable tempered-glass shard archetypes with dark fracture wall & specular bevel rim
      const shardFace=basic({color:'#43aca0',transparent:true,opacity:.36,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
      const shardCut=basic({color:'#0c4441',transparent:true,opacity:.94,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
      const shardRim=basic({color:'#ebfffa',transparent:true,opacity:.96,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
      this.shardBatches=SHARD_PROFILES.map(spec=>{
        const geo=this.geometry(makeBeveledGlassGeo(T,spec.pts,spec.thick,spec.inset));
        return this.batch(spec.name,geo,[shardFace,shardCut,shardRim],maxActiveShards,7);
      });
      const cube=this.geometry(new T.BoxGeometry(1,1,1));
      const metal=basic({color:'#657b79'});
      const rails=basic({color:'#9baea4',transparent:true,opacity:.77,depthWrite:false});
      this.rails=this.batch('neutral-bearing-rails',cube,rails,this.rows+this.cols+6,2);
      this.seams=this.batch('glass-rim-grid',cube,
        basic({color:'#9ee3ce',transparent:true,opacity:.63,depthWrite:false}),this.rows+this.cols+2,6);
      this.frameRim=this.batch('glass-board-silhouette',cube,
        basic({color:'#67ffda',transparent:true,opacity:.91,depthWrite:false}),4,6);
      this.piers=this.batch('posts-to-H0',cube,metal,24);
      this.latches=this.batch('corner-mounts',cube,basic({color:'#cccfb5'}),(this.rows+1)*(this.cols+1),2);
      this.floorBatch=this.batch('exposed-cell-floor',cube,basic({color:'#bcd9c5',transparent:true,opacity:.15,depthWrite:false}),n,2);
      this.outline=this.batch('selected-cell-four-rails',cube,basic({color:'#ffe293'}),8,6);
      this.labels={};
      for(const value of [1,2,3,4,5,6,7,8,'?','mine']){
        const geo=this.geometry(glyph(T,value)), tint=value==='?'?'#b17322':value==='mine'?'#bd5030':numberColors[value];
        const face=basic({color:tint}),side=basic({color:new T.Color(tint).multiplyScalar(.62)});
        const border=basic({color:'#fff3d5'});
        if(typeof value==='number'){
          for(const mat of [face,side,border])mat.onBeforeCompile=shader=>this.orientGlyph(shader);
        }
        this.labels[value]={
          body:this.batch('extruded-glyph-'+value,geo,[face,side],n,3),
          border:this.batch('glyph-outline-'+value,geo,border,n,2)
        };
      }
      this.flagPole=this.batch('flag-poles',cube,basic({color:'#f2e6c4'}),n,5);
      const flagGeo=this.geometry(new T.ExtrudeGeometry(polygon(T,[[0,0],[.68,-.20],[0,-.42]]),
        {depth:.045,bevelEnabled:false}));
      this.pennants=this.batch('flag-pennants',flagGeo,basic({color:'#f05136',side:T.DoubleSide}),n,5);
      this.borders();
      this.makeImpact();
      this.dynamic=[...this.leaves.map(l=>l.mesh),this.floorBatch,this.outline,
        ...Object.values(this.labels).flatMap(v=>[v.body,v.border]),this.flagPole,this.pennants];
      this.dirty=true;
    }
    borders() {
      const z=this.floor+.1;
      const x0=this.xEdges[this.cols],x1=this.xEdges[0],y0=this.yEdges[0],y1=this.yEdges[this.rows];
      const width=clamp(this.unit*.0105,.48,1.9),s=width*1.65;
      for(const x of this.xEdges)this.place(this.rails,x,(y0+y1)/2,z,width,this.h,.62);
      for(const y of this.yEdges)this.place(this.rails,(x0+x1)/2,y,z,this.w,width,.62);
      // The floor rails support opened cells. A thin rim above them reads as a
      // square grid at skyline distance, while the four split caps stay visible near it.
      const rim=clamp(this.unit*.0052,.25,.88),rimZ=.28;
      for(const x of this.xEdges)this.place(this.seams,x,(y0+y1)/2,rimZ,rim,this.h,.28);
      for(const y of this.yEdges)this.place(this.seams,(x0+x1)/2,y,rimZ,this.w,rim,.28);
      for(const x of [x0,x1])this.place(this.frameRim,x,(y0+y1)/2,rimZ+.17,width*1.38,this.h,.35);
      for(const y of [y0,y1])this.place(this.frameRim,(x0+x1)/2,y,rimZ+.17,this.w,width*1.38,.35);
      for(const x of this.xEdges)for(const y of this.yEdges)this.place(this.latches,x,y,-this.thick*.76,s,s,.40);
      const xs=[x0,(x0+x1)/2,x1],ys=[y0,(y0+y1)/2,y1];
      const shaftHeight=elevation+this.floor;
      for(const x of xs)for(const y of ys) {
        if(x===xs[1] && y===ys[1])continue;
        this.place(this.piers,x,y,-elevation+shaftHeight*.5,width*1.65,width*1.65,shaftHeight);
        this.place(this.piers,x,y,-elevation+.35,width*4,width*4,.7);
      }
      for(const m of [this.rails,this.seams,this.frameRim,this.piers,this.latches])m.instanceMatrix.needsUpdate=true;
    }
    makeImpact() {
      const T=this.T;
      const material=this.material('ShaderMaterial',{
        uniforms:{impact:{value:new T.Vector2()},age:{value:0},reach:{value:1},boardFade:{value:this.fade},
          still:{value:false},cellSize:{value:new T.Vector2(this.cellW,this.cellH)},
          size:{value:new T.Vector2(this.w,this.h)}},
        vertexShader:'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:`varying vec2 p;uniform vec2 impact;uniform float age,reach,boardFade;uniform vec2 size,cellSize;uniform bool still;
          void main(){
            float edge=min(size.x*.5-abs(p.x),size.y*.5-abs(p.y));
            if(still){
              vec2 local=abs((p-impact)/cellSize);
              float box=max(local.x,local.y);
              float frame=1.-smoothstep(.026,.080,abs(box-.445));
              float fill=1.-smoothstep(.45,.52,box);
              float perimeter=1.-smoothstep(.025,.070,edge/min(cellSize.x,cellSize.y));
              float alpha=max(fill*.45+frame*.53,perimeter*.65);
              gl_FragColor=vec4(mix(vec3(1.,.23,.032),vec3(1.,.79,.31),frame),alpha*boardFade);
            }else{
            float d=length(p-impact)/reach;
            float front=1.-pow(1.-age,2.);
            float w=.017+age*.008;
            float primary=exp(-abs(d-front)*1./w);
            float echo=exp(-abs(d-front*.70)*1.3/w);
            float core=exp(-d*(11.+age*27.))*(1.-smoothstep(.03,.54,age));
            float haze=exp(-d*4.4)*max(0.,1.-age*1.35);
            float opacity=(primary*.94+echo*.56+core*.96+haze*.40)*(1.-smoothstep(.57,1.,age))*smoothstep(0.,1.,edge);
            gl_FragColor=vec4(mix(vec3(1.,.38,.084),vec3(1.,.92,.56),clamp(primary+core,0.,1.)),clamp(opacity,0.,.97)*boardFade);
            }
            #include <colorspace_fragment>
          }`,
        side:T.DoubleSide,transparent:true,depthWrite:false
      });
      this.wave=new T.Mesh(this.geometry(new T.PlaneGeometry(this.w,this.h)),material);
      this.wave.name='board-clipped-warm-wave';
      this.wave.position.set((this.xEdges[0]+this.xEdges[this.cols])/2,
        (this.yEdges[0]+this.yEdges[this.rows])/2,.75);
      this.wave.visible=false;
      this.wave.renderOrder=9;this.root.add(this.wave);
      const shard=this.geometry(new T.ExtrudeGeometry(polygon(T,[[-.5,-.19],[.59,-.12],[-.16,.40]]),
        {depth:.085,bevelEnabled:false}));
      this.shards=this.batch('board-confined-glass-fragments',shard,
        this.material('MeshBasicMaterial',{color:'#ffd799',transparent:true,opacity:.88,depthWrite:false,side:T.DoubleSide}),28,10);
      const smokeGeo=this.geometry(new T.IcosahedronGeometry(1,0));
      this.smoke=this.batch('board-only-amber-vapour',smokeGeo,
        this.material('MeshBasicMaterial',{color:'#caad87',transparent:true,opacity:.13,depthWrite:false}),7,8);
    }
    setBoard(board,event={}) {
      if(!board || this.disposed)return;
      const rebuild=!this.board || this.rows!==board.rows||this.cols!==board.cols;
      const reset=this.board!==board;
      if(rebuild)this.build(board);
      if(reset){this.tweens.clear();this.clearShards();this.stopBlast();this.hover=-1;this.selected=-1;this.peakShards=0;}
      this.board=board;
      this.setReducedMotion(event.reducedMotion ?? this.reduced ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      const newly=event.revealed||[], t=performance.now();
      if(!this.reduced && newly.length){
        const origin=newly[0],r=Math.floor(origin/this.cols),c=origin%this.cols;
        const wave=[];
        for(const i of newly){
          const distance=Math.max(Math.abs(i%this.cols-c),Math.abs(Math.floor(i/this.cols)-r));
          const delay=Math.min(335,distance*49);
          this.tweens.set(i,t+delay);
          wave.push({index:i,delay});
        }
        this.spawnOpenShards(wave,t);
      }
      if(Number.isInteger(event.hit) && this.cells[event.hit])this.startBlast(event.hit);
      this.dirty=true;this.request();
    }
    spawnOpenShards(wave, now) {
      const totalCells = wave.length;
      const perCell = totalCells === 1 ? 11 : (totalCells <= 5 ? 7 : (totalCells <= 16 ? 4 : 2));
      const rng = this.fxRng;
      const unit = this.unit;
      let spawned = 0, angleSin = 0, angleCos = 0, minSize = Infinity, maxSize = 0;
      const archCounts = [0, 0, 0];
      const settleTimes = [];

      for (const { index, delay } of wave) {
        const c = this.cells[index];
        if (!c) continue;
        // Per-cell angular twist and slight energy variation keep consecutive opens distinct
        const cellTwist = rng() * Math.PI * 2;
        const cellEnergy = 0.88 + rng() * 0.28;
        const nShards = perCell + (totalCells === 1 ? Math.floor(rng() * 3) - 1 : 0);
        for (let k = 0; k < nShards; k++) {
          if (this.openShards.length >= maxActiveShards) this.openShards.shift();
          const arch = (k + Math.floor(rng() * 3)) % 3;
          archCounts[arch]++;
          const ang = cellTwist + (k / Math.max(1, nShards)) * Math.PI * 2 + (rng() - 0.5) * 0.52;
          const r0 = unit * (0.08 + rng() * 0.28);
          const speedXY = unit * (0.42 + rng() * 0.62) * cellEnergy;
          const size = unit * (arch === 0 ? (0.16 + rng() * 0.09) : arch === 1 ? (0.13 + rng() * 0.07) : (0.14 + rng() * 0.08));
          const life = 440 + rng() * 145; // 440–585ms: visible at 120, 220, 400ms and settles cleanly
          const vz0 = unit * (0.34 + rng() * 0.34) * cellEnergy;
          const gravity = unit * (2.6 + rng() * 0.9);
          const settleMs = Math.round(delay + life * (0.58 + rng() * 0.22));
          settleTimes.push(settleMs);
          angleSin += Math.sin(ang);
          angleCos += Math.cos(ang);
          if (size < minSize) minSize = size;
          if (size > maxSize) maxSize = size;
          this.openShards.push({
            arch,
            start: now + delay,
            life,
            x0: c.x + Math.cos(ang) * r0,
            y0: c.y + Math.sin(ang) * r0,
            z0: -this.thick * 0.15 + rng() * this.thick * 0.35,
            vx: Math.cos(ang) * speedXY,
            vy: Math.sin(ang) * speedXY,
            vz0,
            g: gravity,
            size,
            thicknessScale: clamp(this.thick * (0.95 + rng() * 0.35) / (size * SHARD_PROFILES[arch].thick), 0.7, 2.2),
            rx0: (rng() - 0.5) * 0.45,
            ry0: (rng() - 0.5) * 0.45,
            rz0: ang,
            wx: (rng() < 0.5 ? -1 : 1) * (5.2 + rng() * 6.8),
            wy: (rng() < 0.5 ? -1 : 1) * (4.8 + rng() * 6.4),
            wz: (rng() - 0.5) * 7.5,
            bounceZ: this.floor - unit * (0.04 + rng() * 0.05),
          });
          spawned++;
        }
      }
      if (this.openShards.length > this.peakShards) this.peakShards = this.openShards.length;
      if (spawned > 0) {
        this.lastSpawnSummary = {
          cells: totalCells,
          spawned,
          meanAngleDeg: +(((Math.atan2(angleSin, angleCos) / radians) + 360) % 360).toFixed(1),
          minSizeM: +minSize.toFixed(2),
          maxSizeM: +maxSize.toFixed(2),
          archetypes: archCounts,
          settleWindowMs: [Math.min(...settleTimes), Math.max(...settleTimes)],
        };
      }
    }
    drawOpenShards(now) {
      if (!this.shardBatches.length) return;
      for (const b of this.shardBatches) b.count = 0;
      if (!this.openShards.length) {
        for (const b of this.shardBatches) b.instanceMatrix.needsUpdate = true;
        return;
      }
      const u1 = this.xEdges[this.cols], u2 = this.xEdges[0], v1 = this.yEdges[0], v2 = this.yEdges[this.rows];
      const keep = [];
      for (const s of this.openShards) {
        const ageMs = now - s.start;
        if (ageMs < 0) { keep.push(s); continue; }
        const f = ageMs / s.life;
        if (f >= 1) continue;
        keep.push(s);
        const t = ageMs / 1000;
        const pad = s.size * 0.65;
        const x = clamp(s.x0 + s.vx * t * (1 - 0.18 * f), u1 + pad, u2 - pad);
        const y = clamp(s.y0 + s.vy * t * (1 - 0.18 * f), v1 + pad, v2 - pad);
        // Parabolic upward pop + gravity tumble + subtle bounce at cell floor before settling
        let z = s.z0 + s.vz0 * t - 0.5 * s.g * t * t;
        let spinDamp = 1;
        if (z < s.bounceZ) {
          const under = s.bounceZ - z;
          z = s.bounceZ + under * 0.24 * Math.max(0, 1 - f * 1.15);
          spinDamp = 0.65;
        }
        z = clamp(z, this.floor - 4.2, this.unit * 0.34);
        const popIn = smooth(clamp(f / 0.08, 0, 1));
        const fadeOut = 1 - smooth(clamp((f - 0.74) / 0.26, 0, 1));
        const sc = s.size * (0.82 + 0.18 * popIn) * fadeOut;
        const sz = sc * s.thicknessScale;
        const rx = s.rx0 + s.wx * t * spinDamp;
        const ry = s.ry0 + s.wy * t * spinDamp;
        const rz = s.rz0 + s.wz * t * spinDamp;
        this.place(this.shardBatches[s.arch], x, y, z, sc, sc, sz, rz, rx, ry);
      }
      this.openShards = keep;
      if (this.openShards.length > this.peakShards) this.peakShards = this.openShards.length;
      for (const b of this.shardBatches) b.instanceMatrix.needsUpdate = true;
    }
    startBlast(index) {
      this.stopBlast();
      const now = performance.now();
      this.blast={index,time:now,still:this.reduced};
      if (!this.reduced && this.cells[index]) {
        // High-energy shattered glass burst confined inside board bounds
        const wave = [{ index, delay: 0 }, { index, delay: 25 }, { index, delay: 55 }];
        this.spawnOpenShards(wave, now);
      }
    }
    stopBlast() {
      clearTimeout(this.stillHitTimer);this.stillHitTimer=null;this.blast=null;
      if(this.wave)this.wave.visible=false;
      if(this.shards){this.shards.count=0;this.shards.instanceMatrix.needsUpdate=true;}
      if(this.smoke){this.smoke.count=0;this.smoke.instanceMatrix.needsUpdate=true;}
    }
    setReducedMotion(value){
      if(this.reduced===!!value)return;
      this.reduced=!!value;
      if(this.reduced){
        this.tweens.clear();
        this.clearShards();
        if(this.blast && !this.blast.still)this.startBlast(this.blast.index);
        this.dirty=true;this.request();
      }
    }
    setVisible(value){this.visible=!!value;this.root.visible=this.visible;this.request();}
    setHover(i){if(i!==this.hover){this.hover=i;this.dirty=true;this.request();}}
    setSelection(i){if(i!==this.selected){this.selected=i;this.dirty=true;this.request();}}
    skip(){this.tweens.clear();this.clearShards();this.stopBlast();this.dirty=true;this.request();}
    cellOutline(i){
      const c=this.cells[i];if(!c)return;
      const w=this.cellW*.985,h=this.cellH*.985,s=clamp(this.unit*.022,1,3);
      for(const side of [-1,1]){
        this.place(this.outline,c.x+side*w/2,c.y,1.1,s,h,.65);
        this.place(this.outline,c.x,c.y+side*h/2,1.1,w,s,.65);
      }
    }
    label(value,c,z,progress=1) {
      const item=this.labels[value], k=this.unit*.64*(.76+.24*progress);
      const thick=clamp(this.unit*.022,1.2,2.8)/.082;
      const yaw=typeof value==='number'?0:Math.PI;
      this.place(item.border,c.x,c.y,z-.38,k*1.15,k*1.10,thick,yaw);
      this.place(item.body,c.x,c.y,z+.28,k,k,thick,yaw);
    }
    markers(c) {
      const k=this.unit*.64;
      this.place(this.flagPole,c.x,c.y,.65+k*.38,k*.052,k*.052,k*.80);
      // Two-sided folded pennant on a vertical staff, readable from oblique and top views.
      this.place(this.pennants,c.x,c.y,1+k*.76,k,k,k,0,Math.PI*.31,0);
    }
    drawBoard(now) {
      for(const m of this.dynamic)m.count=0;
      for(let i=0;i<this.board.cells.length;i++){
        const cell=this.board.cells[i], c=this.cells[i];
        const start=this.tweens.get(i);
        const f=start===undefined ? 1 : clamp((now-start)/openDuration,0,1);
        if(start!==undefined && f===1)this.tweens.delete(i);
        const progress=smooth(f);
        const exposedMine=this.board.status==='lost' && cell.mine;
        if(!cell.open && !exposedMine || start!==undefined && f<1) {
          const phase=start===undefined?0:progress;
          // Keep glass leaves bold and clearly separated through mid-split (185-225ms)
          // while clearing the centered numeral cleanly before tapering out.
          const tail=clamp((phase-.68)/.32,0,1);
          const scale=1-.36*phase-.63*smooth(tail);
          const slide=phase*1.18;
          const lift=Math.sin(Math.PI*Math.min(1,phase*1.06))*this.unit*.115;
          for(const leaf of this.leaves){
            const [dx,dy]=leaf.dir;
            const roll=Math.sin(Math.PI*phase)*.56;
            this.place(leaf.mesh,c.x+leaf.c[0]*slide,c.y+leaf.c[1]*slide,
              -this.thick*.82+lift-this.thick*.45*tail,scale,scale,1-.18*phase-.76*smooth(tail),0,dy*roll,-dx*roll);
          }
        }
        if(cell.open || exposedMine){
          this.place(this.floorBatch,c.x,c.y,this.floor,this.cellW*.974,this.cellH*.974,.32);
          if(exposedMine)this.label('mine',c,this.floor+.22);
          else if(cell.adjacent && f>.22)this.label(cell.adjacent,c,this.floor+.22,progress);
        }
        if(!cell.open && cell.mark==='flag')this.markers(c);
        if(!cell.open && cell.mark==='question')this.label('?',c,1.1);
      }
      this.cellOutline(this.selected);
      if(this.hover!==this.selected)this.cellOutline(this.hover);
      for(const m of this.dynamic)m.instanceMatrix.needsUpdate=true;
      this.dirty=false;
    }
    drawBlast(now){
      const still=!!this.blast?.still;
      let t=this.blast?(still?0:(now-this.blast.time)/blastDuration):1;
      if(t>=1){this.blast=null;this.wave.visible=false;this.shards.count=0;this.smoke.count=0;return;}
      t=clamp(t,0,1);const c=this.cells[this.blast.index],unit=this.unit;
      const u=this.wave.material.uniforms;
      u.impact.value.set(c.x-this.wave.position.x,c.y-this.wave.position.y);u.age.value=t;u.still.value=still;
      u.reach.value=Math.min(Math.max(this.w,this.h)*1.1,unit*6.8);
      this.wave.visible=true;
      this.shards.count=0;this.smoke.count=0;
      if(still){
        // Hold from the first rendered frame, including on a slow or initially hidden tab.
        if(this.stillHitTimer===null)this.stillHitTimer=setTimeout(()=>{
          this.stopBlast();this.request();
        },stillHitDuration);
        return;
      }
      const u1=this.xEdges[this.cols],u2=this.xEdges[0],v1=this.yEdges[0],v2=this.yEdges[this.rows];
      for(let j=0;j<28;j++){
        const angle=j*2.39996323,travel=t*(1.2+(j%5)*.38)*unit;
        const size=unit*(.065+(j%4)*.023)*(1-t);
        const x=clamp(c.x+Math.cos(angle)*travel,u1+size,u2-size);
        const y=clamp(c.y+Math.sin(angle)*travel,v1+size,v2-size);
        const z=2+Math.sin(t*Math.PI)*unit*(.22+(j%5)*.16);
        this.place(this.shards,x,y,z,size,size,size,angle+t*4,t*4+j,t*2.3);
      }
      for(let j=0;j<7;j++){
        const s=(.08+j*.026+t*.16)*unit;
        const x=clamp(c.x+Math.sin(j*2.2)*t*unit*.10,u1+s,u2-s);
        const y=clamp(c.y+Math.cos(j*2.4)*t*unit*.10,v1+s,v2-s);
        this.place(this.smoke,x,y,3+(j+1)*unit*.10*t,s,s,s*.70,j*.91);
      }
      this.smoke.material.opacity=.14*(1-t)*this.fade;
      this.shards.instanceMatrix.needsUpdate=true;this.smoke.instanceMatrix.needsUpdate=true;
    }
    update(now){
      if(this.disposed||!this.visible||!this.board)return;
      this.updateGlyphYaw(now);
      if(this.dirty||this.tweens.size)this.drawBoard(now);
      if(this.openShards.length)this.drawOpenShards(now);
      this.drawBlast(now);
      if((this.tweens.size||this.openShards.length||(this.blast && !this.blast.still)) && !document.hidden)this.request();
    }
    getCellPoint(i){
      const c=this.cells[i];if(!c||this.disposed)return null;
      const rect=this.map.getCanvas().getBoundingClientRect();
      this.root.updateWorldMatrix(true,false);
      this.point.set(c.x,c.y,0).applyMatrix4(this.root.matrixWorld).project(this.native.camera);
      if(!Number.isFinite(this.point.x)||!Number.isFinite(this.point.y)||this.point.z< -1||this.point.z>1)return null;
      return {x:(this.point.x+1)*.5*rect.width,y:(1-this.point.y)*.5*rect.height};
    }
    positionOf(i){
      if(!this.cells[i])return null;
      const b=this.bounds,col=i%this.cols,row=Math.floor(i/this.cols),top=northing(b.north);
      return [b.west+(col+.5)*(b.east-b.west)/this.cols,
        latitudeAt(top+(northing(b.south)-top)*(row+.5)/this.rows)];
    }
    hitAt(point) {
      if(!this.visible||!this.board||this.disposed)return -1;
      const rect=this.map.getCanvas().getBoundingClientRect();
      if(!rect.width||!rect.height || point.x<0||point.y<0||point.x>rect.width||point.y>rect.height)return -1;
      this.ndc.set(point.x/rect.width*2-1,1-point.y/rect.height*2);
      this.root.updateWorldMatrix(true,false);
      this.raycaster.setFromCamera(this.ndc,this.native.camera);
      this.inverse.copy(this.root.matrixWorld).invert();
      this.rayLocal.copy(this.raycaster.ray).applyMatrix4(this.inverse);
      if(!this.rayLocal.intersectPlane(this.flatPlane,this.point))return -1;
      const col=Math.floor((this.xEdges[0]-this.point.x)/this.cellW);
      if(col<0||col>=this.cols||this.point.y<this.yEdges[0])return -1;
      const row=Math.floor((this.point.y-this.yEdges[0])/this.cellH);
      return row>=0&&row<this.rows?row*this.cols+col:-1;
    }
    diagnostics() {
      return {revision:this.T.REVISION,visible:this.visible,fade:this.fade,rows:this.rows||0,cols:this.cols||0,
        glyphYawDegrees:Math.atan2(this.glyphRight.value.y,this.glyphRight.value.x)/radians,
        bounds:{...this.bounds},groundAltitude:this.h0,topAltitude:this.h0+elevation,
        thickness:this.thick||0,footprintMetres:[this.w||0,this.h||0],geometry:'InstancedMesh',
        leaves:this.leaves?.reduce((s,l)=>s+l.mesh.count,0)||0,
        activeShards:this.openShards.length,
        renderedShards:this.shardBatches?.reduce((s,b)=>s+b.count,0)||0,
        peakShards:this.peakShards,
        fxSeed:this.fxSeed,
        lastSpawnSummary:this.lastSpawnSummary,
        opening:this.tweens.size,blast:this.blast?.index??null,meshBatches:this.rows?this.batches.length:0,
        center:[...this.center]};
    }
    dispose(){
      if(this.disposed)return;this.disposed=true;
      this.map.off('rotate',this.turning);this.map.off('rotateend',this.turned);
      this.native.off('preRender',this.frame);this.e8.detachEvent('destroy',this.destroyed);
      document.removeEventListener('visibilitychange',this.resume);
      this.root.removeFromParent();this.clearResources();this.board=null;
    }
  }
  window.MineNativeBoard=MineNativeBoard;
})();
