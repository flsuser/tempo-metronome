(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const rhythms = window.TempoRhythm;
  const sounds = window.TempoSound;
  const historyTools = window.TempoHistory;
  let historyStorage;
  try { historyStorage = localStorage; } catch {}
  const history = historyTools.createRecorder(historyStorage, typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const soundBuffers = new Map();
  let historySavedAt = 0;
  const defaults = { bpm: 80, meter: '4/4', subdivision: 1, accent: true, sound: 'wood', volume: 70, duration: 0, background: false };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('tempo-settings') || '{}') || {}; } catch {}
  const clamp = (value, min, max, fallback) => Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Math.round(Number(value)))) : fallback;
  const state = { ...defaults, bpm: clamp(saved.bpm ?? 80, 30, 240, 80), volume: clamp(saved.volume ?? 70, 0, 100, 70) };
  for (const [key, allowed] of Object.entries({ meter: ['2/4','3/4','4/4','5/4','6/8','7/8'], subdivision: [1,2,3,4], sound: sounds.names, duration: [0,5,10,15,25,30] })) {
    if (allowed.includes(saved[key])) state[key] = saved[key];
  }
  if (typeof saved.accent === 'boolean') state.accent = saved.accent;
  if (typeof saved.background === 'boolean') state.background = saved.background;
  try { rhythms.meterParts(saved.meter); state.meter = saved.meter; } catch {}
  state.rhythm = rhythms.pattern(saved).id;
  state.groups = rhythms.groups(saved.groups,state.meter) || rhythms.defaultGroups(state.meter);
  const media = $('background-player');
  let mediaUrl = '', mediaKey = '', mediaBaseMs = 0, mediaSessionInstalled = false;
  let context, master, scheduler, animation, running = false, starting = false, nextTime = 0, step = 0;
  let notes = [], sources = new Set(), elapsedMs = 0, segmentStart = 0, taps = [], wakeLock = null, toastTimer, previousVolume = state.volume || 70;
  const save = () => { try { localStorage.setItem('tempo-settings', JSON.stringify(state)); } catch {} };
  const beatsPerBar = () => Number(state.meter.split('/')[0]);
  const sessionLimitMs = () => state.duration * 60000 || (state.background ? window.TempoTrack.freeSeconds * 1000 : 0);
  const elapsed = () => running && state.background ? mediaBaseMs + media.currentTime * 1000 : elapsedMs + (running ? Math.max(0, context.currentTime * 1000 - segmentStart) : 0);
  const recordPosition = () => sessionLimitMs() ? Math.min(elapsed(), sessionLimitMs()) : elapsed();
  const settingsLocked = () => state.background && (running || starting);
  const toast = message => { $('toast').textContent = message; $('toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 3200); };
  const fillRange = input => input.style.setProperty('--fill', `${(input.value-input.min)/(input.max-input.min)*100}%`);
  const tempoName = bpm => bpm < 60 ? ['Lento','慢板'] : bpm < 76 ? ['Largo','广板'] : bpm < 100 ? ['Andante','行板'] : bpm < 120 ? ['Moderato','中板'] : bpm < 168 ? ['Allegro','快板'] : bpm < 200 ? ['Vivace','活板'] : ['Presto','急板'];
  function renderBeats() {
    let groupOffset=0; const groupStarts=state.groups.map(size=>{const start=groupOffset;groupOffset+=size;return start;});
    $('beats').replaceChildren(...Array.from({ length: beatsPerBar() }, (_, i) => {
      const el = document.createElement('span'); el.className = `beat${groupStarts.includes(i) && state.accent ? ' accent' : ''}`; el.textContent = i+1; return el;
    }));
    const unit = {2:'二分音符',4:'四分音符',8:'八分音符',16:'十六分音符'}[state.meter.split('/')[1]];
    $('beats').setAttribute('aria-label', `${state.meter} 拍，每个 ${unit} 为一拍`);
    $('tempo-range').setAttribute('aria-valuetext', `${state.bpm} BPM，以${unit}为一拍`);
    $('beat-unit').textContent = `BPM 以${unit}为一拍 · 重音分组 ${state.groups.join(' + ')}`;
  }
  function render() {
    $('bpm').value = state.bpm; $('tempo-range').value = state.bpm; fillRange($('tempo-range'));
    const [name, translation] = tempoName(state.bpm); $('tempo-name').innerHTML = `${name} <span>${translation}</span>`;
    $('meter').value = rhythms.meters.includes(state.meter) ? state.meter : 'custom'; $('sound').value = state.sound; $('duration').value = state.duration;
    $('meter-count').value = beatsPerBar(); $('meter-unit').value = state.meter.split('/')[1]; $('grouping').value = state.groups.join('+');
    $('accent').setAttribute('aria-checked', String(state.accent));
    $('background-audio').setAttribute('aria-checked', String(state.background));
    $('volume').value = state.volume; fillRange($('volume')); $('volume-value').textContent = `${state.volume}%`;
    $('mute').textContent = state.volume ? '音量' : '静音'; $('mute').setAttribute('aria-label', state.volume ? '静音' : '恢复音量');
    document.querySelectorAll('[data-value]').forEach(button => { const active = button.dataset.value === state.rhythm; button.classList.toggle('selected', active); button.setAttribute('aria-pressed', String(active)); });
    $('rhythm-description').textContent = `${rhythms.pattern(state).name} · ${rhythms.pattern(state).hint}。名称按四分音符为一拍标注，其他拍号按当前拍单位等比例换算；仅标记起音，休止处无声。`;
    document.querySelectorAll('[data-bpm]').forEach(button => button.classList.toggle('active', Number(button.dataset.bpm) === state.bpm));
  }
  function setBpm(value) { if (settingsLocked()) return; state.bpm = clamp(value, 30, 240, state.bpm); render(); save(); }
  function soundAt(time, isAccent, subdivision) {
    const key = `${state.sound}:${!!isAccent}:${!!subdivision}`;
    if (!soundBuffers.has(key)) {
      const pcm = sounds.click(state.sound, isAccent, subdivision);
      const buffer = context.createBuffer(1, pcm.length, sounds.sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i=0; i<pcm.length; i++) channel[i] = pcm[i] / 32768;
      soundBuffers.set(key, buffer);
    }
    const source = context.createBufferSource(); source.buffer = soundBuffers.get(key);
    source.connect(master); sources.add(source);
    source.onended = () => { sources.delete(source); source.disconnect(); };
    source.start(time);
  }
  const formatPractice = ms => {
    const seconds = Math.floor(ms / 1000), minutes = Math.floor(seconds / 60);
    return minutes >= 60 ? `${Math.floor(minutes/60)}小时 ${minutes%60}分 ${seconds%60}秒` : `${minutes}分 ${seconds%60}秒`;
  };
  function renderHistory() {
    const totals = history.totals(), now = new Date();
    const dates = Array.from({length:7}, (_,i) => historyTools.dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate()-6+i).getTime()));
    $('history-today').textContent = formatPractice(totals[dates[6]] || 0);
    $('history-week').textContent = formatPractice(dates.reduce((sum, day) => sum + (totals[day] || 0), 0));
    const max = Math.max(60000, ...dates.map(day => totals[day] || 0));
    $('history-chart').replaceChildren(...dates.map(day => {
      const column = document.createElement('div'); column.className = 'history-day';
      const value = totals[day] || 0, label = day === dates[6] ? '今天' : day.slice(5).replace('-', '/');
      column.setAttribute('aria-label', `${day}：${formatPractice(value)}`); column.title = `${day} · ${formatPractice(value)}`;
      const bar = document.createElement('span'); bar.className = 'history-bar'; bar.style.height = `${value ? Math.max(4, value/max*100) : 2}%`;
      const text = document.createElement('span'); text.className = 'history-date'; text.textContent = label;
      const track = document.createElement('div'); track.className = 'history-bar-track'; track.appendChild(bar);
      column.appendChild(track); column.appendChild(text); return column;
    }));
    const days = Object.keys(totals).filter(day => totals[day] > 0).sort().reverse();
    $('history-list').replaceChildren(...days.map(day => {
      const row = document.createElement('li'), date = document.createElement('span'), value = document.createElement('strong');
      date.textContent = day; value.textContent = formatPractice(totals[day]); row.appendChild(date); row.appendChild(value); return row;
    }));
    $('history-empty').hidden = days.length > 0;
    $('history-storage').textContent = history.failed ? '浏览器暂时无法保存记录，当前数据可能在关闭后丢失。' : '记录仅保存在当前浏览器；换设备、换网址或清除网站数据不会保留。';
  }
  function checkpointHistory(force = false) {
    if (!running || (!force && performance.now()-historySavedAt < 5000)) return;
    history.checkpoint(recordPosition()); historySavedAt = performance.now(); renderHistory();
  }
  function beginHistory() { history.start(recordPosition()); historySavedAt = performance.now(); renderHistory(); }
  function schedule() {
    if (!running) return;
    if (state.duration && elapsed() >= state.duration * 60000) { finishSession(); return; }
    // Schedule against the audio clock; visual animation never controls the sound.
    if (nextTime < context.currentTime - .1) nextTime = context.currentTime + .02;
    while (nextTime < context.currentTime + .1) {
      const remaining = state.duration ? state.duration * 60 - elapsed() / 1000 : Infinity;
      if (nextTime - context.currentTime >= remaining) break;
      const event = rhythms.eventAt(step,state), pattern = rhythms.pattern(state);
      if (event.hit) soundAt(nextTime,event.accent,event.subdivision);
      if (event.isBeat) notes.push({ time: nextTime, beat:event.beat });
      nextTime += 60 / state.bpm / pattern.grid;
      step = (step + 1) % (rhythms.cycleBeats(state) * pattern.grid);
    }
  }
  function renderTimer() {
    const limit = sessionLimitMs();
    const ms = limit ? Math.min(elapsed(), limit) : elapsed();
    const sec = Math.floor(ms / 1000); $('elapsed').textContent = `${String(Math.floor(sec / 60)).padStart(2,'0')}:${String(sec % 60).padStart(2,'0')}`;
    $('progress').style.width = limit ? `${Math.min(100, ms/limit*100)}%` : '0%';
    if (running) $('session-status').textContent = state.duration ? `目标 ${state.duration} 分钟 · 专注当下的每一拍` : state.background ? '连续练习 60 分钟 · 播完自动停止' : '自由练习中 · 专注当下的每一拍';
  }
  function animate() {
    if (!running) return;
    let current;
    if (state.background) current = { beat: Math.floor(media.currentTime * state.bpm / 60) % beatsPerBar() };
    else while (notes.length && notes[0].time <= context.currentTime) current = notes.shift();
    if (current) [...$('beats').children].forEach((el, i) => el.classList.toggle('current', i === current.beat));
    renderTimer();
    checkpointHistory();
    animation = requestAnimationFrame(animate);
  }
  async function acquireWakeLock() {
    if (state.background || !('wakeLock' in navigator) || document.visibilityState !== 'visible' || !running || wakeLock) return;
    try { const lock = await navigator.wakeLock.request('screen'); if (!running) { await lock.release(); return; } wakeLock = lock; lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; }); } catch {}
  }
  function showPlayback() {
    $('play-icon').textContent = running ? 'Ⅱ' : '▶'; $('play-label').textContent = running ? '暂停练习' : elapsedMs > 0 ? '继续练习' : '开始练习';
    $('play').setAttribute('aria-label', running ? '暂停练习' : '开始或继续练习');
    $('play-status').textContent = running ? state.background ? '熄屏音轨播放中' : '正在打拍' : elapsedMs > 0 ? '已暂停' : '准备就绪'; $('play-status').classList.toggle('running', running);
    for (const id of ['bpm','tempo-range','slower','faster','tap','meter','meter-count','meter-unit','grouping','accent','sound','volume','mute','duration','reset-session']) $(id).disabled = settingsLocked();
    document.querySelectorAll('[data-value], [data-bpm]').forEach(button => { button.disabled = settingsLocked(); });
    $('background-audio').disabled = running || starting;
    $('background-help').textContent = running && state.background ? `现在可以锁屏。本次音轨连续播放 ${state.duration || 60} 分钟后自动停止；暂停后可修改设置。` : state.background ? '先点击开始，再锁屏。整段连续播放，不循环重启；自由练习每次 60 分钟，播完自动停止。' : '用 Safari 打开，开启后先播放，再锁屏。暂停后可修改节拍设置。';
    const freeOption = $('duration').querySelector('option[value="0"]');
    if (freeOption) freeOption.textContent = state.background ? '连续 60 分钟' : '自由练习';
    if (mediaSessionInstalled) { try { navigator.mediaSession.playbackState = running && state.background ? 'playing' : 'paused'; } catch {} }
  }
  function releaseTrack() {
    media.pause(); media.removeAttribute('src'); media.load();
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    mediaUrl = ''; mediaKey = '';
  }
  function installMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      if ('MediaMetadata' in window) navigator.mediaSession.metadata = new window.MediaMetadata({title:`${state.bpm} BPM · ${state.meter} 节拍练习`,artist:'Tempo 练琴节拍器',album:`${state.duration || 60} 分钟连续练习`});
      for (const [action, handler] of Object.entries({play:start,pause:stop,stop,seekbackward:null,seekforward:null,seekto:null})) {
        try { navigator.mediaSession.setActionHandler(action,handler); } catch {}
      }
      mediaSessionInstalled = true;
    } catch {}
  }
  async function startMedia() {
    if (context && context.state === 'running') context.suspend().catch(() => {});
    if (elapsedMs >= sessionLimitMs()) { elapsedMs = 0; releaseTrack(); }
    const key = JSON.stringify(state);
    if (!mediaUrl || key !== mediaKey || media.ended) {
      releaseTrack();
      const remaining = Math.max(.001, (sessionLimitMs() - elapsedMs) / 1000);
      const track = window.TempoTrack.createTrack(state,remaining);
      mediaUrl = URL.createObjectURL(new Blob([track.buffer],{type:'audio/wav'}));
      media.src = mediaUrl; media.loop = track.loop; mediaBaseMs = elapsedMs; mediaKey = key;
    }
    installMediaSession();
    // Keep play() in the user's activation call stack. Never await synthesis/network first.
    await media.play();
    if (media.paused) throw new Error('Media playback interrupted');
    running = true; beginHistory(); showPlayback(); animate();
  }
  async function start() {
    if (starting || running) return;
    starting = true; $('play').disabled = true; showPlayback();
    try {
      try { if ('audioSession' in navigator) navigator.audioSession.type = 'playback'; } catch {}
      if (state.background) { await startMedia(); return; }
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) throw new Error('不支持音频');
      if (!context) { context = new AudioContext(); master = context.createGain(); master.connect(context.destination); context.addEventListener('statechange', () => { if (running && !state.background && context.state !== 'running') { stop(); toast('音频已中断，点击开始继续练习'); } }); }
      await context.resume(); if (context.state !== 'running') throw new Error('音频无法启动');
      if (state.duration && elapsedMs >= state.duration * 60000) elapsedMs = 0;
      master.gain.setValueAtTime(state.volume / 100, context.currentTime);
      running = true; segmentStart = context.currentTime * 1000; beginHistory(); nextTime = context.currentTime + .05; step = 0; notes = [];
      schedule(); scheduler = setInterval(schedule, 25); showPlayback(); animate(); acquireWakeLock();
    } catch { if (running) stop(); if (state.background) media.pause(); toast('音频暂时无法启动，请在 Safari 中重新点击开始。'); }
    finally { starting = false; $('play').disabled = false; showPlayback(); }
  }
  function clearScheduled() {
    for (const source of sources) { try { source.stop(); } catch {} } sources.clear(); notes = [];
  }
  function stop() {
    if (!running) return;
    history.stop(recordPosition()); renderHistory();
    elapsedMs = elapsed(); running = false; clearInterval(scheduler); cancelAnimationFrame(animation); clearScheduled();
    if (state.background) media.pause();
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
    [...$('beats').children].forEach(el => el.classList.remove('current'));
    showPlayback(); renderTimer(); $('session-status').textContent = '休息一下，随时继续';
  }
  function finishSession() { stop(); elapsedMs = sessionLimitMs(); renderTimer(); $('play-status').textContent = '目标完成'; $('session-status').textContent = '本次练习已完成，休息一下吧！'; $('play-label').textContent = '再练一次'; toast('本次练习已完成，休息一下吧！'); }
  function restartPattern() { renderBeats(); if (running) { clearScheduled(); step = 0; nextTime = context.currentTime + .04; schedule(); } save(); }
  function tap() {
    if (settingsLocked()) return;
    const now = performance.now(); if (taps.length && now - taps.at(-1) > 2500) taps = []; taps.push(now); if (taps.length > 6) taps.shift();
    if (taps.length > 1) { const bpm = 60000 * (taps.length - 1)/(now-taps[0]); setBpm(bpm); $('tap-hint').textContent = `已跟随你的节奏：${state.bpm} BPM · 继续点按可提高准确度`; }
    else $('tap-hint').textContent = '跟着你的节奏，再点几下…';
  }
  $('play').addEventListener('click', () => running ? stop() : start());
  $('background-audio').addEventListener('click', () => {
    if (running || starting) return;
    state.background = !state.background; releaseTrack();
    if (!state.background && mediaSessionInstalled) {
      try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; for (const action of ['play','pause','stop']) navigator.mediaSession.setActionHandler(action,null); } catch {}
      mediaSessionInstalled = false;
    }
    render(); showPlayback(); save();
  });
  media.addEventListener('pause', () => { if (state.background && running && media.paused && !media.ended) stop(); });
  media.addEventListener('play', () => { if (state.background && !running && !starting && !media.paused) start(); });
  media.addEventListener('ended', () => { if (state.background) finishSession(); });
  media.addEventListener('timeupdate', () => { if (state.background) checkpointHistory(); });
  media.addEventListener('waiting', () => { if (state.background) checkpointHistory(true); });
  media.addEventListener('playing', () => { if (state.background && running) checkpointHistory(true); });
  media.addEventListener('error', () => { if (state.background && (running || starting)) { stop(); toast('音轨播放失败，请暂停后重新开始。'); } });
  $('slower').addEventListener('click', () => setBpm(state.bpm-1)); $('faster').addEventListener('click', () => setBpm(state.bpm+1));
  const commitBpm = event => setBpm(event.target.value || state.bpm);
  $('bpm').addEventListener('change', commitBpm); $('bpm').addEventListener('blur', commitBpm); $('bpm').addEventListener('keydown', event => { if (event.key === 'Enter') { commitBpm(event); event.target.blur(); } });
  $('tempo-range').addEventListener('input', event => setBpm(event.target.value));
  $('tap').addEventListener('click', tap);
  function setMeter(meter) {
    if(settingsLocked())return;
    try { rhythms.meterParts(meter); } catch { render(); return; }
    state.meter=meter;state.groups=rhythms.defaultGroups(meter);$('grouping').setAttribute('aria-invalid','false');$('group-error').textContent='';render();restartPattern();
  }
  $('meter').addEventListener('change', event => { if(event.target.value==='custom'){$('meter-count').focus();return;}setMeter(event.target.value); });
  const commitCount = event => {const meter=`${clamp(event.target.value,1,16,beatsPerBar())}/${$('meter-unit').value}`;if(meter!==state.meter)setMeter(meter);};
  $('meter-count').addEventListener('change',commitCount);
  $('meter-count').addEventListener('blur',commitCount);
  $('meter-count').addEventListener('keydown',event=>{if(event.key==='Enter'){commitCount(event);event.target.blur();}});
  $('meter-unit').addEventListener('change', event => setMeter(`${$('meter-count').value}/${event.target.value}`));
  const commitGroups = event => {
    if(settingsLocked())return;
    const parsed=rhythms.groups(event.target.value,state.meter);
    $('grouping').setAttribute('aria-invalid',String(!parsed));
    $('group-error').textContent=parsed?'':`各组相加须等于 ${beatsPerBar()}，例如 ${rhythms.defaultGroups(state.meter).join('+')}。当前仍使用 ${state.groups.join('+')}。`;
    if(parsed && parsed.join('+')!==state.groups.join('+')){state.groups=parsed;restartPattern();}
  };
  $('grouping').addEventListener('change',commitGroups);
  $('grouping').addEventListener('blur',commitGroups);
  $('grouping').addEventListener('keydown',event=>{if(event.key==='Enter'){commitGroups(event);event.target.blur();}});
  $('subdivisions').addEventListener('click', event => { const button = event.target.closest('button'); if (!button || settingsLocked() || !rhythms.patterns.some(p=>p.id===button.dataset.value)) return; state.rhythm = button.dataset.value; render(); restartPattern(); });
  $('accent').addEventListener('click', () => { state.accent = !state.accent; render(); restartPattern(); });
  $('sound').addEventListener('change', event => { state.sound = event.target.value; save(); });
  function volume(value) { state.volume = Number(value); if (master) master.gain.setTargetAtTime(state.volume/100, context.currentTime, .015); render(); save(); }
  $('volume').addEventListener('input', event => volume(event.target.value));
  $('mute').addEventListener('click', () => { if (state.volume) { previousVolume = state.volume; volume(0); } else volume(previousVolume); });
  $('duration').addEventListener('change', event => { state.duration = Number(event.target.value); save(); if (running && state.duration && elapsed() >= state.duration*60000) finishSession(); else renderTimer(); });
  $('reset-session').addEventListener('click', () => { if (settingsLocked()) return; if (running) history.stop(recordPosition()); if (state.background) releaseTrack(); elapsedMs = 0; segmentStart = context ? context.currentTime * 1000 : 0; if (running) beginHistory(); renderTimer(); renderHistory(); showPlayback(); if (!running) $('session-status').textContent = '从第一拍开始，积累一点进步'; toast('本次计时已重置，每日练习记录已保留'); });
  document.querySelectorAll('[data-bpm]').forEach(button => button.addEventListener('click', () => setBpm(button.dataset.bpm)));
  function toggleFocus() { const focus = document.body.classList.toggle('focus-mode'); $('focus').querySelector('span').textContent = focus ? '退出专注' : '专注模式'; $('focus').setAttribute('aria-label', focus ? '退出专注模式' : '开启专注模式'); $('focus').setAttribute('aria-pressed', String(focus)); }
  $('focus').addEventListener('click', toggleFocus);
  document.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || /INPUT|SELECT|TEXTAREA|BUTTON/.test(event.target.tagName) || event.target.isContentEditable) return;
    if (event.code === 'Space') { event.preventDefault(); running ? stop() : start(); }
    if (event.code === 'ArrowUp' || event.code === 'ArrowDown') { event.preventDefault(); setBpm(state.bpm + (event.code === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 5 : 1)); }
    if (event.code === 'KeyT') { event.preventDefault(); tap(); } if (event.code === 'KeyF') toggleFocus();
  });
  document.addEventListener('visibilitychange', () => {
    checkpointHistory(true);
    if (document.visibilityState !== 'visible') return;
    if (state.background && media.ended) finishSession();
    else if (state.background && running && media.paused) stop();
    else acquireWakeLock();
  });
  window.addEventListener('pagehide', () => { if (!state.background) stop(); else checkpointHistory(true); });
  window.addEventListener('storage', renderHistory);
  function notation(pattern) {
    const gap=18,width=Math.max(42,pattern.notes.length*gap+12);
    const notes=pattern.notes.map((note,i)=>{const x=10+i*gap;if(note.startsWith('r'))return `<g transform="translate(${x},0)"><circle cx="2" cy="19" r="3"/>${note==='rs'?'<circle cx="-1" cy="27" r="3"/><path d="M1 27 Q6 27 7 25"/>':''}<path d="M4 19 Q10 14 9 16 L3 36"/></g>`;const stem=note==='w'?'':`<path d="M${x+4} 30 V9"/>`;const flag=note.startsWith('e')||note==='s'?`<path d="M${x+4} 9 Q${x+16} 16 ${x+9} 23"/>${note==='s'?`<path d="M${x+4} 15 Q${x+16} 22 ${x+9} 29"/>`:''}`:'';return `<ellipse cx="${x}" cy="31" rx="5" ry="3.5" fill="${['h','w'].includes(note)?'none':'currentColor'}" transform="rotate(-18 ${x} 31)"/>${stem}${flag}${note.endsWith('.')?`<circle cx="${x+11}" cy="30" r="1.4" fill="currentColor"/>`:''}`;}).join('');
    return `<svg viewBox="0 0 ${width} 48" aria-hidden="true">${notes}${pattern.tuplet?`<text x="${width/2}" y="7" text-anchor="middle" fill="currentColor" stroke="none" font-size="9">${pattern.tuplet}</text>`:''}</svg>`;
  }
  $('meter').innerHTML=rhythms.meters.map(m=>`<option value="${m}">${m.replace('/',' / ')}</option>`).join('')+'<option value="custom">自定义</option>';
  $('subdivisions').innerHTML=rhythms.patterns.map(p=>`<button data-value="${p.id}" aria-pressed="false" aria-label="${p.name}：${p.hint}" title="${p.hint}">${notation(p)}<span>${p.name}</span></button>`).join('');
  render(); renderBeats(); renderTimer(); renderHistory(); showPlayback();
})();
