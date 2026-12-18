import React,{useEffect,useRef,useState} from 'react';
import {View,ScrollView,Platform} from 'react-native';
import Text from '../ContentText';
import {useIAP,getAvailablePurchases,finishTransaction,type Purchase,type ProductOrSubscription,ErrorCode} from 'expo-iap';
import {s} from '../theme';
import {Button} from '../components';
import {supabase} from '../lib/supabase';
import {useLanguage} from '../i18n';
import LegalLinks,{ManageSubscription,useLegalLink} from '../LegalLinks';
import {releaseConfig,isPublicHttps} from '../lib/releaseConfig';
import {annualPlan} from '../lib/annualPlan';
import {useSubscription,subscriptionChanged} from '../lib/useSubscription';
import {complianceCopy as copy} from '../locales/compliance';
const enabled=process.env.EXPO_PUBLIC_IAP_ENABLED==='true';
const annualId=Platform.OS==='ios'?releaseConfig.appleAnnual:releaseConfig.googleAnnual;
export default function Store({userId}:{userId:string}){
 const {t,locale}=useLanguage();
 if(!enabled)return <ScrollView contentContainerStyle={s.page}><Text style={s.title}>{t('결제 및 이용권')}</Text><Text style={s.heading}>{copy.annual[locale]}</Text><Text style={s.text}>{copy.benefits[locale]}</Text><Text style={s.muted}>{t('스토어 상품과 서버 검증 설정 후 구매할 수 있습니다.')}</Text><ManageSubscription/><LegalLinks/></ScrollView>;
 return <ConnectedStore userId={userId}/>;
}
function ConnectedStore({userId}:{userId:string}){
 const{t,locale}=useLanguage(),[catalog,setCatalog]=useState<string[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[linked,setLinked]=useState(false);
 const open=useLegalLink();
 const subscription=useSubscription(userId);
 const inFlight=useRef(new Map<string,Promise<void>>());
 function showFailure(reason:unknown){
  if(reason instanceof Error&&reason.message==='PURCHASE_LINKED_TO_ANOTHER_ACCOUNT'){setLinked(true);setError('');}
  else setError(copy.failed[locale]);
 }
 function verify(purchase:Purchase):Promise<void>{
  if(purchase.purchaseState!=='purchased'){setMessage(copy.pending[locale]);return Promise.resolve();}
  const existing=inFlight.current.get(purchase.id);if(existing)return existing;
  const job=(async()=>{
   const {data,error}=await supabase.functions.invoke('verify-purchase',{body:{store:Platform.OS==='ios'?'apple':'google',productId:purchase.productId,transactionId:purchase.id,purchaseToken:purchase.purchaseToken}});
   if(error){
    const context=(error as {context?:{json?:()=>Promise<unknown>}}).context;
    const body=await context?.json?.().catch(()=>null) as {error?:string}|null|undefined;
    if(body?.error==='PURCHASE_LINKED_TO_ANOTHER_ACCOUNT')throw new Error(body.error);
    throw new Error(copy.failed[locale]);
   }
   if(!data?.verified)throw new Error(copy.failed[locale]);
   await finishTransaction({purchase,isConsumable:false});
   await subscription.refresh();subscriptionChanged();setMessage(data.active?copy.verified[locale]:copy.inactive[locale]);
  })().finally(()=>inFlight.current.delete(purchase.id));
  inFlight.current.set(purchase.id,job);return job;
 }
 const iap=useIAP({onPurchaseSuccess:p=>{setBusy(true);setMessage('');void verify(p).catch(showFailure).finally(()=>setBusy(false));},onPurchaseError:e=>{setBusy(false);setMessage('');if(e.code===ErrorCode.UserCancelled)setMessage(copy.purchaseCancelled[locale]);else setError(`${copy.failed[locale]} (${e.code||'STORE_ERROR'})`);},onError:e=>{setBusy(false);setMessage('');setError(`${copy.failed[locale]} (${(e as Error&{code?:string}).code||'STORE_ERROR'})`);}});
 useEffect(()=>{let live=true;void supabase.from('store_products').select('product_id').eq('kind','subscription').eq('store',Platform.OS==='ios'?'apple':'google').eq('product_id',annualId).eq('active',true).then(({data,error})=>{if(live){if(error)setError(copy.failed[locale]);else setCatalog((data??[]).map(x=>x.product_id));}});return()=>{live=false}},[]);
 useEffect(()=>{if(iap.connected&&catalog.length)void iap.fetchProducts({skus:catalog,type:'subs'}).catch(()=>setError(copy.failed[locale]));},[iap.connected,catalog]);
 async function buy(p:ProductOrSubscription){
  if(busy)return;setBusy(true);setError('');setMessage('');setLinked(false);
  try{
   const plan=annualPlan(p,annualId,releaseConfig.googleBasePlan);if(!plan)throw Error();
   // Authoritative lookup before purchase prevents another purchase while already entitled.
   if(await subscription.refresh()){setMessage(copy.active[locale]);return;}
   setMessage(copy.purchaseOpening[locale]);
   let timer:ReturnType<typeof setTimeout>|undefined;
   try{
    const delayed=Symbol('purchase-delayed');
    const outcome=await Promise.race([
     iap.requestPurchase({type:'subs',request:{apple:{sku:p.id,appAccountToken:userId},google:{skus:[p.id],obfuscatedAccountId:userId,subscriptionOffers:plan.token?[{sku:p.id,offerToken:plan.token}]:[]}}}),
     new Promise<typeof delayed>(resolve=>{timer=setTimeout(()=>resolve(delayed),45000);})
    ]);
    if(outcome===delayed)setMessage(copy.purchaseDelayed[locale]);
   }finally{if(timer)clearTimeout(timer);}
  }catch(e){setMessage('');const code=(e as {code?:string}).code;if(code===ErrorCode.UserCancelled)setMessage(copy.purchaseCancelled[locale]);else setError(`${copy.failed[locale]} (${code||'PURCHASE_REQUEST_FAILED'})`);}finally{setBusy(false);}
 }
 async function restore(){
  setBusy(true);setError('');setMessage('');setLinked(false);
  try{await iap.restorePurchases();const purchases=(await getAvailablePurchases()).filter(p=>p.productId===annualId);for(const p of purchases)await verify(p);await subscription.refresh();setMessage(t(purchases.length?'구매 복원이 완료되었습니다.':'구매 내역이 없습니다.'));}
  catch(e){showFailure(e);}finally{setBusy(false);}
 }
 const products=iap.subscriptions.filter(p=>catalog.includes(p.id)&&annualPlan(p,annualId,releaseConfig.googleBasePlan));
 const legalReady=[releaseConfig.privacy,releaseConfig.terms,releaseConfig.support,releaseConfig.deletion].every(isPublicHttps);
 return <ScrollView contentContainerStyle={s.page}>
  <Text style={s.title}>{copy.annual[locale]}</Text><Text style={s.text}>{copy.benefits[locale]}</Text>
  {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}{!!message&&<Text style={s.text}>{message}</Text>}
  {linked&&<View style={s.card}><Text accessibilityRole="alert" style={s.error}>{copy.linkedPurchase[locale]}</Text><Button secondary title={copy.switchAccount[locale]} onPress={()=>void supabase.auth.signOut({scope:'local'})}/><Button secondary title={copy.support[locale]} onPress={()=>void open(releaseConfig.support)}/></View>}
  {subscription.error&&<Text style={s.error}>{copy.failed[locale]}</Text>}
  {subscription.active&&<View style={s.card}><Text style={s.heading}>{subscription.override?copy.testAccess[locale]:copy.active[locale]}</Text><Text style={s.text}>{subscription.override?copy.testAccessNoExpiry[locale]:`${copy.expiry[locale]}: ${new Date(subscription.expires!).toLocaleDateString(locale)}`}</Text></View>}
  {!subscription.active&&!products.length&&<Text style={s.muted}>{copy.noAnnual[locale]}</Text>}
  {!subscription.active&&products.map(p=><View key={p.id} style={s.card}><Text style={s.heading}>{p.title}</Text><Text style={s.title}>{annualPlan(p,annualId,releaseConfig.googleBasePlan)!.price}</Text><Text style={s.text}>{copy.annual[locale]}</Text><Text style={s.text}>{copy.renewal[locale]}</Text><Button disabled={busy||!iap.connected||subscription.loading||subscription.error||!legalReady} title={copy.subscribe[locale]} onPress={()=>void buy(p)}/></View>)}
  {!legalReady&&<Text style={s.muted}>{copy.unavailable[locale]}</Text>}
  <Button disabled={busy||!iap.connected} secondary title={t('구매 복원')} onPress={()=>void restore()}/><ManageSubscription/><LegalLinks/>
 </ScrollView>;
}
