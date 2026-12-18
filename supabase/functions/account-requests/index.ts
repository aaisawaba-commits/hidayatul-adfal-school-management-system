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
  if (!/^234[789]\d{9}$/.test(digits)) return "";
  return "+" + digits;
};
const parentLoginEmail = (phone: string) => "parent-" + phone.replace(/\D/g, "") + "@parents.hidayatuladfal.school";
const hmacSha256Hex = async (value: string, secret: string) => {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(v => v.toString(16).padStart(2, "0")).join("");
};
const clientIpForRateLimit = (req: Request) =>
  (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0] || "").trim().slice(0, 100);
const isStrongParentPin = (value: string) => /^\d{8}$/.test(value) && new Set(value).size >= 4 && value !== "12345678" && value !== "87654321";
const sectionForClass = (value: string) => {
  const name = value.trim().toLowerCase();
  if (name.startsWith("primary") || name.startsWith("pri")) return "primary";
  if (name.startsWith("js") || name.startsWith("jss") || name.startsWith("junior")) return "junior";
  if (name.startsWith("ss") || name.startsWith("senior")) return "senior";
  return "";
};
const sectionForRole = (role: string) =>
  role === "principal_junior" || role === "accountant_junior" || role === "exam_officer_junior" || role === "admission_officer_junior" ? "junior" :
  role === "principal_senior" || role === "accountant_senior" || role === "exam_officer" || role === "exam_officer_senior" || role === "admission_officer_senior" ? "senior" :
  role === "headmaster_primary" || role === "accountant_primary" || role === "exam_officer_primary" || role === "admission_officer_primary" ? "primary" : "";
const globalRoles = ["owner", "principal", "headmaster"];
const leadershipRoles = ["principal_junior", "principal_senior", "headmaster_primary"];
const ranks: Record<string, number> = {
  owner: 100, principal: 95, headmaster: 90,
  principal_junior: 85, principal_senior: 85, headmaster_primary: 85,
  accountant: 75, accountant_primary: 75, accountant_junior: 75, accountant_senior: 75,
  exam_officer_primary: 70, exam_officer_junior: 70, exam_officer: 70, exam_officer_senior: 70,
  admission_officer_primary: 60, admission_officer_junior: 60, admission_officer_senior: 60,
  teacher: 10,
};
const rolesForSection = (section: string) => section === "primary"
  ? ["teacher", "accountant_primary", "exam_officer_primary", "admission_officer_primary", "headmaster_primary"]
  : section === "junior"
    ? ["teacher", "accountant_junior", "exam_officer_junior", "admission_officer_junior", "principal_junior"]
    : section === "senior"
      ? ["teacher", "accountant_senior", "exam_officer", "admission_officer_senior", "principal_senior"]
      : ["teacher"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    if (!serviceKey) return reply({ error: "Server authentication is not configured." }, 500);
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const body = await req.json();
    const action = clean(body.action, 40);

    // Public application intake deliberately creates no auth user and no active profile.
    if (action === "submit-request") {
      const fullName = clean(body.fullName, 120).replace(/\s+/g, " ");
      const email = clean(body.email, 200).toLowerCase();
      const requestedType = clean(body.requestedType, 20);
      const requestedSection = clean(body.requestedSection, 20);
      if (fullName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          !["staff", "parent"].includes(requestedType) ||
          !["primary", "junior", "senior", "all"].includes(requestedSection)) {
        return reply({ error: "Enter a valid name, email address, account type and school section." }, 400);
      }
      const clientIp = clientIpForRateLimit(req);
      if (!clientIp) return reply({ error: "Request protection is temporarily unavailable. Please try again shortly." }, 503);
      const ipHash = await hmacSha256Hex(clientIp, serviceKey);
      const { data: requestAllowed, error: rateLimitError } = await admin.rpc(
        "school_check_public_request_rate_limit",
        { p_ip_hash: ipHash },
      );
      if (rateLimitError) {
        console.error("Public account request rate limit failed:", rateLimitError);
        return reply({ error: "Request protection is temporarily unavailable. Please try again shortly." }, 503);
      }
      if (requestAllowed !== true) {
        return reply({ error: "Too many account requests have been submitted from this network. Please try again in about an hour." }, 429);
      }

      const { data: existingProfile, error: profileError } = await admin.from("profiles")
        .select("id,role,is_active").ilike("email", email).maybeSingle();
      if (profileError) return reply({ error: "The account status could not be checked. Please try again." }, 500);
      if (existingProfile) return reply({ error: "This email already has a school account. Please contact school management." }, 409);
      const { error } = await admin.from("school_account_requests").insert({
        full_name: fullName, email, requested_type: requestedType, requested_section: requestedSection,
      });
      if (error?.code === "23505") return reply({ error: "A request for this email is already waiting for approval." }, 409);
      if (error) throw error;
      return reply({ submitted: true, message: "Your account request has been submitted. School management will review it. You will receive an email if it is approved." });
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Your session has expired. Sign in again." }, 401);
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Your school account could not be verified. Sign in again." }, 401);
    const { data: actor, error: actorError } = await admin.from("profiles")
      .select("role,is_active,full_name").eq("id", authData.user.id).maybeSingle();
    if (actorError || !actor?.is_active) return reply({ error: "Your school account is not active." }, 403);

    const actorRole = String(actor.role || "");
    const isGlobal = globalRoles.includes(actorRole);
    const actorSection = sectionForRole(actorRole);
    const canApprove = isGlobal || leadershipRoles.includes(actorRole);
    const canManageLinks = canApprove || actorRole.startsWith("admission_officer_");
    const ensureRequestScope = (section: string) => {
      if (section === "all" && !isGlobal) return false;
      return isGlobal || (canApprove && actorSection === section);
    };
    const requestId = clean(body.requestId, 80);

    if (action === "list-approved-staff") {
      if (!canApprove) return reply({ error: "Only authorized school management can manage staff invitations." }, 403);
      let query = admin.from("school_account_requests")
        .select("id,full_name,email,requested_section,assigned_role,invited_at,created_at")
        .eq("status", "approved").eq("requested_type", "staff")
        .order("reviewed_at", { ascending: false });
      if (!isGlobal) query = query.eq("requested_section", actorSection);
      const { data, error } = await query;
      if (error) throw error;
      return reply({ requests: data || [] });
    }

    if (action === "resend-staff-invite") {
      if (!canApprove || !requestId) return reply({ error: "You do not have permission to manage this invitation." }, 403);
      const correctedEmail = clean(body.email, 200).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correctedEmail)) {
        return reply({ error: "Enter a valid email address." }, 400);
      }
      const { data: request, error: requestError } = await admin.from("school_account_requests")
        .select("id,full_name,email,requested_type,requested_section,status,assigned_role,invited_user_id")
        .eq("id", requestId).eq("status", "approved").maybeSingle();
      if (requestError) throw requestError;
      if (!request || request.requested_type !== "staff") return reply({ error: "Approved Staff request not found." }, 404);
      if (!ensureRequestScope(request.requested_section)) return reply({ error: "You can manage invitations only for your authorized school section." }, 403);
      if (correctedEmail === String(request.email).toLowerCase()) {
        return reply({ error: "Enter a corrected email address that is different from the original." }, 400);
      }
      const { data: existingProfile, error: profileError } = await admin.from("profiles")
        .select("id").ilike("email", correctedEmail).maybeSingle();
      if (profileError) throw profileError;
      if (existingProfile) return reply({ error: "This email already belongs to an active school account." }, 409);
      const { data: oldAuthUser, error: oldUserError } = request.invited_user_id
        ? await admin.auth.admin.getUserById(request.invited_user_id)
        : { data: { user: null }, error: null } as any;
      if (oldUserError && !String(oldUserError.message || "").toLowerCase().includes("not found")) throw oldUserError;
      if (oldAuthUser?.user && (oldAuthUser.user.email_confirmed_at || !oldAuthUser.user.user_metadata?.invite_code)) {
        return reply({ error: "This invitation has already been activated. Update the staff account email through the staff profile instead." }, 409);
      }
      const inviteCode = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inviteCode));
      const tokenHash = Array.from(new Uint8Array(digest)).map(v => v.toString(16).padStart(2, "0")).join("");
      const { data: invite, error: inviteError } = await admin.from("school_staff_invites").insert({
        email: correctedEmail, role: request.assigned_role, token_hash: tokenHash, created_by: authData.user.id,
      }).select("id").single();
      if (inviteError || !invite) return reply({ error: "The corrected invitation could not be prepared. Please try again." }, 500);
      const appUrl = (Deno.env.get("APP_URL") || "https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/").replace(/\/$/, "");
      const redirectTo = appUrl + "/?invite_code=" + encodeURIComponent(inviteCode);
      const { data: sent, error: sendError } = await admin.auth.admin.inviteUserByEmail(correctedEmail, {
        data: { full_name: request.full_name, invite_code: inviteCode }, redirectTo,
      });
      if (sendError || !sent?.user) {
        await admin.from("school_staff_invites").delete().eq("id", invite.id);
        const msg = String(sendError?.message || "");
        if (/already registered|already exists|user already/i.test(msg)) {
          return reply({ error: "This email already has a Supabase account. Ask the staff member to sign in or use password recovery." }, 409);
        }
        return reply({ error: "The new invitation email could not be sent. The original invitation remains unchanged. Check the email service and try again." }, 502);
      }
      const { error: updateError } = await admin.from("school_account_requests").update({
        email: correctedEmail, invited_user_id: sent.user.id, invited_at: new Date().toISOString(),
      }).eq("id", requestId).eq("status", "approved");
      if (updateError) {
        await admin.auth.admin.deleteUser(sent.user.id);
        await admin.from("school_staff_invites").delete().eq("id", invite.id);
        throw updateError;
      }
      if (oldAuthUser?.user?.id && oldAuthUser.user.id !== sent.user.id) {
        await admin.auth.admin.deleteUser(oldAuthUser.user.id);
      }
      return reply({ resent: true, email: correctedEmail });
    }

    if (action === "list-requests") {
      if (!canApprove) return reply({ error: "Only authorized school management can review account requests." }, 403);
      let query = admin.from("school_account_requests")
        .select("id,full_name,email,requested_type,requested_section,status,created_at")
        .eq("status", "pending").order("created_at", { ascending: true });
      if (!isGlobal) query = query.eq("requested_section", actorSection);
      const { data, error } = await query;
      if (error) throw error;
      return reply({ requests: data || [] });
    }

    if (action === "review-request") {
      if (!canApprove || !requestId) return reply({ error: "You do not have permission to review this request." }, 403);
      const decision = clean(body.decision, 20);
      if (!["approve", "reject"].includes(decision)) return reply({ error: "Choose approve or reject." }, 400);
      const { data: request, error: requestError } = await admin.from("school_account_requests")
        .select("*").eq("id", requestId).eq("status", "pending").maybeSingle();
      if (requestError) throw requestError;
      if (!request) return reply({ error: "This request is no longer pending. Refresh the list." }, 409);
      if (!ensureRequestScope(request.requested_section)) return reply({ error: "You can review requests only for your authorized school section." }, 403);
      if (String(request.email).toLowerCase() === String(authData.user.email || "").toLowerCase()) {
        return reply({ error: "You cannot approve your own account request." }, 403);
      }
      if (decision === "reject") {
        const { error } = await admin.from("school_account_requests").update({
          status: "rejected", reviewed_by: authData.user.id, reviewed_at: new Date().toISOString(),
        }).eq("id", requestId).eq("status", "pending");
        if (error) throw error;
        return reply({ reviewed: true, status: "rejected" });
      }

      let assignedRole = "";
      if (request.requested_type === "staff") {
        assignedRole = clean(body.assignedRole, 60);
        const allowed = rolesForSection(request.requested_section);
        if (!allowed.includes(assignedRole) || !ranks[assignedRole]) {
          return reply({ error: "Choose an access level that matches the requested school section." }, 400);
        }
        if (!isGlobal && sectionForRole(assignedRole) && sectionForRole(assignedRole) !== actorSection) {
          return reply({ error: "You can assign staff access only within your own section." }, 403);
        }
        if (!isGlobal && ranks[actorRole] <= ranks[assignedRole]) {
          return reply({ error: "Your role cannot assign this access level." }, 403);
        }
      } else {
        assignedRole = "parent";
      }

      if (request.requested_type === "staff") {
        const inviteCode = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inviteCode));
        const tokenHash = Array.from(new Uint8Array(digest)).map(v => v.toString(16).padStart(2, "0")).join("");
        const { data: invite, error: inviteError } = await admin.from("school_staff_invites").insert({
          email: request.email, role: assignedRole, token_hash: tokenHash, created_by: authData.user.id,
        }).select("id").single();
        if (inviteError || !invite) return reply({ error: "The staff invitation could not be prepared. Please try again." }, 500);
        const appUrl = (Deno.env.get("APP_URL") || "https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/").replace(/\/$/, "");
        const redirectTo = appUrl + "/?invite_code=" + encodeURIComponent(inviteCode);
        const { data: inviteSent, error: inviteSendError } = await admin.auth.admin.inviteUserByEmail(request.email, {
          data: { full_name: request.full_name, invite_code: inviteCode }, redirectTo,
        });
        if (inviteSendError || !inviteSent?.user) {
          await admin.from("school_staff_invites").delete().eq("id", invite.id);
          return reply({ error: "The invitation email could not be sent. The request remains pending; check the school email service and try again." }, 502);
        }
        const { error: trackedInviteError } = await admin.from("school_account_requests").update({
          invited_user_id: inviteSent.user.id, invited_at: new Date().toISOString(),
        }).eq("id", requestId).eq("status", "pending");
        if (trackedInviteError) {
          await admin.auth.admin.deleteUser(inviteSent.user.id);
          await admin.from("school_staff_invites").delete().eq("id", invite.id);
          throw trackedInviteError;
        }
      } else {
        const temporaryPassword = crypto.randomUUID() + "Aa1!";
        const { data: created, error: createError } = await admin.auth.admin.createUser({
          email: request.email, password: temporaryPassword, email_confirm: true,
          user_metadata: { full_name: request.full_name, account_type: "parent" },
        });
        if (createError || !created.user) {
          return reply({ error: "The parent account could not be created. The email may already belong to an existing account." }, 409);
        }
        const { error: profileError } = await admin.from("profiles").upsert({
          id: created.user.id, email: request.email, full_name: request.full_name, role: "parent", is_active: true,
        }, { onConflict: "id" });
        if (profileError) {
          await admin.auth.admin.deleteUser(created.user.id);
          throw profileError;
        }
        const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
        if (!anonKey) {
          await admin.from("profiles").delete().eq("id", created.user.id);
          await admin.auth.admin.deleteUser(created.user.id);
          return reply({ error: "Parent password setup email is not configured." }, 500);
        }
        const anon = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
        const appUrl = (Deno.env.get("APP_URL") || "https://aaisawaba-commits.github.io/hidayatul-adfal-school-management-system/").replace(/\/$/, "");
        const { error: resetError } = await anon.auth.resetPasswordForEmail(request.email, { redirectTo: appUrl + "/?auth=recovery" });
        if (resetError) {
          await admin.from("profiles").delete().eq("id", created.user.id);
          await admin.auth.admin.deleteUser(created.user.id);
          return reply({ error: "The parent account was rolled back because the password setup email could not be sent." }, 502);
        }
      }

      const { error: updateError } = await admin.from("school_account_requests").update({
        status: "approved", assigned_role: assignedRole, reviewed_by: authData.user.id, reviewed_at: new Date().toISOString(),
      }).eq("id", requestId).eq("status", "pending");
      if (updateError) throw updateError;
      return reply({ reviewed: true, status: "approved", assignedRole });
    }


    if (action === "reset-parent-pin") {
      if (!canManageLinks) return reply({ error: "Only authorized school management can reset Parent Portal PINs." }, 403);
      const parentId = clean(body.parentId, 80);
      const pin = clean(body.pin, 20);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parentId) || !isStrongParentPin(pin)) {
        return reply({ error: "Choose a valid Parent Account and an 8-digit PIN with at least 4 different digits. Avoid simple sequences." }, 400);
      }
      const { data: parent, error: parentError } = await admin.from("profiles")
        .select("id,email,role,is_active").eq("id", parentId).maybeSingle();
      if (parentError) throw parentError;
      if (!parent || parent.role !== "parent" || parent.is_active !== true) return reply({ error: "The selected Parent Account is not active." }, 404);
      if (!String(parent.email || "").toLowerCase().endsWith("@parents.hidayatuladfal.school")) {
        return reply({ error: "This is an email-based Parent Account. Its password must be changed through the existing email recovery process." }, 400);
      }
      if (actorSection) {
        const { data: parentLinks, error: parentLinksError } = await admin.from("school_parent_links")
          .select("student_id").eq("parent_user_id", parentId);
        if (parentLinksError) throw parentLinksError;
        const linkedStudentIds = (parentLinks || []).map((link: any) => String(link.student_id));
        const { data: linkedStudents, error: linkedStudentsError } = linkedStudentIds.length
          ? await admin.from("school_students").select("class_name").in("id", linkedStudentIds)
          : { data: [], error: null } as any;
        if (linkedStudentsError) throw linkedStudentsError;
        if (!(linkedStudents || []).some((student: any) => sectionForClass(String(student.class_name || "")) === actorSection)) {
          return reply({ error: "You can reset PINs only for parent accounts linked to students in your own section." }, 403);
        }
      }
      const { error: updateError } = await admin.auth.admin.updateUserById(parentId, { password: pin });
      if (updateError) throw updateError;
      return reply({ updated: true, message: "The Parent Portal PIN has been reset." });
    }

    if (action === "create-parent-phone") {
      if (!canManageLinks) return reply({ error: "Only authorized school management can create Parent Portal accounts." }, 403);
      const fullName = clean(body.fullName, 120).replace(/\s+/g, " ");
      const phone = normalizeNigeriaPhone(clean(body.phone, 30));
      const pin = clean(body.pin, 20);
      const studentIds = Array.isArray(body.studentIds)
        ? [...new Set(body.studentIds.map((id: unknown) => clean(id, 80)).filter(Boolean))]
        : [];
      if (fullName.length < 2 || !phone || !isStrongParentPin(pin) || !studentIds.length || studentIds.length > 20) {
        return reply({ error: "Enter the guardian name, a valid Nigerian phone number, an 8-digit PIN with at least 4 different digits, and select at least one child (maximum 20). Avoid simple PIN sequences." }, 400);
      }
      if (studentIds.some((id: string) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))) {
        return reply({ error: "The selected student list contains an invalid record." }, 400);
      }
      const email = parentLoginEmail(phone);
      const { data: existingParents, error: existingParentError } = await admin.from("profiles")
        .select("id,phone").eq("role", "parent").not("phone", "is", null);
      if (existingParentError) throw existingParentError;
      if ((existingParents || []).some((parent: any) => normalizeNigeriaPhone(String(parent.phone || "")) === phone)) {
        return reply({ error: "A Parent Portal account already uses this phone number. Find that account in Manage Parent–Child Links instead." }, 409);
      }
      const { data: emailProfile, error: emailProfileError } = await admin.from("profiles")
        .select("id").eq("email", email).maybeSingle();
      if (emailProfileError) throw emailProfileError;
      if (emailProfile) return reply({ error: "This phone login is already registered. Contact the School Owner." }, 409);
      const { data: selectedStudents, error: selectedStudentsError } = await admin.from("school_students")
        .select("id,class_name,archived_at").in("id", studentIds);
      if (selectedStudentsError) throw selectedStudentsError;
      const selected = selectedStudents || [];
      if (selected.length !== studentIds.length || selected.some((student: any) => student.archived_at)) {
        return reply({ error: "One or more selected students are missing or archived. Refresh the list and try again." }, 400);
      }
      if (actorSection && selected.some((student: any) => sectionForClass(String(student.class_name || "")) !== actorSection)) {
        return reply({ error: "You can create parent accounts only for students in your own school section." }, 403);
      }
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email, password: pin, email_confirm: true,
        user_metadata: { full_name: fullName, account_type: "parent", phone_login: true },
      });
      if (createError || !created.user) {
        const message = String(createError?.message || "");
        if (/already registered|already exists|user already/i.test(message)) {
          return reply({ error: "This phone number already has a login. Find the existing parent account or contact the School Owner." }, 409);
        }
        return reply({ error: "The Parent Portal account could not be created. Please check the details and try again." }, 400);
      }
      const newUserId = created.user.id;
      const { error: profileError } = await admin.from("profiles").upsert({
        id: newUserId, email, full_name: fullName, phone, role: "parent", is_active: true,
      }, { onConflict: "id" });
      if (profileError) {
        await admin.auth.admin.deleteUser(newUserId);
        throw profileError;
      }
      const { error: linkError } = await admin.from("school_parent_links").insert(studentIds.map((studentId: string) => ({
        parent_user_id: newUserId, student_id: studentId, linked_by: authData.user.id,
      })));
      if (linkError) {
        await admin.from("profiles").delete().eq("id", newUserId);
        await admin.auth.admin.deleteUser(newUserId);
        throw linkError;
      }
      return reply({ created: true, phone, linkedChildren: selected.length, message: "Parent Portal account created. The parent can sign in with this phone number and PIN." });
    }

    if (action === "list-deletion-history") {
      if (!isGlobal) return reply({ error: "Only the Owner, Principal or Headmaster can view account deletion history." }, 403);
      const { data, error } = await admin.from("school_account_deletion_audit")
        .select("id,account_type,deleted_account_name,deleted_account_email,deleted_account_role,deleted_account_id,actor_name,deleted_at")
        .order("deleted_at", { ascending: false }).limit(200);
      if (error) throw error;
      return reply({ history: data || [] });
    }

    if (action === "delete-account") {
      if (!isGlobal) return reply({ error: "Only the Owner, Principal or Headmaster can permanently delete accounts." }, 403);
      const targetId = clean(body.targetId, 80);
      const accountType = clean(body.accountType, 20);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId) ||
          !["staff", "parent"].includes(accountType) || body.confirmation !== "DELETE") {
        return reply({ error: "Account details or deletion confirmation are invalid." }, 400);
      }
      if (targetId === authData.user.id) return reply({ error: "You cannot delete your own signed-in account." }, 400);
      const { data: target, error: targetError } = await admin.from("profiles")
        .select("id,email,full_name,role,is_active").eq("id", targetId).maybeSingle();
      if (targetError) throw targetError;
      if (!target) return reply({ error: "The selected account was not found." }, 404);
      if (accountType === "parent" && target.role !== "parent") return reply({ error: "This account is not a Parent Account." }, 400);
      if (accountType === "staff" && (target.role === "parent" || globalRoles.includes(String(target.role || "")))) {
        return reply({ error: "This staff account is protected or belongs to a different account category." }, 403);
      }
      if (accountType === "staff") {
        const safetyChecks = await Promise.all([
          admin.from("school_staff_payroll").select("staff_name_snapshot").limit(1),
          admin.from("school_staff_expenses").select("staff_name_snapshot").limit(1),
          admin.from("school_staff_attendance").select("staff_name_snapshot").limit(1),
          admin.from("school_staff_leave").select("staff_name_snapshot").limit(1),
        ]);
        if (safetyChecks.some(check => check.error)) {
          return reply({ error: "Staff-history protection is not installed yet. Apply migration 202612170013_preserve_staff_history_on_account_deletion.sql in the production Supabase SQL Editor before deleting staff accounts. No account was deleted." }, 409);
        }
      }
      const { error: auditTableCheckError } = await admin.from("school_account_deletion_audit").select("id").limit(1);
      if (auditTableCheckError) {
        return reply({ error: "Account deletion history is not installed yet. Run migration 202612170014_account_deletion_history.sql in the production Supabase SQL Editor before deleting accounts. No account was deleted." }, 409);
      }
      const { error: deleteError } = await admin.auth.admin.deleteUser(targetId);
      if (deleteError) {
        console.error("Permanent account deletion failed:", deleteError);
        return reply({ error: "The account could not be permanently deleted. No school records were intentionally removed. Check linked records and try again." }, 409);
      }
      const { error: auditError } = await admin.from("school_account_deletion_audit").insert({
        account_type: accountType,
        deleted_account_id: targetId,
        deleted_account_name: target.full_name || "Unnamed account",
        deleted_account_email: target.email || null,
        deleted_account_role: target.role || null,
        actor_id: authData.user.id,
        actor_name: actor.full_name || authData.user.email || "School management",
      });
      if (auditError) {
        console.error("Account deletion history could not be saved:", auditError);
        return reply({ deleted: true, accountType, auditWarning: true, message: "The account was deleted, but its history entry could not be saved. Please contact technical support." });
      }
      return reply({ deleted: true, accountType, message: "The account was permanently deleted and recorded in Account Deletion History." });
    }

    if (action === "management-data") {
      if (!canManageLinks) return reply({ error: "You do not have permission to manage parent-child links." }, 403);
      const { data: parents, error: parentError } = await admin.from("profiles")
        .select("id,email,full_name,phone,is_active").eq("role", "parent").order("full_name");
      if (parentError) throw parentError;
      let studentQuery = admin.from("school_students")
        .select("id,full_name,guardian,phone,admission_no,class_name,archived_at").is("archived_at", null).order("full_name");
      if (actorSection) {
        const { data: allStudents, error: studentError } = await studentQuery;
        if (studentError) throw studentError;
        const students = (allStudents || []).filter((student: any) => sectionForClass(String(student.class_name || "")) === actorSection);
        const ids = students.map((student: any) => student.id);
        const { data: links, error: linksError } = ids.length
          ? await admin.from("school_parent_links").select("parent_user_id,student_id").in("student_id", ids)
          : { data: [], error: null } as any;
        if (linksError) throw linksError;
        // Section staff should only receive contact details for parents linked
        // to at least one student in their own section.
        const sectionParentIds = new Set((links || []).map((link: any) => String(link.parent_user_id)));
        const sectionParents = (parents || []).filter((parent: any) => sectionParentIds.has(String(parent.id)));
        return reply({
          parents: sectionParents.map((p: any) => ({ userId: p.id, fullName: p.full_name || "", email: p.email || "", phone: p.phone || "", phoneLogin: String(p.email || "").toLowerCase().endsWith("@parents.hidayatuladfal.school"), isActive: p.is_active === true })),
          students, links: links || [],
        });
      }
      const { data: students, error: studentError } = await studentQuery;
      if (studentError) throw studentError;
      const { data: links, error: linksError } = await admin.from("school_parent_links")
        .select("parent_user_id,student_id");
      if (linksError) throw linksError;
      return reply({
        parents: (parents || []).map((p: any) => ({ userId: p.id, fullName: p.full_name || "", email: p.email || "", phone: p.phone || "", phoneLogin: String(p.email || "").toLowerCase().endsWith("@parents.hidayatuladfal.school"), isActive: p.is_active === true })),
        students: students || [], links: links || [],
      });
    }

    if (action === "link-child" || action === "unlink-child") {
      if (!canManageLinks) return reply({ error: "You do not have permission to manage parent-child links." }, 403);
      const parentId = clean(body.parentId, 80);
      const studentId = clean(body.studentId, 80);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parentId) ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId)) {
        return reply({ error: "Choose a valid parent account and student." }, 400);
      }
      const { data: parent, error: parentError } = await admin.from("profiles")
        .select("id,role,is_active").eq("id", parentId).maybeSingle();
      if (parentError) throw parentError;
      if (!parent || parent.role !== "parent" || parent.is_active !== true) return reply({ error: "The selected parent account is not active." }, 404);
      const { data: student, error: studentError } = await admin.from("school_students")
        .select("id,class_name,archived_at").eq("id", studentId).maybeSingle();
      if (studentError) throw studentError;
      if (!student || student.archived_at) return reply({ error: "The selected student is unavailable." }, 404);
      if (actorSection && sectionForClass(String(student.class_name || "")) !== actorSection) {
        return reply({ error: "You can manage links only for students in your own school section." }, 403);
      }
      if (action === "link-child") {
        const { error } = await admin.from("school_parent_links").upsert({
          parent_user_id: parentId, student_id: studentId, linked_by: authData.user.id,
        }, { onConflict: "parent_user_id,student_id", ignoreDuplicates: true });
        if (error) throw error;
        return reply({ updated: true, linked: true });
      }
      const { error } = await admin.from("school_parent_links")
        .delete().eq("parent_user_id", parentId).eq("student_id", studentId);
      if (error) throw error;
      return reply({ updated: true, linked: false });
    }

    return reply({ error: "Unsupported account request." }, 400);
  } catch (error) {
    console.error("Account request operation failed:", error);
    return reply({ error: "The account request operation could not be completed. Please try again." }, 500);
  }
});
