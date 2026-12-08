(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const level = el('difficulty');
  if ([...level.options].some(o => o.value === params.get('difficulty'))) level.value = params.get('difficulty');
  function useFirstOpeningShowcase() {
    if (level.value !== 'beginner' || params.has('seed') || params.has('anomaly')) return false;
    const key = 'minesweeper-3d:opening-showcase-seen';
    try {
      if (localStorage.getItem(key)) return false;
      localStorage.setItem(key, '1');
      return true;
    } catch {
      return false;
    }
  }
  const homeOpening = useFirstOpeningShowcase();
  const seed = params.has('seed') ? params.get('seed').slice(0, 80) : undefined;
  const fxSeed = params.has('fxSeed') ? params.get('fxSeed').slice(0, 80) : undefined;
  let game = new MineGame(level.value, homeOpening ? 'E8-FX-4' : seed);
  let markMode = false, planar = false, street = false, transition = 0;
  let gainTimeout, resultTimeout, shakeDelayTimer, shakeClearTimer;
  let sessionEnded = false, roundToken = 1, roundCount = 1, lastRestartMs = 0;
  let victoryRequested = false;
  let shakeEnabled = params.get('shake') !== '0' && params.get('shake') !== 'false';
  const shell = document.querySelector('.game-shell');
  const requestedMotion = params.get('motion');
  const motion = requestedMotion ?? (homeOpening ? 'full' : 'system');
  const fullMotion = motion === 'full';
  const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const isReducedMotion = () => motion === 'reduce' || (!fullMotion && !!reducedMotionQuery?.matches);
  const staticVictory = requestedMotion === 'reduce';
  const sound = new MineSound({ fxSeed });
  const victory = new MineVictoryFx(el('victory-fx'), () => {
    el('victory-skip').hidden = true;
  }, (kind, pan) => sound.firework(kind, pan));
  const cascade = window.CascadeDirector ? new window.CascadeDirector({ fxSeed, firstAnomaly: homeOpening ? 'mage' : null }) : null;
  // Install before the map's capture-phase input so even the first flip can sound.
  const primeSound = event => {
    if (!sound.enabled || sound.context?.state === 'running' || !event.isTrusted || event.composedPath().includes(el('audio'))) return;
    if (event.type === 'pointerdown' && event.pointerType !== 'mouse') return;
    if (event.type === 'keydown' && (event.key === 'Escape' || event.ctrlKey || event.metaKey || event.altKey)) return;
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    sound.unlock();
  };
  for (const name of ['pointerdown', 'pointerup', 'keydown', 'click']) window.addEventListener(name, primeSound, true);
  const flat = new FlatBoard(el('accessible-board'), action);
  const status = text => { el('status').textContent = text; };
  const pressed = (id, value) => el(id).setAttribute('aria-pressed', String(value));
  const world = new MineWorld(el('world'), {
    fullMotion,
    onCell: (index, intent) => { if (!planar && !street) action(index, intent); },
    onStreetZoomOut: resetStreetControls,
    onCascadeEnd: ({ interrupted }) => {
      if (el('skip-cascade')) el('skip-cascade').hidden = true;
      if (interrupted) sound.stop();
    },
    onStatus: (text, severity) => {
      if (!street && !planar && (severity === 'warning' || game.status === 'ready')) status(text);
    }
  });
  function cancelSafeCascade(keepCamera = true) {
    if (!world.isCascadeActive()) return false;
    world.interruptCascade({ keepCamera });
    if (el('skip-cascade')) el('skip-cascade').hidden = true;
    sound.stop();
    return true;
  }

  function showVictoryFireworks() {
    const playing = victoryRequested && !document.hidden && (victory.running || victory.start());
    el('victory-skip').hidden = !playing;
    el('victory-still').hidden = playing;
  }

  function suspendVictory() {
    victory.stop();
    if (victoryRequested) el('victory-still').hidden = false;
    sound.stop();
  }
  const formatTime = seconds => String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');

  function clearBlastUi() {
    clearTimeout(shakeDelayTimer);
    clearTimeout(shakeClearTimer);
    shakeDelayTimer = shakeClearTimer = null;
    shell?.classList.remove('is-blast-shake', 'is-blast-static', 'is-blast-gentle');
  }

  function triggerBlastUi(token) {
    clearBlastUi();
    if (token !== roundToken || !sessionEnded) return;
    if (!shakeEnabled) {
      shell?.classList.add('is-blast-static');
      return;
    }
    // Sync camera + HUD jolt with the shockwave sweeping toward the near camera (~300ms)
    shakeDelayTimer = setTimeout(() => {
      if (token !== roundToken || !sessionEnded) return;
      shell?.classList.remove('is-blast-shake');
      shell?.classList.toggle('is-blast-gentle', isReducedMotion());
      void shell?.offsetWidth;
      shell?.classList.add('is-blast-shake');
      shakeClearTimer = setTimeout(() => {
        shell?.classList.remove('is-blast-shake');
        if (token === roundToken && sessionEnded) shell?.classList.add('is-blast-static');
      }, 600);
    }, 300);
  }

  function hud() {
    el('score').textContent = game.score;
    el('remaining').textContent = game.mineCount - game.flags;
    el('clock').textContent = formatTime(game.elapsed);
    el('safe-count').textContent = game.safeOpened + ' / ' + game.safeCount;
    el('progress').max = game.safeCount;
    el('progress').value = game.safeOpened;
    if (planar) flat.draw(game);
  }

  function finish(token = roundToken) {
    if (token !== roundToken || !sessionEnded) return;
    clearTimeout(resultTimeout);
    resultTimeout = null;
    clearBlastUi();
    const won = game.status === 'won';
    if (!won) shell?.classList.add('is-blast-static');
    el('skip').hidden = true;
    if (won) showVictoryFireworks();
    el('result-title').textContent = won ? '勝利！' : '踩到地雷';
    const time = formatTime(game.elapsed);
    el('result-detail').textContent = game.score + ' 分 · ' + game.safeOpened + (won ? ' / ' + game.safeCount + ' 格' : ' 格 · ' + time);
    el('result-time-wrap').hidden = !won;
    el('result-time').textContent = time;
    el('result-time').dateTime = 'PT' + game.elapsed + 'S';
    const result = el('result');
    result.classList.toggle('is-victory', won);
    result.classList.toggle('is-reduced', staticVictory);
    result.hidden = false;
    // Focus primary action ("重新開始") so keyboard Enter immediately opens a new game
    if (!el('help').open) {
      try { el('result-restart').focus({ preventScroll: true }); } catch {}
    }
  }

  function action(index, intent) {
    if (sessionEnded || street || !game.isActiveCell(index)) return;
    // Intentional player move during a safe cascade immediately takes over camera & completes prior lids,
    // then executes THIS move once cleanly!
    if (world.isCascadeActive()) cancelSafeCascade(true);
    let move = intent;
    if (move === 'open') {
      if (markMode && !game.cells[index].open) move = 'mark';
      else if (game.cells[index].open) move = 'chord';
    }
    if (!['open', 'mark', 'chord'].includes(move)) return;
    const oldMark = game.cells[index].mark;
    const change = game[move](index);
    const reduced = isReducedMotion();
    const casEvent = cascade ? cascade.evaluate(game, index, change) : null;
    world.setBoard(game, {...change, reducedMotion: reduced, focusHit: !planar, cascade: planar ? null : casEvent});
    hud();
    if (move === 'mark' && oldMark !== game.cells[index].mark) {
      sound.mark(game.cells[index].mark);
      status({ flag:'已插旗', question:'已標為問號', '':'已清除標記' }[game.cells[index].mark]);
    }
    if (change.revealed.length) {
      const count = change.revealed.length;
      el('gain').textContent = '+' + count * 10;
      clearTimeout(gainTimeout);
      gainTimeout = setTimeout(() => { el('gain').textContent = ''; }, 950);
      if (casEvent?.kind === 'cascade' && !planar && !reduced) {
        sound.cascade(casEvent.plan.anomalyId, casEvent.plan);
        if (el('skip-cascade')) el('skip-cascade').hidden = false;
        status(casEvent.plan.label + ' · 連開 ' + count + ' 格');
      } else {
        sound.click(count);
        status(count === 1 ? '翻開安全格' : '連開 ' + count + ' 格');
      }
    } else if (move === 'chord' && game.status === 'playing') {
      status('這個數字周圍還沒有可翻開的格子');
    }
    if (game.status === 'lost' || game.status === 'won') {
      sessionEnded = true;
      const endToken = roundToken;
      if (game.status === 'won') {
        victoryRequested = !staticVictory;
        if (!document.hidden) sound.win();
        status('勝利！全部安全格已揭開');
        finish(endToken);
      } else {
        sound.impact(change.hit ?? index);
        status('棋盤觸雷');
        if (planar) finish(endToken);
        else {
          el('skip').hidden = false;
          triggerBlastUi(endToken);
          resultTimeout = setTimeout(() => finish(endToken), reduced ? 760 : 2420);
        }
      }
    }
  }

  function leaveStreet() {
    if (!street) return;
    world.leaveStreet();
    resetStreetControls();
  }

  function resetStreetControls() {
    if (!street) return;
    transition++;
    street = false;
    el('street-toggle').querySelector('span').textContent = '看街景';
    el('street-angle').hidden = true;
    el('street-district').hidden = true;
    el('detail-shot').hidden = false;
    pressed('street-toggle', false);
    status('已回到棋盤');
  }

  function usePlanar(enabled, focus = true) {
    planar = enabled;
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

  function updateStreetHud() {
    status(world.streetViewLabel);
    el('street-angle').textContent = world.nextStreetViewLabel + ' ↗';
    el('street-district').value = world.streetViews[world.streetView].key ?? '';
  }

  async function showStreet() {
    if (street) { leaveStreet(); return; }
    if (planar) usePlanar(false);
    street = true;
    const request = ++transition;
    pressed('street-toggle', true);
    el('street-toggle').querySelector('span').textContent = '回棋盤';
    status('前往夏綠地公園側');
    try {
      const ready = world.enterStreet() && await world.cityStreet?.ready;
      if (request === transition) {
        if (!ready) {
          leaveStreet();
          status('街景模型未就緒，可回棋盤繼續');
          return;
        }
        el('street-angle').hidden = false;
        el('detail-shot').hidden = true;
        updateStreetHud();
        world.districtReady?.then(available => {
          if (!available || request !== transition) return;
          const picker = el('street-district');
          picker.replaceChildren(new Option('逛其他街區', ''),
            ...world.districtChoices.map(view => new Option(view.button, view.key)));
          picker.options[0].disabled = true;
          picker.hidden = false;
          updateStreetHud();
        });
      }
    } catch (error) {
      if (request !== transition) return;
      leaveStreet();
      status('街景載入失敗，可繼續棋局或再試一次');
      console.warn('Street scene:', error.message);
    }
  }

  function restart(replay, { force = false } = {}) {
    const now = performance.now();
    // Guard against double-trigger (e.g., Enter + button click or double-tap within 140ms)
    if (!force && now - lastRestartMs < 140) return false;
    lastRestartMs = now;
    roundToken++;
    roundCount++;
    const first = replay ? game.firstIndex : null;
    const sameSeed = replay ? game.seed : undefined;
    leaveStreet();
    clearTimeout(gainTimeout);
    clearTimeout(resultTimeout);
    resultTimeout = null;
    clearBlastUi();
    victoryRequested = false;
    victory.stop();
    el('victory-still').hidden = true;
    sound.stop();
    world.skip();
    sessionEnded = false;
    game = new MineGame(level.value, sameSeed);
    markMode = false;
    pressed('flag-mode', false);
    el('gain').textContent = '';
    el('result').hidden = true;
    el('skip').hidden = true;
    if (el('skip-cascade')) el('skip-cascade').hidden = true;
    el('help').open = false;
    cascade?.onNewGame();
    world.setBoard(game, {reducedMotion: isReducedMotion()});
    world.home();
    hud();
    status('點選第一格開始');
    // The first cell is excluded from the seed's mine placement.
    if (Number.isInteger(first)) action(first, 'open');
    return true;
  }

  el('restart').onclick = el('result-restart').onclick = () => restart(false);
  el('replay').onclick = () => restart(true);
  level.onchange = () => restart(false, { force: true });
  el('flag-mode').onclick = () => {
    markMode = !markMode;
    pressed('flag-mode', markMode);
    status(markMode ? '標記模式：點格放旗、問號或清除' : '翻格模式');
  };
  el('street-toggle').onclick = showStreet;
  el('detail-shot').onclick = async () => {
    leaveStreet();
    if (planar) usePlanar(false);
    el('help').open = false;
    if (await world.detail() !== false) status('近看市政北五路上方的棋盤');
  };
  el('street-angle').onclick = () => {
    if (world.nextStreetView() !== false) updateStreetHud();
  };
  el('street-district').onchange = event => {
    if (world.viewDistrict(event.target.value)) updateStreetHud();
  };
  el('home').onclick = () => {
    leaveStreet();
    if (planar) usePlanar(false);
    world.home();
    status('台中棋盤全景');
  };
  el('victory-skip').onclick = () => {
    victoryRequested = false;
    victory.stop();
    sound.stop();
  };
  el('skip').onclick = () => { world.skip(); sound.stop(); clearBlastUi(); finish(roundToken); };
  if (el('skip-cascade')) {
    el('skip-cascade').onclick = () => {
      cancelSafeCascade(true);
      status('已接管鏡頭');
    };
  }
  el('board-access').onclick = () => {
    leaveStreet();
    el('help').open = false;
    usePlanar(!planar);
    status(planar ? '平面棋盤 · 方向鍵選格，F 標記' : '台中地圖棋盤');
  };
  const audioButton = el('audio');
  audioButton.disabled = !sound.supported;
  if (audioButton.disabled) audioButton.title = '此瀏覽器未提供遊戲音效';
  pressed('audio', sound.enabled);
  const packButton = el('sound-pack');
  const syncPackLabel = () => {
    if (packButton) packButton.querySelector('strong').textContent = sound.pack.name;
  };
  syncPackLabel();
  if (packButton) {
    packButton.disabled = !sound.supported;
    packButton.onclick = async event => {
      sound.cyclePack();
      syncPackLabel();
      status('切換音效：' + sound.pack.name);
      if (sound.enabled && event.isTrusted) {
        if (await sound.unlock()) sound.click(1);
      }
    };
  }
  const shakeButton = el('shake-toggle');
  if (shakeButton) {
    pressed('shake-toggle', shakeEnabled);
    shakeButton.onclick = () => {
      shakeEnabled = !shakeEnabled;
      pressed('shake-toggle', shakeEnabled);
      if (!shakeEnabled) clearBlastUi();
      status(shakeEnabled ? '鏡頭與介面震動已開啟' : '鏡頭與介面震動已關閉');
    };
  }
  const phaseButton = el('day-night-phase');
  const cycleButton = el('day-night-cycle');
  const syncDayNightUi = st => {
    if (phaseButton) phaseButton.querySelector('strong').textContent = st.label;
    if (cycleButton) pressed('day-night-cycle', !st.paused);
  };
  world.onDayNight = syncDayNightUi;
  syncDayNightUi(world.getLightingState());
  if (phaseButton) {
    phaseButton.onclick = () => {
      const st = world.stepDayNightPhase();
      status('城市時段：' + st.label);
    };
  }
  if (cycleButton) {
    cycleButton.onclick = () => {
      world.setCyclePaused(!world.dayCyclePaused);
      status(world.dayCyclePaused ? '已暫停日夜循環' : '已恢復日夜循環');
    };
  }
  audioButton.onclick = async event => {
    sound.setEnabled(!sound.enabled);
    pressed('audio', sound.enabled);
    status(sound.enabled ? '遊戲音效已開啟' : '音效已關閉');
    if (sound.enabled && event.isTrusted) {
      if (await sound.unlock()) sound.click();
      else if (sound.enabled) status('瀏覽器暫未啟用音效，可繼續遊戲');
    }
  };
  document.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.repeat && !el('result').hidden && !el('help').open) {
      // Allow Enter on #replay to activate replay once without double-triggering restart(false)
      if (document.activeElement === el('replay')) return;
      event.preventDefault();
      restart(false);
      return;
    }
    if (event.key !== 'Escape') return;
    if (el('help').open) { el('help').open = false; el('help').querySelector('summary').focus(); }
    else if (street) leaveStreet();
    else if (victory.running) el('victory-skip').click();
    else if (planar) usePlanar(false);
    else if (world.isCascadeActive()) { cancelSafeCascade(true); status('已接管鏡頭'); }
    else if (!el('skip').hidden) el('skip').click();
  });
  document.addEventListener('pointerdown', event => {
    if (el('help').open && !el('help').contains(event.target)) el('help').open = false;
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      suspendVictory();
      return;
    }
    if (sessionEnded && el('result').hidden && resultTimeout === null) finish(roundToken);
    else if (victoryRequested) showVictoryFireworks();
  });
  window.addEventListener('pagehide', suspendVictory);
  window.addEventListener('pageshow', event => {
    if (event.persisted && victoryRequested && !document.hidden) showVictoryFireworks();
  });
  setInterval(() => {
    if (game.status === 'playing' && !document.hidden) el('clock').textContent = formatTime(game.elapsed);
  }, 250);
  world.setBoard(game, {reducedMotion: isReducedMotion(), pauseStreet: false});
  hud();
  window.__MINE_APP__ = {
    getGame: () => game,
    getWorld: () => world,
    getSound: () => sound,
    getCascade: () => cascade,
    getVictory: () => victory.diagnostics(),
    getState: () => ({
      roundToken, roundCount, sessionEnded, planar, street,
      shakeEnabled, reducedMotion: isReducedMotion(),
      resultVisible: !el('result').hidden,
      skipVisible: !el('skip').hidden || !el('victory-skip').hidden,
      skipCascadeVisible: !!(el('skip-cascade') && !el('skip-cascade').hidden),
      cascadeActive: world.isCascadeActive(),
      shakeActive: !!shell?.classList.contains('is-blast-shake'),
      staticActive: !!shell?.classList.contains('is-blast-static'),
      status: game.status, score: game.score, elapsed: game.elapsed,
      flags: game.flags, seed: game.seed, firstIndex: game.firstIndex, difficulty: game.difficulty
    }),
    setShakeEnabled: v => { shakeEnabled = !!v; if (shakeButton) pressed('shake-toggle', shakeEnabled); if (!shakeEnabled) clearBlastUi(); },
    setForcedAnomaly: id => cascade?.setForcedAnomaly(id),
    cancelCascade: (keepCamera = true) => cancelSafeCascade(keepCamera),
    triggerAction: (idx, intent = 'open') => action(idx, intent),
    restart: (replay = false, opts = {}) => restart(replay, opts)
  };
  world.ready.then(ready => {
    if (ready) {
      if (homeOpening && roundCount === 1 && game.status === 'ready' && !street && !planar) {
        world.keyboardIndex = Math.floor(game.cells.length / 2);
        world.request();
        status(isReducedMotion() ? '點中央亮框，連開 44 格' : '點中央亮框，召喚法師');
      }
      return;
    }
    el('street-toggle').disabled = true;
    el('detail-shot').disabled = true;
    el('home').disabled = true;
    el('board-access').disabled = true;
    usePlanar(true, false);
    status('E8 3D 圖台無法啟動，已切換平面棋盤');
  });
})();
