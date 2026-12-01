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
assert.equal(continuous.buffer.byteLength,57600044,'60 minutes stays within previous maximum file size');
const longView=new DataView(continuous.buffer);
assert.equal(longView.getUint32(24,true),8000,'long-track sample rate in WAV header');
assert.equal(longView.getUint32(28,true),16000,'matching byte rate');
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
for(const sound of ['wood','click','soft'])assert(peak(createTrack({...base,sound},1),0)>1000);
assert.throws(()=>createTrack(base,3601),RangeError);
console.log('PASS: WAV headers/duration, 80 BPM spacing, accents, triplets, mute, three timbres, continuous 60-minute track, PCM onsets across former loop seam and near hour end, memory bounds.');
