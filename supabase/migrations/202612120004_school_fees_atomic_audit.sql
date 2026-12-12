-- Make fee configuration, assessment and exemption changes atomic with audit entries.
-- Existing assessed student balances are never overwritten by schedule changes.
create or replace function public.school_fee_save_configuration(p_session text,p_term text,p_class_name text,p_fee_category text,p_amount numeric,p_actor_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_role text; v_active boolean; v_before public.school_fee_configurations%rowtype; v_saved public.school_fee_configurations%rowtype;
begin
 select role,is_active into v_role,v_active from public.profiles where id=p_actor_id;
 if coalesce(v_active,false) is not true or coalesce(v_role,'') not in ('accountant','owner','principal','headmaster') then raise exception 'You are not authorized to manage school fee configurations.'; end if;
 if length(trim(coalesce(p_session,''))) not between 4 and 20 or p_term not in ('1st Term','2nd Term','3rd Term') or length(trim(coalesce(p_class_name,''))) not between 1 and 80 or p_fee_category not in ('school_fees','examination_fee','pta_fee') or p_amount is null or p_amount<0 or p_amount>100000000 then raise exception 'Enter valid session, term, class, fee category and amount.'; end if;
 select * into v_before from public.school_fee_configurations where academic_session=p_session and term=p_term and class_name=p_class_name and fee_category=p_fee_category for update;
 insert into public.school_fee_configurations(academic_session,term,class_name,fee_category,amount_due,created_by,updated_by,updated_at) values(p_session,p_term,p_class_name,p_fee_category,p_amount,p_actor_id,p_actor_id,now())
 on conflict(academic_session,term,class_name,fee_category) do update set amount_due=excluded.amount_due,updated_by=p_actor_id,updated_at=now() returning * into v_saved;
 insert into public.school_fee_audit_logs(actor_id,action,entity_type,entity_id,before_data,after_data) values(p_actor_id,case when v_before.id is null then 'fee_configuration_created' else 'fee_configuration_updated' end,'fee_configuration',v_saved.id,case when v_before.id is null then null else to_jsonb(v_before) end,to_jsonb(v_saved));
 return to_jsonb(v_saved);
end; $$;
create or replace function public.school_fee_assess_class(p_session text,p_term text,p_class_name text,p_actor_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_role text; v_active boolean; v_config record; v_student record; v_created integer:=0; v_student_count integer:=0; v_inserted integer;
begin
 select role,is_active into v_role,v_active from public.profiles where id=p_actor_id;
 if coalesce(v_active,false) is not true or coalesce(v_role,'') not in ('accountant','owner','principal','headmaster') then raise exception 'You are not authorized to assess school fees.'; end if;
 if length(trim(coalesce(p_session,''))) not between 4 and 20 or p_term not in ('1st Term','2nd Term','3rd Term') or length(trim(coalesce(p_class_name,''))) not between 1 and 80 then raise exception 'Choose a valid class, session and term.'; end if;
 if not exists(select 1 from public.school_fee_configurations where academic_session=p_session and term=p_term and class_name=p_class_name) then raise exception 'Set the fee amounts for this class before creating student accounts.'; end if;
 for v_student in select id,admission_no,full_name,class_name from public.school_students where class_name=p_class_name and archived_at is null loop
  v_student_count:=v_student_count+1;
  for v_config in select fee_category,amount_due from public.school_fee_configurations where academic_session=p_session and term=p_term and class_name=p_class_name loop
   insert into public.school_fee_accounts(student_id,admission_no_snapshot,student_name_snapshot,class_name,academic_session,term,fee_category,amount_due,created_by,updated_by) values(v_student.id,coalesce(v_student.admission_no,''),v_student.full_name,v_student.class_name,p_session,p_term,v_config.fee_category,v_config.amount_due,p_actor_id,p_actor_id) on conflict(student_id,academic_session,term,fee_category) do nothing;
   get diagnostics v_inserted=row_count; v_created:=v_created+v_inserted;
  end loop;
 end loop;
 if v_created>0 then insert into public.school_fee_audit_logs(actor_id,action,entity_type,reason,after_data) values(p_actor_id,'class_fee_accounts_created','fee_assessment','Initial assessment for '||p_class_name||' / '||p_session||' / '||p_term,jsonb_build_object('class_name',p_class_name,'academic_session',p_session,'term',p_term,'accounts_created',v_created)); end if;
 return jsonb_build_object('created',v_created,'students',v_student_count);
end; $$;
create or replace function public.school_fee_set_exemption(p_account_id uuid,p_exempt boolean,p_reason text,p_actor_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_role text; v_active boolean; v_before public.school_fee_accounts%rowtype; v_saved public.school_fee_accounts%rowtype;
begin
 select role,is_active into v_role,v_active from public.profiles where id=p_actor_id;
 if coalesce(v_active,false) is not true or coalesce(v_role,'') not in ('accountant','owner','principal','headmaster') then raise exception 'You are not authorized to change fee exemptions.'; end if;
 if length(trim(coalesce(p_reason,'')))<5 then raise exception 'Enter a clear exemption reason (at least 5 characters).'; end if;
 select * into v_before from public.school_fee_accounts where id=p_account_id for update;
 if not found then raise exception 'The student fee account was not found.'; end if;
 if v_before.fee_category<>'school_fees' then raise exception 'Only School Fees can be exempted. Exam Fee and PTA Fee remain payable.'; end if;
 if coalesce(p_exempt,false) and not v_before.is_exempted and exists(select 1 from public.school_fee_payments where account_id=p_account_id) then raise exception 'This student already has a School Fees payment record. Exemption cannot be applied after payment history exists.'; end if;
 update public.school_fee_accounts set is_exempted=coalesce(p_exempt,false),exemption_reason=case when coalesce(p_exempt,false) then trim(p_reason) else null end,updated_by=p_actor_id,updated_at=now() where id=p_account_id returning * into v_saved;
 insert into public.school_fee_audit_logs(actor_id,action,entity_type,entity_id,reason,before_data,after_data) values(p_actor_id,case when p_exempt then 'school_fee_exempted' else 'school_fee_exemption_removed' end,'fee_account',p_account_id,trim(p_reason),to_jsonb(v_before),to_jsonb(v_saved));
 return to_jsonb(v_saved);
end; $$;
revoke all on function public.school_fee_save_configuration(text,text,text,text,numeric,uuid) from public,anon,authenticated;
revoke all on function public.school_fee_assess_class(text,text,text,uuid) from public,anon,authenticated;
revoke all on function public.school_fee_set_exemption(uuid,boolean,text,uuid) from public,anon,authenticated;
grant execute on function public.school_fee_save_configuration(text,text,text,text,numeric,uuid) to service_role;
grant execute on function public.school_fee_assess_class(text,text,text,uuid) to service_role;
grant execute on function public.school_fee_set_exemption(uuid,boolean,text,uuid) to service_role;
