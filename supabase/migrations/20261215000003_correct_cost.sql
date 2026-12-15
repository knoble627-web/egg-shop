-- Owner-only correction of a wrong purchase cost, with full replay of weighted-average costs
alter table inventory_movements alter column created_at set default clock_timestamp();
create table cost_corrections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  product_id uuid not null references products(id),
  movement_id uuid not null references inventory_movements(id),
  old_total numeric(14,2) not null, new_total numeric(14,2) not null,
  reason text not null,
  changes jsonb not null default '{}',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index on cost_corrections (business_id, created_at);
create index on cost_corrections (movement_id);
create index on cost_corrections (product_id);
create index on cost_corrections (created_by);
create trigger t_cc before update or delete on cost_corrections for each row execute function forbid_change();
alter table cost_corrections enable row level security;
create policy r_cc on cost_corrections for select using (member_role(business_id) = 'owner');

-- stock movements stay append-only, EXCEPT unit_cost during an owner correction (all other columns must be unchanged)
create function movement_guard() returns trigger language plpgsql set search_path=public as $$
begin
  if tg_op = 'UPDATE' and current_setting('app.cost_correction', true) = 'on'
     and new.id = old.id and new.business_id = old.business_id and new.product_id = old.product_id
     and new.movement_type = old.movement_type and new.qty_eggs = old.qty_eggs
     and new.ref_id is not distinct from old.ref_id and new.reason is not distinct from old.reason
     and new.created_by is not distinct from old.created_by and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'inventory_movements is append-only';
end $$;
drop trigger t_mov on inventory_movements;
create trigger t_mov before update or delete on inventory_movements for each row execute function movement_guard();

create function correct_purchase_cost(p_movement uuid, p_new_total numeric, p_reason text) returns void
language plpgsql security definer set search_path=public as $$
declare m inventory_movements; r record; v_qty int := 0; v_avg numeric := 0; v_new numeric; v_sc jsonb := '{}'; v_uc numeric;
  v_changes jsonb := '{}'; v_old_total numeric;
begin
  select * into m from inventory_movements where id = p_movement;
  if not found or m.movement_type <> 'purchase' then raise exception 'that is not a stock purchase'; end if;
  if member_role(m.business_id) <> 'owner' then raise exception 'only the owner can correct a purchase cost'; end if;
  if p_new_total < 0 then raise exception 'cost cannot be negative'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'reason required'; end if;
  perform 1 from inventory where product_id = m.product_id for update;
  perform 1 from inventory_costs where product_id = m.product_id for update;
  perform set_config('app.cost_correction', 'on', true);
  v_old_total := round(m.qty_eggs * m.unit_cost, 2);

  for r in select id, movement_type, qty_eggs, ref_id, unit_cost from inventory_movements where product_id = m.product_id order by created_at, id loop
    v_new := r.unit_cost;
    if r.movement_type = 'purchase' then
      if v_qty + r.qty_eggs > 0 then
        v_avg := round((v_qty*v_avg + case when r.id = m.id then p_new_total else r.qty_eggs*r.unit_cost end) / (v_qty + r.qty_eggs), 4);
      end if;
      if r.id = m.id then v_new := round(p_new_total / r.qty_eggs, 4); end if;
    elsif r.movement_type = 'sale_reversal' then
      v_uc := coalesce((v_sc ->> r.ref_id::text)::numeric, v_avg);
      if v_qty + r.qty_eggs > 0 then v_avg := round((v_qty*v_avg + r.qty_eggs*v_uc) / (v_qty + r.qty_eggs), 4); end if;
      v_new := v_uc;
    else  -- sale, damage, breakage, adjustment are costed at the running average
      v_new := v_avg;
      if r.movement_type = 'sale' then v_sc := v_sc || jsonb_build_object(r.ref_id::text, v_avg); end if;
    end if;
    v_qty := v_qty + r.qty_eggs;
    if v_new is distinct from r.unit_cost then
      update inventory_movements set unit_cost = v_new where id = r.id;
      v_changes := v_changes || jsonb_build_object(r.id::text, jsonb_build_object('old', r.unit_cost, 'new', v_new));
    end if;
  end loop;

  if v_qty <> (select qty_eggs from inventory where product_id = m.product_id) then
    raise exception 'stock history does not add up (replay % vs stock %); nothing was changed', v_qty, (select qty_eggs from inventory where product_id = m.product_id);
  end if;
  update inventory_costs set avg_cost_per_egg = v_avg where product_id = m.product_id;
  update sale_costs sc set cogs = coalesce((select round(sum(-x.qty_eggs * x.unit_cost), 2) from inventory_movements x where x.ref_id = sc.sale_id and x.movement_type = 'sale'), sc.cogs)
    where sc.sale_id in (select ref_id from inventory_movements where product_id = m.product_id and movement_type = 'sale');
  insert into cost_corrections(business_id, product_id, movement_id, old_total, new_total, reason, changes, created_by)
    values (m.business_id, m.product_id, m.id, v_old_total, p_new_total, trim(p_reason), v_changes, auth.uid());
  insert into audit_logs(business_id, user_id, action, record_type, record_id, old_value, new_value, reason)
    values (m.business_id, auth.uid(), 'purchase_cost_corrected', 'inventory_movements', m.id, jsonb_build_object('total', v_old_total), jsonb_build_object('total', p_new_total), trim(p_reason));
  perform set_config('app.cost_correction', 'off', true);
end $$;
revoke all on function correct_purchase_cost from public, anon;
grant execute on function correct_purchase_cost to authenticated;
revoke all on function movement_guard from public, anon, authenticated;
