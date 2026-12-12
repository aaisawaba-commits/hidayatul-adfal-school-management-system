-- School fees foundation: fee schedules, frozen student assessments, payments and audit history.
-- All writes and reads are handled by the trusted school-fees Edge Function.
-- Direct browser access is intentionally denied to anon/authenticated roles.

create sequence if not exists public.school_fee_receipt_seq;

create table if not exists public.school_fee_configurations (
  id uuid primary key default gen_random_uuid(),
  academic_session text not null check (length(trim(academic_session)) between 4 and 20),
  term text not null check (term in ('1st Term', '2nd Term', '3rd Term')),
  class_name text not null check (length(trim(class_name)) between 1 and 80),
  fee_category text not null check (fee_category in ('school_fees', 'examination_fee', 'pta_fee')),
  amount_due numeric(12,2) not null check (amount_due >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (academic_session, term, class_name, fee_category)
);

create table if not exists public.school_fee_accounts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.school_students(id) on delete restrict,
  admission_no_snapshot text not null default '',
  student_name_snapshot text not null,
  class_name text not null,
  academic_session text not null,
  term text not null check (term in ('1st Term', '2nd Term', '3rd Term')),
  fee_category text not null check (fee_category in ('school_fees', 'examination_fee', 'pta_fee')),
  amount_due numeric(12,2) not null check (amount_due >= 0),
  is_exempted boolean not null default false,
  exemption_reason text,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, academic_session, term, fee_category),
  check (not is_exempted or fee_category = 'school_fees')
);

create table if not exists public.school_fee_payments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.school_fee_accounts(id) on delete restrict,
  receipt_number text not null unique,
  amount_paid numeric(12,2) not null check (amount_paid > 0),
  payment_method text not null check (payment_method in ('cash', 'bank_transfer', 'pos', 'other')),
  payment_reference text,
  note text,
  paid_at timestamptz not null default now(),
  received_by uuid references public.profiles(id) on delete set null,
  voided_at timestamptz,
  voided_by uuid references public.profiles(id) on delete set null,
  void_reason text,
  created_at timestamptz not null default now(),
  check (
    (voided_at is null and voided_by is null and void_reason is null)
    or
    (voided_at is not null and voided_by is not null and length(trim(coalesce(void_reason, ''))) > 0)
  )
);

create table if not exists public.school_fee_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  reason text,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists school_fee_configurations_lookup_idx
  on public.school_fee_configurations(academic_session, term, class_name);
create index if not exists school_fee_accounts_student_lookup_idx
  on public.school_fee_accounts(student_id, academic_session, term);
create index if not exists school_fee_accounts_class_lookup_idx
  on public.school_fee_accounts(class_name, academic_session, term);
create index if not exists school_fee_payments_account_lookup_idx
  on public.school_fee_payments(account_id, paid_at desc);
create index if not exists school_fee_payments_receipt_lookup_idx
  on public.school_fee_payments(receipt_number);
create index if not exists school_fee_audit_logs_entity_lookup_idx
  on public.school_fee_audit_logs(entity_type, entity_id, created_at desc);

alter table public.school_fee_configurations enable row level security;
alter table public.school_fee_accounts enable row level security;
alter table public.school_fee_payments enable row level security;
alter table public.school_fee_audit_logs enable row level security;

revoke all on public.school_fee_configurations from anon, authenticated;
revoke all on public.school_fee_accounts from anon, authenticated;
revoke all on public.school_fee_payments from anon, authenticated;
revoke all on public.school_fee_audit_logs from anon, authenticated;
revoke all on sequence public.school_fee_receipt_seq from anon, authenticated;
grant all on public.school_fee_configurations to service_role;
grant all on public.school_fee_accounts to service_role;
grant all on public.school_fee_payments to service_role;
grant all on public.school_fee_audit_logs to service_role;
grant usage, select on sequence public.school_fee_receipt_seq to service_role;
