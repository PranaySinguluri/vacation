'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.slice(html.indexOf('var LA_DEC27_PLAN='), html.indexOf('function allLoaded()'));
const markedAt = '2026-12-27T12:00:00.000Z';
function body(o){const {id,...rest}=o;return rest;}
function stable(o){if(o===null||typeof o!=='object')return JSON.stringify(o);if(Array.isArray(o))return '['+o.map(stable).join(',')+']';return '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+stable(o[k])).join(',')+'}';}
function setup(places=[],opts={}){
  const db = new Map(places.map(p=>['places/'+p.id,body(p)]));
  const writes=[];
  const CLOUD={admin:true,person:'P',guest:false,state:'ready',user:{uid:'admin'},db:{},deleted:{}};
  Object.assign(CLOUD,opts.cloud||{});
  const marker='admin/la-dec27-plan-2026-v2',legacy='admin/la-dec27-plan-2026-v1';
  const snapshot=(key)=>({exists:()=>db.has(key),data:()=>db.get(key)});
  CLOUD.fs={
    doc:(db,...segments)=>segments.slice(-2).join('/'),
    runTransaction:async(dbArg,action)=>{
      const pending=[];
      const tx={get:async(key)=>snapshot(key),set:(key,value,options)=>pending.push([key,value,options])};
      const res=await action(tx);
      for(const [key,value,options] of pending){db.set(key,options&&options.merge?{...db.get(key),...value}:value);writes.push(key);}
      return res;
    }
  };
  const data={places,expenses:[{id:'expense'}],payments:[{id:'payment'}]};
  const ui={};
  let loaded=true;
  const f=Function('CLOUD','allLoaded','esc','data','ui','render','hasLL','body','stable',code+';return {plan:LA_DEC27_PLAN,build:buildDec27Updates,show:dec27AdminHTML,apply:applyDec27Plan,status:()=>dec27Result,applied:v=>dec27Applied=v,busy:v=>dec27Busy=v};');
  return {api:f(CLOUD,()=>loaded,String,data,ui,()=>{},p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng),body,stable),CLOUD,db,writes,marker,legacy,data,ui,setLoaded:v=>loaded=v};
}
const existing=[
  {id:'old-g',city:'la',name:'Griffith Observatory',order:1,date:'2026-12-26',note:'Keep existing note'},
  {id:'old-u',city:'la',name:'Urban Lights',order:2,completedAt:'2026-12-26T23:00:00Z'},
  {id:'old-h',city:'la',name:'Hollywood Sign and Walk of Fame',order:3,mapLink:'https://maps.google.com/?q=Hollywood',lat:34.1,lng:-118.3,booked:true,custom:'preserve'},
  {id:'old-b',city:'la',name:'Beverly Hills',order:4},
  {id:'old-s',city:'la',name:'Santa Monica Pier',order:5,note:'Group photo'},
  {id:'old-e',city:'la',name:'Malibu and El Matador Beach',order:6},
  {id:'old-d',city:'az',name:'Drive home to Phoenix',date:'2027-01-02',order:1,note:'Do not move this later trip'},
  {id:'hotel',city:'la',kind:'stay',name:'Existing hotel',order:7,booked:true},
  {id:'other',city:'la',name:'The Grove',order:8}
];
test('plans ten targets only; aliases, original metadata and completed state are preserved',()=>{
  const {api}=setup(existing); const before=JSON.stringify(existing); const updates=api.build(existing,{},markedAt);
  assert.equal(updates.length,10);
  assert.equal(new Set(updates.map(u=>u.id)).size,10);
  assert.equal(JSON.stringify(existing),before);
  assert.equal(updates.find(u=>u.id==='old-g').patch.completedAt,markedAt);
  assert.deepEqual(updates.find(u=>u.id==='old-u').patch,{});
  const burger=updates.find(u=>u.id==='la27-in-n-out').patch;
  assert.equal(burger.completedAt,markedAt);assert.equal(burger.date,'');assert.equal(burger.time,'');
  const h=updates.find(u=>u.id==='old-h').patch;
  assert.equal(h.time,'10:15');assert.equal(h.date,'2026-12-27');assert.equal(h.mapLink,undefined);assert.equal(h.booked,undefined);assert.equal(h.lat,undefined);
  assert.equal(updates.find(u=>u.id==='old-b').patch.time,'11:15');
  const s=updates.find(u=>u.id==='old-s').patch;assert.equal(s.time,'12:30');assert.ok(s.note.startsWith('Group photo'));
  const e=updates.find(u=>u.id==='old-e').patch;assert.equal(e.time,'15:15');assert.match(e.note,/4:53 PM/);assert.match(e.note,/before closing/);
  const d=updates.find(u=>u.id==='la27-drive-phoenix').patch;
  assert.equal(d.city,'la');assert.equal(d.time,'17:00');assert.match(d.note,/Dec 28, 1–2 AM MST/);
  assert.ok(!updates.some(u=>['old-d','hotel','other'].includes(u.id)));
  assert.ok(updates.every(u=>!u.patch.note||u.patch.note.length<=140));
  const start=updates.find(u=>u.id==='la27-depart-hotel').patch;assert.equal(start.time,'09:00');assert.equal(start.lat,null);assert.equal(start.lng,null);
  const sign=updates.find(u=>u.id==='la27-hollywood-sign').patch;assert.equal(sign.time,'09:30');assert.match(sign.q,/Lake Hollywood Park/);assert.equal(sign.lat,34.126324);
  assert.match(s.note,/Depart for Malibu 2 PM/);assert.ok(!s.note.includes('Lunch'));
});
test('empty baseline creates all ten uniquely ordered records with no invented visit times',()=>{
  const {api}=setup();const updates=api.build([],{},markedAt);const records=updates.map(u=>u.patch);
  assert.equal(records.filter(p=>p.completedAt).length,3);
  assert.equal(records.filter(p=>p.date==='2026-12-27').length,7);
  assert.equal(new Set(records.map(p=>p.order)).size,10);
  assert.ok(records.filter(p=>p.completedAt).every(p=>p.time===''));
});
test('duplicate aliases, deleted records, hotel match and incompatible drive fail safely',()=>{
  const {api}=setup(existing);
  assert.throws(()=>api.build([...existing,{id:'duplicate',city:'la',name:'Urban Light'}],{},markedAt),/Multiple matching/);
  assert.throws(()=>api.build(existing,{'old-g':true},markedAt),/Previously deleted/);
  assert.throws(()=>api.build([{id:'s-griffith-observatory',city:'la',name:'Griffith Observatory',kind:'stay'}],{},markedAt),/Unexpected match/);
  assert.throws(()=>api.build([{id:'la27-drive-phoenix',city:'la',name:'Drive to Phoenix',date:'2026-12-28'}],{},markedAt),/different date/);
  assert.throws(()=>api.build([{id:'old-e',city:'la',name:'El Matador Beach',note:'x'.repeat(140)}],{},markedAt),/note too long/);
});
test('existing same-day Phoenix drive in Arizona reused without duplicate',()=>{
  const {api}=setup([{id:'old-drive',city:'az',name:'Drive back to Phoenix',date:'2026-12-27',order:2}]);
  const updates=api.build([{id:'old-drive',city:'az',name:'Drive back to Phoenix',date:'2026-12-27',order:2}],{},markedAt);
  assert.equal(updates.find(u=>u.id==='old-drive').patch.city,'la');
  assert.ok(!updates.some(u=>u.id==='la27-drive-phoenix'));
});
test('only the ready admin on the LA tab gets the action',()=>{
  const {api,CLOUD,setLoaded}=setup();
  assert.match(api.show('la'),/Apply update/);
  for(const city of ['lv','az','sd','profile','costs','chat'])assert.equal(api.show(city),'');
  setLoaded(false);assert.match(api.show('la'),/disabled/);setLoaded(true);
  api.busy(true);assert.match(api.show('la'),/Applying/);api.busy(false);
  CLOUD.admin=false;assert.equal(api.show('la'),'');CLOUD.admin=true;
  CLOUD.person='D';assert.equal(api.show('la'),'');CLOUD.person='P';
  CLOUD.guest=true;assert.equal(api.show('la'),'');CLOUD.guest=false;
  api.applied(true);assert.equal(api.show('la'),'');
  assert.ok(html.includes('h += dec27AdminHTML(c.id);'));
  assert.ok(html.includes("if(a==='apply-dec27-plan'){applyDec27Plan();return;}"));
  assert.ok(html.includes('dec27Applied=snap.exists()'));
});
test('transaction merges targets, writes only place/log/marker, never touches expense or unrelated data, and is idempotent',async()=>{
  const {api,db,writes,marker,legacy,data,ui}=setup(existing);
  await api.apply();
  assert.ok(db.has(marker));assert.equal(db.get(legacy).supersededBy,'v2');assert.match(ui.msg,/Shared trip synced/);
  assert.ok(db.get('places/old-g').completedAt);
  assert.equal(db.get('places/old-g').date,'2026-12-26');
  assert.equal(db.get('places/old-u').completedAt,'2026-12-26T23:00:00Z');
  assert.equal(db.get('places/old-h').booked,true);assert.equal(db.get('places/old-h').custom,'preserve');
  assert.equal(db.get('places/old-d').date,'2027-01-02');assert.equal(db.get('places/hotel').booked,true);
  assert.equal(db.get('places/other').name,'The Grove');
  assert.deepEqual(data.expenses,[{id:'expense'}]);assert.deepEqual(data.payments,[{id:'payment'}]);
  assert.ok(writes.every(k=>k===marker||k===legacy||k.startsWith('places/')||k.startsWith('log/')));
  assert.equal(db.get('log/la27-plan-v2-old-g').act,'completed');
  assert.ok(!writes.includes('places/old-u'));
  const counts=writes.length;
  api.applied(false);await api.apply();assert.equal(writes.length,counts);assert.match(ui.msg,/Already applied/);
});
test('concurrent changes and deletion abort with zero writes',async()=>{
  const a=setup(existing);a.db.set('places/old-g',{...a.db.get('places/old-g'),note:'edited concurrently'});
  await a.api.apply();assert.equal(a.writes.length,0);assert.match(a.api.status(),/Itinerary changed/);
  const b=setup(existing);b.db.set('deleted/old-g',{});await b.api.apply();assert.equal(b.writes.length,0);
});
test('non-admin, guest, busy and not-loaded calls do not transact',async()=>{
  for(const cloud of [{admin:false},{person:'D'},{guest:true},{state:'loading'}]){const x=setup(existing,{cloud});await x.api.apply();assert.equal(x.writes.length,0);}
  const x=setup(existing);x.setLoaded(false);await x.api.apply();assert.equal(x.writes.length,0);
  x.setLoaded(true);x.api.busy(true);await x.api.apply();assert.equal(x.writes.length,0);
});

test('v1 already applied: revised schedule preserves completion, skips any finished planned stop, and removes only old managed lunch note',async()=>{
  const previous=[
    ...existing.map(p=>p.id==='old-h'?{...p,completedAt:'2026-12-27T10:00:00Z',date:'2026-12-27',time:'10:00'}:p.id==='old-s'?{...p,date:'2026-12-27',time:'12:00',note:'Group photo · Lunch around 1:30 PM PT.'}:p),
    {id:'la27-drive-phoenix',city:'la',name:'Drive to Phoenix',date:'2026-12-27',time:'17:00'}
  ];
  const {api,db,writes,legacy,marker}=setup(previous);db.set(legacy,{at:'2026-12-27T09:00:00Z',by:'P'});
  await api.apply();assert.ok(db.has(marker));
  assert.ok(!writes.includes(legacy));
  assert.ok(!writes.includes('places/old-g'));assert.ok(!writes.includes('places/old-u'));assert.ok(!db.has('places/la27-in-n-out'));
  assert.ok(!writes.includes('places/old-h'));assert.equal(db.get('places/old-h').time,'10:00');
  assert.equal(db.get('places/old-s').time,'12:30');assert.equal(db.get('places/old-s').note,'Group photo · Depart for Malibu 2 PM PT.');
  assert.equal(db.get('places/la27-depart-hotel').time,'09:00');assert.equal(db.get('places/la27-hollywood-sign').time,'09:30');
  assert.equal(db.get('places/old-e').time,'15:15');assert.equal(db.get('places/old-d').date,'2027-01-02');
});
test('v1 already applied: missing old target fails without recreating it or writing any other records',async()=>{
  const {api,db,writes,legacy,marker}=setup(existing);
  db.set(legacy,{at:'2026-12-27T09:00:00Z'});await api.apply();
  assert.equal(writes.length,0);assert.ok(!db.has(marker));assert.match(api.status(),/Previously scheduled stop is missing/);
});
test('use the selected public Hollywood Sign viewpoint even if a previous generic sign stop had an obsolete map link',()=>{
  const {api}=setup([{id:'old-sign',city:'la',name:'Hollywood Sign',lat:34.13,lng:-118.31,mapLink:'https://maps.google.com/?q=Hollywood+Sign'}]);
  const u=api.build([{id:'old-sign',city:'la',name:'Hollywood Sign',lat:34.13,lng:-118.31,mapLink:'https://maps.google.com/?q=Hollywood+Sign'}],{},markedAt).find(x=>x.id==='old-sign');
  assert.equal(u.patch.lat,34.126324);assert.match(u.patch.q,/Lake Hollywood Park/);assert.equal(u.patch.mapLink,'');
});
