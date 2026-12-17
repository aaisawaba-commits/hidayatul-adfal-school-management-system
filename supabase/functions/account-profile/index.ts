import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const normalizeNigeriaPhone = (value: string) => {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) digits = "234" + digits.slice(1);
  else if (digits.length === 10) digits = "234" + digits;
  return /^234[789]\d{9}$/.test(digits) ? "+" + digits : "";
};
const phoneLoginEmail = (phone: string) => "parent-" + phone.replace(/\D/g, "") + "@parents.hidayatuladfal.school";
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Your session has expired. Sign in again." }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!serviceKey || !anonKey) return reply({ error: "Account security is not configured on the server." }, 500);
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    const authUser = authData.user;
    if (authError || !authUser) return reply({ error: "Your session could not be verified. Sign in again." }, 401);

    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("id,email,full_name,phone,role,is_active").eq("id", authUser.id).maybeSingle();
    if (profileError || !profile?.is_active) return reply({ error: "Your active school account could not be verified." }, 403);

    const body = await req.json();
    const currentPassword = clean(body.currentPassword, 200);
    const fullName = clean(body.fullName, 120).replace(/\s+/g, " ");
    const requestedEmail = clean(body.email, 200).toLowerCase();
    const requestedPhone = clean(body.phone, 30);
    const newPassword = clean(body.newPassword, 200);
    if (!currentPassword) return reply({ error: "Enter your current password to confirm these changes." }, 400);
    if (fullName.length < 2) return reply({ error: "Enter a valid full name." }, 400);
    if (requestedEmail && !validEmail(requestedEmail) && !requestedEmail.endsWith("@parents.hidayatuladfal.school")) {
      return reply({ error: "Enter a valid email address." }, 400);
    }
    if (requestedPhone.length > 30) return reply({ error: "Phone number must be 30 characters or fewer." }, 400);
    if (newPassword && newPassword.length < 8) return reply({ error: "A new password must contain at least 8 characters." }, 400);

    const verifier = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error: verifyError } = await verifier.auth.signInWithPassword({
      email: authUser.email || "",
      password: currentPassword,
    });
    if (verifyError) return reply({ error: "Your current password is incorrect. No account changes were made." }, 401);

    const phoneLogin = authUser.user_metadata?.phone_login === true && profile.role === "parent";
    let normalizedPhone = requestedPhone ? normalizeNigeriaPhone(requestedPhone) : "";
    if (requestedPhone && !normalizedPhone) return reply({ error: "Enter a valid Nigerian phone number." }, 400);

    const nextPhone = requestedPhone ? normalizedPhone : String(profile.phone || "");
    const nextEmail = requestedEmail || (phoneLogin ? String(authUser.user_metadata?.contact_email || "") : String(authUser.email || profile.email || ""));
    const authUpdates: any = {
      user_metadata: {
        ...(authUser.user_metadata || {}),
        full_name: fullName,
        ...(phoneLogin ? { contact_email: requestedEmail || authUser.user_metadata?.contact_email || "" } : {}),
      },
    };
    if (newPassword) authUpdates.password = newPassword;
    if (phoneLogin && requestedPhone) authUpdates.email = phoneLoginEmail(normalizedPhone);
    else if (!phoneLogin && requestedEmail && requestedEmail !== authUser.email) {
      authUpdates.email = requestedEmail;
      authUpdates.email_confirm = true;
    }

    const nextProfileEmail = phoneLogin
      ? (requestedEmail || (requestedPhone ? phoneLoginEmail(normalizedPhone) : profile.email))
      : (requestedEmail || profile.email || authUser.email);
    const { error: profileUpdateError } = await admin.from("profiles").update({
      full_name: fullName,
      email: nextProfileEmail,
      phone: nextPhone || null,
    }).eq("id", authUser.id);
    if (profileUpdateError) throw profileUpdateError;

    const { data: updatedAuth, error: authUpdateError } = await admin.auth.admin.updateUserById(authUser.id, authUpdates);
    if (authUpdateError) {
      await admin.from("profiles").update({
        full_name: profile.full_name,
        email: profile.email,
        phone: profile.phone,
      }).eq("id", authUser.id);
      throw authUpdateError;
    }

    return reply({
      updated: true,
      fullName,
      email: phoneLogin ? (requestedEmail || "") : (requestedEmail || authUser.email || ""),
      loginEmail: updatedAuth.user?.email || authUser.email || "",
      phone: nextPhone,
      passwordChanged: Boolean(newPassword),
      message: "Your account details have been updated.",
    });
  } catch (error) {
    console.error("Account profile update failed:", error);
    const message = error instanceof Error ? error.message : "The account could not be updated.";
    if (/already been registered|already exists|duplicate/i.test(message)) {
      return reply({ error: "That email address or phone number is already linked to another account." }, 409);
    }
    return reply({ error: "The account update could not be completed. Please check your details and try again." }, 500);
  }
});
