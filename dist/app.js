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
  // The native media path can be quieter than Web Audio on iOS. This is a
  // user-adjustable starting point, not a measurement of the device's output.
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const defaults = { bpm: 80, meter: '4/4', subdivision: 1, accent: true, sound: 'wood', volume: 70, duration: 0, background: false, compensation: appleMobile ? 3 : 0 };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('tempo-settings') || '{}') || {}; } catch {}
  const clamp = (value, min, max, fallback) => Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Math.round(Number(value)))) : fallback;
  const state = { ...defaults, bpm: clamp(saved.bpm ?? 80, 30, 240, 80), volume: clamp(saved.volume ?? 70, 0, 100, 70) };
  for (const [key, allowed] of Object.entries({ subdivision: [1,2,3,4], sound: sounds.names, duration: [0,5,10,15,25,30], compensation: [0,3,6] })) {
    if (allowed.includes(saved[key])) state[key] = saved[key];
  }
  if (typeof saved.accent === 'boolean') state.accent = saved.accent;
  if (typeof saved.background === 'boolean') state.background = saved.background;
  try { if (typeof saved.meter === 'string') { rhythms.meterParts(saved.meter); state.meter = saved.meter; } } catch {}
  state.rhythm = rhythms.pattern(saved).id;
  state.groups = rhythms.groups(saved.groups,state.meter) || rhythms.defaultGroups(state.meter);
  const media = $('background-player');
  let mediaUrl = '', mediaKey = '', mediaBaseMs = 0, mediaSessionInstalled = false;
  let context, master, scheduler, animation, running = false, starting = false, nextTime = 0, step = 0;
  let customMeter = !rhythms.meters.includes(state.meter), expanded = false;
  let highlighted = -1, swingStart = 0, swingDirection = -1, swingPeriod = 0;
  const compactPatterns = ['quarter','eighth','triplet','sixteenth'];
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let notes = [], sources = new Set(), elapsedMs = 0, segmentStart = 0, taps = [], wakeLock = null, toastTimer, previousVolume = state.volume || 70;
  const save = () => { try { localStorage.setItem('tempo-settings', JSON.stringify(state)); } catch {} };
  const beatsPerBar = () => Number(state.meter.split('/')[0]);
  const unitName = () => ({2:'二分音符',4:'四分音符',8:'八分音符',16:'十六分音符'})[state.meter.split('/')[1]];
  const sessionLimitMs = () => state.duration * 60000 || (state.background ? window.TempoTrack.freeSeconds * 1000 : 0);
  const elapsed = () => running && state.background ? mediaBaseMs + media.currentTime * 1000 : elapsedMs + (running ? Math.max(0, context.currentTime * 1000 - segmentStart) : 0);
  const recordPosition = () => sessionLimitMs() ? Math.min(elapsed(), sessionLimitMs()) : elapsed();
  const settingsLocked = () => state.background && (running || starting);
  const toast = message => { $('toast').textContent = message; $('toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 3200); };
  const fillRange = input => input.style.setProperty('--fill', `${(input.value-input.min)/(input.max-input.min)*100}%`);
  const tempoName = bpm => bpm < 60 ? ['Lento','慢板'] : bpm < 76 ? ['Largo','广板'] : bpm < 100 ? ['Andante','行板'] : bpm < 120 ? ['Moderato','中板'] : bpm < 168 ? ['Allegro','快板'] : bpm < 200 ? ['Vivace','活板'] : ['Presto','急板'];
  function renderBeats() {
    highlighted = -1;
    let groupOffset=0; const groupStarts=state.groups.map(size=>{const start=groupOffset;groupOffset+=size;return start;});
    $('beats').replaceChildren(...Array.from({ length: beatsPerBar() }, (_, i) => {
      const el = document.createElement('span'); el.className = `beat${groupStarts.includes(i) && state.accent ? ' accent' : ''}`; el.textContent = i+1; return el;
    }));
    const unit = unitName();
    const count = beatsPerBar();
    $('beats').classList.toggle('dense',count>5);
    $('beats').style.setProperty('--columns',count>8 ? Math.ceil(count/2) : count);
    $('beats').setAttribute('aria-label', `${state.meter} 拍，每个 ${unit} 为一拍`);
    $('tempo-range').setAttribute('aria-valuetext', `${state.bpm} BPM，以${unit}为一拍`);
    const groups = rhythms.defaultGroups(state.meter);
    const example = groups.length > 1 ? groups.join('+') : count >= 4 ? `2+${count-2}` : '';
    $('beat-unit').textContent = `以${unit}为一拍${example ? '，重音可分组为 ' + example : ''}。`;
    $('current-meter').textContent = state.meter + ' 拍';
  }
  function renderTempo() {
    $('bpm').value = state.bpm; $('tempo-range').value = state.bpm; fillRange($('tempo-range'));
    $('tempo-range').setAttribute('aria-valuetext', `${state.bpm} BPM，以${unitName()}为一拍`);
    const [name, translation] = tempoName(state.bpm); $('tempo-name').innerHTML = `${name} <span>${translation}</span>`;
    document.querySelectorAll('[data-bpm]').forEach(button => {
      const active = Number(button.dataset.bpm) === state.bpm;
      button.classList.toggle('active',active); button.setAttribute('aria-pressed',String(active));
    });
  }
  function renderPatterns() {
    const pattern = rhythms.pattern(state);
    const visible = compactPatterns.includes(pattern.id) ? compactPatterns : [...compactPatterns.slice(0,3),pattern.id];
    $('subdivisions').classList.toggle('expanded',expanded);
    $('more-rhythms').setAttribute('aria-expanded',String(expanded));
    $('more-rhythms').querySelector('span').textContent = expanded ? '收起' : `全部 ${rhythms.patterns.length} 种`;
    document.querySelectorAll('[data-value]').forEach(button => {
      const active = button.dataset.value === state.rhythm;
      button.hidden = !expanded && !visible.includes(button.dataset.value);
      button.classList.toggle('selected', active); button.setAttribute('aria-pressed', String(active));
    });
    $('current-rhythm').textContent = pattern.name;
    $('rhythm-description').textContent = `${pattern.name} · ${pattern.hint}。${state.meter.endsWith('/4') ? '' : '按当前拍单位等比例换算。'}`;
  }
  function render() {
    renderTempo();
    $('meter').value = customMeter ? 'custom' : state.meter;
    $('custom-meter').hidden = !customMeter;
    $('sound').value = state.sound; $('duration').value = state.duration;
    $('meter-count').value = beatsPerBar(); $('meter-unit').value = state.meter.split('/')[1];
    if (!$('group-error').textContent) $('grouping').value = state.groups.join('+');
    $('accent').setAttribute('aria-checked', String(state.accent));
    $('background-audio').setAttribute('aria-checked', String(state.background));
    $('background-settings').hidden = !state.background;
    $('compensation').value = state.compensation;
    $('volume').value = state.volume; fillRange($('volume')); $('volume-value').textContent = `${state.volume}%`;
    $('mute').title = state.volume ? '静音' : '恢复音量';
    $('mute').setAttribute('aria-pressed',String(!state.volume)); $('mute').setAttribute('aria-label',$('mute').title);
    renderPatterns();
  }
  function setBpm(value) {
    if (settingsLocked()) return;
    const bpm = clamp(value, 30, 240, state.bpm);
    if (bpm !== state.bpm && running && !state.background && nextTime > context.currentTime) {
      const now = context.currentTime;
      nextTime = now + (nextTime-now) * state.bpm / bpm;
    }
    state.bpm = bpm; renderTempo(); save();
  }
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
      const bar = document.createElement('span'); bar.className = 'history-bar'; bar.style.height = `${value ? Math.max(4, value/max*100) : 0}%`;
      const text = document.createElement('span'); text.className = 'history-date'; text.textContent = label;
      const track = document.createElement('div'); track.className = 'history-bar-track'; track.appendChild(bar);
      column.appendChild(track); column.appendChild(text); return column;
    }));
    $('history-storage').classList.toggle('error',history.failed);
    $('history-storage').textContent = history.failed ? '无法保存，关闭网页后可能丢失记录。' : '播放时自动累计，记录保存在此浏览器。';
    if (!$('history-dialog').open) return;
    const days = Object.keys(totals).filter(day => totals[day] > 0).sort().reverse();
    $('history-list').replaceChildren(...days.map(day => {
      const row = document.createElement('li'), date = document.createElement('span'), value = document.createElement('strong');
      date.textContent = day; value.textContent = formatPractice(totals[day]); row.appendChild(date); row.appendChild(value); return row;
    }));
    $('history-empty').hidden = days.length > 0;
  }
  function checkpointHistory(force = false) {
    if (!running || (!force && performance.now()-historySavedAt < 5000)) return;
    history.checkpoint(recordPosition()); historySavedAt = performance.now(); renderHistory();
  }
  function beginHistory() { history.start(elapsedMs); historySavedAt = performance.now(); renderHistory(); }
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
    const sec = Math.floor(ms / 1000);
    const clock = `${String(Math.floor(sec / 60)).padStart(2,'0')}:${String(sec % 60).padStart(2,'0')}`;
    if ($('elapsed').textContent !== clock) $('elapsed').textContent = clock;
    if ($('focus-time').textContent !== clock) $('focus-time').textContent = clock;
    const width = limit ? `${Math.min(100, Math.floor(ms/limit*10000)/100)}%` : '0%';
    if ($('progress').style.width !== width) $('progress').style.width = width;
  }
  function animate() {
    if (!running) return;
    const now = state.background ? media.currentTime : context.currentTime;
    let current, swing;
    if (state.background) {
      const position = now * state.bpm / 60;
      current = Math.floor(position) % beatsPerBar();
      swing = -Math.cos(position * Math.PI);
    } else {
      while (notes.length && notes[0].time <= now) {
        const note = notes.shift();
        current = note.beat; swingStart = note.time; swingDirection *= -1; swingPeriod = 60/state.bpm;
      }
      swing = swingPeriod ? swingDirection * Math.cos(Math.min(1, (now-swingStart)/swingPeriod)*Math.PI) : 0;
    }
    if (current !== undefined && current !== highlighted) {
      highlighted = current;
      [...$('beats').children].forEach((el, i) => el.classList.toggle('current', i === current));
    }
    if (!reduceMotion?.matches) $('needle').style.transform = `rotate(${swing*46}deg)`;
    renderTimer();
    checkpointHistory();
    animation = requestAnimationFrame(animate);
  }
  async function acquireWakeLock() {
    if (state.background || !('wakeLock' in navigator) || document.visibilityState !== 'visible' || !running || wakeLock) return;
    try { const lock = await navigator.wakeLock.request('screen'); if (!running) { await lock.release(); return; } wakeLock = lock; lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; }); } catch {}
  }
  function showPlayback() {
    const done = !running && !!sessionLimitMs() && elapsedMs >= sessionLimitMs();
    const pending = !running && starting;
    $('play').classList.toggle('playing',running);
    $('play-label').textContent = running ? '暂停练习' : pending ? '准备中…' : done ? '再练一次' : elapsedMs > 0 ? '继续练习' : '开始练习';
    $('play').setAttribute('aria-label', $('play-label').textContent);
    $('play-status').textContent = running ? state.background ? '熄屏播放中' : '正在打拍' : pending ? '准备中' : done ? '目标完成' : elapsedMs > 0 ? '已暂停' : '准备就绪';
    $('play-status').classList.toggle('running', running);
    for (const id of ['bpm','tempo-range','slower','faster','tap','meter','meter-count','meter-unit','grouping','accent','sound','volume','mute','duration','reset-session','compensation']) $(id).disabled = settingsLocked();
    document.querySelectorAll('[data-value], [data-bpm]').forEach(button => { button.disabled = settingsLocked(); });
    $('background-audio').disabled = running || starting;
    $('background-help').textContent = running && state.background ? '现在可以锁屏。用手机音量键调节，暂停后可修改设置。' : state.background ? `在 Safari 中开始播放后锁屏，本次练习满 ${state.duration || 60} 分钟自动停止。声音偏小时可提高补偿。` : '开启后可在锁屏时继续播放。';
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
      mediaUrl = URL.createObjectURL(window.TempoTrack.createBlob(state,remaining));
      media.src = mediaUrl; media.loop = false; mediaBaseMs = elapsedMs; mediaKey = key;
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
    highlighted = -1; swingPeriod = 0; swingDirection = -1; $('needle').style.transform = '';
    [...$('beats').children].forEach(el => el.classList.remove('current'));
    showPlayback(); renderTimer();
  }
  function finishSession() {
    if (!running) return;
    stop(); elapsedMs = sessionLimitMs(); renderTimer(); showPlayback();
    toast('本次练习已完成，休息一下吧！');
  }
  function restartPattern() { renderBeats(); if (running) { clearScheduled(); step = 0; nextTime = context.currentTime + .04; schedule(); } save(); }
  function tap() {
    if (settingsLocked()) return;
    const now = performance.now(); if (taps.length && now - taps.at(-1) > 2500) taps = []; taps.push(now); if (taps.length > 6) taps.shift();
    if (taps.length > 1) { const bpm = 60000 * (taps.length - 1)/(now-taps[0]); setBpm(bpm); toast(`测速结果 ${state.bpm} BPM`); }
    else toast('跟着节奏，再点几下…');
  }
  $('play').addEventListener('click', () => running ? stop() : start());
  $('background-audio').addEventListener('click', () => {
    if (running || starting) return;
    state.background = !state.background; releaseTrack();
    if (!state.background && mediaSessionInstalled) {
      try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; for (const action of ['play','pause','stop']) navigator.mediaSession.setActionHandler(action,null); } catch {}
      mediaSessionInstalled = false;
    }
    render(); renderTimer(); showPlayback(); save();
  });
  $('compensation').addEventListener('change', event => {
    if (settingsLocked()) return;
    state.compensation = Number(event.target.value);
    save();
  });
  media.addEventListener('pause', () => { if (state.background && running && media.paused && !media.ended) stop(); });
  media.addEventListener('play', () => { if (state.background && !running && !starting && !media.paused) start(); });
  media.addEventListener('ended', () => { if (state.background && media.ended) finishSession(); });
  media.addEventListener('timeupdate', () => { if (state.background) checkpointHistory(); });
  media.addEventListener('waiting', () => { if (state.background) checkpointHistory(true); });
  media.addEventListener('playing', () => { if (state.background && running) checkpointHistory(true); });
  media.addEventListener('error', () => { if (state.background && (running || starting)) { stop(); toast('音轨播放失败，请暂停后重新开始。'); } });
  $('slower').addEventListener('click', () => setBpm(state.bpm-1)); $('faster').addEventListener('click', () => setBpm(state.bpm+1));
  // Keep a single native click per tap, including keyboard and assistive activation.
  for (const id of ['slower','faster','tap']) $(id).addEventListener('dblclick', event => event.preventDefault());
  const commitBpm = event => setBpm(event.target.value || state.bpm);
  $('bpm').addEventListener('change', commitBpm); $('bpm').addEventListener('blur', commitBpm); $('bpm').addEventListener('keydown', event => { if (event.key === 'Enter') { commitBpm(event); event.target.blur(); } });
  $('tempo-range').addEventListener('input', event => setBpm(event.target.value));
  $('tap').addEventListener('click', tap);
  function setMeter(meter) {
    if(settingsLocked())return;
    try { rhythms.meterParts(meter); } catch { render(); return; }
    state.meter=meter;state.groups=rhythms.defaultGroups(meter);$('grouping').setAttribute('aria-invalid','false');$('group-error').textContent='';render();restartPattern();
  }
  $('meter').addEventListener('change', event => {
    customMeter = event.target.value==='custom';
    if(customMeter){render();$('meter-count').focus();return;}
    setMeter(event.target.value);
  });
  const commitCount = event => {
    const meter=`${clamp(event.target.value || beatsPerBar(),1,16,beatsPerBar())}/${$('meter-unit').value}`;
    if(meter!==state.meter)setMeter(meter);
    else $('meter-count').value=beatsPerBar();
  };
  $('meter-count').addEventListener('change',commitCount);
  $('meter-count').addEventListener('blur',commitCount);
  $('meter-count').addEventListener('keydown',event=>{if(event.key==='Enter'){commitCount(event);event.target.blur();}});
  $('meter-unit').addEventListener('change', event => setMeter(`${$('meter-count').value}/${event.target.value}`));
  const commitGroups = event => {
    if(settingsLocked())return;
    const parsed=rhythms.groups(event.target.value.replace(/＋/g,'+'),state.meter);
    if (parsed) event.target.value=parsed.join('+');
    $('grouping').setAttribute('aria-invalid',String(!parsed));
    $('group-error').textContent=parsed?'':`各组相加须等于 ${beatsPerBar()}，例如 ${rhythms.defaultGroups(state.meter).join('+')}。当前仍使用 ${state.groups.join('+')}。`;
    if(parsed && parsed.join('+')!==state.groups.join('+')){state.groups=parsed;restartPattern();}
  };
  $('grouping').addEventListener('change',commitGroups);
  $('grouping').addEventListener('blur',commitGroups);
  $('grouping').addEventListener('keydown',event=>{if(event.key==='Enter'){commitGroups(event);event.target.blur();}});
  $('more-rhythms').addEventListener('click',()=>{expanded=!expanded;renderPatterns();});
  $('subdivisions').addEventListener('click', event => { const button = event.target.closest('button'); if (!button || settingsLocked() || !rhythms.patterns.some(p=>p.id===button.dataset.value)) return; state.rhythm = button.dataset.value; render(); restartPattern(); });
  $('accent').addEventListener('click', () => { state.accent = !state.accent; render(); restartPattern(); });
  $('sound').addEventListener('change', event => { state.sound = event.target.value; save(); });
  let volumeBeforeDrag = 0;
  $('volume').addEventListener('pointerdown', () => { volumeBeforeDrag = state.volume || previousVolume; });
  for (const event of ['pointerup','pointercancel','lostpointercapture','blur']) {
    $('volume').addEventListener(event, () => { volumeBeforeDrag = 0; });
  }
  function volume(value) {
    if (settingsLocked()) return;
    if (state.volume && !Number(value)) previousVolume = volumeBeforeDrag || state.volume;
    state.volume = Number(value);
    if (master) master.gain.setTargetAtTime(state.volume/100, context.currentTime, .015);
    render(); save();
  }
  $('volume').addEventListener('input', event => volume(event.target.value));
  $('mute').addEventListener('click', () => { if (state.volume) { previousVolume = state.volume; volume(0); } else volume(previousVolume); });
  $('duration').addEventListener('change', event => {
    if (settingsLocked()) return;
    checkpointHistory(true);
    state.duration = Number(event.target.value); save();
    if (running && state.duration && elapsed() >= state.duration*60000) finishSession();
    else { renderTimer(); showPlayback(); }
  });
  $('reset-session').addEventListener('click', () => {
    if (settingsLocked()) return;
    if (running) history.stop(recordPosition());
    if (state.background) releaseTrack();
    elapsedMs = 0;
    segmentStart = context ? context.currentTime * 1000 : 0;
    if (running) beginHistory();
    renderTimer(); renderHistory(); showPlayback();
    toast('本次计时已重置，每日练习记录已保留');
  });
  document.querySelectorAll('[data-bpm]').forEach(button => button.addEventListener('click', () => setBpm(button.dataset.bpm)));
  function toggleFocus() {
    const focus = document.body.classList.toggle('focus-mode');
    $('focus').querySelector('span').textContent = focus ? '退出专注' : '专注模式';
    $('focus').setAttribute('aria-label', focus ? '退出专注模式' : '开启专注模式');
    $('focus').setAttribute('aria-pressed', String(focus));
    $('focus-time').hidden = !focus;
  }
  $('focus').addEventListener('click', toggleFocus);
  $('keys').addEventListener('click', () => $('keys-dialog').showModal());
  $('history-open').addEventListener('click', () => {
    $('history-dialog').showModal();
    if (running) checkpointHistory(true); else renderHistory();
  });
  document.addEventListener('keydown', event => {
    if ($('keys-dialog').open || $('history-dialog').open || event.ctrlKey || event.metaKey || event.altKey || event.repeat || /INPUT|SELECT|TEXTAREA/.test(event.target.tagName) || event.target.isContentEditable) return;
    if (event.code === 'Escape' && document.body.classList.contains('focus-mode')) toggleFocus();
    if (event.code === 'Space' && event.target.tagName === 'BUTTON') return;
    if (event.code === 'Space') { event.preventDefault(); running ? stop() : start(); }
    if (event.code === 'ArrowUp' || event.code === 'ArrowDown') { event.preventDefault(); setBpm(state.bpm + (event.code === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 5 : 1)); }
    if (event.code === 'KeyT') { event.preventDefault(); tap(); } if (event.code === 'KeyF') toggleFocus();
  });
  document.addEventListener('visibilitychange', () => {
    checkpointHistory(true);
    if (document.visibilityState !== 'visible') return;
    if (!running) renderHistory();
    if (state.background && running && media.ended) finishSession();
    else if (state.background && running && media.paused) stop();
    else acquireWakeLock();
  });
  window.addEventListener('pagehide', () => { if (!state.background) stop(); else checkpointHistory(true); });
  window.addEventListener('storage', event => { if (!event.key || event.key.startsWith('tempo-practice-v1:')) renderHistory(); });
  function notation(pattern) {
    const { notes, tuplet } = pattern;
    const gap = 18, width = Math.max(30, notes.length * gap + 10);
    const top = tuplet ? 14 : 10;
    const flagged = note => note === 'e' || note === 'e.' || note === 's';
    const beam = (x,y,length) => `<path d="M${x} ${y}h${length}" stroke-width="4" stroke-linecap="butt"/>`;
    const glyphs = notes.map((note,i) => {
      const x = 11 + i * gap;
      if (note.startsWith('r')) {
        const extra = note === 'rs' ? '<circle cx="-1" cy="27" r="2.4" fill="currentColor"/><path d="M1 27 Q5 28 6 25"/>' : '';
        return `<g transform="translate(${x},0)"><circle cx="2" cy="18" r="2.4" fill="currentColor"/>${extra}<path d="M3 19 Q7 20 9 16 L3 36"/></g>`;
      }
      const open = note === 'w' || note === 'h';
      const head = `<ellipse cx="${x}" cy="34" rx="5" ry="3.6" fill="${open ? 'none' : 'currentColor'}" transform="rotate(-18 ${x} 34)"/>`;
      if (note === 'w') return head;
      const stem = x+4, left = notes[i-1], right = notes[i+1];
      let ink = head + `<path d="M${stem} 33V${top}"/>`;
      if (flagged(right) && flagged(note)) ink += beam(stem,top,gap);
      if (flagged(note) && !flagged(left) && !flagged(right)) {
        ink += `<path d="M${stem} ${top}q11 7 5 14"/>`;
      }
      // A lone sixteenth gets a short secondary beam pointing into the group.
      if (note === 's' && right === 's') ink += beam(stem,top+7,gap);
      else if (note === 's' && left !== 's') ink += beam(stem,top+7,right ? 8 : -8);
      if (note.endsWith('.')) ink += `<circle cx="${x+9}" cy="34" r="1.6" fill="currentColor" stroke="none"/>`;
      return ink;
    }).join('');
    const label = tuplet ? `<text x="${width/2}" y="10" text-anchor="middle" fill="currentColor" stroke="none" font-size="12" font-weight="700">${tuplet}</text>` : '';
    return `<svg viewBox="0 0 ${width} 46" aria-hidden="true">${glyphs}${label}</svg>`;
  }
  $('meter').innerHTML=rhythms.meters.map(m=>`<option value="${m}">${m.replace('/',' / ')}</option>`).join('')+'<option value="custom">自定义</option>';
  $('graduations').innerHTML = Array.from({length:51},(_,index)=>{
    const major = index%5===0;
    return `<path d="M200 11v${major ? 20 : 10}" stroke-opacity="${major ? .9 : .53}" stroke-width="${major ? 2.2 : 1.5}" transform="rotate(${(index-25)*2} 200 245)"/>`;
  }).join('');
  $('subdivisions').innerHTML=rhythms.patterns.map(p=>`<button data-value="${p.id}" aria-pressed="false" aria-label="${p.name}：${p.hint}" title="${p.hint}">${notation(p)}<span>${p.name}</span></button>`).join('');
  render(); renderBeats(); renderTimer(); renderHistory(); showPlayback();
})();
