/* The board owns the outcome; animation only consumes the returned cell indices. */
(() => {
  'use strict';

  const levels = Object.freeze({
    beginner: [9, 9, 10],
    intermediate: [16, 16, 40],
    expert: [16, 30, 99]
  });

  function defaultSeed() {
    const value = new Uint32Array(1);
    if (globalThis.crypto?.getRandomValues) return globalThis.crypto.getRandomValues(value)[0].toString(36);
    return Date.now().toString(36);
  }

  function seededRandom(seed) {
    let state = 2166136261;
    for (const letter of String(seed)) state = Math.imul(state ^ letter.charCodeAt(0), 16777619);
    return () => {
      state = (state + 0x6D2B79F5) | 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  const emptyChange = () => ({ revealed: [], hit: null });

  class MineGame {
    constructor(difficulty = 'beginner', seed = defaultSeed(), now = () => performance.now()) {
      if (!Object.hasOwn(levels, difficulty)) throw new RangeError('Unknown difficulty');
      [this.rows, this.cols, this.mineCount] = levels[difficulty];
      this.difficulty = difficulty;
      this.seed = String(seed);
      this.now = now;
      this.status = 'ready';
      this.cells = Array.from({ length: this.rows * this.cols }, () => ({
        open: false, mark: '', adjacent: 0, mine: false, exploded: false
      }));
      this.safeCount = this.cells.length - this.mineCount;
      this.safeOpened = 0;
      this.flags = 0;
      this.firstIndex = null;
      this.startedAt = null;
      this.finishedAt = null;
    }

    get score() { return this.safeOpened * 10; }

    get elapsed() {
      if (this.startedAt === null) return 0;
      return Math.min(999, Math.max(0, Math.floor(((this.finishedAt ?? this.now()) - this.startedAt) / 1000)));
    }

    neighbors(index) {
      const row = Math.floor(index / this.cols);
      const col = index % this.cols;
      const cells = [];
      for (let y = Math.max(0, row - 1); y <= Math.min(this.rows - 1, row + 1); y++) {
        for (let x = Math.max(0, col - 1); x <= Math.min(this.cols - 1, col + 1); x++) {
          const other = y * this.cols + x;
          if (other !== index) cells.push(other);
        }
      }
      return cells;
    }

    isActiveCell(index) {
      return Number.isInteger(index) && index >= 0 && index < this.cells.length
        && (this.status === 'ready' || this.status === 'playing');
    }

    start(first) {
      const random = seededRandom(this.seed);
      const candidates = this.cells.map((_, index) => index).filter(index => index !== first);
      for (let i = 0; i < this.mineCount; i++) {
        const pick = i + Math.floor(random() * (candidates.length - i));
        [candidates[i], candidates[pick]] = [candidates[pick], candidates[i]];
        const index = candidates[i];
        this.cells[index].mine = true;
        for (const neighbor of this.neighbors(index)) this.cells[neighbor].adjacent++;
      }
      this.startedAt = this.now();
      this.firstIndex = first;
      this.status = 'playing';
    }

    mark(index) {
      const change = emptyChange();
      if (!this.isActiveCell(index) || this.cells[index].open) return change;
      const cell = this.cells[index];
      if (cell.mark === '') {
        cell.mark = 'flag';
        this.flags++;
      } else if (cell.mark === 'flag') {
        cell.mark = 'question';
        this.flags--;
      } else {
        cell.mark = '';
      }
      return change;
    }

    open(index) {
      if (!this.isActiveCell(index) || this.cells[index].open || this.cells[index].mark === 'flag') return emptyChange();
      if (this.status === 'ready') this.start(index);
      return this.reveal([index]);
    }

    chord(index) {
      if (!this.isActiveCell(index) || !this.cells[index].open) return emptyChange();
      const number = this.cells[index].adjacent;
      if (number < 1 || number > 7) return emptyChange();
      const neighbors = this.neighbors(index);
      const flags = neighbors.filter(other => this.cells[other].mark === 'flag').length;
      if (flags < number) return emptyChange();
      return this.reveal(neighbors.filter(other => !this.cells[other].open && this.cells[other].mark !== 'flag'));
    }

    reveal(indices) {
      const change = emptyChange();
      // One chord is one decision. Resolve a wrong flag before awarding any new safe-cell score.
      const hit = indices.find(index => this.cells[index].mine);
      if (hit !== undefined) {
        Object.assign(this.cells[hit], { open: true, mark: '', exploded: true });
        this.finishedAt = this.now();
        this.status = 'lost';
        change.hit = hit;
        return change;
      }

      const queue = [...indices];
      for (let cursor = 0; cursor < queue.length; cursor++) {
        const index = queue[cursor];
        const cell = this.cells[index];
        if (cell.open || cell.mark === 'flag' || cell.mine) continue;
        cell.open = true;
        cell.mark = '';
        change.revealed.push(index);
        this.safeOpened++;
        if (cell.adjacent === 0) queue.push(...this.neighbors(index));
      }
      if (this.safeOpened === this.safeCount) {
        this.finishedAt = this.now();
        this.status = 'won';
      }
      return change;
    }
  }

  globalThis.MineGame = MineGame;
})();
