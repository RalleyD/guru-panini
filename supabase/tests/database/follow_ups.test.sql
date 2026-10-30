-- Follow-ups: owner A can add a follow-up with waiting_since; a project has at
-- most one ready or opened follow-up per reason, and a new one is accepted once
-- the open one is done; owner B cannot see or update A's follow-ups; A can set
-- and clear quote_sent_at and question_sent_at on A's project.

begin;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner-a@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'owner-b@example.com');

-- As A: a client and a project.

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000a', 'role', 'authenticated')::text, true);
set local role authenticated;

insert into public.clients (id, name, contact_name, contact_email)
values ('00000000-0000-0000-0000-0000000000a1', 'Client A', 'Contact A', 'contact-a@example.com');
insert into public.projects (id, client_id, title, source_language, target_language, document_type, due_date)
values ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a1', 'Project A', 'nl', 'en', 'legal', '2026-12-01');

select lives_ok(
  $$
    insert into public.follow_ups (id, project_id, reason, waiting_since, subject, body)
    values (
      '00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a3', 'question_waiting',
      '2026-10-20 09:00:00+00', 'Project A: a question for you', 'Dear Contact A,'
    )
  $$,
  'A can add a follow-up with waiting_since.'
);

select results_eq(
  $$
    select owner_id, state, waiting_since
    from public.follow_ups
    where id = '00000000-0000-0000-0000-0000000000a4'
  $$,
  $$ values ('00000000-0000-0000-0000-00000000000a'::uuid, 'ready'::public.follow_up_state, '2026-10-20 09:00:00+00'::timestamptz) $$,
  'A new follow-up belongs to A, is ready and keeps waiting_since.'
);

select throws_ok(
  $$
    insert into public.follow_ups (project_id, reason, waiting_since, subject, body)
    values ('00000000-0000-0000-0000-0000000000a3', 'question_waiting', now(), 'Again', 'Again')
  $$,
  '23505',
  null,
  'A second ready follow-up for the same project and reason fails.'
);

update public.follow_ups set state = 'opened', opened_at = now() where id = '00000000-0000-0000-0000-0000000000a4';

select throws_ok(
  $$
    insert into public.follow_ups (project_id, reason, waiting_since, subject, body, state, opened_at)
    values ('00000000-0000-0000-0000-0000000000a3', 'question_waiting', now(), 'Again', 'Again', 'opened', now())
  $$,
  '23505',
  null,
  'A second open follow-up for the same project and reason fails while one is opened.'
);

select lives_ok(
  $$
    insert into public.follow_ups (project_id, reason, waiting_since, subject, body)
    values ('00000000-0000-0000-0000-0000000000a3', 'quote_not_accepted', now(), 'Project A: your quote', 'Dear Contact A,')
  $$,
  'A ready follow-up for another reason on the same project is accepted.'
);

update public.follow_ups set state = 'done', done_at = now() where id = '00000000-0000-0000-0000-0000000000a4';

select lives_ok(
  $$
    insert into public.follow_ups (project_id, reason, waiting_since, subject, body)
    values ('00000000-0000-0000-0000-0000000000a3', 'question_waiting', now(), 'Project A: a question for you', 'Dear Contact A,')
  $$,
  'After the open follow-up is done, a new ready one for the same reason is accepted.'
);

select lives_ok(
  $$
    update public.projects
    set quote_sent_at = '2026-10-21 09:00:00+00', question_sent_at = '2026-10-22 09:00:00+00'
    where id = '00000000-0000-0000-0000-0000000000a3'
  $$,
  'A can set quote_sent_at and question_sent_at on A''s project.'
);

select results_eq(
  $$ select quote_sent_at, question_sent_at from public.projects where id = '00000000-0000-0000-0000-0000000000a3' $$,
  $$ values ('2026-10-21 09:00:00+00'::timestamptz, '2026-10-22 09:00:00+00'::timestamptz) $$,
  'A''s project has both dates set.'
);

select lives_ok(
  $$
    update public.projects
    set quote_sent_at = null, question_sent_at = null
    where id = '00000000-0000-0000-0000-0000000000a3'
  $$,
  'A can clear quote_sent_at and question_sent_at on A''s project.'
);

select results_eq(
  $$ select quote_sent_at, question_sent_at from public.projects where id = '00000000-0000-0000-0000-0000000000a3' $$,
  $$ values (null::timestamptz, null::timestamptz) $$,
  'A''s project has both dates cleared.'
);

-- As B: nothing of A's.

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000b', 'role', 'authenticated')::text, true);

select is_empty(
  $$ select id from public.follow_ups $$,
  'B sees none of A''s follow-ups.'
);

select is_empty(
  $$
    update public.follow_ups
    set state = 'done', done_at = now()
    where project_id = '00000000-0000-0000-0000-0000000000a3'
    returning id
  $$,
  'B cannot update A''s follow-ups (0 rows).'
);

reset role;

select results_eq(
  $$
    select count(*)
    from public.follow_ups
    where project_id = '00000000-0000-0000-0000-0000000000a3' and state = 'ready'
  $$,
  $$ values (2::bigint) $$,
  'A''s two ready follow-ups are unchanged after B''s update.'
);

select * from finish();
rollback;
