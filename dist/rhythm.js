(function(root){
  'use strict';
  const patterns=[
    {id:'quarter',name:'四分音符',grid:1,span:1,hits:[0],notes:['q'],hint:'每拍 1 次'},
    {id:'half',name:'二分音符',grid:1,span:2,hits:[0],notes:['h'],hint:'每 2 拍 1 次'},
    {id:'whole',name:'全音符',grid:1,span:4,hits:[0],notes:['w'],hint:'每 4 拍 1 次'},
    {id:'eighth',name:'八分音符',grid:2,span:1,hits:[0,1],notes:['e','e'],hint:'每拍 2 次'},
    {id:'triplet',name:'三连音',grid:3,span:1,hits:[0,1,2],notes:['e','e','e'],tuplet:3,hint:'每拍均分 3 次'},
    {id:'sixteenth',name:'十六分音符',grid:4,span:1,hits:[0,1,2,3],notes:['s','s','s','s'],hint:'每拍 4 次'},
    {id:'quintuplet',name:'五连音',grid:5,span:1,hits:[0,1,2,3,4],notes:['e','e','e','e','e'],tuplet:5,hint:'每拍均分 5 次'},
    {id:'sextuplet',name:'六连音',grid:6,span:1,hits:[0,1,2,3,4,5],notes:['s','s','s','s','s','s'],tuplet:6,hint:'每拍均分 6 次'},
    {id:'dotted',name:'前附点',grid:4,span:1,hits:[0,3],notes:['e.','s'],hint:'长—短 · 3:1'},
    {id:'reverse-dotted',name:'后附点',grid:4,span:1,hits:[0,1],notes:['s','e.'],hint:'短—长 · 1:3'},
    {id:'swing',name:'摇摆节奏',grid:3,span:1,hits:[0,2],notes:['q','e'],tuplet:3,hint:'长—短 · 2:1'},
    {id:'syncopation',name:'切分节奏',grid:4,span:1,hits:[0,1,3],notes:['s','e','s'],hint:'短—长—短'},
    {id:'front-eighth',name:'前八后十六',grid:4,span:1,hits:[0,2,3],notes:['e','s','s'],hint:'长—短—短'},
    {id:'back-eighth',name:'前十六后八',grid:4,span:1,hits:[0,1,2],notes:['s','s','e'],hint:'短—短—长'},
    {id:'offbeat',name:'反拍练习',grid:2,span:1,hits:[1],notes:['r','e'],hint:'休止半拍，再发声'},
    {id:'rest-sixteenth',name:'十六分休止',grid:4,span:1,hits:[1,2,3],notes:['rs','s','s','s'],hint:'休止 1/4 拍，再连奏'}
  ];
  const meters=['2/2','3/2','4/2','1/4','2/4','3/4','4/4','5/4','6/4','7/4','3/8','4/8','5/8','6/8','7/8','9/8','10/8','11/8','12/8','3/16','6/16','9/16','12/16'];
  const meterParts=meter=>{const match=/^(\d{1,2})\/(2|4|8|16)$/.exec(String(meter));if(!match||+match[1]<1||+match[1]>16)throw new RangeError('Invalid meter');return [+match[1],+match[2]];};
  const pattern=settings=>patterns.find(p=>p.id===settings.rhythm)||patterns.find(p=>p.id===({1:'quarter',2:'eighth',3:'triplet',4:'sixteenth'}[settings.subdivision]))||patterns[0];
  const defaultGroups=meter=>{const [n,d]=meterParts(meter);if(d>=8&&n>=6&&n%3===0)return Array(n/3).fill(3);if(n===5)return [3,2];if(n===7)return [2,2,3];if(n===10)return [3,3,2,2];if(n===11)return [3,3,3,2];return [n];};
  const groups=(value,meter)=>{const [n]=meterParts(meter);const list=Array.isArray(value)?value:typeof value==='string'&&/^\s*\d+(\s*\+\s*\d+)*\s*$/.test(value)?value.split('+').map(Number):[];return list.length&&list.every(x=>Number.isInteger(x)&&x>0)&&list.reduce((a,b)=>a+b,0)===n?list:null;};
  const gcd=(a,b)=>b?gcd(b,a%b):a;
  const cycleBeats=settings=>{const n=meterParts(settings.meter)[0],span=pattern(settings).span;return n*span/gcd(n,span);};
  function eventAt(step,settings){const p=pattern(settings),n=meterParts(settings.meter)[0];const beat=Math.floor(step/p.grid)%n,isBeat=step%p.grid===0;const subdivisions=groups(settings.groups,settings.meter)||defaultGroups(settings.meter);let sum=0;const boundaries=subdivisions.map(size=>{const start=sum;sum+=size;return start;});return {beat,isBeat,hit:p.hits.includes(step%(p.grid*p.span)),accent:!!settings.accent&&isBeat&&boundaries.includes(beat),subdivision:!isBeat};}
  const api={patterns,meters,meterParts,pattern,defaultGroups,groups,cycleBeats,eventAt};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TempoRhythm=api;
})(typeof window!=='undefined'?window:globalThis);
