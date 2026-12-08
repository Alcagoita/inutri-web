-- INU-94: the agenda, open periods, appointments, waiting list and public requests (decided in INU-93).
-- docs/modelo-de-dados.md in inutri, "Agenda" and "Access rules" (Agenda, professional / patient / public page).
-- Times are timestamptz; days and hours of the open periods are read in Lisbon time.
-- Prices are informative only: no payments.

create type public.location_kind as enum ('in_person', 'online');
create type public.appointment_status as enum ('requested', 'confirmed', 'declined', 'cancelled');
create type public.appointment_origin as enum ('professional', 'app', 'public');
create type public.agenda_actor as enum ('professional', 'patient');
create type public.waitlist_status as enum ('waiting', 'offered', 'booked', 'left');

-- The address of her public booking page (/marcar/<slug>). Empty: no public page.
alter table public.professionals add column booking_slug text unique
  check (booking_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.consult_types (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  duration_minutes integer not null check (duration_minutes > 0),
  price_eur numeric(8, 2) check (price_eur >= 0),
  active boolean not null default true,
  -- Lets the other tables check, with a foreign key, that a type belongs to the same professional.
  unique (id, professional_id)
);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  kind public.location_kind not null,
  name text not null check (btrim(name) <> ''),
  address text,
  -- The link of her own video room, pasted by her. The product never creates links.
  meeting_url text,
  active boolean not null default true,
  unique (id, professional_id),
  constraint locations_kind_fields check (
    (kind = 'in_person' and address is not null and btrim(address) <> '' and meeting_url is null)
    or (kind = 'online' and address is null and meeting_url is not null and meeting_url ~ '^https://\S+$')
  )
);

-- The periods she opens for requests: one day (on_date) or every week (weekday, 0 = Monday … 6 = Sunday).
create table public.availability (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  location_id uuid not null,
  on_date date,
  weekday smallint check (weekday between 0 and 6),
  valid_from date,
  valid_until date,
  starts_at time not null,
  ends_at time not null,
  foreign key (location_id, professional_id) references public.locations (id, professional_id) on delete cascade,
  constraint availability_hours check (starts_at < ends_at),
  constraint availability_day_or_weekday check ((on_date is null) <> (weekday is null)),
  constraint availability_weekly_from check (weekday is null or valid_from is not null),
  constraint availability_one_day_no_range check (on_date is null or (valid_from is null and valid_until is null)),
  constraint availability_range check (valid_until is null or valid_from <= valid_until)
);
create index on public.availability (professional_id);

create table public.availability_consult_types (
  availability_id uuid not null references public.availability (id) on delete cascade,
  consult_type_id uuid not null references public.consult_types (id) on delete cascade,
  primary key (availability_id, consult_type_id)
);

-- A request from the public page, by someone without the app (INU-98). Only the hash of the email token
-- is stored. The requested time is kept here until the email is confirmed; only then does it reach the agenda.
create table public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  consult_type_id uuid not null,
  location_id uuid not null,
  starts_at timestamptz not null,
  name text not null check (btrim(name) <> ''),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text not null check (btrim(phone) <> ''),
  note text,
  privacy_text_version text not null,
  email_token_hash text not null unique check (email_token_hash ~ '^[0-9a-f]{64}$'),
  -- Hash of the sender's network address, for the rate limit only.
  address_hash text,
  expires_at timestamptz not null,
  email_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  patient_id uuid references public.patients (id) on delete set null,
  foreign key (consult_type_id, professional_id) references public.consult_types (id, professional_id),
  foreign key (location_id, professional_id) references public.locations (id, professional_id)
);
create index on public.booking_requests (professional_id);
create index on public.booking_requests (email, created_at);
create index on public.booking_requests (address_hash, created_at);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals (id) on delete cascade,
  patient_id uuid references public.patients (id) on delete cascade,
  booking_request_id uuid unique references public.booking_requests (id),
  consult_type_id uuid not null,
  location_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- Copied from the type when booked, so a later price change does not rewrite history.
  price_eur numeric(8, 2) check (price_eur >= 0),
  status public.appointment_status not null,
  origin public.appointment_origin not null,
  -- Her note when she declines or cancels, shown only in the app.
  message text,
  cancelled_by public.agenda_actor,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  patient_seen_at timestamptz,
  foreign key (consult_type_id, professional_id) references public.consult_types (id, professional_id),
  foreign key (location_id, professional_id) references public.locations (id, professional_id),
  constraint appointments_times check (starts_at < ends_at),
  constraint appointments_patient check (origin = 'public' or patient_id is not null),
  constraint appointments_public_request check ((origin = 'public') = (booking_request_id is not null)),
  constraint appointments_public_confirmed check (not (origin = 'public' and status = 'confirmed' and patient_id is null)),
  constraint appointments_cancelled_by check ((status = 'cancelled') = (cancelled_by is not null)),
  -- No overlap: two requested or confirmed appointments of the same professional never share time.
  constraint appointments_no_overlap exclude using gist (
    professional_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status in ('requested', 'confirmed'))
);
create index on public.appointments (patient_id, starts_at);
create index on public.appointments (professional_id, starts_at);

create table public.waitlist (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  consult_type_id uuid not null references public.consult_types (id) on delete cascade,
  -- She wants a consult before this date.
  until_date date not null,
  -- The order of the list.
  created_at timestamptz not null default now(),
  status public.waitlist_status not null default 'waiting',
  offered_at timestamptz,
  offered_starts_at timestamptz,
  constraint waitlist_offer check ((offered_at is null) = (offered_starts_at is null))
);
-- One waiting or offered row per patient and type.
create unique index waitlist_one_open_per_type on public.waitlist (patient_id, consult_type_id)
  where status in ('waiting', 'offered');
create index on public.waitlist (consult_type_id, created_at);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- The professional of the signed-in patient.
create function public.my_professional_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select professional_id from public.patients where id = public.my_patient_id();
$$;

-- Free times, for the functions below only (no role can call it directly): periods of `availability`
-- that accept the type, cut by the type's duration from the period's start, minus requested and confirmed
-- appointments and minus the past. At most 93 days at a time.
create function public.agenda_slots(p_professional uuid, p_consult_type uuid, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz, location_id uuid,
               location_kind public.location_kind, location_name text)
language sql stable security definer set search_path = '' as $$
  with ty as (
    select make_interval(mins => ct.duration_minutes) as len
    from public.consult_types ct
    where ct.id = p_consult_type and ct.professional_id = p_professional and ct.active
  ),
  days as (
    select d::date as day
    from generate_series((p_from at time zone 'Europe/Lisbon')::date,
                         (p_to at time zone 'Europe/Lisbon')::date, interval '1 day') as d
    where p_to > p_from and p_to - p_from <= interval '93 days'
  ),
  periods as (
    select a.location_id, days.day, a.starts_at as period_start, a.ends_at as period_end
    from public.availability a
    join public.availability_consult_types act
      on act.availability_id = a.id and act.consult_type_id = p_consult_type
    join days
      on a.on_date = days.day
      or (a.weekday = extract(isodow from days.day)::int - 1
          and days.day >= a.valid_from and (a.valid_until is null or days.day <= a.valid_until))
    where a.professional_id = p_professional
  ),
  slots as (
    select distinct (s.ts at time zone 'Europe/Lisbon') as slot_start,
                    ((s.ts + ty.len) at time zone 'Europe/Lisbon') as slot_end,
                    p.location_id as slot_location
    from periods p
    cross join ty
    cross join lateral generate_series(p.day + p.period_start, p.day + p.period_end - ty.len, ty.len) as s (ts)
  )
  select s.slot_start, s.slot_end, l.id, l.kind, l.name
  from slots s
  join public.locations l on l.id = s.slot_location and l.active
  where s.slot_start >= p_from and s.slot_end <= p_to and s.slot_start > now()
    and not exists (
      select 1 from public.appointments ap
      where ap.professional_id = p_professional
        and ap.status in ('requested', 'confirmed')
        and tstzrange(ap.starts_at, ap.ends_at) && tstzrange(s.slot_start, s.slot_end)
    )
  order by s.slot_start, l.name;
$$;

-- Free times for the website and the app: the professional (with the second step) or one of her patients.
-- Returns the start and end of each free time with the location's id, kind and name only.
create function public.free_slots(p_professional_id uuid, p_consult_type_id uuid, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz, location_id uuid,
               location_kind public.location_kind, location_name text)
language sql stable security definer set search_path = '' as $$
  select s.starts_at, s.ends_at, s.location_id, s.location_kind, s.location_name
  from public.agenda_slots(p_professional_id, p_consult_type_id, p_from, p_to) as s
  where (public.is_professional() and p_professional_id = auth.uid())
     or p_professional_id = public.my_professional_id();
$$;

-- The patient's view of her professional's locations: active ones and those of her own appointments.
-- The video-room link only where she has a confirmed appointment at that location.
create function public.my_locations()
returns table (id uuid, kind public.location_kind, name text, address text, meeting_url text)
language sql stable security definer set search_path = '' as $$
  select l.id, l.kind, l.name, l.address,
         case when exists (
           select 1 from public.appointments a
           where a.location_id = l.id and a.patient_id = public.my_patient_id() and a.status = 'confirmed'
         ) then l.meeting_url end
  from public.locations l
  where l.professional_id = public.my_professional_id()
    and (l.active or exists (
      select 1 from public.appointments a where a.location_id = l.id and a.patient_id = public.my_patient_id()
    ))
  order by l.name;
$$;

-- ---------------------------------------------------------------------------
-- Appointment rules
-- ---------------------------------------------------------------------------
create function public.appointments_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_type public.consult_types%rowtype;
  -- The server (service role, or the database owner) is trusted; anon reaches no table at all.
  v_server boolean := coalesce(current_setting('role', true), 'none') <> 'authenticated';
  v_owner boolean;
  v_patient boolean;
begin
  if tg_op = 'INSERT' and new.professional_id is null and new.patient_id is not null then
    select professional_id into new.professional_id from public.patients where id = new.patient_id;
  end if;

  v_owner := not v_server and public.is_professional() and new.professional_id = auth.uid();
  v_patient := not v_server and not v_owner and public.my_patient_id() is not null
               and coalesce(case when tg_op = 'UPDATE' then old.patient_id end, new.patient_id) = public.my_patient_id();
  if not (v_server or v_owner or v_patient) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if new.patient_id is not null
     and not exists (select 1 from public.patients where id = new.patient_id and professional_id = new.professional_id) then
    raise exception 'the patient belongs to another professional' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    select * into v_type from public.consult_types
      where id = new.consult_type_id and professional_id = new.professional_id;
    if not found then
      raise exception 'unknown consult type' using errcode = '23503';
    end if;
    new.created_at := now();
    new.decided_at := null;
    new.patient_seen_at := null;
    new.cancelled_by := null;

    if v_patient then
      -- The patient only requests, for herself, in a free time, at the type's duration and price.
      if new.origin <> 'app' or new.status <> 'requested' then
        raise exception 'the patient only requests' using errcode = '42501';
      end if;
      new.ends_at := new.starts_at + make_interval(mins => v_type.duration_minutes);
      new.price_eur := v_type.price_eur;
      new.message := null;
      if not exists (
        select 1 from public.agenda_slots(new.professional_id, new.consult_type_id, new.starts_at, new.ends_at) s
        where s.starts_at = new.starts_at and s.location_id = new.location_id
      ) then
        raise exception 'this time is not free' using errcode = '23514';
      end if;
    else
      if v_owner and (new.origin <> 'professional' or new.status <> 'confirmed') then
        raise exception 'the professional books confirmed appointments' using errcode = '23514';
      end if;
      if v_server and new.status not in ('requested', 'confirmed') then
        raise exception 'a new appointment is requested or confirmed' using errcode = '23514';
      end if;
      new.ends_at := coalesce(new.ends_at, new.starts_at + make_interval(mins => v_type.duration_minutes));
      new.price_eur := coalesce(new.price_eur, v_type.price_eur);
    end if;
    return new;
  end if;

  -- UPDATE: who, origin and request never change.
  if new.professional_id <> old.professional_id or new.origin <> old.origin or new.created_at <> old.created_at
     or new.booking_request_id is distinct from old.booking_request_id then
    raise exception 'these fields do not change' using errcode = '42501';
  end if;

  if v_patient then
    -- She cancels her own request and marks a notice as seen; nothing else.
    if (to_jsonb(new) - array['status', 'cancelled_by', 'patient_seen_at'])
       <> (to_jsonb(old) - array['status', 'cancelled_by', 'patient_seen_at']) then
      raise exception 'the patient only cancels her request or marks it seen' using errcode = '42501';
    end if;
    if new.status <> old.status then
      if not (old.status = 'requested' and new.status = 'cancelled') then
        raise exception 'the patient only cancels her own request' using errcode = '42501';
      end if;
      new.cancelled_by := 'patient';
    else
      new.cancelled_by := old.cancelled_by;
    end if;
    return new;
  end if;

  if v_owner then
    -- The patient is set only once, when she approves a public request.
    if new.patient_id is distinct from old.patient_id and not (old.origin = 'public' and old.patient_id is null) then
      raise exception 'the patient of an appointment does not change' using errcode = '42501';
    end if;
    new.patient_seen_at := case when new.status <> old.status then null else old.patient_seen_at end;
  end if;

  new.decided_at := old.decided_at;
  if new.status <> old.status then
    if old.status = 'requested' and new.status in ('confirmed', 'declined') then
      new.decided_at := now();
    elsif (old.status = 'requested' or old.status = 'confirmed') and new.status = 'cancelled' then
      new.cancelled_by := case when v_owner then 'professional' else coalesce(new.cancelled_by, 'professional') end;
    else
      raise exception 'an appointment cannot move from % to %', old.status, new.status using errcode = '23514';
    end if;
  elsif new.status <> 'cancelled' then
    new.cancelled_by := null;
  end if;
  return new;
end;
$$;

create trigger appointments_before_write before insert or update on public.appointments
  for each row execute function public.appointments_before_write();

-- While a patient has a future confirmed appointment, next_consult_date follows the earliest one.
-- Without one, the professional still sets it by hand.
create function public.appointments_follow_next_consult() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_patients uuid[];
  v_patient uuid;
  v_next timestamptz;
begin
  if tg_op = 'INSERT' then
    v_patients := array[new.patient_id];
  elsif tg_op = 'DELETE' then
    v_patients := array[old.patient_id];
  else
    v_patients := array[old.patient_id, new.patient_id];
  end if;

  foreach v_patient in array v_patients loop
    continue when v_patient is null;
    select min(starts_at) into v_next from public.appointments
      where patient_id = v_patient and status = 'confirmed' and starts_at > now();
    if v_next is not null then
      update public.patients set next_consult_date = (v_next at time zone 'Europe/Lisbon')::date
        where id = v_patient and next_consult_date is distinct from (v_next at time zone 'Europe/Lisbon')::date;
    end if;
  end loop;
  return null;
end;
$$;

create trigger appointments_follow_next_consult after insert or update or delete on public.appointments
  for each row execute function public.appointments_follow_next_consult();

-- ---------------------------------------------------------------------------
-- Waiting list rules
-- ---------------------------------------------------------------------------
create function public.waitlist_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.consult_types ct join public.patients p on p.professional_id = ct.professional_id
    where ct.id = new.consult_type_id and p.id = new.patient_id
  ) then
    raise exception 'the consult type belongs to another professional' using errcode = '23514';
  end if;

  if coalesce(current_setting('role', true), 'none') = 'authenticated' and not public.owns_patient(new.patient_id) then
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

create trigger waitlist_before_write before insert or update on public.waitlist
  for each row execute function public.waitlist_before_write();

-- ---------------------------------------------------------------------------
-- Public page (INU-98): no login and no table access, only these server functions.
-- ---------------------------------------------------------------------------
-- Free times of a public booking page: times and the location's kind and name, never names or links.
create function public.public_free_slots(p_booking_slug text, p_consult_type_id uuid, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz, location_id uuid,
               location_kind public.location_kind, location_name text)
language sql stable security definer set search_path = '' as $$
  select s.starts_at, s.ends_at, s.location_id, s.location_kind, s.location_name
  from public.professionals pr
  cross join lateral public.agenda_slots(pr.id, p_consult_type_id, p_from, p_to) as s
  where pr.booking_slug = p_booking_slug;
$$;

-- Stores a public request, called by the server that sends the confirmation email (it makes the token
-- and passes only its hash). Rate limit: 3 requests a day per email and 10 per network address.
-- Errors: PT404 no such page, PT429 too many requests, PT409 the time is not free.
create function public.request_public_booking(
  p_booking_slug text, p_consult_type_id uuid, p_location_id uuid, p_starts_at timestamptz,
  p_name text, p_email text, p_phone text, p_note text, p_privacy_text_version text,
  p_email_token_hash text, p_address_hash text
) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_professional uuid;
  v_email text := lower(btrim(p_email));
  v_id uuid;
begin
  select id into v_professional from public.professionals where booking_slug = p_booking_slug;
  if v_professional is null then
    raise exception 'no public booking page' using errcode = 'PT404';
  end if;

  if (select count(*) from public.booking_requests
      where email = v_email and created_at > now() - interval '1 day') >= 3
     or (p_address_hash is not null and (select count(*) from public.booking_requests
      where address_hash = p_address_hash and created_at > now() - interval '1 day') >= 10) then
    raise exception 'too many requests' using errcode = 'PT429';
  end if;

  if not exists (
    select 1 from public.agenda_slots(v_professional, p_consult_type_id, p_starts_at, p_starts_at + interval '1 day') s
    where s.starts_at = p_starts_at and s.location_id = p_location_id
  ) then
    raise exception 'this time is not free' using errcode = 'PT409';
  end if;

  insert into public.booking_requests (professional_id, consult_type_id, location_id, starts_at, name, email,
                                       phone, note, privacy_text_version, email_token_hash, address_hash, expires_at)
    values (v_professional, p_consult_type_id, p_location_id, p_starts_at, btrim(p_name), v_email,
            btrim(p_phone), nullif(btrim(p_note), ''), p_privacy_text_version, p_email_token_hash, p_address_hash,
            now() + interval '24 hours')
    returning id into v_id;
  return v_id;
end;
$$;

-- The email link: checks the token's hash and expiry, confirms the email and puts the request on the
-- agenda as `requested`, only if the time is still free. Returns only whether it worked.
create function public.confirm_public_booking(p_token text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_request public.booking_requests%rowtype;
begin
  if p_token is null or length(p_token) < 32 then
    return false;
  end if;

  select * into v_request from public.booking_requests
    where email_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
      and email_confirmed_at is null
      and expires_at > now()
    for update;
  if not found then
    return false;
  end if;

  if not exists (
    select 1 from public.agenda_slots(v_request.professional_id, v_request.consult_type_id,
                                      v_request.starts_at, v_request.starts_at + interval '1 day') s
    where s.starts_at = v_request.starts_at and s.location_id = v_request.location_id
  ) then
    return false;
  end if;

  begin
    insert into public.appointments (professional_id, booking_request_id, consult_type_id, location_id,
                                     starts_at, status, origin)
      values (v_request.professional_id, v_request.id, v_request.consult_type_id, v_request.location_id,
              v_request.starts_at, 'requested', 'public');
  exception when exclusion_violation then
    return false;
  end;
  update public.booking_requests set email_confirmed_at = now() where id = v_request.id;
  return true;
end;
$$;

-- Requests not confirmed by expires_at are deleted (run by the server).
create function public.delete_expired_booking_requests() returns integer
language sql volatile security definer set search_path = '' as $$
  with gone as (
    delete from public.booking_requests where email_confirmed_at is null and expires_at <= now() returning 1
  )
  select count(*)::int from gone;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.consult_types enable row level security;
alter table public.locations enable row level security;
alter table public.availability enable row level security;
alter table public.availability_consult_types enable row level security;
alter table public.booking_requests enable row level security;
alter table public.appointments enable row level security;
alter table public.waitlist enable row level security;

-- Professional (with the second step): her own agenda, for patients of every app status.
create policy professional_manages_consult_types on public.consult_types
  for all to authenticated
  using (professional_id = auth.uid() and public.is_professional())
  with check (professional_id = auth.uid() and public.is_professional());
create policy professional_manages_locations on public.locations
  for all to authenticated
  using (professional_id = auth.uid() and public.is_professional())
  with check (professional_id = auth.uid() and public.is_professional());
create policy professional_manages_availability on public.availability
  for all to authenticated
  using (professional_id = auth.uid() and public.is_professional())
  with check (professional_id = auth.uid() and public.is_professional());
create policy professional_manages_availability_consult_types on public.availability_consult_types
  for all to authenticated
  using (exists (select 1 from public.availability a where a.id = availability_id and a.professional_id = auth.uid())
         and public.is_professional())
  with check (exists (select 1 from public.availability a where a.id = availability_id and a.professional_id = auth.uid())
              and exists (select 1 from public.consult_types ct where ct.id = consult_type_id and ct.professional_id = auth.uid())
              and public.is_professional());
-- She is the only one who reads the name, email, phone and note of a public request.
create policy professional_manages_booking_requests on public.booking_requests
  for all to authenticated
  using (professional_id = auth.uid() and public.is_professional())
  with check (professional_id = auth.uid() and public.is_professional()
              and (patient_id is null or public.owns_patient(patient_id)));
create policy professional_manages_appointments on public.appointments
  for all to authenticated
  using (professional_id = auth.uid() and public.is_professional())
  with check (professional_id = auth.uid() and public.is_professional());
create policy professional_manages_waitlist on public.waitlist
  for all to authenticated
  using (public.owns_patient(patient_id))
  with check (public.owns_patient(patient_id));

-- Patient: the active consult types of her professional (and those of her own appointments).
-- Locations through my_locations(); free times only through free_slots(); never availability or requests.
create policy patient_reads_consult_types on public.consult_types
  for select to authenticated
  using (professional_id = public.my_professional_id()
         and (active or exists (select 1 from public.appointments a
                                where a.consult_type_id = consult_types.id and a.patient_id = public.my_patient_id())));
create policy patient_reads_own_appointments on public.appointments
  for select to authenticated using (patient_id = public.my_patient_id());
create policy patient_requests_appointment on public.appointments
  for insert to authenticated
  with check (patient_id = public.my_patient_id() and origin = 'app' and status = 'requested');
create policy patient_updates_own_appointments on public.appointments
  for update to authenticated
  using (patient_id = public.my_patient_id())
  with check (patient_id = public.my_patient_id());
create policy patient_reads_own_waitlist on public.waitlist
  for select to authenticated using (patient_id = public.my_patient_id());
create policy patient_joins_waitlist on public.waitlist
  for insert to authenticated with check (patient_id = public.my_patient_id() and status = 'waiting');
create policy patient_leaves_waitlist on public.waitlist
  for update to authenticated
  using (patient_id = public.my_patient_id())
  with check (patient_id = public.my_patient_id() and status = 'left');

-- ---------------------------------------------------------------------------
-- Data API privileges (INU-47): row-level security above decides the rows; anon gets no table.
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.consult_types, public.locations, public.availability,
  public.availability_consult_types, public.appointments, public.waitlist to authenticated;
grant all on public.consult_types, public.locations, public.availability, public.availability_consult_types,
  public.booking_requests, public.appointments, public.waitlist to service_role;
revoke all on public.consult_types, public.locations, public.availability, public.availability_consult_types,
  public.booking_requests, public.appointments, public.waitlist from anon;

-- Public requests are written only by the server functions; nobody reads the token's or the address's hash.
revoke all on public.booking_requests from authenticated;
grant select (id, professional_id, consult_type_id, location_id, starts_at, name, email, phone, note,
              privacy_text_version, expires_at, email_confirmed_at, created_at, patient_id)
  on public.booking_requests to authenticated;
grant update (patient_id) on public.booking_requests to authenticated;
grant delete on public.booking_requests to authenticated;

revoke all on function public.my_professional_id(), public.agenda_slots(uuid, uuid, timestamptz, timestamptz),
  public.free_slots(uuid, uuid, timestamptz, timestamptz), public.my_locations(),
  public.appointments_before_write(), public.appointments_follow_next_consult(), public.waitlist_before_write(),
  public.public_free_slots(text, uuid, timestamptz, timestamptz),
  public.request_public_booking(text, uuid, uuid, timestamptz, text, text, text, text, text, text, text),
  public.confirm_public_booking(text), public.delete_expired_booking_requests()
  from public, anon, authenticated;

grant execute on function public.my_professional_id(), public.free_slots(uuid, uuid, timestamptz, timestamptz),
  public.my_locations() to authenticated;
grant execute on function public.public_free_slots(text, uuid, timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.free_slots(uuid, uuid, timestamptz, timestamptz), public.my_locations(),
  public.public_free_slots(text, uuid, timestamptz, timestamptz),
  public.request_public_booking(text, uuid, uuid, timestamptz, text, text, text, text, text, text, text),
  public.confirm_public_booking(text), public.delete_expired_booking_requests()
  to service_role;
