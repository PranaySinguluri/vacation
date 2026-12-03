const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,deleteDoc,updateDoc,writeBatch,collection,getDocs}=require('firebase/firestore');
const fs=require('node:fs');
const test=require('node:test');
test('Trip wallet authorization',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-trip-wallet',firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});
 const path=(c,id)=>'trips/main/'+c+'/'+id;
 const ctx=(id,email)=>env.authenticatedContext(id,{email,email_verified:true}).firestore();
 const a=ctx('a','a@example.com'), outsider=ctx('x','x@example.com'), admin=ctx('p','singuluripranay@gmail.com');
 const e={desc:'Gas',amount:1000,paidBy:'A',split:['A','P'],date:'2026-12-24',by:'A',at:'2026-12-24T00:00:00Z'};
 try {
 await env.clearFirestore();
 await assertSucceeds(setDoc(doc(admin,path('places','guest-test')),{name:'Test stop'}));
 await assertSucceeds(getDoc(doc(outsider,path('places','guest-test'))));
 await assertFails(setDoc(doc(outsider,path('places','new')),{name:'No'}));
 await assertFails(updateDoc(doc(outsider,path('places','guest-test')),{name:'No'}));
 await assertFails(deleteDoc(doc(outsider,path('places','guest-test'))));
 for(const col of ['expenses','payments','flights','log','albums','members','deleted'])await assertFails(getDoc(doc(outsider,path(col,'private'))));
 await assertFails(setDoc(doc(outsider,path('members','x')),{person:'A'}));
 const megha=ctx('m','posinasetty.sai@gmail.com'), fake=ctx('fake','unrelated@gmail.com');
 const profile={person:'M',name:'MeghaSai',at:e.at};
 await assertSucceeds(getDoc(doc(megha,path('members','m'))));
 await assertFails(getDocs(collection(megha,'trips/main/members')));
 await assertSucceeds(setDoc(doc(megha,path('members','m')),profile));
 await assertSucceeds(getDoc(doc(megha,path('members','m'))));
 await assertSucceeds(getDocs(collection(megha,'trips/main/members')));
 await assertFails(setDoc(doc(fake,path('members','fake')),profile));
 await assertFails(setDoc(doc(megha,path('members','other')),profile));
 await assertFails(updateDoc(doc(megha,path('members','m')),{person:'P'}));
 await assertFails(setDoc(doc(ctx('p2','pranay2@gmail.com'),path('members','p2')),{...profile,person:'P'}));
 await assertSucceeds(deleteDoc(doc(admin,path('members','m'))));
 await assertSucceeds(setDoc(doc(admin,path('members','a')),{person:'A'}));
 await assertFails(updateDoc(doc(a,path('members','a')),{person:'P'}));
 await assertSucceeds(setDoc(doc(a,path('expenses','e')),e));
 await assertFails(getDoc(doc(outsider,path('expenses','e'))));
 await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),path('expenses','e'))));
 for(const bad of [{amount:-1},{amount:1.5},{by:'P'},{split:['A','A']},{split:['X']},{split:[]},{paidBy:'X'},{currency:'CAD'}]) await assertFails(setDoc(doc(a,path('expenses','bad')),{...e,...bad}));
 await assertSucceeds(setDoc(doc(admin,path('members','b')),{person:'D'}));
 const b=ctx('b','b@example.com');
 await assertSucceeds(updateDoc(doc(b,path('expenses','e')),{amount:2}));
 await assertFails(updateDoc(doc(b,path('expenses','e')),{by:'D'}));
 await assertFails(updateDoc(doc(outsider,path('expenses','e')),{amount:3}));
 await assertFails(setDoc(doc(b,path('deleted','fake')),{by:'D',at:e.at}));
 await assertSucceeds(setDoc(doc(a,path('expenses','remove')),e));
 const batch=writeBatch(b);batch.delete(doc(b,path('expenses','remove')));batch.set(doc(b,path('deleted','remove')),{by:'D',at:e.at});await assertSucceeds(batch.commit());
 await assertSucceeds(updateDoc(doc(admin,path('expenses','e')),{amount:2000}));
 const p={from:'A',to:'P',amount:100,date:e.date,by:'A',at:e.at};
 await assertSucceeds(setDoc(doc(a,path('payments','p')),p));
 await assertFails(setDoc(doc(a,path('payments','bad')),{...p,from:'P',to:'A'}));
 await assertSucceeds(updateDoc(doc(b,path('payments','p')),{amount:200}));
 await assertFails(updateDoc(doc(b,path('payments','p')),{from:'D'}));
 const pb=writeBatch(b);pb.delete(doc(b,path('payments','p')));pb.set(doc(b,path('deleted','p')),{by:'D',at:e.at});await assertSucceeds(pb.commit());
 const l={who:'A',act:'added',text:'Gas',at:e.at};
 await assertSucceeds(setDoc(doc(a,path('log','l')),l));
 await assertFails(setDoc(doc(a,path('log','bad')),{...l,who:'P'}));
 await assertFails(deleteDoc(doc(admin,path('log','l'))));
 await assertSucceeds(deleteDoc(doc(admin,path('members','a'))));
 await assertFails(getDoc(doc(a,path('expenses','e'))));
 } finally {await env.cleanup();}
});

test('Authenticated seven-traveler chat realtime integration', {timeout:180000}, async()=>{
 const {onSnapshot,query,orderBy,limit,serverTimestamp,FieldPath,disableNetwork,enableNetwork}=require('firebase/firestore');
 const assert=require('node:assert/strict');
 const env=await initializeTestEnvironment({projectId:'demo-trip-wallet',firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});
 const ids=['A','D','H','M','P','R','S'], clients={}, views={}, stops=[];
 const wait=async(fn)=>{const end=Date.now()+15000;while(!fn()){if(Date.now()>end)throw Error('Realtime snapshot timed out');await new Promise(r=>setTimeout(r,50));}};
 try{
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async c=>{for(const id of ids)await setDoc(doc(c.firestore(),'trips/main/members/test-'+id),{person:id});});
 for(const id of ids){
 const db=clients[id]=env.authenticatedContext('test-'+id,{email:id+'@example.com',email_verified:true}).firestore();
 stops.push(onSnapshot(query(collection(db,'trips/main/chat'),orderBy('at','desc'),limit(100)),snap=>{views[id]=snap.docs.map(d=>({id:d.id,...d.data()}));}));
 }
 await wait(()=>ids.every(id=>views[id]?.length===0));
 const send=(id,key,text,reply='',media)=>setDoc(doc(clients[id],'trips/main/chat/'+key),{uid:'test-'+id,by:id,text,reply,at:serverTimestamp(),...(media?{media}:{})});
 await Promise.all(ids.map(id=>assertSucceeds(send(id,'msg-'+id,'Hello '+id))));
 await wait(()=>ids.every(id=>views[id]?.length===7));
 // Every sender/reader pair, including concurrent receipts and all viewer snapshots.
 for(const sender of ids){
   const ref=id=>doc(clients[id],'trips/main/chat/msg-'+sender);
   const readers=ids.filter(id=>id!==sender);
   await assertFails(updateDoc(ref(sender),new FieldPath('seen',sender),true));
   for(const reader of readers){
     await assertFails(updateDoc(ref(reader),new FieldPath('seen',sender),true));
     await assertFails(updateDoc(ref(reader),new FieldPath('seen',reader),false));
   }
   await Promise.all(readers.map(reader=>assertSucceeds(updateDoc(ref(reader),new FieldPath('seen',reader),true))));
   await wait(()=>ids.every(viewer=>{
     const seen=views[viewer]?.find(m=>m.id==='msg-'+sender)?.seen||{};
     return Object.keys(seen).length===6&&readers.every(reader=>seen[reader]===true)&&!(sender in seen);
   }));
   for(const viewer of ids){
     const snap=await assertSucceeds(getDoc(ref(viewer)));
     assert.deepEqual(Object.keys(snap.data().seen).sort(),readers.slice().sort());
   }
   for(const reader of readers){
     await assertFails(updateDoc(ref(reader),new FieldPath('seen',reader),false));
     await assertFails(updateDoc(ref(reader),{text:'tampered'}));
   }
 }
 await disableNetwork(clients.S);
 await assertSucceeds(send('D','reply','Reply','msg-A'));
 await assertSucceeds(send('H','photo','Image','','data:image/jpeg;base64,AAAA'));
 await wait(()=>views.A?.length===9);
 await enableNetwork(clients.S);
 await wait(()=>ids.every(id=>views[id]?.length===9));
 assert.equal(views.S.find(m=>m.id==='reply').reply,'msg-A');
 assert.equal(views.S.find(m=>m.id==='photo').media,'data:image/jpeg;base64,AAAA');
 const guest=env.authenticatedContext('guest',{email:'guest@example.com',email_verified:true}).firestore();
 await assertFails(getDocs(collection(guest,'trips/main/chat')));
 await assertFails(setDoc(doc(guest,'trips/main/chat/guest'),{uid:'guest',by:'A',text:'No',reply:'',at:serverTimestamp()}));
 }finally{stops.forEach(stop=>stop());await env.cleanup();}
});
