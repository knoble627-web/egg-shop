-- Egg Shop Management System - Phase 1: core schema, RLS, atomic business functions
create type app_role as enum ('owner','manager','attendant');
create type pay_method as enum ('cash','mpesa','bank');

create table businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'Africa/Nairobi',
  currency text not null default 'KES',
  created_at timestamptz not null default now()
);
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now()
);
create table business_members (
  business_id uuid not null references businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role app_role not null,
  active boolean not null default true,
  primary key (business_id, user_id)
);
create table products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null,
  eggs_per_tray int not null default 30 check (eggs_per_tray > 0 and eggs_per_tray % 2 = 0),
  price_tray numeric(14,2) not null check (price_tray >= 0),
  price_half_tray numeric(14,2) not null check (price_half_tray >= 0),
  price_loose numeric(14,2) not null check (price_loose >= 0),
  min_stock_eggs int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, name)
);
-- stock quantity (visible to all staff) and cost (owner/manager only) are split on purpose
create table inventory (
  product_id uuid primary key references products(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  qty_eggs int not null default 0 check (qty_eggs >= 0)
);
create table inventory_costs (
  product_id uuid primary key references products(id) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  avg_cost_per_egg numeric(14,4) not null default 0 check (avg_cost_per_egg >= 0)
);
create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  product_id uuid not null references products(id),
  movement_type text not null check (movement_type in ('purchase','sale','damage','breakage','adjustment','sale_reversal')),
  qty_eggs int not null,
  unit_cost numeric(14,4),
  ref_id uuid, reason text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create table customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  full_name text not null, phone text, email text,
  customer_type text not null default 'walk_in',
  notes text,
  created_at timestamptz not null default now()
);
create table sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  customer_id uuid references customers(id),
  status text not null default 'confirmed' check (status in ('confirmed','cancelled')),
  subtotal numeric(14,2) not null default 0,
  discount numeric(14,2) not null default 0 check (discount >= 0),
  total numeric(14,2) not null default 0,
  amount_paid numeric(14,2) not null default 0,
  balance_due numeric(14,2) not null default 0 check (balance_due >= 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table sale_costs (
  sale_id uuid primary key references sales(id),
  business_id uuid not null references businesses(id),
  cogs numeric(14,2) not null
);
create table sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales(id),
  business_id uuid not null references businesses(id),
  product_id uuid not null references products(id),
  unit text not null check (unit in ('tray','half_tray','loose')),
  quantity int not null check (quantity > 0),
  eggs int not null check (eggs > 0),
  unit_price numeric(14,2) not null,
  line_total numeric(14,2) not null
);
create table payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  sale_id uuid references sales(id),
  customer_id uuid references customers(id),
  kind text not null check (kind in ('sale_payment','repayment')),
  method pay_method not null,
  amount numeric(14,2) not null check (amount > 0),
  mpesa_ref text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index payments_mpesa_ref_uniq on payments (business_id, upper(mpesa_ref)) where mpesa_ref is not null;
create table customer_ledger (  -- positive = customer owes more, negative = customer paid
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  customer_id uuid not null references customers(id),
  entry_type text not null check (entry_type in ('credit_sale','repayment','write_off','reversal')),
  amount numeric(14,2) not null,
  sale_id uuid references sales(id), payment_id uuid references payments(id),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references businesses(id),
  user_id uuid, action text not null, record_type text, record_id uuid,
  old_value jsonb, new_value jsonb, reason text,
  created_at timestamptz not null default now()
);
create index on sales (business_id, created_at);
create index on inventory_movements (business_id, product_id, created_at);
create index on customer_ledger (customer_id);
create index on audit_logs (business_id, created_at);

-- append-only tables
create function forbid_change() returns trigger language plpgsql as
$$ begin raise exception '% is append-only', tg_table_name; end $$;
create trigger t_mov before update or delete on inventory_movements for each row execute function forbid_change();
create trigger t_led before update or delete on customer_ledger for each row execute function forbid_change();
create trigger t_aud before update or delete on audit_logs for each row execute function forbid_change();
create trigger t_pay before update or delete on payments for each row execute function forbid_change();

-- new product => empty stock + cost rows
create function on_product_created() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into inventory(product_id,business_id) values (new.id,new.business_id);
  insert into inventory_costs(product_id,business_id) values (new.id,new.business_id);
  return new;
end $$;
create trigger t_prod after insert on products for each row execute function on_product_created();

create function member_role(b uuid) returns app_role language sql stable security definer set search_path=public as
$$ select role from business_members where business_id=b and user_id=auth.uid() and active $$;

-- ===== Row Level Security: reads only. All writes go through the functions below (or owner/manager policies). =====
do $$ declare t text; begin
  foreach t in array array['businesses','profiles','business_members','products','inventory','inventory_costs','inventory_movements',
    'customers','sales','sale_costs','sale_items','payments','customer_ledger','audit_logs'] loop
    execute format('alter table %I enable row level security', t);
  end loop; end $$;

create policy r_biz on businesses for select using (member_role(id) is not null);
create policy r_prof on profiles for select using (id = auth.uid());
create policy r_mem on business_members for select using (member_role(business_id) is not null);
create policy r_prod on products for select using (member_role(business_id) is not null);
create policy w_prod_i on products for insert with check (member_role(business_id) = 'owner');
create policy w_prod_u on products for update using (member_role(business_id) = 'owner');
create policy r_inv on inventory for select using (member_role(business_id) is not null);
create policy r_invc on inventory_costs for select using (member_role(business_id) in ('owner','manager'));
create policy r_mov on inventory_movements for select using (member_role(business_id) in ('owner','manager'));
create policy r_cust on customers for select using (member_role(business_id) is not null);
create policy w_cust_i on customers for insert with check (member_role(business_id) is not null);
create policy w_cust_u on customers for update using (member_role(business_id) in ('owner','manager'));
create policy r_sales on sales for select using (member_role(business_id) in ('owner','manager') or created_by = auth.uid());
create policy r_scost on sale_costs for select using (member_role(business_id) in ('owner','manager'));
create policy r_sitem on sale_items for select using (exists (select 1 from sales s where s.id = sale_id));
create policy r_pay on payments for select using (member_role(business_id) in ('owner','manager') or created_by = auth.uid());
create policy r_led on customer_ledger for select using (member_role(business_id) in ('owner','manager'));
create policy r_aud on audit_logs for select using (member_role(business_id) = 'owner');

-- ===== Atomic business functions =====
create function create_business(p_name text) returns uuid language plpgsql security definer set search_path=public as $$
declare b uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into businesses(name) values (p_name) returning id into b;
  insert into business_members(business_id,user_id,role) values (b,auth.uid(),'owner');
  insert into audit_logs(business_id,user_id,action,record_type,record_id) values (b,auth.uid(),'business_created','businesses',b);
  return b;
end $$;

-- Weighted-average-cost stock receipt (Phase 2 wraps this in the purchases module)
create function receive_stock(p_product uuid, p_eggs int, p_total_cost numeric, p_note text default null)
returns void language plpgsql security definer set search_path=public as $$
declare pr products; inv inventory; c inventory_costs;
begin
  select * into pr from products where id=p_product;
  if not found then raise exception 'unknown product'; end if;
  if member_role(pr.business_id) not in ('owner','manager') then raise exception 'not allowed'; end if;
  if p_eggs <= 0 or p_total_cost < 0 then raise exception 'invalid quantity or cost'; end if;
  select * into inv from inventory where product_id=p_product for update;
  select * into c from inventory_costs where product_id=p_product for update;
  update inventory_costs set avg_cost_per_egg = round((inv.qty_eggs*c.avg_cost_per_egg + p_total_cost)/(inv.qty_eggs+p_eggs),4) where product_id=p_product;
  update inventory set qty_eggs = qty_eggs + p_eggs where product_id=p_product;
  insert into inventory_movements(business_id,product_id,movement_type,qty_eggs,unit_cost,reason,created_by)
    values (pr.business_id,p_product,'purchase',p_eggs,p_total_cost/p_eggs,p_note,auth.uid());
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value)
    values (pr.business_id,auth.uid(),'stock_received','products',p_product,jsonb_build_object('eggs',p_eggs,'total_cost',p_total_cost));
end $$;

-- items: [{"product_id":..,"unit":"tray|half_tray|loose","quantity":n}]  payments: [{"method":"cash|mpesa|bank","amount":n,"mpesa_ref":"..."}]
-- Prices and costs are read from the database, never trusted from the client.
create function confirm_sale(p_business uuid, p_customer uuid, p_items jsonb, p_discount numeric default 0, p_payments jsonb default '[]')
returns uuid language plpgsql security definer set search_path=public as $$
declare
  v_role app_role := member_role(p_business);
  it jsonb; pay jsonb; pr products; v_avg numeric; v_qty int; v_eggs int; v_price numeric; v_line numeric;
  v_sub numeric := 0; v_cogs numeric := 0; v_paid numeric := 0; v_total numeric; v_bal numeric; sid uuid;
begin
  if v_role is null then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'empty sale'; end if;
  if p_discount < 0 or (p_discount > 0 and v_role = 'attendant') then raise exception 'discount not allowed'; end if;
  if p_customer is not null and not exists (select 1 from customers where id=p_customer and business_id=p_business) then
    raise exception 'unknown customer'; end if;

  -- lock stock rows in a fixed order so concurrent sales queue up (no oversell, no deadlock)
  perform 1 from inventory where business_id=p_business
    and product_id in (select (x->>'product_id')::uuid from jsonb_array_elements(p_items) x) order by product_id for update;

  insert into sales(business_id,customer_id,created_by) values (p_business,p_customer,auth.uid()) returning id into sid;

  for it in select * from jsonb_array_elements(p_items) loop
    select * into pr from products where id=(it->>'product_id')::uuid and business_id=p_business and active;
    if not found then raise exception 'unknown or inactive product'; end if;
    v_qty := (it->>'quantity')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'invalid quantity'; end if;
    case it->>'unit'
      when 'tray' then v_eggs := v_qty*pr.eggs_per_tray; v_price := pr.price_tray;
      when 'half_tray' then v_eggs := v_qty*(pr.eggs_per_tray/2); v_price := pr.price_half_tray;
      when 'loose' then v_eggs := v_qty; v_price := pr.price_loose;
      else raise exception 'invalid unit';
    end case;
    update inventory set qty_eggs = qty_eggs - v_eggs where product_id=pr.id and qty_eggs >= v_eggs;
    if not found then raise exception 'insufficient stock for %', pr.name; end if;
    select avg_cost_per_egg into v_avg from inventory_costs where product_id=pr.id;
    v_line := v_qty*v_price; v_sub := v_sub + v_line; v_cogs := v_cogs + v_eggs*v_avg;
    insert into sale_items(sale_id,business_id,product_id,unit,quantity,eggs,unit_price,line_total)
      values (sid,p_business,pr.id,it->>'unit',v_qty,v_eggs,v_price,v_line);
    insert into inventory_movements(business_id,product_id,movement_type,qty_eggs,unit_cost,ref_id,created_by)
      values (p_business,pr.id,'sale',-v_eggs,v_avg,sid,auth.uid());
  end loop;

  if p_discount > v_sub then raise exception 'discount exceeds subtotal'; end if;
  v_total := v_sub - p_discount;

  for pay in select * from jsonb_array_elements(p_payments) loop
    if (pay->>'amount')::numeric <= 0 then raise exception 'invalid payment amount'; end if;
    insert into payments(business_id,sale_id,customer_id,kind,method,amount,mpesa_ref,created_by)
      values (p_business,sid,p_customer,'sale_payment',(pay->>'method')::pay_method,(pay->>'amount')::numeric,nullif(trim(pay->>'mpesa_ref'),''),auth.uid());
    v_paid := v_paid + (pay->>'amount')::numeric;
  end loop;
  if v_paid > v_total then raise exception 'overpayment: paid % for total %', v_paid, v_total; end if;
  v_bal := v_total - v_paid;
  if v_bal > 0 and p_customer is null then raise exception 'a credit or partial sale needs a customer'; end if;

  update sales set subtotal=v_sub, discount=p_discount, total=v_total, amount_paid=v_paid, balance_due=v_bal where id=sid;
  insert into sale_costs(sale_id,business_id,cogs) values (sid,p_business,round(v_cogs,2));
  if v_bal > 0 then
    insert into customer_ledger(business_id,customer_id,entry_type,amount,sale_id,created_by)
      values (p_business,p_customer,'credit_sale',v_bal,sid,auth.uid());
  end if;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value)
    values (p_business,auth.uid(),'sale_confirmed','sales',sid,jsonb_build_object('total',v_total,'paid',v_paid,'discount',p_discount));
  return sid;
end $$;

create function customer_balance(p_customer uuid) returns numeric language sql stable security definer set search_path=public as
$$ select coalesce(sum(amount),0) from customer_ledger where customer_id=p_customer and member_role(business_id) is not null $$;

-- Repayment: reduces debt and cash is collected, but creates NO new sales revenue
create function record_repayment(p_business uuid, p_customer uuid, p_amount numeric, p_method pay_method, p_ref text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare pid uuid; v_bal numeric;
begin
  if member_role(p_business) is null then raise exception 'not allowed'; end if;
  perform 1 from customers where id=p_customer and business_id=p_business for update;
  if not found then raise exception 'unknown customer'; end if;
  if p_amount <= 0 then raise exception 'invalid amount'; end if;
  select coalesce(sum(amount),0) into v_bal from customer_ledger where customer_id=p_customer;
  if p_amount > v_bal then raise exception 'repayment % exceeds outstanding debt %', p_amount, v_bal; end if;
  insert into payments(business_id,customer_id,kind,method,amount,mpesa_ref,created_by)
    values (p_business,p_customer,'repayment',p_method,p_amount,nullif(trim(p_ref),''),auth.uid()) returning id into pid;
  insert into customer_ledger(business_id,customer_id,entry_type,amount,payment_id,created_by)
    values (p_business,p_customer,'repayment',-p_amount,pid,auth.uid());
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value)
    values (p_business,auth.uid(),'repayment_recorded','customers',p_customer,jsonb_build_object('amount',p_amount));
  return pid;
end $$;

revoke all on function create_business, receive_stock, confirm_sale, customer_balance, record_repayment from public;
grant execute on function create_business, receive_stock, confirm_sale, customer_balance, record_repayment to authenticated;
