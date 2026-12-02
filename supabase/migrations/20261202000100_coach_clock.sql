-- GPS time in / out, same rules as coachWorkspaceClock_ in Portals.gs:
-- accuracy must be within 100 m, coach must be within 100 m of the studio,
-- only one open log, time out only for today's open log.
create or replace function coach_clock(mode text, lat double precision, lng double precision, accuracy_m double precision)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_coach text;
  s_lat double precision; s_lng double precision;
  dist double precision;
  v_open coach_time_logs%rowtype;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  select id into v_coach from coaches
   where lower(email) = lower(auth.jwt() ->> 'email') and active limit 1;
  if v_coach is null then raise exception 'This account is not linked to an active coach.'; end if;
  if mode not in ('in','out') then raise exception 'Invalid request.'; end if;

  select value::double precision into s_lat from app_settings where key = 'studio_gps_lat';
  select value::double precision into s_lng from app_settings where key = 'studio_gps_lng';
  if s_lat is null or s_lng is null then raise exception 'The studio GPS location has not been configured.'; end if;

  if lat is null or lng is null or abs(lat) > 90 or abs(lng) > 180 or accuracy_m is null or accuracy_m <= 0 or accuracy_m > 100 then
    raise exception 'Location accuracy must be within 100 meters. Move outdoors and try again.';
  end if;

  dist := 12742000 * asin(sqrt(least(1,
    sin(radians(lat - s_lat) / 2) ^ 2 + cos(radians(s_lat)) * cos(radians(lat)) * sin(radians(lng - s_lng) / 2) ^ 2)));
  if dist > 100 then raise exception 'You must be within 100 meters of SHERO Studio.'; end if;

  select * into v_open from coach_time_logs
   where coach_id = v_coach and time_in is not null and time_out is null
   order by time_in desc limit 1;

  if mode = 'in' then
    if v_open.id is not null then raise exception 'You already have an open time log.'; end if;
    insert into coach_time_logs (coach_id, date, time_in, lat_in, lng_in, accuracy_in_m)
    values (v_coach, v_today, now(), lat, lng, accuracy_m);
  else
    if v_open.id is null or v_open.date <> v_today then
      raise exception 'No open time-in record for today. Contact Admin for an older open log.';
    end if;
    update coach_time_logs set time_out = now(), lat_out = lat, lng_out = lng, accuracy_out_m = accuracy_m, updated_at = now()
     where id = v_open.id;
  end if;
  return json_build_object('time', to_char(now() at time zone 'Asia/Manila', 'HH24:MI:SS'));
end $$;
revoke execute on function coach_clock(text,double precision,double precision,double precision) from anon, public;
grant execute on function coach_clock(text,double precision,double precision,double precision) to authenticated;
