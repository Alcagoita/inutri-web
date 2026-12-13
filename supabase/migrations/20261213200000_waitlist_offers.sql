-- INU-97: the waiting list at work (decided in INU-93). docs/modelo-de-dados.md in inutri, "Waitlist rules".
-- No new table or column: these are the server's rules over public.waitlist.
--
-- * When a time opens (an appointment is cancelled or moved, or she opens a period), the first patients on the
--   list that it fits are offered it, in the order they joined, one time each. A declined request opens nothing.
-- * An offer holds nothing: the time stays free for everyone until someone requests it, and every request still
--   needs her approval. An offer whose time passed, was taken or was closed goes back to waiting, in its place.
-- * Booking the consult type before her date sets `booked`. If that request is declined or cancelled before being
--   approved, she is back on the list in the same place.
-- * Leaving the list with an offer passes the time to the next one.
-- * Each offer queues one email (pg_net, EU function waitlist-offer-email), with the day and the time only.

create extension if not exists pg_net with schema extensions;

-- Rows changed by these rules run inside another trigger, for other patients too: only a patient's own direct
-- write is limited to joining and leaving.
create or replace function public.waitlist_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.consult_types ct join public.patients p on p.professional_id = ct.professional_id
    where ct.id = new.consult_type_id and p.id = new.patient_id
  ) then
    raise exception 'the consult type belongs to another professional' using errcode = '23514';
  end if;

  if pg_trigger_depth() = 1 and coalesce(current_setting('role', true), 'none') = 'authenticated'
     and not public.owns_patient(new.patient_id) then
    -- The patient joins (waiting) or leaves; the professional offers and books.
    if tg_op = 'INSERT' then
      if new.status <> 'waiting' or new.offered_at is not null then
        raise exception 'the patient only joins the list' using errcode = '42501';
      end if;
      new.created_at := now();
    elsif (to_jsonb(new) - 'status') <> (to_jsonb(old) - 'status')
          or new.status <> 'left' or old.status not in ('waiting', 'offered') then
      raise exception 'the patient only leaves the list' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Offering
-- ---------------------------------------------------------------------------
-- Offers whose time is no longer free (passed, taken, closed or archived) go back to waiting, in their place.
create function public.waitlist_release(p_professional uuid) returns void
language sql volatile security definer set search_path = '' as $$
  update public.waitlist w set status = 'waiting', offered_at = null, offered_starts_at = null
  from public.consult_types ct
  where ct.id = w.consult_type_id and ct.professional_id = p_professional and w.status = 'offered'
    and not exists (
      select 1 from public.agenda_slots(p_professional, ct.id, w.offered_starts_at,
                                        w.offered_starts_at + make_interval(mins => ct.duration_minutes)) s
      where s.starts_at = w.offered_starts_at
    );
$$;

-- Offers the free times that share [p_from, p_to), at most 92 days ahead, to the patients waiting, first come
-- first served: each gets the earliest one of her consult type, before her date, not offered to someone else and
-- not one she already asked for and lost. With p_availability, only times of that period.
create function public.waitlist_offer(p_professional uuid, p_from timestamptz, p_to timestamptz,
                                      p_availability uuid default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_entry record;
  v_start timestamptz;
begin
  -- One at a time per professional, so two openings never offer the same time twice.
  perform pg_advisory_xact_lock(hashtextextended('waitlist:' || p_professional, 0));
  perform public.waitlist_release(p_professional);

  for v_entry in
    select w.id, w.patient_id, w.consult_type_id, w.until_date, make_interval(mins => ct.duration_minutes) as len
    from public.waitlist w
    join public.patients p on p.id = w.patient_id
    join public.consult_types ct on ct.id = w.consult_type_id
    where p.professional_id = p_professional and p.status = 'active' and w.status = 'waiting'
      and w.until_date > (now() at time zone 'Europe/Lisbon')::date
    order by w.created_at, w.id
  loop
    select s.starts_at into v_start
    from public.agenda_slots(p_professional, v_entry.consult_type_id, greatest(p_from - v_entry.len, now()),
                             least(p_to + v_entry.len, now() + interval '92 days')) s
    where s.starts_at < p_to and s.ends_at > p_from
      and (s.starts_at at time zone 'Europe/Lisbon')::date < v_entry.until_date
      and not exists (
        select 1 from public.waitlist o join public.consult_types oct on oct.id = o.consult_type_id
        where oct.professional_id = p_professional and o.status = 'offered'
          and tstzrange(o.offered_starts_at, o.offered_starts_at + make_interval(mins => oct.duration_minutes))
              && tstzrange(s.starts_at, s.ends_at)
      )
      and not exists (
        select 1 from public.appointments a
        where a.patient_id = v_entry.patient_id and a.starts_at = s.starts_at and a.status in ('declined', 'cancelled')
      )
      and (p_availability is null or exists (
        select 1 from public.availability av
        join public.availability_consult_types act
          on act.availability_id = av.id and act.consult_type_id = v_entry.consult_type_id
        cross join lateral (
          select s.starts_at at time zone 'Europe/Lisbon' as starts, s.ends_at at time zone 'Europe/Lisbon' as ends
        ) t
        where av.id = p_availability and av.location_id = s.location_id
          and (av.on_date = t.starts::date
               or (av.weekday = extract(isodow from t.starts)::int - 1 and t.starts::date >= av.valid_from
                   and (av.valid_until is null or t.starts::date <= av.valid_until)))
          and t.starts::time >= av.starts_at and t.ends::time <= av.ends_at
      ))
    order by s.starts_at
    limit 1;

    if found then
      update public.waitlist set status = 'offered', offered_at = now(), offered_starts_at = v_start
        where id = v_entry.id;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- The email of an offer
-- ---------------------------------------------------------------------------
-- Whether offers leave by email: the address and the secret of the function are in the Vault (README).
create function public.waitlist_email_ready() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select count(*) = 2 from vault.decrypted_secrets
          where name in ('waitlist_email_url', 'waitlist_email_secret') and coalesce(decrypted_secret, '') <> '');
exception when others then
  return false;
end;
$$;

-- Queues the email after the transaction commits. It sends only the row's id; the function reads the rest.
-- A failure here never blocks the offer, which the app shows anyway.
create function public.waitlist_queue_email(p_waitlist_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.waitlist_email_ready() then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'waitlist_email_url'),
    body := jsonb_build_object('waitlistId', p_waitlist_id),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-region', 'eu-west-1',
      'x-waitlist-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'waitlist_email_secret'))
  );
exception when others then
  raise warning 'waiting-list email not queued: %', sqlstate;
end;
$$;

-- ---------------------------------------------------------------------------
-- When it runs
-- ---------------------------------------------------------------------------
create function public.waitlist_after_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_type public.consult_types%rowtype;
begin
  if new.status = 'offered'
     and (tg_op = 'INSERT' or old.status <> 'offered' or old.offered_starts_at <> new.offered_starts_at) then
    perform public.waitlist_queue_email(new.id);
  end if;

  -- She let an offer go (left, booked another time, or was offered another one): the next one in line.
  if tg_op = 'UPDATE' and old.status = 'offered'
     and (new.status in ('left', 'booked')
          or (new.status = 'offered' and new.offered_starts_at <> old.offered_starts_at)) then
    select * into v_type from public.consult_types where id = old.consult_type_id;
    perform public.waitlist_offer(v_type.professional_id, old.offered_starts_at,
                                  old.offered_starts_at + make_interval(mins => v_type.duration_minutes));
  end if;
  return null;
end;
$$;

create trigger waitlist_after_write after insert or update on public.waitlist
  for each row execute function public.waitlist_after_write();

create function public.appointments_follow_waitlist() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_holds boolean := new.status in ('requested', 'confirmed');
  v_held boolean := tg_op = 'UPDATE' and old.status in ('requested', 'confirmed');
  v_changed boolean := tg_op = 'INSERT'
    or (old.starts_at, old.ends_at, old.consult_type_id) is distinct from (new.starts_at, new.ends_at, new.consult_type_id);
  v_day date := (new.starts_at at time zone 'Europe/Lisbon')::date;
begin
  if v_holds and v_changed then
    -- She has the earlier consult she was waiting for.
    if new.patient_id is not null and new.starts_at > now() then
      update public.waitlist set status = 'booked'
        where patient_id = new.patient_id and consult_type_id = new.consult_type_id
          and status in ('waiting', 'offered') and v_day < until_date;
    end if;
    -- The same time may have been offered to someone else.
    perform public.waitlist_release(new.professional_id);
  end if;

  if tg_op = 'UPDATE' and old.status = 'requested' and new.status in ('declined', 'cancelled')
     and new.patient_id is not null then
    -- The request did not become a consult: back on the list, in the same place.
    update public.waitlist set status = 'waiting', offered_at = null, offered_starts_at = null
      where id = (
        select w.id from public.waitlist w
        where w.patient_id = new.patient_id and w.consult_type_id = new.consult_type_id and w.status = 'booked'
          and w.created_at <= new.created_at and v_day < w.until_date
          and w.until_date > (now() at time zone 'Europe/Lisbon')::date
          and not exists (
            select 1 from public.waitlist o
            where o.patient_id = w.patient_id and o.consult_type_id = w.consult_type_id
              and o.status in ('waiting', 'offered'))
          and not exists (
            select 1 from public.appointments a
            where a.patient_id = w.patient_id and a.consult_type_id = w.consult_type_id
              and a.status in ('requested', 'confirmed') and a.created_at >= w.created_at
              and (a.starts_at at time zone 'Europe/Lisbon')::date < w.until_date)
        order by w.created_at desc limit 1
      );
  end if;

  -- A time opened: cancelled or moved. After a declined request she decides whom to offer it to.
  if v_held and old.ends_at > now() and (new.status = 'cancelled' or (v_holds and v_changed)) then
    perform public.waitlist_offer(new.professional_id, old.starts_at, old.ends_at);
  end if;
  return null;
end;
$$;

create trigger appointments_follow_waitlist after insert or update on public.appointments
  for each row execute function public.appointments_follow_waitlist();

-- A period takes requests once it has its consult types; all of them arrive in one statement.
create function public.availability_types_follow_waitlist() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_period record;
begin
  for v_period in
    select distinct a.id, a.professional_id from new_rows n join public.availability a on a.id = n.availability_id
  loop
    perform public.waitlist_offer(v_period.professional_id, now(), now() + interval '92 days', v_period.id);
  end loop;
  return null;
end;
$$;

create trigger availability_types_follow_waitlist after insert on public.availability_consult_types
  referencing new table as new_rows
  for each statement execute function public.availability_types_follow_waitlist();

-- A closed period takes its offers away.
create function public.availability_follow_waitlist() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.waitlist_release(old.professional_id);
  return null;
end;
$$;

create trigger availability_follow_waitlist after delete on public.availability
  for each row execute function public.availability_follow_waitlist();

-- ---------------------------------------------------------------------------
-- Offering by hand, from the website
-- ---------------------------------------------------------------------------
-- The professional offers a free time before her date to anyone on her list, whatever the order. Returns whether
-- the patient's email was queued. Errors: PT404 no longer on the list, PT409 the time is not free.
create function public.offer_waitlist_time(p_waitlist_id uuid, p_starts_at timestamptz) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_entry public.waitlist%rowtype;
  v_email text;
begin
  select w.* into v_entry from public.waitlist w where w.id = p_waitlist_id;
  if not found or not public.owns_patient(v_entry.patient_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('waitlist:' || auth.uid(), 0));
  select w.* into v_entry from public.waitlist w where w.id = p_waitlist_id for update;
  if v_entry.status not in ('waiting', 'offered') then
    raise exception 'no longer on the list' using errcode = 'PT404';
  end if;
  if (p_starts_at at time zone 'Europe/Lisbon')::date >= v_entry.until_date or not exists (
    select 1 from public.agenda_slots(auth.uid(), v_entry.consult_type_id, p_starts_at, p_starts_at + interval '1 day') s
    where s.starts_at = p_starts_at
  ) then
    raise exception 'this time is not free' using errcode = 'PT409';
  end if;

  update public.waitlist set status = 'offered', offered_at = now(), offered_starts_at = p_starts_at
    where id = v_entry.id;
  select email into v_email from public.patients where id = v_entry.patient_id;
  return v_email is not null and public.waitlist_email_ready();
end;
$$;

revoke all on function public.waitlist_release(uuid), public.waitlist_offer(uuid, timestamptz, timestamptz, uuid),
  public.waitlist_email_ready(), public.waitlist_queue_email(uuid), public.waitlist_after_write(),
  public.appointments_follow_waitlist(), public.availability_types_follow_waitlist(),
  public.availability_follow_waitlist(), public.offer_waitlist_time(uuid, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.offer_waitlist_time(uuid, timestamptz) to authenticated;
