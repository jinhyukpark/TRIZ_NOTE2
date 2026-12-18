import { SignJWT, importPKCS8 } from 'npm:jose@6.1.3';
import { verifyAppleJws } from './apple-jws.ts';
import { googlePlayAccessToken } from './google-play-auth.ts';
import { decryptPurchaseToken } from './token-vault.ts';

const maxAgeMs = 60_000;
const required = (name:string) => { const value=Deno.env.get(name); if(!value)throw Error('BILLING_NOT_CONFIGURED'); return value; };
async function getJson(url:string,bearer:string):Promise<any>{
 const response=await fetch(url,{headers:{Authorization:'Bearer '+bearer},signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('STORE_STATUS_UNAVAILABLE');
 return response.json();
}
async function appleToken():Promise<string>{
 const key=await importPKCS8(required('APPLE_PRIVATE_KEY').replace(/\\n/g,'\n'),'ES256');
 return new SignJWT({bid:required('APPLE_BUNDLE_ID')}).setProtectedHeader({alg:'ES256',kid:required('APPLE_KEY_ID'),typ:'JWT'}).setIssuer(required('APPLE_ISSUER_ID')).setAudience('appstoreconnect-v1').setIssuedAt().setExpirationTime('5m').sign(key);
}
async function refreshGoogle(admin:any,row:any,now:number){
 const {data:secret,error}=await admin.from('billing_purchase_tokens').select('ciphertext,iv,user_id').eq('token_hash',row.transaction_id).maybeSingle();
 if(error||!secret||secret.user_id!==row.user_id)throw Error('PURCHASE_TOKEN_UNAVAILABLE');
 const token=await decryptPurchaseToken(secret);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
 if(hash!==row.transaction_id)throw Error('PURCHASE_TOKEN_MISMATCH');
 const url='https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+encodeURIComponent(required('GOOGLE_PACKAGE_NAME'))+'/purchases/subscriptionsv2/tokens/'+encodeURIComponent(token);
 const state=await getJson(url,await googlePlayAccessToken());
 const item=state.lineItems?.find((x:any)=>x.productId===row.product_id);
 if(!item?.expiryTime||state.externalAccountIdentifiers?.obfuscatedExternalAccountId!==row.user_id)throw Error('STORE_IDENTITY_MISMATCH');
 const revoked=!['SUBSCRIPTION_STATE_ACTIVE','SUBSCRIPTION_STATE_IN_GRACE_PERIOD','SUBSCRIPTION_STATE_CANCELED'].includes(state.subscriptionState);
 const {error:commitError}=await admin.rpc('commit_google_subscription_status',{p_user:row.user_id,p_token_hash:row.transaction_id,p_product:row.product_id,p_expires:item.expiryTime,p_revoked:revoked,p_observed_at:new Date(now).toISOString()});
 if(commitError)throw Error('PURCHASE_COMMIT_FAILED');
}
async function refreshApple(admin:any,row:any,now:number){
 const environment=row.store_environment;
 if(!['Production','Sandbox'].includes(environment))throw Error('STORE_ENVIRONMENT_UNKNOWN');
 const host=environment==='Production'?'https://api.storekit.apple.com':'https://api.storekit-sandbox.apple.com';
 const status=await getJson(host+'/inApps/v1/subscriptions/'+encodeURIComponent(row.transaction_id),await appleToken());
 if(status.bundleId!==required('APPLE_BUNDLE_ID')||status.environment!==environment)throw Error('STORE_IDENTITY_MISMATCH');
 const items=(status.data??[]).flatMap((x:any)=>x.lastTransactions??[]).filter((x:any)=>x.originalTransactionId===row.transaction_id);
 if(items.length!==1)throw Error('STORE_IDENTITY_MISMATCH');
 const latest=await verifyAppleJws(items[0].signedTransactionInfo);
 if(latest.originalTransactionId!==row.transaction_id||latest.appAccountToken!==row.user_id||latest.productId!==row.product_id||latest.bundleId!==required('APPLE_BUNDLE_ID')||latest.environment!==environment||typeof latest.expiresDate!=='number'||!/^\d{1,40}$/.test(String(latest.transactionId)))throw Error('STORE_IDENTITY_MISMATCH');
 let expiry=latest.expiresDate;
 if(items[0].status===4&&items[0].signedRenewalInfo){
  const renewal=await verifyAppleJws(items[0].signedRenewalInfo);
  if(renewal.environment!==environment)throw Error('STORE_IDENTITY_MISMATCH');
  if(typeof renewal.gracePeriodExpiresDate==='number')expiry=renewal.gracePeriodExpiresDate;
 }
 const {error}=await admin.rpc('commit_apple_subscription_status',{p_user:row.user_id,p_original:row.transaction_id,p_latest:latest.transactionId,p_product:row.product_id,p_expires:new Date(expiry).toISOString(),p_revoked:!!latest.revocationDate||![1,4].includes(items[0].status),p_observed_at:new Date(now).toISOString(),p_environment:environment});
 if(error)throw Error('PURCHASE_COMMIT_FAILED');
}
export async function currentEntitlement(admin:any,user:any,now=Date.now()):Promise<{active:boolean;expiresAt:string|null}> {
 if(user.app_metadata?.premium_override===true)return {active:true,expiresAt:null};
 const {data:rows,error}=await admin.from('purchase_records').select('store,transaction_id,user_id,product_id,store_environment,verified_at,revoked,expires_at').eq('user_id',user.id).eq('revoked',false);
 if(error)throw Error('PURCHASE_LOOKUP_FAILED');
 if(!rows?.length)return {active:false,expiresAt:null};
 // A missing legacy token must not permit an old, unverified grant.
 const latestByProduct=new Map<string,any>();
 for(const row of rows??[]){
  const key=row.store+':'+row.product_id;
  const previous=latestByProduct.get(key);
  if(!previous||Date.parse(row.expires_at??'')>Date.parse(previous.expires_at??''))latestByProduct.set(key,row);
 }
 for(const row of latestByProduct.values()){
  if(row.store==='google'||row.store==='apple'){
   if(!row.verified_at||now-Date.parse(row.verified_at)>maxAgeMs){
    if(row.store==='google')await refreshGoogle(admin,row,now);
    else await refreshApple(admin,row,now);
   }
  }
 }
 const {data:access,error:accessError}=await admin.from('entitlements').select('active,expires_at').eq('user_id',user.id).eq('entitlement','premium').maybeSingle();
 if(accessError)throw Error('ACCESS_CHECK_FAILED');
 const expiresAt=access?.expires_at??null;
 return {active:!!access?.active&&(!expiresAt||Date.parse(expiresAt)>now),expiresAt};
}
