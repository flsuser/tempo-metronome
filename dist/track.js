// A real PCM media file: playback does not need JavaScript timers after starting.
(function (root) {
  'use strict';
  const freeSeconds = 60 * 60;
  const rhythm = typeof module !== 'undefined' && module.exports ? require('./rhythm.js') : root.TempoRhythm;
  function createTrack(settings, remainingSeconds = 0) {
    const { bpm, meter, subdivision, accent, sound, volume } = settings;
    if (!(bpm >= 30 && bpm <= 240) || !['wood','click','soft'].includes(sound) || !(volume >= 0 && volume <= 100) || !Number.isFinite(remainingSeconds) || remainingSeconds < 0 || remainingSeconds > freeSeconds) throw new RangeError('Invalid track settings');
    rhythm.meterParts(meter);
    const beatSeconds = 60 / bpm, pattern = rhythm.pattern(settings);
    // One continuous file: native media looping can introduce a restart gap on iOS.
    const seconds = remainingSeconds || freeSeconds;
    // Bound the longest PCM file to the previous 30-minute memory budget (~58 MB).
    const sampleRate = seconds > 1800 ? 8000 : 16000;
    const samples = Math.round(seconds * sampleRate);
    const buffer = new ArrayBuffer(44 + samples * 2), view = new DataView(buffer);
    const ascii = (offset, text) => [...text].forEach((char, i) => view.setUint8(offset+i,char.charCodeAt(0)));
    ascii(0,'RIFF'); view.setUint32(4,36+samples*2,true); ascii(8,'WAVE'); ascii(12,'fmt ');
    view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
    view.setUint32(24,sampleRate,true); view.setUint32(28,sampleRate*2,true); view.setUint16(32,2,true); view.setUint16(34,16,true);
    ascii(36,'data'); view.setUint32(40,samples*2,true);
    const base = sound === 'soft' ? 520 : sound === 'click' ? 1500 : 850;
    const tickSeconds = sound === 'soft' ? .09 : .045;
    const makeClick = (heavy, sub) => {
      const size = Math.ceil(sampleRate*tickSeconds), click = new Int16Array(size);
      const initialHz = base * (heavy ? 1.5 : sub ? .72 : 1);
      const peak = (sub ? .18 : heavy ? .75 : .48) * volume / 100;
      let phase = 0;
      for (let i=0;i<size;i++) {
        const t=i/sampleRate;
        const hz = sound === 'wood' ? initialHz*Math.pow(base*.5/initialHz,t/.045) : initialHz;
        const envelope = t < .002 ? t/.002 : Math.exp(-9*(t-.002)/(tickSeconds-.002));
        const wave = sound === 'click' ? (Math.sin(phase)>=0 ? 1 : -1) : Math.sin(phase);
        click[i] = Math.round(wave*peak*envelope*32767); phase += 2*Math.PI*hz/sampleRate;
      }
      return click;
    };
    const regular=makeClick(false,false), heavy=makeClick(true,false), sub=makeClick(false,true);
    const stepSeconds=beatSeconds/pattern.grid;
    for (let step=0;step*stepSeconds<seconds;step++) {
      const event=rhythm.eventAt(step,settings);
      if(!event.hit)continue;
      const start=Math.round(step*stepSeconds*sampleRate);
      const click=event.subdivision ? sub : event.accent ? heavy : regular;
      for(let i=0;i<click.length && start+i<samples;i++) view.setInt16(44+(start+i)*2,click[i],true);
    }
    return { buffer, seconds: samples/sampleRate, loop: false, sampleRate };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports={createTrack,freeSeconds};
  else root.TempoTrack={createTrack,freeSeconds};
})(typeof window !== 'undefined' ? window : globalThis);
