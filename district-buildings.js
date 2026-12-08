/* E8 building footprints in ENU metres. Details are illustrative successors to
   street/build_scene.py's eight fronts; the source footprint never changes. */
(() => {
  'use strict';
  const rad=Math.PI/180;
  const styles=[
    ['brick_arcade','#aa7564','#d5b9a0','林間書房','PARK BOOKS'],
    ['terrace','#c8b797','#846856','茶與日常','TEA ROOM'],
    ['stone_arcade','#dacdb6','#a69b86','穀日麵包','GRAIN BAKERY'],
    ['tea_house','#b89a79','#6a5344','木庭茶舖','TIMBER TEA'],
    ['glass_gallery','#799197','#c9d3ca','晴光花室','FLORAL ATELIER'],
    ['fins','#d0cfc3','#8a795f','澄光藝廊','PARKSIDE GALLERY'],
    ['garden_bays','#c9c0ac','#778774','蒔光植栽','GREEN HOUSE'],
    ['lantern','#818d8d','#c9b697','日向工房','DAYLIGHT STUDIO']
  ];
  const signColors=['#3d514b','#665346','#75624a','#60493b','#39595a','#43565c','#4c6051','#435054'];
  const shopTiles=[0,1,2,1,3,0,3,2];
  const blockSize=138;
  function hash(text) {
    let h=2166136261;
    for(const letter of String(text))h=Math.imul(h^letter.charCodeAt(0),16777619);
    return h>>>0;
  }
  function signedArea(ring) {
    let area=0;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++)area+=ring[j][0]*ring[i][1]-ring[i][0]*ring[j][1];
    return area*.5;
  }
  function inRing(x,y,ring) {
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[j],b=ring[i];
      if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
    }
    return inside;
  }
  function surface() {return {positions:[],uv:[],colors:[],indices:[]};}
  function vertex(s,p,rgb,u=0,v=0) {
    s.positions.push(p[0],p[1],p[2]);s.colors.push(rgb.r,rgb.g,rgb.b);s.uv.push(u,v);
    return s.positions.length/3-1;
  }
  function quad(s,a,b,c,d,color,u0=0,v0=0,u1=1,v1=1) {
    const i=vertex(s,a,color,u0,v0);
    vertex(s,b,color,u1,v0);vertex(s,c,color,u1,v1);vertex(s,d,color,u0,v1);
    s.indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  function surfaceMesh(T,buffers,material,name) {
    if(!buffers.indices.length)return null;
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(buffers.positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(buffers.colors,3));g.setAttribute('uv',new T.Float32BufferAttribute(buffers.uv,2));
    g.setIndex(buffers.indices);g.computeBoundingSphere();
    const mesh=new T.Mesh(g,material);mesh.name=name;return mesh;
  }
  function atlas(T,w,h,paint) {
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    paint(canvas.getContext('2d'));
    const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
    return texture;
  }
  function upperWindows(T) {
    // Four bays repeat over a real wall. Pale spandrels take the shell tint.
    const tex=atlas(T,512,128,ctx=>{
      ctx.fillStyle='#f5f2e7';ctx.fillRect(0,0,512,128);
      for(let i=0;i<4;i++){
        const x=128*i, width=i===2?97:89;
        ctx.fillStyle='#a9aca5';ctx.fillRect(x+16,19,width,82);
        const gradient=ctx.createLinearGradient(0,21,34,102);
        gradient.addColorStop(0,'#8096a1');gradient.addColorStop(.46,'#b9c8c6');gradient.addColorStop(.50,'#748b91');gradient.addColorStop(1,'#596d70');
        ctx.fillStyle=gradient;ctx.fillRect(x+18,21,width-4,77);
        if(i===1||i===3){
          ctx.fillStyle=i===1?'#bfbbb1':'#aab2ad';ctx.fillRect(x+19,22,19,74);
          ctx.fillStyle='#d3cec4';for(let j=0;j<3;j++)ctx.fillRect(x+20+6*j,22,2,74);
        }
        ctx.fillStyle='#dce0d6';ctx.fillRect(x+15+width/2,20,3,80);ctx.fillRect(x+16,41,width,2);
        ctx.fillStyle='#ebe6d7';ctx.fillRect(x+13,98,width+6,4);
        ctx.fillStyle='#c8c3b7';ctx.fillRect(x+13,102,width+6,3);
      }
      ctx.fillStyle='#e2dfd4';ctx.fillRect(0,124,512,4);
    });
    tex.wrapS=tex.wrapT=T.RepeatWrapping;return tex;
  }
  function nightWindowsAtlas(T, phaseIdx) {
    // Layered GeoTexture night window atlas: transparent wall spandrels + lit panes
    // with varied color temperatures (2700K warm amber, 3400K soft warm, 4200K office white)
    // and ~45% unlit rooms so districts glow organically rather than lighting up uniformly.
    const palettes = [
      ['#ffd27d', '#ffe7b3', '#d8ebff', '#ffbe66'],
      ['#ffe2a6', '#ffd07a', '#cfe4ff', '#f7ca7c'],
      ['#ffd78c', '#d5e9ff', '#ffca6e', '#ffe8be']
    ];
    const pal = palettes[phaseIdx % 3];
    const tex = atlas(T, 512, 256, ctx => {
      ctx.clearRect(0, 0, 512, 256);
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i < 4; i++) {
          const code = (phaseIdx * 7 + row * 5 + i * 3) % 11;
          // Leave ~40% panes unlit for natural residential/office rhythm
          if (code === 1 || code === 4 || code === 7 || code === 10) continue;
          const x = 128 * i, y = 128 * row, width = i === 2 ? 93 : 85;
          const col = pal[(phaseIdx + i + row * 2) % pal.length];
          const grad = ctx.createLinearGradient(0, y + 22, 0, y + 98);
          grad.addColorStop(0, col);
          grad.addColorStop(0.75, col);
          grad.addColorStop(1, '#e8a856');
          ctx.fillStyle = grad;
          ctx.globalAlpha = code % 2 === 0 ? 0.94 : 0.68;
          ctx.fillRect(x + 18, y + 22, width - 2, 74);
          // Subtle dark curtain / mullion bars over glowing glass
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = '#1d2633';
          ctx.fillRect(x + 15 + width / 2, y + 20, 3, 78);
          ctx.fillRect(x + 17, y + 41, width, 2);
          if (code % 3 === 0) ctx.fillRect(x + 18, y + 22, 18, 74);
          ctx.globalAlpha = 1;
        }
      }
    });
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    return tex;
  }
  function signage(T) {
    return atlas(T,512,512,ctx=>{
      styles.forEach((style,i)=>{
        const y=i*64;ctx.fillStyle=signColors[i];ctx.fillRect(0,y,512,64);
        ctx.fillStyle='#d8cbb0';ctx.fillRect(5,y+5,502,1);ctx.fillRect(5,y+58,502,1);
        ctx.textAlign='center';ctx.fillStyle='#faf1dd';ctx.font='600 28px "Microsoft JhengHei","Noto Sans CJK TC",sans-serif';
        ctx.fillText(style[3].split('').join(' '),256,y+33);
        ctx.font='11px Georgia,serif';ctx.fillStyle='#ede0bf';ctx.fillText(style[4].split('').join(' '),256,y+49);
      });
    });
  }
  function glassReflections(ctx,image){
    const w=192,h=160;
    for(let i=0;i<4;i++){
      const x=i*w;
      const sky=ctx.createLinearGradient(x,0,x+.13*w,h);
      sky.addColorStop(0,'#91a4ae');sky.addColorStop(.55,'#718c95');sky.addColorStop(1,'#4a6263');
      ctx.fillStyle=sky;ctx.fillRect(x,0,w,h);
      if(image){
        // The upper strip of the original shop atlas contains the park canopy.
        ctx.globalAlpha=.27;
        ctx.drawImage(image,(i+.035)*image.width/4,0,image.width*.229,image.height*.28,x,0,w,h);
        ctx.globalAlpha=1;
      }
      if(i===0||i===2){
        const cw=i===0?38:26,left=x+(i===0?1:w-cw);
        ctx.fillStyle='#a8ac9f';ctx.fillRect(left,0,cw,h);
        ctx.fillStyle='#b6b8ac';for(let j=3;j<cw;j+=7)ctx.fillRect(left+j,0,2,h);
      }
      if(i===3){
        ctx.fillStyle='#a7afab';ctx.fillRect(x,0,w,29);
        ctx.fillStyle='#7c8b87';for(let j=4;j<29;j+=5)ctx.fillRect(x,j,w,2);
      }
    }
  }
  function archGeometry(T) {
    const s=new T.Shape();
    for(let i=0;i<=14;i++){
      const a=i*Math.PI/14,x=.5*Math.cos(a),y=Math.sin(a);
      if(i===0)s.moveTo(x,y);else s.lineTo(x,y);
    }
    for(let i=14;i>=0;i--){const a=i*Math.PI/14;s.lineTo(.425*Math.cos(a),.72*Math.sin(a));}
    s.closePath();
    const g=new T.ExtrudeGeometry(s,{depth:1,bevelEnabled:false,curveSegments:1});
    g.rotateX(Math.PI/2);g.translate(0,.5,0);return g;
  }

  class MineDistrictBuildings {
    constructor(e8,data,{groundAltitude=window.MineTerrain?.height}={}) {
      if(!Array.isArray(data)||!data.length||!Number.isFinite(groundAltitude))throw new Error('Incomplete district building data');
      this.e8=e8;const context=e8.getNativeContext();this.native=context.three;this.map=context.maplibre.map;
      const T=this.T=this.native.THREE;this.h0=groundAltitude;this.origin=data[0].origin;
      if(!Array.isArray(this.origin)||!this.origin.every(Number.isFinite))throw new Error('Missing district origin');
      this.mLat=6371008.8*rad;this.mLon=this.mLat*Math.cos(this.origin[1]*rad);
      this.large=new T.Group();this.large.name='Full-board district buildings';
      this.large.position.copy(this.native.SceneTransform.lngLatToVector3([...this.origin,0]));
      this.large.scale.setScalar(this.native.SceneTransform.projectedUnitsPerMeter(this.origin[1]));
      // E8's extension root has west/south/up local axes. Source data is east/north/up.
      this.large.rotation.z=Math.PI;
      this.colors=new Map();this.owned=new Set();this.blocks=new Map();this.mask={type:'MultiPolygon',coordinates:[]};
      this.styleCounts=Array(8).fill(0);this.skippedSample=0;this.skippedClearance=0;this.rendered=0;
      this.maxRoof=-Infinity;this.lodKey='';this.active=new Set();
      this.disposed=false;
      try{
        const material=options=>this.own(new T.MeshBasicMaterial(options));
        this.shellMat=material({vertexColors:true,side:T.DoubleSide});
        this.windowMat=material({vertexColors:true,side:T.DoubleSide,map:this.own(upperWindows(T))});
        this.nightWindowMats=[0,1,2].map(idx=>material({
          map:this.own(nightWindowsAtlas(T,idx)),transparent:true,opacity:0,depthWrite:false,
          side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,toneMapped:false
        }));
        this.nightWindowMeshes=[[],[],[]];
        this.detailMat=material({color:0xffffff,vertexColors:true});
        this.signMat=material({map:this.own(signage(T)),vertexColors:true,side:T.DoubleSide});
        this.shopMat=material({color:'#687b76',vertexColors:true,side:T.DoubleSide});
        const glassAtlas=this.own(atlas(T,768,160,ctx=>glassReflections(ctx,null)));
        this.glassMat=material({map:glassAtlas,vertexColors:true,side:T.DoubleSide});
        this.dayColor=new T.Color('#ffffff');
        this.nightShellColor=new T.Color('#47566f');
        this.nightGlassColor=new T.Color('#5a6d85');
        this.nightShopColor=new T.Color('#ffe2b4');
        this.box=this.own(new T.BoxGeometry(1,1,1));
        this.arch=this.own(archGeometry(T));
        for(const geo of [this.box,this.arch]){
          const normals=geo.getAttribute('normal'),tone=[];
          for(let i=0;i<normals.count;i++){
            const shade=.83+.13*normals.getZ(i)-.09*normals.getY(i)+.035*normals.getX(i);
            tone.push(shade,shade,shade);
          }
          geo.setAttribute('color',new T.Float32BufferAttribute(tone,3));
        }
        this.pose=new T.Object3D();this.white=this.color('#ffffff');
        const seen=new Set();
        for(const district of data)this.buildDistrict(district,seen);
        this.native.root.add(this.large);
        this.onMove=()=>this.updateLod();
        this.onDestroy=()=>this.dispose();
        this.map.on('move',this.onMove);this.map.on('resize',this.onMove);this.e8.attachEvent('destroy',this.onDestroy);
        this.updateLod();
      }catch(error){this.dispose();throw error;}
    }
    loadShopTexture(){
      if(this.shopTexture||this.shopTextureAttempted)return;
      this.shopTextureAttempted=true;
      const T=this.T,glassAtlas=this.glassMat.map;
      const url=new URL('street/shopfronts.jpg',document.baseURI).href;
      const texture=new T.TextureLoader().load(url,tex=>{
        if(this.disposed)return;
        tex.colorSpace=T.SRGBColorSpace;
        glassReflections(glassAtlas.image.getContext('2d'),tex.image);glassAtlas.needsUpdate=true;
        this.shopMat.map=tex;this.shopMat.color.copy(this.dayColor);this.shopMat.needsUpdate=true;
        this.setLightingState(this.lightingState);
        this.map.triggerRepaint();
      },undefined,()=>{
        if(this.disposed)return;
        // Retry on the next close-up visit. Procedural glazing remains visible in the meantime.
        this.shopTexture=null;
        this.owned.delete(texture);
        texture.dispose();
      });
      this.shopTexture=this.own(texture);
    }
    own(item){this.owned.add(item);return item;}
    color(hex){
      let value=this.colors.get(hex);
      if(!value){value=new this.T.Color(hex);this.colors.set(hex,value);}
      return value;
    }
    geographic(p){return [this.origin[0]+p[0]/this.mLon,this.origin[1]+p[1]/this.mLat];}
    buildDistrict(district,seen){
      const solids=surface(),windows=surface();
      const nightWins=[surface(),surface(),surface()];
      for(const b of district.buildings||[]){
        if(seen.has(b.id))continue;seen.add(b.id);
        if(b.sample){this.skippedSample++;continue;}
        const rings=(b.rings||[]).map(r=>{
          const p=r.slice(),a=p[0],z=p.at(-1);
          if(a&&z&&a[0]===z[0]&&a[1]===z[1])p.pop();
          return p;
        });
        if(!rings.length||rings.some(r=>r.length<3||r.some(p=>!p.slice(0,3).every(Number.isFinite)||p.length<3)))continue;
        const high=Math.max(...rings.flat().map(p=>p[2]));
        const clearance=this.h0+15-b.ground,knee=clearance*.65;
        const displayHeight=b.height<=knee?b.height:knee+(clearance-knee)*(-Math.expm1((knee-b.height)/(clearance-knee)));
        const roof=b.ground+Math.min(clearance,displayHeight);
        if(!Number.isFinite(roof)||roof-high<.55){this.skippedClearance++;continue;}
        const outline=rings[0],area=signedArea(outline);
        if(Math.abs(area)<1)continue;
        const paths=rings.map(r=>r.map(p=>new this.T.Vector2(p[0],p[1])));
        const triangles=this.T.ShapeUtils.triangulateShape(paths[0],paths.slice(1));
        if(!triangles.length)continue;
        const seed=hash(b.id);
        const style=b.type==='office'?(seed%2?4:5):b.type==='apartments'?(seed%2?1:6):seed%styles.length;
        const shellTop=roof-Math.min(.68,(roof-high)*.11);
        this.buildShell(solids,windows,nightWins[seed%3],rings,triangles,shellTop,style,seed);
        const front=this.frontage(b,outline,area,shellTop,style,seed);
        if(front){
          this.roofPlant(solids,front,roof);
          const x=Math.floor(front.cx/blockSize), y=Math.floor(front.cy/blockSize), key=x+','+y;
          if(!this.blocks.has(key))this.blocks.set(key,{x,y,fronts:[],group:null,used:0});
          this.blocks.get(key).fronts.push(front);
        }
        this.mask.coordinates.push(rings.map(r=>[...r,r[0]].map(p=>this.geographic(p))));
        this.styleCounts[style]++;this.rendered++;this.maxRoof=Math.max(this.maxRoof,roof);
      }
      for(const [s,material,name] of [[solids,this.shellMat,'Footprints and roofs'],[windows,this.windowMat,'Upper storeys']]){
        const mesh=surfaceMesh(this.T,s,material,name);
        if(mesh){this.large.add(mesh);this.own(mesh.geometry);}
      }
      for(let pIdx=0;pIdx<3;pIdx++){
        const mesh=surfaceMesh(this.T,nightWins[pIdx],this.nightWindowMats[pIdx],'District night windows phase '+pIdx);
        if(mesh){mesh.visible=false;mesh.renderOrder=1;this.large.add(mesh);this.own(mesh.geometry);this.nightWindowMeshes[pIdx].push(mesh);}
      }
    }
    buildShell(solids,windows,nightWin,rings,tris,roof,style,seed){
      const wall=this.color(styles[style][1]),trim=this.color(styles[style][2]);
      const roofColor=this.color(['#c6c6ba','#c0bbae','#b8bdb5','#cec7b7','#abb7b3'][seed%5]);
      const first=solids.positions.length/3;
      for(const p of rings.flat())vertex(solids,[p[0],p[1],roof-.16],roofColor);
      for(const tri of tris)solids.indices.push(first+tri[0],first+tri[1],first+tri[2]);
      for(const [j,ring] of rings.entries()){
        const sign=(signedArea(ring)>0?1:-1)*(j?-1:1);
        for(let i=0;i<ring.length;i++){
          const a=ring[i],b=ring[(i+1)%ring.length],vx=b[0]-a[0],vy=b[1]-a[1],len=Math.hypot(vx,vy);
          if(len<.04)continue;
          const light=.77+.20*sign*(vy*.45+vx*.55)/len, wallTone=wall.clone().multiplyScalar(light);
          const pt=(p,z)=>[p[0],p[1],z];
          const z0=Math.min(roof-.43,Math.max(a[2],b[2])+3.03);
          quad(solids,pt(a,a[2]-.28),pt(b,b[2]-.28),pt(b,z0),pt(a,z0),wallTone);
          if(roof-.38>z0){
            const count=Math.max(1,Math.round(len/3.2)),rows=Math.max(1,Math.round((roof-.38-z0)/3.05));
            quad(windows,pt(a,z0),pt(b,z0),pt(b,roof-.38),pt(a,roof-.38),wallTone,0,0,count/4,rows);
            if(nightWin){
              const nx=sign*vy/len*.04, ny=-sign*vx/len*.04;
              const npt=(p,z)=>[p[0]+nx,p[1]+ny,z];
              const uOff=(seed%4)*.25;
              quad(nightWin,npt(a,z0),npt(b,z0),npt(b,roof-.38),npt(a,roof-.38),this.white,uOff,0,uOff+count/4,rows*.5);
            }
          }
          quad(solids,pt(a,roof-.38),pt(b,roof-.38),pt(b,roof),pt(a,roof),trim);
        }
      }
    }
    frontage(b,ring,area,roof,style,seed){
      let [i,j]=b.frontEdge||[];
      if(!ring[i]||!ring[j%ring.length])return null;
      let a=ring[i],e=ring[j%ring.length];
      if(area<0)[a,e]=[e,a];
      const dx=e[0]-a[0],dy=e[1]-a[1],length=Math.hypot(dx,dy);
      if(length<2.6||roof-Math.max(a[2],e[2])<2.15)return null;
      const ux=dx/length,uy=dy/length;
      const major=['primary','secondary','tertiary'].includes(b.roadClass);
      const retail=['retail','commercial','restaurant','hotel'].includes(b.type) ||
        (b.type==='building'&&(major?seed%5!==0:seed%5===0));
      return {a,e,ux,uy,length,angle:Math.atan2(uy,ux),roof,style,seed,retail,cx:(a[0]+e[0])*.5,cy:(a[1]+e[1])*.5,ring,holes:b.rings.slice(1)};
    }
    roofPlant(solids,f,highest){
      const inside=p=>inRing(p[0],p[1],f.ring)&&!f.holes.some(r=>inRing(p[0],p[1],r));
      const length=Math.min(4.8,f.length*.26),width=Math.min(2,length*.66);
      if(length<1.3)return;
      const distance=Math.min(6,f.length*.27);
      const base=f.roof-.16;
      const point=(s,n,z)=>[f.cx+s*f.ux-n*f.uy,f.cy+s*f.uy+n*f.ux,z];
      const bottom=[point(-length/2,distance,base),point(length/2,distance,base),
        point(length/2,distance+width,base),point(-length/2,distance+width,base)];
      if(!bottom.every(inside))return;
      const top=bottom.map(p=>[p[0],p[1],highest]);
      quad(solids,...top,this.color('#a9afaa'));
      for(let i=0;i<4;i++){
        const j=(i+1)%4;quad(solids,bottom[i],bottom[j],top[j],top[i],this.color(i%2?'#777f79':'#899088'));
      }
    }
    buildDetails(block){
      const boxes=[],arches=[],shops=surface(),signs=surface(),glass=surface();
      for(const f of block.fronts)this.detailFront(f,boxes,arches,shops,signs,glass);
      const group=new this.T.Group();group.name='Street-facing details '+block.x+','+block.y;
      for(const [items,geometry,name] of [[boxes,this.box,'Sills, balconies and joinery'],[arches,this.arch,'Arcade arches']]){
        if(!items.length)continue;
        const mesh=new this.T.InstancedMesh(geometry,this.detailMat,items.length);mesh.name=name;
        for(let i=0;i<items.length;i++){
          const [x,y,z,w,d,h,angle,color]=items[i];this.pose.position.set(x,y,z);
          this.pose.rotation.z=angle;this.pose.scale.set(w,d,h);this.pose.updateMatrix();
          mesh.setMatrixAt(i,this.pose.matrix);mesh.setColorAt(i,this.color(color));
        }
        mesh.computeBoundingSphere();group.add(mesh);
      }
      for(const [s,mat,name] of [[shops,this.shopMat,'Original shop windows'],[signs,this.signMat,'Street signs'],[glass,this.glassMat,'Upper glazing and blinds']]){
        const mesh=surfaceMesh(this.T,s,mat,name);if(mesh)group.add(mesh);
      }
      return group;
    }
    detailFront(f,boxes,arches,shops,signs,glass){
      const {a,e,ux,uy,length,angle,roof,style,seed}=f;
      const [,wall,trim]=styles[style];
      const level=Math.max(a[2],e[2]);
      const groundAt=t=>a[2]+(e[2]-a[2])*t/length;
      const xy=(t,d,z)=>[a[0]+ux*t+uy*d,a[1]+uy*t-ux*d,z];
      const part=(t,d,z,w,depth,h,color,items=boxes)=>{
        if(w>0&&depth>0&&h>0)items.push([...xy(t,d,z),w,depth,h,angle,color]);
      };
      const panel=(s,t,w,d,bottom,top,uv0,uv1,v0,v1)=>{
        quad(s,xy(t-w*.5,d,bottom),xy(t+w*.5,d,bottom),xy(t+w*.5,d,top),xy(t-w*.5,d,top),this.white,uv0,v0,uv1,v1);
      };
      const avail=roof-.42-level,storey=Math.min(3.12,avail*.94);
      if(storey<1.65)return;
      const count=Math.max(1,Math.min(26,Math.round(length/3.45))),bay=length/count;
      const tenants=Math.max(1,Math.round(length/17)), unit=length/tenants;
      const tenantStyle=i=>(style+i*3)%styles.length;
      const arcade=style===0||style===2, balcony=style===1||style===6;
      const canopy=arcade?1.48:balcony?1.06:style===3?.9:.74;
      const startAt=level+storey;
      for(let i=0;i<count;i++){
        const t=(i+.5)*bay,base=groundAt(t)+.13,top=startAt-.38;
        const clearWidth=bay*.82,tile=shopTiles[tenantStyle(Math.floor(t/unit))];
        if(f.retail){
          panel(shops,t,clearWidth,.052,base,top,tile/4+.003,(tile+1)/4-.003,.025,.975);
        }else{
          const h=top-base,entry=i===Math.floor(count/2);
          part(t,.047,(base+top)/2,clearWidth,.092,h,entry?'#506666':'#788888');
          const frame=((seed+i)%4)/4;
          panel(glass,t,clearWidth*.90,.097,base+.13,top-.13,frame+.004,frame+.246,.02,.98);
          part(t+clearWidth*.2,.104,base+h*.56,.045,.055,entry?.40:h*.77,'#cac7b6');
          if(!entry)part(t-.24*clearWidth,.10,base+h*.59,clearWidth*.21,.04,h*.74,'#bcb7a3');
        }
        for(const side of [-1,1]){
          part(t+side*clearWidth*.5,.087,(base+top)/2,.09,.13,top-base,trim);
        }
        part(t,.092,(base+top)/2,.066,.11,top-base,'#65756e');
        part(t,.088,top-.38,clearWidth,.11,.075,trim);
        part(t,.12,base+.1,clearWidth,.25,.19,'#a7a398');
        if(arcade){
          const rise=Math.min(.69,storey*.24),archBase=startAt-rise-.12;
          part(t,canopy-.1,archBase,bay-.12,.30,rise,trim,arches);
          const columnX=i===count-1?[i*bay+.12,(i+1)*bay-.12]:[i*bay+.12];
          for(const x of columnX){
            const h=archBase-groundAt(x)+.06;
            part(x,canopy-.1,archBase-h/2,.34,.44,h,wall);
            part(x,canopy-.1,groundAt(x)+.17,.49,.57,.35,trim);
          }
        }
      }
      part(length/2,canopy*.44,startAt-.08,length+.08,canopy,.17,trim);
      if(f.retail && storey>2 && length>4.5){
        const w=Math.min(5.0,unit*.54),z=startAt-.12;
        for(let i=0;i<tenants;i++){
          const which=tenantStyle(i),t=(i+.5)*unit;
          part(t,canopy+.014,z-.23,w+.14,.16,.62,signColors[which]);
          panel(signs,t,w,canopy+.097,z-.52,z+.055,.008,.992,1-(which+1)/8+.004,1-which/8-.004);
        }
      }
      const upper=roof-.49-startAt;
      if(upper<1.18)return;
      const rows=Math.max(1,Math.round(upper/3.0)),rh=upper/rows;
      for(let j=0;j<rows;j++){
        const z=startAt+j*rh;
        if(balcony){
          part(length/2,.5,z+.20,length-.2,1.10,.23,wall);
          for(let i=0;i<count;i++){
            const t=(i+.5)*bay;
            part(t,.99,z+.53,bay*.83,.18,.50,trim);
            part(t,1.04,z+.86,bay*.86,.07,.05,'#65736d');
            if(style===6||((seed+i+j)%3===0)){
              part(t,.82,z+.82,bay*.51,.37,.27,'#857765');
              part(t,.82,z+1.02,bay*.48,.35,.21,(i+j)%2?'#697957':'#879073');
            }
          }
        }else if(style===4||style===5){
          for(let i=0;i<count;i++){
            const t=(i+.5)*bay;
            part(t,.07,z+rh*.53,bay*.95,.14,rh*.84,i%3?'#697f82':'#82999b');
            const frame=((seed+i+j)%4)/4;
            panel(glass,t,bay*.92,.145,z+rh*.12,z+rh*.94,frame+.003,frame+.247,.012,.988);
            part(t,.19,z+rh*.62,bay*.95,.12,.065,'#c1c6b9');
            const n=style===5?3:1;
            for(let k=0;k<n;k++)part(i*bay+(k+.18)*bay/n,.23,z+rh*.53,style===5?.12:.18,.43,rh*.90,trim);
          }
        }else if(style===3||style===7){
          const n=Math.min(95,Math.max(2,Math.round(length/.83)));
          for(let i=0;i<n;i++)part((i+.5)*length/n,.18,z+rh*.57,.105,.31,rh*.74,trim);
          part(length/2,.18,z+.17,length-.16,.42,.15,wall);
          if(style===7)part(length*.17,.62,z+rh*.61,Math.min(.48,bay*.28),.6,Math.min(1.1,rh*.55),'#cfae7d');
        }else{
          for(let i=0;i<count;i++)part((i+.5)*bay,.15,z+.21,bay*.80,.44,.15,trim);
          if(style===0)part(length/2,.085,z+rh*.9,length-.1,.18,.085,'#cab29d');
        }
      }
    }
    updateLod(){
      if(this.disposed)return;
      const center=this.map.getCenter(),z=this.map.getZoom();
      this.large.visible=z>=13;
      const east=(center.lng-this.origin[0])*this.mLon,north=(center.lat-this.origin[1])*this.mLat;
      // Quantise the focus to avoid regenerating or inspecting blocks every frame.
      // Pitched cameras can see several streets beyond their ground target.
      const near=z>=16.75,step=34,ex=Math.round(east/step),ny=Math.round(north/step);
      const narrow=this.map.getCanvas().clientWidth<650;
      const range=narrow?132:195;
      const steep=this.map.getPitch()>55,bearing=this.map.getBearing()*rad;
      const key=near?[ex,ny,range,steep?Math.round(bearing/(rad*15)):0,Math.round(z*2)].join(','):'distant';
      if(key===this.lodKey)return;this.lodKey=key;
      if(!near){
        // Overview renders the district shells; it no longer needs any of the street-level buffers.
        for(const block of this.blocks.values())this.releaseBlock(block);
        this.active.clear();
        this.shopTextureAttempted=false;
        this.map.triggerRepaint();
        return;
      }
      const x=ex*step,y=ny*step;
      const canvas=this.map.getCanvas(),halfFov=Math.tan(this.map.getVerticalFieldOfView()*rad*.5);
      const focal=canvas.clientHeight/(2*halfFov);
      const scale=2*Math.PI*6371008.8*Math.cos(center.lat*rad)/(512*2**z);
      const eyeBack=scale*focal*Math.sin(this.map.getPitch()*rad),fx=Math.sin(bearing),fy=Math.cos(bearing);
      const horizontalFov=halfFov*canvas.clientWidth/Math.max(canvas.clientHeight,1);
      const now=performance.now();
      for(const block of this.blocks.values()){
        const gapX=Math.max(block.x*blockSize-x,0,x-(block.x+1)*blockSize);
        const gapY=Math.max(block.y*blockSize-y,0,y-(block.y+1)*blockSize);
        const dx=(block.x+.5)*blockSize-east,dy=(block.y+.5)*blockSize-north;
        const forward=dx*fx+dy*fy+eyeBack,side=Math.abs(dx*fy-dy*fx);
        // Keep one diagonal of slack for the block's own extent, camera
        // quantisation and wide-angle views. Back-facing blocks retain shells.
        const fitsView=!steep || (forward>=-120 && side<=Math.max(0,forward)*horizontalFov+145);
        const show=fitsView && gapX*gapX+gapY*gapY<=range*range;
        if(show){
          if(!block.group){block.group=this.buildDetails(block);this.large.add(block.group);}
          block.used=now;block.group.visible=true;this.active.add(block);
        }else if(this.active.delete(block))block.group.visible=false;
      }
      const cached=[...this.blocks.values()].filter(b=>b.group&&!b.group.visible).sort((a,b)=>b.used-a.used);
      for(const stale of cached.slice(narrow?1:3))this.releaseBlock(stale);
      if(this.active.size)this.loadShopTexture();
      this.map.triggerRepaint();
    }
    releaseBlock(block){
      const group=block.group;if(!group)return;group.removeFromParent();
      for(const mesh of group.children){if(mesh.isInstancedMesh)mesh.dispose();else mesh.geometry.dispose();}
      group.clear();
      block.group=null;
    }
    setLightingState(state){
      if(this.disposed||!state)return;
      this.lightingState=state;
      const {nightFactor=0,shopGlow=0,winEarly=0,winMid=0,winLate=0}=state;
      // Darken daytime baked facades smoothly at dusk/night while illuminating staggered windows & shops
      this.shellMat.color.copy(this.dayColor).lerp(this.nightShellColor,nightFactor*.88);
      this.windowMat.color.copy(this.dayColor).lerp(this.nightShellColor,nightFactor*.90);
      this.detailMat.color.copy(this.dayColor).lerp(this.nightShellColor,nightFactor*.82);
      this.glassMat.color.copy(this.dayColor).lerp(this.nightGlassColor,nightFactor*.84);
      if(this.shopMat.map){
        this.shopMat.color.copy(this.dayColor).lerp(this.nightShopColor,shopGlow*.65);
      }
      this.signMat.color.copy(this.dayColor).lerp(this.nightShopColor,shopGlow*.45);
      const phases=[winEarly,winMid,winLate];
      for(let i=0;i<3;i++){
        const v=phases[i];
        this.nightWindowMats[i].opacity=Math.min(1,v*.96);
        const on=v>.015;
        for(const mesh of this.nightWindowMeshes[i])mesh.visible=on;
      }
    }
    footprintMask(){return this.mask.coordinates.length?this.mask:null;}
    diagnostics(){
      return {rendered:this.rendered,skippedSample:this.skippedSample,skippedClearance:this.skippedClearance,
        frontages:[...this.blocks.values()].reduce((n,b)=>n+b.fronts.length,0),
        maxRoof:this.rendered?this.maxRoof:null,roofLimit:this.h0+15,districtBlocks:this.blocks.size,activeBlocks:this.active.size,
        cachedBlocks:[...this.blocks.values()].filter(b=>b.group).length,
        styles:Object.fromEntries(styles.map((s,i)=>[s[0],this.styleCounts[i]]))};
    }
    dispose(){
      if(this.disposed)return;this.disposed=true;
      if(this.onMove){this.map.off('move',this.onMove);this.map.off('resize',this.onMove);}
      if(this.onDestroy)this.e8.detachEvent('destroy',this.onDestroy);
      this.large.removeFromParent();for(const block of this.blocks.values())this.releaseBlock(block);
      for(const resource of this.owned)resource.dispose();
      this.shopTexture=null;
      if(this.shopMat)this.shopMat.map=null;
      this.owned.clear();this.active.clear();this.blocks.clear();this.large.clear();this.mask.coordinates.length=0;
    }
  }
  window.MineDistrictBuildings=MineDistrictBuildings;
})();
