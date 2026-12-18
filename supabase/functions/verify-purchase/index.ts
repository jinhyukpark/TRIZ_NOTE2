import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
import { SignJWT, importPKCS8, decodeJwt } from 'npm:jose@6.1.3';
import { googlePlayAccessToken } from '../_shared/google-play-auth.ts';
import { encryptPurchaseToken } from '../_shared/token-vault.ts';

const json = (body: unknown, status = 200) => Response.json(body, { status });
const required = (name: string) => { const value = Deno.env.get(name); if (!value) throw new Error('BILLING_NOT_CONFIGURED'); return value; };
const enc = encodeURIComponent;
async function request(url: string, options: RequestInit = {}) {
 const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
 if (!response.ok) throw new Error('STORE_VERIFICATION_FAILED');
 return await response.json();
}
Deno.serve(async (req) => {
 if (req.method !== 'POST') return json({error:'METHOD_NOT_ALLOWED'},405);
 const authorization=req.headers.get('Authorization')??'';
 if(!authorization.startsWith('Bearer '))return json({error:'UNAUTHORIZED'},401);
 const admin=createClient(required('SUPABASE_URL'),required('SUPABASE_SERVICE_ROLE_KEY'));
 const {data:{user},error:authError}=await admin.auth.getUser(authorization.slice(7));
 if(authError||!user)return json({error:'UNAUTHORIZED'},401);
 try{
 const raw=await req.text(); if(raw.length>24000)return json({error:'TOO_LARGE'},413);
 const {store,productId,transactionId,purchaseToken}=JSON.parse(raw);
 if(!['apple','google'].includes(store)||typeof productId!=='string'||productId.length>200)return json({error:'INVALID_REQUEST'},400);
 const {data:product,error}=await admin.from('store_products').select('kind').eq('store',store).eq('product_id',productId).eq('active',true).single();
 if(error||!product)return json({error:'PRODUCT_NOT_CONFIGURED'},409);
 // Disabled in the deployed environment until store credentials and lifecycle tests are ready.
 if(Deno.env.get('BILLING_ENABLED')!=='true')return json({error:'BILLING_NOT_CONFIGURED'},503);
 let expires:string|null=null,revoked=false,identity:string;
 let appleOriginal:string|undefined,appleEnvironment:string|undefined,appleObservedAt:string|undefined;
 let googleObservedAt:string|undefined;
 if(store==='apple'){
   if(typeof transactionId!=='string'||!/^\d{1,40}$/.test(transactionId))return json({error:'INVALID_TRANSACTION'},400);
   const bundle=required('APPLE_BUNDLE_ID');
   const key=await importPKCS8(required('APPLE_PRIVATE_KEY').replace(/\\n/g,'\n'),'ES256');
   const token=await new SignJWT({bid:bundle}).setProtectedHeader({alg:'ES256',kid:required('APPLE_KEY_ID'),typ:'JWT'}).setIssuer(required('APPLE_ISSUER_ID')).setAudience('appstoreconnect-v1').setIssuedAt().setExpirationTime('5m').sign(key);
   // Apple directs unknown transaction IDs to Production first, then Sandbox
   // for 4040010. For an unreleased app, Production can instead return 401
   // even though the same key works in Sandbox. A Sandbox fallback remains
   // fail-closed: only an Apple-validated, matching Sandbox transaction grants.
   const production='https://api.storekit.apple.com',sandbox='https://api.storekit-sandbox.apple.com';
   const path='/inApps/v1/transactions/'+enc(transactionId);
   appleObservedAt=new Date().toISOString();
   let environment='Production',host=production;
   let response=await fetch(host+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
   if(response.status===401){
     environment='Sandbox';host=sandbox;
     response=await fetch(host+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
   }else if(response.status===404){
     const failure=await response.json().catch(()=>({}));
     if(failure.errorCode===4040010){environment='Sandbox';host=sandbox;response=await fetch(host+path,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});}
   }
   if(!response.ok)throw new Error('STORE_VERIFICATION_FAILED');
   const result=await response.json();
   // Payload is obtained DIRECTLY from authenticated Apple API over TLS, never from a client JWS.
   const tx=decodeJwt(result.signedTransactionInfo);
   if(tx.bundleId!==bundle||tx.environment!==environment||tx.productId!==productId||tx.transactionId!==transactionId)throw new Error('PURCHASE_IDENTITY_MISMATCH');
   if(product.kind==='subscription'&&tx.type!=='Auto-Renewable Subscription')throw new Error('PRODUCT_KIND_MISMATCH');
   if(product.kind==='non_consumable'&&tx.type!=='Non-Consumable')throw new Error('PRODUCT_KIND_MISMATCH');
   if(product.kind==='subscription'){
     // Only an Apple-validated transaction may reveal this generic account-link state.
     // Never disclose the original account identifier to the requesting client.
     if(typeof tx.originalTransactionId!=='string')throw new Error('PURCHASE_IDENTITY_MISMATCH');
     const {data:existing,error:lookupError}=await admin.from('purchase_records').select('user_id').eq('store','apple').eq('transaction_id',tx.originalTransactionId).maybeSingle();
     if(lookupError)throw new Error('PURCHASE_LOOKUP_FAILED');
     if(existing&&existing.user_id!==user.id)throw new Error('PURCHASE_LINKED_TO_ANOTHER_ACCOUNT');
     if(tx.appAccountToken!==user.id)throw new Error('PURCHASE_IDENTITY_MISMATCH');
     // A receipt for an old renewal isn't proof of the customer's current
     // subscription state. Apple returns the latest transaction and status.
     const status=await request(host+'/inApps/v1/subscriptions/'+enc(transactionId),{headers:{Authorization:'Bearer '+token}});
     if(status.bundleId!==bundle||status.environment!==environment)throw new Error('PURCHASE_IDENTITY_MISMATCH');
     const items=(status.data??[]).flatMap((group:{lastTransactions?:{originalTransactionId?:string,status:number,signedTransactionInfo:string,signedRenewalInfo?:string}[]})=>group.lastTransactions??[]);
     const matching=items.filter(item=>item.originalTransactionId===tx.originalTransactionId);
     if(matching.length!==1)throw new Error('PURCHASE_IDENTITY_MISMATCH');
     const latestItem=matching[0];
     const latest=decodeJwt(latestItem.signedTransactionInfo);
     if(latest.bundleId!==bundle||latest.environment!==environment||latest.productId!==productId||latest.originalTransactionId!==tx.originalTransactionId||latest.appAccountToken!==user.id||latest.type!=='Auto-Renewable Subscription')throw new Error('PURCHASE_IDENTITY_MISMATCH');
     if(typeof latest.expiresDate!=='number'||typeof latest.transactionId!=='string')throw new Error('INVALID_EXPIRY');
     let expiry=latest.expiresDate;
     if(latestItem.status===4&&latestItem.signedRenewalInfo){
       const renewal=decodeJwt(latestItem.signedRenewalInfo);
       if(typeof renewal.gracePeriodExpiresDate==='number')expiry=renewal.gracePeriodExpiresDate;
     }
     expires=new Date(expiry).toISOString();
     revoked=!!latest.revocationDate||![1,4].includes(latestItem.status);
     identity=latest.transactionId;
     appleOriginal=tx.originalTransactionId;
     appleEnvironment=environment;
   }else{
     revoked=!!tx.revocationDate;
     identity=transactionId;
   }
 }else{
   if(typeof purchaseToken!=='string'||purchaseToken.length<8||purchaseToken.length>8192)return json({error:'INVALID_TOKEN'},400);
   const accessToken=await googlePlayAccessToken();
   const base='https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+enc(required('GOOGLE_PACKAGE_NAME'))+'/purchases/';
   const sub=product.kind==='subscription';
   googleObservedAt=new Date().toISOString();
   const tx=await request(base+(sub?'subscriptionsv2/tokens/':'productsv2/tokens/')+enc(purchaseToken),{headers:{Authorization:'Bearer '+accessToken}});
   if(sub){
     const item=tx.lineItems?.find((x:{productId:string})=>x.productId===productId);
     if(!item||tx.externalAccountIdentifiers?.obfuscatedExternalAccountId!==user.id)throw new Error('PURCHASE_IDENTITY_MISMATCH');
     if(tx.subscriptionState==='SUBSCRIPTION_STATE_PENDING')throw new Error('PURCHASE_PENDING');
     if(!item.expiryTime||!Number.isFinite(Date.parse(item.expiryTime)))throw new Error('INVALID_EXPIRY');
     expires=new Date(item.expiryTime).toISOString();
     revoked=!['SUBSCRIPTION_STATE_ACTIVE','SUBSCRIPTION_STATE_IN_GRACE_PERIOD','SUBSCRIPTION_STATE_CANCELED'].includes(tx.subscriptionState);
   }else{
     const item=tx.productLineItem?.find((x:{productId:string})=>x.productId===productId);
     if(!item||tx.obfuscatedExternalAccountId!==user.id)throw new Error('PURCHASE_IDENTITY_MISMATCH');
     if(tx.purchaseStateContext?.purchaseState==='PENDING')throw new Error('PURCHASE_PENDING');
     revoked=tx.purchaseStateContext?.purchaseState!=='PURCHASED'||item.productOfferDetails?.refundableQuantity===0;
   }
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(purchaseToken));
   identity=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
 }
 const {error:commitError}=appleOriginal
  ?await admin.rpc('commit_apple_subscription_status',{p_user:user.id,p_original:appleOriginal,p_latest:identity,p_product:productId,p_expires:expires,p_revoked:revoked,p_observed_at:appleObservedAt,p_environment:appleEnvironment})
  :store==='google'&&product.kind==='subscription'
   ?await admin.rpc('commit_google_subscription_status',{p_user:user.id,p_token_hash:identity,p_product:productId,p_expires:expires,p_revoked:revoked,p_observed_at:googleObservedAt})
   :await admin.rpc('commit_verified_purchase',{p_user:user.id,p_store:store,p_transaction:identity,p_product:productId,p_expires:expires,p_revoked:revoked});
 if(commitError)throw new Error('PURCHASE_COMMIT_FAILED');
 if(store==='google'&&product.kind==='subscription'){
   const encrypted=await encryptPurchaseToken(purchaseToken);
   const {error:tokenError}=await admin.from('billing_purchase_tokens').upsert({token_hash:identity,user_id:user.id,...encrypted},{onConflict:'token_hash'});
   if(tokenError)throw new Error('PURCHASE_COMMIT_FAILED');
 }
 const {data:entitlement,error:entitlementError}=await admin.from('entitlements').select('active,expires_at').eq('user_id',user.id).eq('entitlement','premium').single();
 if(entitlementError)throw new Error('PURCHASE_COMMIT_FAILED');
 return json({verified:true,active:entitlement.active&&(!entitlement.expires_at||Date.parse(entitlement.expires_at)>Date.now()),expiresAt:entitlement.expires_at});
 }catch(error){
 const message=error instanceof Error?error.message:'VERIFICATION_FAILED';
 const safe=new Set(['BILLING_NOT_CONFIGURED','GOOGLE_BILLING_NOT_CONFIGURED','GOOGLE_WORKER_LOGIN_FAILED','GOOGLE_FEDERATION_FAILED','GOOGLE_IMPERSONATION_FAILED','STORE_VERIFICATION_FAILED','PURCHASE_IDENTITY_MISMATCH','PURCHASE_LINKED_TO_ANOTHER_ACCOUNT','PURCHASE_LOOKUP_FAILED','PRODUCT_KIND_MISMATCH','PURCHASE_PENDING','INVALID_EXPIRY','PURCHASE_COMMIT_FAILED']);
 return json({error:safe.has(message)?message:'VERIFICATION_FAILED'},message.includes('NOT_CONFIGURED')||message.startsWith('GOOGLE_')?503:400);
 }
});
