import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Deployment trigger: the shared edge-function workflow also deploys parent-notifications.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clean = (value: unknown, max = 180) => typeof value === "string" ? value.trim().slice(0, max) : "";
const allowedRoles = ["accountant", "accountant_primary", "accountant_junior", "accountant_senior", "owner", "principal", "headmaster", "principal_junior", "principal_senior", "headmaster_primary"];
const sectionForRole = (role: string) => role === "accountant_primary" || role === "headmaster_primary" ? "primary" : role === "accountant_junior" || role === "principal_junior" ? "junior" : role === "accountant_senior" || role === "principal_senior" ? "senior" : "";
const sectionForClass = (name: string) => { const value = String(name || "").trim().toLowerCase(); return value.startsWith("primary") || value.startsWith("pri") ? "primary" : value.startsWith("js") || value.startsWith("jss") || value.startsWith("junior") ? "junior" : value.startsWith("ss") || value.startsWith("senior") ? "senior" : ""; };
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
      return reply({ error: "Only an active Accountant, Owner, Principal, Headmaster or section leader can access School Fees." }, 403);
    }

    const actorSection = sectionForRole(String(actor.role || ""));
    const classAllowed = (name: string) => !actorSection || sectionForClass(name) === actorSection;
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
      const scopedConfigurations = (configsResult.data || []).filter((row: any) => classAllowed(row.class_name));
      const scopedAccounts = (accountsResult.data || []).filter((row: any) => classAllowed(row.class_name));
      const scopedStudents = (studentsResult.data || []).filter((row: any) => classAllowed(row.class_name));
      const accountIds = scopedAccounts.map((row: any) => row.id);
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
      const accounts = scopedAccounts.map((account: any) => ({
        ...account,
        amount_paid: paidByAccount.get(account.id) || 0,
        outstanding_balance: account.is_exempted ? 0 : Math.max(0, Number(account.amount_due) - (paidByAccount.get(account.id) || 0)),
        payments: paymentsWithNames.filter((payment: any) => payment.account_id === account.id),
      }));
      return reply({ configurations: scopedConfigurations, accounts, students: scopedStudents });
    }

    if (action === "session-summary") {
      if (!session) return reply({ error: "Choose an academic session." }, 400);
      const allAccounts: any[] = [];
      for (let start = 0; ; start += 1000) {
        const { data, error } = await admin.from("school_fee_accounts")
          .select("id,class_name,fee_category,term")
          .eq("academic_session", session).order("id").range(start, start + 999);
        if (error) throw error;
        allAccounts.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      const scopedAccounts = allAccounts.filter((account: any) =>
        classAllowed(account.class_name) && categories.includes(account.fee_category) && terms.includes(account.term)
      );
      const accountById = new Map(scopedAccounts.map((account: any) => [account.id, account]));
      const accountIds = scopedAccounts.map((account: any) => account.id);
      const totals = new Map<string, number>();
      const reportSections = actorSection ? [actorSection] : ["primary", "junior", "senior"];
      for (const section of reportSections) {
        for (const feeCategory of categories) {
          for (const feeTerm of terms) totals.set(section + "|" + feeCategory + "|" + feeTerm, 0);
        }
      }
      for (let offset = 0; offset < accountIds.length; offset += 200) {
        const batch = accountIds.slice(offset, offset + 200);
        for (let start = 0; ; start += 1000) {
          const { data, error } = await admin.from("school_fee_payments")
            .select("account_id,amount_paid,voided_at")
            .in("account_id", batch).order("id").range(start, start + 999);
          if (error) throw error;
          for (const payment of data || []) {
            if (payment.voided_at) continue;
            const account: any = accountById.get(payment.account_id);
            if (!account) continue;
            const section = sectionForClass(account.class_name);
            if (!section) continue;
            const key = section + "|" + account.fee_category + "|" + account.term;
            totals.set(key, (totals.get(key) || 0) + Number(payment.amount_paid || 0));
          }
          if (!data || data.length < 1000) break;
        }
      }
      const summary = [...totals.entries()].map(([key, total]) => {
        const [section, fee_category, term] = key.split("|");
        return { section, fee_category, term, total };
      });
      return reply({ academicSession: session, summary });
    }

    if (action === "save-fee") {
      if (!session || !terms.includes(term) || !className || !categories.includes(body.feeCategory)) return reply({ error: "Complete the session, term, class and fee category." }, 400);
      if (!classAllowed(className)) return reply({ error: "You can manage fees only for your assigned school section." }, 403);
      const amount = Number(body.amountDue);
      if (!Number.isFinite(amount) || amount < 0 || amount > 100000000) return reply({ error: "Enter a valid fee amount." }, 400);
      const { data, error } = await admin.rpc("school_fee_save_configuration", { p_session: session, p_term: term, p_class_name: className, p_fee_category: body.feeCategory, p_amount: amount, p_actor_id: actorId });
      if (error) return reply({ error: error.message || "Fee amount could not be saved." }, 400);
      return reply({ saved: data });
    }

    if (action === "assess-class") {
      if (!session || !terms.includes(term) || !className) return reply({ error: "Choose a class, session and term." }, 400);
      if (!classAllowed(className)) return reply({ error: "You can assess students only in your assigned school section." }, 403);
      const { data, error } = await admin.rpc("school_fee_assess_class", { p_session: session, p_term: term, p_class_name: className, p_actor_id: actorId });
      if (error) return reply({ error: error.message || "Student fee accounts could not be assessed." }, 400);
      return reply(data);
    }

    if (action === "set-exemption") {
      const accountId = clean(body.accountId, 50);
      const reason = clean(body.reason, 500);
      if (!uuidPattern.test(accountId) || reason.length < 5) return reply({ error: "Choose the School Fees account and enter a clear exemption reason." }, 400);
      const { data: exemptionAccount, error: exemptionLookupError } = await admin.from("school_fee_accounts").select("class_name").eq("id", accountId).maybeSingle();
      if (exemptionLookupError) throw exemptionLookupError;
      if (!exemptionAccount || !classAllowed(exemptionAccount.class_name)) return reply({ error: "You can update exemptions only for students in your assigned school section." }, 403);
      const { data, error } = await admin.rpc("school_fee_set_exemption", { p_account_id: accountId, p_exempt: body.exempt === true, p_reason: reason, p_actor_id: actorId });
      if (error) return reply({ error: error.message || "The exemption could not be updated." }, 400);
      return reply({ account: data });
    }

    if (action === "record-payment") {
      const accountId = clean(body.accountId, 50);
      const amount = Number(body.amount);
      const method = clean(body.paymentMethod, 30);
      if (!uuidPattern.test(accountId)) return reply({ error: "Select a valid student fee account." }, 400);
      const { data: paymentAccount, error: paymentAccountError } = await admin.from("school_fee_accounts").select("class_name").eq("id", accountId).maybeSingle();
      if (paymentAccountError) throw paymentAccountError;
      if (!paymentAccount || !classAllowed(paymentAccount.class_name)) return reply({ error: "You can receive payments only for students in your assigned school section." }, 403);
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
      const { data: paymentRecord, error: paymentLookupError } = await admin.from("school_fee_payments").select("account_id").eq("id", paymentId).maybeSingle();
      if (paymentLookupError) throw paymentLookupError;
      if (!paymentRecord) return reply({ error: "The payment record was not found." }, 404);
      const { data: voidAccount, error: voidAccountError } = await admin.from("school_fee_accounts").select("class_name").eq("id", paymentRecord.account_id).maybeSingle();
      if (voidAccountError) throw voidAccountError;
      if (!voidAccount || !classAllowed(voidAccount.class_name)) return reply({ error: "You can void receipts only for students in your assigned school section." }, 403);
      const { data, error } = await admin.rpc("school_fee_void_payment", {
        p_payment_id: paymentId, p_reason: reason, p_actor_id: actorId,
      });
      if (error) return reply({ error: error.message || "Payment could not be voided." }, 400);
      return reply({ payment: data });
    }

    if (action === "audit-history") {
      let scopedLogs: any[] = [];
      if (!actorSection) {
        const { data, error } = await admin.from("school_fee_audit_logs").select("*")
          .order("created_at", { ascending: false }).limit(300);
        if (error) throw error;
        scopedLogs = data || [];
      } else {
        // Collect every fee entity in this actor's section before limiting audit rows.
        // This prevents other sections' recent activity from hiding this section's history.
        const sectionAccounts: any[] = [];
        for (let start = 0; ; start += 1000) {
          const { data, error } = await admin.from("school_fee_accounts").select("id,class_name")
            .order("id").range(start, start + 999);
          if (error) throw error;
          sectionAccounts.push(...(data || []).filter((row: any) => classAllowed(row.class_name)));
          if (!data || data.length < 1000) break;
        }

        const sectionConfigs: any[] = [];
        for (let start = 0; ; start += 1000) {
          const { data, error } = await admin.from("school_fee_configurations").select("id,class_name")
            .order("id").range(start, start + 999);
          if (error) throw error;
          sectionConfigs.push(...(data || []).filter((row: any) => classAllowed(row.class_name)));
          if (!data || data.length < 1000) break;
        }

        const scopedEntityIds = new Set<string>([
          ...sectionAccounts.map((row: any) => row.id),
          ...sectionConfigs.map((row: any) => row.id),
        ]);
        const scopedAccountIds = sectionAccounts.map((row: any) => row.id);
        for (let offset = 0; offset < scopedAccountIds.length; offset += 200) {
          const batch = scopedAccountIds.slice(offset, offset + 200);
          for (let start = 0; ; start += 1000) {
            const { data, error } = await admin.from("school_fee_payments").select("id")
              .in("account_id", batch).order("id").range(start, start + 999);
            if (error) throw error;
            for (const payment of data || []) scopedEntityIds.add(payment.id);
            if (!data || data.length < 1000) break;
          }
        }

        const entityIds = [...scopedEntityIds];
        const logBatches: any[][] = [];
        for (let offset = 0; offset < entityIds.length; offset += 100) {
          const batch = entityIds.slice(offset, offset + 100);
          const { data, error } = await admin.from("school_fee_audit_logs").select("*")
            .in("entity_id", batch).order("created_at", { ascending: false }).limit(300);
          if (error) throw error;
          logBatches.push(data || []);
        }
        scopedLogs = logBatches.flat()
          .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .slice(0, 300);
      }

      const actorIds = [...new Set(scopedLogs.map((log: any) => log.actor_id).filter(Boolean))];
      const { data: staffProfiles, error: staffError } = actorIds.length
        ? await admin.from("profiles").select("id,full_name").in("id", actorIds)
        : { data: [], error: null } as any;
      if (staffError) throw staffError;
      const staffNames = new Map((staffProfiles || []).map((profile: any) => [profile.id, profile.full_name || "Unknown staff"]));
      const auditLogs = scopedLogs.map((log: any) => ({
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
