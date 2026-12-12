-- Atomic payment and void operations for School Fees.
-- These SECURITY DEFINER RPCs are called only by the trusted school-fees Edge Function.

create or replace function public.school_fee_record_payment(
  p_account_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_payment_reference text,
  p_note text,
  p_actor_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_role text;
  v_actor_active boolean;
  v_account public.school_fee_accounts%rowtype;
  v_paid numeric(12,2);
  v_outstanding numeric(12,2);
  v_payment public.school_fee_payments%rowtype;
  v_receipt text;
begin
  select role, is_active into v_actor_role, v_actor_active
  from public.profiles where id = p_actor_id;
  if coalesce(v_actor_active, false) is not true
     or v_actor_role not in ('accountant','owner','principal','headmaster') then
    raise exception 'You are not authorized to receive school fee payments.';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter a payment amount greater than zero.';
  end if;
  if p_payment_method not in ('cash','bank_transfer','pos','other') then
    raise exception 'Choose a valid payment method.';
  end if;

  select * into v_account
  from public.school_fee_accounts
  where id = p_account_id
  for update;
  if not found then raise exception 'The student fee account was not found.'; end if;
  if v_account.is_exempted then raise exception 'This fee account is exempted and cannot receive payment.'; end if;

  select coalesce(sum(amount_paid),0) into v_paid
  from public.school_fee_payments
  where account_id = p_account_id and voided_at is null;
  v_outstanding := v_account.amount_due - v_paid;
  if p_amount > v_outstanding then
    raise exception 'Payment exceeds the outstanding balance of %.', v_outstanding;
  end if;

  v_receipt := 'HAF-' || to_char(now() at time zone 'Africa/Lagos','YYYYMMDD') || '-' ||
    lpad(nextval('public.school_fee_receipt_seq')::text, 6, '0');

  insert into public.school_fee_payments(
    account_id, receipt_number, amount_paid, payment_method,
    payment_reference, note, received_by
  ) values (
    p_account_id, v_receipt, p_amount, p_payment_method,
    nullif(trim(coalesce(p_payment_reference,'')), ''),
    nullif(trim(coalesce(p_note,'')), ''), p_actor_id
  ) returning * into v_payment;

  insert into public.school_fee_audit_logs(
    actor_id, action, entity_type, entity_id, reason, before_data, after_data
  ) values (
    p_actor_id, 'payment_recorded', 'payment', v_payment.id,
    null,
    jsonb_build_object('outstanding_before', v_outstanding),
    to_jsonb(v_payment) || jsonb_build_object('outstanding_after', v_outstanding - p_amount)
  );

  return jsonb_build_object(
    'payment_id', v_payment.id,
    'receipt_number', v_payment.receipt_number,
    'amount_paid', v_payment.amount_paid,
    'outstanding_balance', v_outstanding - p_amount,
    'paid_at', v_payment.paid_at
  );
end;
$$;

create or replace function public.school_fee_void_payment(
  p_payment_id uuid,
  p_reason text,
  p_actor_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_role text;
  v_actor_active boolean;
  v_payment public.school_fee_payments%rowtype;
begin
  select role, is_active into v_actor_role, v_actor_active
  from public.profiles where id = p_actor_id;
  if coalesce(v_actor_active, false) is not true
     or v_actor_role not in ('accountant','owner','principal','headmaster') then
    raise exception 'You are not authorized to void school fee payments.';
  end if;
  if length(trim(coalesce(p_reason,''))) < 5 then
    raise exception 'Enter a clear reason (at least 5 characters) for voiding this payment.';
  end if;

  select * into v_payment
  from public.school_fee_payments
  where id = p_payment_id
  for update;
  if not found then raise exception 'The payment record was not found.'; end if;
  if v_payment.voided_at is not null then raise exception 'This payment has already been voided.'; end if;

  update public.school_fee_payments
  set voided_at = now(), voided_by = p_actor_id, void_reason = trim(p_reason)
  where id = p_payment_id
  returning * into v_payment;

  insert into public.school_fee_audit_logs(
    actor_id, action, entity_type, entity_id, reason, before_data, after_data
  ) values (
    p_actor_id, 'payment_voided', 'payment', v_payment.id, trim(p_reason),
    jsonb_build_object('voided_at', null, 'amount_paid', v_payment.amount_paid),
    to_jsonb(v_payment)
  );

  return jsonb_build_object('payment_id', v_payment.id, 'receipt_number', v_payment.receipt_number, 'voided_at', v_payment.voided_at);
end;
$$;

revoke all on function public.school_fee_record_payment(uuid,numeric,text,text,text,uuid) from public, anon, authenticated;
revoke all on function public.school_fee_void_payment(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.school_fee_record_payment(uuid,numeric,text,text,text,uuid) to service_role;
grant execute on function public.school_fee_void_payment(uuid,text,uuid) to service_role;
