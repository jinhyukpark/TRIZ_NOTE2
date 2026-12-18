import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source=fs.readFileSync(new URL('../supabase/functions/verify-purchase/index.ts',import.meta.url),'utf8');
const code=ts.transpileModule(source.replace(/^import .*;\n/gm,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
const owner='11111111-1111-4111-8111-111111111111';
const bundle='com.triznote.app';
const transaction={bundleId:bundle,environment:'Sandbox',productId:'triznote_annual',transactionId:'12345',originalTransactionId:'12345',appAccountToken:owner,type:'Auto-Renewable Subscription',expiresDate:Date.now()+86400000};
const latest={...transaction,transactionId:'12346'};

function harness({productionStatus=404,productionError=4040010,sandboxStatus=200,status=1,latestOverride={},grace=false,priorOwner=null}={}){
 let handler;const requests=[],commits=[];
 const admin={
  auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},
  from:table=>{const chain={select:()=>chain,eq:()=>chain,maybeSingle:async()=>({data:table==='purchase_records'&&priorOwner?{user_id:priorOwner}:null,error:null}),single:async()=>({data:table==='store_products'?{kind:'subscription'}:{active:status===1||status===4,expires_at:new Date(Date.now()+86400000).toISOString()},error:null})};return chain;},
  rpc:async(_name,args)=>{commits.push(args);return {error:null};},
 };
 class SignJWT{setProtectedHeader(){return this;}setIssuer(){return this;}setAudience(){return this;}setIssuedAt(){return this;}setExpirationTime(){return this;}async sign(){return 'server-token';}}
 const response=(body,statusCode=200)=>Response.json(body,{status:statusCode});
 const context={
  Deno:{env:{get:name=>({BILLING_ENABLED:'true',APPLE_BUNDLE_ID:bundle,APPLE_PRIVATE_KEY:'key',APPLE_KEY_ID:'kid',APPLE_ISSUER_ID:'issuer',SUPABASE_URL:'https://example.com',SUPABASE_SERVICE_ROLE_KEY:'service'})[name]},serve:f=>{handler=f;}},
  createClient:()=>admin,SignJWT,importPKCS8:async()=>({}),decodeJwt:JSON.parse,
  fetch:async url=>{requests.push(url);if(url.includes('/transactions/')){
   if(url.includes('api.storekit.apple.com'))return response({errorCode:productionError},productionStatus);
   return sandboxStatus===200?response({signedTransactionInfo:JSON.stringify(transaction)}):response({errorCode:4010000},sandboxStatus);
  }
  if(url.includes('/subscriptions/'))return response({bundleId:bundle,environment:url.includes('sandbox')?'Sandbox':'Production',data:[{lastTransactions:[{originalTransactionId:'12345',status,signedTransactionInfo:JSON.stringify({...latest,...latestOverride}),signedRenewalInfo:JSON.stringify({gracePeriodExpiresDate:Date.now()+2*86400000})}]}]});
  throw Error('Unexpected URL');},
  Response,Request,URL,URLSearchParams,AbortSignal,crypto,TextEncoder,Date,
 };
 vm.runInNewContext(code,context);
 return {requests,commits,call:()=>handler(new Request('https://example.com/verify',{method:'POST',headers:{Authorization:'Bearer test'},body:JSON.stringify({store:'apple',productId:'triznote_annual',transactionId:'12345'})}))};
}

test('TestFlight transaction falls back to Sandbox only for Apple 4040010 and uses latest renewal',async()=>{
 const h=harness();const response=await h.call();
 assert.equal(response.status,200);
 assert.equal((await response.json()).active,true);
 assert.equal(h.requests.length,3);
 assert.match(h.requests[0],/^https:\/\/api\.storekit\.apple\.com\/inApps\/v1\/transactions\/12345$/);
 assert.match(h.requests[1],/^https:\/\/api\.storekit-sandbox\.apple\.com\/inApps\/v1\/transactions\/12345$/);
 assert.equal(h.commits[0].p_original,'12345');
 assert.equal(h.commits[0].p_latest,'12346');
 assert.equal(h.commits[0].p_revoked,false);
});
test('unreleased-app production 401 falls back to Apple-validated Sandbox transaction',async()=>{
 const h=harness({productionStatus:401,productionError:4010000});
 assert.equal((await h.call()).status,200);
 assert.equal(h.requests.length,3);
 assert.equal(h.commits[0].p_environment,'Sandbox');
});
test('Apple authorization failure in both environments does not grant access',async()=>{
 const h=harness({productionStatus:401,productionError:4010000,sandboxStatus:401});
 assert.equal((await h.call()).status,400);
 assert.equal(h.requests.length,2);
 assert.equal(h.commits.length,0);
});
test('expired subscription status and mismatched Apple account do not grant access',async()=>{
 const expired=harness({status:2});assert.equal((await expired.call()).status,200);assert.equal(expired.commits[0].p_revoked,true);
 const other=harness({latestOverride:{appAccountToken:'other-account'}});assert.equal((await other.call()).status,400);assert.equal(other.commits.length,0);
});
test('Apple-verified purchase linked to another app account returns a distinct safe error',async()=>{
 const h=harness({priorOwner:'22222222-2222-4222-8222-222222222222'});
 const response=await h.call();
 assert.equal(response.status,400);
 assert.deepEqual(await response.json(),{error:'PURCHASE_LINKED_TO_ANOTHER_ACCOUNT'});
 assert.equal(h.commits.length,0);
});
test('billing grace period uses Apple grace expiry',async()=>{
 const h=harness({status:4,grace:true});assert.equal((await h.call()).status,200);
 assert.equal(h.commits[0].p_revoked,false);
 assert.ok(Date.parse(h.commits[0].p_expires)>Date.now()+86400000);
});
