-- Add section-specific accountant roles while preserving the existing role check and fee RPC behavior.
do $$
declare
  v_constraint record;
  v_definition text;
  v_function record;
  v_definition_fn text;
begin
  for v_constraint in
    select conname, pg_get_constraintdef(oid) as definition
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and conname = 'profiles_role_check'
  loop
    v_definition := replace(
      v_constraint.definition,
      '''accountant''',
      '''accountant'',''accountant_primary'',''accountant_junior'',''accountant_senior'''
    );
    execute format('alter table public.profiles drop constraint %I', v_constraint.conname);
    execute format('alter table public.profiles add constraint %I %s', v_constraint.conname, v_definition);
  end loop;

  -- Move the pre-existing school-wide Accountant account to Accountant Primary.
  update public.profiles set role = 'accountant_primary' where role = 'accountant';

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
    v_definition_fn := pg_get_functiondef(v_function.oid);
    v_definition_fn := replace(
      v_definition_fn,
      '''accountant''',
      '''accountant'',''accountant_primary'',''accountant_junior'',''accountant_senior'''
    );
    execute v_definition_fn;
  end loop;
end $$;
