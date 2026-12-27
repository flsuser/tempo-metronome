// A real PCM media file: playback does not need JavaScript timers after starting.
(function (root) {
  'use strict';
  const freeSeconds = 60 * 60;
  const rhythm = typeof module !== 'undefined' && module.exports ? require('./rhythm.js') : root.TempoRhythm;
  const sounds = typeof module !== 'undefined' && module.exports ? require('./sound.js') : root.TempoSound;
  function renderTrack(settings, remainingSeconds, asBlob) {
    const { bpm, meter, sound, volume } = settings;
    if (!(bpm >= 30 && bpm <= 240) || !sounds.names.includes(sound) || !(volume >= 0 && volume <= 100) || !Number.isFinite(remainingSeconds) || remainingSeconds < 0 || remainingSeconds > freeSeconds) throw new RangeError('Invalid track settings');
    rhythm.meterParts(meter);
    const beatSeconds = 60 / bpm, pattern = rhythm.pattern(settings);
    // One continuous file: native media looping can introduce a restart gap on iOS.
    const seconds = remainingSeconds || freeSeconds;
    // Never change timbre/sample rate based on practice duration.
    const sampleRate = sounds.sampleRate;
    const samples = Math.round(seconds * sampleRate);
    const buffer = new ArrayBuffer(asBlob ? 44 : 44 + samples * 2), view = new DataView(buffer);
    const ascii = (offset, text) => [...text].forEach((char, i) => view.setUint8(offset+i,char.charCodeAt(0)));
    ascii(0,'RIFF'); view.setUint32(4,36+samples*2,true); ascii(8,'WAVE'); ascii(12,'fmt ');
    view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,sounds.channels,true);
    view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*2,true); view.setUint16(32,2,true); view.setUint16(34,16,true);
    ascii(36,'data'); view.setUint32(40,samples*2,true);
    const gain = sounds.gain(volume);
    const scaled = (heavy, sub) => sounds.click(sound,heavy,sub).map(value => Math.round(value * gain));
    const regular=scaled(false,false), heavy=scaled(true,false), sub=scaled(false,true);
    // Snapshot small PCM blocks into ONE native media file. Avoid holding a second
    // hour-sized JS allocation alongside the Blob on memory-constrained phones.
    const parts = [buffer], blockSize = asBlob ? sampleRate*30 : samples;
    // The media player's opening fade must not soften the first beat. Keep
    // the lead-in inside the target duration, just like the live scheduler.
    const lead = Math.round(sounds.startDelay * sampleRate);
    const stepSamples = beatSeconds / pattern.grid * sampleRate;
    const cycle = rhythm.cycleBeats(settings) * pattern.grid;
    const clicks = Array.from({length:cycle}, (_,step) => {
      const event = rhythm.eventAt(step,settings);
      return !event.hit ? null : event.subdivision ? sub : event.accent ? heavy : regular;
    });
    for (let base=0; base<samples; base+=blockSize) {
      const length=Math.min(blockSize,samples-base);
      const block=asBlob ? new DataView(new ArrayBuffer(length*2)) : new DataView(buffer,44);
      // Include notes straddling a block boundary. Never round the beat interval.
      const first=Math.max(0,Math.floor((base-lead-regular.length)/stepSamples));
      for(let step=first; ;step++) {
        const start=lead+Math.round(step*stepSamples)-base;
        if(start>=length) break;
        const click=clicks[step%cycle];
        if(!click)continue;
        for(let i=Math.max(0,-start);i<click.length && start+i<length;i++) {
          const offset=(start+i)*2;
          block.setInt16(offset,block.getInt16(offset,true)+click[i],true);
        }
      }
      if (asBlob) parts.push(new Blob([block.buffer]));
    }
    if (asBlob) return new Blob(parts,{type:'audio/wav'});
    return { buffer, seconds: samples/sampleRate, loop: false, sampleRate };
  }
  const createTrack = (settings, seconds = 0) => renderTrack(settings, seconds, false);
  const createBlob = (settings, seconds = 0) => renderTrack(settings, seconds, true);
  const api = {createTrack,createBlob,freeSeconds};
  if (typeof module !== 'undefined' && module.exports) module.exports=api;
  else root.TempoTrack=api;
})(typeof window !== 'undefined' ? window : globalThis);
