-- Daily report emails: recipients, run log, token-protected data function for the scheduler
create table app_secrets (key text primary key, hash text not null);
alter table app_secrets enable row level security;

create table report_recipients (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  active boolean not null default true,
  created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create unique index report_recipients_uniq on report_recipients (business_id, lower(email));
create index on report_recipients (created_by);
create table report_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  report_date date not null, status text not null check (status in ('sent','partial','failed')),
  detail text, sent_to int not null default 0, created_at timestamptz not null default now(),
  unique (business_id, report_date)
);
alter table report_recipients enable row level security; alter table report_runs enable row level security;
create policy r_rr on report_recipients for select using (member_role(business_id) = 'owner');
create policy r_rruns on report_runs for select using (member_role(business_id) = 'owner');

create function add_report_recipient(p_business uuid, p_email text) returns void language plpgsql security definer set search_path=public as $$
begin
  if member_role(p_business) <> 'owner' then raise exception 'only the owner can change report recipients'; end if;
  if trim(p_email) !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'that does not look like an email address'; end if;
  insert into report_recipients(business_id,email,created_by) values (p_business,lower(trim(p_email)),auth.uid())
    on conflict (business_id, lower(email)) do update set active=true;
  insert into audit_logs(business_id,user_id,action,record_type,new_value) values (p_business,auth.uid(),'report_recipient_added','report_recipients',jsonb_build_object('email',lower(trim(p_email))));
end $$;
create function set_report_recipient(p_id uuid, p_active boolean) returns void language plpgsql security definer set search_path=public as $$
declare r report_recipients;
begin
  select * into r from report_recipients where id=p_id;
  if not found then raise exception 'unknown recipient'; end if;
  if member_role(r.business_id) <> 'owner' then raise exception 'only the owner can change report recipients'; end if;
  update report_recipients set active=p_active where id=p_id;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value) values (r.business_id,auth.uid(),'report_recipient_changed','report_recipients',p_id,jsonb_build_object('email',r.email,'active',p_active));
end $$;
create function remove_report_recipient(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare r report_recipients;
begin
  select * into r from report_recipients where id=p_id;
  if not found then raise exception 'unknown recipient'; end if;
  if member_role(r.business_id) <> 'owner' then raise exception 'only the owner can change report recipients'; end if;
  delete from report_recipients where id=p_id;
  insert into audit_logs(business_id,user_id,action,record_type,old_value) values (r.business_id,auth.uid(),'report_recipient_removed','report_recipients',jsonb_build_object('email',r.email));
end $$;

create function _daily_report_data(p_business uuid, p_date date) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_from timestamptz := (p_date::timestamp at time zone 'Africa/Nairobi'); v_to timestamptz := ((p_date+1)::timestamp at time zone 'Africa/Nairobi'); r jsonb;
begin
  select jsonb_build_object(
    'business_id', b.id, 'business_name', b.name, 'date', p_date,
    'revenue', coalesce((select sum(total) from sales where business_id=b.id and status='confirmed' and created_at>=v_from and created_at<v_to),0),
    'sale_count', (select count(*) from sales where business_id=b.id and status='confirmed' and created_at>=v_from and created_at<v_to),
    'cancelled_count', (select count(*) from sales where business_id=b.id and status='cancelled' and created_at>=v_from and created_at<v_to),
    'cogs', coalesce((select sum(sc.cogs) from sale_costs sc join sales s on s.id=sc.sale_id where s.business_id=b.id and s.status='confirmed' and s.created_at>=v_from and s.created_at<v_to),0),
    'expenses', coalesce((select sum(amount) from expenses where business_id=b.id and not voided and expense_date=p_date),0),
    'credit_given', coalesce((select sum(balance_due) from sales where business_id=b.id and status='confirmed' and created_at>=v_from and created_at<v_to),0),
    'repayments', coalesce((select sum(amount) from payments where business_id=b.id and kind='repayment' and created_at>=v_from and created_at<v_to),0),
    'collected', jsonb_build_object(
      'cash', coalesce((select sum(amount) from payments where business_id=b.id and method='cash' and created_at>=v_from and created_at<v_to),0) - coalesce((select sum(amount) from refunds where business_id=b.id and method='cash' and created_at>=v_from and created_at<v_to),0),
      'mpesa', coalesce((select sum(amount) from payments where business_id=b.id and method='mpesa' and created_at>=v_from and created_at<v_to),0) - coalesce((select sum(amount) from refunds where business_id=b.id and method='mpesa' and created_at>=v_from and created_at<v_to),0),
      'bank', coalesce((select sum(amount) from payments where business_id=b.id and method='bank' and created_at>=v_from and created_at<v_to),0) - coalesce((select sum(amount) from refunds where business_id=b.id and method='bank' and created_at>=v_from and created_at<v_to),0)),
    'receivables', coalesce((select sum(amount) from customer_ledger where business_id=b.id),0),
    'stock_loss', coalesce((select sum(abs(qty_eggs)*coalesce(unit_cost,0)) from inventory_movements where business_id=b.id and movement_type in ('damage','breakage') and created_at>=v_from and created_at<v_to),0),
    'eggs_sold', coalesce((select jsonb_agg(jsonb_build_object('name',n,'eggs',e) order by e desc) from (select p.name n, sum(si.eggs) e from sale_items si join sales s on s.id=si.sale_id join products p on p.id=si.product_id
        where s.business_id=b.id and s.status='confirmed' and s.created_at>=v_from and s.created_at<v_to group by p.name) x),'[]'::jsonb),
    'low_stock', coalesce((select jsonb_agg(jsonb_build_object('name',p.name,'eggs',i.qty_eggs)) from products p join inventory i on i.product_id=p.id where p.business_id=b.id and p.active and i.qty_eggs>0 and i.qty_eggs<=p.min_stock_eggs),'[]'::jsonb),
    'out_of_stock', coalesce((select jsonb_agg(p.name) from products p join inventory i on i.product_id=p.id where p.business_id=b.id and p.active and i.qty_eggs=0),'[]'::jsonb),
    'alerts', jsonb_build_object(
      'critical', (select count(*) from anomaly_alerts where business_id=b.id and status in ('new','under_review') and severity='critical'),
      'high', (select count(*) from anomaly_alerts where business_id=b.id and status in ('new','under_review') and severity='high'),
      'medium', (select count(*) from anomaly_alerts where business_id=b.id and status in ('new','under_review') and severity='medium'),
      'low', (select count(*) from anomaly_alerts where business_id=b.id and status in ('new','under_review') and severity='low'),
      'top', coalesce((select jsonb_agg(jsonb_build_object('severity',severity,'title',title,'description',left(description,160))) from (select * from anomaly_alerts where business_id=b.id and status in ('new','under_review')
          order by case severity when 'critical' then 1 when 'high' then 2 when 'medium' then 3 else 4 end, created_at desc limit 5) a),'[]'::jsonb)),
    'pending_counts', (select count(*) from stock_counts where business_id=b.id and status='pending')
  ) into r from businesses b where b.id=p_business;
  return r;
end $$;

create function _cron_ok(p_token text) returns void language plpgsql security definer set search_path=public as $$
begin
  if p_token is null or length(p_token) < 24 or not exists (select 1 from app_secrets where key='cron' and hash = encode(sha256(convert_to(p_token,'UTF8')),'hex')) then
    perform pg_sleep(1.5); raise exception 'not allowed';
  end if;
end $$;

create function cron_daily_report(p_token text, p_date date default null, p_force boolean default false) returns jsonb language plpgsql security definer set search_path=public as $$
declare d date := coalesce(p_date, (now() at time zone 'Africa/Nairobi')::date); out jsonb := '[]'; b record;
begin
  perform _cron_ok(p_token);
  for b in select distinct r.business_id from report_recipients r where r.active loop
    if not p_force and exists (select 1 from report_runs where business_id=b.business_id and report_date=d and status='sent') then continue; end if;
    out := out || jsonb_build_array(jsonb_build_object('report', _daily_report_data(b.business_id, d),
      'recipients', (select jsonb_agg(email order by email) from report_recipients where business_id=b.business_id and active)));
  end loop;
  return out;
end $$;

create function cron_mark_report(p_token text, p_business uuid, p_date date, p_status text, p_detail text, p_sent int) returns void language plpgsql security definer set search_path=public as $$
begin
  perform _cron_ok(p_token);
  insert into report_runs(business_id,report_date,status,detail,sent_to) values (p_business,p_date,p_status,left(p_detail,500),p_sent)
    on conflict (business_id,report_date) do update set status=excluded.status, detail=excluded.detail, sent_to=excluded.sent_to, created_at=now();
end $$;

create function daily_report_preview(p_business uuid, p_date date default null) returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if member_role(p_business) <> 'owner' then raise exception 'not allowed'; end if;
  return _daily_report_data(p_business, coalesce(p_date, (now() at time zone 'Africa/Nairobi')::date));
end $$;

revoke all on function add_report_recipient, set_report_recipient, remove_report_recipient, daily_report_preview, cron_daily_report, cron_mark_report from public, anon;
grant execute on function add_report_recipient, set_report_recipient, remove_report_recipient, daily_report_preview to authenticated;
grant execute on function cron_daily_report, cron_mark_report to anon, authenticated;
revoke all on function _daily_report_data, _cron_ok from public, anon, authenticated;

insert into report_recipients(business_id, email)
select b.id, e from businesses b, unnest(array['knoble627@gmail.com','jonathanwambua15@gmail.com']) e on conflict do nothing;
