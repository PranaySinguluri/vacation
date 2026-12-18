const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const s=fs.readFileSync('index.html','utf8');
const code=s.slice(s.indexOf('  var sunsetState='),s.indexOf('  function stopHTML('));
const dist=s.slice(s.indexOf('  function parkingDistance('),s.indexOf('  function parkingCost('));
const {nearbyCams,sunsetWeather,sunsetHTML}=new Function('const hasLL=p=>typeof p.lat==="number"&&typeof p.lng==="number"; const esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;");'+dist+code+';return {nearbyCams,sunsetWeather,sunsetHTML};')();
const p={lat:34.0094,lng:-118.4973,id:'x'};
test('nearby pier first',()=>assert.equal(nearbyCams(p)[0].name,'Santa Monica Pier'));
test('no remote cameras',()=>assert.equal(nearbyCams({lat:0,lng:0}).length,0));
test('missing coordinates',()=>assert.deepEqual(nearbyCams({}),[]));
test('invalid coordinates',()=>assert.deepEqual(nearbyCams({lat:91,lng:0}),[]));
test('NaN',()=>assert.deepEqual(nearbyCams({lat:NaN,lng:0}),[]));
test('Infinity',()=>assert.deepEqual(nearbyCams({lat:Infinity,lng:0}),[]));
test('Grand Canyon source',()=>assert.ok(nearbyCams({lat:36.065,lng:-112.12})[0].url.includes('nps.gov')));
test('La Jolla source',()=>assert.ok(nearbyCams({lat:32.85,lng:-117.272})[0].url.includes('lajollabythesea')));
test('HTTPS only',()=>assert.ok(nearbyCams(p).every(c=>c.url.startsWith('https://'))));
test('missing weather',()=>assert.equal(sunsetWeather(null),null));
test('bad sunset',()=>assert.equal(sunsetWeather({daily:{sunset:['bad']}}),null));
const j={daily:{sunset:['2026-12-26T16:53']},hourly:{time:['2026-12-26T16:00'],cloud_cover:[0],precipitation_probability:[100]},current:{cloud_cover:20},timezone:'America/Los_Angeles'};
test('zero clouds retained',()=>assert.equal(sunsetWeather(j).cloud,0));
test('rain 100 retained',()=>assert.equal(sunsetWeather(j).rain,100));
test('current clouds',()=>assert.equal(sunsetWeather(j).current,20));
test('timezone retained',()=>assert.equal(sunsetWeather(j).zone,'America/Los_Angeles'));
test('missing hour unknown',()=>assert.equal(sunsetWeather({...j,hourly:{time:[]}}).cloud,null));
test('invalid percentage unknown',()=>assert.equal(sunsetWeather({...j,current:{cloud_cover:101}}).current,null));
test('null not zero',()=>assert.equal(sunsetWeather({...j,current:{cloud_cover:null}}).current,null));
test('no coordinate no control',()=>assert.equal(sunsetHTML({}), ''));
test('no camera hides Live control',()=>assert.equal(sunsetHTML({lat:0,lng:0,id:'z'}),''));
test('safe external links',()=>assert.match(sunsetHTML(p),/rel="noopener noreferrer"/));
test('no automated crowd claims',()=>assert.match(sunsetHTML(p),/crowds yourself/));

;require('node:test').test('Live details excluded from tile edit click fallback',()=>{const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');require('node:assert/strict').ok(html.includes("!ev.target.closest('button, a, input, select, textarea, label, form, .grip, .sunset-details, summary')"));});

test('camera links do not contain weather controls',()=>assert.doesNotMatch(sunsetHTML(p),/sunset-weather/));
const stopSource=s.slice(s.indexOf('  function stopHTML('),s.indexOf('  var parkingState'));
const views=new Function('ui','GRIP','BED','esc','locLine','person','niceDate','fmtClock','sunsetHTML','mapURL','wxHTML','stopTimePassed',stopSource+';return {tile:stopHTML,details:stopDetailsHTML};')({},'','',String,()=>'',String,String,String,sunsetHTML,()=> 'https://maps.google.com/?q=1,2',()=>'<span class="wx">15°C</span>',()=>false);
const renderStop=views.tile;
for(const [kind,coords] of [['activity',p],['stay',p],['activity',{lat:0,lng:0}]]){
  test('map above independent trailing weather: '+kind+' '+coords.lat,()=>{
    const html=renderStop({...coords,id:'x',name:'Example',kind},0,2);
    assert.match(html,/<div class="stop-title-row"><button[^>]*class="title"[^>]*>.*?<\/button><\/div>/);
    assert.match(html,/<div class="side"><a[^>]*class="btn chipbtn map-pin-only"[^>]*href="https:\/\/maps\.google\.com\/\?q=1,2"[^>]*><svg[^>]*>.*?<\/svg><\/a><span class="wx">15°C<\/span>/);
    assert.match(html,/<div class="stop-shortcuts"><button[^>]*data-act="stop-parking" data-id="x"[^>]*>/);
    assert.equal((html.match(/class="wx"/g)||[]).length,1);
    assert.doesNotMatch(html,/Use as our stay|data-act="use-as-stay"/);
    assert.match(html,/class="grip" aria-label="Drag Example to reorder"/);
    assert.match(html,/data-act="stop-details"/);
    const details=views.details({...coords,id:'x',name:'Example',kind},0,2);
    assert.match(details,/data-act="move"/);
    assert.match(details,/data-dir="-1"[^>]*disabled/);
    assert.doesNotMatch(html,/sunset-details/);
    if(coords.lat===0){assert.doesNotMatch(html,/data-act="stop-live"/);assert.doesNotMatch(details,/sunset-details/);}
    else{assert.match(html,/data-act="stop-live"/);assert.match(details,/sunset-details/);}
  });
}
test('completed stop retains restore action',()=>assert.match(renderStop({...p,name:'Example',kind:'activity',completedAt:'2026-12-01'},0,2),/data-act="restore-stop"/));

test('map and weather have stable independent grid rows',()=>{
  assert.match(s,/\.stops > \.stop > \.side \{[\s\S]*?grid-template-rows:41px 28px minmax\(18px,1fr\)/);
  assert.match(s,/\.stops > \.stop > \.side > \.wx \{/);
});
test('uniform tiles use one fixed height, eight pixel gap and two line titles',()=>{
  const css=s.slice(s.indexOf('/* Uniform itinerary tiles:'));
  assert.match(css,/--tile-height:max\(120px,7\.5rem\)/);
  for(const prop of ['height','min-height','max-height'])assert.ok(css.includes(prop+':var(--tile-height) !important'));
  assert.match(css,/\.stops \{ gap:8px; \}/);
  assert.match(css,/border-radius:16px/);assert.match(css,/-webkit-line-clamp:2/);
});
test('full notes, author, check-out and location form retained in details',()=>{
  const data={...p,id:'x',name:'A very long hotel name',kind:'stay',date:'2026-12-25',time:'15:00',checkOut:'2026-12-26',checkOutTime:'12:00',note:'Full note here',by:'P'};
  const tile=views.tile(data,0,1),sheet=views.details(data,0,1);
  assert.match(tile,/title="A very long hotel name"/);assert.doesNotMatch(tile,/Full note here/);
  assert.match(sheet,/Full note here/);assert.match(sheet,/Added by P/);assert.match(sheet,/Check-out:/);
  assert.match(sheet,/data-act="edit-place"/);assert.match(sheet,/aria-modal="true"/);
});
test('live details can be opened directly but never invent camera links',()=>{
  assert.match(sunsetHTML(p,true),/<details class="sunset-details" open>/);
  assert.equal(sunsetHTML({lat:0,lng:0,id:'x'},true),'');
});
