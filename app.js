(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const level = el('difficulty');
  if ([...level.options].some(o => o.value === params.get('difficulty'))) level.value = params.get('difficulty');
  const seed = params.has('seed') ? params.get('seed').slice(0, 80) : undefined;
  let game = new MineGame(level.value, seed);
  let markMode = false, planar = false, street = false, transition = 0;
  let reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let gainTimeout, resultTimeout, sessionEnded = false;
  const sound = new MineSound();
  const flat = new FlatBoard(el('accessible-board'), action);
  const status = text => { el('status').textContent = text; };
  const pressed = (id, value) => el(id).setAttribute('aria-pressed', String(value));
  const world = new MineWorld(el('world'), {
    onCell: (index, intent) => { if (!planar && !street) action(index, intent); },
    onStatus: (text, severity) => {
      if (!street && !planar && (severity === 'warning' || game.status === 'ready')) status(text);
    }
  });
  const traffic = new MapTraffic(world, () => !street && !planar);
  traffic.reduced = reduced;
  const formatTime = seconds => String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');

  function hud() {
    el('score').textContent = game.score;
    el('remaining').textContent = game.mineCount - game.flags;
    el('clock').textContent = formatTime(game.elapsed);
    el('safe-count').textContent = game.safeOpened + ' / ' + game.safeCount;
    el('progress').max = game.safeCount;
    el('progress').value = game.safeOpened;
    if (planar) flat.draw(game);
  }

  function finish() {
    clearTimeout(resultTimeout);
    el('skip').hidden = true;
    if (!sessionEnded) return;
    el('result-title').textContent = game.status === 'won' ? '全部安全格已揭開' : '踩到地雷';
    el('result-detail').textContent = game.score + ' 分 · ' + game.safeOpened + ' 格 · ' + formatTime(game.elapsed);
    el('result').hidden = false;
  }

  function action(index, intent) {
    if (sessionEnded || street || !game.isActiveCell(index)) return;
    let move = intent;
    if (move === 'open') {
      if (markMode && !game.cells[index].open) move = 'mark';
      else if (game.cells[index].open) move = 'chord';
    }
    if (!['open', 'mark', 'chord'].includes(move)) return;
    const oldMark = game.cells[index].mark;
    const change = game[move](index);
    world.setBoard(game, {...change, reducedMotion: reduced});
    hud();
    if (move === 'mark' && oldMark !== game.cells[index].mark) {
      sound.click();
      status({ flag:'已插旗', question:'已標為問號', '':'已清除標記' }[game.cells[index].mark]);
    }
    if (change.revealed.length) {
      const count = change.revealed.length;
      el('gain').textContent = '+' + count * 10;
      clearTimeout(gainTimeout);
      gainTimeout = setTimeout(() => { el('gain').textContent = ''; }, 950);
      sound.click(count);
      status(count === 1 ? '翻開安全格' : '連開 ' + count + ' 格');
    } else if (move === 'chord' && game.status === 'playing') {
      status('這個數字周圍還沒有可翻開的格子');
    }
    if (game.status === 'lost' || game.status === 'won') {
      sessionEnded = true;
      if (game.status === 'won') {
        sound.win();
        status('城市棋盤已清空');
      } else {
        sound.impact();
        status('棋盤觸雷');
      }
      if (reduced || planar) finish();
      else {
        el('skip').hidden = false;
        resultTimeout = setTimeout(finish, game.status === 'lost' ? 1800 : 680);
      }
    }
  }

  function leaveStreet() {
    if (!street) return;
    transition++;
    street = false;
    window.MineStreet?.close();
    el('street-world').hidden = true;
    el('world').inert = false;
    world.leaveStreet();
    traffic.refresh();
    world.resize();
    el('street-toggle').querySelector('span').textContent = '看街景';
    pressed('street-toggle', false);
    status('已回到棋盤');
  }

  function usePlanar(enabled, focus = true) {
    planar = enabled;
    traffic.refresh();
    pressed('board-access', enabled);
    el('accessible-board').hidden = !enabled;
    el('world').inert = enabled;
    if (enabled) {
      flat.draw(game);
      if (focus) flat.setActive(flat.active, true);
    } else {
      world.resize();
    }
  }

  async function showStreet() {
    if (street) { leaveStreet(); return; }
    if (!window.MineStreet) { status('街景模組尚未就緒，請稍後再試'); return; }
    if (planar) usePlanar(false);
    street = true;
    traffic.refresh();
    const request = ++transition;
    el('world').inert = true;
    pressed('street-toggle', true);
    el('street-toggle').querySelector('span').textContent = '回棋盤';
    status('前往夏綠地公園側');
    world.enterStreet();
    if (!reduced) await new Promise(resolve => setTimeout(resolve, 720));
    if (request !== transition) return;
    try {
      window.MineStreet.setReducedMotion?.(reduced);
      const ready = await window.MineStreet.open();
      if (request === transition) {
        status(ready ? '市政北五路 · 模擬車流與行人' : '街景模型載入失敗 · 可回棋盤繼續');
      }
    } catch (error) {
      if (request !== transition) return;
      leaveStreet();
      status('街景載入失敗，可繼續棋局或再試一次');
      console.warn('Street scene:', error.message);
    }
  }

  function restart(replay) {
    const first = replay ? game.firstIndex : null;
    const sameSeed = replay ? game.seed : undefined;
    leaveStreet();
    clearTimeout(gainTimeout);
    clearTimeout(resultTimeout);
    sound.stop();
    world.skip();
    sessionEnded = false;
    game = new MineGame(level.value, sameSeed);
    markMode = false;
    pressed('flag-mode', false);
    el('gain').textContent = '';
    el('result').hidden = true;
    el('skip').hidden = true;
    el('help').open = false;
    world.setBoard(game, {reducedMotion: reduced});
    world.home();
    hud();
    status('點選第一格開始');
    // The first cell is excluded from the seed's mine placement.
    if (Number.isInteger(first)) action(first, 'open');
  }

  el('restart').onclick = el('result-restart').onclick = () => restart(false);
  el('replay').onclick = () => restart(true);
  level.onchange = () => restart(false);
  el('flag-mode').onclick = () => {
    markMode = !markMode;
    pressed('flag-mode', markMode);
    status(markMode ? '標記模式：點格放旗、問號或清除' : '翻格模式');
  };
  el('street-toggle').onclick = showStreet;
  el('home').onclick = () => {
    leaveStreet();
    if (planar) usePlanar(false);
    world.home();
    status('台中棋盤全景');
  };
  el('skip').onclick = () => { world.skip(); sound.stop(); finish(); };
  el('board-access').onclick = () => {
    leaveStreet();
    el('help').open = false;
    usePlanar(!planar);
    status(planar ? '平面棋盤 · 方向鍵選格，F 標記' : '台中地圖棋盤');
  };
  el('motion').onclick = () => {
    reduced = !reduced;
    traffic.reduced = reduced;
    traffic.refresh();
    document.body.classList.toggle('quiet-motion', reduced);
    pressed('motion', reduced);
    world.setBoard(game, {reducedMotion: reduced});
    window.MineStreet?.setReducedMotion?.(reduced);
    if (reduced && sessionEnded) { world.skip(); finish(); }
  };
  el('audio').onclick = async () => {
    const button = el('audio');
    button.disabled = true;
    try {
      const active = await sound.setEnabled(!sound.enabled);
      pressed('audio', active);
      status(active ? '遊戲音效已開啟' : '音效已關閉');
    } catch { status('無法啟用音效，遊戲可繼續'); }
    finally { button.disabled = false; }
  };
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (el('help').open) { el('help').open = false; el('help').querySelector('summary').focus(); }
    else if (street) leaveStreet();
    else if (planar) usePlanar(false);
    else if (!el('skip').hidden) el('skip').click();
  });
  document.addEventListener('pointerdown', event => {
    if (el('help').open && !el('help').contains(event.target)) el('help').open = false;
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) sound.stop(); });
  setInterval(() => {
    if (game.status === 'playing' && !document.hidden) el('clock').textContent = formatTime(game.elapsed);
  }, 250);
  pressed('motion', reduced);
  document.body.classList.toggle('quiet-motion', reduced);
  world.setBoard(game, {reducedMotion: reduced});
  hud();
})();
