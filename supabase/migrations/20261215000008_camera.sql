-- Camera egg counting: scan records, physical stock counts with approval
create table camera_scans (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  purpose text not null check (purpose in ('pos','stock_count','practice')),
  product_id uuid references products(id),
  detected_count int check (detected_count >= 0),
  corrected_count int not null check (corrected_count >= 0),
  model_version text, avg_confidence numeric(5,4), low_confidence int not null default 0,
  sale_id uuid references sales(id),
  created_at timestamptz not null default now()
);
create table stock_counts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  product_id uuid not null references products(id),
  counted_eggs int not null check (counted_eggs >= 0),
  system_eggs int not null, difference int not null,
  method text not null check (method in ('camera','manual')),
  scan_id uuid references camera_scans(id), notes text,
  status text not null default 'pending' check (status in ('matched','pending','approved','rejected')),
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id), reviewed_at timestamptz, review_note text
);
create index on camera_scans (business_id, created_at); create index on camera_scans (created_by); create index on camera_scans (product_id); create index on camera_scans (sale_id);
create index on stock_counts (business_id, status); create index on stock_counts (product_id); create index on stock_counts (scan_id); create index on stock_counts (created_by); create index on stock_counts (reviewed_by);
alter table camera_scans enable row level security; alter table stock_counts enable row level security;
create policy r_scan on camera_scans for select using (member_role(business_id) in ('owner','manager') or created_by = (select auth.uid()));
create policy r_sc on stock_counts for select using (member_role(business_id) in ('owner','manager') or created_by = (select auth.uid()));

create function record_scan(p_business uuid, p_purpose text, p_product uuid, p_detected int, p_corrected int, p_model text, p_conf numeric, p_low int default 0)
returns uuid language plpgsql security definer set search_path=public as $$
declare sid uuid;
begin
  if member_role(p_business) is null then raise exception 'not allowed'; end if;
  if p_product is not null and not exists (select 1 from products where id=p_product and business_id=p_business) then raise exception 'unknown product'; end if;
  insert into camera_scans(business_id,created_by,purpose,product_id,detected_count,corrected_count,model_version,avg_confidence,low_confidence)
    values (p_business,auth.uid(),p_purpose,p_product,p_detected,p_corrected,p_model,p_conf,coalesce(p_low,0)) returning id into sid;
  return sid;
end $$;

create function link_scans_to_sale(p_sale uuid, p_scans uuid[]) returns void language plpgsql security definer set search_path=public as $$
begin
  if not exists (select 1 from sales where id=p_sale and created_by=auth.uid()) then raise exception 'not allowed'; end if;
  update camera_scans set sale_id=p_sale where id = any(p_scans) and created_by=auth.uid() and sale_id is null and business_id=(select business_id from sales where id=p_sale);
end $$;

create function submit_stock_count(p_business uuid, p_product uuid, p_counted int, p_method text, p_scan uuid default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_sys int; v_name text; v_id uuid; v_diff int;
begin
  if member_role(p_business) is null then raise exception 'not allowed'; end if;
  select p.name, i.qty_eggs into v_name, v_sys from products p join inventory i on i.product_id=p.id where p.id=p_product and p.business_id=p_business;
  if not found then raise exception 'unknown product'; end if;
  if p_counted < 0 then raise exception 'invalid count'; end if;
  if p_method not in ('camera','manual') then raise exception 'invalid method'; end if;
  if p_scan is not null and not exists (select 1 from camera_scans where id=p_scan and business_id=p_business) then raise exception 'unknown scan'; end if;
  v_diff := p_counted - v_sys;
  insert into stock_counts(business_id,product_id,counted_eggs,system_eggs,difference,method,scan_id,notes,status,created_by)
    values (p_business,p_product,p_counted,v_sys,v_diff,p_method,p_scan,nullif(trim(p_notes),''),case when v_diff=0 then 'matched' else 'pending' end,auth.uid()) returning id into v_id;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value)
    values (p_business,auth.uid(),'stock_count_submitted','stock_counts',v_id,jsonb_build_object('counted',p_counted,'system',v_sys,'difference',v_diff));
  if v_diff <> 0 then
    perform _raise_alert(p_business,'inventory',case when abs(v_diff) >= greatest(30, v_sys*0.1) then 'high' else 'medium' end,'stock_count_difference','count:'||v_id,'stock_counts',v_id,auth.uid(),
      'Physical count differs from recorded stock', v_name||': counted '||p_counted||' eggs but the system shows '||v_sys||' (difference '||v_diff||').',
      'A physical stock count did not match the recorded quantity.','Recount, then check recent sales, write-offs and purchases before approving any adjustment.');
  end if;
  return v_id;
end $$;

create function review_stock_count(p_count uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path=public as $$
declare c stock_counts; v_qty int; v_avg numeric;
begin
  select * into c from stock_counts where id=p_count for update;
  if not found then raise exception 'unknown stock count'; end if;
  if member_role(c.business_id) not in ('owner','manager') then raise exception 'not allowed'; end if;
  if c.status <> 'pending' then raise exception 'this count was already reviewed'; end if;
  if p_approve and c.created_by = auth.uid() and member_role(c.business_id) <> 'owner' then raise exception 'a manager cannot approve their own count'; end if;
  if not p_approve and coalesce(trim(p_note),'') = '' then raise exception 'give a reason for rejecting'; end if;
  if p_approve then
    select qty_eggs into v_qty from inventory where product_id=c.product_id for update;
    if v_qty + c.difference < 0 then raise exception 'this adjustment would make stock negative; do a fresh count'; end if;
    update inventory set qty_eggs = qty_eggs + c.difference where product_id=c.product_id;
    select avg_cost_per_egg into v_avg from inventory_costs where product_id=c.product_id;
    insert into inventory_movements(business_id,product_id,movement_type,qty_eggs,unit_cost,ref_id,reason,created_by)
      values (c.business_id,c.product_id,'adjustment',c.difference,v_avg,c.id,'Stock count approved'||coalesce(': '||nullif(trim(p_note),''),''),auth.uid());
  end if;
  update stock_counts set status=case when p_approve then 'approved' else 'rejected' end, reviewed_by=auth.uid(), reviewed_at=now(), review_note=nullif(trim(p_note),'') where id=p_count;
  insert into audit_logs(business_id,user_id,action,record_type,record_id,new_value,reason)
    values (c.business_id,auth.uid(),case when p_approve then 'stock_count_approved' else 'stock_count_rejected' end,'stock_counts',p_count,jsonb_build_object('difference',c.difference),nullif(trim(p_note),''));
end $$;

revoke all on function record_scan, link_scans_to_sale, submit_stock_count, review_stock_count from public, anon;
grant execute on function record_scan, link_scans_to_sale, submit_stock_count, review_stock_count to authenticated;
