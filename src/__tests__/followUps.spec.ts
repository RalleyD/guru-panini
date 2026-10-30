import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type FollowUp,
	fillReminder,
	followUpColumns,
	followUpSituations,
	followUpSubject,
	needsYouCount,
	openedLabel,
	openFollowUps,
	planFollowUps,
	type RuleProject,
	reasonLine,
	refreshFollowUps,
	reminderPreview,
} from "../lib/followUps";
import type { Milestone } from "../lib/projects";
import { defaultReminderTexts, resolveSettings } from "../lib/settings";

// settings is select().maybeSingle(); projects is select().is();
// follow_ups is insert().select().single() or update().in().
const db = vi.hoisted(() => ({
	from: vi.fn(),
	settings: vi.fn(),
	projects: vi.fn(),
	insert: vi.fn(),
	single: vi.fn(),
	update: vi.fn(),
	in: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({ supabase: { from: db.from } }));

type Result = { data: unknown; error: unknown };

// A local time on a day of October 2026, as the database's ISO string.
function at(day: number, hour = 12): string {
	return new Date(2026, 9, day, hour).toISOString();
}

const today = new Date(2026, 9, 30, 9);
const defaults = resolveSettings(null);

function followUp(
	id: string,
	fields: Partial<FollowUp> & Pick<FollowUp, "reason">,
): FollowUp {
	return {
		id,
		state: "ready",
		subject: `Demo subject ${id}`,
		body: `Demo body ${id}`,
		waiting_since: at(20),
		opened_at: null,
		done_at: null,
		...fields,
	};
}

function project(
	options: {
		id?: string;
		title?: string;
		archived?: boolean;
		quote?: string;
		question?: string;
		steps?: Partial<Record<Milestone, string>>;
		feedback?: { source: "reviewer" | "client"; created_at: string }[];
		followUps?: FollowUp[];
	} = {},
): RuleProject {
	return {
		id: options.id ?? "p-lease",
		title: options.title ?? "Demo lease agreement",
		archived_at: options.archived ? at(28) : null,
		quote_sent_at: options.quote ?? null,
		question_sent_at: options.question ?? null,
		client: {
			name: "Demo Legal Client",
			contact_name: "Demo Contact One",
			contact_email: "contact-one@example.com",
		},
		allocations: [{ role: "translator", is_proposed: false }],
		project_steps: Object.entries(options.steps ?? {}).map(
			([milestone, completed_at]) => ({
				milestone: milestone as Milestone,
				completed_at,
			}),
		),
		feedback_entries: options.feedback ?? [],
		follow_ups: options.followUps ?? [],
	};
}

const reviewed = { draft: at(23), review: at(24) };
const delivered = {
	draft: at(20),
	review: at(21),
	client_feedback: at(22),
	delivery: at(23),
};

describe("followUpSituations", () => {
	it("starts draft_waiting when Review finished is ticked", () => {
		expect(followUpSituations(project({ steps: { draft: at(23) } }))).toEqual(
			{},
		);
		expect(followUpSituations(project({ steps: reviewed }))).toEqual({
			draft_waiting: at(24),
		});
	});

	it("ends draft_waiting when client feedback is logged at or after Review finished", () => {
		const before = project({
			steps: reviewed,
			feedback: [{ source: "client", created_at: at(23) }],
		});
		const fromReviewer = project({
			steps: reviewed,
			feedback: [{ source: "reviewer", created_at: at(25) }],
		});
		const after = project({
			steps: reviewed,
			feedback: [{ source: "client", created_at: at(24) }],
		});
		expect(followUpSituations(before)).toEqual({ draft_waiting: at(24) });
		expect(followUpSituations(fromReviewer)).toEqual({ draft_waiting: at(24) });
		expect(followUpSituations(after)).toEqual({});
	});

	it("ends draft_waiting when Client feedback dealt with is ticked", () => {
		const dealtWith = project({
			steps: { ...reviewed, client_feedback: at(26) },
		});
		expect(followUpSituations(dealtWith)).toEqual({});
	});

	it("follows quote_sent_at and question_sent_at while they are set", () => {
		expect(
			followUpSituations(project({ quote: at(22), question: at(21) })),
		).toEqual({ quote_not_accepted: at(22), question_waiting: at(21) });
		expect(followUpSituations(project())).toEqual({});
	});

	it("ignores Delivered and archived projects", () => {
		expect(
			followUpSituations(project({ steps: delivered, quote: at(22) })),
		).toEqual({});
		expect(
			followUpSituations(
				project({ archived: true, steps: reviewed, quote: at(22) }),
			),
		).toEqual({});
	});
});

describe("planFollowUps", () => {
	it("creates a situation's item on the day it is due, not the day before", () => {
		const lease = project({ question: at(25, 18) });
		expect(
			planFollowUps([lease], defaults, new Date(2026, 9, 29, 23)).create,
		).toEqual([]);
		expect(planFollowUps([lease], defaults, today)).toEqual({
			create: [
				{
					project_id: "p-lease",
					reason: "question_waiting",
					waiting_since: at(25, 18),
					state: "ready",
					subject: "Demo lease agreement: a question for you",
					body: "Dear Demo Contact One,\n\nA question came up in Demo lease agreement on 25 Oct 2026. Could you let us know your preference when you have a moment?",
				},
			],
			close: [],
		});
	});

	it("uses the days setting", () => {
		const lease = project({ question: at(27) });
		expect(planFollowUps([lease], defaults, today).create).toEqual([]);
		const threeDays = { ...defaults, follow_up_after_days: 3 };
		expect(planFollowUps([lease], threeDays, today).create).toHaveLength(1);
	});

	it("restarts the clock from the latest done_at of the same reason", () => {
		const sent = followUp("f-done", {
			reason: "question_waiting",
			state: "done",
			done_at: at(26),
		});
		const otherReason = followUp("f-quote", {
			reason: "quote_not_accepted",
			state: "done",
			done_at: at(29),
		});
		const lease = project({
			question: at(10),
			followUps: [sent, otherReason],
		});
		expect(planFollowUps([lease], defaults, today).create).toEqual([]);
		expect(
			planFollowUps([lease], defaults, new Date(2026, 9, 31, 9)).create,
		).toEqual([
			expect.objectContaining({
				reason: "question_waiting",
				waiting_since: at(10),
			}),
		]);
	});

	it("creates no second item while one is ready or opened", () => {
		for (const state of ["ready", "opened"] as const) {
			const lease = project({
				question: at(10),
				followUps: [followUp("f-open", { reason: "question_waiting", state })],
			});
			expect(planFollowUps([lease], defaults, today)).toEqual({
				create: [],
				close: [],
			});
		}
	});

	it("closes open rows whose situation has ended", () => {
		const lease = project({
			steps: reviewed,
			feedback: [{ source: "client", created_at: at(27) }],
			followUps: [
				followUp("f-draft", { reason: "draft_waiting" }),
				followUp("f-quote", { reason: "quote_not_accepted", state: "opened" }),
				followUp("f-old", { reason: "question_waiting", state: "done" }),
			],
		});
		expect(planFollowUps([lease], defaults, today)).toEqual({
			create: [],
			close: ["f-draft", "f-quote"],
		});
	});

	it("closes a Delivered project's open rows and creates nothing for it", () => {
		const done = project({
			steps: delivered,
			quote: at(10),
			followUps: [followUp("f-quote", { reason: "quote_not_accepted" })],
		});
		expect(planFollowUps([done], defaults, today)).toEqual({
			create: [],
			close: ["f-quote"],
		});
	});

	it("leaves archived projects alone", () => {
		const archived = project({
			archived: true,
			quote: at(10),
			followUps: [followUp("f-draft", { reason: "draft_waiting" })],
		});
		expect(planFollowUps([archived], defaults, today)).toEqual({
			create: [],
			close: [],
		});
	});

	it("fills a custom template and falls back to the defaults for null settings", () => {
		const report = project({
			id: "p-report",
			title: "Demo quarterly report",
			steps: reviewed,
		});
		const custom = resolveSettings({
			reminder_draft_waiting: "Hi [contact name], [project] since [date].",
		});
		expect(planFollowUps([report], custom, today).create[0]).toMatchObject({
			reason: "draft_waiting",
			subject: "Demo quarterly report: draft for your comments",
			body: "Hi Demo Contact One, Demo quarterly report since 24 Oct 2026.",
		});
		expect(planFollowUps([report], defaults, today).create[0].body).toBe(
			"Dear Demo Contact One,\n\nI hope you are well. A gentle reminder that the draft of Demo quarterly report was sent on 24 Oct 2026. When you have a moment, we would be glad to hear your comments.",
		);
		expect(defaults.reminder_draft_waiting).toBe(
			defaultReminderTexts.draft_waiting,
		);
	});
});

describe("fillReminder", () => {
	it("replaces every placeholder, keeping a $ as typed", () => {
		expect(
			fillReminder(
				"[contact name] [contact name]: [project] ([project]) on [date], [date].",
				{
					contactName: "Demo $& Contact",
					project: "Demo $1 file",
					since: at(4),
				},
			),
		).toBe(
			"Demo $& Contact Demo $& Contact: Demo $1 file (Demo $1 file) on 4 Oct 2026, 4 Oct 2026.",
		);
	});
});

describe("followUpSubject", () => {
	it("adds the reason's suffix to the title", () => {
		expect(followUpSubject("draft_waiting", "Demo report")).toBe(
			"Demo report: draft for your comments",
		);
		expect(followUpSubject("quote_not_accepted", "Demo report")).toBe(
			"Demo report: your quote",
		);
		expect(followUpSubject("question_waiting", "Demo report")).toBe(
			"Demo report: a question for you",
		);
	});
});

describe("reasonLine", () => {
	it("counts local calendar days from waiting_since", () => {
		expect(
			reasonLine({ reason: "draft_waiting", waiting_since: at(24, 23) }, today),
		).toBe("Draft sent 6 days ago, no feedback yet.");
		expect(
			reasonLine(
				{ reason: "quote_not_accepted", waiting_since: at(22) },
				today,
			),
		).toBe("Quote sent 8 days ago, not yet accepted.");
		expect(
			reasonLine({ reason: "question_waiting", waiting_since: at(29) }, today),
		).toBe("Question sent 1 day ago, not yet answered.");
	});
});

describe("reminderPreview", () => {
	it("shows the second paragraph, or the whole body when there is one", () => {
		expect(reminderPreview("Dear Demo,\n\nSecond part.\n\nThird part.")).toBe(
			"Second part.",
		);
		expect(reminderPreview("Dear Demo,\n \nSecond part.")).toBe("Second part.");
		expect(reminderPreview("Only one paragraph.\nStill the first.")).toBe(
			"Only one paragraph.\nStill the first.",
		);
	});
});

describe("openedLabel", () => {
	it("says today, yesterday or the date, by the local date", () => {
		expect(openedLabel(at(30, 1), today)).toBe("Opened today");
		expect(openedLabel(at(29, 23), today)).toBe("Opened yesterday");
		expect(openedLabel(at(27), today)).toBe("Opened 27 Oct 2026");
	});
});

describe("openFollowUps", () => {
	it("lists open rows longest waiting first, then by title", () => {
		const items = openFollowUps([
			project({
				id: "p-b",
				title: "Demo b",
				followUps: [
					followUp("f-b", { reason: "quote_not_accepted" }),
					followUp("f-done", { reason: "draft_waiting", state: "done" }),
				],
			}),
			project({
				id: "p-a",
				title: "Demo a",
				followUps: [
					followUp("f-a", { reason: "question_waiting", state: "opened" }),
					followUp("f-old", {
						reason: "draft_waiting",
						waiting_since: at(10),
					}),
				],
			}),
			project({
				archived: true,
				followUps: [followUp("f-archived", { reason: "draft_waiting" })],
			}),
		]);
		expect(items.map((item) => item.id)).toEqual(["f-old", "f-a", "f-b"]);
		expect(items[1]).toMatchObject({
			state: "opened",
			project_title: "Demo a",
			client_name: "Demo Legal Client",
			contact_email: "contact-one@example.com",
		});
	});
});

describe("refreshFollowUps", () => {
	const lease = () =>
		project({
			quote: at(22),
			question: at(23),
			followUps: [
				followUp("f-quote", { reason: "quote_not_accepted", state: "opened" }),
			],
		});
	const report = () =>
		project({
			id: "p-report",
			title: "Demo quarterly report",
			steps: reviewed,
		});

	function mockTables() {
		const settings = { select: () => ({ maybeSingle: db.settings }) };
		const projects = { select: () => ({ is: db.projects }) };
		const followUps = {
			insert: db.insert.mockReset().mockReturnValue({
				select: () => ({ single: db.single }),
			}),
			update: db.update.mockReset().mockReturnValue({ in: db.in }),
		};
		db.from
			.mockReset()
			.mockImplementation(
				(table: string) =>
					({ settings, projects, follow_ups: followUps })[table],
			);
		db.settings.mockReset().mockResolvedValue({ data: null, error: null });
		db.projects.mockReset();
		db.single.mockReset();
		db.in.mockReset().mockResolvedValue({ data: null, error: null });
	}

	function created(id: string): Result {
		return {
			data: followUp(id, { reason: "question_waiting", waiting_since: at(23) }),
			error: null,
		};
	}

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(today);
		mockTables();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("creates and closes rows, then resolves to the open items and the settings", async () => {
		db.projects.mockResolvedValue({
			data: [
				lease(),
				project({
					id: "p-pump",
					title: "Demo pump manual",
					followUps: [followUp("f-ended", { reason: "question_waiting" })],
				}),
			],
			error: null,
		});
		db.single.mockResolvedValue(created("f-new"));
		const result = await refreshFollowUps();
		expect(db.insert).toHaveBeenCalledOnce();
		expect(db.insert).toHaveBeenCalledWith(
			expect.objectContaining({
				project_id: "p-lease",
				reason: "question_waiting",
			}),
		);
		expect(db.update).toHaveBeenCalledWith({
			state: "done",
			done_at: today.toISOString(),
		});
		expect(db.in).toHaveBeenCalledWith("id", ["f-ended"]);
		expect(result.items.map((item) => item.id)).toEqual(["f-quote", "f-new"]);
		expect(result.settings).toEqual(defaults);
		expect(needsYouCount.value).toBe(2);
	});

	it("makes no write when nothing changes", async () => {
		db.projects.mockResolvedValue({ data: [project()], error: null });
		const result = await refreshFollowUps();
		expect(db.insert).not.toHaveBeenCalled();
		expect(db.update).not.toHaveBeenCalled();
		expect(result.items).toEqual([]);
		expect(needsYouCount.value).toBe(0);
	});

	it("treats a 23505 insert as another run's row, not a failure", async () => {
		db.projects.mockResolvedValue({ data: [lease(), report()], error: null });
		db.single
			.mockResolvedValueOnce(created("f-new"))
			.mockResolvedValueOnce({ data: null, error: { code: "23505" } });
		const result = await refreshFollowUps();
		expect(db.insert).toHaveBeenCalledTimes(2);
		expect(result.items.map((item) => item.id)).toEqual(["f-quote", "f-new"]);
	});

	it("rejects when a load or a write fails", async () => {
		db.projects.mockResolvedValue({ data: null, error: { message: "down" } });
		await expect(refreshFollowUps()).rejects.toEqual({ message: "down" });

		db.projects.mockResolvedValue({ data: [lease()], error: null });
		db.settings.mockResolvedValue({ data: null, error: { message: "down" } });
		await expect(refreshFollowUps()).rejects.toEqual({ message: "down" });

		db.settings.mockResolvedValue({ data: null, error: null });
		db.single.mockResolvedValue({ data: null, error: { code: "42501" } });
		await expect(refreshFollowUps()).rejects.toEqual({ code: "42501" });

		db.projects.mockResolvedValue({
			data: [
				project({ followUps: [followUp("f", { reason: "draft_waiting" })] }),
			],
			error: null,
		});
		db.in.mockResolvedValue({ data: null, error: { message: "down" } });
		await expect(refreshFollowUps()).rejects.toEqual({ message: "down" });
	});

	it("shares one run between calls made while it is in flight", async () => {
		db.projects.mockResolvedValue({ data: [lease()], error: null });
		db.single.mockResolvedValue(created("f-new"));
		const first = refreshFollowUps();
		const second = refreshFollowUps();
		expect(second).toBe(first);
		await Promise.all([first, second]);
		expect(db.projects).toHaveBeenCalledOnce();
		expect(db.settings).toHaveBeenCalledOnce();
		expect(db.insert).toHaveBeenCalledOnce();

		await refreshFollowUps();
		expect(db.projects).toHaveBeenCalledTimes(2);
	});

	it("selects the follow-up columns for the load and the insert", async () => {
		const select = vi.fn(() => ({ is: db.projects }));
		const insertSelect = vi.fn(() => ({ single: db.single }));
		db.from.mockImplementation((table: string) => {
			if (table === "projects") return { select };
			if (table === "settings") {
				return { select: () => ({ maybeSingle: db.settings }) };
			}
			return { insert: () => ({ select: insertSelect }) };
		});
		db.projects.mockResolvedValue({ data: [lease()], error: null });
		db.single.mockResolvedValue(created("f-new"));
		await refreshFollowUps();
		expect(select).toHaveBeenCalledWith(
			expect.stringContaining(`follow_ups (${followUpColumns})`),
		);
		expect(db.projects).toHaveBeenCalledWith("archived_at", null);
		expect(insertSelect).toHaveBeenCalledWith(followUpColumns);
	});
});
