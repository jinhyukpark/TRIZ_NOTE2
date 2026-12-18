import {createClient} from 'npm:@supabase/supabase-js@2.116.0';
import {currentEntitlement} from '../_shared/current-entitlement.ts';
Deno.serve(async req=>{
 if(req.method!=='POST')return Response.json({error:'METHOD_NOT_ALLOWED'},{status:405});
 const jwt=req.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
 if(!jwt)return Response.json({error:'UNAUTHORIZED'},{status:401});
 try{
  const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await admin.auth.getUser(jwt);
  if(error||!user||user.is_anonymous)return Response.json({error:'UNAUTHORIZED'},{status:401});
  const access=await currentEntitlement(admin,user);
  return Response.json(access,{headers:{'Cache-Control':'no-store'}});
 }catch{
  return Response.json({error:'ACCESS_CHECK_FAILED'},{status:503,headers:{'Cache-Control':'no-store'}});
 }
});
