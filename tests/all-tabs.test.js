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
const windowHandlers={},documentHandlers={};
const window = {confirm:()=>true,innerHeight:800,scrollBy(){},addEventListener(n,f){(windowHandlers[n] ||= []).push(f);}};window.top=window.self=window;
document.addEventListener=(n,f)=>{(documentHandlers[n] ||= []).push(f);};
const location = {protocol:'file:',origin:'file://',pathname:'/index.html',hash:''};
const noNetwork = ()=>new Promise(()=>{});
const src = scripts[2].replace(/\}\)\(\);\s*$/, 'return {act,render,cityTab,photosTab,costsTab,sharedExpensesTab,spendingForm,activityHTML,expenseAuditHTML,data,ui,CITIES,PEOPLE,CLOUD,person,validExpense,validPayment,cleanExpense,cleanPayment,merge,exportData,cleanLink,STAYS,activeCityPlaces,planCityReorder,reorderCity,shortestOrder,dragState:()=>drag,setMe:function(id){me=id;}};})();');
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

test('New Year apply action belongs only in Trip and disappears after applying',()=>{
 const code=html.slice(html.indexOf('var newYearBusy='),html.indexOf('async function applyNewYearPlan()'));
 const CLOUD={admin:true,person:'P',guest:false,state:'ready'};
 let loaded=true;
 const api=Function('CLOUD','allLoaded','esc',code+';return {show:newYearAdminHTML,applied:v=>newYearApplied=v,busy:v=>newYearBusy=v};')(CLOUD,()=>loaded,String);
 assert.ok(api.show('lv').includes('Apply update'));
 for(const tab of ['profile','az','sd','la','costs','chat'])assert.equal(api.show(tab),'');
 loaded=false;assert.ok(api.show('lv').includes(' disabled'));loaded=true;
 api.busy(true);assert.ok(api.show('lv').includes('Applying…'));api.busy(false);
 CLOUD.admin=false;assert.equal(api.show('lv'),'');CLOUD.admin=true;
 CLOUD.person='D';assert.equal(api.show('lv'),'');CLOUD.person='P';
 CLOUD.guest=true;assert.equal(api.show('lv'),'');CLOUD.guest=false;
 api.applied(true);assert.equal(api.show('lv'),'');api.applied(false);
 assert.ok(html.includes('h += newYearAdminHTML(c.id);'));
 const profile=html.split('<section class="card profile-page">')[1].split(" : c ? cityTab(c)")[0];
 assert.ok(!profile.includes('newYearAdminHTML'));
 assert.ok(profile.includes('data-act="toggle-log"'));
 assert.ok(html.includes('newYearApplied=snap.exists()'));
 assert.ok(html.includes('newYearResult=result;newYearApplied=true'));
});

// Motion runs on a mocked visual layer: no Firebase or application state mutations.
test('motion respects preference, stable IDs, navigation, drag and exact balances',()=>{
 const start=html.indexOf('  /* Presentation-only motion.');
 const end=html.indexOf('  function render() {',start);
 assert.ok(start>=0&&end>start);
 const plays=[],pref={matches:true,addEventListener(name,fn){this.changed=fn;}};
 const node=(id,top=100,text='')=>({
   dataset:{id},textContent:text,top, getBoundingClientRect(){return {top:this.top,bottom:this.top+100};},
   animate(frames,options){const a={cancelled:false,cancel(){this.cancelled=true;if(this.oncancel)this.oncancel();}};plays.push({node:this,frames,options,a});return a;}
 });
 let cards=[node('a',100),node('b',220)],line=null,modal=null,targets=[],nav=node('nav');
 const list={querySelectorAll:()=>cards};
 const app={querySelector:s=>s==='#stops'?list:s==='.sw-summary-line'?line:s==='.edit-sheet'?modal:s.includes('aria-pressed')?nav:null,querySelectorAll:()=>targets};
 const state={tab:'sd',routeOpen:false,editing:null,adding:false};
 const api=Function('window','app','ui', 'var drag=null,expenseFormOpen=false,editingSharedExpense=null;'+html.slice(start,end)+
  ';return {capture:motionCapture,finish:motionFinish,play:motionPlay,newIds:motionNewChatIds,cancel:motionCancel,reset:motionReset,drag:v=>drag=v,drop:v=>motionDrop=v,expense:v=>expenseFormOpen=v};')({matchMedia:()=>pref,innerHeight:800},app,state);
 api.finish(api.capture());assert.equal(plays.length,2,'initial visible cards enter in a cascade');assert.deepEqual(plays.map(p=>p.options.delay),[0,48]);plays.length=0;
 let before=api.capture();cards=[node('a',103),node('b',223)];api.finish(before);assert.equal(plays.length,0,'weather/background refresh is static');
 before=api.capture();cards=[node('b',103),node('a',223)];api.finish(before);assert.equal(plays.length,2,'same-city reorder animates two visible cards');
 assert.equal(plays[0].frames[0].transform,'translateY(120px)');assert.equal(plays[1].frames[0].transform,'translateY(-120px)');
 api.cancel(cards[0]);assert.equal(plays[0].a.cancelled,true,'pointer interaction cancels pending transform');
 before=api.capture();api.drag({});cards=[node('a',100),node('b',220)];api.finish(before);assert.equal(plays.length,2,'active drag is never animated');api.drag(null);
 before=api.capture();cards=[node('a',100),node('b',220),node('c',340)];api.finish(before);assert.equal(plays.at(-1).node.dataset.id,'c','new visible stop appears');
 before=api.capture();cards=[node('b',1000),node('a',1120),node('c',1240)];let count=plays.length;api.finish(before);assert.equal(plays.length,count,'offscreen and large jumps are skipped');
 before=api.capture();state.tab='costs';cards=[];targets=[node('expenses')];line=node('balance',100,'You owe $10.00 overall');api.finish(before);assert.equal(plays.length,count+2,'tab and icon transition');
 assert.equal(plays[count].frames[0].transform,undefined,'tab content has no transform');
 before=api.capture();line=node('balance',100,'You owe $11.25 overall');api.finish(before);assert.equal(plays.at(-1).node,line);assert.equal(line.textContent,'You owe $11.25 overall','exact amount remains immediately visible');
 before=api.capture();api.expense(true);modal=node('editor');api.finish(before);assert.equal(plays.at(-1).node,modal);
 count=plays.length;before=api.capture();modal=node('editor');api.finish(before);assert.equal(plays.length,count,'open editor refresh does not replay');
 assert.deepEqual([...api.newIds([],['a','b'])],[],'initial chat history static');
 assert.deepEqual([...api.newIds(['a','b'],['older','a','b'])],[],'older history static');
 assert.deepEqual([...api.newIds(['a','b'],['a','b'])],[],'read receipts static');
 assert.deepEqual([...api.newIds(['a','b'],['a','b','c'])],['c']);
 assert.deepEqual([...api.newIds(['a','b'],['x','y'])],[],'unanchored reconnect static');
 assert.deepEqual([...api.newIds(['a'],['a','b','c','d','e','f','g'])],['c','d','e','f','g'],'bounded chat animation');
 pref.matches=false;pref.changed();assert.ok(plays.every(p=>p.a.cancelled),'preference change cancels active animations');
 count=plays.length;api.play(node('disabled'),[{opacity:0},{opacity:1}],180);assert.equal(plays.length,count);assert.equal(api.capture(),null);
 pref.matches=true;assert.doesNotThrow(()=>api.play({animate(){throw Error('unsupported');}},[],120));
 assert.match(html,/@media\s*\(prefers-reduced-motion: no-preference\)/);
 assert.match(html,/if\(newIds\.has\(d\.id\)\)motionPlay/);
 assert.match(html,/motionFinish\(oldMotion\)/);
});
test('polished motion: navigation pill, city progress, and live drag use actual stable geometry',()=>{
 const start=html.indexOf('  /* Presentation-only motion.');
 const end=html.indexOf('  function render() {',start);
 const plays=[],pref={matches:true,addEventListener(){}};
 const node=(id,top=100,attrs={})=>({
  dataset:{id,...attrs},top,left:0,getBoundingClientRect(){return {top:this.top,bottom:this.top+120,left:this.left};},
  animate(frames,options){const animation={cancel(){if(this.oncancel)this.oncancel();}};plays.push({node:this,frames,options});return animation;}
 });
 let cards=[node('a',100),node('b',230)],indicator=node('pill',0,{index:'0'}),progress=node('progress',0,{ratio:'0'}),sheet=node('sheet'),overlay=node('overlay'),form=node('form');
 const list={querySelectorAll:()=>cards};
 const app={querySelector:s=>s==='#stops'?list:s==='.vac-nav-indicator'?indicator:s==='.city-progress-fill'?progress:s==='.edit-sheet'?sheet:s.includes('edit-overlay')?overlay:s==='#place-form'?form:null,querySelectorAll:()=>[]};
 const state={tab:'sd',routeOpen:false,editing:null,adding:false};
 const api=Function('window','app','ui','var drag=null,expenseFormOpen=false,editingSharedExpense=null;'+html.slice(start,end)+
  ';return {capture:motionCapture,finish:motionFinish,stops:motionStops,reflow:motionAnimateStops};')({matchMedia:()=>pref,innerHeight:800},app,state);
 api.finish(api.capture());assert.equal(plays.length,2);assert.equal(plays[1].options.delay,48);plays.length=0;
 let before=api.capture();state.tab='costs';indicator=node('pill',0,{index:'1'});indicator.left=64;api.finish(before);
 assert.equal(plays.at(-1).node,indicator);assert.equal(plays.at(-1).frames[0].transform,'translateX(calc(100% + -64px))');
 assert.equal(plays.at(-1).frames[1].transform,'translateX(100%)');
 before=api.capture();state.tab='sd';indicator=node('pill',0,{index:'0'});api.finish(before);
 before=api.capture();progress=node('progress',0,{ratio:'0.5'});api.finish(before);
 assert.equal(plays.at(-1).node,progress);assert.deepEqual(plays.at(-1).frames.map(x=>x.transform),['scaleX(0)','scaleX(0.5)']);
 before=api.capture();state.adding=true;api.finish(before);assert.equal(plays.at(-1).node,form);
 before=api.capture();state.adding=false;state.stopDetails='a';api.finish(before);assert.equal(plays.at(-1).node,sheet);assert.equal(plays.at(-2).node,overlay);
 assert.match(plays.at(-1).frames[0].transform,/translateY\(96px\)/);
 let held=cards[0],neighbor=cards[1];const snapshot=api.stops(list);held.top=230;neighbor.top=100;cards=[neighbor,held];
 let count=plays.length;api.reflow(list,snapshot,held,true);
 assert.equal(plays.length,count+1,'only shifted neighbor moves while pointer holds card');
 assert.equal(plays.at(-1).node,neighbor);assert.equal(plays.at(-1).frames[0].transform,'translateY(130px)');
 pref.matches=false;count=plays.length;api.reflow(list,snapshot,held,true);assert.equal(plays.length,count);
 assert.match(html,/itemTop=top\+s\.offsetTop, cardTop=top\+card\.offsetTop/,'drag uses unanimated layout geometry');
 assert.match(html,/role="progressbar" aria-label="Completed stops"/);
 assert.match(html,/vac-nav-indicator" aria-hidden="true"/);
 assert.doesNotMatch(html,/act\('tab', \{ id: CITIES\[next\]\.id \}\);\s*render\(\);/,'swipe navigation renders once so transitions can finish');
});
console.log('PASS animation regression: reduced motion, navigation, stops, expense updates, and chat');

test('uniform itinerary details preserve actions and state across flows',()=>{
 const priorCloud={...h.CLOUD},priorTab=h.ui.tab,priorPlaces=h.data.places.slice();
 const city=h.CITIES[0].id, id='uniform-layout-test';
 const example={id,city,kind:'stay',name:'A very long hotel and sightseeing itinerary title',note:'Long note is still available in full.',date:'2026-12-25',time:'15:00',checkOut:'2026-12-26',checkOutTime:'10:00',by:'P',lat:0,lng:0,needsBooking:true,booked:false};
 try{
  h.CLOUD.on=false;h.CLOUD.guest=false;h.CLOUD.state='off';h.CLOUD.user=null;
  h.data.places.push(example);h.act('tab',{id:city});
  assert.match(app.innerHTML,/class="tile-more" data-act="stop-details" data-id="uniform-layout-test"/);
  assert.match(app.innerHTML,/class="grip" aria-label="Drag A very long hotel and sightseeing itinerary title to reorder"/);
  assert.match(app.innerHTML,/when-needed/);
  h.act('stop-live',{id});assert.equal(h.ui.stopDetails,null,'no camera: direct live action ignored');
  h.act('stop-details',{id});assert.equal(h.ui.stopDetails,id);assert.match(app.innerHTML,/class="edit-sheet stop-details-sheet"/);
  assert.match(app.innerHTML,/Long note is still available in full/);assert.match(app.innerHTML,/Check-out:/);
  assert.match(app.innerHTML,/data-act="move" data-id="uniform-layout-test"/);
  h.act('set-loc',{id});assert.equal(h.ui.locFor,id);assert.match(app.innerHTML,/class="locform" data-id="uniform-layout-test"/);
  h.act('cancel-loc',{});assert.equal(h.ui.locFor,null);assert.equal(h.ui.stopDetails,id);
  h.act('stop-details-close',{id});assert.equal(h.ui.stopDetails,null);assert.doesNotMatch(app.innerHTML,/stop-details-overlay/);
  h.act('stop-details',{id});h.act('edit-place',{id});assert.equal(h.ui.stopDetails,null);assert.equal(h.ui.editing,id);assert.match(app.innerHTML,/Edit Stop/);
  h.act('cancel-edit',{});h.act('complete-stop',{id});assert.ok(h.data.places.find(p=>p.id===id).completedAt);
  assert.match(app.innerHTML,/data-act="restore-stop" data-id="uniform-layout-test"/);
  assert.match(app.innerHTML,/aria-label="Completed stops" aria-valuemin="0" aria-valuemax="\d+" aria-valuenow="[1-9]\d*"/);
  assert.match(app.innerHTML,/vac-nav-indicator" aria-hidden="true" data-index="0"/);
  h.act('stop-details',{id});assert.equal(h.ui.stopDetails,id);h.act('restore-stop',{id});assert.ok(!h.data.places.find(p=>p.id===id).completedAt);assert.equal(h.ui.stopDetails,null);
  h.act('stop-details',{id});h.act('tab',{id:'costs'});assert.equal(h.ui.stopDetails,null);assert.doesNotMatch(app.innerHTML,/stop-details-overlay/);
  h.act('tab',{id:city});h.CLOUD.guest=true;h.act('stop-details',{id});assert.equal(h.ui.stopDetails,null,'guest cannot open traveler details');
 }finally{
  Object.assign(h.CLOUD,priorCloud);h.data.places=priorPlaces;h.ui.tab=priorTab;h.ui.stopDetails=null;h.ui.stopDetailsLive=false;h.ui.locFor=null;h.ui.editing=null;
 }
});
console.log('PASS uniform tile integration: details, location editing, completion, guest isolation and navigation');


// These scenarios exercise the actual production reorder function and event handlers.
// No real trip IDs, network calls or Firebase writes are used.
function reorderFixture(fn){
 const prev={places:h.data.places,log:h.data.log,deleted:h.data.deleted,tab:h.ui.tab,cloud:{...h.CLOUD}};
 const city=h.CITIES[0].id,other=h.CITIES[1].id;
 const stop=(id,over={})=>({id,city,name:id,kind:'activity',lat:32.7,lng:-117.1,...over});
 const a=stop('active-a',{kind:'stay'}),b=stop('active-b',{lat:34.1}),c=stop('active-c',{lat:32.8});
 const done1=stop('done-a',{completedAt:'2026-12-18T00:00:00Z',note:'preserve me'});
 const done2=stop('done-b',{completedAt:'2026-12-18T00:01:00Z'});
 const outside=stop('other-city',{city:other});
 const fixture=[a,done1,b,outside,done2,c];
 try{
  Object.assign(h.CLOUD,{on:false,guest:false,state:'off',user:null});
  h.ui.tab=city;h.ui.stopDetails=null;h.ui.adding=false;h.ui.editing=null;
  const seedTombstones=Array.from(h.STAYS,st=>st.id);
  h.data.places=fixture.slice();h.data.log=[];h.data.deleted=seedTombstones.slice();
  const active=()=>Array.from(h.activeCityPlaces(city),p=>p.id);
  const all=()=>Array.from(h.data.places,p=>p.id).sort();
  const expectPreserved=()=>{
   assert.deepEqual(all(),fixture.map(p=>p.id).sort(),'every ID exactly once');
   for(const p of [done1,done2,outside])assert.equal(h.data.places.find(x=>x.id===p.id),p,'untouched record object preserved');
   assert.equal(done1.completedAt,'2026-12-18T00:00:00Z');assert.equal(done1.note,'preserve me');
   assert.deepEqual(Array.from(h.data.deleted),seedTombstones,'reorder never writes a tombstone');
  };
  fn({city,other,a,b,c,done1,done2,outside,fixture,active,all,expectPreserved});
 }finally{
  if(h.dragState())for(const f of windowHandlers.blur||[])f({type:'blur'});
  h.data.places=prev.places;h.data.log=prev.log;h.data.deleted=prev.deleted;h.ui.tab=prev.tab;
  h.ui.stopDetails=null;h.ui.adding=false;h.ui.editing=null;h.ui.msg='';
  Object.assign(h.CLOUD,prev.cloud);
 }
}
test('active reorder is a permutation, preserving completed records and all other cities',()=>reorderFixture(x=>{
 assert.equal(h.reorderCity(x.city,['active-c','active-a','active-b']),true);
 assert.deepEqual(x.active(),['active-c','active-a','active-b']);x.expectPreserved();
 assert.equal(h.data.log.length,1);
 assert.equal(h.reorderCity(x.city,x.active()),false,'same order no-op');assert.equal(h.data.log.length,1);
}));
test('invalid, duplicate, stale, foreign and completed-only reorder requests never mutate',()=>reorderFixture(x=>{
 const before=JSON.stringify(h.data.places),log=()=>h.data.log.length;
 for(const [city,ids] of [
  [undefined,['done-b','done-a']],[x.city,['done-b','done-a']],
  [x.city,['active-a','active-a','active-b']],[x.city,['active-a','active-b']],
  [x.city,['active-a','active-b','done-a']],[x.city,['active-a','active-b','other-city']],
  [x.city,['active-a','active-b','missing']],[x.city,[]],[x.city,null],
  [x.other,['active-a','active-b','active-c']],[x.city,['active-a','active-b','active-c','done-b']]
 ]){
  assert.equal(h.reorderCity(city,ids),false);assert.equal(JSON.stringify(h.data.places),before);assert.equal(log(),0);
 }
 h.CLOUD.guest=true;assert.equal(h.reorderCity(x.city,['active-c','active-b','active-a']),false);h.CLOUD.guest=false;
 h.CLOUD.on=true;h.CLOUD.state='loading';assert.equal(h.reorderCity(x.city,['active-c','active-b','active-a']),false);h.CLOUD.on=false;
 assert.equal(JSON.stringify(h.data.places),before);x.expectPreserved();
 h.data.places.push({...x.a});const corrupt=JSON.stringify(h.data.places);
 assert.equal(h.reorderCity(x.city,['active-c','active-b','active-a']),false,'preexisting duplicates fail closed');
 assert.equal(JSON.stringify(h.data.places),corrupt);
}));
test('completed controls have no reorder actions; restore regains them; direct move preserves every stop',()=>reorderFixture(x=>{
 h.render();assert.match(app.innerHTML,/class="grip-placeholder" aria-hidden="true"/);
 assert.doesNotMatch(app.innerHTML,/aria-label="Drag done-[ab] to reorder"/);
 h.act('stop-details',{id:x.done1.id});assert.doesNotMatch(app.innerHTML,/data-act="move" data-id="done-a"/);
 const before=JSON.stringify(h.data.places);h.act('move',{id:x.done1.id,dir:-1});assert.equal(JSON.stringify(h.data.places),before);
 h.act('move',{id:x.b.id,dir:-1});assert.deepEqual(x.active(),['active-b','active-a','active-c']);x.expectPreserved();
 h.act('restore-stop',{id:x.done1.id});assert.match(app.innerHTML,/aria-label="Drag done-a to reorder"/);
 assert.equal(h.data.places.length,x.fixture.length);
 assert.ok(!x.done1.completedAt);
}));
test('shortest route and previous-order restore operate only on active stops',()=>reorderFixture(x=>{
 const original=x.active();assert.deepEqual(Array.from(h.shortestOrder(x.city)).sort(),original.slice().sort());
 h.act('optimize',{});assert.deepEqual(x.active(),['active-a','active-c','active-b']);x.expectPreserved();
 assert.ok(x.a.prevOrder);assert.equal(x.done1.prevOrder,undefined);
 h.act('undo-order',{});assert.deepEqual(x.active(),original);x.expectPreserved();
 assert.ok([x.a,x.b,x.c].every(p=>!p.prevOrder));
}));
test('dated stops still auto-sort; reorder preserves unknown dates and completed data',()=>reorderFixture(x=>{
 Object.assign(x.a,{kind:'activity',date:'2026-12-26',time:'10:00'});
 Object.assign(x.b,{date:'2026-12-25',time:'10:00'});
 h.reorderCity(x.city,['active-a','active-c','active-b']);
 assert.deepEqual(x.active(),['active-b','active-c','active-a']);x.expectPreserved();
}));

function gestureFixture(x,{completed=false,touch=false}={}){
 const classes=()=>{const set=new Set();return {add:v=>set.add(v),remove:v=>set.delete(v),contains:v=>set.has(v)}};
 const ids=completed?['done-a','done-b']:x.active();
 let capt=null;let capturedOnList=0,released=0;
 const list={id:completed?'':'stops',dataset:completed?{}:{city:x.city},classList:classes(),
  querySelectorAll(selector){return selector==='.stop .num'?cards.map(c=>c.num):cards.slice()},
  getBoundingClientRect(){return {top:100}},
  insertBefore(card,before){cards.splice(cards.indexOf(card),1);const i=before?cards.indexOf(before):-1;cards.splice(i<0?cards.length:i,0,card);},
  setPointerCapture(id){capt=id;capturedOnList++},hasPointerCapture(id){return capt===id},releasePointerCapture(){capt=null;released++}};
 const cards=ids.map(id=>({dataset:{id},classList:classes(),parentNode:list,num:{textContent:''},
  closest(sel){return sel==='.stop[data-id]'?this:null},
  get offsetTop(){return cards.indexOf(this)*130},get offsetHeight(){return 120},
  get nextSibling(){return cards[cards.indexOf(this)+1]||null}}));
 const target=cards[0];
 const fire=(name,extra={})=>{for(const f of handlers[name]||[])f({type:name,target,pointerId:41,isPrimary:true,button:0,pointerType:touch?'touch':'mouse',clientX:100,clientY:110,preventDefault(){},...extra});};
 const start=()=>fire('pointerdown');
 const move=()=>fire('pointermove',{clientY:320});
 return {list,cards,target,fire,start,move,captureCounts:()=>[capturedOnList,released]};
}
test('real pointer handlers reorder active tiles without deleting completed records',()=>reorderFixture(x=>{
 const g=gestureFixture(x);g.start();assert.ok(h.dragState());g.move();
 assert.equal(h.dragState().active,true);assert.deepEqual(g.captureCounts(),[1,0]);
 assert.deepEqual(g.cards.map(p=>p.dataset.id),['active-b','active-a','active-c']);
 g.fire('pointerup');assert.equal(h.dragState(),null);assert.deepEqual(g.captureCounts(),[1,1]);
 assert.deepEqual(x.active(),['active-b','active-a','active-c']);x.expectPreserved();
 // Pointerup bubbling to window does not write a second time.
 const logs=h.data.log.length;for(const f of windowHandlers.pointerup)f({type:'pointerup',pointerId:41});assert.equal(h.data.log.length,logs);
}));
test('completed list rejects drag before pointer capture or mutation',()=>reorderFixture(x=>{
 const g=gestureFixture(x,{completed:true});g.start();g.move();g.fire('pointerup');
 assert.equal(h.dragState(),null);assert.deepEqual(g.captureCounts(),[0,0]);x.expectPreserved();assert.equal(h.data.log.length,0);
}));
for(const type of ['pointercancel','lostpointercapture','blur','pagehide','visibilitychange','Escape','render']){
 test('interrupted drag '+type+' clears capture and never saves DOM order',()=>reorderFixture(x=>{
  const original=x.active(),g=gestureFixture(x);g.start();g.move();assert.ok(h.dragState().moved);
  if(type==='pointercancel')g.fire(type);
  else if(type==='lostpointercapture')g.fire(type,{target:g.list});
  else if(type==='render')h.render();
  else if(type==='visibilitychange'){document.hidden=true;for(const f of documentHandlers.visibilitychange)f();document.hidden=false;}
  else if(type==='Escape'){for(const f of documentHandlers.keydown)f({key:type,preventDefault(){}});}
  else for(const f of windowHandlers[type])f({type});
  assert.equal(h.dragState(),null);assert.deepEqual(g.captureCounts(),[1,1]);assert.deepEqual(x.active(),original);
  assert.equal(h.data.log.length,0);x.expectPreserved();
  const next=gestureFixture(x);next.start();assert.ok(h.dragState(),'new drag can start');next.fire('pointercancel');
 }));
}
test('touch scroll before long press cancels activation; next gesture works',()=>reorderFixture(x=>{
 const g=gestureFixture(x,{touch:true});g.start();g.move();assert.equal(h.dragState().aborted,true);
 h.dragState().activate();assert.equal(h.dragState().active,false);
 g.fire('pointerup');assert.equal(h.dragState(),null);assert.equal(h.data.log.length,0);x.expectPreserved();
}));
test('mouse released outside app before activation clears pending drag',()=>reorderFixture(x=>{
 const g=gestureFixture(x);g.start();assert.ok(h.dragState());
 for(const f of windowHandlers.pointerup)f({type:'pointerup',pointerId:41});
 assert.equal(h.dragState(),null);assert.equal(h.data.log.length,0);x.expectPreserved();
}));
test('remote completion, addition, deletion or reorder during drag rejects stale drop',()=>reorderFixture(x=>{
 for(const mutate of [
  ()=>{x.b.completedAt='2026-12-18';},
  ()=>{h.data.places.push({...x.a,id:'remote-new'});},
  ()=>{h.data.places=h.data.places.filter(p=>p!==x.c);},
  ()=>{h.data.places=[x.c,x.done1,x.b,x.outside,x.done2,x.a];}
 ]){
  h.data.places=x.fixture.slice();delete x.b.completedAt;h.data.log=[];
  const g=gestureFixture(x);g.start();g.move();mutate();const latest=JSON.stringify(h.data.places);g.fire('pointerup');
  assert.equal(h.dragState(),null);assert.equal(h.data.log.length,0);assert.equal(JSON.stringify(h.data.places),latest);
 }
}));
console.log('PASS reorder safety: exact active permutation, completed/other-city integrity, route restore, stale drops and cancellation');

test('cloud write batch after reorder contains no deletes or tombstones',()=>{
 const extract=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
 const sorting=extract('  function scheduleKey(', '  function placeById(');
 const reorder=extract('  function planCityReorder(', '  var ADMIN_ONLY');
 const pushing=extract('  function stable(', '  function cloudErr(');
 const run=Function('fixture','requested',`
  var data={places:fixture.map(x=>({...x})),log:[]},COLS=['places','log'],synced={places:{},log:{}},writes=[],commits=0,ui={};
  var CLOUD={guest:false,on:true,state:'ready',person:'P',db:{},fs:{
    doc(db,...path){return path.join('/')},
    writeBatch(){return {set(path,body){writes.push({kind:'set',path,body:{...body}})},delete(path){writes.push({kind:'delete',path})},commit(){commits++;return Promise.resolve()}}}
  }};
  function cityById(id){return id==='sd'||id==='la'?{id}:null} function cityName(id){return id;}
  function logIt(act,text){data.log.push({id:'mock-log',act,text})}
  function save(){normalizePlaceOrder();pushCloud()}function render(){}
  ${sorting}${pushing}${reorder}
  data.places.forEach(p=>{synced.places[p.id]=stable(body(p))});
  var changed=reorderCity('sd',requested);
  return {changed,writes,commits,places:data.places};
 `);
 const fixture=[
  {id:'a',city:'sd',name:'A',order:1},
  {id:'done',city:'sd',name:'Completed',order:2,completedAt:'2026-12-18'},
  {id:'b',city:'sd',name:'B',order:3},
  {id:'other',city:'la',name:'Other',order:1}
 ];
 const r=run(fixture,['b','a']);
 assert.equal(r.changed,true);assert.equal(r.commits,1);
 assert.deepEqual(r.places.map(p=>p.id),['b','done','a','other']);
 assert.ok(r.writes.length>0);
 assert.ok(r.writes.every(w=>w.kind==='set'&&!w.path.includes('/deleted/')&&!w.path.endsWith('/done')&&!w.path.endsWith('/other')));
 assert.deepEqual(r.writes.filter(w=>w.path.includes('/places/')).map(w=>w.path.split('/').pop()).sort(),['a','b']);
 const invalid=run(fixture,['b','done']);assert.equal(invalid.changed,false);assert.equal(invalid.commits,0);assert.deepEqual(invalid.writes,[]);
});
console.log('PASS cloud batch: only intended active order writes, no completed deletes, tombstones or other-city writes');
