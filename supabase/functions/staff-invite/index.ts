import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const clean=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
const mgmt=(r:string)=>r==="principal_junior"?"junior":r==="principal_senior"?"senior":r==="headmaster_primary"?"primary":"";
const accountant=(r:string)=>r==="accountant_primary"?"primary":r==="accountant_junior"?"junior":r==="accountant_senior"?"senior":"";
const admission=(r:string)=>r==="admission_officer_primary"?"primary":r==="admission_officer_junior"?"junior":r==="admission_officer_senior"?"senior":"";
const exam=(r:string)=>r==="exam_officer_primary"?"primary":r==="exam_officer_junior"?"junior":r==="exam_officer"||r==="exam_officer_senior"?"senior":"";
Deno.serve(async req=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="POST") return reply({error:"Method not allowed."},405);
 try{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token) return reply({error:"Your session has expired. Sign in again."},401);
  const url=Deno.env.get("SUPABASE_URL")!;
  const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||Deno.env.get("SUPABASE_SECRET_KEY");
  if(!key) return reply({error:"Server authentication is not configured."},500);
  const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:auth,error:authErr}=await admin.auth.getUser(token);
  if(authErr||!auth.user) return reply({error:"Your school account could not be verified. Sign in again."},401);
  const {data:actor,error:actorErr}=await admin.from("profiles").select("role,is_active").eq("id",auth.user.id).maybeSingle();
  if(actorErr||!actor?.is_active) return reply({error:"Your school account is not active."},403);
  const body=await req.json(), email=clean(body.email,200).toLowerCase(), fullName=clean(body.fullName,120), role=clean(body.role,50);
  const ranks:Record<string,number>={owner:100,principal:95,headmaster:90,principal_junior:85,principal_senior:85,headmaster_primary:85,exam_officer_primary:70,exam_officer_junior:70,exam_officer:70,admission_officer_primary:60,admission_officer_junior:60,admission_officer_senior:60,accountant:75,accountant_primary:75,accountant_junior:75,accountant_senior:75,teacher:10};
  if(!email.includes("@")||!fullName||!ranks[role]) return reply({error:"Enter the staff member’s full name, a valid email address and an access level."},400);
  const actorRole=String(actor.role||""), actorSection=mgmt(actorRole), global=["owner","principal","headmaster"].includes(actorRole);
  const canInviteAnotherOwner = actorRole === "owner" && role === "owner";
  if((!global&&!actorSection)||(ranks[actorRole]<=ranks[role]&&!canInviteAnotherOwner)) return reply({error:"Your role does not have permission to invite this access level."},403);
  if(actorSection&&role!=="teacher"&&(mgmt(role)||admission(role)||exam(role)||accountant(role))!==actorSection) return reply({error:"You can invite only staff for your own school section."},403);
  const inviteCode=crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(inviteCode));
  const tokenHash=Array.from(new Uint8Array(hash)).map(v=>v.toString(16).padStart(2,"0")).join("");
  const {data:invite,error:insertErr}=await admin.from("school_staff_invites").insert({email,role,token_hash:tokenHash,created_by:auth.user.id}).select("id").single();
  if(insertErr||!invite) return reply({error:"The invitation record could not be created. Please try again."},500);
  const appUrl=(Deno.env.get("APP_URL")||"https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/").replace(/\/$/,"");
const redirectTo=appUrl+"/?invite_code="+encodeURIComponent(inviteCode);
  const {error:sendErr}=await admin.auth.admin.inviteUserByEmail(email,{data:{full_name:fullName,invite_code:inviteCode},redirectTo});
  if(sendErr){
   const msg=String(sendErr.message||sendErr.code||"");
   await admin.from("school_staff_invites").delete().eq("id",invite.id);
   if(/already registered|already exists|user already/i.test(msg)) return reply({error:"This email already has a Supabase account. Ask the staff member to sign in or use password recovery."},409);
   const deliveryError=/email.*not authorized|email_address_not_authorized/i.test(msg)?"Supabase’s default email service blocks addresses outside your project team. Configure Custom SMTP.":/rate limit|too many requests|over_email_send_rate_limit|429/i.test(msg)?"Supabase’s default email limit has been reached. Configure Custom SMTP.":"Supabase could not deliver the invitation email. Check the project's SMTP settings.";
   return reply({emailed:false,email,deliveryError,joinUrl:null});
  }
  if (role === "owner") {
   const { error: auditError } = await admin.from("school_activity_audit_logs").insert({
    actor_id: auth.user.id,
    action: "staff_owner_invited",
    entity_type: "staff_invitation",
    entity_id: String(invite.id),
    details: { role: "owner", email, full_name: fullName }
   });
   if (auditError) {
    console.error("Owner invitation audit entry could not be saved:", auditError);
    return reply({emailed:true,email,joinUrl:null,auditWarning:true});
   }
  }
  return reply({emailed:true,email,joinUrl:null});
 }catch(err){console.error("Staff invitation failed:",err);return reply({error:"The invitation could not be sent. Check Supabase email settings and try again."},500);}
});
