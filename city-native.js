/* 市政北五路 GLB 以公尺建模。模型載入、地理定位及畫面更新均由 E8 管理。 */
(() => {
  'use strict';
  const anchor = [120.6423417, 24.1622620];
  const rad = Math.PI / 180;
  const latitude = anchor[1] * rad;
  // Three +X follows the main road. Its endpoint coordinates are OSM road nodes.
  const heading = Math.atan2((120.6428679 - 120.6415581) * Math.cos(latitude),
    24.1619756 - 24.1626921);
  const sin = Math.sin(heading), cos = Math.cos(heading);
  // The board opens downwards. Its lowest 9×9 floor underside is H0+16.19 m.
  const roofLimit = 15;
  const assets = new Map();
  const claimed = new WeakSet();
  const sources = [
    ['taxi', 'city-assets/yellow-taxi.glb', 'ROOT_V5_YellowTaxi_simple'],
    ['sedan', 'city-assets/white-sedan.glb', 'EV_Model3_Sedan'],
    ['trees', 'city-assets/umbrella-tree.glb', 'tree_umbrella_canopy'],
    ['commuter', 'city-assets/commuter.glb', 'tw_girl_02_commuter_rig']
  ];
  function register(url) {
    const absolute = new URL(url, document.baseURI).href;
    if (!assets.has(absolute)) {
      const id = 'mine2-native-' + (assets.size + 1);
      Easymap.registerModelAsset(id, {url:absolute, unitMeters:1, upAxis:'Y', forwardAxis:'X',
        anchor:[0,0,0], source:absolute});
      assets.set(absolute, id);
    }
    return assets.get(absolute);
  }
  function wrap(x, length) {
    return ((x % length) + length) % length;
  }
  // Local X stations / half road widths are shared with the surveyed Blender
  // junctions. Offsets stage the demonstration; they are not municipal timings.
  const junctions=[
    {x:-93.475,half:5.6,offset:16,through:true},
    {x:.157,half:4.4,offset:13.5,through:false},
    {x:62.587,half:5.2,offset:17.5,through:false}
  ];
  // Only the western (Huílái) junction is a through road on both sides.
  const westCrossing=[{x:0,half:8,stop:13,offset:junctions[0].offset}];
  const mainColor=[2,1,0,0,0,0], sideColor=[0,0,0,2,1,0];
  function signalPhase(time,junction) {
    const t=wrap(time+junction.offset,22);
    if(t<9)return 0;       // main green
    if(t<11.5)return 1;    // main amber
    if(t<12.5)return 2;    // clear the junction before releasing cross traffic
    if(t<18.5)return 3;    // side green
    if(t<21)return 4;      // side amber
    return 5;
  }
  function moveVehicle(v,dt,time) {
    const brake=2.9, accel=1.65;
    const route=v.cross?westCrossing:junctions;
    const aspects=v.cross?sideColor:mainColor;
    let available=Infinity;
    for(const [i,j] of route.entries()){
      // x is station along the route; the bumper stops .55 m before the paint.
      const frontStop=j.x-v.dir*((j.stop??j.half+4.55)+.55+v.front);
      const gap=v.dir*(frontStop-v.x);
      if(gap<-.001||gap>=available)continue;
      const color=aspects[signalPhase(time,j)];
      // At amber, a vehicle too near to brake comfortably clears the junction.
      if(color===1&&v.speed>.2&&gap<v.speed*v.speed/(2*brake)+v.speed*.25)v.clear=i;
      if(color!==2&&v.clear!==i)available=Math.max(0,gap);
    }
    const target=Math.min(v.cruise,Math.sqrt(2*brake*available));
    const speed=Math.max(v.speed-brake*dt,Math.min(v.speed+accel*dt,target));
    const step=(v.speed+speed)*.5*dt;
    v.speed=available<=step+.015?0:speed;
    v.x+=v.dir*(v.speed===0&&available<=step+.015?available:step);
    if(v.clear>=0 && v.dir*(v.x-route[v.clear].x)>route[v.clear].half+v.front)v.clear=-1;
    const end=v.cross?114:175;
    const minMain = -195; // Past Huilai Rd (-93.475), vehicles turn along Huilai Rd rather than entering the Theater plaza.
    if(v.cross){
      if(Math.abs(v.x)>end){v.x=wrap(v.x+end,2*end)-end;v.clear=-1;}
    }else{
      if(v.x>end){v.x=minMain;v.clear=-1;}
      else if(v.x<minMain){v.x=end;v.clear=-1;}
    }
  }
  function mainRoadPose(v, baseYaw) {
    // At the Huilai Rd Sec. 2 T-junction (x = -93.475), turn vehicles cleanly onto
    // Huilai Rd (north/south along local Z) so no vehicle ever crosses the Theater plaza.
    const jx = junctions[0].x;
    const turnStart = jx + 5.6;
    if (v.x >= turnStart) return { x: v.x, z: v.lane, yaw: baseYaw };
    const distPast = turnStart - v.x;
    const turnDir = v.dir < 0 ? -1 : 1; // westbound bus turns north (-Z); eastbound enters from south (+Z)
    const huilaiX = jx + (turnDir < 0 ? 2.4 : -2.4);
    const radius = Math.max(2.5, Math.abs(turnStart - huilaiX));
    const arcLen = radius * Math.PI / 2;
    if (distPast < arcLen) {
      const a = distPast / radius;
      const px = turnStart - Math.sin(a) * radius;
      const pz = v.lane + turnDir * (1 - Math.cos(a)) * radius;
      const dx = -Math.cos(a) * v.dir;
      const dz = turnDir * Math.sin(a) * v.dir;
      return { x: px, z: pz, yaw: baseYaw + Math.atan2(-dz, dx) - (v.dir < 0 ? Math.PI : 0) };
    }
    const straight = distPast - arcLen;
    const pz = v.lane + turnDir * (radius + straight);
    const yawTurn = turnDir < 0 ? (v.dir < 0 ? Math.PI / 2 : -Math.PI / 2) : (v.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    return { x: huilaiX, z: pz, yaw: baseYaw + yawTurn };
  }

  // Each lamp is an instance in one unlit mesh. The six main-road housings
  // belong to the GLB. Add side-road heads at the same posts and illuminate
  // only the lens facing the corresponding approach.
  function mountSignals(T,parent) {
    const lensGeo=new T.CircleGeometry(.155,18), boxGeo=new T.BoxGeometry(1,1,1);
    const lamps=new T.MeshBasicMaterial({color:0xffffff,toneMapped:false});
    const housing=new T.MeshStandardMaterial({color:0x454e4d,roughness:.84});
    const heads=[],brackets=[];
    for(const [i,j] of junctions.entries()){
      for(const dir of [-1,1]){
        heads.push({i,side:false,x:j.x-dir*6-dir*.235,z:dir*3.45,dir,yaw:-dir*Math.PI/2});
        if(!j.through&&dir<0)continue;
        // Side-street traffic approaches from the shop side (local -Z);
        // Huílái Road also has the opposite approach on the park side.
        const postX=j.x+dir*6, sideX=j.x+dir*2.7, z=-dir*8.7;
        brackets.push([sideX,5.16,z,1.23,.53,.37],[(postX+sideX)*.5,5.37,z,Math.abs(postX-sideX),.12,.12]);
        heads.push({i,side:true,x:sideX,z:z-dir*.205,dir,yaw:dir>0?Math.PI:0});
      }
    }
    const lenses=new T.InstancedMesh(lensGeo,lamps,heads.length*3);
    const mounts=new T.InstancedMesh(boxGeo,housing,brackets.length);
    const pose=new T.Object3D();
    for(const [i,b] of brackets.entries()){
      pose.position.set(b[0],b[1],b[2]);pose.scale.set(b[3],b[4],b[5]);pose.updateMatrix();
      mounts.setMatrixAt(i,pose.matrix);
    }
    pose.scale.set(1,1,1);
    const dark=['#472522','#483a1d','#1e3932'].map(c=>new T.Color(c));
    const lit=['#ff4a37','#ffbe2e','#43ff9b'].map(c=>new T.Color(c));
    for(const [h,item] of heads.entries()){
      pose.rotation.y=item.yaw;
      for(let color=0;color<3;color++){
        const offset=(color-1)*.39*item.dir;
        pose.position.set(item.x-(item.side?offset:0),5.18,item.z+(item.side?0:offset));
        pose.updateMatrix();lenses.setMatrixAt(h*3+color,pose.matrix);
        lenses.setColorAt(h*3+color,dark[color]);
      }
    }
    lenses.name='Junction_signal_lenses';mounts.name='Side_signal_housings_and_brackets';
    parent.add(mounts,lenses);
    const phases=[-1,-1,-1];
    return {phases,update(time){
      let changed=false;
      for(const [i,j] of junctions.entries()){
        const phase=signalPhase(time,j);
        if(phases[i]===phase)continue;
        phases[i]=phase;changed=true;
        for(const [h,item] of heads.entries())if(item.i===i){
          const on=(item.side?sideColor:mainColor)[phase];
          for(let c=0;c<3;c++)lenses.setColorAt(h*3+c,(c===on?lit:dark)[c]);
        }
      }
      if(changed)lenses.instanceColor.needsUpdate=true;
    },dispose(){
      mounts.removeFromParent();lenses.removeFromParent();mounts.dispose();lenses.dispose();
      boxGeo.dispose();lensGeo.dispose();housing.dispose();lamps.dispose();
    }};
  }
  const walkRoute = { west: -55, east: 46, center: 10.6, radius: .5, ground: .161 };
  // Cumulative metres at each 1/24 of the refined walk cycle. Fit the
  // displacement to the left and right shoe soles during their support phases.
  const walkDistance = [
    0, .040809, .081780, .122759, .152710, .182639, .212476, .259801, .306561,
    .352594, .363883, .375334, .386913, .427721, .468693, .509672, .539623,
    .569552, .599388, .646713, .693474, .739507, .750796, .762247, .773825
  ];
  const walkCycleMetres = walkDistance.at(-1);

  function displacementAt(phase) {
    const frame = Math.max(0,Math.min(1,phase))*(walkDistance.length-1);
    const i = Math.min(Math.floor(frame),walkDistance.length-2);
    return walkDistance[i]+(walkDistance[i+1]-walkDistance[i])*(frame-i);
  }

  function commuterPose(model, travelled) {
    const {west,east,center,radius,ground} = walkRoute;
    const straight = east-west, turn = Math.PI*radius;
    const s = wrap(travelled,2*(straight+turn));
    let x,z,dx,dz;
    if (s < straight) {
      [x,z,dx,dz] = [west+s,center-radius,1,0];
    } else if (s < straight+turn) {
      const a = (s-straight)/radius-Math.PI/2;
      [x,z,dx,dz] = [east+radius*Math.cos(a),center+radius*Math.sin(a),-Math.sin(a),Math.cos(a)];
    } else if (s < 2*straight+turn) {
      [x,z,dx,dz] = [east-(s-straight-turn),center+radius,-1,0];
    } else {
      const a = (s-2*straight-turn)/radius+Math.PI/2;
      [x,z,dx,dz] = [west+radius*Math.cos(a),center+radius*Math.sin(a),-Math.sin(a),Math.cos(a)];
    }
    model.position.set(x,ground,z);
    // TW-G7 faces model -Z. Align that axis with the path tangent.
    model.rotation.y = Math.atan2(-dx,-dz);
  }
  function makeLampPoolBatch(T, parent, lampPositions) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    grad.addColorStop(0, 'rgba(255,212,138,0.62)');
    grad.addColorStop(0.45, 'rgba(255,194,104,0.34)');
    grad.addColorStop(0.80, 'rgba(245,172,82,0.10)');
    grad.addColorStop(1, 'rgba(245,172,82,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new T.CanvasTexture(canvas);
    const geo = new T.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new T.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0, depthWrite: false,
      blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3
    });
    const list = lampPositions && lampPositions.length ? lampPositions : [];
    const mesh = new T.InstancedMesh(geo, mat, Math.max(1, list.length));
    mesh.name = 'Park_streetlamp_road_pools';
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    mesh.visible = false;
    const dummy = new T.Object3D();
    list.forEach(([lx, ly], i) => {
      // Blender (x, y, z) -> glTF Y-up (x, z, -y)
      dummy.position.set(lx, 0.068, -ly);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(11.5, 1, 10.5);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
    parent.add(mesh);
    return {
      mesh, mat,
      setGlow(v) {
        mat.opacity = v * 0.92;
        mesh.visible = v > 0.01 && list.length > 0;
      },
      dispose() {
        mesh.removeFromParent(); mesh.dispose(); geo.dispose(); mat.dispose(); tex.dispose();
      }
    };
  }
  function makeVehicleLightsBatch(T, parent) {
    // 1) Headlight & taillight glowing dots + 2) Ground headlight throw cones
    const dotGeo = new T.BoxGeometry(0.18, 0.14, 0.34);
    const headMat = new T.MeshBasicMaterial({ color: '#fff4d4', transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const tailMat = new T.MeshBasicMaterial({ color: '#ff3428', transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const headMesh = new T.InstancedMesh(dotGeo, headMat, 12);
    const tailMesh = new T.InstancedMesh(dotGeo, tailMat, 12);
    headMesh.name = 'Park_vehicle_headlights'; headMesh.frustumCulled = false; headMesh.renderOrder = 4; headMesh.visible = false;
    tailMesh.name = 'Park_vehicle_taillights'; tailMesh.frustumCulled = false; tailMesh.renderOrder = 4; tailMesh.visible = false;

    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(8, 32, 2, 34, 32, 32);
    g.addColorStop(0, 'rgba(255,244,210,0.58)');
    g.addColorStop(0.55, 'rgba(255,232,175,0.22)');
    g.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(4, 24); ctx.lineTo(62, 6); ctx.lineTo(62, 58); ctx.lineTo(4, 40); ctx.closePath(); ctx.fill();
    const beamTex = new T.CanvasTexture(c);
    const beamGeo = new T.PlaneGeometry(1, 1);
    beamGeo.rotateX(-Math.PI / 2);
    beamGeo.translate(0.5, 0, 0); // stretches along +X forward
    const beamMat = new T.MeshBasicMaterial({
      map: beamTex, transparent: true, opacity: 0, depthWrite: false,
      blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3
    });
    const beamMesh = new T.InstancedMesh(beamGeo, beamMat, 6);
    beamMesh.name = 'Park_vehicle_headlight_cones'; beamMesh.frustumCulled = false; beamMesh.renderOrder = 3; beamMesh.visible = false;

    parent.add(headMesh, tailMesh, beamMesh);
    const dummy = new T.Object3D();
    let glow = 0;
    return {
      reset() { headMesh.count = 0; tailMesh.count = 0; beamMesh.count = 0; },
      addVehicle(x, z, yaw, halfLen, halfWidth, hY = 0.72, beamLen = 11.5) {
        const cs = Math.cos(yaw), sn = Math.sin(yaw);
        // Local forward in E8 glTF space is (+cos(yaw), -sin(yaw)) in (x, z)
        const fx = cs, fz = -sn, rx = sn, rz = cs;
        for (const side of [-1, 1]) {
          // Headlights (front)
          dummy.position.set(x + fx * halfLen + rx * halfWidth * side, hY, z + fz * halfLen + rz * halfWidth * side);
          dummy.rotation.set(0, yaw, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
          if (headMesh.count < 12) headMesh.setMatrixAt(headMesh.count++, dummy.matrix);
          // Taillights (rear)
          dummy.position.set(x - fx * halfLen + rx * halfWidth * side, hY, z - fz * halfLen + rz * halfWidth * side);
          dummy.rotation.set(0, yaw, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
          if (tailMesh.count < 12) tailMesh.setMatrixAt(tailMesh.count++, dummy.matrix);
        }
        // Headlight throw cone projected on road surface ahead of bumper
        if (beamMesh.count < 6) {
          dummy.position.set(x + fx * (halfLen - 0.1), 0.072, z + fz * (halfLen - 0.1));
          dummy.rotation.set(0, yaw, 0); dummy.scale.set(beamLen, 1, halfWidth * 4.4); dummy.updateMatrix();
          beamMesh.setMatrixAt(beamMesh.count++, dummy.matrix);
        }
      },
      commit() {
        headMesh.instanceMatrix.needsUpdate = true;
        tailMesh.instanceMatrix.needsUpdate = true;
        beamMesh.instanceMatrix.needsUpdate = true;
      },
      setGlow(v) {
        glow = v;
        const on = v > 0.01;
        headMat.opacity = Math.min(1, v * 1.05);
        tailMat.opacity = Math.min(1, v * 1.05);
        beamMat.opacity = v * 0.78;
        headMesh.visible = tailMesh.visible = beamMesh.visible = on;
      },
      dispose() {
        for (const m of [headMesh, tailMesh, beamMesh]) { m.removeFromParent(); m.dispose(); }
        dotGeo.dispose(); headMat.dispose(); tailMat.dispose();
        beamGeo.dispose(); beamMat.dispose(); beamTex.dispose();
      }
    };
  }
  function makeContactShadowBatch(T, parent) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(10,16,20,0.74)');
    grad.addColorStop(0.52, 'rgba(12,18,22,0.44)');
    grad.addColorStop(0.82, 'rgba(14,20,24,0.14)');
    grad.addColorStop(1, 'rgba(14,20,24,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new T.CanvasTexture(canvas);
    const geo = new T.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new T.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    const mesh = new T.InstancedMesh(geo, mat, 10);
    mesh.name = 'Vehicle_and_pedestrian_contact_shadows';
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.count = 0;
    parent.add(mesh);
    const dummy = new T.Object3D();
    return {
      mesh,
      reset() { mesh.count = 0; },
      put(x, y, z, sx, sz, ry = 0) {
        if (mesh.count >= 10) return;
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, ry, 0);
        dummy.scale.set(sx, 1, sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(mesh.count++, dummy.matrix);
      },
      commit() { mesh.instanceMatrix.needsUpdate = true; },
      dispose() {
        mesh.removeFromParent();
        mesh.dispose();
        geo.dispose();
        mat.dispose();
        tex.dispose();
      }
    };
  }
  function localToLngLat(x, y) {
    const east = sin*x - cos*y, north = cos*x + sin*y;
    return [anchor[0] + east / (6371008.8 * Math.cos(latitude) * rad),
      anchor[1] + north / (6371008.8 * rad)];
  }
  function lngLatToLocalXZ(lng, lat) {
    const east = (lng - anchor[0]) * (6371008.8 * Math.cos(latitude) * rad);
    const north = (lat - anchor[1]) * (6371008.8 * rad);
    const x = sin * east + cos * north;
    const y = -cos * east + sin * north;
    return { x, z: -y };
  }
  function makeSwayingSignsBatch(T, parent) {
    const stations = [
      { x: -74, z: -10.8, y: 4.35, color: '#395750' },
      { x: -52, z: -10.8, y: 4.55, color: '#6b5344' },
      { x: -30, z: -10.8, y: 4.35, color: '#78634a' },
      { x: -11, z: -10.8, y: 4.45, color: '#465d5c' },
      { x:  16, z: -10.8, y: 4.40, color: '#5c4b3c' },
      { x:  36, z: -10.8, y: 4.55, color: '#3d5852' },
      { x:  54, z: -10.8, y: 4.35, color: '#4b5c62' }
    ];
    const geo = new T.BoxGeometry(0.14, 1.35, 1.55);
    // Pivot around top mounting bracket (y = +0.675) so signs swing naturally like real hanging signs
    geo.translate(0, -0.675, 0);
    const mat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.15 });
    const mesh = new T.InstancedMesh(geo, mat, stations.length);
    mesh.name = 'Arcade_projecting_signs';
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    const dummy = new T.Object3D();
    const col = new T.Color();
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      dummy.position.set(s.x, s.y + 0.675, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      col.set(s.color);
      mesh.setColorAt(i, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    parent.add(mesh);
    let maxSwayRad = 0;
    return {
      mesh,
      update(blast, elapsedSec) {
        maxSwayRad = 0;
        for (let i = 0; i < stations.length; i++) {
          const s = stations[i];
          let swayZ = 0, swayX = 0;
          if (blast && elapsedSec > 0 && elapsedSec < 2.6) {
            const dist = Math.hypot(s.x - blast.x, s.z - blast.z);
            const delay = Math.min(0.75, Math.max(0.16, dist / 155));
            const localT = elapsedSec - delay;
            if (localT > 0) {
              const falloff = Math.max(0.35, 1 - dist / 460);
              const env = Math.exp(-localT * 1.9) * Math.min(1, localT / 0.08);
              swayZ = Math.sin(localT * (10.5 + (i % 3) * 1.6)) * 0.72 * env * falloff;
              swayX = Math.cos(localT * (8.2 + (i % 2) * 1.4)) * 0.24 * env * falloff;
              maxSwayRad = Math.max(maxSwayRad, Math.abs(swayZ));
            }
          }
          dummy.position.set(s.x, s.y + 0.675, s.z);
          dummy.rotation.set(swayX, 0, swayZ);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      },
      getMaxSway() { return +maxSwayRad.toFixed(4); },
      dispose() {
        mesh.removeFromParent(); mesh.dispose(); geo.dispose(); mat.dispose();
      }
    };
  }
  function geographicRing(points) {
    const ring = points.map(([x,y]) => localToLngLat(x,y));
    if (ring.at(-1)[0] !== ring[0][0] || ring.at(-1)[1] !== ring[0][1]) ring.push(ring[0]);
    return [ring];
  }
  function fitBuildings(mesh, separateFootprints) {
    const original=mesh.geometry, copy=original.clone(), pos=copy.attributes.position;
    copy.computeBoundingBox();
    const lowest=copy.boundingBox.min.y, highest=copy.boundingBox.max.y;
    if (highest<=roofLimit || highest===lowest) {copy.dispose(); return ()=>{};}
    // The OSM batch stores the shell and separate strips of glazing for each
    // footprint. Its vertical wall triangles pair a base edge with the roof.
    const walls=[];
    if (separateFootprints) {
      const index=copy.index;
      for (let i=0;i<index.count;i+=3) {
        const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)];
        const base=ids.filter(id=>pos.getY(id)<lowest+.02);
        if (base.length!==2) continue;
        const top=Math.max(...ids.map(id=>pos.getY(id)));
        if (top<lowest+1) continue;
        const x=pos.getX(base[0]), z=pos.getZ(base[0]);
        const dx=pos.getX(base[1])-x, dz=pos.getZ(base[1])-z;
        const lengthSq=dx*dx+dz*dz;
        if(lengthSq) walls.push({x,z,dx,dz,lengthSq,top,
          xmin:x+Math.min(0,dx)-.1,xmax:x+Math.max(0,dx)+.1,
          zmin:z+Math.min(0,dz)-.1,zmax:z+Math.max(0,dz)+.1});
      }
    }
    for (let i=0;i<pos.count;i++) {
      const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
      let roof=highest, closest=Infinity;
      for (const w of walls) {
        if (y>w.top+.02 || x<w.xmin || x>w.xmax || z<w.zmin || z>w.zmax) continue;
        const t=Math.max(0,Math.min(1,((x-w.x)*w.dx+(z-w.z)*w.dz)/w.lengthSq));
        const d=(x-w.x-t*w.dx)**2+(z-w.z-t*w.dz)**2;
        if (d<.0001 && Math.abs(y-w.top)<.02) {roof=w.top; break;}
        if (d<closest) {closest=d; roof=w.top;}
      }
      // Preserve low-rise footprints and their differences in height. Scale
      // taller shells, including the windows belonging to each shell, as a unit.
      const target=separateFootprints && roof>9
        ? 9+(roof-9)*(roofLimit-9)/(highest-9)
        : Math.min(roofLimit,roof);
      pos.setY(i,Math.min(roofLimit,lowest+(y-lowest)*(target-lowest)/(roof-lowest)));
    }
    pos.needsUpdate=true;
    copy.computeVertexNormals(); copy.computeBoundingBox(); copy.computeBoundingSphere();
    mesh.geometry=copy;
    return ()=>{mesh.geometry=original; copy.dispose();};
  }
  function trimBackdrop(road) {
    // The Blender studio backdrop is a single 1400 × 1250 m box. Keep every road,
    // park, sidewalk and crossing, exposing the actual aerial image beyond them.
    const original = road.geometry, indices = original.index, pos = original.attributes.position;
    const backdrop = i => Math.abs(pos.getX(i)) > 650 && Math.abs(pos.getZ(i)) > 600;
    const kept = [];
    for (let i=0; i<indices.count; i+=3) {
      const a=indices.getX(i), b=indices.getX(i+1), c=indices.getX(i+2);
      if (!(backdrop(a) && backdrop(b) && backdrop(c))) kept.push(a,b,c);
    }
    if (indices.count - kept.length !== 36) throw new Error('街廓底板與來源網格不符');
    const replacement = original.clone();
    replacement.setIndex(kept);
    road.geometry = replacement;
    return () => {road.geometry=original; replacement.dispose();};
  }
  class E8CityStreet {
    constructor(e8, {height=window.MineTerrain?.height ?? 0, minZoom=14,
      assetUrl='street/park-edge.glb?v=all-in-1', onStatus, skins={}}={}) {
      this.e8=e8; this.height=height; this.minZoom=minZoom; this.onStatus=onStatus;
      this.context=e8.getNativeContext();
      this.map=this.context.maplibre.map;
      const {LngLatBounds}=this.context.maplibre.maplibregl;
      this.trafficBounds=new LngLatBounds();
      for(const x of [-175,175]) for(const y of [-30,30])
        this.trafficBounds.extend(localToLngLat(x,y));
      this.items=[]; this.models={}; this.parts={}; this.cleanup=[];
      this.clock=0; this.last=0; this.status='loading'; this.object=null;
      this.blast=null; this.lastBlastDiag={ active:false, maxVehicleBounce:0, maxSignSway:0, reactingVehicles:0 };
      this.traffic=[
        {kind:'bus',dir:-1,x:23,lane:-2.7,front:5.615,cruise:5.6,speed:3.0,clear:-1},
        {kind:'sedan',dir:1,x:-15,lane:3.1,front:2.385,cruise:6.4,speed:2.3,clear:-1},
        {kind:'taxi',dir:1,x:21,lane:5.95,front:2.312,cruise:7.1,speed:5.5,clear:-1},
        {kind:'cross',cross:true,dir:1,x:-25,lane:junctions[0].x-2.15,front:2.31,cruise:5.5,speed:3.5,clear:-1}
      ];
      this.commuterTravel=28; this.commuterPhase=null;
      this.reduced=!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      this.frame=()=>this.renderFrame();
      this.end=()=>this.destroy();
      this.wake=()=>{this.last=0; this.map.triggerRepaint();};
      document.addEventListener('visibilitychange',this.wake);
      this.e8.attachEvent('destroy',this.end);
      // The four districts also await these same assets to borrow the near-view tree.
      this.detailsReady=new Promise(resolve=>{this.requestDetails=resolve;}).then(()=>
        this.status==='ready'?this.loadDetails(skins):[]);
      this.ready=this.start(assetUrl);
    }
    async mount(key,url,marker) {
      const item=new dgModel({assetId:register(url),longitude:anchor[0],latitude:anchor[1],
        altitude:this.height,heading:heading/rad,scale:1,pickable:false});
      this.items.push(item);
      this.e8.addItem(item);
      await item.ready;
      if (this.status==='destroyed') throw new Error('街廓已關閉');
      // dgModel and native extensions are siblings under the same E8 world.
      // Match only the instance containing the named GLB node in this scene.
      let model;
      this.context.three.scene.traverse(node=>{
        if (!model && node.name===marker && !claimed.has(node.parent)) model=node.parent;
      });
      if (!model) throw new Error('找不到模型節點 '+marker);
      claimed.add(model);
      this.models[key]={item,model};
      return model;
    }
    async start(url) {
      try {
        this.object=await this.mount('street',url,'Roads_crossings_and_sidewalks');
        this.cleanup.push(trimBackdrop(this.object.getObjectByName('Roads_crossings_and_sidewalks')));
        this.cleanup.push(fitBuildings(this.object.getObjectByName('OSM_building_footprints_and_facade_bands'),true));
        this.cleanup.push(fitBuildings(this.object.getObjectByName('Arcades_balconies_glazing_and_shops'),false));
        this.bus=this.object.getObjectByName('Bus');
        this.car=this.object.getObjectByName('Car');
        this.crossCar=this.car.clone();
        this.crossCar.name='Huilai_cross_street_car';
        this.object.add(this.crossCar);
        this.cleanup.push(()=>this.crossCar.removeFromParent());
        this.signals=mountSignals(this.context.three.THREE,this.object);
        this.cleanup.push(()=>this.signals.dispose());
        this.contactShadows=makeContactShadowBatch(this.context.three.THREE,this.object);
        this.cleanup.push(()=>this.contactShadows.dispose());
        this.vehicleLights=makeVehicleLightsBatch(this.context.three.THREE,this.object);
        this.cleanup.push(()=>this.vehicleLights.dispose());
        const bulbs=this.object.getObjectByName('Park_streetlamp_bulbs');
        const lampPos=bulbs?.userData?.lamp_positions?JSON.parse(bulbs.userData.lamp_positions):[];
        this.lampPools=makeLampPoolBatch(this.context.three.THREE,this.object,lampPos);
        this.cleanup.push(()=>this.lampPools.dispose());
        this.swayingSigns=makeSwayingSignsBatch(this.context.three.THREE,this.object);
        this.cleanup.push(()=>this.swayingSigns.dispose());
        this.lightNodes={
          bulbs,
          arcade:this.object.getObjectByName('Arcade_warm_recessed_lights'),
          theatreGlow:this.object.getObjectByName('National_Taichung_Theatre_lobby_glow'),
          shopInsets:this.object.getObjectByName('Frontage_door_and_display_insets'),
          treeShade:this.object.getObjectByName('Park_dappled_shade_decals'),
          winEarly:this.object.getObjectByName('Frontage_night_windows_early'),
          winMid:this.object.getObjectByName('Frontage_night_windows_mid'),
          winLate:this.object.getObjectByName('Frontage_night_windows_late'),
        };
        if (this.pendingLighting) this.setLightingState(this.pendingLighting);
        else this.setLightingState({ nightFactor: 0, lampGlow: 0, carLights: 0, shopGlow: 0.2, winEarly: 0, winMid: 0, winLate: 0 });
        this.walkers=[0,1,2].map(i=>({
          body:this.object.getObjectByName('Walker_'+i),
          legs:[0,1].map(j=>this.object.getObjectByName('Leg'+i+j)),
          arms:[0,1].map(j=>this.object.getObjectByName('Arm'+i+j))
        }));
        this.status='ready';
        this.context.three.on('preRender',this.frame);
        this.updateActors();
        this.map.triggerRepaint();
        this.onStatus?.('夏綠地街廓已對位','ready');
        return true;
      } catch(error) {
        if (this.status!=='destroyed') {
          this.release();
          this.status='unavailable'; this.error=error;
          this.onStatus?.('夏綠地街廓載入失敗','warning');
          console.warn('[E8CityStreet]',error);
        }
        return false;
      }
    }
    async loadDetails(skins) {
      const results=await Promise.allSettled(sources.map(async ([key,path,marker])=>{
        const model=await this.mount(key,skins[key] ?? path,marker);
        if (this.status!=='ready') throw new Error('街廓已關閉');
        if (key==='trees') this.placeTrees(model);
        if (key==='commuter') {
          this.walkPhase=model.getObjectByName('MineWalkPhase');
          commuterPose(model,this.commuterTravel);
        }
        this.updateActors();
        this.map.triggerRepaint();
      }));
      return results.map((result,i)=>{
        const key=sources[i][0];
        if (result.status==='rejected' && this.status==='ready')
          console.warn('[E8CityStreet]',key,result.reason);
        return {asset:key,loaded:result.status==='fulfilled'};
      });
    }
    placeTrees(model) {
      // Plant the supplemental row on the park side, leaving crossings and the
      // modeled avenue trees clear. All clones borrow the SDK template resources.
      const original=model.getObjectByName('tree_umbrella_canopy');
      const stations=[-63,-43,-23,-3,17,37,57,77];
      for (const [i,x] of stations.entries()) {
        const tree=i===0 ? original : original.clone();
        tree.position.set(x,.22,24.5+(i%2)*1.4);
        tree.rotation.y=i*1.83;
        tree.scale.setScalar(.91+.045*(i%4));
        if(i) {model.add(tree); this.cleanup.push(()=>tree.removeFromParent());}
      }
    }
    triggerBlastReaction(lngLat, startMs = performance.now()) {
      if (!Array.isArray(lngLat) || lngLat.length < 2) return;
      const local = lngLatToLocalXZ(lngLat[0], lngLat[1]);
      this.blast = { x: local.x, z: local.z, startMs };
      this.map.triggerRepaint();
    }
    clearBlastReaction() {
      this.blast = null;
      this.lastBlastDiag = { active: false, maxVehicleBounce: 0, maxSignSway: 0, reactingVehicles: 0 };
      if (this.status === 'ready') this.updateActors();
      this.map.triggerRepaint();
    }
    blastDiagnostics() {
      return { ...this.lastBlastDiag };
    }
    vehicleBounce(vx, vz, isBus, elapsedSec) {
      if (!this.blast || this.reduced || elapsedSec <= 0 || elapsedSec > 2.45) return { dx: 0, dz: 0, y: 0, rx: 0, rz: 0 };
      const diffX = vx - this.blast.x, diffZ = vz - this.blast.z;
      const dist = Math.hypot(diffX, diffZ) || 1;
      const delay = Math.min(0.62, Math.max(0.10, dist / 180));
      const localT = elapsedSec - delay;
      if (localT <= 0 || localT > 1.75) return { dx: 0, dz: 0, y: 0, rx: 0, rz: 0 };
      const u = localT / 1.75;
      const falloff = Math.max(0.38, 1 - dist / 580);
      // Violent radial blast launch + multi-bounce tumble, returning cleanly to 0 at end
      const amp = (isBus ? 4.2 : 9.8) * falloff;
      const arc = Math.abs(Math.sin(u * Math.PI * 1.65)) * Math.exp(-u * 1.85);
      const y = amp * arc;
      const push = (isBus ? 4.5 : 11.5) * falloff * Math.sin(u * Math.PI) * Math.exp(-u * 0.9);
      const dx = (diffX / dist) * push;
      const dz = (diffZ / dist) * push;
      const rx = Math.sin(u * Math.PI * 3.1) * Math.exp(-u * 1.9) * (isBus ? 0.52 : 1.65) * falloff;
      const rz = Math.cos(u * Math.PI * 3.5) * Math.exp(-u * 1.9) * (isBus ? 0.42 : 1.35) * falloff;
      return { dx, dz, y, rx, rz };
    }
    updateActors() {
      const t=this.clock;
      const [bus,car,cab,cross]=this.traffic;
      this.signals.update(t);
      const blastSec = this.blast ? Math.max(0, (performance.now() - this.blast.startMs) / 1000) : 0;
      const busPose=mainRoadPose(bus,Math.PI);
      const carPose=mainRoadPose(car,0);
      const cabPose=mainRoadPose(cab,0);
      const bBus=this.vehicleBounce(busPose.x,busPose.z,true,blastSec);
      const bCar=this.vehicleBounce(carPose.x,carPose.z,false,blastSec);
      const bCab=this.vehicleBounce(cabPose.x,cabPose.z,false,blastSec);
      const bCross=this.vehicleBounce(cross.lane,cross.x,false,blastSec);
      this.bus.position.set(busPose.x+bBus.dx,.035+bBus.y,busPose.z+bBus.dz);
      this.bus.rotation.set(bBus.rx,busPose.yaw,bBus.rz);
      this.car.position.set(carPose.x+bCar.dx,.035+bCar.y,carPose.z+bCar.dz);
      this.car.rotation.set(bCar.rx,carPose.yaw,bCar.rz);
      this.crossCar.position.set(cross.lane+bCross.dx,.035+bCross.y,cross.x+bCross.dz);
      this.crossCar.rotation.set(bCross.rx,-Math.PI/2,bCross.rz);
      const sedan=this.models.sedan?.model, taxi=this.models.taxi?.model;
      if (sedan) {sedan.position.set(carPose.x+bCar.dx,.035+bCar.y,carPose.z+bCar.dz); sedan.rotation.set(bCar.rx,carPose.yaw-Math.PI/2,bCar.rz);}
      if (taxi) {taxi.position.set(cabPose.x+bCab.dx,.035+bCab.y,cabPose.z+bCab.dz); taxi.rotation.set(bCab.rx,cabPose.yaw-Math.PI/2,bCab.rz);}
      this.swayingSigns?.update(this.reduced ? null : this.blast, blastSec);
      const bounces=[bBus.y,bCar.y,bCab.y,bCross.y];
      this.lastBlastDiag={
        active: !!(this.blast && blastSec < 2.6),
        maxVehicleBounce: +Math.max(0,...bounces).toFixed(3),
        maxSignSway: this.swayingSigns?.getMaxSway() ?? 0,
        reactingVehicles: bounces.filter(v => v > 0.02).length
      };
      if (this.contactShadows) {
        this.contactShadows.reset();
        const sh = b => Math.max(0.62, 1 - b * 0.22);
        this.contactShadows.put(busPose.x,.058,busPose.z,12.2*sh(bBus.y),3.25*sh(bBus.y),busPose.yaw-Math.PI);
        this.contactShadows.put(carPose.x,.058,carPose.z,5.3*sh(bCar.y),2.35*sh(bCar.y),carPose.yaw);
        this.contactShadows.put(cabPose.x,.058,cabPose.z,5.2*sh(bCab.y),2.30*sh(bCab.y),cabPose.yaw);
        this.contactShadows.put(cross.lane,.058,cross.x,5.2*sh(bCross.y),2.30*sh(bCross.y),-Math.PI/2);
      }
      if (this.vehicleLights) {
        this.vehicleLights.reset();
        this.vehicleLights.addVehicle(busPose.x,busPose.z,busPose.yaw,5.55,0.92,0.88,14.0);
        this.vehicleLights.addVehicle(carPose.x,carPose.z,carPose.yaw,2.28,0.68,0.66,10.5);
        this.vehicleLights.addVehicle(cabPose.x,cabPose.z,cabPose.yaw,2.24,0.66,0.65,10.5);
        this.vehicleLights.addVehicle(cross.lane,cross.x,-Math.PI/2,2.24,0.66,0.65,10.5);
        this.vehicleLights.commit();
      }
      for(const [i,p] of this.walkers.entries()) {
        const time=t*(.93+.1*i)+[30,45,55][i], phase=wrap(time,250), reverse=phase>=125;
        const x=-57+(reverse?250-phase:phase);
        const distance=Math.min(Math.abs(x-.157)-4.4,Math.abs(x-62.587)-5.2);
        const ground=i===2?.055+.115*Math.min(1,Math.max(0,distance/.52)):.17;
        const pz=i===2?-10.7:9+i*.52;
        p.body.position.set(x,ground,pz);
        p.body.rotation.y=reverse?Math.PI:0;
        this.contactShadows?.put(x,ground+.018,pz,1.15,1.15,0);
        const stride=Math.sin(time*5.35+i*.79);
        for (let j=0;j<2;j++) {
          const sign=j?-1:1;
          p.legs[j].rotation.z=sign*stride*.40;
          p.arms[j].rotation.z=-sign*stride*.26;
        }
      }
      const commuter=this.models.commuter?.model;
      if (commuter && this.contactShadows) {
        this.contactShadows.put(commuter.position.x,commuter.position.y+.02,commuter.position.z,1.25,1.25,0);
      }
      this.contactShadows?.commit();
    }
    updateCommuter(model) {
      const phase=this.walkPhase.position.x;
      if (this.commuterPhase!==null) {
        const delta=wrap(phase-this.commuterPhase,1);
        // Ignore a discontinuity when an animation or suspended tab restarts.
        if (delta<.35) {
          const advance=displacementAt(phase)-displacementAt(this.commuterPhase);
          this.commuterTravel+=phase<this.commuterPhase ? advance+walkCycleMetres : advance;
        }
      }
      this.commuterPhase=phase;
      commuterPose(model,this.commuterTravel);
    }
    advance(seconds) {
      // Substeps preserve a complete stop even on a slow frame. Visibility and
      // reduced-motion changes reset the frame clock instead of fast-forwarding.
      while(seconds>.000001){
        const dt=Math.min(seconds,.05);
        for(const v of this.traffic)moveVehicle(v,dt,this.clock);
        this.clock+=dt;seconds-=dt;
      }
    }
    renderFrame() {
      if (this.status!=='ready') return;
      const zoom=this.map.getZoom(), visible=zoom>=this.minZoom, showDetails=visible && zoom>=16;
      if (showDetails && !document.hidden && this.requestDetails) {
        this.requestDetails();
        this.requestDetails=null;
      }
      const inView=visible && this.map.getBounds().intersects(this.trafficBounds);
      const blastActive=!!(this.blast && !this.reduced && (performance.now()-this.blast.startMs)<2650);
      const animate=(inView || blastActive) && !this.reduced && !document.hidden;
      for (const [key,{model}] of Object.entries(this.models)) {
        model.visible=(key==='street')?visible:showDetails;
      }
      this.car.visible=!showDetails || !this.models.sedan;
      const person=this.models.commuter;
      const walk=!!(animate && person?.model.visible && this.walkPhase);
      if (person && this.walking!==walk) {
        if (walk) person.item.playAnimation('walk');
        else if (this.walking) person.item.pauseAnimation();
        this.walking=walk;
        this.commuterPhase=null;
      }
      if (walk) this.updateCommuter(person.model);
      if (!animate) {this.last=0; return;}
      const now=performance.now();
      if (this.last) this.advance(Math.min((now-this.last)/1000,.25));
      this.last=now; this.updateActors();
      this.map.triggerRepaint();
    }
    footprintMask() {
      if (!this.mask) this.mask=fetch(new URL('street/footprints.json',document.baseURI)).then(async response=>{
        if (!response.ok) throw new Error('街廓建物外框 '+response.status);
        const records=await response.json();
        const rings=records.filter(r=>r.ring?.length>=3).map(r=>geographicRing(r.ring));
        const shops=this.object?.getObjectByName('Arcades_balconies_glazing_and_shops');
        const frontage=shops?.userData.frontage_rings;
        if(frontage){
          for(const ring of typeof frontage==='string'?JSON.parse(frontage):frontage)rings.push(geographicRing(ring));
        }else{
          for (const x of JSON.parse(shops?.userData.shop_x || '[]'))
            rings.push(geographicRing([[x-4.52,11],[x+4.52,11],[x+4.52,22],[x-4.52,22]]));
        }
        return {type:'MultiPolygon',coordinates:rings};
      });
      return this.mask;
    }
    setLightingState(state) {
      this.pendingLighting = state;
      if (!this.lightNodes) return;
      const { nightFactor = 0, lampGlow = 0, carLights = 0, shopGlow = 0, winEarly = 0, winMid = 0, winLate = 0 } = state;
      const n = this.lightNodes;
      const setEmissive = (obj, factor, maxIntensity = 1.4, hideOff = true) => {
        if (!obj) return;
        obj.visible = !hideOff || factor > 0.01;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          if ('emissiveIntensity' in m) m.emissiveIntensity = factor * maxIntensity;
          if (hideOff) { m.transparent = true; m.opacity = Math.min(1, factor); }
        }
      };
      setEmissive(n.bulbs, lampGlow, 1.85, false);
      setEmissive(n.arcade, 0.25 + shopGlow * 1.15, 1.25, false);
      setEmissive(n.theatreGlow, 0.16 + shopGlow * 0.68, 0.85, false);
      setEmissive(n.winEarly, winEarly, 1.35, true);
      setEmissive(n.winMid, winMid, 1.35, true);
      setEmissive(n.winLate, winLate, 1.35, true);
      if (n.shopInsets?.material) {
        const sm = n.shopInsets.material;
        if (sm.map && !sm.emissiveMap) { sm.emissiveMap = sm.map; sm.emissive = new this.context.three.THREE.Color('#ffe2b0'); sm.needsUpdate = true; }
        sm.emissiveIntensity = shopGlow * 0.72;
      }
      if (n.treeShade?.material) {
        n.treeShade.visible = nightFactor < 0.85;
        n.treeShade.material.opacity = Math.max(0, 1 - nightFactor * 1.25);
      }
      this.lampPools?.setGlow(lampGlow);
      this.vehicleLights?.setGlow(carLights);
    }
    setReducedMotion(value) {this.reduced=!!value; this.wake();}
    setHeight(value) {
      if (!Number.isFinite(value) || value===this.height) return;
      this.height=value;
      for (const item of this.items) item.setPosition(...anchor,value);
      this.wake();
    }
    release() {
      this.requestDetails?.();
      this.requestDetails=null;
      this.context.three.off('preRender',this.frame);
      for (const clean of this.cleanup.splice(0)) clean();
      for (const item of this.items.splice(0)) this.e8.removeItem(item);
      this.models={}; this.object=null;
    }
    destroy() {
      if (this.status==='destroyed') return;
      this.status='destroyed';
      document.removeEventListener('visibilitychange',this.wake);
      this.e8.detachEvent('destroy',this.end);
      this.release();
    }
  }
  window.E8CityStreet=E8CityStreet;
})();
