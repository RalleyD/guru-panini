-- The follow-up due rule. The app creates a follow-up when a project has waited
-- on the client longer than the Follow-ups setting, and closes it when the
-- situation ends. The existing grants on projects and follow_ups cover the new
-- columns.

-- When the owner marked the project as waiting on the client for a quote or a
-- question. Null means not waiting for that reason.
alter table public.projects add column quote_sent_at timestamptz;
alter table public.projects add column question_sent_at timestamptz;

-- When the situation started: the date the reminder text and reason line use.
alter table public.follow_ups add column waiting_since timestamptz;
update public.follow_ups set waiting_since = created_at;
alter table public.follow_ups alter column waiting_since set not null;

-- A project never has two open items for the same reason.
create unique index follow_ups_open_project_reason_key on public.follow_ups (project_id, reason)
  where state in ('ready', 'opened');
