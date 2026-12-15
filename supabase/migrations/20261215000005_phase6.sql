-- Phase 6: staff management, anomaly monitor (rule based)
create function is_app_admin() returns boolean language sql stable security definer set search_path=public as $$
  select exists (select 1 from app_admins a join auth.users u on lower(u.email)=lower(a.email) where u.id=auth.uid() and u.email_confirmed_at is not null) $$;

create function list_members(p_business uuid) returns table(user_id uuid, email text, role app_role, active boolean)
language plpgsql stable security definer set search_path=public as $$
begin
  if member_role(p_business) not in ('owner','manager') then raise exception 'not allowed'; end if;
  return query select m.user_id, u.email::text, m.role, m.active from business_members m join auth.users u on u.id=m.user_id where m.business_id=p_business order by m.role, u.email;
end $$;

create function add_member(p_business uuid, p_email text, p_role app_role) returns void language plpgsql security definer set search_path=public as $$
declare uid uuid;
begin
  if member_role(p_business) <> 'owner' then raise exception 'only the owner can add staff'; end if;
  select id into uid from auth.users where lower(email)=lower(trim(p_email));
  if uid is null then raise exception 'No account found for that email. Ask the person to create an account on the login page first, then add them here.'; end if;
  if exists (select 1 from business_members where user_id=uid and business_id<>p_business) then raise exception 'That person already belongs to another shop.'; end if;
  insert into business_members(business_id,user_id,role,active) values (p_business,uid,p_role,true)
    on conflict (business_id,user_id) do update set role=excluded.role, active=true;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value)
    values (p_business,auth.uid(),'member_added','business_members',uid,jsonb_build_object('email',lower(trim(p_email)),'role',p_role));
end $$;

create function set_member(p_business uuid, p_user uuid, p_role app_role, p_active boolean) returns void language plpgsql security definer set search_path=public as $$
declare old business_members;
begin
  if member_role(p_business) <> 'owner' then raise exception 'only the owner can change staff'; end if;
  if p_user = auth.uid() then raise exception 'you cannot change your own role or access'; end if;
  select * into old from business_members where business_id=p_business and user_id=p_user;
  if not found then raise exception 'unknown staff member'; end if;
  update business_members set role=p_role, active=p_active where business_id=p_business and user_id=p_user;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,old_value,new_value)
    values (p_business,auth.uid(),'member_changed','business_members',p_user,jsonb_build_object('role',old.role,'active',old.active),jsonb_build_object('role',p_role,'active',p_active));
end $$;

create table anomaly_settings (business_id uuid primary key references businesses(id) on delete cascade, params jsonb not null default '{}');
create table anomaly_alerts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  created_at timestamptz not null default now(),
  category text not null check (category in ('inventory','sales','payments','debt','expense','system')),
  severity text not null check (severity in ('low','medium','high','critical')),
  rule_key text not null, dedupe_key text not null,
  record_type text, record_id uuid, employee_id uuid references auth.users(id),
  title text not null, description text not null, why_flagged text not null, recommended text not null,
  status text not null default 'new' check (status in ('new','under_review','confirmed_issue','false_positive','resolved')),
  updated_by uuid references auth.users(id), updated_at timestamptz,
  unique (business_id, dedupe_key)
);
create table alert_notes (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references anomaly_alerts(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  note text, status_after text not null,
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create index on anomaly_alerts (business_id, status, severity);
create index on anomaly_alerts (employee_id);
create index on anomaly_alerts (updated_by);
create index on alert_notes (alert_id);
create index on alert_notes (business_id);
create index on alert_notes (created_by);
create trigger t_an before update or delete on alert_notes for each row execute function forbid_change();
alter table anomaly_settings enable row level security; alter table anomaly_alerts enable row level security; alter table alert_notes enable row level security;
create policy r_ans on anomaly_settings for select using (member_role(business_id) in ('owner','manager'));
create policy r_ana on anomaly_alerts for select using (member_role(business_id) in ('owner','manager'));
create policy r_ann on alert_notes for select using (member_role(business_id) in ('owner','manager'));

create function _raise_alert(b uuid, cat text, sev text, rule text, dk text, rtype text, rid uuid, emp uuid, ttl text, descr text, why text, rec text)
returns int language plpgsql security definer set search_path=public as $$
declare n int;
begin
  insert into anomaly_alerts(business_id,category,severity,rule_key,dedupe_key,record_type,record_id,employee_id,title,description,why_flagged,recommended)
  values (b,cat,sev,rule,dk,rtype,rid,emp,ttl,descr,why,rec) on conflict (business_id,dedupe_key) do nothing;
  get diagnostics n = row_count; return n;
end $$;

create function set_anomaly_params(p_business uuid, p_params jsonb) returns void language plpgsql security definer set search_path=public as $$
declare k text; v jsonb;
begin
  if member_role(p_business) <> 'owner' then raise exception 'only the owner can change thresholds'; end if;
  for k, v in select * from jsonb_each(p_params) loop
    if k not in ('discount_pct','big_sale_mult','big_sale_min','cancel_count','loss_eggs','expense_mult','expense_min','open_hour','close_hour','debt_days','debt_amount') then raise exception 'unknown setting %', k; end if;
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < 0 then raise exception 'setting % must be a positive number', k; end if;
  end loop;
  insert into anomaly_settings(business_id, params) values (p_business, p_params)
    on conflict (business_id) do update set params = anomaly_settings.params || excluded.params;
  insert into audit_logs(business_id,user_id,action,record_type,new_value) values (p_business,auth.uid(),'anomaly_thresholds_changed','anomaly_settings',p_params);
end $$;

create function run_anomaly_scan(p_business uuid) returns int language plpgsql security definer set search_path=public as $$
declare r record; v_new int := 0; v_avg numeric;
  p jsonb := coalesce((select params from anomaly_settings where business_id=p_business),'{}');
  d_disc numeric := coalesce((p->>'discount_pct')::numeric,15);
  d_big numeric := coalesce((p->>'big_sale_mult')::numeric,3);
  d_bigmin numeric := coalesce((p->>'big_sale_min')::numeric,3000);
  d_cancel int := coalesce((p->>'cancel_count')::int,3);
  d_loss int := coalesce((p->>'loss_eggs')::int,30);
  d_exp numeric := coalesce((p->>'expense_mult')::numeric,3);
  d_expmin numeric := coalesce((p->>'expense_min')::numeric,1000);
  d_open int := coalesce((p->>'open_hour')::int,6);
  d_close int := coalesce((p->>'close_hour')::int,21);
  d_days int := coalesce((p->>'debt_days')::int,30);
  d_debt numeric := coalesce((p->>'debt_amount')::numeric,5000);
  fm text := 'FM999,999,990.00';
begin
  if member_role(p_business) not in ('owner','manager') then raise exception 'not allowed'; end if;

  for r in select id, created_by, discount, round(discount/subtotal*100,1) pct from sales where business_id=p_business and status='confirmed' and subtotal>0 and discount>0
      and discount/subtotal*100 > d_disc and created_at > now()-interval '60 days' loop
    v_new := v_new + _raise_alert(p_business,'sales',case when r.pct>30 then 'high' else 'medium' end,'large_discount','disc:'||r.id,'sales',r.id,r.created_by,
      'Large discount on a sale','A discount of KES '||to_char(r.discount,fm)||' ('||r.pct||'% of the sale) was given.','The discount is above the '||d_disc||'% limit.','Open the sale receipt and ask who approved the discount and why.');
  end loop;

  select avg(total) into v_avg from sales where business_id=p_business and status='confirmed' and created_at>now()-interval '30 days';
  if v_avg is not null then
    for r in select id, created_by, total from sales where business_id=p_business and status='confirmed' and created_at>now()-interval '60 days' and total > greatest(d_big*v_avg, d_bigmin) loop
      v_new := v_new + _raise_alert(p_business,'sales','low','large_sale','big:'||r.id,'sales',r.id,r.created_by,'Unusually large sale',
        'A sale of KES '||to_char(r.total,fm)||' is much bigger than the recent average of KES '||to_char(v_avg,fm)||'.','Total is more than '||d_big||' times the 30-day average sale.','Confirm this was a genuine bulk order and that payment was received or credit was agreed.');
    end loop;
  end if;

  for r in select id, created_by from sales where business_id=p_business and status='confirmed' and created_at>now()-interval '30 days'
      and (extract(hour from created_at at time zone 'Africa/Nairobi') < d_open or extract(hour from created_at at time zone 'Africa/Nairobi') >= d_close) loop
    v_new := v_new + _raise_alert(p_business,'sales','low','after_hours','hrs:'||r.id,'sales',r.id,r.created_by,'Sale recorded outside normal hours',
      'A sale was recorded outside '||d_open||':00-'||d_close||':00 (Nairobi time).','Time is outside the configured opening hours.','Check whether the shop was open or someone used the system after hours.');
  end loop;

  for r in select user_id, count(*) n from audit_logs where business_id=p_business and action='sale_cancelled' and created_at>now()-interval '7 days' group by user_id having count(*) >= d_cancel loop
    v_new := v_new + _raise_alert(p_business,'sales','medium','repeated_cancellations','cancel:'||r.user_id||':'||to_char(date_trunc('week',now()),'IYYY-IW'),'audit_logs',null,r.user_id,'Repeated sale cancellations',
      r.n||' sales were cancelled by the same user in the last 7 days.','Cancellations reached the limit of '||d_cancel||' per week.','Review the cancellation reasons in the audit log and the matching refunds.');
  end loop;

  for r in select s.id, s.created_by, s.amount_paid, s.total, s.balance_due, coalesce((select sum(amount) from payments p where p.sale_id=s.id and p.kind='sale_payment'),0) paid
      from sales s where s.business_id=p_business and s.status='confirmed' loop
    if r.paid <> r.amount_paid or round(r.total - r.amount_paid,2) <> r.balance_due then
      v_new := v_new + _raise_alert(p_business,'payments','critical','payment_mismatch','paymm:'||r.id,'sales',r.id,r.created_by,'Payment records do not match the sale',
        'Sale shows KES '||to_char(r.amount_paid,fm)||' paid but payment records add up to KES '||to_char(r.paid,fm)||'.','Sale totals and payment records disagree.','Investigate immediately; this should never happen in normal use.');
    end if;
  end loop;

  for r in select i.product_id, p.name, i.qty_eggs, coalesce((select sum(qty_eggs) from inventory_movements m where m.product_id=i.product_id),0) hist
      from inventory i join products p on p.id=i.product_id where i.business_id=p_business loop
    if r.qty_eggs <> r.hist then
      v_new := v_new + _raise_alert(p_business,'inventory','critical','stock_reconciliation','recon:'||r.product_id||':'||(r.qty_eggs-r.hist),'products',r.product_id,null,'Stock does not match its history',
        r.name||': stock shows '||r.qty_eggs||' eggs but movement history adds up to '||r.hist||'.','Stock changed without a matching recorded movement.','Do a physical count and find which change was not recorded.');
    end if;
  end loop;

  for r in select m.product_id, p.name, sum(-m.qty_eggs) eggs from inventory_movements m join products p on p.id=m.product_id
      where m.business_id=p_business and m.movement_type in ('damage','breakage') and m.created_at>now()-interval '7 days' group by m.product_id, p.name having sum(-m.qty_eggs) >= d_loss loop
    v_new := v_new + _raise_alert(p_business,'inventory','medium','high_breakage','loss:'||r.product_id||':'||to_char(date_trunc('week',now()),'IYYY-IW'),'products',r.product_id,null,'High breakage or damage',
      r.eggs||' '||r.name||' eggs were written off as damaged or broken in 7 days.','Write-offs reached the limit of '||d_loss||' eggs per week.','Check handling and storage, and confirm the write-offs are real.');
  end loop;

  for r in select c.product_id, p.name, c.avg_cost_per_egg, p.price_loose from inventory_costs c join products p on p.id=c.product_id
      where c.business_id=p_business and c.avg_cost_per_egg > p.price_loose and p.price_loose > 0 loop
    v_new := v_new + _raise_alert(p_business,'inventory','high','cost_above_price','cost:'||r.product_id||':'||round(r.avg_cost_per_egg,2),'products',r.product_id,null,'Stock cost is higher than the selling price',
      r.name||' costs KES '||to_char(r.avg_cost_per_egg,fm)||' per egg but sells for KES '||to_char(r.price_loose,fm)||'.','Average cost per egg exceeds the loose-egg selling price; profit figures will be wrong.','Check the last purchase for a typing mistake and use Correct this cost if needed.');
  end loop;

  for r in select e.id, e.title, e.amount, e.created_by, c.name cat, (select avg(x.amount) from expenses x where x.business_id=e.business_id and x.category_id=e.category_id and x.id<>e.id and not x.voided and x.expense_date > current_date-180) av,
      (select count(*) from expenses x where x.business_id=e.business_id and x.category_id=e.category_id and x.id<>e.id and not x.voided and x.expense_date > current_date-180) cnt
      from expenses e left join expense_categories c on c.id=e.category_id where e.business_id=p_business and not e.voided and e.expense_date > current_date-60 and e.amount >= d_expmin loop
    if r.cnt >= 3 and r.amount > d_exp * r.av then
      v_new := v_new + _raise_alert(p_business,'expense','medium','expense_outlier','expo:'||r.id,'expenses',r.id,r.created_by,'Expense much higher than usual',
        '"'||r.title||'" cost KES '||to_char(r.amount,fm)||'; the usual '||coalesce(r.cat,'')||' expense is about KES '||to_char(r.av,fm)||'.','Amount is more than '||d_exp||' times the category average.','Ask for the receipt and the reason.');
    end if;
  end loop;

  for r in select e.id, e.title, e.amount, e.created_by from expenses e where e.business_id=p_business and not e.voided and e.expense_date > current_date-60
      and exists (select 1 from expenses x where x.business_id=e.business_id and x.id<>e.id and not x.voided and lower(x.title)=lower(e.title) and x.amount=e.amount and x.expense_date=e.expense_date
                  and (x.created_at < e.created_at or (x.created_at = e.created_at and x.id < e.id))) loop
    v_new := v_new + _raise_alert(p_business,'expense','medium','duplicate_expense','expdup:'||r.id,'expenses',r.id,r.created_by,'Possible duplicate expense',
      '"'||r.title||'" for KES '||to_char(r.amount,fm)||' appears twice on the same date.','Same title, amount and date were recorded more than once.','Check whether it was entered twice; the owner can void one.');
  end loop;

  for r in select e.id, e.title, e.amount, e.created_by from expenses e join expense_categories c on c.id=e.category_id where e.business_id=p_business and not e.voided and e.expense_date > current_date-60
      and c.name in ('Other','Stock-related miscellaneous') and coalesce(trim(e.description),'')='' loop
    v_new := v_new + _raise_alert(p_business,'expense','low','expense_no_description','expdesc:'||r.id,'expenses',r.id,r.created_by,'Miscellaneous expense with no notes',
      '"'||r.title||'" (KES '||to_char(r.amount,fm)||') has no description.','Miscellaneous expenses should explain what they were for.','Ask the person who recorded it to add details.');
  end loop;

  for r in select c.id, c.full_name, sum(l.amount) bal, min(l.created_at) filter (where l.entry_type='credit_sale') first_credit
      from customers c join customer_ledger l on l.customer_id=c.id where c.business_id=p_business group by c.id, c.full_name having sum(l.amount) > 0 loop
    if r.first_credit is not null and r.first_credit < now() - (d_days||' days')::interval then
      v_new := v_new + _raise_alert(p_business,'debt','medium','overdue_debt','debt:'||r.id||':'||to_char(now(),'YYYY-MM'),'customers',r.id,null,'Overdue customer debt',
        r.full_name||' owes KES '||to_char(r.bal,fm)||' and the first credit sale is over '||d_days||' days old.','Debt has been outstanding longer than '||d_days||' days.','Contact the customer and agree a repayment date.');
    end if;
    if r.bal > d_debt then
      for r in select s.id, s.created_by, s.balance_due, cu.full_name, r.bal b2 from sales s join customers cu on cu.id=s.customer_id
          where s.customer_id=r.id and s.status='confirmed' and s.balance_due>0 and s.created_at>now()-interval '7 days' loop
        v_new := v_new + _raise_alert(p_business,'debt','medium','credit_to_high_debtor','credit:'||r.id,'sales',r.id,r.created_by,'More credit given to a customer who already owes a lot',
          r.full_name||' owes KES '||to_char(r.b2,fm)||' and was given more credit.','Customer balance is above KES '||to_char(d_debt,fm)||'.','Confirm the owner or manager agreed to this credit.');
      end loop;
    end if;
  end loop;

  for r in select id, user_id, record_id from audit_logs where business_id=p_business and action='purchase_cost_corrected' and created_at>now()-interval '30 days' loop
    v_new := v_new + _raise_alert(p_business,'system','low','cost_corrected','cc:'||r.id,'inventory_movements',r.record_id,r.user_id,'A purchase cost was corrected',
      'The owner corrected the cost of a stock purchase. Profit figures were recalculated.','Cost corrections change historical profit, so they are always listed.','No action needed if you made this correction yourself.');
  end loop;
  return v_new;
end $$;

create function update_alert(p_alert uuid, p_status text, p_note text) returns void language plpgsql security definer set search_path=public as $$
declare a anomaly_alerts;
begin
  select * into a from anomaly_alerts where id=p_alert for update;
  if not found then raise exception 'unknown alert'; end if;
  if member_role(a.business_id) not in ('owner','manager') then raise exception 'not allowed'; end if;
  if p_status not in ('new','under_review','confirmed_issue','false_positive','resolved') then raise exception 'invalid status'; end if;
  if p_status in ('confirmed_issue','false_positive','resolved') and coalesce(trim(p_note),'')='' then raise exception 'add a note explaining your decision'; end if;
  update anomaly_alerts set status=p_status, updated_by=auth.uid(), updated_at=now() where id=p_alert;
  insert into alert_notes(alert_id,business_id,note,status_after,created_by) values (p_alert,a.business_id,nullif(trim(p_note),''),p_status,auth.uid());
  insert into audit_logs(business_id,user_id,action,record_type,record_id,old_value,new_value,reason)
    values (a.business_id,auth.uid(),'alert_'||p_status,'anomaly_alerts',p_alert,jsonb_build_object('status',a.status),jsonb_build_object('status',p_status),nullif(trim(p_note),''));
end $$;

revoke all on function is_app_admin, list_members, add_member, set_member, set_anomaly_params, run_anomaly_scan, update_alert from public, anon;
grant execute on function is_app_admin, list_members, add_member, set_member, set_anomaly_params, run_anomaly_scan, update_alert to authenticated;
revoke all on function _raise_alert from public, anon, authenticated;
