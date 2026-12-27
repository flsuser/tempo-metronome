const assert=require('node:assert/strict');
const R=require('./dist/rhythm.js'),{createTrack}=require('./dist/track.js');
const base={bpm:60,meter:'4/4',accent:true,sound:'wood',volume:70};
const hits=(id,beats=1)=>{const s={...base,rhythm:id},p=R.pattern(s);return Array.from({length:beats*p.grid},(_,i)=>i).filter(i=>R.eventAt(i,s).hit).map(i=>i/p.grid);};
assert.deepEqual(hits('dotted'),[0,.75]);assert.deepEqual(hits('reverse-dotted'),[0,.25]);
assert.deepEqual(hits('syncopation'),[0,.25,.75]);assert.deepEqual(hits('offbeat'),[.5]);
assert.deepEqual(hits('rest-sixteenth'),[.25,.5,.75]);assert.deepEqual(hits('half',6),[0,2,4]);assert.deepEqual(hits('whole',8),[0,4]);
assert.deepEqual(R.defaultGroups('6/8'),[3,3]);assert.deepEqual(R.defaultGroups('7/8'),[2,2,3]);assert.deepEqual(R.defaultGroups('12/8'),[3,3,3,3]);
assert.deepEqual(R.groups('2+3+2','7/8'),[2,3,2]);assert.equal(R.groups('2+2','7/8'),null);assert.equal(R.groups('0+7','7/8'),null);
assert.deepEqual(R.meterParts('16/16'),[16,16]);assert.throws(()=>R.meterParts('17/4'));assert.throws(()=>R.meterParts('4/3'));
assert.equal(R.cycleBeats({...base,meter:'3/4',rhythm:'whole'}),12,'long-note phase survives odd meters');
const {startDelay}=require('./dist/sound.js');
const peak=(track,t)=>{t+=startDelay;const v=new DataView(track.buffer);let max=0;for(let i=Math.round(t*16000);i<Math.min(Math.round((t+.015)*16000),(track.buffer.byteLength-44)/2);i++)max=Math.max(max,Math.abs(v.getInt16(44+i*2,true)));return max;};
for(const rhythm of R.patterns){const s={...base,rhythm:rhythm.id};const wav=createTrack(s,4);for(let i=0;i<4*rhythm.grid;i++){const event=R.eventAt(i,s);assert.equal(peak(wav,i/rhythm.grid)>100,event.hit,`${rhythm.id} slot ${i} audio matches scheduler`);}}
const grouped={...base,meter:'7/8',rhythm:'quarter',groups:[2,3,2]};const track=createTrack(grouped,7);
for(let i=0;i<7;i++)assert.equal(R.eventAt(i,grouped).accent,[0,2,5].includes(i));
assert(peak(track,2)>peak(track,1)*1.3);assert(peak(track,5)>peak(track,4)*1.3);
for(const meter of [...R.meters,'16/16','13/8'])for(const pattern of R.patterns){const s={...base,meter,rhythm:pattern.id};assert.equal(R.cycleBeats(s)%R.meterParts(meter)[0],0);assert.equal(R.cycleBeats(s)%pattern.span,0);}
console.log(`PASS: ${R.patterns.length} rhythm patterns, ${R.meters.length} presets + custom meters, rests, dotted/syncopated timing, long-note cycles, custom grouping, and generated audio matching live schedule.`);
