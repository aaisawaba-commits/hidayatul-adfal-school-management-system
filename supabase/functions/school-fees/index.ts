import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (value: unknown, max = 180) => typeof value === "string" ? value.trim().slice(0, max) : "";
const allowedRoles = ["accountant", "owner", "principal", "headmaster"];
const categories = ["school_fees", "examination_fee", "pta_fee"];
const terms = ["1st Term", "2nd Term", "3rd Term"];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Your session has expired. Sign in again." }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    if (!url || !serviceKey) return reply({ error: "School Fees server configuration is incomplete." }, 500);

    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Your school account could not be verified. Sign in again." }, 401);

    const actorId = authData.user.id;
    const { data: actor, error: actorError } = await admin.from("profiles")
      .select("role,is_active,full_name").eq("id", actorId).maybeSingle();
    if (actorError) throw actorError;
    if (actor?.is_active !== true || !allowedRoles.includes(String(actor.role || ""))) {
      return reply({ error: "Only an active Accountant, Owner, Principal or Headmaster can access School Fees." }, 403);
    }

    const body = await req.json();
    const action = clean(body.action, 40);
    const session = clean(body.academicSession, 20);
    const term = clean(body.term, 20);
    const className = clean(body.className, 80);

    if (action === "get-data") {
      if (!session || !terms.includes(term)) return reply({ error: "Choose an academic session and term." }, 400);
      const [configsResult, accountsResult, studentsResult] = await Promise.all([
        admin.from("school_fee_configurations").select("*")
          .eq("academic_session", session).eq("term", term).order("class_name"),
        admin.from("school_fee_accounts").select("*")
          .eq("academic_session", session).eq("term", term).order("student_name_snapshot"),
        admin.from("school_students").select("id,admission_no,full_name,class_name")
          .is("archived_at", null).order("class_name").order("full_name"),
      ]);
      if (configsResult.error) throw configsResult.error;
      if (accountsResult.error) throw accountsResult.error;
      if (studentsResult.error) throw studentsResult.error;
      const accountIds = (accountsResult.data || []).map((row: any) => row.id);
      const { data: payments, error: paymentsError } = accountIds.length
        ? await admin.from("school_fee_payments").select("id,account_id,receipt_number,amount_paid,payment_method,payment_reference,note,paid_at,received_by,voided_at,void_reason")
            .in("account_id", accountIds).order("paid_at", { ascending: false })
        : { data: [], error: null } as any;
      if (paymentsError) throw paymentsError;
      const staffIds = [...new Set([
        ...(payments || []).flatMap((payment: any) => [payment.received_by, payment.voided_by]),
      ].filter(Boolean))];
      const { data: staffProfiles, error: staffError } = staffIds.length
        ? await admin.from("profiles").select("id,full_name").in("id", staffIds)
        : { data: [], error: null } as any;
      if (staffError) throw staffError;
      const staffNames = new Map((staffProfiles || []).map((profile: any) => [profile.id, profile.full_name || "Unknown staff"]));
      const paymentsWithNames = (payments || []).map((payment: any) => ({
        ...payment,
        received_by_name: staffNames.get(payment.received_by) || "Unknown staff",
        voided_by_name: payment.voided_by ? (staffNames.get(payment.voided_by) || "Unknown staff") : null,
      }));
      const paidByAccount = new Map<string, number>();
      for (const payment of paymentsWithNames) {
        if (!payment.voided_at) paidByAccount.set(payment.account_id, (paidByAccount.get(payment.account_id) || 0) + Number(payment.amount_paid));
      }
      const accounts = (accountsResult.data || []).map((account: any) => ({
        ...account,
        amount_paid: paidByAccount.get(account.id) || 0,
        outstanding_balance: account.is_exempted ? 0 : Math.max(0, Number(account.amount_due) - (paidByAccount.get(account.id) || 0)),
        payments: paymentsWithNames.filter((payment: any) => payment.account_id === account.id),
      }));
      return reply({ configurations: configsResult.data || [], accounts, students: studentsResult.data || [] });
    }

    if (action === "save-fee") {
      if (!session || !terms.includes(term) || !className || !categories.includes(body.feeCategory)) {
        return reply({ error: "Complete the session, term, class and fee category." }, 400);
      }
      const amount = Number(body.amountDue);
      if (!Number.isFinite(amount) || amount < 0 || amount > 100000000) return reply({ error: "Enter a valid fee amount." }, 400);
      const { data: before, error: beforeError } = await admin.from("school_fee_configurations").select("*")
        .eq("academic_session", session).eq("term", term).eq("class_name", className)
        .eq("fee_category", body.feeCategory).maybeSingle();
      if (beforeError) throw beforeError;
      const { data: saved, error: saveError } = await admin.from("school_fee_configurations").upsert({
        academic_session: session, term, class_name: className, fee_category: body.feeCategory,
        amount_due: amount, updated_by: actorId, updated_at: new Date().toISOString(),
        ...(before ? {} : { created_by: actorId }),
      }, { onConflict: "academic_session,term,class_name,fee_category" }).select("*").single();
      if (saveError) throw saveError;
      const { error: auditError } = await admin.from("school_fee_audit_logs").insert({
        actor_id: actorId, action: before ? "fee_configuration_updated" : "fee_configuration_created",
        entity_type: "fee_configuration", entity_id: saved.id,
        before_data: before || null, after_data: saved,
      });
      if (auditError) throw auditError;
      return reply({ saved });
    }

    if (action === "assess-class") {
      if (!session || !terms.includes(term) || !className) return reply({ error: "Choose a class, session and term." }, 400);
      const { data: configs, error: configError } = await admin.from("school_fee_configurations")
        .select("*").eq("academic_session", session).eq("term", term).eq("class_name", className);
      if (configError) throw configError;
      if (!configs?.length) return reply({ error: "Set the fee amounts for this class before creating student accounts." }, 400);
      const { data: students, error: studentsError } = await admin.from("school_students")
        .select("id,admission_no,full_name,class_name").eq("class_name", className)
        .is("archived_at", null);
      if (studentsError) throw studentsError;
      const rows = (students || []).flatMap((student: any) => (configs || []).map((config: any) => ({
        student_id: student.id, admission_no_snapshot: student.admission_no || "",
        student_name_snapshot: student.full_name, class_name: student.class_name,
        academic_session: session, term, fee_category: config.fee_category,
        amount_due: config.amount_due, created_by: actorId, updated_by: actorId,
      })));
      if (!rows.length) return reply({ created: 0, message: "There are no active students in this class." });
      const { data: inserted, error: insertError } = await admin.from("school_fee_accounts")
        .upsert(rows, { onConflict: "student_id,academic_session,term,fee_category", ignoreDuplicates: true })
        .select("id");
      if (insertError) throw insertError;
      if (inserted?.length) {
        const { error: auditError } = await admin.from("school_fee_audit_logs").insert({
          actor_id: actorId, action: "class_fee_accounts_created", entity_type: "fee_assessment",
          reason: "Initial assessment for " + className + " / " + session + " / " + term,
          after_data: { class_name: className, academic_session: session, term, accounts_created: inserted.length },
        });
        if (auditError) throw auditError;
      }
      return reply({ created: inserted?.length || 0, students: students?.length || 0 });
    }

    if (action === "set-exemption") {
      const accountId = clean(body.accountId, 50);
      const reason = clean(body.reason, 500);
      if (!uuidPattern.test(accountId) || reason.length < 5) return reply({ error: "Choose the School Fees account and enter a clear exemption reason." }, 400);
      const { data: before, error: findError } = await admin.from("school_fee_accounts")
        .select("*").eq("id", accountId).maybeSingle();
      if (findError) throw findError;
      if (!before) return reply({ error: "The student fee account was not found." }, 404);
      if (before.fee_category !== "school_fees") return reply({ error: "Only School Fees can be exempted. Exam Fee and PTA Fee must remain payable." }, 400);
      if (body.exempt === true && !before.is_exempted) {
        const { data: priorPayments, error: paymentCheckError } = await admin.from("school_fee_payments")
          .select("id").eq("account_id", accountId).limit(1);
        if (paymentCheckError) throw paymentCheckError;
        if (priorPayments?.length) {
          return reply({ error: "This student already has a payment record for School Fees. Do not apply an exemption after payment history exists; contact the school administrator to review the account." }, 400);
        }
      }
      const exempt = body.exempt === true;
      const { data: saved, error: updateError } = await admin.from("school_fee_accounts")
        .update({ is_exempted: exempt, exemption_reason: exempt ? reason : null, updated_by: actorId, updated_at: new Date().toISOString() })
        .eq("id", accountId).select("*").single();
      if (updateError) throw updateError;
      const { error: auditError } = await admin.from("school_fee_audit_logs").insert({
        actor_id: actorId, action: exempt ? "school_fee_exempted" : "school_fee_exemption_removed",
        entity_type: "fee_account", entity_id: accountId, reason,
        before_data: before, after_data: saved,
      });
      if (auditError) throw auditError;
      return reply({ account: saved });
    }

    if (action === "record-payment") {
      const accountId = clean(body.accountId, 50);
      const amount = Number(body.amount);
      const method = clean(body.paymentMethod, 30);
      if (!uuidPattern.test(accountId)) return reply({ error: "Select a valid student fee account." }, 400);
      const { data, error } = await admin.rpc("school_fee_record_payment", {
        p_account_id: accountId, p_amount: amount, p_payment_method: method,
        p_payment_reference: clean(body.paymentReference, 120),
        p_note: clean(body.note, 500), p_actor_id: actorId,
      });
      if (error) return reply({ error: error.message || "Payment could not be recorded." }, 400);
      return reply({ payment: data });
    }

    if (action === "void-payment") {
      const paymentId = clean(body.paymentId, 50);
      const reason = clean(body.reason, 500);
      if (!uuidPattern.test(paymentId)) return reply({ error: "Select a valid payment record." }, 400);
      const { data, error } = await admin.rpc("school_fee_void_payment", {
        p_payment_id: paymentId, p_reason: reason, p_actor_id: actorId,
      });
      if (error) return reply({ error: error.message || "Payment could not be voided." }, 400);
      return reply({ payment: data });
    }

    if (action === "audit-history") {
      const { data, error } = await admin.from("school_fee_audit_logs").select("*")
        .order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      const actorIds = [...new Set((data || []).map((log: any) => log.actor_id).filter(Boolean))];
      const { data: staffProfiles, error: staffError } = actorIds.length
        ? await admin.from("profiles").select("id,full_name").in("id", actorIds)
        : { data: [], error: null } as any;
      if (staffError) throw staffError;
      const staffNames = new Map((staffProfiles || []).map((profile: any) => [profile.id, profile.full_name || "Unknown staff"]));
      const auditLogs = (data || []).map((log: any) => ({
        ...log, actor_name: staffNames.get(log.actor_id) || "Unknown staff",
      }));
      return reply({ auditLogs });
    }

    return reply({ error: "Unsupported School Fees request." }, 400);
  } catch (error) {
    console.error("School Fees request failed:", error);
    return reply({ error: error instanceof Error ? error.message : "The School Fees request could not be completed." }, 500);
  }
});
