import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source=fs.readFileSync(new URL('../supabase/functions/_shared/current-entitlement.ts',import.meta.url),'utf8');
const code=ts.transpileModule(source.replace(/^import .*;\n/gm,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
const user={id:'11111111-1111-4111-8111-111111111111'};
const expiry=new Date(Date.now()+3600000).toISOString();
const old=new Date(Date.now()-120000).toISOString();
function harness({rows=[],access={active:true,expires_at:expiry},secret=null,storeError=false}={}){
 let get,playCalls=0,commits=0;
 const admin={
  from:table=>({select:()=>({eq:()=>({eq:()=>({then:async resolve=>resolve({data:rows,error:null})}),maybeSingle:async()=>({data:table==='billing_purchase_tokens'?secret:access,error:null})})})}),
  rpc:async()=>{commits++;return {error:null}},
 };
 const context={
  SignJWT:class{},importPKCS8:async()=>{},verifyAppleJws:async()=>{},
  decryptPurchaseToken:async()=> 'test-token',googlePlayAccessToken:async()=> 'play-token',
  Deno:{env:{get:name=>name==='GOOGLE_PACKAGE_NAME'?'com.example.triz':undefined}},
  fetch:async()=>{playCalls++;return Response.json({subscriptionState:'SUBSCRIPTION_STATE_REVOKED',externalAccountIdentifiers:{obfuscatedExternalAccountId:user.id},lineItems:[{productId:'triznote_annual',expiryTime:expiry}]},{status:storeError?503:200})},
  Response,AbortSignal,Date,crypto,TextEncoder,TextDecoder,encodeURIComponent,exports:{},
 };
 vm.runInNewContext(code,context);
 get=context.exports.currentEntitlement;
 return {check:()=>get(admin,user),calls:()=>({playCalls,commits})};
}
test('missing purchase records never trust a stale active entitlement',async()=>{
 const h=harness();assert.equal((await h.check()).active,false);
});
test('an unavailable legacy token fails closed instead of granting access',async()=>{
 const h=harness({rows:[{store:'google',transaction_id:'a'.repeat(64),user_id:user.id,product_id:'triznote_annual',verified_at:old,revoked:false}]});
 await assert.rejects(h.check(),/PURCHASE_TOKEN_UNAVAILABLE/);assert.equal(h.calls().playCalls,0);
});
test('store outage fails closed during a stale purchase recheck',async()=>{
 const token='test-token';const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 const hash=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
 const h=harness({rows:[{store:'google',transaction_id:hash,user_id:user.id,product_id:'triznote_annual',verified_at:old,revoked:false}],secret:{ciphertext:'encrypted',iv:'random',user_id:user.id},storeError:true});
 await assert.rejects(h.check(),/STORE_STATUS_UNAVAILABLE/);assert.deepEqual(h.calls(),{playCalls:1,commits:0});
});
