const {chromium,webkit}=require('playwright');
const http=require('node:http');
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const input=path.resolve(__dirname,'../index.html');
const html=fs.readFileSync(input,'utf8');
const fixture=html.replace(/\n  render\(\);\n\}\)\(\);\s*<\/script>\s*<\/body>/,'\n  window.__vacTest={act,render,softRender,ui,data,motionRefreshDelay,motionEnabled};render();\n})();\n</script>\n</body>');
assert.notEqual(fixture,html,'fixture hook inserted');
(async()=>{
const server=http.createServer((req,res)=>{if(req.url==='/'||req.url==='/index.html'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fixture);}else{res.writeHead(404);res.end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const engine=process.env.VAC_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch({headless:true});
try{
const page=await browser.newPage({viewport:{width:430,height:932},deviceScaleFactor:2,isMobile:true,hasTouch:true,reducedMotion:'no-preference'});
await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('data:')?r.continue():r.abort());
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(()=>{
 window.__plays=[];
 const animate=Element.prototype.animate;
 Element.prototype.animate=function(frames,options){
  window.__plays.push({cls:this.className?.baseVal??String(this.className),id:this.dataset?.id,frames,options});
  return animate.call(this,frames,options);
 };
});
await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'});
await page.waitForFunction(()=>!!window.__vacTest);
await page.waitForTimeout(820);
const getPlays=()=>page.evaluate(()=>window.__plays);
let initial=await getPlays();console.log('initial animation count',initial.length);
await page.evaluate(()=>{window.__plays=[];document.querySelector('[data-act=tab][data-id=la]').click();});
let plays=await getPlays();const cascade=plays.filter(x=>x.cls.includes('stop')&&x.frames[0].transform?.includes('64px'));
assert.ok(cascade.length>=2,'directional city cascade visible: '+JSON.stringify(plays));assert.deepEqual(cascade.slice(0,2).map(x=>x.options.delay),[0,48]);
const pending=await page.evaluate(()=>{let node=document.querySelector('#stops .stop');window.__vacTest.softRender();return {same:node===document.querySelector('#stops .stop'),remaining:window.__vacTest.motionRefreshDelay()};});
assert.ok(pending.same&&pending.remaining>0,'soft refresh does not interrupt entrance');
await page.waitForTimeout(820);
await page.evaluate(()=>{window.__plays=[];const card=document.querySelector('#stops .stop');card.scrollIntoView({block:'center'});card.querySelector('[data-act=stop-details]').click();});
plays=await getPlays();
const opening=plays.find(x=>x.cls.includes('stop-details-sheet'));
assert.ok(opening&&opening.frames[0].transform.includes('translate('),'real source-linked sheet pose');
assert.ok(opening.options.duration>=500);
await page.waitForTimeout(560);
await page.evaluate(()=>{window.__plays=[];document.getElementById('stop-details-close').click();});
assert.equal(await page.locator('#app .edit-sheet').count(),0,'real sheet closed immediately');
assert.equal(await page.locator('body > .vac-motion-ghost[inert]').count(),1,'inert exit visual exists');
assert.equal(await page.locator('body > .vac-motion-ghost [data-act]').count(),0,'no duplicate actionable controls');
plays=await getPlays();assert.ok(plays.some(x=>x.cls.includes('stop-details-sheet')&&x.frames.at(-1).opacity===0));
await page.waitForTimeout(560);assert.equal(await page.locator('.vac-motion-ghost').count(),0,'exit ghost removed');
await page.evaluate(()=>{window.__plays=[];const card=document.querySelector('#stops .stop');card.scrollIntoView({block:'center'});window.__vacTest.act('complete-stop',{id:card.dataset.id});});
plays=await getPlays();assert.ok(plays.some(x=>x.cls.includes('vac-motion-ticket')&&x.frames.at(-1).transform.includes('scale(.24)')),'completion ticket visible');
assert.equal(await page.locator('.vac-motion-ticket-layer .stop[data-id]').count(),0,'no extra itinerary ID in ghost');
assert.ok(plays.some(x=>x.cls.includes('city-progress-fill')&&x.options.duration>=600),'progress travels to new ratio');
await page.waitForTimeout(800);assert.equal(await page.locator('.vac-motion-ghost').count(),0);
const sizing=await page.locator('#stops .stop').evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().height)));
assert.ok(sizing.length>=2&&sizing.every(v=>v===sizing[0]),'uniform tile height after motion');
await page.evaluate(()=>{window.__plays=[];document.querySelector('[data-act=tab][data-id=sd]').click();});
plays=await getPlays();assert.ok(plays.some(x=>x.frames[0].transform?.includes('-64px')),'back direction reverses cascade');
await page.emulateMedia({reducedMotion:'reduce'});
// WebKit can deliver media preference changes asynchronously. Wait for the real
// preference and the app's animation gate, not an arbitrary 70 ms timer.
await page.waitForFunction(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches&&!window.__vacTest.motionEnabled());
await page.waitForFunction(()=>document.querySelectorAll('.vac-motion-ghost').length===0);
assert.equal(await page.locator('.vac-motion-ghost').count(),0);
await page.evaluate(()=>{window.__plays=[];document.querySelector('[data-act=tab][data-id=la]').click();document.querySelector('#stops .tile-more').click();});
assert.equal((await getPlays()).length,0,'reduced motion disables animations');
assert.deepEqual(errors,[],'no uncaught browser errors');
console.log('PASS mobile viewport: directional cascade, refresh protection, tile-to-sheet geometry, inert exit, completion/check/progress, equal sizing, reversed direction, reduced motion');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exit(1)});
