-- INU-101: the anamnesis by sections, the usual food day and the pre-consult questionnaire (decided in INU-100).
-- docs/modelo-de-dados.md in inutri, "Anamnesis and pre-consult questionnaire" and "Access rules"
-- (Anamnesis, professional / patient). Part of the private clinical record: only her professional reads it.
-- The patient only sends answers, through the functions below, and never reads the anamnesis back.

create type public.anamnesis_section as enum (
  'clinical_history', 'medication', 'allergies', 'weight_history', 'eating_habits',
  'usual_day', 'lifestyle', 'digestive', 'womens_health', 'motivation_goals'
);
create type public.intake_channel as enum ('app', 'email');

-- ---------------------------------------------------------------------------
-- The shape of the content: unknown sections and keys are refused
-- ---------------------------------------------------------------------------
create function public.anamnesis_keys(p_section public.anamnesis_section) returns text[]
language sql immutable set search_path = '' as $$
  select case p_section
    when 'clinical_history' then array['conditions', 'surgeries', 'family_history', 'lab_results']
    when 'medication' then array['medication', 'supplements', 'glp1_name', 'glp1_since', 'glp1_effects']
    when 'allergies' then array['allergies', 'intolerances']
    when 'weight_history' then array['history']
    when 'eating_habits' then array['meal_times', 'appetite', 'preferences', 'aversions', 'snacking',
                                    'eating_out', 'who_cooks', 'notes']
    when 'usual_day' then array['snacks', 'weekend']
    when 'lifestyle' then array['sleep', 'stress', 'physical_activity', 'alcohol', 'tobacco']
    when 'digestive' then array['symptoms']
    when 'womens_health' then array['notes']
    when 'motivation_goals' then array['motivation', 'goals']
  end;
$$;

-- The keys of each section the patient answers in the questionnaire; null for a section that is not in it.
create function public.intake_keys(p_section text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_section
    when 'medication' then array['medication', 'supplements', 'glp1_name', 'glp1_since', 'glp1_effects']
    when 'allergies' then array['allergies', 'intolerances']
    when 'weight_history' then array['history']
    when 'eating_habits' then array['meal_times', 'appetite', 'preferences', 'aversions']
    when 'usual_day' then array['snacks', 'weekend']
    when 'lifestyle' then array['sleep', 'physical_activity']
    when 'motivation_goals' then array['goals']
  end;
$$;

-- An object whose keys are all in the list and whose values are all texts. `glp1_since` is a date (YYYY-MM-DD)
-- or empty, and `time` an hour (HH:MM) or empty.
create function public.text_fields_ok(p_fields jsonb, p_keys text[]) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_key text;
  v_value jsonb;
  v_text text;
begin
  if p_keys is null or p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    return false;
  end if;
  for v_key, v_value in select * from jsonb_each(p_fields) loop
    if not v_key = any (p_keys) or jsonb_typeof(v_value) <> 'string' then
      return false;
    end if;
    v_text := v_value #>> '{}';
    if v_key = 'glp1_since' and v_text <> '' then
      if v_text !~ '^\d{4}-\d{2}-\d{2}$' then
        return false;
      end if;
      perform make_date(left(v_text, 4)::int, substr(v_text, 6, 2)::int, right(v_text, 2)::int);
    elsif v_key = 'time' and v_text <> '' and v_text !~ '^([01]\d|2[0-3]):[0-5]\d$' then
      return false;
    end if;
  end loop;
  return true;
exception when datetime_field_overflow then
  return false;
end;
$$;

-- { "<section>": { "<key>": "..." }, "usual_day_meals": [ { "name", "time", "place", "foods", "drinks" } ] }
-- with only the questionnaire's keys. The size limit is there because the link page has no login.
create function public.intake_answers_ok(p_answers jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_key text;
  v_value jsonb;
  v_meal jsonb;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or octet_length(p_answers::text) > 100000 then
    return false;
  end if;
  for v_key, v_value in select * from jsonb_each(p_answers) loop
    if v_key = 'usual_day_meals' then
      if jsonb_typeof(v_value) <> 'array' then
        return false;
      end if;
      for v_meal in select * from jsonb_array_elements(v_value) loop
        if not public.text_fields_ok(v_meal, array['name', 'time', 'place', 'foods', 'drinks']) then
          return false;
        end if;
      end loop;
    elsif not public.text_fields_ok(v_value, public.intake_keys(v_key)) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
-- One row per patient and section, created when first written: a section without a row is blank.
create table public.anamnesis_sections (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  section public.anamnesis_section not null,
  content jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by public.recorded_by not null default 'professional',
  -- When the patient's questionnaire answers were last written into this section.
  patient_filled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (patient_id, section),
  constraint anamnesis_sections_content check (public.text_fields_ok(content, public.anamnesis_keys(section)))
);

-- The usual food day, one row per meal. Snacks and weekend differences live in the `usual_day` section.
create table public.usual_day_meals (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  position integer not null,
  name text not null check (btrim(name) <> ''),
  "time" time,
  place text,
  foods text,
  drinks text,
  filled_by public.recorded_by not null default 'professional',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index on public.usual_day_meals (patient_id, position);

-- The professional asks for the questionnaire: by email (a link with a token; only its hash is kept) or in the app.
create table public.intake_requests (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  channel public.intake_channel not null,
  consent_text_version text,
  token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  sent_at timestamptz not null default now(),
  expires_at timestamptz,
  consent_id uuid references public.consents (id),
  check (expires_at >= sent_at),
  constraint intake_requests_channel_fields check (
    (channel = 'email' and consent_text_version is not null and token_hash is not null and expires_at is not null)
    or (channel = 'app' and consent_text_version is null and token_hash is null and expires_at is null
        and consent_id is null)
  )
);
create index on public.intake_requests (patient_id, sent_at desc);

-- The patient's own answers, one questionnaire per patient: a draft, then submitted once and never changed.
create table public.intake_responses (
  patient_id uuid primary key references public.patients (id) on delete cascade,
  answers jsonb not null default '{}' constraint intake_responses_answers check (public.intake_answers_ok(answers)),
  channel public.intake_channel not null,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz
);

-- The quick review at each consult, "O que mudou desde a última consulta?". It never changes the anamnesis by itself.
alter table public.clinical_notes
  add column changed_medication text,
  add column changed_symptoms text,
  add column changed_appetite text,
  add column changed_sleep text,
  add column changed_activity text,
  add column recall_24h text;

-- ---------------------------------------------------------------------------
-- Who changed it and when is set by the database, never sent by the website
-- ---------------------------------------------------------------------------
-- These two run as the caller: `authenticated` is the professional (the patient has no policy on these tables);
-- the questionnaire functions run as the owner and set the fields themselves.
create function public.anamnesis_sections_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.patient_filled_at := null;
  else
    new.patient_filled_at := old.patient_filled_at;
    if new.content = old.content then
      new.updated_at := old.updated_at;
      new.updated_by := old.updated_by;
      return new;
    end if;
  end if;
  new.updated_at := now();
  new.updated_by := 'professional';
  return new;
end;
$$;
create trigger anamnesis_sections_stamp before insert or update on public.anamnesis_sections
  for each row execute function public.anamnesis_sections_stamp();

-- `filled_by` says who added the meal; moving it in the day is not a change to it.
create function public.usual_day_meals_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.filled_by := 'professional';
  else
    new.filled_by := old.filled_by;
    if (new.name, new."time", new.place, new.foods, new.drinks)
       is not distinct from (old.name, old."time", old.place, old.foods, old.drinks) then
      new.updated_at := old.updated_at;
      return new;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger usual_day_meals_stamp before insert or update on public.usual_day_meals
  for each row execute function public.usual_day_meals_stamp();

-- Sending again replaces the open request: the earlier link stops working. The saved draft stays.
create function public.intake_requests_replace_open() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.intake_requests set expires_at = greatest(now(), sent_at)
    where patient_id = new.patient_id and id <> new.id and channel = 'email' and expires_at > now();
  return null;
end;
$$;
create trigger intake_requests_replace_open after insert on public.intake_requests
  for each row execute function public.intake_requests_replace_open();

create function public.intake_responses_keep_submitted() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.submitted_at is not null then
    raise exception 'Submitted answers are never changed.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger intake_responses_keep_submitted before update on public.intake_responses
  for each row execute function public.intake_responses_keep_submitted();

-- ---------------------------------------------------------------------------
-- The old free-text fields move to their sections, whole, then go away
-- ---------------------------------------------------------------------------
-- The record never kept the date of its last change: its creation date is the only one there is.
insert into public.anamnesis_sections (patient_id, section, content, updated_at, updated_by)
select r.patient_id, s.section, s.content, r.created_at, 'professional'
from public.clinical_records r
cross join lateral (
  select f.section, jsonb_object_agg(f.key, f.value) as content
  from (values
    ('clinical_history'::public.anamnesis_section, 'conditions', r.history),
    ('clinical_history', 'lab_results', r.lab_results),
    ('medication', 'medication', r.usual_medication),
    ('allergies', 'allergies', r.allergies),
    ('weight_history', 'history', r.weight_history),
    ('eating_habits', 'notes', r.habits),
    ('motivation_goals', 'goals', r.goals)
  ) as f (section, key, value)
  where f.value ~ '\S'
  group by f.section
) as s;

alter table public.clinical_records
  drop column history,
  drop column usual_medication,
  drop column allergies,
  drop column lab_results,
  drop column habits,
  drop column weight_history,
  drop column goals;

-- ---------------------------------------------------------------------------
-- Asking for the questionnaire
-- ---------------------------------------------------------------------------
-- Her own patient (aal2 via owns_patient), not submitted yet: `email` for a patient with an email who is not
-- active in the app, `app` only for an active one.
create function public.can_request_intake(p_patient uuid, p_channel public.intake_channel) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_patient(p_patient)
    and exists (
      select 1 from public.patients p
      where p.id = p_patient
        and case p_channel
              when 'app' then p.status = 'active'
              else p.status <> 'active' and p.email is not null and btrim(p.email) <> ''
            end)
    and not exists (select 1 from public.intake_responses r where r.patient_id = p_patient and r.submitted_at is not null);
$$;

-- ---------------------------------------------------------------------------
-- Saving and submitting, shared by the app and the link (no role can call these two directly)
-- ---------------------------------------------------------------------------
create function public.store_intake(p_patient uuid, p_channel public.intake_channel, p_answers jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into public.intake_responses as r (patient_id, answers, channel)
    values (p_patient, p_answers, p_channel)
    on conflict (patient_id) do update
      set answers = excluded.answers, channel = excluded.channel, updated_at = now()
      where r.submitted_at is null;
  return found;
end;
$$;

-- Submits the draft and writes it into the anamnesis, in one step. What the professional already wrote is never
-- replaced: the patient's answer goes after it, on a new line starting "Paciente: ". Meals are always added.
create function public.close_intake(p_patient uuid, p_channel public.intake_channel) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_answers jsonb;
  v_section text;
  v_fields jsonb;
  v_content jsonb;
  v_key text;
  v_text text;
  v_old text;
  v_position integer;
  v_meals integer;
begin
  update public.intake_responses set submitted_at = now(), updated_at = now(), channel = p_channel
    where patient_id = p_patient and submitted_at is null
    returning answers into v_answers;
  if not found then
    return false;
  end if;

  for v_section, v_fields in select * from jsonb_each(v_answers - 'usual_day_meals') loop
    continue when not exists (select 1 from jsonb_each_text(v_fields) where value ~ '\S');

    insert into public.anamnesis_sections (patient_id, section)
      values (p_patient, v_section::public.anamnesis_section)
      on conflict (patient_id, section) do nothing;
    select content into v_content from public.anamnesis_sections
      where patient_id = p_patient and section = v_section::public.anamnesis_section
      for update;

    for v_key, v_text in select * from jsonb_each_text(v_fields) where value ~ '\S' loop
      v_old := v_content ->> v_key;
      if v_key = 'glp1_since' and v_old ~ '\S' then
        -- A date has no room for a second line: a different date from the patient goes next to the medicine's name.
        continue when v_old = v_text;
        v_key := 'glp1_name';
        v_text := 'desde ' || to_char(v_text::date, 'DD/MM/YYYY');
        v_old := coalesce(v_content ->> v_key, '');
        v_text := case when v_old ~ '\S' then v_old || E'\n' else '' end || 'Paciente: ' || v_text;
      elsif v_old ~ '\S' then
        v_text := v_old || E'\nPaciente: ' || v_text;
      end if;
      v_content := v_content || jsonb_build_object(v_key, v_text);
    end loop;

    update public.anamnesis_sections
      set content = v_content, updated_at = now(), updated_by = 'patient', patient_filled_at = now()
      where patient_id = p_patient and section = v_section::public.anamnesis_section;
  end loop;

  select coalesce(max(position), 0) into v_position from public.usual_day_meals where patient_id = p_patient;
  insert into public.usual_day_meals (patient_id, position, name, "time", place, foods, drinks, filled_by)
    select p_patient, v_position + row_number() over (order by m.n),
           -- A meal she described without naming it is kept.
           case when m.meal ->> 'name' ~ '\S' then m.meal ->> 'name' else 'Refeição' end,
           nullif(m.meal ->> 'time', '')::time,
           nullif(btrim(m.meal ->> 'place'), ''), nullif(btrim(m.meal ->> 'foods'), ''),
           nullif(btrim(m.meal ->> 'drinks'), ''), 'patient'
    from jsonb_array_elements(coalesce(v_answers -> 'usual_day_meals', '[]')) with ordinality as m (meal, n)
    where exists (select 1 from jsonb_each_text(m.meal) where value ~ '\S');
  get diagnostics v_meals = row_count;

  -- The meals belong to the `usual_day` section: it carries the date even when she wrote nothing else in it.
  if v_meals > 0 then
    insert into public.anamnesis_sections as s (patient_id, section, updated_by, patient_filled_at)
      values (p_patient, 'usual_day', 'patient', now())
      on conflict (patient_id, section) do update
        set updated_at = now(), updated_by = 'patient', patient_filled_at = now();
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- The questionnaire in the app (the patient's session)
-- ---------------------------------------------------------------------------
-- Whether the signed-in patient has an open `app` request: her latest request, with nothing submitted.
create function public.my_intake_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select q.channel = 'app' from public.intake_requests q
    where q.patient_id = public.my_patient_id()
    order by q.sent_at desc, q.channel limit 1
  ), false)
  and exists (select 1 from public.patients where id = public.my_patient_id() and status = 'active')
  and not exists (select 1 from public.intake_responses r
                  where r.patient_id = public.my_patient_id() and r.submitted_at is not null);
$$;

-- { open, answers (the draft, only while open), submitted_at }. Never the anamnesis.
create function public.get_my_intake() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'open', o.open,
    'answers', case when o.open then coalesce(r.answers, '{}') end,
    'submitted_at', r.submitted_at)
  from (select public.my_intake_open() as open) o
  left join public.intake_responses r on r.patient_id = public.my_patient_id();
$$;

-- Both return whether it worked: false when there is no open request or the answers were already submitted.
create function public.save_my_intake(p_answers jsonb) returns boolean
language sql volatile security definer set search_path = '' as $$
  select case when public.my_intake_open()
              then public.store_intake(public.my_patient_id(), 'app', p_answers) else false end;
$$;

create function public.submit_my_intake() returns boolean
language sql volatile security definer set search_path = '' as $$
  select case when public.my_intake_open()
              then public.close_intake(public.my_patient_id(), 'app') else false end;
$$;

-- ---------------------------------------------------------------------------
-- The questionnaire by the email's link: no login; the server calls these with the link's token
-- ---------------------------------------------------------------------------
-- The request of a token that still works: known, not expired and nothing submitted.
create function public.open_intake_request(p_token text) returns public.intake_requests
language sql stable security definer set search_path = '' as $$
  select q from public.intake_requests q
  where length(p_token) >= 32
    and q.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    and q.expires_at > now()
    and not exists (select 1 from public.intake_responses r
                    where r.patient_id = q.patient_id and r.submitted_at is not null);
$$;

-- { open: true, consent_text_version, consent_given, answers }, or only { open: false } when the link does not work.
create function public.get_intake(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_request public.intake_requests := public.open_intake_request(p_token);
begin
  if v_request.id is null then
    return jsonb_build_object('open', false);
  end if;
  return jsonb_build_object(
    'open', true,
    'consent_text_version', v_request.consent_text_version,
    'consent_given', v_request.consent_id is not null,
    'answers', coalesce((select answers from public.intake_responses where patient_id = v_request.patient_id), '{}'));
end;
$$;

-- Writes the `email` consent once, with the text version of the request.
create function public.accept_intake_consent(p_token text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_request public.intake_requests := public.open_intake_request(p_token);
  v_consent uuid;
begin
  if v_request.id is null then
    return false;
  end if;
  -- Two clicks at once: the second waits here and finds the consent already given.
  select consent_id into v_consent from public.intake_requests where id = v_request.id for update;
  if v_consent is null then
    insert into public.consents (patient_id, text_version, method, recorded_by)
      values (v_request.patient_id, v_request.consent_text_version, 'email', 'patient')
      returning id into v_consent;
    update public.intake_requests set consent_id = v_consent where id = v_request.id;
  end if;
  return true;
end;
$$;

-- Saving and submitting work only after the consent. Both return only whether it worked.
create function public.save_intake(p_token text, p_answers jsonb) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_request public.intake_requests := public.open_intake_request(p_token);
begin
  if v_request.id is null or v_request.consent_id is null then
    return false;
  end if;
  return public.store_intake(v_request.patient_id, 'email', p_answers);
end;
$$;

create function public.submit_intake(p_token text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_request public.intake_requests := public.open_intake_request(p_token);
begin
  if v_request.id is null or v_request.consent_id is null then
    return false;
  end if;
  return public.close_intake(v_request.patient_id, 'email');
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security: the professional (aal2 via owns_patient), for every app status. No policy for the patient.
-- ---------------------------------------------------------------------------
alter table public.anamnesis_sections enable row level security;
alter table public.usual_day_meals enable row level security;
alter table public.intake_requests enable row level security;
alter table public.intake_responses enable row level security;

create policy professional_manages_anamnesis_sections on public.anamnesis_sections
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));
create policy professional_manages_usual_day_meals on public.usual_day_meals
  for all to authenticated using (public.owns_patient(patient_id)) with check (public.owns_patient(patient_id));
create policy professional_reads_intake_requests on public.intake_requests
  for select to authenticated using (public.owns_patient(patient_id));
create policy professional_adds_intake_request on public.intake_requests
  for insert to authenticated with check (public.can_request_intake(patient_id, channel));
create policy professional_reads_intake_responses on public.intake_responses
  for select to authenticated using (public.owns_patient(patient_id));

-- ---------------------------------------------------------------------------
-- Data API privileges (INU-47): anon gets no table; nobody reads a token's hash; nobody writes the answers by hand
-- ---------------------------------------------------------------------------
revoke all on public.anamnesis_sections, public.usual_day_meals, public.intake_requests, public.intake_responses
  from anon, authenticated;
grant select, insert, update, delete on public.anamnesis_sections, public.usual_day_meals to authenticated;
grant select (id, patient_id, channel, consent_text_version, sent_at, expires_at, consent_id)
  on public.intake_requests to authenticated;
grant insert (patient_id, channel, consent_text_version, token_hash, expires_at)
  on public.intake_requests to authenticated;
grant select on public.intake_responses to authenticated;
grant all on public.anamnesis_sections, public.usual_day_meals, public.intake_requests, public.intake_responses
  to service_role;

revoke all on function public.anamnesis_keys(public.anamnesis_section), public.intake_keys(text),
  public.text_fields_ok(jsonb, text[]), public.intake_answers_ok(jsonb),
  public.anamnesis_sections_stamp(), public.usual_day_meals_stamp(), public.intake_requests_replace_open(),
  public.intake_responses_keep_submitted(), public.can_request_intake(uuid, public.intake_channel),
  public.store_intake(uuid, public.intake_channel, jsonb), public.close_intake(uuid, public.intake_channel),
  public.my_intake_open(), public.get_my_intake(), public.save_my_intake(jsonb), public.submit_my_intake(),
  public.open_intake_request(text), public.get_intake(text), public.accept_intake_consent(text),
  public.save_intake(text, jsonb), public.submit_intake(text)
  from public, anon, authenticated;

-- The table checks run as the role that writes.
grant execute on function public.anamnesis_keys(public.anamnesis_section), public.text_fields_ok(jsonb, text[])
  to authenticated, service_role;
grant execute on function public.intake_keys(text), public.intake_answers_ok(jsonb) to service_role;
grant execute on function public.can_request_intake(uuid, public.intake_channel),
  public.get_my_intake(), public.save_my_intake(jsonb), public.submit_my_intake() to authenticated;
grant execute on function public.get_intake(text), public.accept_intake_consent(text),
  public.save_intake(text, jsonb), public.submit_intake(text) to service_role;
