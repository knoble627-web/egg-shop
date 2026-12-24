-- Teaching the counter is restricted to the app developer (an app_admins email), not every shop owner
drop policy r_ts on training_samples;
create policy r_ts on training_samples for select using (member_role(business_id) = 'owner' and is_app_admin());

create or replace function mark_training_sample(p_id uuid, p_status text, p_rf_id text, p_error text) returns void language plpgsql security definer set search_path=public as $$
declare s training_samples;
begin
  select * into s from training_samples where id=p_id;
  if not found then raise exception 'unknown sample'; end if;
  if member_role(s.business_id) <> 'owner' or not is_app_admin() then raise exception 'not allowed'; end if;
  if p_status not in ('new','sent','failed') then raise exception 'invalid status'; end if;
  update training_samples set status=p_status, roboflow_image_id=coalesce(p_rf_id,roboflow_image_id), error=left(p_error,300), sent_at=case when p_status='sent' then now() else sent_at end where id=p_id;
end $$;

create or replace function delete_training_samples(p_business uuid, p_ids uuid[]) returns int language plpgsql security definer set search_path=public as $$
declare n int;
begin
  if member_role(p_business) <> 'owner' or not is_app_admin() then raise exception 'not allowed'; end if;
  delete from training_samples where business_id=p_business and id = any(p_ids); get diagnostics n = row_count;
  insert into audit_logs(business_id,user_id,action,record_type,new_value) values (p_business,auth.uid(),'training_samples_deleted','training_samples',jsonb_build_object('count',n));
  return n;
end $$;

create or replace function set_counter_model(p_business uuid, p_model text) returns void language plpgsql security definer set search_path=public as $$
begin
  if member_role(p_business) <> 'owner' or not is_app_admin() then raise exception 'only the app developer can change the counter model'; end if;
  if trim(p_model) !~ '^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$' then raise exception 'model id must look like workspace/model-id or project/version'; end if;
  insert into counter_settings(business_id,model_id,updated_by) values (p_business,trim(p_model),auth.uid())
    on conflict (business_id) do update set model_id=excluded.model_id, updated_by=excluded.updated_by, updated_at=now();
  insert into audit_logs(business_id,user_id,action,record_type,new_value) values (p_business,auth.uid(),'counter_model_changed','counter_settings',jsonb_build_object('model',trim(p_model)));
end $$;
