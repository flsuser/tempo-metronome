// Both live Web Audio and background WAVs consume these exact PCM samples.
(function (root) {
  'use strict';
  const sampleRate = 16000, channels = 1;
  // Allow the playback path to open before the first transient in either mode.
  const startDelay = .05;
  const names = ['wood', 'click', 'soft', 'mechanical'];
  const cache = new Map();
  function click(sound, heavy = false, subdivision = false) {
    if (!names.includes(sound)) throw new RangeError('Unknown sound');
    const key = `${sound}:${!!heavy}:${!!subdivision}`;
    if (cache.has(key)) return cache.get(key);
    const duration = sound === 'soft' ? .09 : sound === 'mechanical' ? .075 : .045;
    const samples = new Int16Array(Math.ceil(duration * sampleRate));
    const base = sound === 'soft' ? 520 : sound === 'click' ? 1500 : 850;
    const pitch = heavy ? 1.5 : subdivision ? .72 : 1;
    const peak = subdivision ? .18 : heavy ? .75 : .48;
    let phase = 0, seed = 7193, previousNoise = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i / sampleRate;
      let value;
      if (sound === 'mechanical') {
        // A dry escapement impact, wooden case resonance and short spring rattle.
        // Deterministic noise keeps the timbre identical in both playback modes.
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const noise = seed / 2147483648 - 1;
        const impact = (noise - previousNoise) * .24 * Math.exp(-t * 650);
        previousNoise = noise;
        const p = heavy ? 1.12 : subdivision ? .94 : 1;
        value = Math.min(1, t / .0005) * (
          .57 * Math.sin(2 * Math.PI * 1050 * p * t) * Math.exp(-t * 135) +
          .26 * Math.sin(2 * Math.PI * 2250 * p * t) * Math.exp(-t * 220) +
          .17 * Math.sin(2 * Math.PI * 440 * p * t) * Math.exp(-t * 85) + impact);
      } else {
        const hz = sound === 'wood' ? base * pitch * Math.pow(.5 / pitch, t / .045) : base * pitch;
        const envelope = t < .002 ? t / .002 : Math.exp(-9 * (t - .002) / (duration - .002));
        // Band-limit the bright click to avoid square-wave aliasing at 16 kHz.
        let wave = Math.sin(phase);
        if (sound === 'click') {
          wave = 0;
          for (let harmonic = 1; harmonic * hz < sampleRate / 2; harmonic += 2) wave += Math.sin(phase * harmonic) / harmonic;
          wave *= .8;
        }
        value = wave * envelope;
        phase += 2 * Math.PI * hz / sampleRate;
      }
      const fade = Math.min(1, (samples.length - 1 - i) / 16);
      samples[i] = Math.round(Math.max(-1, Math.min(1, value * peak * fade)) * 32767);
    }
    cache.set(key, samples);
    return samples;
  }
  // One linear amplitude scale for both live output and the rendered WAV.
  // Apply it to the PCM only, never a second time on the media element.
  function gain(volume) {
    if (!Number.isFinite(volume) || volume < 0 || volume > 100) throw new RangeError('Invalid volume');
    return volume / 100;
  }
  // Convert the short click once, before scheduling it. Browser resamplers can
  // change the level of transients, especially the mechanical accent. Match
  // each voice to its own WAV energy over time, preserving accent ratios.
  const sinc = x => x === 0 ? 1 : Math.sin(Math.PI*x) / (Math.PI*x);
  function liveSamples(pcm, rate) {
    if (!Number.isFinite(rate) || rate <= 0) throw new RangeError('Invalid sample rate');
    const source = Float32Array.from(pcm, value => value / 32768);
    if (rate === sampleRate) return source;
    const ratio = rate / sampleRate;
    const output = new Float32Array(Math.round(source.length * ratio));
    const cutoff = Math.min(1,ratio), radius = 8 / cutoff;
    let energy = 0, peak = 0;
    for (let i = 0; i < output.length; i++) {
      const time = i / ratio;
      const start = Math.max(0,Math.ceil(time-radius));
      const end = Math.min(source.length-1,Math.floor(time+radius));
      let value = 0;
      for (let j = start; j <= end; j++) {
        const distance = (time-j)*cutoff;
        value += source[j] * sinc(distance) * sinc(distance/8) * cutoff;
      }
      output[i] = value;
      energy += value*value;
      peak = Math.max(peak, Math.abs(value));
    }
    if (energy) {
      const reference = source.reduce((sum,x) => sum+x*x,0);
      const scale = Math.min(Math.sqrt(reference*ratio/energy), .98/peak);
      for (let i = 0; i < output.length; i++) output[i] *= scale;
    }
    return output;
  }
  const api = { sampleRate, channels, startDelay, names, click, gain, liveSamples };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TempoSound = api;
})(typeof window !== 'undefined' ? window : globalThis);
