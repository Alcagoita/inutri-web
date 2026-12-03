-- INU-55: a patient sends a week's feedback only from its feedback day until the next one (INU-54).
-- Weeks count from the patient's first consult C: week n (from 0) runs from C + 1 + 7n to C + 7 + 7n,
-- and its feedback is open while week_end < today <= week_end + 7. Later consults don't restart the count.
-- "Today" is the date in Lisbon, as the app and the website count it, not the server's UTC date.

create function public.feedback_week_open(p_patient uuid, p_week_start date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.patients p,
         lateral (select (now() at time zone 'Europe/Lisbon')::date as today) t
    where p.id = p_patient
      and p_week_start > p.first_consult_date
      and (p_week_start - p.first_consult_date - 1) % 7 = 0
      and p_week_start + 6 < t.today
      and t.today <= p_week_start + 13
  );
$$;

revoke all on function public.feedback_week_open(uuid, date) from public, anon;
grant execute on function public.feedback_week_open(uuid, date) to authenticated;

drop policy patient_adds_feedback on public.feedback;
drop policy patient_edits_open_feedback on public.feedback;

-- feedback: the patient writes hers from the feedback day until the next one; the professional reads, marks read and replies.
create policy patient_adds_feedback on public.feedback
  for insert to authenticated
  with check (patient_id = public.my_patient_id() and public.feedback_week_open(patient_id, week_start)
              and reply is null and read_at is null);
create policy patient_edits_open_feedback on public.feedback
  for update to authenticated
  using (patient_id = public.my_patient_id() and public.feedback_week_open(patient_id, week_start))
  with check (patient_id = public.my_patient_id() and public.feedback_week_open(patient_id, week_start));

-- `feedback_weekday` stays for now: nothing reads it, and removing a column is a data model change
-- that goes through docs/modelo-de-dados.md in inutri first.
