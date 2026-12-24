-- Corrected scans saved as labelled training samples + owner-editable cloud model id
create table training_samples (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  scan_id uuid references camera_scans(id) on delete set null,
  image_path text not null,
  width int not null check (width between 100 and 6000), height int not null check (height between 100 and 6000),
  boxes jsonb not null,
  egg_count int not null check (egg_count between 1 and 500),
  engine text,
  status text not null default 'new' check (status in ('new','sent','failed')),
  roboflow_image_id text, error text,
  created_at timestamptz not null default now(), sent_at timestamptz
);
create index on training_samples (business_id, status); create index on training_samples (created_by); create index on training_samples (scan_id);
alter table training_samples enable row level security;
create policy r_ts on training_samples for select using (member_role(business_id) = 'owner');

create function record_training_sample(p_business uuid, p_scan uuid, p_path text, p_w int, p_h int, p_boxes jsonb, p_engine text)
returns uuid language plpgsql security definer set search_path=public as $$
declare sid uuid;
begin
  if member_role(p_business) is null then raise exception 'not allowed'; end if;
  if p_path !~ ('^' || p_business::text || '/scans/[0-9a-f-]{36}\.jpg$') then raise exception 'invalid image path'; end if;
  if jsonb_typeof(p_boxes) <> 'array' or jsonb_array_length(p_boxes) not between 1 and 500 then raise exception 'invalid boxes'; end if;
  if p_scan is not null and not exists (select 1 from camera_scans where id=p_scan and business_id=p_business and created_by=auth.uid()) then raise exception 'unknown scan'; end if;
  insert into training_samples(business_id,created_by,scan_id,image_path,width,height,boxes,egg_count,engine)
    values (p_business,auth.uid(),p_scan,p_path,p_w,p_h,p_boxes,jsonb_array_length(p_boxes),left(p_engine,20)) returning id into sid;
  return sid;
end $$;

create function mark_training_sample(p_id uuid, p_status text, p_rf_id text, p_error text) returns void language plpgsql security definer set search_path=public as $$
declare s training_samples;
begin
  select * into s from training_samples where id=p_id;
  if not found then raise exception 'unknown sample'; end if;
  if member_role(s.business_id) <> 'owner' then raise exception 'not allowed'; end if;
  if p_status not in ('new','sent','failed') then raise exception 'invalid status'; end if;
  update training_samples set status=p_status, roboflow_image_id=coalesce(p_rf_id,roboflow_image_id), error=left(p_error,300), sent_at=case when p_status='sent' then now() else sent_at end where id=p_id;
end $$;

create function delete_training_samples(p_business uuid, p_ids uuid[]) returns int language plpgsql security definer set search_path=public as $$
declare n int;
begin
  if member_role(p_business) <> 'owner' then raise exception 'not allowed'; end if;
  delete from training_samples where business_id=p_business and id = any(p_ids); get diagnostics n = row_count;
  insert into audit_logs(business_id,user_id,action,record_type,new_value) values (p_business,auth.uid(),'training_samples_deleted','training_samples',jsonb_build_object('count',n));
  return n;
end $$;

create table counter_settings (
  business_id uuid primary key references businesses(id) on delete cascade,
  model_id text not null check (model_id ~ '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$'),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
create index on counter_settings (updated_by);
alter table counter_settings enable row level security;
create policy r_cs on counter_settings for select using (member_role(business_id) is not null);

create function set_counter_model(p_business uuid, p_model text) returns void language plpgsql security definer set search_path=public as $$
begin
  if member_role(p_business) <> 'owner' then raise exception 'only the owner can change the counter model'; end if;
  if trim(p_model) !~ '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$' then raise exception 'model id must look like workspace/model-id or project/version'; end if;
  insert into counter_settings(business_id,model_id,updated_by) values (p_business,trim(p_model),auth.uid())
    on conflict (business_id) do update set model_id=excluded.model_id, updated_by=excluded.updated_by, updated_at=now();
  insert into audit_logs(business_id,user_id,action,record_type,new_value) values (p_business,auth.uid(),'counter_model_changed','counter_settings',jsonb_build_object('model',trim(p_model)));
end $$;

revoke all on function record_training_sample, mark_training_sample, delete_training_samples, set_counter_model from public, anon;
grant execute on function record_training_sample, mark_training_sample, delete_training_samples, set_counter_model to authenticated;
