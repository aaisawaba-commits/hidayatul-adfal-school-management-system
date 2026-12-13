-- Allow section leaders to manage School Fees through the trusted Edge Function.
-- The Edge Function already enforces each leader's section before calling these RPCs.
-- This only aligns the database RPC role allow-lists; no fee/payment data is changed.
do $$
declare
  v_function record;
  v_definition text;
begin
  for v_function in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'school_fee_save_configuration',
        'school_fee_assess_class',
        'school_fee_set_exemption',
        'school_fee_record_payment',
        'school_fee_void_payment'
      )
  loop
    v_definition := pg_get_functiondef(v_function.oid);
    v_definition := replace(
      v_definition,
      '''accountant_primary'',''accountant_junior'',''accountant_senior''',
      '''accountant_primary'',''accountant_junior'',''accountant_senior'',''principal_junior'',''principal_senior'',''headmaster_primary'''
    );
    execute v_definition;
  end loop;
end $$;
