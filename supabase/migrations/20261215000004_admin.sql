create table app_admins (email text primary key);
alter table app_admins enable row level security;
insert into app_admins(email) values ('knoble627@gmail.com');
create or replace function create_business(p_name text) returns uuid language plpgsql security definer set search_path=public as $$
declare b uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from app_admins a join auth.users u on lower(u.email) = lower(a.email)
                 where u.id = auth.uid() and u.email_confirmed_at is not null) then
    raise exception 'Only the system administrator can create a shop.';
  end if;
  insert into businesses(name) values (p_name) returning id into b;
  insert into business_members(business_id,user_id,role) values (b,auth.uid(),'owner');
  perform seed_expense_categories(b);
  insert into audit_logs(business_id,user_id,action,record_type,record_id) values (b,auth.uid(),'business_created','businesses',b);
  return b;
end $$;
