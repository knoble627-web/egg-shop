-- Phase 4: expenses, losses, sale cancellation/refunds, financial summary
create table expense_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null, active boolean not null default true,
  unique (business_id, name)
);
create table expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  category_id uuid references expense_categories(id),
  title text not null,
  amount numeric(14,2) not null check (amount > 0),
  expense_date date not null,
  method pay_method not null,
  description text,
  voided boolean not null default false,
  void_reason text, voided_by uuid references auth.users(id), voided_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table refunds (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  sale_id uuid not null references sales(id),
  amount numeric(14,2) not null check (amount > 0),
  method pay_method not null,
  reason text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index on expense_categories (business_id);
create index on expenses (business_id, expense_date);
create index on expenses (category_id);
create index on expenses (created_by);
create index on refunds (sale_id);
create index on refunds (business_id, created_at);

create function forbid_delete() returns trigger language plpgsql set search_path=public as
$$ begin raise exception '% cannot be deleted', tg_table_name; end $$;
create trigger t_exp_del before delete on expenses for each row execute function forbid_delete();
create trigger t_ref before update or delete on refunds for each row execute function forbid_change();

alter table expense_categories enable row level security;
alter table expenses enable row level security;
alter table refunds enable row level security;
create policy r_expcat on expense_categories for select using (member_role(business_id) is not null);
create policy r_exp on expenses for select using (member_role(business_id) in ('owner','manager'));
create policy r_ref on refunds for select using (member_role(business_id) in ('owner','manager'));

create function seed_expense_categories(b uuid) returns void language sql security definer set search_path=public as $$
  insert into expense_categories(business_id,name)
  select b, n from unnest(array['Transport','Rent','Salaries','Electricity','Water','Packaging','Repairs','Cleaning','Stock-related miscellaneous','Other']) n
  on conflict do nothing $$;
select seed_expense_categories(id) from businesses;

create or replace function create_business(p_name text) returns uuid language plpgsql security definer set search_path=public as $$
declare b uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into businesses(name) values (p_name) returning id into b;
  insert into business_members(business_id,user_id,role) values (b,auth.uid(),'owner');
  perform seed_expense_categories(b);
  insert into audit_logs(business_id,user_id,action,record_type,record_id) values (b,auth.uid(),'business_created','businesses',b);
  return b;
end $$;

create function record_expense(p_business uuid, p_title text, p_category uuid, p_amount numeric, p_date date, p_method pay_method, p_desc text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare eid uuid;
begin
  if member_role(p_business) not in ('owner','manager') then raise exception 'not allowed'; end if;
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  if coalesce(trim(p_title),'') = '' then raise exception 'title required'; end if;
  if not exists (select 1 from expense_categories where id=p_category and business_id=p_business and active) then raise exception 'unknown category'; end if;
  insert into expenses(business_id,category_id,title,amount,expense_date,method,description,created_by)
    values (p_business,p_category,trim(p_title),p_amount,p_date,p_method,nullif(trim(p_desc),''),auth.uid()) returning id into eid;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value)
    values (p_business,auth.uid(),'expense_recorded','expenses',eid,jsonb_build_object('amount',p_amount,'title',p_title));
  return eid;
end $$;

create function void_expense(p_expense uuid, p_reason text) returns void language plpgsql security definer set search_path=public as $$
declare e expenses;
begin
  select * into e from expenses where id=p_expense for update;
  if not found then raise exception 'unknown expense'; end if;
  if member_role(e.business_id) <> 'owner' then raise exception 'only the owner can void an expense'; end if;
  if e.voided then raise exception 'already voided'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'reason required'; end if;
  update expenses set voided=true, void_reason=trim(p_reason), voided_by=auth.uid(), voided_at=now() where id=p_expense;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,old_value,reason)
    values (e.business_id,auth.uid(),'expense_voided','expenses',p_expense,jsonb_build_object('amount',e.amount,'title',e.title),trim(p_reason));
end $$;

create function record_loss(p_product uuid, p_eggs int, p_type text, p_reason text) returns void language plpgsql security definer set search_path=public as $$
declare pr products; v_avg numeric;
begin
  select * into pr from products where id=p_product;
  if not found then raise exception 'unknown product'; end if;
  if member_role(pr.business_id) not in ('owner','manager') then raise exception 'not allowed'; end if;
  if p_type not in ('damage','breakage') then raise exception 'invalid type'; end if;
  if p_eggs <= 0 then raise exception 'invalid quantity'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'reason required'; end if;
  perform 1 from inventory where product_id=p_product for update;
  update inventory set qty_eggs = qty_eggs - p_eggs where product_id=p_product and qty_eggs >= p_eggs;
  if not found then raise exception 'cannot write off more eggs than are in stock'; end if;
  select avg_cost_per_egg into v_avg from inventory_costs where product_id=p_product;
  insert into inventory_movements(business_id,product_id,movement_type,qty_eggs,unit_cost,reason,created_by)
    values (pr.business_id,p_product,p_type,-p_eggs,v_avg,trim(p_reason),auth.uid());
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value,reason)
    values (pr.business_id,auth.uid(),'stock_'||p_type,'products',p_product,jsonb_build_object('eggs',p_eggs),trim(p_reason));
end $$;

create function cancel_sale(p_sale uuid, p_reason text, p_refund_method pay_method default null)
returns void language plpgsql security definer set search_path=public as $$
declare s sales; it record; inv inventory; c inventory_costs; v_bal numeric;
begin
  select * into s from sales where id=p_sale for update;
  if not found then raise exception 'unknown sale'; end if;
  if member_role(s.business_id) not in ('owner','manager') then raise exception 'not allowed'; end if;
  if s.status <> 'confirmed' then raise exception 'sale is already cancelled'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'reason required'; end if;
  if s.amount_paid > 0 and p_refund_method is null then raise exception 'choose how the money is refunded'; end if;

  if s.balance_due > 0 then
    select coalesce(sum(amount),0) into v_bal from customer_ledger where customer_id=s.customer_id;
    if v_bal < s.balance_due then raise exception 'this customer has already repaid part of this debt; fix it manually before cancelling'; end if;
    insert into customer_ledger(business_id,customer_id,entry_type,amount,sale_id,created_by)
      values (s.business_id,s.customer_id,'reversal',-s.balance_due,s.id,auth.uid());
  end if;

  for it in select si.product_id, si.eggs,
      (select m.unit_cost from inventory_movements m where m.ref_id=s.id and m.product_id=si.product_id and m.movement_type='sale' limit 1) as uc
    from sale_items si where si.sale_id=s.id order by si.product_id loop
    select * into inv from inventory where product_id=it.product_id for update;
    select * into c from inventory_costs where product_id=it.product_id for update;
    update inventory_costs set avg_cost_per_egg = round((inv.qty_eggs*c.avg_cost_per_egg + it.eggs*coalesce(it.uc,c.avg_cost_per_egg))/(inv.qty_eggs+it.eggs),4) where product_id=it.product_id;
    update inventory set qty_eggs = qty_eggs + it.eggs where product_id=it.product_id;
    insert into inventory_movements(business_id,product_id,movement_type,qty_eggs,unit_cost,ref_id,reason,created_by)
      values (s.business_id,it.product_id,'sale_reversal',it.eggs,coalesce(it.uc,c.avg_cost_per_egg),s.id,trim(p_reason),auth.uid());
  end loop;

  if s.amount_paid > 0 then
    insert into refunds(business_id,sale_id,amount,method,reason,created_by) values (s.business_id,s.id,s.amount_paid,p_refund_method,trim(p_reason),auth.uid());
  end if;
  update sales set status='cancelled' where id=s.id;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,old_value,reason)
    values (s.business_id,auth.uid(),'sale_cancelled','sales',s.id,jsonb_build_object('total',s.total,'paid',s.amount_paid),trim(p_reason));
end $$;

-- Single source of truth for all financial figures. p_from inclusive, p_to exclusive (timestamps).
create function financial_summary(p_business uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare d1 date := (p_from at time zone 'Africa/Nairobi')::date; d2 date := ((p_to - interval '1 second') at time zone 'Africa/Nairobi')::date; r jsonb;
begin
  if member_role(p_business) not in ('owner','manager') then raise exception 'not allowed'; end if;
  select jsonb_build_object(
    'revenue', coalesce((select sum(total) from sales where business_id=p_business and status='confirmed' and created_at>=p_from and created_at<p_to),0),
    'sale_count', (select count(*) from sales where business_id=p_business and status='confirmed' and created_at>=p_from and created_at<p_to),
    'cancelled_count', (select count(*) from sales where business_id=p_business and status='cancelled' and created_at>=p_from and created_at<p_to),
    'cogs', coalesce((select sum(sc.cogs) from sale_costs sc join sales s on s.id=sc.sale_id where s.business_id=p_business and s.status='confirmed' and s.created_at>=p_from and s.created_at<p_to),0),
    'expenses', coalesce((select sum(amount) from expenses where business_id=p_business and not voided and expense_date between d1 and d2),0),
    'credit_given', coalesce((select sum(balance_due) from sales where business_id=p_business and status='confirmed' and created_at>=p_from and created_at<p_to),0),
    'repayments', coalesce((select sum(amount) from payments where business_id=p_business and kind='repayment' and created_at>=p_from and created_at<p_to),0),
    'receivables', coalesce((select sum(amount) from customer_ledger where business_id=p_business),0),
    'stock_loss', coalesce((select sum(abs(qty_eggs)*coalesce(unit_cost,0)) from inventory_movements where business_id=p_business and movement_type in ('damage','breakage') and created_at>=p_from and created_at<p_to),0),
    'collected', jsonb_build_object(
      'cash', coalesce((select sum(amount) from payments where business_id=p_business and method='cash' and created_at>=p_from and created_at<p_to),0) - coalesce((select sum(amount) from refunds where business_id=p_business and method='cash' and created_at>=p_from and created_at<p_to),0),
      'mpesa', coalesce((select sum(amount) from payments where business_id=p_business and method='mpesa' and created_at>=p_from and created_at<p_to),0) - coalesce((select sum(amount) from refunds where business_id=p_business and method='mpesa' and created_at>=p_from and created_at<p_to),0),
      'bank', coalesce((select sum(amount) from payments where business_id=p_business and method='bank' and created_at>=p_from and created_at<p_to),0) - coalesce((select sum(amount) from refunds where business_id=p_business and method='bank' and created_at>=p_from and created_at<p_to),0)),
    'expenses_by_category', coalesce((select jsonb_agg(jsonb_build_object('name',n,'amount',a) order by a desc) from (
        select coalesce(c.name,'Uncategorised') n, sum(e.amount) a from expenses e left join expense_categories c on c.id=e.category_id
        where e.business_id=p_business and not e.voided and e.expense_date between d1 and d2 group by 1) x),'[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day',dd,'revenue',rv,'count',cnt) order by dd) from (
        select (created_at at time zone 'Africa/Nairobi')::date dd, sum(total) rv, count(*) cnt from sales
        where business_id=p_business and status='confirmed' and created_at>=p_from and created_at<p_to group by 1) y),'[]'::jsonb)
  ) into r;
  return r;
end $$;

revoke all on function record_expense, void_expense, record_loss, cancel_sale, financial_summary from public, anon;
grant execute on function record_expense, void_expense, record_loss, cancel_sale, financial_summary to authenticated;
revoke all on function seed_expense_categories, forbid_delete from public, anon, authenticated;
