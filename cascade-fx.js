/* Four 3D Seven-District Cascade Anomalies mounted inside MineNativeBoard's E8 r178 root:
   1. meteor    (2.60s) - Glass glint omen -> skyline meteor strike -> BFS star-spark forks -> stardust settle
   2. lightning (2.20s) - Crosswalk omen flash -> sky bolt -> jagged blue-violet BFS arcs -> ion settle
   3. ufo       (3.00s) - Passing ground shadow -> hovering saucer + tractor beam + 2-spin straggler -> warp dot
   4. mage      (2.80s) - Holographic mage -> outer contour rune closure -> breath pause -> golden light butterflies
   All resources are cleanly owned and disposed via dispose(). */
(() => {
  'use strict';
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
  const elevation = 22;

  function hashSeed(seed) {
    let h = 2166136261 >>> 0;
    const s = String(seed);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) || 0x9e3779b9;
  }
  function createRng(seed) {
    let a = hashSeed(seed);
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Sculpted twin-wing butterfly geometry matching street/build_cascade_assets.py
  function makeButterflyGeo(T) {
    const pos = new Float32Array([
      // Right forewing (2 tris)
      0, .06, 0,   .92, .62, .28,   .78, -.05, .16,
      0, .06, 0,   .78, -.05, .16,  0, -.18, 0,
      // Right hindwing (2 tris)
      0, -.12, 0,  .64, -.16, .14,  .42, -.72, .18,
      0, -.12, 0,  .42, -.72, .18,  0, -.45, 0,
      // Left forewing (2 tris)
      0, .06, 0,  -.78, -.05, .16, -.92, .62, .28,
      0, .06, 0,   0, -.18, 0,     -.78, -.05, .16,
      // Left hindwing (2 tris)
      0, -.12, 0, -.42, -.72, .18, -.64, -.16, .14,
      0, -.12, 0,  0, -.45, 0,     -.42, -.72, .18,
    ]);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  }

  function makeRadialDiscMat(T, colorA, colorB, blending) {
    return new T.ShaderMaterial({
      uniforms: {
        uColA: { value: new T.Color(colorA) },
        uColB: { value: new T.Color(colorB) },
        uOpacity: { value: 0 },
        uRing: { value: 0.5 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 uColA, uColB; uniform float uOpacity, uRing; varying vec2 vUv;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float ring = exp(-abs(r - uRing) * 9.0);
          float core = exp(-r * r * 3.8);
          float a = clamp((ring * 0.95 + core * 0.72) * (1.0 - smoothstep(0.75, 1.0, r)), 0.0, 1.0) * uOpacity;
          vec3 col = mix(uColA, uColB, clamp(core + ring * 0.5, 0.0, 1.0));
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: blending ?? T.AdditiveBlending,
      side: T.DoubleSide,
    });
  }

  function makeTractorBeamMat(T) {
    return new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform float uTime, uOpacity; varying vec2 vUv;
        void main() {
          // vUv.y = 0 at ground bottom, 1 at saucer top
          float rings = 0.55 + 0.45 * sin((vUv.y * 18.0 - uTime * 11.0) * 3.14159);
          float edgeFade = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159);
          float a = (0.28 + 0.34 * rings) * (0.35 + 0.65 * edgeFade) * uOpacity;
          vec3 col = mix(vec3(0.32, 0.94, 0.98), vec3(0.92, 1.0, 1.0), rings * 0.6);
          gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
    });
  }

  class MineCascadeFx {
    constructor(board) {
      this.board = board;
      this.T = board.T;
      this.root = new this.T.Group();
      this.root.name = 'mine3-cascade-anomalies';
      this.root.visible = false;
      board.root.add(this.root);

      this.geometries = new Set();
      this.materials = new Set();
      this.batches = [];
      this.pose = new this.T.Object3D();
      this.active = null;
      this.peakButterflies = 0;
      this.buildMeshes();
    }

    ownGeo(g) { this.geometries.add(g); return g; }
    ownMat(m) { this.materials.add(m); return m; }
    makeBatch(name, geo, mat, cap, order = 11) {
      const mesh = new this.T.InstancedMesh(geo, mat, cap);
      mesh.name = name;
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.instanceMatrix.setUsage(this.T.DynamicDrawUsage);
      this.batches.push(mesh);
      this.root.add(mesh);
      return mesh;
    }
    place(mesh, x, y, z, sx = 1, sy = 1, sz = 1, rz = 0, rx = 0, ry = 0) {
      if (!mesh || mesh.count >= mesh.instanceMatrix.count) return;
      const p = this.pose;
      p.position.set(x, y, z);
      p.rotation.set(rx, ry, rz, 'XYZ');
      p.scale.set(sx, sy, sz);
      p.updateMatrix();
      mesh.setMatrixAt(mesh.count++, p.matrix);
    }

    buildMeshes() {
      const T = this.T;
      const unitBox = this.ownGeo(new T.BoxGeometry(1, 1, 1));
      const unitPlane = this.ownGeo(new T.PlaneGeometry(1, 1));
      const unitSphere = this.ownGeo(new T.IcosahedronGeometry(1, 1));
      const unitCone = this.ownGeo(new T.ConeGeometry(1, 1, 12, 1, true));
      unitCone.rotateX(Math.PI / 2); // align cone axis to +Z

      // 1) Shared glowing omen / impact ring & ground shadow disc
      this.omenMat = this.ownMat(makeRadialDiscMat(T, '#ffb84d', '#fff8d4', T.AdditiveBlending));
      this.omenDisc = new T.Mesh(unitPlane, this.omenMat);
      this.omenDisc.name = 'cascade-omen-disc';
      this.omenDisc.renderOrder = 10;
      this.omenDisc.visible = false;
      this.root.add(this.omenDisc);

      this.shadowMat = this.ownMat(new T.ShaderMaterial({
        uniforms: { uOpacity: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
          uniform float uOpacity; varying vec2 vUv;
          void main() {
            float r = length(vUv);
            float a = smoothstep(1.0, 0.25, r) * uOpacity;
            gl_FragColor = vec4(0.03, 0.06, 0.08, a);
          }
        `,
        transparent: true, depthWrite: false, side: T.DoubleSide,
      }));
      this.ufoShadow = new T.Mesh(unitPlane, this.shadowMat);
      this.ufoShadow.name = 'ufo-ground-shadow';
      this.ufoShadow.renderOrder = 7;
      this.ufoShadow.visible = false;
      this.root.add(this.ufoShadow);

      // 2) Meteor core + sweeping plasma tail
      this.meteorGroup = new T.Group();
      this.meteorGroup.name = 'anomaly-meteor-group';
      this.meteorGroup.visible = false;
      const mCoreMat = this.ownMat(new T.MeshBasicMaterial({ color: '#fff9df', transparent: true, opacity: 1.0, depthWrite: false }));
      const mTailMat = this.ownMat(new T.MeshBasicMaterial({ color: '#ff9024', transparent: true, opacity: 0.88, depthWrite: false, side: T.DoubleSide }));
      this.meteorCore = new T.Mesh(unitSphere, mCoreMat);
      this.meteorCore.scale.set(9.5, 9.5, 9.5);
      const tailGeo = this.ownGeo(new T.ConeGeometry(8.8, 96, 10, 1, true));
      tailGeo.translate(0, 48, 0);
      this.meteorTail = new T.Mesh(tailGeo, mTailMat);
      this.meteorGroup.add(this.meteorCore, this.meteorTail);
      this.meteorGroup.renderOrder = 12;
      this.root.add(this.meteorGroup);

      // 3) UFO saucer + volumetric cyan tractor beam
      this.ufoGroup = new T.Group();
      this.ufoGroup.name = 'anomaly-ufo-group';
      this.ufoGroup.visible = false;
      const hullGeo = this.ownGeo(new T.CylinderGeometry(16, 26, 5.2, 20));
      hullGeo.rotateX(Math.PI / 2);
      const hullMat = this.ownMat(new T.MeshBasicMaterial({ color: '#8fa3b3' }));
      const hullBottomGeo = this.ownGeo(new T.CylinderGeometry(26, 11, 4.2, 20));
      hullBottomGeo.rotateX(Math.PI / 2);
      hullBottomGeo.translate(0, 0, -4.6);
      const hullBotMat = this.ownMat(new T.MeshBasicMaterial({ color: '#596b78' }));
      const domeGeo = this.ownGeo(new T.SphereGeometry(11.5, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55));
      domeGeo.rotateX(Math.PI / 2);
      domeGeo.translate(0, 0, 2.2);
      const domeMat = this.ownMat(new T.MeshBasicMaterial({ color: '#7cf7ff', transparent: true, opacity: 0.85 }));
      const rimRingGeo = this.ownGeo(new T.TorusGeometry(24.5, 1.4, 8, 24));
      const rimRingMat = this.ownMat(new T.MeshBasicMaterial({ color: '#9dfffa', transparent: true, opacity: 0.96 }));
      this.ufoGroup.add(
        new T.Mesh(hullGeo, hullMat),
        new T.Mesh(hullBottomGeo, hullBotMat),
        new T.Mesh(domeGeo, domeMat),
        new T.Mesh(rimRingGeo, rimRingMat),
      );
      this.ufoGroup.renderOrder = 12;
      this.root.add(this.ufoGroup);

      this.beamMat = this.ownMat(makeTractorBeamMat(T));
      const beamGeo = this.ownGeo(new T.CylinderGeometry(11, 38, 1, 20, 1, true));
      beamGeo.rotateX(Math.PI / 2);
      beamGeo.translate(0, 0, -0.5); // extends from z=0 (saucer) down to z=-1 (board)
      this.ufoBeam = new T.Mesh(beamGeo, this.beamMat);
      this.ufoBeam.name = 'ufo-tractor-beam';
      this.ufoBeam.visible = false;
      this.ufoBeam.renderOrder = 11;
      this.root.add(this.ufoBeam);

      // 4) Holographic Mage projection (stylized cloak + pointed hat + glowing staff + arcane sigil ring)
      this.mageGroup = new T.Group();
      this.mageGroup.name = 'anomaly-mage-group';
      this.mageGroup.visible = false;
      this.mageCloakMat = this.ownMat(new T.MeshBasicMaterial({ color: '#58b4ff', transparent: true, opacity: 0.68, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }));
      this.mageGoldMat = this.ownMat(new T.MeshBasicMaterial({ color: '#ffdf78', transparent: true, opacity: 0.92, depthWrite: false, blending: T.AdditiveBlending }));
      const robeGeo = this.ownGeo(new T.ConeGeometry(11, 28, 12, 1, true));
      robeGeo.rotateX(Math.PI / 2); robeGeo.translate(0, 0, 14);
      const headGeo = this.ownGeo(new T.IcosahedronGeometry(3.6, 1));
      headGeo.translate(0, 0, 30.5);
      const hatBrimGeo = this.ownGeo(new T.RingGeometry(3.5, 10.5, 14));
      hatBrimGeo.translate(0, 0, 33.2);
      const hatConeGeo = this.ownGeo(new T.ConeGeometry(4.6, 12, 10));
      hatConeGeo.rotateX(Math.PI / 2); hatConeGeo.translate(-0.6, 0, 39.2);
      const staffGeo = this.ownGeo(new T.CylinderGeometry(0.65, 0.55, 38, 6));
      staffGeo.rotateX(Math.PI / 2); staffGeo.translate(10.5, 0, 22);
      const orbGeo = this.ownGeo(new T.IcosahedronGeometry(3.2, 1));
      orbGeo.translate(10.5, 0, 42.5);
      const sigilGeo = this.ownGeo(new T.RingGeometry(16, 18.5, 32));
      sigilGeo.translate(0, 0, 1.5);
      this.mageSigil = new T.Mesh(sigilGeo, this.mageGoldMat);
      this.mageGroup.add(
        new T.Mesh(robeGeo, this.mageCloakMat),
        new T.Mesh(headGeo, this.mageCloakMat),
        new T.Mesh(hatBrimGeo, this.mageCloakMat),
        new T.Mesh(hatConeGeo, this.mageCloakMat),
        new T.Mesh(staffGeo, this.mageGoldMat),
        new T.Mesh(orbGeo, this.mageGoldMat),
        this.mageSigil,
      );
      this.mageGroup.renderOrder = 12;
      this.root.add(this.mageGroup);

      // 5) Instanced glowing beam/arc/rune bars (used by meteor trails, lightning bolts/forks, and mage rune contours!)
      this.beamBarMat = this.ownMat(new T.MeshBasicMaterial({ color: '#ffd978', transparent: true, opacity: 0.94, depthWrite: false, blending: T.AdditiveBlending }));
      this.beamBars = this.makeBatch('cascade-glow-beams', unitBox, this.beamBarMat, 480, 11);

      // 6) Instanced luminous sparks / stardust / rune nodes / frontier glints
      this.sparkMat = this.ownMat(new T.MeshBasicMaterial({ color: '#fff4c2', transparent: true, opacity: 0.92, depthWrite: false, blending: T.AdditiveBlending }));
      this.sparks = this.makeBatch('cascade-glow-sparks', unitSphere, this.sparkMat, 260, 12);

      // 7) Instanced golden 3D light butterflies (vivid in both daylight and night!)
      const bflyGeo = this.ownGeo(makeButterflyGeo(T));
      this.butterflyMat = this.ownMat(new T.MeshBasicMaterial({ color: '#ffd347', transparent: true, opacity: 0.95, depthWrite: false, side: T.DoubleSide }));
      this.butterflies = this.makeBatch('cascade-light-butterflies', bflyGeo, this.butterflyMat, 220, 12);
    }

    cellPos(index) {
      return this.board.cells[index] || { x: 0, y: 0 };
    }

    gridCornerPos(col, row) {
      const xs = this.board.xEdges, ys = this.board.yEdges;
      const c = clamp(col, 0, xs.length - 1);
      const r = clamp(row, 0, ys.length - 1);
      return { x: xs[c], y: ys[r] };
    }

    // Place a glowing 3D bar from (x1,y1,z1) to (x2,y2,z2) with thickness w
    placeSegment(mesh, x1, y1, z1, x2, y2, z2, w) {
      const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
      const len = Math.hypot(dx, dy, dz);
      if (len < 0.05) return;
      const mx = (x1 + x2) * 0.5, my = (y1 + y2) * 0.5, mz = (z1 + z2) * 0.5;
      const yaw = Math.atan2(dy, dx);
      const horiz = Math.hypot(dx, dy);
      const pitch = -Math.atan2(dz, horiz);
      this.place(mesh, mx, my, mz, len, w, w, yaw, 0, pitch);
    }

    start(plan, { reduced = false, winGlint = false } = {}) {
      this.stop();
      const now = performance.now();
      const mobile = typeof window !== 'undefined' && window.innerWidth < 650;
      const rng = createRng((plan.fxSeed || 'fx') + ':vfx:' + (plan.anomalyId || 'win') + ':' + plan.originIndex);

      // Precompute flattened contour segments in board-local metres
      const contourPts = [];
      for (const loop of (plan.contourLoops || [])) {
        for (let i = 0; i < loop.length - 1; i++) {
          const a = this.gridCornerPos(loop[i][0], loop[i][1]);
          const b = this.gridCornerPos(loop[i + 1][0], loop[i + 1][1]);
          contourPts.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
        }
      }

      // Precompute lightning jitter midpoints for each edge
      const edgeJitters = (plan.edges || []).map(() => ({
        jx: (rng() - 0.5) * this.board.unit * 0.34,
        jy: (rng() - 0.5) * this.board.unit * 0.34,
        jz: 1.5 + rng() * 5.0,
      }));

      // Precompute golden butterflies for mage anomaly (scaled down on mobile!)
      const bflyList = [];
      if (plan.anomalyId === 'mage' && !reduced && !winGlint) {
        const perCell = mobile ? 2 : 4;
        const maxBfly = mobile ? 72 : 190;
        const nodes = plan.orderedNodes || [];
        for (const node of nodes) {
          const cp = this.cellPos(node.index);
          const tOpen = plan.openTimes.get(node.index) ?? 1.78;
          for (let k = 0; k < perCell && bflyList.length < maxBfly; k++) {
            const ang = rng() * Math.PI * 2;
            bflyList.push({
              x0: cp.x + (rng() - 0.5) * this.board.cellW * 0.65,
              y0: cp.y + (rng() - 0.5) * this.board.cellH * 0.65,
              t0: tOpen + rng() * 0.14,
              vx: Math.cos(ang) * (18 + rng() * 34),
              vy: Math.sin(ang) * (18 + rng() * 34),
              vz: 16 + rng() * 24,
              scale: 7.5 + rng() * 6.2,
              flapFreq: 18 + rng() * 11,
              phase: rng() * Math.PI * 2,
              yaw: ang,
            });
          }
        }
      }

      // Precompute stardust / sparkle motes
      const motes = [];
      const nMotes = mobile ? 48 : 110;
      const originP = this.cellPos(plan.originIndex);
      for (let i = 0; i < nMotes; i++) {
        const ang = rng() * Math.PI * 2;
        const r = rng() * this.board.unit * 2.4;
        motes.push({
          x0: originP.x + Math.cos(ang) * r,
          y0: originP.y + Math.sin(ang) * r,
          z0: 2 + rng() * 14,
          vz: 10 + rng() * 26,
          driftX: (rng() - 0.5) * 28,
          driftY: (rng() - 0.5) * 28,
          scale: 1.4 + rng() * 2.6,
          delay: rng() * 0.65,
        });
      }

      this.active = {
        plan,
        reduced: !!reduced,
        winGlint: !!winGlint,
        mobile,
        startMs: now,
        duration: winGlint ? 0.85 : (reduced ? 0.68 : plan.duration),
        contourPts,
        edgeJitters,
        bflyList,
        motes,
        fxSignature: +(rng() * 1000).toFixed(3),
      };
      this.root.visible = true;
      this.board.dirty = true;
      this.board.request();
    }

    stop() {
      this.active = null;
      this.root.visible = false;
      this.omenDisc.visible = false;
      this.ufoShadow.visible = false;
      this.meteorGroup.visible = false;
      this.ufoGroup.visible = false;
      this.ufoBeam.visible = false;
      this.mageGroup.visible = false;
      for (const b of this.batches) {
        b.count = 0;
        b.instanceMatrix.needsUpdate = true;
      }
    }

    isActive() {
      return !!this.active;
    }

    // Returns cell lid animation state for MineNativeBoard.drawBoard(now) so glass lids
    // synchronize strictly with the anomaly clock instead of the 335ms default cap!
    cellLidState(index, now) {
      const a = this.active;
      if (!a || a.reduced || a.winGlint || !a.plan.revealedSet?.has(index)) return null;
      const sec = Math.max(0, (now - a.startMs) / 1000);
      const tOpen = a.plan.openTimes.get(index) ?? 0;
      const aid = a.plan.anomalyId;
      if (aid === 'ufo') {
        const isStraggler = index === a.plan.stragglerIndex;
        if (isStraggler) {
          // Holds still until 1.68s, wobbles 1.68..1.92s, spins TWO full comedic turns 1.92..2.22s, zips up 2.22..2.52s!
          if (sec < 1.68) return { mode: 'closed' };
          if (sec < 1.92) {
            const w = (sec - 1.68) / 0.24;
            return { mode: 'ufo-wobble', lift: 1.8 * Math.sin(w * Math.PI), spin: Math.sin(w * 24) * 0.28, scale: 1 };
          }
          if (sec < 2.22) {
            const p = (sec - 1.92) / 0.30;
            return { mode: 'ufo-spin', lift: 4.0 + p * 9.0, spin: p * Math.PI * 4.0, scale: 1 - p * 0.12 };
          }
          if (sec < 2.54) {
            const p = (sec - 2.22) / 0.32;
            const ep = p * p;
            return { mode: 'ufo-suck', lift: 13.0 + ep * 58.0, spin: Math.PI * 4.0 + p * 6.0, scale: Math.max(0.04, 0.88 * (1 - p * 0.92)) };
          }
          return { mode: 'opened' };
        }
        if (sec < tOpen) return { mode: 'closed' };
        const p = (sec - tOpen) / 0.44;
        if (p >= 1) return { mode: 'opened' };
        return { mode: 'ufo-suck', lift: p * p * 66.0, spin: p * 5.2, scale: Math.max(0.04, 1 - p * 0.90) };
      }
      if (sec < tOpen) return { mode: 'closed' };
      const dur = aid === 'mage' ? 0.32 : 0.36;
      const p = (sec - tOpen) / dur;
      if (p >= 1) return { mode: 'opened' };
      return { mode: 'split', progress: smooth(p) };
    }

    update(now) {
      const a = this.active;
      if (!a) return false;
      const sec = Math.max(0, (now - a.startMs) / 1000);
      if (sec >= a.duration) {
        this.stop();
        this.board.dirty = true;
        return false;
      }

      // Reset frame batches & actors
      this.omenDisc.visible = false;
      this.ufoShadow.visible = false;
      this.meteorGroup.visible = false;
      this.ufoGroup.visible = false;
      this.ufoBeam.visible = false;
      this.mageGroup.visible = false;
      for (const b of this.batches) b.count = 0;

      const night = this.board.nightFactor || 0;
      const unit = this.board.unit;
      const plan = a.plan;
      const origin = this.cellPos(plan.originIndex);
      const cCenter = {
        x: lerp(this.board.xEdges[0], this.board.xEdges[this.board.cols], (plan.centroidRC[1] + 0.5) / this.board.cols),
        y: lerp(this.board.yEdges[0], this.board.yEdges[this.board.rows], (plan.centroidRC[0] + 0.5) / this.board.rows),
      };

      // Reduced-motion or win-glint: clean static contour glow, no frantic particles!
      if (a.reduced || a.winGlint) {
        const env = Math.sin(clamp(sec / a.duration, 0, 1) * Math.PI);
        this.beamBarMat.color.set(a.winGlint ? '#ffea8a' : '#8ef7d2');
        this.beamBarMat.opacity = 0.85 * env;
        const w = clamp(unit * 0.032, 1.4, 3.8);
        for (const s of a.contourPts) {
          this.placeSegment(this.beamBars, s.ax, s.ay, 2.2, s.bx, s.by, 2.2, w);
        }
        for (const b of this.batches) b.instanceMatrix.needsUpdate = true;
        return true;
      }

      // Keep board leaves redrawing while lids are sequentially opening
      this.board.dirty = true;

      if (plan.anomalyId === 'meteor') {
        this.drawMeteor(sec, origin, unit, night, a);
      } else if (plan.anomalyId === 'lightning') {
        this.drawLightning(sec, origin, unit, night, a);
      } else if (plan.anomalyId === 'ufo') {
        this.drawUfo(sec, origin, cCenter, unit, night, a);
      } else {
        this.drawMage(sec, origin, cCenter, unit, night, a);
      }

      if (this.butterflies.count > this.peakButterflies) this.peakButterflies = this.butterflies.count;
      for (const b of this.batches) b.instanceMatrix.needsUpdate = true;
      return true;
    }

    drawMeteor(sec, origin, unit, night, a) {
      const plan = a.plan;
      // 0–0.38s: Golden glass-facade specular sweep omen across clicked cell & neighbors
      if (sec < 0.42) {
        const p = smooth(sec / 0.42);
        this.omenDisc.visible = true;
        this.omenDisc.position.set(origin.x + (p - 0.5) * unit * 1.4, origin.y - (p - 0.5) * unit * 0.9, 1.6);
        const sc = unit * (1.2 + p * 1.6);
        this.omenDisc.scale.set(sc, sc * 0.42, 1);
        this.omenMat.uniforms.uColA.value.set('#ffb84a');
        this.omenMat.uniforms.uColB.value.set('#fff9dc');
        this.omenMat.uniforms.uRing.value = 0.25 + p * 0.65;
        this.omenMat.uniforms.uOpacity.value = Math.sin(p * Math.PI) * (0.78 + 0.2 * night);
      }
      // 0.34–0.92s: Blazing golden meteor streaks visibly across the Taichung skyline straight into clicked origin cell!
      if (sec >= 0.32 && sec <= 0.94) {
        const p = clamp((sec - 0.32) / 0.54, 0, 1);
        const ep = p * p * (1.55 - 0.55 * p);
        const startX = origin.x + unit * 2.35, startY = origin.y - unit * 1.45, startZ = 142;
        const mx = lerp(startX, origin.x, ep);
        const my = lerp(startY, origin.y, ep);
        const mz = lerp(startZ, 4.0, ep);
        this.meteorGroup.visible = true;
        this.meteorGroup.position.set(mx, my, mz);
        const dir = new this.T.Vector3(startX - origin.x, startY - origin.y, startZ - 4.0).normalize();
        this.meteorGroup.quaternion.setFromUnitVectors(new this.T.Vector3(0, 1, 0), dir);
        const sc = 1.05 + 0.35 * (1 - p);
        this.meteorGroup.scale.setScalar(sc);
        // Glowing trail beads behind meteor
        this.sparkMat.color.set('#ffd269');
        this.sparkMat.opacity = 0.96;
        for (let k = 1; k <= 14; k++) {
          const back = k * 8.2;
          const s = Math.max(1.4, (7.6 - k * 0.44));
          this.place(this.sparks, mx + dir.x * back, my + dir.y * back, mz + dir.z * back, s, s, s);
        }
      }
      // 0.84–1.55s: Bright golden-white impact star-ring at origin
      if (sec >= 0.83 && sec <= 1.62) {
        const p = clamp((sec - 0.83) / 0.78, 0, 1);
        this.omenDisc.visible = true;
        this.omenDisc.position.set(origin.x, origin.y, 1.8);
        const sc = unit * (0.9 + p * 3.2);
        this.omenDisc.scale.set(sc, sc, 1);
        this.omenMat.uniforms.uColA.value.set('#ffaa38');
        this.omenMat.uniforms.uColB.value.set('#ffffff');
        this.omenMat.uniforms.uRing.value = 0.15 + p * 0.82;
        this.omenMat.uniforms.uOpacity.value = (1 - smooth(p)) * (0.96 + 0.15 * night);
      }
      // 0.86–2.35s: Star-sparks race along exact BFS edges of change.revealed, splitting at forks!
      if (sec >= 0.84) {
        this.beamBarMat.color.set('#ffe285');
        this.beamBarMat.opacity = clamp(1 - smooth((sec - 1.85) / 0.65), 0.05, 0.95);
        this.sparkMat.color.set('#fff8d6');
        this.sparkMat.opacity = clamp(1 - smooth((sec - 1.95) / 0.60), 0.05, 0.96);
        const w = clamp(unit * 0.036, 1.8, 4.2);
        for (const e of plan.edges) {
          const tFrom = plan.openTimes.get(e.from) ?? 0.86;
          const tTo = plan.openTimes.get(e.to) ?? (tFrom + 0.14);
          if (sec < tFrom) continue;
          const p = clamp((sec - tFrom) / Math.max(0.06, tTo - tFrom), 0, 1);
          const fade = 1 - smooth((sec - (tTo + 0.35)) / 0.55);
          if (fade <= 0.02) continue;
          const pa = this.cellPos(e.from), pb = this.cellPos(e.to);
          const hx = lerp(pa.x, pb.x, p), hy = lerp(pa.y, pb.y, p);
          this.placeSegment(this.beamBars, pa.x, pa.y, 2.8, hx, hy, 2.8, w * fade);
          if (p < 1) {
            const ss = clamp(unit * 0.09, 3.8, 7.5);
            this.place(this.sparks, hx, hy, 3.6, ss, ss, ss);
          }
        }
        // Rising golden stardust motes + subtle frontier number highlights
        const dustEnv = smooth((sec - 0.86) / 0.35) * (1 - smooth((sec - 1.90) / 0.70));
        for (const m of a.motes) {
          const mt = sec - 0.86 - m.delay;
          if (mt < 0 || dustEnv <= 0.03) continue;
          const s = m.scale * dustEnv;
          this.place(this.sparks, m.x0 + m.driftX * mt, m.y0 + m.driftY * mt, m.z0 + m.vz * mt, s, s, s);
        }
      }
    }

    drawLightning(sec, origin, unit, night, a) {
      const plan = a.plan;
      // 0–0.36s: Localized crosswalk pre-charge flash right on the road beneath clicked cell
      if (sec < 0.38) {
        const pulse = Math.sin(clamp(sec / 0.36, 0, 1) * Math.PI);
        this.omenDisc.visible = true;
        this.omenDisc.position.set(origin.x, origin.y, -elevation + 0.75);
        const sc = unit * (1.1 + pulse * 0.65);
        this.omenDisc.scale.set(sc, sc * 0.65, 1);
        this.omenMat.uniforms.uColA.value.set('#5a7dff');
        this.omenMat.uniforms.uColB.value.set('#d8f6ff');
        this.omenMat.uniforms.uRing.value = 0.42;
        this.omenMat.uniforms.uOpacity.value = pulse * (0.85 + 0.25 * night);
      }
      // 0.35–0.92s: Sky-to-board jagged blue-violet primary lightning bolt!
      this.beamBarMat.color.set('#80a8ff');
      this.sparkMat.color.set('#e0f4ff');
      if (sec >= 0.35 && sec <= 0.92) {
        const p = (sec - 0.35) / 0.57;
        const flicker = 0.65 + 0.35 * Math.sin(sec * 95);
        const env = (1 - smooth((p - 0.35) / 0.65)) * flicker;
        this.beamBarMat.opacity = clamp(env * 1.15, 0.1, 1.0);
        const segs = 7;
        let px = origin.x + unit * 0.35, py = origin.y - unit * 0.25, pz = 210;
        for (let k = 1; k <= segs; k++) {
          const u = k / segs;
          const jx = k === segs ? 0 : Math.sin(k * 4.7 + Math.floor(sec * 24)) * 18;
          const jy = k === segs ? 0 : Math.cos(k * 3.9 + Math.floor(sec * 24)) * 18;
          const nx = lerp(origin.x + unit * 0.35, origin.x, u) + jx;
          const ny = lerp(origin.y - unit * 0.25, origin.y, u) + jy;
          const nz = lerp(210, 2.2, u);
          this.placeSegment(this.beamBars, px, py, pz, nx, ny, nz, 4.4 * env);
          px = nx; py = ny; pz = nz;
        }
        // Impact electric flash on board
        this.omenDisc.visible = true;
        this.omenDisc.position.set(origin.x, origin.y, 1.9);
        const sc = unit * (1.2 + p * 1.8);
        this.omenDisc.scale.set(sc, sc, 1);
        this.omenMat.uniforms.uColA.value.set('#6d6bff');
        this.omenMat.uniforms.uColB.value.set('#ffffff');
        this.omenMat.uniforms.uRing.value = 0.22 + p * 0.65;
        this.omenMat.uniforms.uOpacity.value = env * 0.95;
      }
      // 0.36–2.05s: Jagged blue-violet arcs fork strictly along plan.edges!
      if (sec >= 0.36) {
        const globalFade = 1 - smooth((sec - 1.55) / 0.58);
        this.beamBarMat.opacity = Math.max(0.05, globalFade * 0.95);
        this.sparkMat.opacity = Math.max(0.05, globalFade * 0.92);
        const w = clamp(unit * 0.032, 1.6, 3.6);
        for (let ei = 0; ei < plan.edges.length; ei++) {
          const e = plan.edges[ei];
          const tFrom = plan.openTimes.get(e.from) ?? 0.38;
          const tTo = plan.openTimes.get(e.to) ?? (tFrom + 0.12);
          if (sec < tFrom) continue;
          const p = clamp((sec - tFrom) / Math.max(0.05, tTo - tFrom), 0, 1);
          const fade = (1 - smooth((sec - (tTo + 0.28)) / 0.45)) * globalFade;
          if (fade <= 0.02) continue;
          const pa = this.cellPos(e.from), pb = this.cellPos(e.to);
          const jit = a.edgeJitters[ei];
          const mx = (pa.x + pb.x) * 0.5 + jit.jx;
          const my = (pa.y + pb.y) * 0.5 + jit.jy;
          const mz = 2.6 + jit.jz;
          if (p <= 0.5) {
            const q = p * 2;
            this.placeSegment(this.beamBars, pa.x, pa.y, 2.5, lerp(pa.x, mx, q), lerp(pa.y, my, q), lerp(2.5, mz, q), w * fade);
          } else {
            const q = (p - 0.5) * 2;
            this.placeSegment(this.beamBars, pa.x, pa.y, 2.5, mx, my, mz, w * fade);
            this.placeSegment(this.beamBars, mx, my, mz, lerp(mx, pb.x, q), lerp(my, pb.y, q), lerp(mz, 2.5, q), w * fade);
          }
          if (p < 1) {
            const s = clamp(unit * 0.075, 3.0, 6.2);
            this.place(this.sparks, pb.x, pb.y, 3.2, s * fade, s * fade, s * fade);
          }
        }
      }
    }

    drawUfo(sec, origin, cCenter, unit, night, a) {
      const plan = a.plan;
      const stragglerPos = this.cellPos(plan.stragglerIndex);
      // 0–0.65s: Dark saucer shadow glides across asphalt and board while buses continue moving!
      if (sec < 2.35) {
        const sIn = smooth(sec / 0.45);
        const sOut = 1 - smooth((sec - 1.95) / 0.42);
        const sweepX = sec < 0.65
          ? lerp(cCenter.x - unit * 2.2, origin.x, smooth(sec / 0.65))
          : sec < 1.85
            ? lerp(origin.x, cCenter.x, smooth((sec - 0.65) / 1.15))
            : lerp(cCenter.x, stragglerPos.x, smooth((sec - 1.85) / 0.35));
        const sweepY = sec < 0.65
          ? lerp(cCenter.y + unit * 1.4, origin.y, smooth(sec / 0.65))
          : sec < 1.85
            ? lerp(origin.y, cCenter.y, smooth((sec - 0.65) / 1.15))
            : lerp(cCenter.y, stragglerPos.y, smooth((sec - 1.85) / 0.35));

        this.ufoShadow.visible = true;
        this.ufoShadow.position.set(sweepX, sweepY, -elevation + 0.72);
        const shScale = unit * 1.35 * (0.85 + 0.2 * sIn);
        this.ufoShadow.scale.set(shScale, shScale, 1);
        this.shadowMat.uniforms.uOpacity.value = sIn * sOut * (0.58 - 0.20 * night);

        // 0.55–3.00s: Hovering sleek UFO saucer + cyan-white tractor beam!
        if (sec >= 0.52) {
          this.ufoGroup.visible = true;
          let ux = sweepX, uy = sweepY, uz = 74, uScale = 1.15;
          if (sec < 0.85) {
            const p = smooth((sec - 0.52) / 0.33);
            uz = lerp(145, 72, p);
            uScale = lerp(0.55, 1.25, p);
          } else if (sec > 2.48) {
            // Warp-away shrink into a twinkling point!
            const p = clamp((sec - 2.48) / 0.50, 0, 1);
            const ep = p * p;
            uz = lerp(72, 290, ep);
            uScale = Math.max(0.04, 1.25 * (1 - p * 0.96));
          }
          this.ufoGroup.position.set(ux, uy, uz);
          this.ufoGroup.rotation.set(Math.sin(sec * 2.6) * 0.08, Math.cos(sec * 2.1) * 0.08, sec * 2.4);
          this.ufoGroup.scale.setScalar(uScale);

          // Tractor beam cone active 0.62..2.50s
          if (sec >= 0.60 && sec <= 2.52) {
            const bIn = smooth((sec - 0.60) / 0.16);
            const bOut = 1 - smooth((sec - 2.34) / 0.18);
            this.ufoBeam.visible = true;
            this.ufoBeam.position.set(ux, uy, uz - 4);
            const beamRadius = clamp(unit * 0.52, 22, 48) / 38;
            this.ufoBeam.scale.set(beamRadius, beamRadius, uz - 3);
            this.beamMat.uniforms.uTime.value = sec;
            this.beamMat.uniforms.uOpacity.value = bIn * bOut * (0.88 + 0.15 * night);

            // Ascending energy motes inside beam
            this.sparkMat.color.set('#a8ffff');
            this.sparkMat.opacity = bIn * bOut * 0.88;
            for (let k = 0; k < (a.mobile ? 14 : 26); k++) {
              const cyc = ((sec * 1.45 + k / 26) % 1);
              const ang = k * 2.399 + sec * 3.8;
              const rad = lerp(unit * 0.52, 8, cyc);
              const s = 2.0 + (1 - cyc) * 2.5;
              this.place(this.sparks, ux + Math.cos(ang) * rad, uy + Math.sin(ang) * rad, lerp(2, uz - 6, cyc), s, s, s);
            }
          }
        }
      }
    }

    drawMage(sec, origin, cCenter, unit, night, a) {
      const plan = a.plan;
      // 0–2.65s: Holographic Mage projection above origin cell + rotating arcane sigil
      if (sec < 2.68) {
        const mIn = smooth(sec / 0.42);
        const mOut = 1 - smooth((sec - 2.08) / 0.58);
        const env = mIn * mOut;
        this.mageGroup.visible = env > 0.02;
        this.mageGroup.position.set(origin.x, origin.y, 4 + Math.sin(sec * 3.2) * 2.2 + (1 - mOut) * 16);
        this.mageGroup.rotation.z = sec * 0.45;
        this.mageGroup.scale.setScalar(clamp(unit * 0.015, 0.85, 1.55) * (0.75 + 0.25 * mIn));
        this.mageSigil.rotation.z = -sec * 1.8;
        this.mageCloakMat.opacity = env * (0.65 + 0.22 * night);
        this.mageGoldMat.opacity = env * (0.92 + 0.15 * night);
      }
      // 0.12–2.25s: Luminous golden rune strokes trace strictly along outer contourLoops!
      const totalSegs = a.contourPts.length;
      if (totalSegs > 0 && sec >= 0.10 && sec < 2.35) {
        const drawProg = clamp((sec - 0.10) / 1.42, 0, 1);
        const pausePulse = (sec >= 1.52 && sec <= 1.78) ? (1.0 + 0.35 * Math.sin((sec - 1.52) / 0.26 * Math.PI)) : 1.0;
        const fade = 1 - smooth((sec - 1.88) / 0.46);
        this.beamBarMat.color.set('#ffd966');
        this.beamBarMat.opacity = clamp(fade * 0.96, 0.05, 1.0);
        this.sparkMat.color.set('#fff3b0');
        this.sparkMat.opacity = clamp(fade * 0.95, 0.05, 1.0);
        const w = clamp(unit * 0.032, 1.8, 3.8) * pausePulse;
        const shown = drawProg * totalSegs;
        for (let i = 0; i < totalSegs; i++) {
          if (i >= shown) break;
          const s = a.contourPts[i];
          const frac = clamp(shown - i, 0, 1);
          const ex = lerp(s.ax, s.bx, frac), ey = lerp(s.ay, s.by, frac);
          this.placeSegment(this.beamBars, s.ax, s.ay, 2.4, ex, ey, 2.4, w);
          if (i % 3 === 0 || frac < 1) {
            const ns = clamp(unit * 0.055, 2.4, 4.8) * pausePulse;
            this.place(this.sparks, ex, ey, 2.8, ns, ns, ns);
          }
        }
      }
      // 1.76–2.80s: Golden 3D light butterflies rise from inside out & drift clear of frontier numbers!
      if (sec >= 1.74 && a.bflyList.length) {
        const globalFade = 1 - smooth((sec - 2.38) / 0.42);
        this.butterflyMat.opacity = clamp(globalFade * 0.96, 0.05, 0.96);
        for (const bf of a.bflyList) {
          const age = sec - bf.t0;
          if (age < 0) continue;
          const pop = smooth(clamp(age / 0.18, 0, 1));
          const x = bf.x0 + bf.vx * age;
          const y = bf.y0 + bf.vy * age;
          const z = 3.0 + bf.vz * age + Math.sin(age * 5.0 + bf.phase) * 3.5;
          const flap = 0.35 + 0.65 * Math.abs(Math.sin(age * bf.flapFreq + bf.phase));
          const sc = bf.scale * pop * globalFade;
          this.place(this.butterflies, x, y, z, sc, sc, sc * flap, bf.yaw + Math.sin(age * 3 + bf.phase) * 0.4, 0.28, 0);
        }
      }
    }

    diagnostics() {
      const a = this.active;
      return {
        active: !!a,
        anomalyId: a?.plan?.anomalyId ?? null,
        elapsedMs: a ? Math.round(performance.now() - a.startMs) : 0,
        reduced: !!a?.reduced,
        winGlint: !!a?.winGlint,
        mobileScaled: !!a?.mobile,
        beamBars: this.beamBars?.count || 0,
        sparks: this.sparks?.count || 0,
        butterflies: this.butterflies?.count || 0,
        peakButterflies: this.peakButterflies,
        meteorVisible: !!this.meteorGroup?.visible,
        ufoVisible: !!this.ufoGroup?.visible,
        mageVisible: !!this.mageGroup?.visible,
        fxSignature: a?.fxSignature ?? null,
      };
    }

    dispose() {
      this.stop();
      this.root.removeFromParent();
      for (const b of this.batches) b.dispose();
      for (const g of this.geometries) g.dispose();
      for (const m of this.materials) m.dispose();
      this.batches.length = 0;
      this.geometries.clear();
      this.materials.clear();
    }
  }

  window.MineCascadeFx = MineCascadeFx;
})();
