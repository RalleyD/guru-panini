-- Demo data for local development. Everything in this file is fake demo data:
-- the names, emails, dates and text are placeholders, not real people or work.
--
-- Local Supabase stack only. The guard at the top of the block below aborts
-- unless app.settings.jwt_secret is the Supabase CLI's local default, so the
-- seed cannot write to the hosted project. Every insert sits inside that one
-- block, so a failed guard writes nothing, whichever client runs the file.
--
-- `pnpm exec supabase db reset` loads this file after the migrations.
--
-- Demo owner sign-in: demo-owner@example.com / local-demo-only

do $$
begin
  if coalesce(current_setting('app.settings.jwt_secret', true), '') <> 'super-secret-jwt-token-with-at-least-32-characters-long' then
    raise exception 'supabase/seed.sql only runs on the local Supabase stack';
  end if;

  -- Demo owner account. Every demo row below belongs to it.

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', 'de000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
    'demo-owner@example.com', extensions.crypt('local-demo-only', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(),
    '', '', '', ''
  );

  insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
  values (
    'de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000001',
    '{"sub":"de000000-0000-4000-8000-000000000001","email":"demo-owner@example.com","email_verified":true}',
    'email', now(), now()
  );

  -- Clients: five active, one archived. Demo Quiet Client has no projects, so
  -- it can be archived.

  insert into public.clients (id, owner_id, created_at, name, contact_name, contact_email, usual_source_language, usual_target_language, usual_work_type, writing_preferences, notes, has_glossary, archived_at) values
    ('de000000-0000-4000-8000-000000000101', 'de000000-0000-4000-8000-000000000001', now() - interval '120 days', 'Demo Legal Client', 'Demo Contact One', 'contact-one@example.com', 'nl', 'en', 'legal', 'Placeholder preference: British spelling, formal tone.', 'Placeholder note for a demo client.', true, null),
    ('de000000-0000-4000-8000-000000000102', 'de000000-0000-4000-8000-000000000001', now() - interval '90 days', 'Demo Property Client', 'Demo Contact Two', 'contact-two@example.com', 'en', 'nl', 'real_estate', null, 'Placeholder note for a demo client.', false, null),
    ('de000000-0000-4000-8000-000000000103', 'de000000-0000-4000-8000-000000000001', now() - interval '60 days', 'Demo Engineering Client', 'Demo Contact Three', 'contact-three@example.com', 'es', 'en', 'technical', null, null, false, null),
    ('de000000-0000-4000-8000-000000000104', 'de000000-0000-4000-8000-000000000001', now() - interval '45 days', 'Demo Mixed Client', 'Demo Contact Four', 'contact-four@example.com', 'nl', 'en', 'mixed', 'Placeholder preference: short sentences.', null, false, null),
    ('de000000-0000-4000-8000-000000000106', 'de000000-0000-4000-8000-000000000001', now() - interval '20 days', 'Demo Quiet Client', 'Demo Contact Six', 'contact-six@example.com', 'en', 'nl', 'business', null, null, false, null),
    ('de000000-0000-4000-8000-000000000105', 'de000000-0000-4000-8000-000000000001', now() - interval '200 days', 'Demo Archived Client', 'Demo Contact Five', 'contact-five@example.com', 'fr', 'en', 'business', null, 'Placeholder note for an archived demo client.', false, now() - interval '15 days');

  -- Translators: four active, one archived. Demo Translator Five has no
  -- allocations, so it can be archived.

  insert into public.translators (id, owner_id, created_at, name, email, language_pairs, specialisms, availability, archived_at) values
    ('de000000-0000-4000-8000-000000000201', 'de000000-0000-4000-8000-000000000001', now() - interval '150 days', 'Demo Translator One', 'translator-one@example.com', '{nl-en,en-nl}', '{legal,business}', 'Placeholder availability: weekdays.', null),
    ('de000000-0000-4000-8000-000000000202', 'de000000-0000-4000-8000-000000000001', now() - interval '100 days', 'Demo Translator Two', 'translator-two@example.com', '{en-nl,nl-en}', '{"real estate",marketing}', 'Placeholder availability: mornings only.', null),
    ('de000000-0000-4000-8000-000000000203', 'de000000-0000-4000-8000-000000000001', now() - interval '80 days', 'Demo Translator Three', 'translator-three@example.com', '{es-en,fr-en}', '{technical}', 'Placeholder availability: part time.', null),
    ('de000000-0000-4000-8000-000000000204', 'de000000-0000-4000-8000-000000000001', now() - interval '300 days', 'Demo Translator Four', 'translator-four@example.com', '{de-en,fr-en}', '{legal}', 'Placeholder availability: not taking work.', now() - interval '25 days'),
    ('de000000-0000-4000-8000-000000000205', 'de000000-0000-4000-8000-000000000001', now() - interval '30 days', 'Demo Translator Five', 'translator-five@example.com', '{en-nl}', '{marketing}', 'Placeholder availability: weekends.', null);

  -- Projects: six active and one delivered over four of the active clients, one
  -- archived for the archived client. Demo lease agreement and Demo pump manual
  -- wait on a question to the client, Demo property listing on a quote.

  insert into public.projects (id, owner_id, created_at, client_id, title, source_language, target_language, document_type, word_count, due_date, notes, quote_sent_at, question_sent_at, archived_at) values
    ('de000000-0000-4000-8000-000000000301', 'de000000-0000-4000-8000-000000000001', now() - interval '12 days', 'de000000-0000-4000-8000-000000000101', 'Demo lease agreement', 'nl', 'en', 'legal', 4200, current_date + 3, 'Placeholder note for a demo project.', null, now() - interval '7 days', null),
    ('de000000-0000-4000-8000-000000000302', 'de000000-0000-4000-8000-000000000001', now() - interval '10 days', 'de000000-0000-4000-8000-000000000102', 'Demo property listing', 'en', 'nl', 'real_estate', 1800, current_date + 6, null, now() - interval '8 days', null, null),
    ('de000000-0000-4000-8000-000000000303', 'de000000-0000-4000-8000-000000000001', now() - interval '14 days', 'de000000-0000-4000-8000-000000000103', 'Demo pump manual', 'es', 'en', 'technical', null, current_date + 10, 'Placeholder note for a demo project.', null, now() - interval '10 days', null),
    ('de000000-0000-4000-8000-000000000304', 'de000000-0000-4000-8000-000000000001', now() - interval '9 days', 'de000000-0000-4000-8000-000000000104', 'Demo quarterly report', 'nl', 'en', 'business', 3100, current_date + 14, null, null, null, null),
    ('de000000-0000-4000-8000-000000000305', 'de000000-0000-4000-8000-000000000001', now() - interval '1 day', 'de000000-0000-4000-8000-000000000104', 'Demo website FAQ', 'en', 'nl', 'other', null, current_date + 21, 'Placeholder note: not allocated yet.', null, null, null),
    ('de000000-0000-4000-8000-000000000306', 'de000000-0000-4000-8000-000000000001', now() - interval '3 days', 'de000000-0000-4000-8000-000000000101', 'Demo supplier contract', 'nl', 'en', 'legal', 6500, current_date + 35, null, null, null, null),
    ('de000000-0000-4000-8000-000000000307', 'de000000-0000-4000-8000-000000000001', now() - interval '60 days', 'de000000-0000-4000-8000-000000000105', 'Demo price list', 'fr', 'en', 'business', 900, current_date - 30, null, null, null, now() - interval '20 days'),
    ('de000000-0000-4000-8000-000000000308', 'de000000-0000-4000-8000-000000000001', now() - interval '25 days', 'de000000-0000-4000-8000-000000000102', 'Demo delivered brochure', 'en', 'nl', 'real_estate', 1200, current_date - 5, null, null, null, null);

  -- Twenty more archived projects for the archived client, so the Projects
  -- list has more than 25 rows under All. No allocations or steps.

  insert into public.projects (owner_id, created_at, client_id, title, source_language, target_language, document_type, due_date, archived_at)
  select 'de000000-0000-4000-8000-000000000001', now() - interval '90 days', 'de000000-0000-4000-8000-000000000105', 'Demo archived job ' || lpad(n::text, 2, '0'), 'fr', 'en', 'business', current_date - 40 - n, now() - interval '20 days'
  from generate_series(1, 20) as n;

  -- Allocations. Demo website FAQ has none, so it sits in Intake. Demo delivered
  -- brochure's allocation has ended, so it adds no translator load.

  insert into public.allocations (owner_id, project_id, translator_id, role, start_date, end_date, is_proposed) values
    ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000301', 'de000000-0000-4000-8000-000000000201', 'translator', current_date - 2, current_date + 1, false),
    ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000301', 'de000000-0000-4000-8000-000000000202', 'reviewer', current_date + 2, current_date + 3, false),
    ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000302', 'de000000-0000-4000-8000-000000000202', 'translator', current_date, current_date + 4, false),
    ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000302', 'de000000-0000-4000-8000-000000000201', 'reviewer', current_date + 5, current_date + 6, true),
    ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000303', 'de000000-0000-4000-8000-000000000203', 'translator', current_date + 1, current_date + 8, false),
    ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000304', 'de000000-0000-4000-8000-000000000201', 'translator', current_date + 4, current_date + 11, true),
    ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000306', 'de000000-0000-4000-8000-000000000201', 'translator', current_date + 16, current_date + 30, true),
    ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000307', 'de000000-0000-4000-8000-000000000204', 'translator', current_date - 45, current_date - 32, false),
    ('de000000-0000-4000-8000-000000000001', 'de000000-0000-4000-8000-000000000308', 'de000000-0000-4000-8000-000000000202', 'translator', current_date - 20, current_date - 6, false);

  -- Feedback entries: every source and status. Demo quarterly report's client
  -- feedback came before its review finished, so its draft still waits.

  insert into public.feedback_entries (owner_id, created_at, project_id, version, source, person, tag, body, status) values
    ('de000000-0000-4000-8000-000000000001', now() - interval '1 day', 'de000000-0000-4000-8000-000000000301', 'Draft 1', 'reviewer', 'Demo Translator Two', 'Terminology', 'Placeholder reviewer feedback: check a demo term.', 'open'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '2 days', 'de000000-0000-4000-8000-000000000301', 'Draft 1', 'reviewer', 'Demo Translator Two', 'Style', 'Placeholder reviewer feedback: shorten a demo heading.', 'applied'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '3 days', 'de000000-0000-4000-8000-000000000302', 'Draft 1', 'client', 'Demo Contact Two', 'Formatting', 'Placeholder client feedback: keep the demo table layout.', 'open'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '5 days', 'de000000-0000-4000-8000-000000000302', 'Draft 1', 'client', 'Demo Contact Two', 'Terminology', 'Placeholder client feedback: use the demo glossary term.', 'applied'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '7 days', 'de000000-0000-4000-8000-000000000304', null, 'client', null, null, 'Placeholder client feedback without a version, person or tag.', 'open');

  -- Project steps. Demo lease agreement: draft done and two free-form steps.
  -- Demo property listing and Demo quarterly report: draft and review done. Demo
  -- price list (archived) and Demo delivered brochure: every milestone done. The
  -- other projects have no steps yet.

  insert into public.project_steps (owner_id, created_at, project_id, milestone, title, due_date, completed_at) values
    ('de000000-0000-4000-8000-000000000001', now() - interval '6 days', 'de000000-0000-4000-8000-000000000301', 'draft', null, null, now() - interval '1 day'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '5 days', 'de000000-0000-4000-8000-000000000301', null, 'Demo step: confirm a term with the client', current_date + 1, null),
    ('de000000-0000-4000-8000-000000000001', now() - interval '4 days', 'de000000-0000-4000-8000-000000000301', null, 'Demo step: send the glossary query', null, now() - interval '3 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '5 days', 'de000000-0000-4000-8000-000000000302', 'draft', null, null, now() - interval '4 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '2 days', 'de000000-0000-4000-8000-000000000302', 'review', null, null, now() - interval '1 day'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '9 days', 'de000000-0000-4000-8000-000000000304', 'draft', null, null, now() - interval '8 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '8 days', 'de000000-0000-4000-8000-000000000304', 'review', null, null, now() - interval '6 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '45 days', 'de000000-0000-4000-8000-000000000307', 'draft', null, null, now() - interval '40 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '40 days', 'de000000-0000-4000-8000-000000000307', 'review', null, null, now() - interval '35 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '35 days', 'de000000-0000-4000-8000-000000000307', 'client_feedback', null, null, now() - interval '32 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '32 days', 'de000000-0000-4000-8000-000000000307', 'delivery', null, null, now() - interval '30 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '20 days', 'de000000-0000-4000-8000-000000000308', 'draft', null, null, now() - interval '12 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '12 days', 'de000000-0000-4000-8000-000000000308', 'review', null, null, now() - interval '9 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '9 days', 'de000000-0000-4000-8000-000000000308', 'client_feedback', null, null, now() - interval '7 days'),
    ('de000000-0000-4000-8000-000000000001', now() - interval '7 days', 'de000000-0000-4000-8000-000000000308', 'delivery', null, null, now() - interval '5 days');

  -- Follow-ups, in the follow-up rule's format: one ready, one opened and one
  -- done (Mark as sent restarted its clock, so nothing is due). Demo quarterly
  -- report has none: the rule creates its draft item on the first load.

  insert into public.follow_ups (owner_id, created_at, project_id, reason, waiting_since, subject, body, state, opened_at, done_at) values
    ('de000000-0000-4000-8000-000000000001', now() - interval '2 days', 'de000000-0000-4000-8000-000000000301', 'question_waiting', now() - interval '7 days',
      'Demo lease agreement: a question for you',
      E'Dear Demo Contact One,\n\nA question came up in Demo lease agreement on ' || to_char(now() - interval '7 days', 'FMDD Mon YYYY') || '. Could you let us know your preference when you have a moment?',
      'ready', null, null),
    ('de000000-0000-4000-8000-000000000001', now() - interval '3 days', 'de000000-0000-4000-8000-000000000302', 'quote_not_accepted', now() - interval '8 days',
      'Demo property listing: your quote',
      E'Dear Demo Contact Two,\n\nThank you for your interest in a translation of Demo property listing. I wanted to check whether the quote we sent on ' || to_char(now() - interval '8 days', 'FMDD Mon YYYY') || ' suits you.',
      'opened', now() - interval '1 day', null),
    ('de000000-0000-4000-8000-000000000001', now() - interval '5 days', 'de000000-0000-4000-8000-000000000303', 'question_waiting', now() - interval '10 days',
      'Demo pump manual: a question for you',
      E'Dear Demo Contact Three,\n\nA question came up in Demo pump manual on ' || to_char(now() - interval '10 days', 'FMDD Mon YYYY') || '. Could you let us know your preference when you have a moment?',
      'done', null, now() - interval '2 days');

  -- Settings. The reminder texts stay null; the other columns keep their defaults.

  insert into public.settings (owner_id, agency_name, owner_name, sign_off)
  values ('de000000-0000-4000-8000-000000000001', 'Demo Translation Agency', 'Demo Owner', 'Kind regards, Demo Owner');
end
$$;
