/* Seven-District Cascade Anomaly Director:
   - Authoritative trigger evaluation from MineGame change.revealed
   - Cross-game 4-anomaly shuffle bag (no consecutive repeats across refills)
   - Exact 8-neighbor BFS branching tree, boundary contour loop(s), and frontier number cluster
   - Zero mutation of MineGame mine placement, scoring, or win/loss rules. */
(() => {
  'use strict';

  const WITCH_SPELL = Object.freeze({
    closeup: 0.72, release: 4.35, board: 4.93, firstHit: 4.97, wave: 1.15, finish: 7.15,
  });
  const ANOMALIES = Object.freeze({
    meteor: Object.freeze({ id: 'meteor', label: '隕石星爆', duration: 2.60 }),
    lightning: Object.freeze({ id: 'lightning', label: '落雷巡街', duration: 2.20 }),
    ufo: Object.freeze({ id: 'ufo', label: 'UFO 吸盤', duration: 3.00 }),
    mage: Object.freeze({ id: 'mage', label: '月蝶女巫', duration: WITCH_SPELL.finish, spell: WITCH_SPELL }),
  });
  const ANOMALY_IDS = Object.freeze(['meteor', 'lightning', 'ufo', 'mage']);
  const THRESHOLDS = Object.freeze({ beginner: 12, intermediate: 24, expert: 30 });
  const MAX_PER_GAME = 2;
  const MIN_SAFE_MOVES_BETWEEN = 3;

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

  // Extract ordered perimeter boundary edges of revealedSet in grid corner coordinates
  // (col in 0..cols, row in 0..rows). Automatically leaves flags, mines & unopened islands carved out.
  function buildContourLoops(revealedSet, rows, cols) {
    const segs = [];
    const has = (r, c) => r >= 0 && r < rows && c >= 0 && c < cols && revealedSet.has(r * cols + c);
    for (const idx of revealedSet) {
      const r = Math.floor(idx / cols), c = idx % cols;
      // Top edge (r, c) -> (r, c+1)
      if (!has(r - 1, c)) segs.push([[c, r], [c + 1, r]]);
      // Right edge (r, c+1) -> (r+1, c+1)
      if (!has(r, c + 1)) segs.push([[c + 1, r], [c + 1, r + 1]]);
      // Bottom edge (r+1, c+1) -> (r+1, c)
      if (!has(r + 1, c)) segs.push([[c + 1, r + 1], [c, r + 1]]);
      // Left edge (r+1, c) -> (r, c)
      if (!has(r, c - 1)) segs.push([[c, r + 1], [c, r]]);
    }
    const key = p => p[0] + ',' + p[1];
    const adj = new Map();
    for (let i = 0; i < segs.length; i++) {
      const k = key(segs[i][0]);
      const list = adj.get(k) || [];
      list.push(i);
      adj.set(k, list);
    }
    const used = new Uint8Array(segs.length);
    const loops = [];
    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      const loop = [];
      let cur = i;
      let guard = 0;
      while (cur !== -1 && !used[cur] && guard++ < segs.length + 2) {
        used[cur] = 1;
        loop.push(segs[cur][0]);
        const endK = key(segs[cur][1]);
        const nextList = adj.get(endK) || [];
        cur = nextList.find(id => !used[id]) ?? -1;
      }
      if (loop.length >= 3) {
        loop.push(loop[0]); // close loop
        loops.push(loop);
      }
    }
    loops.sort((a, b) => b.length - a.length);
    return loops;
  }

  // Find the largest 8-connected cluster of newly opened number cells so the closing shot frames readable clues.
  function findLargestNumberCluster(numberCells, rows, cols) {
    if (!numberCells.length) return [];
    const numSet = new Set(numberCells);
    const seen = new Set();
    let best = [];
    for (const start of numberCells) {
      if (seen.has(start)) continue;
      const comp = [];
      const q = [start];
      seen.add(start);
      for (let qi = 0; qi < q.length; qi++) {
        const idx = q[qi];
        comp.push(idx);
        const r = Math.floor(idx / cols), c = idx % cols;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
            const ni = nr * cols + nc;
            if (numSet.has(ni) && !seen.has(ni)) {
              seen.add(ni);
              q.push(ni);
            }
          }
        }
      }
      if (comp.length > best.length) best = comp;
    }
    return best;
  }

  function buildCascadePlan(game, originIndex, revealed, anomalyId, fxSeed) {
    const spec = ANOMALIES[anomalyId] || ANOMALIES.meteor;
    const rows = game.rows, cols = game.cols;
    const revealedSet = new Set(revealed);
    const zeroCells = [];
    const numberCells = [];
    for (const idx of revealed) {
      if (game.cells[idx].adjacent === 0) zeroCells.push(idx);
      else numberCells.push(idx);
    }

    // Determine exact branch start seeds:
    // For open: [originIndex]; for chord (where clicked cell was already open): adjacent newly opened cells.
    const startSeeds = [];
    if (revealedSet.has(originIndex)) {
      startSeeds.push(originIndex);
    } else if (Number.isInteger(originIndex) && game.cells[originIndex]) {
      for (const n of game.neighbors(originIndex)) {
        if (revealedSet.has(n)) startSeeds.push(n);
      }
    }
    if (!startSeeds.length && revealed.length) startSeeds.push(revealed[0]);

    // 8-neighbor BFS across ALL connected components of revealedSet
    const visited = new Map();
    const edges = [];
    const queue = [];
    let order = 0;

    const pushSeed = (idx, branchId, baseDepth = 0) => {
      if (visited.has(idx)) return;
      const node = {
        index: idx,
        row: Math.floor(idx / cols),
        col: idx % cols,
        depth: baseDepth,
        parent: null,
        branchId,
        order: order++,
        isZero: game.cells[idx].adjacent === 0,
      };
      visited.set(idx, node);
      queue.push(node);
    };

    startSeeds.forEach((seedIdx, bi) => pushSeed(seedIdx, bi, 0));

    let componentCounter = startSeeds.length;
    const drainQueue = () => {
      for (let qi = 0; qi < queue.length; qi++) {
        const cur = queue[qi];
        const nbrs = game.neighbors(cur.index);
        for (const ni of nbrs) {
          if (!revealedSet.has(ni) || visited.has(ni)) continue;
          const child = {
            index: ni,
            row: Math.floor(ni / cols),
            col: ni % cols,
            depth: cur.depth + 1,
            parent: cur.index,
            branchId: cur.branchId,
            order: order++,
            isZero: game.cells[ni].adjacent === 0,
          };
          visited.set(ni, child);
          edges.push({ from: cur.index, to: ni, depth: child.depth, order: child.order, branchId: child.branchId });
          queue.push(child);
        }
      }
    };
    drainQueue();

    // Handle any remaining disconnected components (e.g., multi-pocket chord)
    if (visited.size < revealedSet.size) {
      const originR = Math.floor(originIndex / cols), originC = originIndex % cols;
      const remaining = [...revealedSet].filter(i => !visited.has(i));
      remaining.sort((a, b) => {
        const da = Math.hypot(Math.floor(a / cols) - originR, (a % cols) - originC);
        const db = Math.hypot(Math.floor(b / cols) - originR, (b % cols) - originC);
        return da - db;
      });
      for (const rem of remaining) {
        if (visited.has(rem)) continue;
        pushSeed(rem, componentCounter++, 1);
        drainQueue();
      }
    }

    let maxDepth = 1;
    let minR = rows, maxR = -1, minC = cols, maxC = -1;
    let sumR = 0, sumC = 0;
    for (const node of visited.values()) {
      if (node.depth > maxDepth) maxDepth = node.depth;
      if (node.row < minR) minR = node.row;
      if (node.row > maxR) maxR = node.row;
      if (node.col < minC) minC = node.col;
      if (node.col > maxC) maxC = node.col;
      sumR += node.row;
      sumC += node.col;
    }
    const count = Math.max(1, visited.size);
    const centroidRC = [sumR / count, sumC / count];

    const rng = createRng(String(fxSeed) + ':cascade:' + anomalyId + ':' + originIndex + ':' + revealed.length);
    const maxOrder = Math.max(1, order - 1);

    // Pick a comedic straggler near the tail of the reveal for UFO tractor beam
    const orderedNodes = [...visited.values()].sort((a, b) => a.order - b.order);
    const stragglerIndex = orderedNodes.length >= 4
      ? orderedNodes[orderedNodes.length - 1 - Math.floor(rng() * Math.min(3, orderedNodes.length - 2))].index
      : (orderedNodes.at(-1)?.index ?? originIndex);

    // Assign exact per-cell lid open times aligned with each anomaly's storyboard
    const openTimes = new Map();
    for (const node of orderedNodes) {
      const df = node.depth / maxDepth;
      const of = node.order / maxOrder;
      let tOpen = 0;
      if (anomalyId === 'meteor') {
        // 0–0.86s omen & skyline descent; 0.86–1.78s star-spark branch flips!
        tOpen = 0.86 + df * 0.86 + rng() * 0.05;
      } else if (anomalyId === 'lightning') {
        // 0–0.36s crosswalk omen; 0.36–1.42s blue-violet branching arcs snap open!
        tOpen = 0.38 + df * 0.96 + rng() * 0.04;
      } else if (anomalyId === 'ufo') {
        // 0.62–1.72s beam sweeps lids upward; straggler holds back +0.34s then spins twice!
        tOpen = node.index === stragglerIndex ? 1.88 : (0.64 + of * 1.02 + rng() * 0.05);
      } else {
        // Hold the glass through the chant and staff release, then resolve each ring of the reveal.
        tOpen = spec.spell.firstHit + df * spec.spell.wave + rng() * 0.06;
      }
      openTimes.set(node.index, +tOpen.toFixed(3));
    }

    const contourLoops = buildContourLoops(revealedSet, rows, cols);
    const frontierCluster = findLargestNumberCluster(numberCells, rows, cols);
    let frontierCentroidRC = centroidRC;
    if (frontierCluster.length) {
      let fr = 0, fc = 0;
      for (const fi of frontierCluster) { fr += Math.floor(fi / cols); fc += fi % cols; }
      frontierCentroidRC = [fr / frontierCluster.length, fc / frontierCluster.length];
    }

    // Find primary main branch path (deepest branch from origin) for camera skimming
    let deepest = orderedNodes[0];
    for (const n of orderedNodes) if (n.depth > deepest.depth) deepest = n;
    const mainBranch = [];
    let walk = deepest;
    while (walk) {
      mainBranch.push(walk.index);
      walk = walk.parent !== null ? visited.get(walk.parent) : null;
    }
    mainBranch.reverse();

    return {
      anomalyId: spec.id,
      label: spec.label,
      duration: spec.duration,
      spell: spec.spell,
      fxSeed: String(fxSeed),
      originIndex,
      startSeeds,
      revealed: [...revealed],
      revealedSet,
      zeroCells,
      numberCells,
      nodes: visited,
      orderedNodes,
      edges,
      contourLoops,
      frontierCluster,
      frontierCentroidRC,
      centroidRC,
      boundsRC: { minR, maxR, minC, maxC },
      mainBranch,
      maxDepth,
      stragglerIndex,
      openTimes,
      seedSignature: +(rng() * 1000).toFixed(3),
    };
  }

  class CascadeDirector {
    constructor({ fxSeed, forcedAnomaly, firstAnomaly } = {}) {
      const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
      this.fxSeed = String(fxSeed ?? params?.get('fxSeed') ?? ('cas-' + Date.now() + '-' + Math.floor(Math.random() * 1e6)));
      this.rng = createRng(this.fxSeed + ':bag');
      const urlAnom = (forcedAnomaly ?? params?.get('anomaly') ?? '').toLowerCase();
      this.forcedAnomaly = ANOMALIES[urlAnom] ? urlAnom : null;
      this.firstAnomaly = ANOMALY_IDS.includes(firstAnomaly) ? firstAnomaly : null;
      this.bag = [];
      this.lastDrawn = null;
      this.drawHistory = [];
      this.anomaliesThisGame = 0;
      this.safeMovesSinceLast = 99;
      this.lastEvaluation = null;
    }

    setFxSeed(seed) {
      this.fxSeed = String(seed);
      this.rng = createRng(this.fxSeed + ':bag');
      this.bag = [];
      this.lastDrawn = null;
      this.drawHistory = [];
    }

    setForcedAnomaly(id) {
      const k = String(id || '').toLowerCase();
      this.forcedAnomaly = ANOMALIES[k] ? k : null;
    }

    onNewGame() {
      // Cross-game shuffle bag persists! Only per-game quota & cooldown reset.
      this.anomaliesThisGame = 0;
      this.safeMovesSinceLast = 99;
    }

    drawNextAnomaly() {
      if (this.forcedAnomaly) {
        this.lastDrawn = this.forcedAnomaly;
        this.drawHistory.push(this.forcedAnomaly);
        return this.forcedAnomaly;
      }
      if (!this.bag.length) {
        const next = [...ANOMALY_IDS];
        for (let i = next.length - 1; i > 0; i--) {
          const j = Math.floor(this.rng() * (i + 1));
          [next[i], next[j]] = [next[j], next[i]];
        }
        if (!this.lastDrawn && this.firstAnomaly) {
          const first = next.indexOf(this.firstAnomaly);
          [next[0], next[first]] = [next[first], next[0]];
        } else if (this.lastDrawn && next[0] === this.lastDrawn) {
          const swap = 1 + Math.floor(this.rng() * (next.length - 1));
          [next[0], next[swap]] = [next[swap], next[0]];
        }
        this.bag = next;
      }
      const picked = this.bag.shift();
      this.lastDrawn = picked;
      this.drawHistory.push(picked);
      return picked;
    }

    // Authoritative evaluation called strictly AFTER MineGame.open / chord resolves.
    evaluate(game, originIndex, change) {
      const revealed = change?.revealed || [];
      if (change?.hit !== null && change?.hit !== undefined) {
        this.lastEvaluation = { triggered: false, reason: 'hit-mine' };
        return null;
      }
      if (!revealed.length) {
        this.lastEvaluation = { triggered: false, reason: 'no-new-safe-cells' };
        return null;
      }
      const threshold = THRESHOLDS[game.difficulty] ?? 12;
      const hasZero = revealed.some(i => game.cells[i]?.adjacent === 0);
      const qualified = revealed.length >= threshold && hasZero;

      // Win always takes priority over full cascade hijack (leave optional short celebratory glint).
      if (game.status === 'won') {
        this.lastEvaluation = { triggered: false, reason: 'win-priority', winGlint: qualified, revealedCount: revealed.length };
        return qualified ? { kind: 'win-glint', revealed: [...revealed], originIndex } : null;
      }

      if (!qualified) {
        this.safeMovesSinceLast++;
        this.lastEvaluation = {
          triggered: false,
          reason: hasZero ? 'below-threshold' : 'no-zero-cell',
          revealedCount: revealed.length,
          threshold,
        };
        return null;
      }

      if (this.anomaliesThisGame >= MAX_PER_GAME) {
        this.safeMovesSinceLast++;
        this.lastEvaluation = { triggered: false, reason: 'max-per-game-reached', anomaliesThisGame: this.anomaliesThisGame };
        return null;
      }

      if (this.anomaliesThisGame > 0 && this.safeMovesSinceLast < MIN_SAFE_MOVES_BETWEEN) {
        this.safeMovesSinceLast++;
        this.lastEvaluation = {
          triggered: false,
          reason: 'cooldown',
          safeMovesSinceLast: this.safeMovesSinceLast,
          required: MIN_SAFE_MOVES_BETWEEN,
        };
        return null;
      }

      const anomalyId = this.drawNextAnomaly();
      this.anomaliesThisGame++;
      this.safeMovesSinceLast = 0;
      const plan = buildCascadePlan(game, originIndex, revealed, anomalyId, this.fxSeed);
      this.lastEvaluation = {
        triggered: true,
        anomalyId,
        label: plan.label,
        revealedCount: revealed.length,
        anomaliesThisGame: this.anomaliesThisGame,
        frontierCount: plan.frontierCluster.length,
        contourLoops: plan.contourLoops.length,
        seedSignature: plan.seedSignature,
      };
      return { kind: 'cascade', plan };
    }

    diagnostics() {
      return {
        fxSeed: this.fxSeed,
        forcedAnomaly: this.forcedAnomaly,
        anomaliesThisGame: this.anomaliesThisGame,
        safeMovesSinceLast: this.safeMovesSinceLast,
        bagRemaining: [...this.bag],
        lastDrawn: this.lastDrawn,
        drawHistory: [...this.drawHistory],
        lastEvaluation: this.lastEvaluation,
      };
    }
  }

  CascadeDirector.ANOMALIES = ANOMALIES;
  CascadeDirector.THRESHOLDS = THRESHOLDS;
  CascadeDirector.buildCascadePlan = buildCascadePlan;
  window.CascadeDirector = CascadeDirector;
})();
