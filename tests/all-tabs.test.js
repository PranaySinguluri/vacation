'use strict';
/* Deterministic tests: no real accounts, Firebase writes, or external API calls. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
assert.equal((html.match(/<\/html\s*>/gi)||[]).length,1,'exactly one HTML document');
assert.match(html,/<\/script>\s*<\/body>\s*<\/html>\s*$/i,'no raw source after document');
assert.equal((html.match(/<\/script\s*>/gi)||[]).length,3,'no orphan script closing tags');
const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
assert.equal(scripts.length,3,'expected footer, Core, and application scripts');
const mod = {exports:{}};
vm.runInNewContext(scripts[1],{module:mod,TextEncoder,TextDecoder,Uint8Array,URL,Intl});
const Core = mod.exports;
const handlers = {};
const app = {innerHTML:'',addEventListener:(name,fn)=>{(handlers[name] ||= []).push(fn);},contains:()=>true};
const storageData = new Map();
const storage = {getItem:k=>storageData.get(k)||null,setItem:(k,v)=>storageData.set(k,String(v)),removeItem:k=>storageData.delete(k)};
const document = {getElementById:id=>id==='app'?app:null,querySelector:()=>null,querySelectorAll:()=>[],activeElement:null};
const window = {confirm:()=>true};window.top=window.self=window;
const location = {protocol:'file:',origin:'file://',pathname:'/index.html',hash:''};
const noNetwork = ()=>new Promise(()=>{});
const src = scripts[2].replace(/\}\)\(\);\s*$/, 'return {act,render,cityTab,photosTab,costsTab,sharedExpensesTab,spendingForm,activityHTML,expenseAuditHTML,data,ui,CITIES,PEOPLE,CLOUD,person,validExpense,validPayment,cleanExpense,cleanPayment,merge,exportData,cleanLink,setMe:function(id){me=id;}};})();');
assert.notEqual(src,scripts[2],'test hook inserted');
const appContext = {document,window,localStorage:storage,sessionStorage:storage,location,navigator:{},fetch:noNetwork,Core,URL,Intl,TextEncoder,TextDecoder,Uint8Array,console,setTimeout:()=>0,clearTimeout:()=>{}};
const h = vm.runInNewContext(src,appContext);
let passed=0;
function test(name,fn){try{fn();passed++;}catch(err){err.message='['+name+'] '+err.message;throw err;}}
const ids=h.PEOPLE.map(p=>p.id);
const [a,b,c,d,p,r,t]=ids;
test('all 7 traveler identities are unique',()=>assert.equal(new Set(ids).size,7));
for(let n=1;n<=7;n++){
  for(const amount of [0,1,2,3,10,99,100,101,1000,1001,7000,999999]){
    test('equal split '+amount+' cents / '+n,()=>{
      const v=Object.values(Core.shares(amount,ids.slice(0,n)));
      assert.equal(v.reduce((x,y)=>x+y,0),amount);
      assert.ok(Math.max(...v)-Math.min(...v)<=1);
      assert.ok(v.every(Number.isSafeInteger));
    });
  }
}
for(const [name,amount,members] of [['negative',-1,[a]],['fractional',1.5,[a]],['empty',100,[]],['duplicate',100,[a,a]],['blank',100,['']]]){
  test('reject '+name+' split',()=>assert.throws(()=>Core.shares(amount,members)));
}
test('two-person expense balance',()=>{
  const bal=Core.balances({people:h.PEOPLE,expenses:[{amount:1001,paidBy:p,split:[p,r]}],payments:[]});
  assert.equal(bal[p],500);assert.equal(bal[r],-500);
});
test('payer not in split',()=>{
  const bal=Core.balances({people:h.PEOPLE,expenses:[{amount:1000,paidBy:p,split:[a,r]}],payments:[]});
  assert.equal(bal[p],1000);assert.equal(bal[a],-500);assert.equal(bal[r],-500);
});
test('partial payment updates balances',()=>{
  const bal=Core.balances({people:h.PEOPLE,expenses:[{amount:1000,paidBy:p,split:[p,r]}],payments:[{amount:200,from:r,to:p}]});
  assert.equal(bal[p],300);assert.equal(bal[r],-300);
});
test('settlement amounts conserve balances',()=>{
  const bal=Core.balances({people:h.PEOPLE,expenses:[{amount:1001,paidBy:p,split:ids}],payments:[]});
  assert.equal(Core.settle(bal).reduce((sum,x)=>sum+x.amount,0),1001-Core.shares(1001,ids)[p]);
});
for(const c of h.CITIES){
  test(c.id+' city renders itinerary',()=>{
    h.ui.tab=c.id;h.render();assert.match(app.innerHTML,/Add stop/);assert.ok(app.innerHTML.includes(c.name));
  });
  test(c.id+' city includes seeded stops',()=>{
    const out=h.cityTab(c);assert.match(out,/Bookings|stop/);assert.ok(out.length>300);
  });
  test(c.id+' city tab switch',()=>{
    h.act('tab',{id:c.id});assert.equal(h.ui.tab,c.id);assert.match(app.innerHTML,/Add stop/);
  });
}
test('photos signed-out message',()=>assert.match(h.photosTab(),/Sign in with Google/));
test('photos signed-in shared album',()=>{
  h.CLOUD.on=true;h.CLOUD.state='ready';h.CLOUD.user={displayName:'Test'};
  assert.match(h.photosTab(),/Open Trip Photos/);
  assert.match(h.photosTab(),/photos\.app\.goo\.gl/);
  h.CLOUD.on=false;h.CLOUD.state='off';h.CLOUD.user=null;
});
test('expenses empty state',()=>assert.match(h.costsTab(),/No shared expenses yet/));
test('expense form includes seven travelers',()=>assert.equal((h.spendingForm().match(/name="sp-split"/g)||[]).length,7));
test('expense form has all checkbox',()=>assert.match(h.spendingForm(),/All 7 travelers/));
test('valid expense with metadata',()=>assert.ok(h.validExpense({id:'x',desc:'',amount:100,paidBy:p,split:[p,r]})));
test('reject duplicate participant import',()=>assert.ok(!h.validExpense({id:'x',desc:'',amount:100,paidBy:p,split:[r,r]})));
test('reject negative expense import',()=>assert.ok(!h.validExpense({id:'x',desc:'',amount:-100,paidBy:p,split:[r]})));
test('reject same-person payment',()=>assert.ok(!h.validPayment({id:'x',amount:100,from:p,to:p})));
test('reject negative payment',()=>assert.ok(!h.validPayment({id:'x',amount:-100,from:p,to:r})));
test('expense import retains category, author and date',()=>{
  const e=h.cleanExpense({id:'x',desc:'',amount:100,paidBy:p,split:[r],date:'2026-12-24',category:'Gas',currency:'USD',by:p,at:'2026-11-19T12:00:00Z'});
  assert.equal(e.category,'Gas');assert.equal(e.by,p);assert.equal(e.date,'2026-12-24');assert.equal(e.currency,'USD');
});
test('payment import retains author',()=>{
  const x=h.cleanPayment({id:'x',amount:100,from:r,to:p,date:'2026-12-24',by:r});
  assert.equal(x.by,r);
});
test('import rejects malformed trip',()=>assert.throws(()=>h.merge({v:3}),/bad code/));
test('merge preserves category and does not duplicate',()=>{
  const inc={v:3,places:[],expenses:[{id:'test-merge',desc:'',category:'Food',amount:500,paidBy:p,split:[p,r],date:'2026-12-24'}]};
  h.merge(inc);h.merge(inc);
  assert.equal(h.data.expenses.filter(e=>e.id==='test-merge').length,1);
  assert.equal(h.data.expenses.find(e=>e.id==='test-merge').category,'Food');
});
test('merge rejects invalid participant expense',()=>{
  h.merge({v:3,places:[],expenses:[{id:'bad-split',desc:'',amount:100,paidBy:p,split:[r,r]}]});
  assert.ok(!h.data.expenses.some(e=>e.id==='bad-split'));
});
test('merge respects deletion tombstones',()=>{
  h.merge({v:3,places:[],deleted:['test-merge'],expenses:[]});
  assert.ok(!h.data.expenses.some(e=>e.id==='test-merge'));
});
test('expense timeline includes actual record',()=>{
  h.data.expenses.push({id:'timeline',amount:700,paidBy:p,split:ids,date:'2026-12-24',category:'Food',desc:''});
  h.setMe(p);h.ui.tab='costs';
  assert.match(h.costsTab(),/December 2026/);
  assert.match(h.costsTab(),/Your share/);
});
for(const id of ids){
  test('personalized expense tab '+id,()=>{
    h.setMe(id);const page=h.costsTab();assert.match(page,/Expense history/);assert.ok(page.includes(h.person(id)+'’s expenses'));
  });
}
test('edit expense opens existing category and selected travelers',()=>{
  h.setMe(p);h.act('expense-edit',{id:'timeline'});
  assert.match(h.spendingForm(),/Save Changes/);
  assert.match(h.spendingForm(),/<option selected>Food<\/option>/);
});
test('delete expense removes record',()=>{
  h.act('expense-delete',{id:'timeline'});
  assert.ok(!h.data.expenses.some(e=>e.id==='timeline'));
});
test('settle up records valid payment and rejects duplicate or stale amount',()=>{
  const previousExpenses=h.data.expenses.slice(), previousPayments=h.data.payments.slice();
  try {
    h.data.expenses.splice(0,h.data.expenses.length,{id:'settle-fixture',amount:200,paidBy:p,split:[p,r],desc:'Test debt'});
    h.data.payments.splice(0,h.data.payments.length);
    h.setMe(r);
    h.act('expense-settle',{from:r,to:p,amount:'101'});
    assert.equal(h.data.payments.length,0);
    h.act('expense-settle',{from:r,to:p,amount:'100'});
    assert.equal(h.data.payments.length,1);
    assert.equal(h.data.payments.at(-1).amount,100);
    h.act('expense-settle',{from:r,to:p,amount:'100'});
    assert.equal(h.data.payments.length,1);
    assert.ok(Object.values(Core.balances({people:h.PEOPLE,expenses:h.data.expenses,payments:h.data.payments})).every(v=>v===0));
  } finally {
    h.data.expenses.splice(0,h.data.expenses.length,...previousExpenses);
    h.data.payments.splice(0,h.data.payments.length,...previousPayments);
    h.setMe(p);
  }
});
test('all-person expense ledger shows every paid-by name and no settlement UI',()=>{
  h.ui.tab='costs';h.setMe(p);
  h.act('expense-section',{id:'totals'});
  const card=h.sharedExpensesTab();
  assert.match(card,/Paid by traveler/);
  for(const name of h.PEOPLE.map(x=>x.name))assert.ok(card.includes(name),'missing '+name);
  assert.doesNotMatch(card,/Your balances|Settle up/);
  h.act('expense-section',{id:'expenses'});
});
test('photos tab navigation',()=>{h.CLOUD.on=false;h.act('tab',{id:'photos'});assert.match(app.innerHTML,/Photos/);});
test('shared Expenses tab is reachable for every traveler',()=>{h.act('tab',{id:'costs'});assert.equal(h.ui.tab,'costs');assert.match(app.innerHTML,/Trip expenses/);assert.ok(app.innerHTML.includes('data-id="costs"'));assert.match(app.innerHTML,/data-act="expense-add"/);});
test('light and dark CSS rules present',()=>{
  assert.match(html,/@media\(prefers-color-scheme:dark\)/);
  assert.match(html,/\.expense-sheet \.sp-people label/);
});
test('service worker present',()=>assert.ok(fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8').includes('activate')));

test('booking parser rejects impossible February 31',()=>assert.equal(Core.parseBooking('Check in Feb 31, 2026').checkIn,''));
test('booking parser rejects non-leap February 29',()=>assert.equal(Core.parseBooking('Feb 29, 2026').checkIn,''));
test('booking parser accepts leap February 29',()=>assert.equal(Core.parseBooking('Feb 29, 2028').checkIn,'2028-02-29'));
test('booking parser extracts valid confirmation',()=>assert.equal(Core.parseBooking('Confirmation: ABCD1234').conf,'ABCD1234'));
for(const [name,input,lat,lng] of [
  ['raw coordinates','36.1, -115.2',36.1,-115.2],
  ['integer Google Maps URL','https://maps.google.com/?q=36,-115',36,-115],
  ['decimal Google Maps URL','https://www.google.com/maps/@36.1,-115.2,13z',36.1,-115.2],
  ['Google Maps !3d !4d','https://www.google.com/maps/place/x/data=!3d36.1!4d-115.2',36.1,-115.2]
]){
  test(name,()=>{const v=Core.parseLatLng(input);assert.ok(v);assert.equal(v.lat,lat);assert.equal(v.lng,lng);});
}
test('reject out-of-range coordinates',()=>assert.equal(Core.parseLatLng('95, -115'),null));
test('stop completion and restoration',()=>{
  h.ui.tab='sd';const x=h.data.places.find(e=>e.city==='sd');
  assert.ok(x);h.act('complete-stop',{id:x.id});assert.ok(x.completedAt);
  h.act('restore-stop',{id:x.id});assert.ok(!x.completedAt);
});
test('stop booking toggle',()=>{
  h.ui.tab='sd';const x=h.data.places.find(e=>e.city==='sd');
  const prev=!!x.booked;h.act('toggle-booked',{id:x.id});assert.equal(!!x.booked,!prev);
  h.act('toggle-booked',{id:x.id});assert.equal(!!x.booked,prev);
});
test('add-stop opens and closes form',()=>{
  h.ui.tab='sd';h.ui.adding=false;h.act('add-stop',{});assert.equal(h.ui.adding,true);
  h.act('cancel-edit',{});assert.equal(h.ui.adding,false);
});
test('stop deletion and undo',()=>{
  h.ui.tab='sd';const x=h.data.places.find(e=>e.city==='sd');
  assert.ok(x);const count=h.data.places.length;
  h.act('delete-place',{id:x.id});assert.equal(h.data.places.length,count-1);
  h.act('undo-stop',{});assert.equal(h.data.places.length,count);
});
test('self-settlement action is rejected',()=>{
  const count=h.data.payments.length;h.act('expense-settle',{from:p,to:p,amount:'100'});
  assert.equal(h.data.payments.length,count);
});
test('activity log created on expense deletion',()=>{
  h.data.expenses.push({id:'activity-test',amount:100,paidBy:p,split:[p,r],date:'2026-12-24',category:'Food',desc:''});
  h.act('expense-delete',{id:'activity-test'});
  const entry=h.data.log.at(-1);
  assert.equal(entry.kind,'expense');assert.ok(entry.involved.includes(p));assert.ok(entry.involved.includes(r));
});


test('Haneela sees You owe Pranay for Pranay-paid shared expense',()=>{
  h.data.expenses=[{id:'direction-test',amount:24300,paidBy:p,split:ids,date:'2026-11-19',category:'Other',desc:''}];
  h.data.payments=[];
  h.setMe(c);
  const page=h.costsTab();
  assert.ok(page.includes('You owe Pranay'));
  assert.ok(!page.includes('Pranay you owe'));
});
test('Pranay sees Haneela owes you',()=>{
  h.setMe(p);const page=h.costsTab();
  assert.ok(page.includes('Haneela owes you'));
});
test('green creditor summary says You get back',()=>{
  h.setMe(p);const page=h.costsTab();
  assert.ok(page.includes('You get back <strong class="sw-green">'));
  assert.ok(!page.includes('You are owed'));
});
test('red debtor summary says You owe',()=>{
  h.setMe(c);const page=h.costsTab();
  assert.ok(page.includes('You owe <strong class="sw-red">'));
});
test('Arizona stop time uses Phoenix timezone',()=>{
  assert.ok(html.includes("p.city === 'az' ? 'America/Phoenix' : 'America/Los_Angeles'"));
});
test('footer reads published site timestamp with offline fallback',()=>{
  assert.ok(html.includes("r.headers.get('Last-Modified')"));
  assert.ok(html.includes("method:'HEAD'"));
  assert.ok(html.includes('Last known update'));
  assert.ok(!html.includes('api.github.com/repos/PranaySinguluri/vacation/commits'));
  assert.ok(!html.includes("new Date('2026-11-20T00:48:00Z')"));
});


test('each debtor only sees own personal balance settlement',()=>{
  h.data.expenses=[{id:'settlement-visibility',amount:24300,paidBy:p,split:ids,date:'2026-11-19',category:'Other',desc:''}];
  h.data.payments=[];
  for(const id of ids.filter(id=>id!==p)){
    h.setMe(id);
    const page=h.costsTab();
    const section=page.split('id="sw-balances"')[1].split('<button type="button" class="sw-add"')[0];
    assert.ok(section.includes('data-from="'+id+'"'));
    assert.equal((section.match(/data-act="expense-settle"/g)||[]).length,1);
    assert.ok(section.includes('data-to="'+p+'"'));
  }
});
test('creditor sees six personal balance settlements',()=>{
  h.setMe(p);
  const page=h.costsTab();
  const section=page.split('id="sw-balances"')[1].split('<button type="button" class="sw-add"')[0];
  assert.equal((section.match(/data-act="expense-settle"/g)||[]).length,6);
});

test('personal balances hide unrelated travelers',()=>{
  h.data.expenses=[{id:'personal-balances',amount:300,paidBy:p,split:[p,c],date:'2026-11-19',category:'Other',desc:''}];
  h.data.payments=[];
  h.setMe(c);
  const page=h.costsTab();
  const balances=page.split('id="sw-balances"')[1].split('<button type="button" class="sw-add"')[0];
  assert.ok(balances.includes('Your balances'));
  assert.ok(balances.includes('Pranay'));
  assert.ok(!balances.includes('Akshaya'));
  assert.ok(!balances.includes('Megha'));
  const settlements=balances;
  assert.equal((settlements.match(/data-act="expense-settle"/g)||[]).length,1);
  assert.ok(settlements.includes('data-from="'+c+'"'));
});
test('unrelated traveler sees no personal settlements',()=>{
  h.setMe(a);
  const page=h.costsTab();
  const balances=page.split('id="sw-balances"')[1].split('<button type="button" class="sw-add"')[0];
  assert.ok(balances.includes('You are settled up'));
  const settlements=balances;
  assert.ok(settlements.includes('You are settled up'));
  assert.ok(!settlements.includes('data-act="expense-settle"'));
});

test('expense deletion is visible in personal expense timeline',()=>{
  h.data.expenses.push({id:'timeline-deletion',amount:550,paidBy:p,split:[p,c],date:'2026-11-19',category:'Food',desc:'Dinner'});
  h.setMe(c);h.act('expense-delete',{id:'timeline-deletion'});
  const page=h.costsTab();
  const timeline=page.split('<h3>Expense history</h3>')[1].split('<div class="sw-details">')[0];
  assert.ok(timeline.includes('deleted an expense'));
  assert.ok(timeline.includes('Dinner'));
});
test('expense edit activity appears in timeline for involved traveler only',()=>{
  h.data.log.push({id:'test-edit-event',kind:'expense',who:p,act:'edited',text:'shared expense Gas $10.00',at:'2026-11-19T21:22:00Z',involved:[p,c]});
  h.setMe(c);
  const timeline=h.costsTab().split('<h3>Expense history</h3>')[1].split('<div class="sw-details">')[0];
  assert.ok(timeline.includes('Pranay edited an expense'));
  h.setMe(a);
  const other=h.costsTab().split('<h3>Expense history</h3>')[1].split('<div class="sw-details">')[0];
  assert.ok(!other.includes('Pranay edited an expense'));
});

test('addition activity names actor separately from payer',()=>{
  h.data.expenses=[{id:'attribution',amount:1000,paidBy:c,by:p,split:[p,c],date:'2026-11-19',category:'Food',desc:'Dinner'}];
  h.data.log.push({id:'added-activity',kind:'expense',who:p,act:'added',text:'shared expense Food $10.00',at:'2026-11-19T21:22:00Z',involved:[p,c]});
  h.setMe(c);
  const timeline=h.costsTab().split('<h3>Expense history</h3>')[1].split('<div class="sw-details">')[0];
  assert.ok(timeline.includes('Pranay added an expense'));
  assert.ok(timeline.includes('Added by Pranay'));
  assert.ok(timeline.includes('Haneela paid'));
});
test('settlement activity shows recording traveler',()=>{
  h.data.log.push({id:'settled-activity',kind:'expense',who:c,act:'settled',text:'Haneela paid Pranay $5.00',at:'2026-11-19T21:23:00Z',involved:[p,c]});
  h.setMe(p);
  const timeline=h.costsTab().split('<h3>Expense history</h3>')[1].split('<div class="sw-details">')[0];
  assert.ok(timeline.includes('Haneela recorded a settlement'));
});

test('swipe left opens next city and swipe right goes back',()=>{
  assert.ok(html.includes('var next = index + (dx < 0 ? 1 : -1);'));
  assert.ok(!html.includes('var next = index + (dx > 0 ? 1 : -1);'));
  const direction = (index,dx) => index + (dx < 0 ? 1 : -1);
  assert.equal(direction(0,-100),1);
  assert.equal(direction(1,100),0);
});
test('itinerary activity paginates 50 entries newest first without affecting expenses',()=>{
 const saved=h.data.log.slice(),oldTab=h.ui.tab;
 try{
  const places=Array.from({length:123},(_,i)=>({id:'place-'+i,kind:'place',who:ids[i%7],act:'edited',text:'Itinerary fixture '+String(i).padStart(3,'0'),at:new Date(Date.UTC(2026,11,1,0,i)).toISOString()}));
  const expenses=Array.from({length:60},(_,i)=>({id:'expense-'+i,kind:'expense',who:p,act:'added',text:'Expense fixture '+i,at:new Date(Date.UTC(2026,11,2,0,i)).toISOString()}));
  h.data.log.splice(0,h.data.log.length,...places.filter((_,i)=>i%2===0),...expenses,...places.filter((_,i)=>i%2===1));
  h.ui.tab='profile';h.act('toggle-log',{});
  const get=()=>h.activityHTML(),matches=s=>[...s.matchAll(/Itinerary fixture (\d{3})/g)].map(x=>Number(x[1]));
  assert.deepEqual(matches(get()),Array.from({length:50},(_,i)=>122-i));
  assert.ok(get().includes('1–50 of 123 · Page 1/3'));
  assert.ok(get().includes('data-id="prev" disabled'));
  assert.ok(!get().includes('Expense fixture'));
  h.act('itinerary-activity-page',{id:'next'});
  assert.deepEqual(matches(get()),Array.from({length:50},(_,i)=>72-i));
  assert.ok(get().includes('51–100 of 123 · Page 2/3'));
  h.act('itinerary-activity-page',{id:'next'});
  assert.deepEqual(matches(get()),Array.from({length:23},(_,i)=>22-i));
  assert.ok(get().includes('101–123 of 123 · Page 3/3'));
  assert.ok(get().includes('data-id="next" disabled'));
  h.act('itinerary-activity-page',{id:'next'});assert.equal(matches(get()).length,23);
  h.act('itinerary-activity-page',{id:'prev'});assert.equal(matches(get())[0],72);
  h.act('activity-back',{});h.act('toggle-log',{});assert.equal(matches(get())[0],122);
  assert.equal((h.expenseAuditHTML(100,false,false).match(/Expense fixture /g)||[]).length,60);
  h.data.log.splice(0,h.data.log.length,...places.slice(0,50));assert.ok(!get().includes('Itinerary activity pages'));assert.equal(matches(get()).length,50);
  h.data.log.splice(0,h.data.log.length);assert.ok(get().includes('No activity yet.'));assert.ok(!get().includes('Itinerary activity pages'));
 }finally{h.data.log.splice(0,h.data.log.length,...saved);h.ui.tab=oldTab;}
});
console.log('PASS '+passed+' deterministic regression checks across 4 city tabs, Photos, Expenses, forms, import, themes and split calculations.');

// Exercise production reader selection for all seven senders and every reader subset.
{
 const assert=require('node:assert/strict'),fs=require('node:fs');
 const html=fs.readFileSync('index.html','utf8');
 const people=html.slice(html.indexOf('var PEOPLE = ')+13,html.indexOf('var CITIES =')).trim().replace(/;$/, '');
 const PEOPLE=Function('return '+people)();
 const code=html.slice(html.indexOf('function chatReaders(d)'),html.indexOf('function showSeen(d)'));
 const readers=Function('PEOPLE',code+';return chatReaders;')(PEOPLE);
 for(const sender of PEOPLE)for(let mask=0;mask<128;mask++){
  const seen=Object.fromEntries(PEOPLE.map((p,i)=>[p.id,!!(mask&(1<<i))]));
  assert.deepEqual(readers({by:sender.id,seen}).map(p=>p.id),PEOPLE.filter(p=>p.id!==sender.id&&seen[p.id]).map(p=>p.id));
 }
 assert.deepEqual(readers({by:'P'}),[]);
 assert.ok(html.includes('if(d.uid===owner)hold=setTimeout'));
 assert.ok(html.includes('Math.hypot(x,y)>9)clearTimeout(hold)'));
 assert.ok(!html.includes("receipt.className='chat-seen'"));

 // Run the actual Seen by dialog code with a simulated active Safari selection.
 const events={},children=[];
 let cleared=0,opened=0,closed=0,removed=0,existing=null;
 const dialog={setAttribute(){},addEventListener(n,f){events[n]=f;},appendChild(n){children.push(n);},showModal(){assert.equal(cleared,1);opened++;},close(){closed++;events.close();},remove(){removed++;existing=null;}};
 const document={querySelector(){return existing;},createElement(tag){return tag==='dialog'?dialog:{};},body:{appendChild(n){existing=n;}}};
 const window={getSelection(){return {rangeCount:1,removeAllRanges(){cleared++;}};}};
 const d={uid:'owner',id:'msg',by:'P',seen:{A:true}};
 const showCode=html.slice(html.indexOf('function showSeen(d)'),html.indexOf('function draw(){',html.indexOf('function showSeen(d)')));
 const show=Function('owner','document','window','rows','PEOPLE','chatReaders',showCode+';return showSeen;')('owner',document,window,[d],PEOPLE,readers);
 show({...d,uid:'other'});assert.equal(opened,0);
 show(d);assert.equal(opened,1);assert.equal(children[0].textContent,'Seen by · 1/6');
 assert.equal(children[1].textContent,PEOPLE.find(p=>p.id==='A').name);
 show(d);assert.equal(opened,1);
 let prevented=0;for(const event of ['selectstart','contextmenu'])events[event]({preventDefault(){prevented++;}});assert.equal(prevented,2);
 events.click({target:children[0]});assert.equal(closed,0);
 events.click({target:dialog});assert.equal(closed,1);assert.equal(removed,1);
 assert.ok(html.includes('.chat-read-dialog,.chat-read-dialog *{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}'));
 assert.ok(html.includes("d.uid===owner&&e.pointerType==='touch'&&e.cancelable)e.preventDefault()"));
 assert.ok(html.includes("e.target.closest('a,img,.chat-seen')"));
 assert.ok(html.includes('touch-action:pan-y'));
}

 // Run production reply selection for every sender/reader pair, including same person on another device.
 {
 const people=html.slice(html.indexOf('var PEOPLE = ')+13,html.indexOf('var CITIES =')).trim().replace(/;$/, '');
 const PEOPLE=Function('return '+people)();
 const code=html.slice(html.indexOf('function canReply(d)'),html.indexOf('function chatReaders(d)'));
 function node(tag){return {tag,children:[],attrs:{},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},setAttribute(k,v){this.attrs[k]=v;}};}
 for(const viewer of PEOPLE){
  const box=node('div'),owner='uid-'+viewer.id,CLOUD={person:viewer.id,admin:false},document={createElement:node};
  const person=id=>PEOPLE.find(p=>p.id===id).name;
  const api=Function('owner','CLOUD','replyBox','document','person','var reply=null;'+code+';return {canReply,selectReply,getReply:()=>reply};')(owner,CLOUD,box,document,person);
  for(const sender of PEOPLE){
   const message={uid:'uid-'+sender.id,by:sender.id,text:'Hello <b>world</b>'};
   assert.equal(api.canReply(message),sender.id!==viewer.id);
   assert.equal(api.selectReply(message),sender.id!==viewer.id);
   if(sender.id===viewer.id){assert.equal(api.canReply({...message,uid:'other-device'}),false);assert.equal(api.getReply(),null);continue;}
   assert.equal(box.hidden,false);assert.equal(box.children[0].children[0].textContent,sender.name);assert.equal(box.children[0].children[1].textContent,message.text);
   assert.equal(box.children[1].attrs['aria-label'],'Cancel reply');
   assert.equal(api.selectReply({...message,uid:owner}),false);assert.equal(api.getReply(),message);
   api.selectReply({...message,media:'image'});assert.equal(box.children[0].children[1].textContent,'Photo');
   box.children[1].onclick();assert.equal(box.hidden,true);assert.equal(api.getReply(),null);assert.equal(box.children.length,0);
  }
 }
 assert.ok(html.includes('if(!canReply(d)){dx=0;return;}'));
 assert.ok(html.includes('var yes=canReply(d)&&dx>=48'));
 assert.ok(html.includes('if(canReply(d)&&selectReply(d))input.focus()'));
 assert.ok(html.includes('.chat-reply[hidden]{display:none!important}'));
 assert.ok(html.includes('.chat-reply-copy span{font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'));
 }

test('New Year itinerary migration plans only intended stops and preserves unrelated bookings',()=>{
 const code=html.slice(html.indexOf('var NEW_YEAR_PLAN='),html.indexOf('var newYearBusy='));
 const api=Function(code+';return {plan:NEW_YEAR_PLAN,build:buildNewYearUpdates};')();
 const existing=[{id:'s-grand-canyon',city:'az',name:'Grand Canyon',order:2,custom:'keep'},{id:'existing-antelope',city:'az',name:'Antelope Canyon',order:3,booked:false},{id:'stay-az',city:'az',name:'December hotel',kind:'stay',order:1},{id:'other',city:'lv',name:'Bellagio',order:8}];
 const before=JSON.stringify(existing),updates=api.build(existing,{});
 assert.equal(updates.length,13);assert.equal(JSON.stringify(existing),before);
 assert.equal(new Set(updates.map(u=>u.id)).size,13);
 assert.ok(!updates.some(u=>['stay-az','other'].includes(u.id)));
 const tour=updates.find(u=>u.id==='existing-antelope').patch;
 assert.equal(tour.date,'2027-01-02');assert.equal(tour.time,'14:45');assert.equal(tour.booked,true);assert.ok(tour.note.includes('2 PM MST'));assert.ok(tour.note.includes('$480.01'));
 const lodge=updates.find(u=>u.id==='ny27-red-feather').patch;
 assert.equal(lodge.kind,'stay');assert.equal(lodge.checkIn,'2027-01-01');assert.equal(lodge.checkOut,'2027-01-02');assert.equal(lodge.booked,true);assert.ok(lodge.note.includes('$258.42'));assert.ok(lodge.note.includes('occupancy'));
 assert.ok(updates.every(u=>u.patch.note.length<=140&&Object.keys(u.patch).length<=30));
 assert.throws(()=>api.build(existing,{'ny27-red-feather':true}),/Previously deleted/);
 assert.throws(()=>api.build(existing.concat({id:'duplicate',city:'az',name:'Lower Antelope Canyon'}),{}),/Multiple matching/);
 assert.throws(()=>api.build(existing.concat({id:'oldhotel',city:'az',name:'Red Feather Lodge',kind:'stay',checkIn:'2026-12-28'}),{}),/hotel date differs/);
 assert.ok(html.includes('if((await tx.get(marker)).exists())return'));
 assert.ok(html.includes('tx.set(refs[i].place,u.patch,{merge:true})'));
 assert.ok(html.includes("CLOUD.person!=='P'"));
});
