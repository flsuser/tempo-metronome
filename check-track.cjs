const assert=require('node:assert/strict');
const {createTrack}=require('./dist/track.js');
const base={bpm:80,meter:'4/4',subdivision:1,accent:true,sound:'wood',volume:70};
const finite=createTrack(base,5);
const view=new DataView(finite.buffer);
assert.equal(Buffer.from(finite.buffer).toString('ascii',0,4),'RIFF');
assert.equal(view.getUint32(40,true),5*16000*2);
assert.equal(finite.loop,false); assert.equal(finite.seconds,5);
const peak=(track,time)=>{const v=new DataView(track.buffer);let max=0;for(let i=Math.round(time*track.sampleRate);i<Math.min(Math.round((time+.04)*track.sampleRate),(track.buffer.byteLength-44)/2);i++)max=Math.max(max,Math.abs(v.getInt16(44+i*2,true)));return max;};
assert(peak(finite,0)>peak(finite,.75)*1.3,'first beat accent');
assert(peak(finite,.75)>1000,'next beat at 750 ms');
assert.equal(peak(finite,.4),0,'silence between beats');
const triplet=createTrack({...base,subdivision:3},2);
assert(peak(triplet,.25)>500,'triplet at 250 ms');
assert(peak(triplet,.5)>500,'triplet at 500 ms');
const noAccent=createTrack({...base,accent:false},2);
assert.equal(peak(noAccent,0),peak(noAccent,.75));
const muted=createTrack({...base,volume:0},1);assert.equal(peak(muted,0),0);
const continuous=createTrack({...base,bpm:137,meter:'7/8'});
assert.equal(continuous.loop,false);assert.equal(continuous.seconds,3600);
assert.equal(continuous.buffer.byteLength,115200044,'60-minute continuous PCM at fixed quality');
const longView=new DataView(continuous.buffer);
assert.equal(longView.getUint32(24,true),16000,'long-track sample rate equals short tracks');
assert.equal(longView.getUint32(28,true),32000,'matching byte rate');
// The old whole-bar loop restarted at beat 1372 (~10:00.876).
// Check actual PCM onsets across that seam and near the end of the hour.
for (const beat of [1371,1372,1373,8218,8219]) {
  const expected=Math.round(beat*60/137*continuous.sampleRate);
  assert.equal(longView.getInt16(44+(expected-1)*2,true),0,'silence immediately before scheduled onset');
  let first=expected;
  while(first<expected+16 && longView.getInt16(44+first*2,true)===0) first++;
  assert(first-expected<=2,'PCM onset within two samples of absolute beat clock');
  assert(peak(continuous,beat*60/137)>1000,'beat exists across former restart boundary');
}
const longest=createTrack({...base,bpm:240,subdivision:4},1800);assert.equal(longest.seconds,1800);assert.equal(longest.buffer.byteLength,57600044);
for(const sound of ['wood','click','soft','mechanical'])assert(peak(createTrack({...base,sound},1),0)>1000);
const S=require('./dist/sound.js'),R=require('./dist/rhythm.js');
for(const sound of S.names)for(const volume of [0,35,70,100]) {
  const settings={...base,bpm:240,rhythm:'sextuplet',sound,volume};
  const track=createTrack(settings,1),v=new DataView(track.buffer),expected=new Float64Array(16000);
  const pattern=R.pattern(settings);
  for(let step=0;step*.25/pattern.grid<1;step++) {
    const event=R.eventAt(step,settings);if(!event.hit)continue;
    const pcm=S.click(sound,event.accent,event.subdivision),offset=Math.round(step*.25/pattern.grid*16000);
    for(let i=0;i<pcm.length&&offset+i<expected.length;i++)expected[offset+i]+=pcm[i]*volume/100;
  }
  for(let i=0;i<expected.length;i++)assert(Math.abs(v.getInt16(44+i*2,true)-expected[i])<=2,`${sound}/${volume}: same mixed waveform as live sources`);
}
assert.notDeepEqual(S.click('mechanical'),S.click('wood'),'mechanical timbre is distinct');
assert.throws(()=>createTrack(base,3601),RangeError);
console.log('PASS: four shared timbres, waveform parity at four volumes with overlapping tails, fixed sample rate, accents, rhythms, continuous 60-minute audio and seam timing.');
