const assert=require('node:assert/strict');
const {createTrack,createBlob}=require('./dist/track.js');
const S=require('./dist/sound.js'),R=require('./dist/rhythm.js');
const lead=Math.round(S.startDelay*S.sampleRate);
const base={bpm:80,meter:'4/4',subdivision:1,accent:true,sound:'wood',volume:70};
const finite=createTrack(base,5);
const view=new DataView(finite.buffer);
assert.equal(Buffer.from(finite.buffer).toString('ascii',0,4),'RIFF');
assert.equal(view.getUint16(22,true),1,'mono WAV matches normal channel layout');
assert.equal(view.getUint32(40,true),5*16000*2);
assert.equal(finite.loop,false); assert.equal(finite.seconds,5);
assert(lead>0 && new Int16Array(finite.buffer,44,lead).every(x=>x===0),'lead-in protects the first beat from a media startup fade');
const peak=(track,time)=>{time+=S.startDelay;const v=new DataView(track.buffer);let max=0;for(let i=Math.round(time*track.sampleRate);i<Math.min(Math.round((time+.04)*track.sampleRate),(track.buffer.byteLength-44)/2);i++)max=Math.max(max,Math.abs(v.getInt16(44+i*2,true)));return max;};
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
  const expected=lead+Math.round(beat*60/137*continuous.sampleRate);
  assert.equal(longView.getInt16(44+(expected-1)*2,true),0,'silence immediately before scheduled onset');
  let first=expected;
  while(first<expected+16 && longView.getInt16(44+first*2,true)===0) first++;
  assert(first-expected<=2,'PCM onset within two samples of absolute beat clock');
  assert(peak(continuous,beat*60/137)>1000,'beat exists across former restart boundary');
}
const longest=createTrack({...base,bpm:240,subdivision:4},1800);assert.equal(longest.seconds,1800);assert.equal(longest.buffer.byteLength,57600044);
for(const sound of ['wood','click','soft','mechanical'])assert(peak(createTrack({...base,sound},1),0)>1000);
for(const rate of [16000,22050,44100,48000,96000])for(const sound of S.names)for(const [heavy,sub] of [[true,false],[false,false],[false,true]]) {
  const pcm=S.click(sound,heavy,sub);
  const live=S.liveSamples(pcm,rate);
  const reference=pcm.reduce((sum,x)=>sum+(x/32768)**2,0)/S.sampleRate;
  const actual=live.reduce((sum,x)=>sum+x*x,0)/rate;
  assert(Math.abs(10*Math.log10(actual/reference))<.001,'resampling preserves per-click energy');
  assert(live.every(x=>Math.abs(x)<1),'no clipped peaks after conversion');
  assert.equal(live.length,Math.round(pcm.length*rate/S.sampleRate),'preserve click duration');
}
for(const sound of S.names)for(const volume of [0,35,70,100]) {
  const settings={...base,bpm:240,rhythm:'sextuplet',sound,volume};
  const track=createTrack(settings,1),v=new DataView(track.buffer),expected=new Float64Array(16000);
  const pattern=R.pattern(settings);
  for(let step=0;step*.25/pattern.grid<1;step++) {
    const event=R.eventAt(step,settings);if(!event.hit)continue;
    const pcm=S.click(sound,event.accent,event.subdivision),offset=lead+Math.round(step*.25/pattern.grid*16000);
    for(let i=0;i<pcm.length&&offset+i<expected.length;i++)expected[offset+i]+=pcm[i]*volume/100;
  }
  for(let i=0;i<expected.length;i++)assert(Math.abs(v.getInt16(44+i*2,true)-expected[i])<=2,`${sound}/${volume}: same mixed waveform as live sources`);
}
assert.notDeepEqual(S.click('mechanical'),S.click('wood'),'mechanical timbre is distinct');
assert.throws(()=>createTrack(base,3601),RangeError);
console.log('PASS: four shared timbres, waveform parity at four volumes with overlapping tails, fixed sample rate, accents, rhythms, continuous 60-minute audio and seam timing.');

(async()=>{
  for (const sound of S.names) {
    const settings={...base,bpm:233,sound,rhythm:'sextuplet',meter:'7/8'};
    const reference=new Int16Array(createTrack({...settings,volume:100},1).buffer,44);
    const energy=samples=>samples.reduce((sum,x)=>sum+x*x,0);
    const referenceEnergy=energy(reference);
    for (const volume of [0,1,10,35,42,70,99,100]) {
      const test={...settings,volume,compensation:6};
      const rendered=new Int16Array(createTrack(test,1).buffer,44);
      const liveEnergy=referenceEnergy*S.gain(volume)**2;
      if(!volume) assert.equal(energy(rendered),0,'mute remains silent');
      else assert(Math.abs(10*Math.log10(energy(rendered)/liveEnergy))<.02,'live and WAV RMS agree to 0.02 dB');
    }
    // Even the loudest possible overlapping tails must fit without a mode-specific limiter.
    const spacing=Math.floor(S.sampleRate*60/240/6);
    const voices=[S.click(sound),S.click(sound,true),S.click(sound,false,true)];
    let bound=0;
    for (let i=0;i<voices[0].length;i+=spacing) {
      bound+=Math.max(...voices.flatMap(v=>Array.from(v.subarray(i,i+spacing),Math.abs)));
    }
    assert(bound<32000,'headroom at maximum volume for '+sound);
    const actual=createBlob(settings,61.25);
    assert.equal(actual.type,'audio/wav');
    assert(Buffer.from(await actual.arrayBuffer()).equals(Buffer.from(createTrack(settings,61.25).buffer)),
      'native WAV matches continuous PCM including notes spanning 30 and 60 seconds');
  }
  console.log('PASS: matched RMS within 0.02 dB, peak headroom, mute and continuous block boundaries for all four timbres.');
})().catch(error=>{console.error(error);process.exitCode=1;});
