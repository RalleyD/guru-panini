import { ref } from "vue";
import type { Enums, Tables, TablesInsert } from "../types/database.types";
import { localDate } from "./allocations";
import { formatDate, isProjectActive, type Milestone } from "./projects";
import {
	type FollowUpReason,
	type ResolvedSettings,
	resolveSettings,
} from "./settings";
import { supabase } from "./supabase";

// The follow-up columns the rule and Needs you read, for the load and the insert.
export const followUpColumns =
	"id, reason, state, subject, body, waiting_since, opened_at, done_at";

export type FollowUp = Pick<
	Tables<"follow_ups">,
	| "id"
	| "reason"
	| "state"
	| "subject"
	| "body"
	| "waiting_since"
	| "opened_at"
	| "done_at"
>;

export type RuleProject = {
	id: string;
	title: string;
	archived_at: string | null;
	quote_sent_at: string | null;
	question_sent_at: string | null;
	client: { name: string; contact_name: string; contact_email: string };
	allocations: { role: Enums<"allocation_role">; is_proposed: boolean }[];
	project_steps: { milestone: Milestone | null; completed_at: string | null }[];
	feedback_entries: {
		source: Enums<"feedback_source">;
		created_at: string;
	}[];
	follow_ups: FollowUp[];
};

// An open follow-up with what Needs you shows and the email link needs.
export type FollowUpItem = FollowUp & {
	project_title: string;
	client_name: string;
	contact_email: string;
};

function time(timestamp: string): number {
	return new Date(timestamp).getTime();
}

function isOpen(followUp: { state: Enums<"follow_up_state"> }): boolean {
	return followUp.state === "ready" || followUp.state === "opened";
}

// Whole local calendar days from one moment to another.
function calendarDays(from: Date, to: Date): number {
	const day = (date: Date) =>
		Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
	return Math.round((day(to) - day(from)) / 86_400_000);
}

// When each situation the project is waiting in started; none for an archived or Delivered project.
export function followUpSituations(
	project: Omit<RuleProject, "id" | "title" | "client" | "follow_ups">,
): Partial<Record<FollowUpReason, string>> {
	if (!isProjectActive(project)) return {};
	const situations: Partial<Record<FollowUpReason, string>> = {};
	const completed = (milestone: Milestone) =>
		project.project_steps.find(
			(step) => step.milestone === milestone && step.completed_at,
		)?.completed_at;
	// Review finished means the draft is with the client.
	const reviewed = completed("review");
	if (
		reviewed &&
		!completed("client_feedback") &&
		!project.feedback_entries.some(
			(entry) =>
				entry.source === "client" && time(entry.created_at) >= time(reviewed),
		)
	) {
		situations.draft_waiting = reviewed;
	}
	if (project.quote_sent_at) {
		situations.quote_not_accepted = project.quote_sent_at;
	}
	if (project.question_sent_at) {
		situations.question_waiting = project.question_sent_at;
	}
	return situations;
}

const subjectSuffixes: Record<FollowUpReason, string> = {
	draft_waiting: "draft for your comments",
	quote_not_accepted: "your quote",
	question_waiting: "a question for you",
};

export function followUpSubject(reason: FollowUpReason, title: string): string {
	return `${title}: ${subjectSuffixes[reason]}`;
}

// Functions as replacements, so a "$" in a name or title is kept as typed.
export function fillReminder(
	template: string,
	values: { contactName: string; project: string; since: string },
): string {
	const date = formatDate(localDate(new Date(values.since)));
	return template
		.replaceAll("[contact name]", () => values.contactName)
		.replaceAll("[project]", () => values.project)
		.replaceAll("[date]", () => date);
}

export type FollowUpPlan = {
	create: TablesInsert<"follow_ups">[];
	close: string[];
};

// What a refresh writes: a ready row for each due situation without an open row, and the
// ids of open rows whose situation has ended. Archived projects are left alone.
export function planFollowUps(
	projects: RuleProject[],
	settings: ResolvedSettings,
	now: Date,
): FollowUpPlan {
	const plan: FollowUpPlan = { create: [], close: [] };
	for (const project of projects) {
		if (project.archived_at) continue;
		const situations = followUpSituations(project);
		for (const followUp of project.follow_ups) {
			if (isOpen(followUp) && !situations[followUp.reason]) {
				plan.close.push(followUp.id);
			}
		}
		for (const [reason, since] of Object.entries(situations) as [
			FollowUpReason,
			string,
		][]) {
			const sameReason = project.follow_ups.filter(
				(followUp) => followUp.reason === reason,
			);
			if (sameReason.some(isOpen)) continue;
			// Mark as sent sets done_at, which restarts the clock.
			const clock = Math.max(
				time(since),
				...sameReason.map((followUp) =>
					followUp.done_at ? time(followUp.done_at) : 0,
				),
			);
			if (calendarDays(new Date(clock), now) < settings.follow_up_after_days) {
				continue;
			}
			plan.create.push({
				project_id: project.id,
				reason,
				waiting_since: since,
				state: "ready",
				subject: followUpSubject(reason, project.title),
				body: fillReminder(settings[`reminder_${reason}`], {
					contactName: project.client.contact_name,
					project: project.title,
					since,
				}),
			});
		}
	}
	return plan;
}

// The ready and opened rows on non-archived projects, longest waiting first, then by title.
export function openFollowUps(projects: RuleProject[]): FollowUpItem[] {
	return projects
		.filter((project) => !project.archived_at)
		.flatMap((project) =>
			project.follow_ups.filter(isOpen).map((followUp) => ({
				...followUp,
				project_title: project.title,
				client_name: project.client.name,
				contact_email: project.client.contact_email,
			})),
		)
		.sort(
			(a, b) =>
				time(a.waiting_since) - time(b.waiting_since) ||
				a.project_title.localeCompare(b.project_title),
		);
}

const reasonLines: Record<FollowUpReason, (ago: string) => string> = {
	draft_waiting: (ago) => `Draft sent ${ago}, no feedback yet.`,
	quote_not_accepted: (ago) => `Quote sent ${ago}, not yet accepted.`,
	question_waiting: (ago) => `Question sent ${ago}, not yet answered.`,
};

export function reasonLine(
	followUp: Pick<FollowUp, "reason" | "waiting_since">,
	now: Date,
): string {
	const days = calendarDays(new Date(followUp.waiting_since), now);
	return reasonLines[followUp.reason](
		days === 1 ? "1 day ago" : `${days} days ago`,
	);
}

// The body's second paragraph, or the whole body when it has one.
export function reminderPreview(body: string): string {
	return body.split(/\n\s*\n/)[1] ?? body;
}

export function openedLabel(openedAt: string, now: Date): string {
	const opened = new Date(openedAt);
	const days = calendarDays(opened, now);
	if (days === 0) return "Opened today";
	if (days === 1) return "Opened yesterday";
	return `Opened ${formatDate(localDate(opened))}`;
}

function settingsQuery() {
	return supabase
		.from("settings")
		.select(
			"agency_name, owner_name, email_provider, sign_off, follow_up_after_days, reminder_draft_waiting, reminder_quote_not_accepted, reminder_question_waiting",
		)
		.maybeSingle();
}

function projectsQuery() {
	return supabase
		.from("projects")
		.select(
			`id, title, archived_at, quote_sent_at, question_sent_at, client:clients (name, contact_name, contact_email), allocations (role, is_proposed), project_steps (milestone, completed_at), feedback_entries (source, created_at), follow_ups (${followUpColumns})` as const,
		)
		.is("archived_at", null);
}

export type FollowUpsResult = {
	items: FollowUpItem[];
	settings: ResolvedSettings;
};

// The Overview badge: 0 until the first refresh ends.
export const needsYouCount = ref(0);

async function runRefresh(): Promise<FollowUpsResult> {
	const [settingsRow, projectRows] = await Promise.all([
		settingsQuery(),
		projectsQuery(),
	]);
	if (settingsRow.error) throw settingsRow.error;
	if (projectRows.error) throw projectRows.error;
	const settings = resolveSettings(settingsRow.data);
	const projects: RuleProject[] = projectRows.data;
	const now = new Date();
	const plan = planFollowUps(projects, settings, now);
	const [created, closed] = await Promise.all([
		Promise.all(
			plan.create.map((row) =>
				supabase
					.from("follow_ups")
					.insert(row)
					.select(followUpColumns)
					.single(),
			),
		),
		plan.close.length > 0
			? supabase
					.from("follow_ups")
					.update({ state: "done", done_at: now.toISOString() })
					.in("id", plan.close)
			: { error: null },
	]);
	if (closed.error) throw closed.error;
	for (const [index, result] of created.entries()) {
		// 23505: another run created this open row first; the next refresh lists it.
		if (result.error?.code === "23505") continue;
		if (result.error) throw result.error;
		projects
			.find((project) => project.id === plan.create[index].project_id)
			?.follow_ups.push(result.data);
	}
	for (const project of projects) {
		for (const followUp of project.follow_ups) {
			if (plan.close.includes(followUp.id)) followUp.state = "done";
		}
	}
	const items = openFollowUps(projects);
	needsYouCount.value = items.length;
	return { items, settings };
}

let running: Promise<FollowUpsResult> | undefined;

// Creates and closes follow-ups by the rule, then resolves to the open items. A call made while
// a refresh is in flight shares it. A failed load or write rejects.
export function refreshFollowUps(): Promise<FollowUpsResult> {
	running ??= runRefresh().finally(() => {
		running = undefined;
	});
	return running;
}
