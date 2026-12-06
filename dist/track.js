// A real PCM media file: playback does not need JavaScript timers after starting.
(function (root) {
  'use strict';
  const freeSeconds = 60 * 60;
  const rhythm = typeof module !== 'undefined' && module.exports ? require('./rhythm.js') : root.TempoRhythm;
  const sounds = typeof module !== 'undefined' && module.exports ? require('./sound.js') : root.TempoSound;
  function createTrack(settings, remainingSeconds = 0) {
    const { bpm, meter, subdivision, accent, sound, volume } = settings;
    if (!(bpm >= 30 && bpm <= 240) || !sounds.names.includes(sound) || !(volume >= 0 && volume <= 100) || !Number.isFinite(remainingSeconds) || remainingSeconds < 0 || remainingSeconds > freeSeconds) throw new RangeError('Invalid track settings');
    rhythm.meterParts(meter);
    const beatSeconds = 60 / bpm, pattern = rhythm.pattern(settings);
    // One continuous file: native media looping can introduce a restart gap on iOS.
    const seconds = remainingSeconds || freeSeconds;
    // Never change timbre/sample rate based on practice duration.
    const sampleRate = sounds.sampleRate;
    const samples = Math.round(seconds * sampleRate);
    const buffer = new ArrayBuffer(44 + samples * 2), view = new DataView(buffer);
    const ascii = (offset, text) => [...text].forEach((char, i) => view.setUint8(offset+i,char.charCodeAt(0)));
    ascii(0,'RIFF'); view.setUint32(4,36+samples*2,true); ascii(8,'WAVE'); ascii(12,'fmt ');
    view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
    view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*2,true); view.setUint16(32,2,true); view.setUint16(34,16,true);
    ascii(36,'data'); view.setUint32(40,samples*2,true);
    const regular=sounds.click(sound,false,false), heavy=sounds.click(sound,true,false), sub=sounds.click(sound,false,true);
    const stepSeconds=beatSeconds/pattern.grid;
    for (let step=0;step*stepSeconds<seconds;step++) {
      const event=rhythm.eventAt(step,settings);
      if(!event.hit)continue;
      const start=Math.round(step*stepSeconds*sampleRate);
      const click=event.subdivision ? sub : event.accent ? heavy : regular;
      for(let i=0;i<click.length && start+i<samples;i++) {
        const offset=44+(start+i)*2;
        // Mix overlapping tails, just as simultaneous Web Audio buffer sources do.
        const mixed=view.getInt16(offset,true)+Math.round(click[i]*volume/100);
        view.setInt16(offset,Math.max(-32768,Math.min(32767,mixed)),true);
      }
    }
    return { buffer, seconds: samples/sampleRate, loop: false, sampleRate };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports={createTrack,freeSeconds};
  else root.TempoTrack={createTrack,freeSeconds};
})(typeof window !== 'undefined' ? window : globalThis);
