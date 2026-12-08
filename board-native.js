/* Application-owned Three r178 geometry. All dimensions below are local metres
   on the E8 west/south/up frame. Neither canvas nor camera is owned here. */
(() => {
  'use strict';
  const defaultBounds = { west:120.6355, east:120.6497, south:24.1558, north:24.1688 };
  const elevation = 22;
  const openDuration = 390;
  const blastDuration = 2500;
  const stillHitDuration = 900;
  const maxActiveShards = 340;
  const maxFacadeDebris = 64;
  const maxSignDebris = 20;
  const maxCarDebris = 18;
  const maxFlyingCars = 12;
  const maxFlyingScooters = 24;
  const maxHouseChunks = 32;
  const maxCraterRim = 28;
  const maxFireSparks = 76;
  const maxDustPuffs = 54;
  const maxCloudCore = 40;
  const maxCloudMid = 76;
  const maxCloudTop = 48;
  const radians = Math.PI/180;
  const glyphSampleMs=200, glyphTurnCos=Math.cos(4*radians);
  const northing = lat => Math.asinh(Math.tan(lat*radians));
  const latitudeAt = y => Math.atan(Math.sinh(y))/radians;
  const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
  const lerp = (a,b,t) => a+(b-a)*t;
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
  // Low-poly reusable street blast debris & volumetric cloud geometries
  // (matching street/build_blast_debris.py archetypes for zero-latency InstancedMesh batching).
  function makeFacadeSlabGeo(T) {
    const pts = [[-.56,-.34],[.48,-.38],[.62,.14],[.24,.42],[-.44,.36],[-.60,.02]];
    return makeBeveledGlassGeo(T, pts, .19, .93);
  }
  function makeSignPanelGeo(T) {
    const pts = [[-.64,-.24],[.64,-.24],[.64,.24],[-.64,.24]];
    return makeBeveledGlassGeo(T, pts, .09, .92);
  }
  function makeCarPartGeo(T) {
    const pts = [[-.54,-.16],[.0,-.24],[.54,-.15],[.46,.16],[.0,.10],[-.48,.16]];
    return makeBeveledGlassGeo(T, pts, .11, .90);
  }
  function makeCloudPuffGeo(T) {
    const geo = new T.IcosahedronGeometry(1, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const len = Math.hypot(x, y, z) || 1;
      const nx = x / len, ny = y / len, nz = z / len;
      const lobe = 1.0 + 0.19 * Math.sin(nx * 4.4 + 0.7) * Math.cos(ny * 3.9) + 0.14 * Math.cos(nz * 4.6 - 0.5);
      pos.setXYZ(i, x * lobe * 1.10, y * lobe * 1.06, z * lobe * 0.88);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }
  // Sculpted 3D volumetric smoke/dust shader for InstancedMesh:
  // Top sunlit/moonlit highlight + dark shadowed smoke folds + warm amber blast underglow!
  function makeVolumetricSmokeMat(T, { topColor, shadowColor, glowColor, opacity = 0.88, glowStrength = 0.35 }) {
    const mat = new T.ShaderMaterial({
      uniforms: {
        uTop: { value: new T.Color(topColor) },
        uShadow: { value: new T.Color(shadowColor) },
        uGlow: { value: new T.Color(glowColor) },
        uOpacity: { value: opacity },
        uGlowStrength: { value: glowStrength }
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vLocalPos;
        void main() {
          vNormal = normalize(mat3(instanceMatrix) * normal);
          vLocalPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uShadow;
        uniform vec3 uGlow;
        uniform float uOpacity;
        uniform float uGlowStrength;
        varying vec3 vNormal;
        varying vec3 vLocalPos;
        void main() {
          vec3 n = normalize(vNormal);
          // Sunlit/sky upper-right hemisphere shading (Z is up in E8 board-local space)
          vec3 sunDir = normalize(vec3(0.45, -0.35, 0.82));
          float ndl = clamp(dot(n, sunDir) * 0.5 + 0.5, 0.0, 1.0);
          float topMask = smoothstep(-0.35, 0.78, n.z);
          vec3 base = mix(uShadow, uTop, clamp(ndl * 0.72 + topMask * 0.36, 0.0, 1.0));
          // Warm glowing blast bounce illuminating underside of mushroom cap & stem
          float underGlow = pow(clamp(-n.z * 0.65 + 0.35, 0.0, 1.0), 1.6) * uGlowStrength;
          float rim = pow(clamp(1.0 - abs(n.z), 0.0, 1.0), 1.8) * 0.14;
          vec3 col = base + uGlow * underGlow + uTop * rim;
          gl_FragColor = vec4(col, uOpacity);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: true,
      side: T.FrontSide
    });
    mat.userData.boardStyle = { opacity: 1, transparent: true, depthWrite: true };
    return mat;
  }

  // Composite multi-material box helper matching Blender blast-debris.glb archetypes
  function makeGroupedBoxesGeo(T, boxes) {
    const groups = [[], [], []];
    const tmp = new T.BoxGeometry(1, 1, 1);
    const pAttr = tmp.attributes.position;
    const idxAttr = tmp.index;
    for (const [cx, cy, cz, sx, sy, sz, matIdx] of boxes) {
      const dst = groups[matIdx] || groups[0];
      for (let i = 0; i < idxAttr.count; i++) {
        const vi = idxAttr.getX(i);
        dst.push(pAttr.getX(vi) * sx + cx, pAttr.getY(vi) * sy + cy, pAttr.getZ(vi) * sz + cz);
      }
    }
    tmp.dispose();
    const total = groups[0].length + groups[1].length + groups[2].length;
    const pos = new Float32Array(total);
    pos.set(groups[0], 0);
    pos.set(groups[1], groups[0].length);
    pos.set(groups[2], groups[0].length + groups[1].length);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    let off = 0;
    for (let m = 0; m < 3; m++) {
      const cnt = groups[m].length / 3;
      if (cnt > 0) geo.addGroup(off, cnt, m);
      off += cnt;
    }
    geo.computeVertexNormals();
    return geo;
  }
  function makeBlastCarGeo(T) {
    // Low-poly sedan silhouette (4.4m x 1.8m x 1.4m): group0=body, group1=cabin glass, group2=wheels
    return makeGroupedBoxesGeo(T, [
      [0, 0, 0.52, 4.35, 1.82, 0.68, 0],
      [-0.15, 0, 1.12, 2.25, 1.56, 0.58, 1],
      [-1.32, -0.86, 0.32, 0.64, 0.24, 0.64, 2],
      [-1.32,  0.86, 0.32, 0.64, 0.24, 0.64, 2],
      [ 1.32, -0.86, 0.32, 0.64, 0.24, 0.64, 2],
      [ 1.32,  0.86, 0.32, 0.64, 0.24, 0.64, 2],
    ]);
  }
  function makeScooterGeo(T) {
    // Taiwanese scooter silhouette: group0=painted body/shield, group1=seat/handlebar, group2=wheels/deck
    return makeGroupedBoxesGeo(T, [
      [-0.28, 0, 0.52, 0.98, 0.48, 0.42, 0],
      [ 0.56, 0, 0.68, 0.28, 0.46, 0.74, 0],
      [ 0.12, 0, 0.26, 0.62, 0.44, 0.12, 2],
      [ 0.48, 0, 1.08, 0.14, 0.72, 0.10, 1],
      [-0.30, 0, 0.78, 0.78, 0.36, 0.14, 1],
      [ 0.64, 0, 0.24, 0.44, 0.14, 0.44, 2],
      [-0.64, 0, 0.24, 0.44, 0.14, 0.44, 2],
    ]);
  }
  function makeHouseChunkGeo(T) {
    // Exploding multi-window architectural building chunk + parapet roof slab
    return makeGroupedBoxesGeo(T, [
      [0, 0, 0, 1.35, 0.95, 1.15, 0],
      [0.08, 0, 0.64, 1.58, 1.16, 0.20, 1],
      [-0.32,  0.49, 0.06, 0.38, 0.06, 0.56, 2],
      [ 0.32,  0.49, 0.06, 0.38, 0.06, 0.56, 2],
      [-0.32, -0.49, 0.06, 0.38, 0.06, 0.56, 2],
      [ 0.32, -0.49, 0.06, 0.38, 0.06, 0.56, 2],
    ]);
  }
  function makeCraterRimGeo(T) {
    const pts = [[-.75,-.42],[.68,-.48],[.82,.22],[.18,.56],[-.64,.38]];
    return makeBeveledGlassGeo(T, pts, .48, .92);
  }
  // True 3D parallax-excavated blast crater + scorched black asphalt + glowing branching ground cracks!
  function makeBlastCraterMat(T) {
    const mat = new T.ShaderMaterial({
      uniforms: {
        uAge: { value: 0 },
        uHeat: { value: 1 },
        uNight: { value: 0 },
        uSeed: { value: 1.0 }
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vViewLocal;
        void main() {
          vUv = uv * 2.0 - 1.0;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vec3 camLocal = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
          vViewLocal = position - camLocal;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uAge;
        uniform float uHeat;
        uniform float uNight;
        uniform float uSeed;
        varying vec2 vUv;
        varying vec3 vViewLocal;

        float hash2(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed * 19.3) * 43758.5453);
        }
        float noise2(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
            mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbm(vec2 p) {
          return noise2(p) * 0.55 + noise2(p * 2.13 + 3.1) * 0.30 + noise2(p * 4.7 + 7.4) * 0.15;
        }
        float pitRadiusAt(float ang) {
          return 0.39 + 0.055 * sin(ang * 5.0 + uSeed) + 0.036 * cos(ang * 9.0 - uSeed * 1.7) + 0.022 * sin(ang * 14.0 + uSeed * 2.3);
        }
        void main() {
          float grow = smoothstep(0.0, 0.22, uAge);
          vec2 p = vUv / max(0.08, grow);
          float r = length(p);
          if (r > 1.0) discard;
          float ang = atan(p.y, p.x);
          float n = fbm(p * 5.2);
          float rimR = pitRadiusAt(ang);

          // 1) 14 bold branching radial ground fissures (地板開裂裂縫) radiating across scorched ground
          float crackMask = 0.0;
          float crackGlow = 0.0;
          for (int k = 0; k < 14; k++) {
            float fk = float(k);
            float baseAng = -3.14159 + (fk + 0.32 * sin(fk * 2.7 + uSeed)) * (6.28318 / 14.0);
            float da = mod(ang - baseAng + 3.14159, 6.28318) - 3.14159;
            float jag = (noise2(vec2(r * 9.5 + fk * 3.1, fk * 1.7)) - 0.5) * 0.16 * smoothstep(0.28, 0.92, r);
            float distArc = abs(da + jag) * r;
            float maxLen = 0.72 + 0.25 * fract(sin(fk * 12.9 + uSeed) * 4375.8);
            float width = mix(0.036, 0.007, clamp((r - rimR) / max(0.1, maxLen - rimR), 0.0, 1.0));
            float insideLen = smoothstep(maxLen + 0.04, maxLen - 0.08, r) * smoothstep(rimR - 0.06, rimR + 0.02, r);
            float c = (1.0 - smoothstep(width * 0.35, width, distArc)) * insideLen;
            float g = (1.0 - smoothstep(0.0, width * 0.62, distArc)) * insideLen;
            crackMask = max(crackMask, c);
            crackGlow = max(crackGlow, g);
          }

          // 2) Bold radial charred/scorched black asphalt halo (焦黑燒焦地面)
          float blastRay = 0.5 + 0.5 * sin(ang * 14.0 + n * 4.5);
          float scorchField = smoothstep(0.98, 0.26, r + (n - 0.5) * 0.22 - blastRay * 0.10);
          vec3 charredCol = mix(vec3(0.04, 0.036, 0.034), vec3(0.14, 0.11, 0.09), n);
          vec3 col = charredCol;
          float alpha = scorchField * 0.95;

          // Dark jagged cracks + glowing molten fissure core
          col = mix(col, vec3(0.015, 0.01, 0.01), crackMask * 0.98);
          float ember = crackGlow * (0.45 + 1.55 * uHeat) * (1.0 + 0.45 * uNight);
          col += vec3(1.0, 0.42, 0.08) * ember + vec3(1.0, 0.90, 0.50) * pow(crackGlow, 2.0) * uHeat * 1.1;
          alpha = max(alpha, crackMask * 0.99);

          // 3) True 3D perspective-parallax sunken excavation pit (地面挖深分層爆坑!)
          if (r < rimR) {
            vec3 rd = normalize(vViewLocal);
            vec2 stepXY = rd.xy / max(0.22, abs(rd.z)) * 0.026;
            vec2 cur = p;
            float hitDepth = 1.0;
            for (int st = 1; st <= 16; st++) {
              float d = float(st) / 16.0;
              cur += stepXY;
              float cr = length(cur);
              float cAng = atan(cur.y, cur.x);
              float wallR = pitRadiusAt(cAng) * (1.0 - d * 0.48);
              if (cr >= wallR) {
                hitDepth = d;
                break;
              }
            }
            float wallNoise = fbm(cur * 14.0);
            // E8 subterranean strata: charred asphalt lip -> topsoil -> sandy gravel -> rock -> deep bedrock
            vec3 strata = hitDepth < 0.18 ? vec3(0.14, 0.11, 0.09)
                        : hitDepth < 0.42 ? vec3(0.46, 0.34, 0.22)
                        : hitDepth < 0.72 ? vec3(0.32, 0.27, 0.24)
                        : vec3(0.12, 0.09, 0.08);
            float ao = mix(0.96, 0.22, hitDepth);
            vec3 pitCol = strata * (0.72 + 0.54 * wallNoise) * ao * (1.0 - 0.32 * uNight);
            // Molten cracked magma/ember glow pulsing at the bottom of the excavated crater!
            float bottomMask = smoothstep(0.54, 0.96, hitDepth);
            float magmaVeins = smoothstep(0.34, 0.76, fbm(cur * 18.0 + uAge * 0.25));
            float pitHeat = (0.45 + 1.35 * uHeat) * (1.0 + 0.55 * uNight);
            pitCol += vec3(1.0, 0.38, 0.05) * bottomMask * (0.62 + 0.90 * magmaVeins) * pitHeat;
            pitCol += vec3(1.0, 0.92, 0.54) * bottomMask * pow(magmaVeins, 2.2) * uHeat * 1.25;
            float rimEdge = smoothstep(rimR - 0.04, rimR, r);
            pitCol = mix(pitCol, vec3(0.20, 0.16, 0.13), rimEdge * 0.58);
            col = pitCol;
            alpha = 0.99;
          }

          gl_FragColor = vec4(col, alpha * grow);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: T.DoubleSide
    });
    mat.userData.boardStyle = { opacity: 1, transparent: true, depthWrite: false };
    return mat;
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
      this.cascadeFx=null;
      const urlFx = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('fxSeed') : null;
      this.setFxSeed(fxSeed ?? urlFx ?? ('fx-' + Date.now() + '-' + Math.floor(Math.random() * 1e6)));
      this.geometries=new Set();this.materials=new Set();this.batches=[];
      this.hover=-1;this.selected=-1;this.visible=true;this.fade=1;this.dirty=false;this.blast=null;
      this.setGroundAltitude(this.h0);
      this.frame=()=>this.update(performance.now());
      this.resume=()=>{if(!document.hidden && (this.blast||this.tweens.size||this.openShards.length||this.cascadeFx?.isActive()))this.request();};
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
      this.cascadeFx?.dispose();this.cascadeFx=null;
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
      const flagGeo=this.geometry(new T.ExtrudeGeometry(polygon(T,[[0,0],[.75,0],[.57,-.255],[.75,-.51],[0,-.51]]),
        {depth:.045,bevelEnabled:false}));
      this.pennants=this.batch('flag-pennants',flagGeo,basic({color:'#ff5c45',side:T.DoubleSide}),n,5);
      this.borders();
      this.makeImpact();
      if(window.MineCascadeFx)this.cascadeFx=new window.MineCascadeFx(this);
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
          still:{value:false},night:{value:this.nightFactor||0},cellSize:{value:new T.Vector2(this.cellW,this.cellH)},
          size:{value:new T.Vector2(this.w,this.h)}},
        vertexShader:'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:`varying vec2 p;uniform vec2 impact;uniform float age,reach,boardFade,night;uniform vec2 size,cellSize;uniform bool still;
          void main(){
            float edge=min(size.x*.5-abs(p.x),size.y*.5-abs(p.y));
            if(still){
              vec2 local=abs((p-impact)/cellSize);
              float box=max(local.x,local.y);
              float frame=1.-smoothstep(.026,.080,abs(box-.445));
              float fill=1.-smoothstep(.45,.52,box);
              float perimeter=1.-smoothstep(.025,.070,edge/min(cellSize.x,cellSize.y));
              float alpha=max(fill*.50+frame*.60,perimeter*.65);
              gl_FragColor=vec4(mix(vec3(1.,.24,.04),vec3(1.,.84,.36),frame),alpha*boardFade);
            }else{
              vec2 local=abs((p-impact)/cellSize);
              float box=max(local.x,local.y);
              float cellFrame=(1.-smoothstep(.03,.10,abs(box-.47)))*(1.-smoothstep(.08,.48,age));
              float cellCore=(1.-smoothstep(.25,.52,box))*(1.-smoothstep(.04,.32,age));
              float d=length(p-impact)/reach;
              float waveAge=clamp(age/0.62,0.,1.);
              float front=1.-pow(1.-waveAge,2.2);
              float w=.015+waveAge*.011;
              float primary=exp(-abs(d-front)*1.15/w)*(1.-smoothstep(.72,1.,waveAge));
              float echo=exp(-abs(d-front*.68)*1.35/w)*(1.-smoothstep(.65,1.,waveAge));
              float echo2=exp(-abs(d-front*.42)*1.55/w)*(1.-smoothstep(.55,.95,waveAge));
              float core=exp(-d*(10.+age*24.))*(1.-smoothstep(.05,.46,age));
              float haze=exp(-d*3.8)*max(0.,1.-age*1.15);
              float boost=1.+.18*night;
              float opacity=(primary*.96+echo*.62+echo2*.38+core*1.05+cellCore*.85+cellFrame*.90+haze*.36)*(1.-smoothstep(.64,.96,age))*smoothstep(0.,1.5,edge);
              vec3 hot=mix(vec3(1.,.42,.08),vec3(1.,.96,.72),clamp(primary*.85+core+cellCore+cellFrame,0.,1.));
              gl_FragColor=vec4(hot*boost,clamp(opacity,0.,.98)*boardFade);
            }
            #include <colorspace_fragment>
          }`,
        side:T.DoubleSide,transparent:true,depthWrite:false
      });
      this.wave=new T.Mesh(this.geometry(new T.PlaneGeometry(this.w,this.h)),material);
      this.wave.name='board-clipped-warm-wave';
      this.wave.position.set((this.xEdges[0]+this.xEdges[this.cols])/2,
        (this.yEdges[0]+this.yEdges[this.rows])/2,.85);
      this.wave.visible=false;
      this.wave.renderOrder=9;this.root.add(this.wave);

      // Secondary street-level flash plane right on road H0 (z = -elevation + 0.8) visible through breached cell
      const streetFlashMat=this.material('ShaderMaterial',{
        uniforms:{age:{value:0},night:{value:this.nightFactor||0}},
        vertexShader:'varying vec2 uv0;void main(){uv0=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:`varying vec2 uv0;uniform float age,night;
          void main(){
            float r=length(uv0*2.-1.);
            float ring=exp(-abs(r-age*.88)*9.5)*(1.-smoothstep(.45,1.,age));
            float core=exp(-r*r*(3.2+age*5.5))*(1.-smoothstep(.15,.85,age));
            float alpha=clamp((core*1.1+ring*.85)*(1.-smoothstep(.75,1.,r)),0.,.96);
            vec3 col=mix(vec3(1.,.36,.06),vec3(1.,.94,.66),clamp(core+.35*ring,0.,1.))*(1.+.25*night);
            gl_FragColor=vec4(col,alpha);
            #include <colorspace_fragment>
          }`,
        side:T.DoubleSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending
      });
      this.streetFlash=new T.Mesh(this.geometry(new T.PlaneGeometry(1,1)),streetFlashMat);
      this.streetFlash.name='street-level-secondary-flash';
      this.streetFlash.visible=false;
      this.streetFlash.renderOrder=8;
      this.root.add(this.streetFlash);

      // Deep 3D parallax-excavated blast crater + scorched black ground + glowing radial cracks
      const craterMat=makeBlastCraterMat(T);
      this.materials.add(craterMat);
      this.crater=new T.Mesh(this.geometry(new T.PlaneGeometry(1,1)),craterMat);
      this.crater.name='blast-excavated-cracked-crater';
      this.crater.visible=false;
      this.crater.renderOrder=6;
      this.root.add(this.crater);

      // 3D upturned jagged asphalt/concrete crater rim chunks ringing the excavated pit
      const rimGeo=this.geometry(makeCraterRimGeo(T));
      const rimTop=this.material('MeshBasicMaterial',{color:'#262321',side:T.DoubleSide});
      const rimSoil=this.material('MeshBasicMaterial',{color:'#5c4736',side:T.DoubleSide});
      const rimEdge=this.material('MeshBasicMaterial',{color:'#8a6f52',side:T.DoubleSide});
      this.craterRim=this.batch('blast-crater-rim-chunks',rimGeo,[rimTop,rimSoil,rimEdge],maxCraterRim,7);

      // Blasted flying cars (full low-poly sedans tumbling end-over-end!)
      const blastCarGeo=this.geometry(makeBlastCarGeo(T));
      const blastCarBody=this.material('MeshBasicMaterial',{color:'#ffffff',side:T.DoubleSide});
      const blastCarGlass=this.material('MeshBasicMaterial',{color:'#2b3d47',side:T.DoubleSide});
      const blastCarTire=this.material('MeshBasicMaterial',{color:'#202326',side:T.DoubleSide});
      this.flyingCars=this.batch('blast-flying-cars',blastCarGeo,[blastCarBody,blastCarGlass,blastCarTire],maxFlyingCars,9);

      // Blasted flying Taiwanese scooters scattering radially!
      const scooterGeo=this.geometry(makeScooterGeo(T));
      const scooterBody=this.material('MeshBasicMaterial',{color:'#ffffff',side:T.DoubleSide});
      const scooterSeat=this.material('MeshBasicMaterial',{color:'#2b2f33',side:T.DoubleSide});
      const scooterTire=this.material('MeshBasicMaterial',{color:'#1c1f22',side:T.DoubleSide});
      this.flyingScooters=this.batch('blast-flying-scooters',scooterGeo,[scooterBody,scooterSeat,scooterTire],maxFlyingScooters,9);

      // Exploding architectural house chunks (windowed walls + roof slabs bursting apart!)
      const houseGeo=this.geometry(makeHouseChunkGeo(T));
      const houseWall=this.material('MeshBasicMaterial',{color:'#ffffff',side:T.DoubleSide});
      const houseRoof=this.material('MeshBasicMaterial',{color:'#7a736c',side:T.DoubleSide});
      const houseWin=this.material('MeshBasicMaterial',{color:'#2a3c48',side:T.DoubleSide});
      this.houseChunks=this.batch('blast-exploding-house-chunks',houseGeo,[houseWall,houseRoof,houseWin],maxHouseChunks,8);

      // Incandescent flying fireballs & burning ember streaks
      const sparkGeo=this.geometry(new T.BoxGeometry(0.45,0.45,2.4));
      this.fireSparks=this.batch('blast-fire-sparks',sparkGeo,
        this.material('MeshBasicMaterial',{color:'#ffbd4a',transparent:true,opacity:.95,depthWrite:false,blending:T.AdditiveBlending}),maxFireSparks,11);

      // Fiery golden-rimmed glass fragments bursting above the breached cell
      const shard=this.geometry(makeBeveledGlassGeo(T,[[-.54,-.24],[.58,-.14],[.14,.42],[-.32,.34]],.15,.90));
      const shardBlastFace=this.material('MeshBasicMaterial',{color:'#ffbd63',transparent:true,opacity:.68,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
      const shardBlastCut=this.material('MeshBasicMaterial',{color:'#a84b14',transparent:true,opacity:.92,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
      const shardBlastRim=this.material('MeshBasicMaterial',{color:'#fff6d4',transparent:true,opacity:.98,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
      this.shards=this.batch('board-confined-glass-fragments',shard,[shardBlastFace,shardBlastCut,shardBlastRim],44,11);

      // Street-level & facade debris batches (matching street/build_blast_debris.py archetypes)
      const facadeGeo=this.geometry(makeFacadeSlabGeo(T));
      const facadeFace=this.material('MeshBasicMaterial',{color:'#c4ae92',side:T.DoubleSide});
      const facadeEdge=this.material('MeshBasicMaterial',{color:'#6c6258',side:T.DoubleSide});
      const facadeRim=this.material('MeshBasicMaterial',{color:'#e3d6c2',side:T.DoubleSide});
      this.facadeDebris=this.batch('blast-facade-slabs',facadeGeo,[facadeFace,facadeEdge,facadeRim],maxFacadeDebris,7);

      const signGeo=this.geometry(makeSignPanelGeo(T));
      const signFace=this.material('MeshBasicMaterial',{color:'#3f5f58',side:T.DoubleSide});
      const signCut=this.material('MeshBasicMaterial',{color:'#253431',side:T.DoubleSide});
      const signRim=this.material('MeshBasicMaterial',{color:'#ebd6a7',side:T.DoubleSide});
      this.signDebris=this.batch('blast-sign-panels',signGeo,[signFace,signCut,signRim],maxSignDebris,7);

      const carGeo=this.geometry(makeCarPartGeo(T));
      const carFace=this.material('MeshBasicMaterial',{color:'#e2be4b',side:T.DoubleSide});
      const carCut=this.material('MeshBasicMaterial',{color:'#3b3f45',side:T.DoubleSide});
      const carRim=this.material('MeshBasicMaterial',{color:'#fff1b8',side:T.DoubleSide});
      this.carDebris=this.batch('blast-car-fragments',carGeo,[carFace,carCut,carRim],maxCarDebris,7);

      // Volumetric puff geometry for expanding street dust & sculpted 3D rooftop mushroom cloud
      const puffGeo=this.geometry(makeCloudPuffGeo(T));
      const dustMat=makeVolumetricSmokeMat(T,{topColor:'#dfd0b8',shadowColor:'#8b7b66',glowColor:'#ff9b42',opacity:.68,glowStrength:.22});
      this.materials.add(dustMat);
      this.streetDust=this.batch('street-blast-dust-wave',puffGeo,dustMat,maxDustPuffs,8);

      const coreMat=this.material('MeshBasicMaterial',{color:'#ff993b',transparent:true,opacity:.78,depthWrite:false,blending:T.AdditiveBlending});
      this.cloudCore=this.batch('mushroom-cloud-glow-core',puffGeo,coreMat,maxCloudCore,10);

      const midMat=makeVolumetricSmokeMat(T,{topColor:'#9e958c',shadowColor:'#3b3532',glowColor:'#ff7c24',opacity:.92,glowStrength:.55});
      this.materials.add(midMat);
      this.cloudMid=this.batch('mushroom-cloud-body',puffGeo,midMat,maxCloudMid,9);

      const topMat=makeVolumetricSmokeMat(T,{topColor:'#f2eae0',shadowColor:'#8c837a',glowColor:'#ffaa52',opacity:.90,glowStrength:.32});
      this.materials.add(topMat);
      this.cloudTop=this.batch('mushroom-cloud-crown',puffGeo,topMat,maxCloudTop,10);
      // Keep alias for diagnostics / backward compatibility
      this.smoke=this.cloudMid;
    }
    setBoard(board,event={}) {
      if(!board || this.disposed)return;
      const rebuild=!this.board || this.rows!==board.rows||this.cols!==board.cols;
      const reset=this.board!==board;
      if(rebuild)this.build(board);
      if(reset){this.tweens.clear();this.clearShards();this.stopBlast();this.stopCascade();this.hover=-1;this.selected=-1;this.peakShards=0;}
      this.board=board;
      this.setReducedMotion(event.reducedMotion ?? this.reduced ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      const newly=event.revealed||[], t=performance.now();
      const cas=event.cascade;
      if(cas && this.cascadeFx && newly.length){
        this.tweens.clear();
        if(cas.kind==='win-glint'){
          const contourPlan=window.CascadeDirector?.buildCascadePlan(board,cas.originIndex??newly[0],newly,'meteor',this.fxSeed);
          if(contourPlan)this.cascadeFx.start(contourPlan,{reduced:this.reduced,winGlint:true});
        } else if(cas.kind==='cascade' && cas.plan){
          this.cascadeFx.start(cas.plan,{reduced:this.reduced,winGlint:false});
          if(!this.reduced){
            // Schedule subtle GLASS bevel shards aligned with each cell's anomaly open timestamp!
            const wave=[];
            for(const idx of newly){
              const delayMs=Math.round((cas.plan.openTimes.get(idx)??0)*1000);
              wave.push({index:idx,delay:delayMs});
            }
            this.spawnOpenShards(wave,t);
          }
        }
      } else if(!this.reduced && newly.length){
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
      if(Number.isInteger(event.hit) && this.cells[event.hit]){this.stopCascade();this.startBlast(event.hit);}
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
      const c = this.cells[index];
      const mobile = typeof window !== 'undefined' && window.innerWidth < 650;
      const rng = createFxRng(this.fxSeed + ':blast:' + index);
      const unit = this.unit;
      // Pre-generate deterministic blast actors (board shards, street dust, front/rear facade slabs, signs, mushroom cloud lobes)
      const blastShards = [];
      const nShards = mobile ? 24 : 42;
      for (let i = 0; i < nShards; i++) {
        const ang = (i / nShards) * Math.PI * 2 + (rng() - 0.5) * 0.48;
        const speed = unit * (0.55 + rng() * 1.45);
        blastShards.push({
          ang,
          r0: unit * (0.04 + rng() * 0.22),
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          vz: 24 + rng() * 44, // high dramatic upward launch in local metres
          g: 36 + rng() * 22,
          size: unit * (0.095 + rng() * 0.115),
          wx: (rng() - 0.5) * 11,
          wy: (rng() - 0.5) * 11,
          wz: (rng() - 0.5) * 9,
          life: 0.72 + rng() * 0.55,
          delay: rng() * 0.08
        });
      }
      // Street dust ring puffs (z = -elevation .. -elevation + 7m)
      const dust = [];
      const nDust = mobile ? 24 : 44;
      for (let i = 0; i < nDust; i++) {
        const ang = (i / nDust) * Math.PI * 2 + (rng() - 0.5) * 0.28;
        dust.push({
          ang,
          rStart: 4 + rng() * 8,
          rEnd: 28 + rng() * 58,
          zMax: 3.5 + rng() * 7.5,
          s0: 2.8 + rng() * 3.2,
          s1: 9.5 + rng() * 10.5,
          delay: 0.14 + rng() * 0.18,
          dur: 1.05 + rng() * 0.65,
          spin: rng() * Math.PI * 2
        });
      }
      // Staggered front-row (delay 0.22-0.44s) & rear-row (delay 0.48-0.88s) facade slabs + shop signs + street car parts
      const facadePieces = [];
      const nFront = mobile ? 12 : 24;
      const nRear = mobile ? 10 : 24;
      for (let i = 0; i < nFront + nRear; i++) {
        const rear = i >= nFront;
        const ang = rng() * Math.PI * 2;
        const dist = rear ? (34 + rng() * 42) : (12 + rng() * 22);
        const startZ = -elevation + (rear ? (9.5 + rng() * 6.5) : (5.5 + rng() * 6.5));
        facadePieces.push({
          row: rear ? 'rear' : 'front',
          delay: rear ? (0.48 + rng() * 0.38) : (0.20 + rng() * 0.22),
          x0: Math.cos(ang) * dist,
          y0: Math.sin(ang) * dist,
          z0: startZ,
          vx: Math.cos(ang) * (4 + rng() * 12),
          vy: Math.sin(ang) * (4 + rng() * 12),
          vz: 2.5 + rng() * 7.5,
          g: 22 + rng() * 8,
          sx: 2.8 + rng() * 3.8,
          sy: 2.2 + rng() * 3.0,
          sz: 1.4 + rng() * 1.8,
          rx0: rng() * Math.PI,
          ry0: rng() * Math.PI,
          rz0: ang,
          wx: (rng() - 0.5) * 8.5,
          wy: (rng() - 0.5) * 8.5,
          wz: (rng() - 0.5) * 6.0
        });
      }
      const signPieces = [];
      const nSigns = mobile ? 7 : 15;
      for (let i = 0; i < nSigns; i++) {
        const rear = i >= Math.ceil(nSigns / 2);
        const ang = (i / nSigns) * Math.PI * 2 + (rng() - 0.5) * 0.4;
        const dist = rear ? (30 + rng() * 32) : (10 + rng() * 20);
        signPieces.push({
          row: rear ? 'rear' : 'front',
          delay: rear ? (0.44 + rng() * 0.30) : (0.18 + rng() * 0.18),
          detach: i % 3 !== 0, // some swing violently in place, others break loose and tumble
          x0: Math.cos(ang) * dist,
          y0: Math.sin(ang) * dist,
          z0: -elevation + 4.4 + rng() * 3.2,
          vx: Math.cos(ang) * (5 + rng() * 10),
          vy: Math.sin(ang) * (5 + rng() * 10),
          vz: 3.0 + rng() * 6.0,
          scale: 2.4 + rng() * 2.2,
          ang,
          swayFreq: 9 + rng() * 6,
          wx: (rng() - 0.5) * 9,
          wy: (rng() - 0.5) * 7
        });
      }
      const carPieces = [];
      const nCars = mobile ? 6 : 14;
      for (let i = 0; i < nCars; i++) {
        const ang = (i / nCars) * Math.PI * 2 + (rng() - 0.5) * 0.5;
        const dist = 8 + rng() * 28;
        carPieces.push({
          delay: 0.14 + (dist / 45) * 0.22 + rng() * 0.08,
          x0: Math.cos(ang) * dist,
          y0: Math.sin(ang) * dist,
          z0: -elevation + 0.9,
          vx: Math.cos(ang) * (12 + rng() * 24),
          vy: Math.sin(ang) * (12 + rng() * 24),
          vz: 18 + rng() * 24,
          scale: 2.0 + rng() * 2.2,
          wx: (rng() - 0.5) * 14,
          wy: (rng() - 0.5) * 12,
          rz0: ang
        });
      }
      // 3D upturned jagged crater rim slabs ringing the excavated pit
      const craterRimPieces = [];
      const nRimChunks = mobile ? 14 : 26;
      const craterRadius = clamp(unit * 0.62, 42, 74);
      for (let i = 0; i < nRimChunks; i++) {
        const ang = (i / nRimChunks) * Math.PI * 2 + (rng() - 0.5) * 0.22;
        const r = craterRadius * (0.31 + rng() * 0.11);
        craterRimPieces.push({
          ang,
          x: Math.cos(ang) * r,
          y: Math.sin(ang) * r,
          sx: 4.5 + rng() * 5.2,
          sy: 3.4 + rng() * 4.0,
          sz: 2.2 + rng() * 3.0,
          tilt: 0.42 + rng() * 0.55,
          delay: 0.06 + rng() * 0.12
        });
      }
      // Blasted flying cars (sedans/taxis flung violently sky-high & tumbling outward!)
      const flyingCars = [];
      const nFlyCars = mobile ? 5 : 10;
      const carPalette = ['#f2c835', '#eceef0', '#d9483b', '#3d7cc9', '#8a959e', '#f5b82e'];
      for (let i = 0; i < nFlyCars; i++) {
        const ang = (i / nFlyCars) * Math.PI * 2 + (rng() - 0.5) * 0.42;
        const dist = 6 + rng() * 22;
        flyingCars.push({
          delay: 0.10 + rng() * 0.18,
          x0: Math.cos(ang) * dist,
          y0: Math.sin(ang) * dist,
          z0: -elevation + 0.9,
          vx: Math.cos(ang) * (24 + rng() * 46),
          vy: Math.sin(ang) * (24 + rng() * 46),
          vz: 28 + rng() * 30,
          g: 27 + rng() * 7,
          scale: 1.55 + rng() * 0.35,
          rx0: rng() * Math.PI,
          ry0: rng() * Math.PI,
          rz0: ang,
          wx: (rng() < 0.5 ? -1 : 1) * (4.2 + rng() * 5.5),
          wy: (rng() < 0.5 ? -1 : 1) * (3.8 + rng() * 5.2),
          wz: (rng() - 0.5) * 6.5,
          color: carPalette[i % carPalette.length]
        });
      }
      // Blasted flying Taiwanese scooters scattering wildly in all directions!
      const flyingScooters = [];
      const nScooters = mobile ? 10 : 22;
      const scooterPalette = ['#e03c31', '#f2f4f5', '#2c6fc2', '#262b30', '#f5c231', '#45a88e'];
      for (let i = 0; i < nScooters; i++) {
        const ang = (i / nScooters) * Math.PI * 2 + (rng() - 0.5) * 0.45;
        const dist = 5 + rng() * 26;
        flyingScooters.push({
          delay: 0.08 + rng() * 0.24,
          x0: Math.cos(ang) * dist,
          y0: Math.sin(ang) * dist,
          z0: -elevation + 0.7,
          vx: Math.cos(ang) * (22 + rng() * 52),
          vy: Math.sin(ang) * (22 + rng() * 52),
          vz: 24 + rng() * 32,
          g: 26 + rng() * 8,
          scale: 2.1 + rng() * 0.55,
          rx0: rng() * Math.PI,
          ry0: rng() * Math.PI,
          rz0: ang,
          wx: (rng() < 0.5 ? -1 : 1) * (6.5 + rng() * 7.5),
          wy: (rng() < 0.5 ? -1 : 1) * (5.5 + rng() * 7.0),
          wz: (rng() - 0.5) * 8.5,
          color: scooterPalette[i % scooterPalette.length]
        });
      }
      // Exploding architectural house chunks (walls + windows + roof slabs) bursting outward in 2 waves!
      const houseChunks = [];
      const nHouses = mobile ? 14 : 28;
      const housePalette = ['#d6c3a5', '#c29d84', '#cbbda8', '#b8b4aa', '#d8cab4'];
      for (let i = 0; i < nHouses; i++) {
        const rear = i >= Math.ceil(nHouses / 2);
        const ang = (i / nHouses) * Math.PI * 2 + (rng() - 0.5) * 0.35;
        const dist = rear ? (26 + rng() * 34) : (10 + rng() * 18);
        houseChunks.push({
          row: rear ? 'rear' : 'front',
          delay: rear ? (0.36 + rng() * 0.34) : (0.12 + rng() * 0.20),
          x0: Math.cos(ang) * dist,
          y0: Math.sin(ang) * dist,
          z0: -elevation + 4.5 + rng() * 9.5,
          vx: Math.cos(ang) * (18 + rng() * 36),
          vy: Math.sin(ang) * (18 + rng() * 36),
          vz: 18 + rng() * 28,
          g: 25 + rng() * 7,
          sx: 3.8 + rng() * 3.8,
          sy: 3.4 + rng() * 3.4,
          sz: 3.2 + rng() * 3.6,
          rx0: rng() * Math.PI,
          ry0: rng() * Math.PI,
          rz0: ang,
          wx: (rng() - 0.5) * 6.5,
          wy: (rng() - 0.5) * 6.5,
          wz: (rng() - 0.5) * 5.2,
          color: housePalette[i % housePalette.length]
        });
      }
      // Blazing incandescent fireball sparks & ember streaks shooting through the explosion!
      const fireSparks = [];
      const nSparks = mobile ? 32 : 72;
      for (let i = 0; i < nSparks; i++) {
        const ang = rng() * Math.PI * 2;
        const elev = 0.35 + rng() * 0.95;
        const spd = 34 + rng() * 68;
        fireSparks.push({
          delay: rng() * 0.22,
          life: 0.75 + rng() * 0.95,
          vx: Math.cos(ang) * spd * Math.cos(elev),
          vy: Math.sin(ang) * spd * Math.cos(elev),
          vz: 30 + spd * Math.sin(elev),
          g: 34 + rng() * 16,
          scale: 1.2 + rng() * 2.2
        });
      }
      // Volumetric mushroom cloud stem + toroidal cap + crown puffs (tall sculpted stature, seeded by fxSeed!)
      const cloudPuffs = [];
      // 1) Tall rising smoke column from street (z=-20) straight through breached board (z=0) up to cap base (z=+66)
      const nStem = mobile ? 14 : 22;
      for (let i = 0; i < nStem; i++) {
        const frac = i / Math.max(1, nStem - 1);
        const ang = rng() * Math.PI * 2;
        cloudPuffs.push({
          tier: 'stem',
          layer: i % 5 === 0 ? 'core' : 'mid',
          frac,
          ang,
          rad: 4.5 + rng() * 11.5 * (1 - 0.25 * frac),
          scale: 9.0 + rng() * 9.0 + frac * 6.5,
          delay: 0.42 + frac * 0.52 + rng() * 0.08,
          driftX: (rng() - 0.5) * 12,
          driftY: (rng() - 0.5) * 12,
          spin: rng() * Math.PI * 2
        });
      }
      // 2) Wide billowing toroidal mushroom cap rim well above rooftops (z=+62 .. +98)
      const nRim = mobile ? 22 : 38;
      for (let i = 0; i < nRim; i++) {
        const ang = (i / nRim) * Math.PI * 2 + (rng() - 0.5) * 0.24;
        const ring = i % 2 === 0 ? 1.0 : 0.65;
        cloudPuffs.push({
          tier: 'capRim',
          layer: i % 6 === 0 ? 'core' : (i % 3 === 0 ? 'top' : 'mid'),
          ang,
          ring,
          radMax: (46 + rng() * 34) * ring,
          zTarget: 64 + rng() * 28 + (1 - ring) * 18,
          scale: 15 + rng() * 14,
          delay: 0.88 + rng() * 0.26,
          rollDir: (i % 2 === 0 ? 1 : -1),
          spin: rng() * Math.PI * 2
        });
      }
      // 3) Sculpted upper mushroom dome crown (z=+86 .. +124)
      const nCrown = mobile ? 14 : 24;
      for (let i = 0; i < nCrown; i++) {
        const ang = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * 38;
        cloudPuffs.push({
          tier: 'crown',
          layer: i % 4 === 0 ? 'mid' : 'top',
          ang,
          radMax: r,
          zTarget: 86 + (1 - r / 44) * 34 + rng() * 10,
          scale: 16 + rng() * 15,
          delay: 0.98 + rng() * 0.28,
          spin: rng() * Math.PI * 2
        });
      }
      // 4) Lingering soft after-smoke puffs that remain gently rising behind outcome card
      const lingerPuffs = [];
      const nLinger = mobile ? 10 : 16;
      for (let i = 0; i < nLinger; i++) {
        lingerPuffs.push({
          ang: rng() * Math.PI * 2,
          r: 4 + rng() * 18,
          phase: i / nLinger,
          speed: 0.14 + rng() * 0.08,
          scale: 9 + rng() * 10,
          spin: rng() * Math.PI * 2
        });
      }

      this.blast = {
        index,
        time: now,
        still: this.reduced,
        mobile,
        fxSeed: this.fxSeed,
        craterSeed: +(rng() * 100).toFixed(3),
        craterRadius,
        blastShards,
        dust,
        facadePieces,
        signPieces,
        carPieces,
        craterRimPieces,
        flyingCars,
        flyingScooters,
        houseChunks,
        fireSparks,
        cloudPuffs,
        lingerPuffs,
        lidPopped: true,
        summary: {
          hitIndex: index,
          fxSeed: this.fxSeed,
          craterRadiusM: +craterRadius.toFixed(1),
          flyingCarsCount: nFlyCars,
          flyingScootersCount: nScooters,
          houseChunksCount: nHouses,
          frontFacadeCount: nFront,
          rearFacadeCount: nRear,
          frontMinDelayMs: Math.round(Math.min(...facadePieces.filter(p => p.row === 'front').map(p => p.delay)) * 1000),
          rearMinDelayMs: Math.round(Math.min(...facadePieces.filter(p => p.row === 'rear').map(p => p.delay)) * 1000),
          cloudPuffCount: cloudPuffs.length,
          mobileScaled: mobile,
          firstCloudSeedVal: +cloudPuffs[0].ang.toFixed(4)
        }
      };
      if (!this.reduced && c) {
        // High-energy beveled glass shard burst aligned to 0ms hit beat
        const wave = [{ index, delay: 0 }, { index, delay: 30 }, { index, delay: 65 }];
        this.spawnOpenShards(wave, now);
      }
      this.dirty = true;
      this.request();
    }
    stopBlast() {
      clearTimeout(this.stillHitTimer);this.stillHitTimer=null;this.blast=null;
      if(this.wave)this.wave.visible=false;
      if(this.streetFlash)this.streetFlash.visible=false;
      if(this.crater)this.crater.visible=false;
      for(const b of [this.shards,this.facadeDebris,this.signDebris,this.carDebris,this.craterRim,this.flyingCars,this.flyingScooters,this.houseChunks,this.fireSparks,this.streetDust,this.cloudCore,this.cloudMid,this.cloudTop]){
        if(b){b.count=0;b.instanceMatrix.needsUpdate=true;}
      }
      this.dirty=true;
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
    stopCascade(){
      if(this.cascadeFx?.isActive()){
        this.cascadeFx.stop();
        this.clearShards();
        this.dirty=true;
        this.request();
      }
    }
    skip(){this.tweens.clear();this.clearShards();this.stopBlast();this.stopCascade();this.dirty=true;this.request();}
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
      const poleX=c.x-this.unit*.19;
      const poleHeight=this.unit*.58;
      const pennantSize=this.unit*.88;
      this.place(this.flagPole,poleX,c.y,.65+poleHeight*.5,this.unit*.041,this.unit*.041,poleHeight);
      // Offset the staff so the wider pennant stays within its cell.
      this.place(this.pennants,poleX,c.y,.65+poleHeight,pennantSize,pennantSize,this.unit*.64,0,Math.PI*.31,0);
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
        const isBlastHit=!!(this.blast && !this.blast.still && this.blast.index===i);
        const blastAgeSec=isBlastHit ? Math.max(0,(now-this.blast.time)/1000) : 99;
        const casLid=this.cascadeFx?.cellLidState(i,now) ?? null;
        if(isBlastHit && blastAgeSec<0.42){
          // 0–0.42s: hit cell glass lids pop crisply upward & flip outward on the exact 0ms beat
          const p=clamp(blastAgeSec/0.42,0,1);
          const ep=1-Math.pow(1-p,2.2);
          const popScale=Math.max(0.05,0.92*(1-p*0.58));
          const zLift=Math.sin(Math.min(1,p*1.12)*Math.PI)*(6.5+this.unit*.11) - p*p*6;
          for(let li=0;li<this.leaves.length;li++){
            const leaf=this.leaves[li];
            const [dx,dy]=leaf.dir;
            const spread=ep*(0.92+li*.09);
            const flip=ep*(1.65+li*.22);
            this.place(leaf.mesh,c.x+leaf.c[0]*spread,c.y+leaf.c[1]*spread,
              zLift,popScale,popScale,1.08*(1-p*0.42),ep*(li%2?0.75:-0.75),dy*flip,-dx*flip);
          }
        } else if(casLid && casLid.mode!=='opened'){
          if(casLid.mode==='closed'){
            for(const leaf of this.leaves){
              this.place(leaf.mesh,c.x,c.y,-this.thick*.82,1,1,1,0,0,0);
            }
          } else if(casLid.mode==='ufo-wobble' || casLid.mode==='ufo-spin' || casLid.mode==='ufo-suck'){
            const sc=casLid.scale, lift=casLid.lift, spin=casLid.spin;
            const cs=Math.cos(spin), sn=Math.sin(spin);
            for(const leaf of this.leaves){
              const ox=leaf.c[0]*0.12*sc, oy=leaf.c[1]*0.12*sc;
              const rx=ox*cs-oy*sn, ry=ox*sn+oy*cs;
              this.place(leaf.mesh,c.x+rx,c.y+ry,-this.thick*.82+lift,sc,sc,sc,spin,casLid.mode==='ufo-wobble'?0.18:0.26,0);
            }
          } else if(casLid.mode==='split'){
            const phase=casLid.progress;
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
        } else if(!cell.open && !exposedMine || start!==undefined && f<1) {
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
        const casReady=!casLid || casLid.mode==='opened' || casLid.mode==='ufo-suck' || (casLid.mode==='split' && casLid.progress>.22);
        if((cell.open || exposedMine) && casReady){
          // Leave the blown-open hit cell completely clear so the excavated charred crater & cracks stay visible straight through the breach!
          if(!isBlastHit){
            this.place(this.floorBatch,c.x,c.y,this.floor,this.cellW*.974,this.cellH*.974,.32);
          }
          if(exposedMine && !isBlastHit)this.label('mine',c,this.floor+.22);
          else if(!exposedMine && cell.adjacent && (casLid ? casReady : f>.22))this.label(cell.adjacent,c,this.floor+.22,casLid ? 1 : progress);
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
      const b=this.blast;
      if(!b){
        if(this.wave)this.wave.visible=false;
        if(this.streetFlash)this.streetFlash.visible=false;
        return;
      }
      const still=!!b.still;
      const elapsedSec=still ? 0 : Math.max(0,(now-b.time)/1000);
      const t=still ? 0 : clamp(elapsedSec/(blastDuration/1000),0,1);
      const c=this.cells[b.index], unit=this.unit;
      const night=this.nightFactor||0;

      // Reset all blast instanced batches each frame
      const batches=[this.shards,this.facadeDebris,this.signDebris,this.carDebris,this.craterRim,this.flyingCars,this.flyingScooters,this.houseChunks,this.fireSparks,this.streetDust,this.cloudCore,this.cloudMid,this.cloudTop];
      for(const m of batches) if(m) m.count=0;
      const tmpColor=this._tmpColor || (this._tmpColor = new this.T.Color());

      // Keep board hit-cell lid pop redrawing through 0.48s and mine icon reveal at 1.9s
      if(!still && (elapsedSec<0.50 || (elapsedSec>=1.85 && elapsedSec<2.0))) this.dirty=true;

      // 1) Board-clipped golden shockwave & hit-cell flash (0..2.4s)
      const u=this.wave.material.uniforms;
      u.impact.value.set(c.x-this.wave.position.x,c.y-this.wave.position.y);
      u.age.value=t; u.still.value=still; u.night.value=night;
      u.reach.value=Math.min(Math.max(this.w,this.h)*1.08,unit*6.2);
      this.wave.visible=still || elapsedSec<2.45;

      if(still){
        if(this.streetFlash)this.streetFlash.visible=false;
        if(this.crater)this.crater.visible=false;
        for(const m of batches) if(m) m.instanceMatrix.needsUpdate=true;
        if(this.stillHitTimer===null)this.stillHitTimer=setTimeout(()=>{
          this.stopBlast();this.request();
        },stillHitDuration);
        return;
      }

      const u1=this.xEdges[this.cols], u2=this.xEdges[0], v1=this.yEdges[0], v2=this.yEdges[this.rows];
      const groundZ=-elevation+0.55;

      // 1.5) Deep 3D parallax-excavated blast crater + scorched black road + glowing radial cracks (persists through lingering smoke!)
      if(this.crater){
        const crDiam=b.craterRadius*2.65;
        const maxW=Math.min(crDiam, Math.max(32, Math.min(c.x-u1, u2-c.x)*2));
        const maxH=Math.min(crDiam, Math.max(32, Math.min(c.y-v1, v2-c.y)*2));
        const safeDiam=Math.max(58, Math.min(crDiam, Math.max(maxW, maxH)));
        this.crater.visible=elapsedSec>=0.04;
        this.crater.position.set(clamp(c.x, u1+safeDiam*0.25, u2-safeDiam*0.25), clamp(c.y, v1+safeDiam*0.25, v2-safeDiam*0.25), groundZ+0.35);
        this.crater.scale.set(safeDiam, safeDiam, 1);
        const cu=this.crater.material.uniforms;
        cu.uAge.value=elapsedSec;
        cu.uHeat.value=clamp(1.25 - elapsedSec*0.32, 0.34, 1.25);
        cu.uNight.value=night;
        cu.uSeed.value=b.craterSeed;
      }
      // 3D upturned jagged asphalt & subsoil crater rim slabs erupting around the pit lip
      if(this.craterRim){
        for(const r of b.craterRimPieces){
          const age=elapsedSec-r.delay;
          if(age<0) continue;
          const pop=1-Math.pow(1-clamp(age/0.22,0,1),2.5);
          const x=clamp(c.x+r.x, u1+3, u2-3);
          const y=clamp(c.y+r.y, v1+3, v2-3);
          const z=groundZ+r.sz*0.42*pop;
          this.place(this.craterRim,x,y,z,r.sx*pop,r.sy*pop,r.sz*pop,r.ang,r.tilt*pop,0);
        }
      }

      // 2) Secondary street-level flash right beneath breached hole (0.14..0.78s)
      if(this.streetFlash){
        const sfAge=(elapsedSec-0.14)/0.64;
        if(sfAge>=0 && sfAge<1){
          const sfRadius=unit*(0.65+sfAge*1.35);
          this.streetFlash.visible=true;
          this.streetFlash.position.set(c.x,c.y,groundZ+0.35);
          this.streetFlash.scale.set(sfRadius,sfRadius,1);
          this.streetFlash.material.uniforms.age.value=sfAge;
          this.streetFlash.material.uniforms.night.value=night;
        } else {
          this.streetFlash.visible=false;
        }
      }

      // 3) High-energy glowing glass fragments launching above the hit cell (0..1.35s)
      for(const s of b.blastShards){
        const age=elapsedSec-s.delay;
        if(age<0 || age>s.life) continue;
        const f=age/s.life;
        const sc=s.size*(1-0.68*smooth(clamp((f-0.45)/0.55,0,1)));
        const x=clamp(c.x+Math.cos(s.ang)*s.r0+s.vx*age*(1-0.25*f),u1+sc,u2-sc);
        const y=clamp(c.y+Math.sin(s.ang)*s.r0+s.vy*age*(1-0.25*f),v1+sc,v2-sc);
        let z=1.2+s.vz*age-0.5*s.g*age*age;
        if(z<groundZ){ z=groundZ+(groundZ-z)*0.22; }
        this.place(this.shards,x,y,z,sc,sc,sc*1.1,s.ang+s.wz*age,s.wx*age,s.wy*age);
      }

      // 4) Expanding radial street dust wave on road level (0.14..1.85s)
      let dustAlpha=0;
      for(const d of b.dust){
        const age=elapsedSec-d.delay;
        if(age<0 || age>d.dur) continue;
        const f=age/d.dur;
        const ef=1-Math.pow(1-f,1.8);
        const r=d.rStart+(d.rEnd-d.rStart)*ef;
        const sc=(d.s0+(d.s1-d.s0)*ef)*(1-0.35*smooth(clamp((f-0.68)/0.32,0,1)));
        const x=clamp(c.x+Math.cos(d.ang)*r,u1+sc*0.5,u2-sc*0.5);
        const y=clamp(c.y+Math.sin(d.ang)*r,v1+sc*0.5,v2-sc*0.5);
        const z=groundZ+sc*0.42+Math.sin(f*Math.PI)*d.zMax;
        this.place(this.streetDust,x,y,z,sc*1.25,sc*1.25,sc*0.72,d.spin+f*1.4,f*0.8,0);
        dustAlpha=Math.max(dustAlpha,Math.sin(Math.min(1,f/0.22)*Math.PI*0.5)*(1-smooth(clamp((f-0.55)/0.45,0,1))));
      }
      if (this.streetDust.material.uniforms) {
        this.streetDust.material.uniforms.uOpacity.value = clamp(dustAlpha * (0.72 - 0.14 * night), 0, 0.78);
        this.streetDust.material.uniforms.uTop.value.set(night > 0.5 ? '#8a7c6d' : '#e6d7be');
        this.streetDust.material.uniforms.uShadow.value.set(night > 0.5 ? '#3a3430' : '#8d7c66');
        this.streetDust.material.uniforms.uGlowStrength.value = clamp((1 - elapsedSec * 0.65) * (0.55 + 0.35 * night), 0, 0.9);
      }

      // 5) Front-row then rear-row building facade slabs loosening & falling sequentially (0.20..2.35s)
      for(const p of b.facadePieces){
        const age=elapsedSec-p.delay;
        if(age<0 || age>1.85) continue;
        const f=age/1.85;
        const fade=1-smooth(clamp((f-0.78)/0.22,0,1));
        if(fade<=0.02) continue;
        const x=clamp(c.x+p.x0+p.vx*age*(1-0.32*f),u1+2,u2-2);
        const y=clamp(c.y+p.y0+p.vy*age*(1-0.32*f),v1+2,v2-2);
        let z=p.z0+p.vz*age-0.5*p.g*age*age;
        let spin=1;
        if(z<groundZ+0.6){
          const over=(groundZ+0.6)-z;
          z=groundZ+0.6+Math.min(2.2,over*0.16*Math.max(0,1-f*1.4));
          spin=0.25;
        }
        this.place(this.facadeDebris,x,y,z,p.sx*fade,p.sy*fade,p.sz*fade,p.rz0+p.wz*age*spin,p.rx0+p.wx*age*spin,p.ry0+p.wy*age*spin);
      }

      // 6) Swaying & detaching shop sign panels (0.18..2.25s)
      for(const p of b.signPieces){
        const age=elapsedSec-p.delay;
        if(age<0 || age>1.95) continue;
        const f=age/1.95;
        const fade=1-smooth(clamp((f-0.76)/0.24,0,1));
        if(fade<=0.02) continue;
        let x=c.x+p.x0, y=c.y+p.y0, z=p.z0, rx=0, ry=0, rz=p.ang;
        if(p.detach && age>0.26){
          const dt=age-0.26;
          x=clamp(x+p.vx*dt*(1-0.3*f),u1+2,u2-2);
          y=clamp(y+p.vy*dt*(1-0.3*f),v1+2,v2-2);
          z=Math.max(groundZ+0.5,p.z0+p.vz*dt-11*dt*dt);
          rx=p.wx*dt; ry=p.wy*dt; rz=p.ang+dt*3.2;
        } else {
          // Violently swaying on brackets before detaching or settling
          const sway=Math.sin(age*p.swayFreq)*Math.exp(-age*1.4)*0.85;
          rx=sway; ry=sway*0.45;
        }
        this.place(this.signDebris,x,y,z,p.scale*fade,p.scale*0.8*fade,p.scale*fade,rz,rx,ry);
      }

      // 7) Street-level bounced metallic car/prop fragments (0.14..2.0s)
      for(const p of b.carPieces){
        const age=elapsedSec-p.delay;
        if(age<0 || age>1.85) continue;
        const f=age/1.85;
        const fade=1-smooth(clamp((f-0.76)/0.24,0,1));
        if(fade<=0.02) continue;
        const x=clamp(c.x+p.x0+p.vx*age*(1-0.25*f),u1+2,u2-2);
        const y=clamp(c.y+p.y0+p.vy*age*(1-0.25*f),v1+2,v2-2);
        let z=p.z0+p.vz*age-14.5*age*age;
        if(z<groundZ+0.4) z=groundZ+0.4+(groundZ+0.4-z)*0.24*Math.max(0,1-f);
        this.place(this.carDebris,x,y,z,p.scale*fade,p.scale*fade,p.scale*fade,p.rz0+age*4.8,p.wx*age,p.wy*age);
      }

      // 7.2) Blasted flying cars (sedans & taxis flung sky-high, tumbling outward, crashing onto street!)
      if(this.flyingCars){
        for(const p of b.flyingCars){
          const age=elapsedSec-p.delay;
          if(age<0 || age>2.45) continue;
          const f=age/2.45;
          const fade=1-smooth(clamp((f-0.84)/0.16,0,1));
          if(fade<=0.02) continue;
          const x=clamp(c.x+p.x0+p.vx*age*(1-0.22*f),u1+4,u2-4);
          const y=clamp(c.y+p.y0+p.vy*age*(1-0.22*f),v1+4,v2-4);
          let z=p.z0+p.vz*age-0.5*p.g*age*age;
          let spin=1;
          if(z<groundZ+0.9){
            const over=(groundZ+0.9)-z;
            z=groundZ+0.9+Math.min(6.5,over*0.26*Math.max(0,1-f*1.15));
            spin=0.45;
          }
          const idx=this.flyingCars.count;
          this.place(this.flyingCars,x,y,z,p.scale*fade,p.scale*fade,p.scale*fade,p.rz0+p.wz*age*spin,p.rx0+p.wx*age*spin,p.ry0+p.wy*age*spin);
          tmpColor.set(p.color);
          this.flyingCars.setColorAt(idx,tmpColor);
        }
        if(this.flyingCars.instanceColor) this.flyingCars.instanceColor.needsUpdate=true;
      }

      // 7.4) Blasted flying Taiwanese scooters scattering wildly in all directions!
      if(this.flyingScooters){
        for(const p of b.flyingScooters){
          const age=elapsedSec-p.delay;
          if(age<0 || age>2.35) continue;
          const f=age/2.35;
          const fade=1-smooth(clamp((f-0.82)/0.18,0,1));
          if(fade<=0.02) continue;
          const x=clamp(c.x+p.x0+p.vx*age*(1-0.24*f),u1+3,u2-3);
          const y=clamp(c.y+p.y0+p.vy*age*(1-0.24*f),v1+3,v2-3);
          let z=p.z0+p.vz*age-0.5*p.g*age*age;
          let spin=1;
          if(z<groundZ+0.5){
            const over=(groundZ+0.5)-z;
            z=groundZ+0.5+Math.min(5.0,over*0.25*Math.max(0,1-f*1.2));
            spin=0.40;
          }
          const idx=this.flyingScooters.count;
          this.place(this.flyingScooters,x,y,z,p.scale*fade,p.scale*fade,p.scale*fade,p.rz0+p.wz*age*spin,p.rx0+p.wx*age*spin,p.ry0+p.wy*age*spin);
          tmpColor.set(p.color);
          this.flyingScooters.setColorAt(idx,tmpColor);
        }
        if(this.flyingScooters.instanceColor) this.flyingScooters.instanceColor.needsUpdate=true;
      }

      // 7.6) Exploding house chunks (windowed building walls + roof slabs bursting apart & crashing down!)
      if(this.houseChunks){
        for(const p of b.houseChunks){
          const age=elapsedSec-p.delay;
          if(age<0 || age>2.45) continue;
          const f=age/2.45;
          const fade=1-smooth(clamp((f-0.82)/0.18,0,1));
          if(fade<=0.02) continue;
          const x=clamp(c.x+p.x0+p.vx*age*(1-0.26*f),u1+4,u2-4);
          const y=clamp(c.y+p.y0+p.vy*age*(1-0.26*f),v1+4,v2-4);
          let z=p.z0+p.vz*age-0.5*p.g*age*age;
          let spin=1;
          if(z<groundZ+1.4){
            const over=(groundZ+1.4)-z;
            z=groundZ+1.4+Math.min(4.2,over*0.18*Math.max(0,1-f*1.3));
            spin=0.30;
          }
          const idx=this.houseChunks.count;
          this.place(this.houseChunks,x,y,z,p.sx*fade,p.sy*fade,p.sz*fade,p.rz0+p.wz*age*spin,p.rx0+p.wx*age*spin,p.ry0+p.wy*age*spin);
          tmpColor.set(p.color);
          this.houseChunks.setColorAt(idx,tmpColor);
        }
        if(this.houseChunks.instanceColor) this.houseChunks.instanceColor.needsUpdate=true;
      }

      // 7.8) Blazing incandescent fireball sparks & burning embers arcing through the sky!
      if(this.fireSparks){
        for(const s of b.fireSparks){
          const age=elapsedSec-s.delay;
          if(age<0 || age>s.life) continue;
          const f=age/s.life;
          const fade=1-smooth(clamp((f-0.55)/0.45,0,1));
          const x=clamp(c.x+s.vx*age*(1-0.15*f),u1+2,u2-2);
          const y=clamp(c.y+s.vy*age*(1-0.15*f),v1+2,v2-2);
          const z=Math.max(groundZ+0.5, -elevation+4+s.vz*age-0.5*s.g*age*age);
          const vzCur=s.vz-s.g*age;
          const pitch=Math.atan2(Math.hypot(s.vx,s.vy), vzCur);
          const yaw=Math.atan2(s.vy,s.vx);
          this.place(this.fireSparks,x,y,z,s.scale*fade,s.scale*fade,s.scale*(1.2+0.8*fade),yaw,pitch,0);
        }
      }

      // 8) Volumetric rising smoke stem -> rooftop-above sculpted mushroom cloud cap (0.42..2.5s+) + lingering tail smoke!
      const coreGlow=clamp((1-smooth(clamp((elapsedSec-1.25)/1.45,0,1)))*(0.92+0.28*night),0.10,1.0);
      this.cloudCore.material.opacity=coreGlow*(elapsedSec<2.6?0.68:0.14);
      const midU=this.cloudMid.material.uniforms;
      const topU=this.cloudTop.material.uniforms;
      if(midU){
        midU.uTop.value.set(night>0.5?'#647082':'#a49b91');
        midU.uShadow.value.set(night>0.5?'#1e232c':'#3c3633');
        midU.uGlow.value.set(night>0.5?'#ff8528':'#ff8a34');
        midU.uGlowStrength.value=coreGlow*(0.72+0.48*night);
        midU.uOpacity.value=elapsedSec<2.55?0.94:0.56;
        this.cloudMid.material.depthWrite=elapsedSec<2.55;
      }
      if(topU){
        topU.uTop.value.set(night>0.5?'#9eb0c9':'#f5ede3');
        topU.uShadow.value.set(night>0.5?'#434d5e':'#8e847b');
        topU.uGlow.value.set(night>0.5?'#ff9c42':'#ffb266');
        topU.uGlowStrength.value=coreGlow*(0.42+0.42*night);
        topU.uOpacity.value=elapsedSec<2.55?0.92:0.44;
        this.cloudTop.material.depthWrite=elapsedSec<2.55;
      }

      if(elapsedSec < 3.4){
        const disperse=smooth(clamp((elapsedSec-2.35)/1.05,0,1));
        for(const p of b.cloudPuffs){
          const age=elapsedSec-p.delay;
          if(age<0) continue;
          const grow=smooth(clamp(age/0.82,0,1));
          const drift=age*4.2;
          let x=c.x, y=c.y, z=groundZ, sx=p.scale, sy=p.scale, sz=p.scale;
          if(p.tier==='stem'){
            // Rises from street (z=-20) straight through the breached board (z=0) up to tall cap base (z=+70)
            const riseH=lerp(-elevation+3, 70, clamp(p.frac*0.86 + grow*0.42, 0, 1));
            const r=p.rad*(0.65+0.50*grow)*(1+0.32*disperse);
            x=c.x+Math.cos(p.ang+age*0.5)*r+p.driftX*disperse;
            y=c.y+Math.sin(p.ang+age*0.5)*r+p.driftY*disperse;
            z=riseH+drift*0.85;
            const sc=p.scale*(0.48+0.78*grow)*(1-0.42*disperse);
            sx=sc*1.12; sy=sc*1.12; sz=sc*0.95;
          } else if(p.tier==='capRim'){
            // Blooms radially outward into a sculpted toroidal mushroom cap well above rooftops (z=+62..+102)
            const bloom=1-Math.pow(1-clamp(age/1.02,0,1),2.1);
            const r=p.radMax*(0.24+0.88*bloom)*(1+0.24*disperse);
            const curl=Math.sin(bloom*Math.PI)*8.5*p.rollDir;
            x=c.x+Math.cos(p.ang+bloom*0.28)*r;
            y=c.y+Math.sin(p.ang+bloom*0.28)*r;
            z=lerp(36, p.zTarget, bloom)+curl+drift*1.05;
            const sc=p.scale*(0.40+0.86*bloom)*(1-0.38*disperse);
            sx=sc*1.32; sy=sc*1.32; sz=sc*0.88;
          } else {
            // Billowing sunlit/moonlit upper crown dome (z=+86..+126)
            const bloom=1-Math.pow(1-clamp(age/1.10,0,1),2.0);
            const r=p.radMax*(0.25+0.85*bloom)*(1+0.22*disperse);
            x=c.x+Math.cos(p.ang)*r;
            y=c.y+Math.sin(p.ang)*r;
            z=lerp(42, p.zTarget, bloom)+drift*1.25;
            const sc=p.scale*(0.44+0.88*bloom)*(1-0.36*disperse);
            sx=sc*1.25; sy=sc*1.25; sz=sc*0.96;
          }
          x=clamp(x,u1+8,u2-8); y=clamp(y,v1+8,v2-8);
          const target=p.layer==='core'?this.cloudCore:(p.layer==='top'?this.cloudTop:this.cloudMid);
          if(target.count < target.instanceMatrix.count){
            this.place(target,x,y,z,sx,sy,sz,p.spin+age*0.6,age*0.35,age*0.25);
          }
        }
      }

      // 9) Lingering after-smoke drifting softly behind the settled outcome card (from 2.1s onward until restart/skip)
      if(elapsedSec>=2.05){
        const lingerBlend=smooth(clamp((elapsedSec-2.05)/0.75,0,1));
        for(const p of b.lingerPuffs){
          const cycle=(p.phase+elapsedSec*p.speed)%1;
          const env=Math.sin(cycle*Math.PI)*lingerBlend;
          if(env<0.05) continue;
          const r=p.r*(0.6+cycle*1.5);
          const x=clamp(c.x+Math.cos(p.ang+cycle*1.1)*r,u1+8,u2-8);
          const y=clamp(c.y+Math.sin(p.ang+cycle*1.1)*r,v1+8,v2-8);
          const z=lerp(-14, 72, cycle);
          const sc=p.scale*(0.65+0.75*cycle)*env;
          const target=cycle>0.62?this.cloudTop:this.cloudMid;
          if(target.count < target.instanceMatrix.count){
            this.place(target,x,y,z,sc*1.22,sc*1.22,sc*0.86,p.spin+cycle*1.8,0,0);
          }
        }
      }

      for(const m of batches) if(m) m.instanceMatrix.needsUpdate=true;
    }
    update(now){
      if(this.disposed||!this.visible||!this.board)return;
      this.updateGlyphYaw(now);
      const casRunning=this.cascadeFx?.update(now) ?? false;
      if(this.dirty||this.tweens.size||casRunning)this.drawBoard(now);
      if(this.openShards.length)this.drawOpenShards(now);
      this.drawBlast(now);
      if((this.tweens.size||this.openShards.length||casRunning||(this.blast && !this.blast.still)) && !document.hidden)this.request();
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
    blastDiagnostics() {
      const b = this.blast;
      return {
        active: !!b,
        still: !!b?.still,
        hitIndex: b?.index ?? null,
        elapsedMs: b ? Math.round(performance.now() - b.time) : 0,
        waveVisible: !!this.wave?.visible,
        streetFlashVisible: !!this.streetFlash?.visible,
        craterVisible: !!this.crater?.visible,
        craterRim: this.craterRim?.count || 0,
        blastShards: this.shards?.count || 0,
        flyingCars: this.flyingCars?.count || 0,
        flyingScooters: this.flyingScooters?.count || 0,
        houseChunks: this.houseChunks?.count || 0,
        fireSparks: this.fireSparks?.count || 0,
        facadeDebris: this.facadeDebris?.count || 0,
        signDebris: this.signDebris?.count || 0,
        carDebris: this.carDebris?.count || 0,
        streetDust: this.streetDust?.count || 0,
        cloudCore: this.cloudCore?.count || 0,
        cloudMid: this.cloudMid?.count || 0,
        cloudTop: this.cloudTop?.count || 0,
        summary: b?.summary || null
      };
    }
    cascadeDiagnostics(){
      return this.cascadeFx?.diagnostics() ?? { active: false };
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
        opening:this.tweens.size,blast:this.blast?.index??null,blastDetail:this.blastDiagnostics(),meshBatches:this.rows?this.batches.length:0,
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
