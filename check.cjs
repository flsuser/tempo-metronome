const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
let now = 0, audio, ticks = [], sounds = [];
class Element {
  constructor(id) { this.id = id; this.value = ''; this.children = []; this.handlers = {}; this.dataset = {}; this.attrs = {}; this.style = { setProperty() {} }; this.classList = { add() {}, remove() {}, toggle() {} }; }
  addEventListener(event, fn) { (this.handlers[event] ||= []).push(fn); }
  async fire(event) { for (const fn of this.handlers[event] || []) await fn({ target: this, key: 'Enter' }); }
  setAttribute(key, value) { this.attrs[key] = value; }
  replaceChildren(...children) { this.children = children; }
  querySelector() { return new Element(); }
  blur() {}
}
const ids = [...readFileSync('dist/index.html','utf8').matchAll(/id="([^"]+)"/g)].map(match => match[1]);
const elements = Object.fromEntries(ids.map(id => [id,new Element(id)]));
elements['tempo-range'].min=30; elements['tempo-range'].max=240; elements.volume.min=0; elements.volume.max=100;
class AudioContext {
  constructor() { audio=this; this.currentTime=0; this.state='running'; }
  createGain() { return { gain:{setValueAtTime(){},exponentialRampToValueAtTime(){},setTargetAtTime(){}},connect(){},disconnect(){} }; }
  createOscillator() { const sound={frequency:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){},start(time){this.startTime=time; sounds.push(this);},stop(time){this.stopTime=time; if(time===undefined) this.cancelled=true;}}; return sound; }
  addEventListener() {}
  async resume() {}
}
const document = { getElementById:id=>elements[id], createElement:()=>new Element(), querySelectorAll:()=>[],addEventListener(){},visibilityState:'visible',body:new Element() };
const sandbox = { document,window:{AudioContext,addEventListener(){}},navigator:{},localStorage:{getItem:()=>null,setItem(){}},performance:{now:()=>now},setInterval:fn=>{ticks.push(fn);return fn;},clearInterval:fn=>ticks=ticks.filter(tick=>tick!==fn),requestAnimationFrame:()=>1,cancelAnimationFrame(){},setTimeout:()=>1,clearTimeout(){} };
vm.runInNewContext(readFileSync('dist/app.js','utf8'),sandbox);
(async () => {
  assert.equal(elements.bpm.value,80);
  elements.bpm.value='300'; await elements.bpm.fire('blur'); assert.equal(elements.bpm.value,240,'tempo upper clamp');
  elements.bpm.value='-5'; await elements.bpm.fire('blur'); assert.equal(elements.bpm.value,30,'tempo lower clamp');
  elements.bpm.value='80'; await elements.bpm.fire('change');
  await elements.play.fire('click');
  assert.equal(sounds.length,1); assert.equal(sounds[0].startTime,.05);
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
  console.log('PASS: BPM boundaries, 80 BPM audio scheduling, scheduled sound cancellation, pause/resume time, timer reset, goal auto-stop and restart.');
})().catch(error=>{console.error(error);process.exitCode=1;});
