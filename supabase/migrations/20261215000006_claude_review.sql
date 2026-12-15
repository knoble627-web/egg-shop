-- Claude review: gated to at most 2 review admins (changed only by SQL migration, never from the app)
create table review_admins (email text primary key);
alter table review_admins enable row level security;
create function review_admin_limit() returns trigger language plpgsql set search_path=public as $$
begin if (select count(*) from review_admins) >= 2 then raise exception 'at most 2 review admins are allowed'; end if; return new; end $$;
create trigger t_ra before insert on review_admins for each row execute function review_admin_limit();
insert into review_admins(email) values ('knoble627@gmail.com');

create function is_review_admin() returns boolean language sql stable security definer set search_path=public as $$
  select exists (select 1 from review_admins a join auth.users u on lower(u.email)=lower(a.email) where u.id=auth.uid() and u.email_confirmed_at is not null) $$;

create table claude_reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  period_days int not null, model text not null, result jsonb not null,
  created_at timestamptz not null default now()
);
create index on claude_reviews (business_id, created_at);
create index on claude_reviews (created_by);
alter table claude_reviews enable row level security;
create policy r_cr on claude_reviews for select using (member_role(business_id) in ('owner','manager') and is_review_admin());

create function save_review(p_business uuid, p_days int, p_model text, p_result jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare rid uuid;
begin
  if not is_review_admin() or member_role(p_business) not in ('owner','manager') then raise exception 'not allowed'; end if;
  insert into claude_reviews(business_id,created_by,period_days,model,result) values (p_business,auth.uid(),p_days,p_model,p_result) returning id into rid;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value) values (p_business,auth.uid(),'claude_review_run','claude_reviews',rid,jsonb_build_object('days',p_days,'model',p_model));
  return rid;
end $$;

-- Privacy-minimised snapshot for Claude: no emails, no phone numbers, staff and customers replaced by aliases
create function review_context(p_business uuid, p_days int default 30) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare d int := least(greatest(p_days,1),90); v_from timestamptz; r jsonb;
begin
  if not is_review_admin() or member_role(p_business) not in ('owner','manager') then raise exception 'not allowed'; end if;
  v_from := now() - make_interval(days => d);
  with staff as (select user_id, 'Staff '||row_number() over (order by user_id)||' ('||role||')' alias from business_members where business_id=p_business),
       cust as (select id, 'Customer '||row_number() over (order by created_at, id) alias from customers where business_id=p_business)
  select jsonb_build_object(
    'period_days', d, 'currency', 'KES', 'timezone', 'Africa/Nairobi',
    'definitions', 'revenue = confirmed sales totals; cogs = weighted average cost of eggs sold; gross_profit = revenue - cogs; net_operating_profit = gross_profit - expenses; repayments are not revenue; stock_loss is shown separately',
    'financial_summary', financial_summary(p_business, v_from, now()),
    'stock', (select coalesce(jsonb_agg(jsonb_build_object('product',left(p.name,60),'eggs_in_stock',i.qty_eggs,'movement_history_total',(select coalesce(sum(m.qty_eggs),0) from inventory_movements m where m.product_id=p.id),
        'eggs_per_tray',p.eggs_per_tray,'avg_cost_per_egg',c.avg_cost_per_egg,'price_tray',p.price_tray,'price_half_tray',p.price_half_tray,'price_loose',p.price_loose)),'[]'::jsonb)
        from products p join inventory i on i.product_id=p.id join inventory_costs c on c.product_id=p.id where p.business_id=p_business),
    'open_alerts', (select coalesce(jsonb_agg(jsonb_build_object('severity',severity,'title',title,'description',left(description,200),'status',status)),'[]'::jsonb)
        from (select * from anomaly_alerts where business_id=p_business and status in ('new','under_review') order by created_at desc limit 40) a),
    'staff_activity', (select coalesce(jsonb_agg(jsonb_build_object('staff',st.alias,
        'sales_count',(select count(*) from sales s where s.business_id=p_business and s.created_by=st.user_id and s.status='confirmed' and s.created_at>=v_from),
        'sales_total',(select coalesce(sum(total),0) from sales s where s.business_id=p_business and s.created_by=st.user_id and s.status='confirmed' and s.created_at>=v_from),
        'discounts_given',(select coalesce(sum(discount),0) from sales s where s.business_id=p_business and s.created_by=st.user_id and s.status='confirmed' and s.created_at>=v_from),
        'sales_cancelled',(select count(*) from audit_logs a where a.business_id=p_business and a.user_id=st.user_id and a.action='sale_cancelled' and a.created_at>=v_from),
        'stock_writeoffs',(select count(*) from audit_logs a where a.business_id=p_business and a.user_id=st.user_id and a.action in ('stock_damage','stock_breakage') and a.created_at>=v_from),
        'repayments_recorded',(select count(*) from audit_logs a where a.business_id=p_business and a.user_id=st.user_id and a.action='repayment_recorded' and a.created_at>=v_from))),'[]'::jsonb) from staff st),
    'recent_sales', (select coalesce(jsonb_agg(jsonb_build_object('when',to_char(s.created_at at time zone 'Africa/Nairobi','YYYY-MM-DD HH24:MI'),'status',s.status,'subtotal',s.subtotal,'discount',s.discount,'total',s.total,'paid',s.amount_paid,'balance',s.balance_due,
        'staff',coalesce(st.alias,'unknown'),'customer',coalesce(cu.alias,'walk-in')) order by s.created_at desc),'[]'::jsonb)
        from (select * from sales where business_id=p_business and created_at>=v_from order by created_at desc limit 60) s left join staff st on st.user_id=s.created_by left join cust cu on cu.id=s.customer_id),
    'recent_expenses', (select coalesce(jsonb_agg(jsonb_build_object('date',e.expense_date,'category',coalesce(c.name,'none'),'title',left(e.title,80),'amount',e.amount,'method',e.method,'notes',left(coalesce(e.description,''),100),'voided',e.voided,'staff',coalesce(st.alias,'unknown')) order by e.expense_date desc),'[]'::jsonb)
        from (select * from expenses where business_id=p_business and expense_date>=current_date-d order by expense_date desc limit 60) e left join expense_categories c on c.id=e.category_id left join staff st on st.user_id=e.created_by),
    'customer_debts', (select coalesce(jsonb_agg(jsonb_build_object('customer',cu.alias,'balance',b.bal,'days_since_first_credit',b.days)),'[]'::jsonb)
        from (select customer_id, sum(amount) bal, extract(day from now()-min(created_at) filter (where entry_type='credit_sale'))::int days from customer_ledger where business_id=p_business group by customer_id having sum(amount)<>0) b join cust cu on cu.id=b.customer_id),
    'cost_corrections', (select coalesce(jsonb_agg(jsonb_build_object('when',to_char(created_at at time zone 'Africa/Nairobi','YYYY-MM-DD'),'old_total',old_total,'new_total',new_total,'reason',left(reason,100))),'[]'::jsonb)
        from (select * from cost_corrections where business_id=p_business order by created_at desc limit 10) x)
  ) into r;
  return r;
end $$;
revoke all on function is_review_admin, save_review, review_context from public, anon;
grant execute on function is_review_admin, save_review, review_context to authenticated;
revoke all on function review_admin_limit from public, anon, authenticated;
