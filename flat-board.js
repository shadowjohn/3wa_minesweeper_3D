/* All labels are derived from the visible board state. Arrow keys move one cell. */
class FlatBoard {
  constructor(host, act) {
    this.host = host;
    this.act = act;
    this.active = 0;
    this.panel = document.createElement('div');
    this.panel.className = 'flat-panel';
    const title = document.createElement('h2');
    title.textContent = '平面棋盤';
    const hint = document.createElement('p');
    hint.textContent = '方向鍵選格 · Enter 翻格 · F 標記';
    this.surface = document.createElement('div');
    this.surface.className = 'flat-grid';
    this.surface.setAttribute('role', 'group');
    this.surface.setAttribute('aria-label', '踩地雷棋盤');
    this.panel.append(title, hint, this.surface);
    host.append(this.panel);
    this.surface.addEventListener('click', e => this.fromEvent(e, 'open'));
    this.surface.addEventListener('contextmenu', e => {
      e.preventDefault();
      this.fromEvent(e, 'mark');
    });
    this.surface.addEventListener('keydown', e => this.keydown(e));
  }

  fromEvent(event, action) {
    const button = event.target.closest('button[data-cell]');
    if (!button) return;
    this.setActive(Number(button.dataset.cell), false);
    this.act(this.active, action);
  }

  setActive(index, moveFocus) {
    const buttons = this.surface.children;
    if (buttons[this.active]) buttons[this.active].tabIndex = -1;
    this.active = index;
    if (buttons[index]) {
      buttons[index].tabIndex = 0;
      if (moveFocus) buttons[index].focus();
    }
  }

  keydown(event) {
    const i = this.active;
    const {cols, rows} = this.game;
    const row = Math.floor(i / cols);
    const col = i % cols;
    const directions = {
      ArrowLeft: row * cols + Math.max(0, col - 1),
      ArrowRight: row * cols + Math.min(cols - 1, col + 1),
      ArrowUp: Math.max(0, row - 1) * cols + col,
      ArrowDown: Math.min(rows - 1, row + 1) * cols + col,
      Home: row * cols, End: row * cols + cols - 1
    };
    if (Object.hasOwn(directions, event.key)) {
      event.preventDefault();
      this.setActive(directions[event.key], true);
    } else if (event.key.toLowerCase() === 'f') {
      event.preventDefault();
      this.act(i, 'mark');
    }
  }

  draw(game) {
    if (this.game !== game) {
      this.game = game;
      this.active = 0;
      this.surface.replaceChildren();
      this.surface.style.setProperty('--cols', game.cols);
      game.cells.forEach((_, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.tabIndex = i === 0 ? 0 : -1;
        button.dataset.cell = i;
        this.surface.append(button);
      });
    }
    game.cells.forEach((cell, i) => {
      const button = this.surface.children[i];
      let value = '', label = '未開';
      if (cell.exploded) { value = '✸'; label = '踩雷'; }
      else if (cell.open) { value = cell.adjacent ? String(cell.adjacent) : ''; label = value || '空白'; }
      else if (cell.mark === 'flag') { value = '⚑'; label = '旗'; }
      else if (cell.mark === 'question') { value = '?'; label = '問號'; }
      button.className = cell.exploded ? 'flat-hit' : cell.open ? 'flat-open' : '';
      button.dataset.symbol = value;
      button.textContent = value;
      button.setAttribute('aria-label', (Math.floor(i / game.cols) + 1) + ' 列 ' + (i % game.cols + 1) + ' 欄，' + label);
    });
  }
}
