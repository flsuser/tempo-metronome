const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
let now = 0, audio, ticks = [], sounds = [];
class Element {
  constructor(id) { this.id = id; this.value = ''; this.children = []; this.handlers = {}; this.dataset = {}; this.attrs = {}; this.style = { setProperty() {} }; this.classList = { add() {}, remove() {}, toggle() {} }; this.currentTime=0; this.paused=true; this.ended=false; }
  addEventListener(event, fn) { (this.handlers[event] ||= []).push(fn); }
  async fire(event) { for (const fn of this.handlers[event] || []) await fn({ target: this, key: 'Enter' }); }
  setAttribute(key, value) { this.attrs[key] = value; }
  replaceChildren(...children) { this.children = children; }
  appendChild(child) { this.children.push(child); }
  querySelector() { return new Element(); }
  blur() {}
  pause() { this.paused=true; }
  async play() { this.paused=false; }
  load() { this.currentTime=0; this.ended=false; }
  removeAttribute(key) { delete this.attrs[key]; }
}
const ids = [...readFileSync('dist/index.html','utf8').matchAll(/id="([^"]+)"/g)].map(match => match[1]);
const elements = Object.fromEntries(ids.map(id => [id,new Element(id)]));
elements['tempo-range'].min=30; elements['tempo-range'].max=240; elements.volume.min=0; elements.volume.max=100;
class AudioContext {
  constructor() { audio=this; this.currentTime=0; this.state='running'; }
  createGain() { return { gain:{setValueAtTime(){},exponentialRampToValueAtTime(){},setTargetAtTime(){}},connect(){},disconnect(){} }; }
  createBuffer(channels,length,sampleRate) { const channel=new Float32Array(length); return {sampleRate,getChannelData:()=>channel}; }
  createBufferSource() { return {connect(){},disconnect(){},start(time){this.startTime=time;sounds.push(this);},stop(){this.cancelled=true;}}; }
  addEventListener() {}
  async resume() { this.state='running'; }
  async suspend() { this.state='suspended'; }
}
const document = { getElementById:id=>elements[id], createElement:()=>new Element(), querySelectorAll:()=>[],addEventListener(){},visibilityState:'visible',body:new Element() };
let latestBlob, revoked=0;
const stored=new Map(),storage={get length(){return stored.size;},key:i=>[...stored.keys()][i],getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value)};
const historyTotal=()=>Object.entries(require('./dist/history.js').createRecorder(storage,'reader').totals()).reduce((sum,[day,ms])=>sum+ms,0);
const sandbox = { Blob,URL:{createObjectURL(blob){latestBlob=blob;return 'blob:test';},revokeObjectURL(){revoked++;}}, document,window:{AudioContext,TempoRhythm:require('./dist/rhythm.js'),TempoSound:require('./dist/sound.js'),TempoHistory:require('./dist/history.js'),TempoTrack:require('./dist/track.js'),addEventListener(){}},navigator:{},localStorage:storage,performance:{now:()=>now},setInterval:fn=>{ticks.push(fn);return fn;},clearInterval:fn=>ticks=ticks.filter(tick=>tick!==fn),requestAnimationFrame:()=>1,cancelAnimationFrame(){},setTimeout:()=>1,clearTimeout(){} };
vm.runInNewContext(readFileSync('dist/app.js','utf8'),sandbox);
(async () => {
  assert.equal(elements.bpm.value,80);
  elements.bpm.value='300'; await elements.bpm.fire('blur'); assert.equal(elements.bpm.value,240,'tempo upper clamp');
  elements.bpm.value='-5'; await elements.bpm.fire('blur'); assert.equal(elements.bpm.value,30,'tempo lower clamp');
  elements.bpm.value='80'; await elements.bpm.fire('change');
  await elements.play.fire('click');
  assert.equal(sounds.length,1); assert.equal(sounds[0].startTime,.05);
  const pcm=require('./dist/sound.js').click('wood',true,false);
  assert.equal(sounds[0].buffer.sampleRate,16000);
  assert.deepEqual(Array.from(sounds[0].buffer.getChannelData(0)),Array.from(pcm,x=>x/32768),'live source uses canonical PCM exactly');
  now=750; audio.currentTime=.75; ticks.forEach(fn=>fn());
  assert.equal(sounds.length,2); assert.equal(sounds[1].startTime,.8,'80 BPM means .75 seconds per beat');
  await elements.play.fire('click'); assert(sounds.every(sound=>sound.cancelled),'pause cancels scheduled sound');
  const frozen=elements.elapsed.textContent; now+=10000; await elements.duration.fire('change'); assert.equal(elements.elapsed.textContent,frozen,'paused practice time stays frozen');
  await elements['reset-session'].fire('click'); assert.equal(elements.elapsed.textContent,'00:00');
  elements.duration.value='5'; await elements.duration.fire('change'); await elements.play.fire('click');
  now+=300000; audio.currentTime+=300; ticks.slice().forEach(fn=>fn());
  assert.equal(elements['play-status'].textContent,'目标完成'); assert.equal(elements.elapsed.textContent,'05:00'); assert.equal(ticks.length,0,'target clears scheduler');
  await elements.play.fire('click'); assert.equal(elements.elapsed.textContent,'00:00','completed session restarts at zero');
  await elements.play.fire('click');
  await elements['reset-session'].fire('click');
  await elements['background-audio'].fire('click');
  await elements.play.fire('click');
  const media=elements['background-player'];
  assert.equal(media.paused,false);assert.equal(ticks.length,0,'background playback has no scheduler');
  assert.equal(latestBlob.size,44+300*16000*2,'full five-minute audio file');
  assert.equal(elements.bpm.disabled,true,'lock track settings while playing');
  media.currentTime=75; await elements.play.fire('click'); assert.equal(elements.elapsed.textContent,'01:15');
  assert.equal(elements.bpm.disabled,false);
  await elements.play.fire('click');assert.equal(media.currentTime,75,'resume same media position');
  media.currentTime=90;media.paused=true;await media.fire('pause');assert.equal(elements.elapsed.textContent,'01:30','native pause sync');
  elements.bpm.value='100';await elements.bpm.fire('change');await elements.play.fire('click');
  assert.equal(latestBlob.size,44+210*16000*2,'changed track contains remaining time only');
  media.currentTime=210;media.ended=true;media.paused=true;await media.fire('ended');
  assert.equal(elements.elapsed.textContent,'05:00');assert.equal(elements['play-status'].textContent,'目标完成');
  await elements.play.fire('click');assert.equal(latestBlob.size,44+300*16000*2,'restart completed track');
  await elements.play.fire('click');await elements['reset-session'].fire('click');
  elements.duration.value='0';await elements.duration.fire('change');await elements.play.fire('click');assert.equal(media.loop,false,'continuous practice never loops');
  assert.equal(latestBlob.size,115200044,'complete 60-minute continuous audio at the same quality');
  const hourBlob=latestBlob;
  media.currentTime=601;now+=999999;await elements.play.fire('click');
  assert.equal(elements.elapsed.textContent,'10:01','free background time follows media, not wall clock');
  await elements.play.fire('click');assert.equal(latestBlob,hourBlob,'resume retains continuous file');
  assert.equal(media.currentTime,601,'resume retains position beyond former loop seam');
  media.currentTime=3600;media.ended=true;media.paused=true;await media.fire('ended');
  assert.equal(elements.elapsed.textContent,'60:00');assert.equal(elements.progress.style.width,'100%');
  assert.equal(elements['play-status'].textContent,'目标完成');assert.equal(elements.bpm.disabled,false);
  assert.equal(ticks.length,0,'native file end needs no JS scheduler');
  await elements.play.fire('click');assert.equal(media.currentTime,0);assert.notEqual(latestBlob,hourBlob,'completed hour starts a fresh track only on request');
  await elements.play.fire('click');await elements['background-audio'].fire('click');assert(revoked>=3,'replace and release Blob URLs');
  assert.equal(historyTotal(),4200750,'normal and background playback recorded once, pauses and wall-clock jumps excluded');
  const previous=historyTotal();
  await elements['reset-session'].fire('click');assert.equal(historyTotal(),previous,'reset keeps daily history');
  elements.sound.value='mechanical';await elements.sound.fire('change');await elements.play.fire('click');
  assert.deepEqual(Array.from(sounds.at(-1).buffer.getChannelData(0)),Array.from(require('./dist/sound.js').click('mechanical',true,false),x=>x/32768),'new mechanical sound is playable');
  audio.currentTime+=10;now+=10000;await elements['reset-session'].fire('click');
  audio.currentTime+=5;now+=5000;await elements.play.fire('click');
  assert.equal(historyTotal(),previous+15000,'reset during playback retains both elapsed portions without duplication');
  assert(elements['history-list'].children.length>0,'history daily rows rendered');
  console.log('PASS: background media without timer, finite file end, native pause, resume, settings lock, remaining-time rebuild, goal restart, 60-minute continuous playback and Blob cleanup.');
  console.log('PASS: BPM boundaries, 80 BPM audio scheduling, scheduled sound cancellation, pause/resume time, timer reset, goal auto-stop and restart.');
})().catch(error=>{console.error(error);process.exitCode=1;});
