import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FollowUpItem } from "../lib/followUps";
import type { Milestone } from "../lib/projects";
import { resolveSettings } from "../lib/settings";
import router from "../router";
import OverviewView from "../views/OverviewView.vue";

// Each table's chain ends in a mock that resolves its rows:
// clients select().is().limit(), translators select().is().order(), projects select().is().
const db = vi.hoisted(() => ({
	getSession: vi.fn(),
	from: vi.fn(),
	select: vi.fn(),
	is: vi.fn(),
	limit: vi.fn(),
	order: vi.fn(),
	projects: vi.fn(),
	refresh: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({
	supabase: { auth: { getSession: db.getSession }, from: db.from },
}));
// The rule has its own tests; here it resolves to the open items.
vi.mock("../lib/followUps", async (importOriginal) => ({
	...(await importOriginal<typeof import("../lib/followUps")>()),
	refreshFollowUps: db.refresh,
}));

type Result = { data: unknown; error: unknown };

function rows(data: unknown[]): Result {
	return { data, error: null };
}

const failed: Result = { data: null, error: { message: "down" } };

function followUp(id: string, title: string): FollowUpItem {
	return {
		id,
		reason: "question_waiting",
		state: "ready",
		subject: `${title}: a question for you`,
		body: "Dear Demo Contact One,\n\nA question came up.",
		waiting_since: "2026-10-22T09:00:00Z",
		opened_at: null,
		done_at: null,
		project_title: title,
		client_name: "Demo Legal Client",
		contact_email: "contact-one@example.com",
	};
}

const openItems = [
	followUp("fu-lease", "Demo lease agreement"),
	followUp("fu-property", "Demo property listing"),
	followUp("fu-quarterly", "Demo quarterly report"),
];

function refreshes(items: FollowUpItem[] = openItems) {
	db.refresh.mockResolvedValue({ items, settings: resolveSettings(null) });
}

type Allocation = {
	id: string;
	role: "translator" | "reviewer";
	is_proposed: boolean;
	start_date: string;
	translator: { name: string };
};

function allocation(
	id: string,
	name: string,
	startDate: string,
	options: { reviewer?: boolean; proposed?: boolean } = {},
): Allocation {
	return {
		id,
		role: options.reviewer ? "reviewer" : "translator",
		is_proposed: options.proposed ?? false,
		start_date: startDate,
		translator: { name },
	};
}

function project(
	id: string,
	title: string,
	dueDate: string,
	options: {
		client?: string;
		pair?: [string, string];
		type?: string;
		allocations?: Allocation[];
		ticked?: Milestone[];
		followUps?: ("ready" | "opened" | "done")[];
	} = {},
) {
	const [source, target] = options.pair ?? ["nl", "en"];
	return {
		id,
		title,
		source_language: source,
		target_language: target,
		document_type: options.type ?? "legal",
		due_date: dueDate,
		archived_at: null,
		client: { name: options.client ?? "Demo Legal Client" },
		allocations: options.allocations ?? [],
		project_steps: (options.ticked ?? []).map((milestone) => ({
			milestone,
			completed_at: "2026-10-24T12:00:00Z",
		})),
		follow_ups: (options.followUps ?? []).map((state) => ({ state })),
	};
}

const tess = allocation("a1", "Demo Tess", "2026-10-20");

const lease = project("p-lease", "Demo lease agreement", "2026-11-02", {
	allocations: [
		allocation("a2", "Demo Rita", "2026-10-25", { reviewer: true }),
		tess,
	],
	ticked: ["draft"],
	followUps: ["ready"],
});
const property = project("p-property", "Demo property listing", "2026-11-05", {
	client: "Demo Property Client",
	type: "real_estate",
	allocations: [tess],
	ticked: ["draft", "review"],
	followUps: ["done", "opened"],
});
const pump = project("p-pump", "Demo pump manual", "2026-11-08", {
	client: "Demo Technical Client",
	pair: ["en", "es"],
	type: "technical",
	allocations: [
		allocation("a3", "Demo Rob", "2026-10-01", { reviewer: true }),
		allocation("a4", "Demo Lena", "2026-10-30"),
		allocation("a5", "Demo Erin", "2026-10-10"),
	],
	followUps: ["done"],
});
const quarterly = project(
	"p-quarterly",
	"Demo quarterly report",
	"2026-11-12",
	{
		client: "Demo Business Client",
		type: "business",
		allocations: [
			allocation("a6", "Demo Pat", "2026-11-01", { proposed: true }),
		],
		followUps: ["ready"],
	},
);
const faq = project("p-faq", "Demo website FAQ", "2026-11-19", {
	client: "Demo Business Client",
	type: "other",
});
const contract = project("p-contract", "Demo supplier contract", "2026-12-03");
const brochure = project(
	"p-brochure",
	"Demo delivered brochure",
	"2026-10-20",
	{
		client: "Demo Property Client",
		pair: ["en", "nl"],
		type: "real_estate",
		allocations: [tess],
		ticked: ["draft", "review", "client_feedback", "delivery"],
		followUps: ["done"],
	},
);

// Deliberately out of order: the page sorts.
const projects = [contract, faq, brochure, quarterly, pump, property, lease];

function load(
	id: string,
	end: string,
	options: { proposed?: boolean; archived?: boolean } = {},
) {
	return {
		project_id: id,
		end_date: end,
		is_proposed: options.proposed ?? false,
		projects: { archived_at: options.archived ? "2026-10-01T00:00:00Z" : null },
	};
}

function translator(id: string, name: string, overrides = {}) {
	return {
		id,
		name,
		language_pairs: [],
		specialisms: [],
		allocations: [],
		...overrides,
	};
}

// The query orders by name; the mock returns rows already in that order.
const translators = [
	translator("t1", "Demo Translator One", {
		language_pairs: ["nl-en", "en-nl"],
		specialisms: ["legal", "business"],
		allocations: [load("p1", "2026-11-30")],
	}),
	translator("t3", "Demo Translator Three", {
		language_pairs: ["en-es"],
		allocations: [
			load("p2", "2026-11-30"),
			load("p3", "2026-11-30", { proposed: true }),
			load("p4", "2026-10-01"),
		],
	}),
	translator("t2", "Demo Translator Two", {
		specialisms: ["technical"],
		allocations: [
			load("p1", "2026-11-30"),
			load("p5", "2026-11-30"),
			load("p6", "2026-11-30", { archived: true }),
		],
	}),
	translator("t5", "Demo Translator Five"),
];

function loads(results: {
	clients?: Result;
	translators?: Result;
	projects?: Result;
}) {
	db.limit.mockResolvedValue(results.clients ?? rows([{ id: "c1" }]));
	db.order.mockResolvedValue(results.translators ?? rows(translators));
	db.projects.mockResolvedValue(results.projects ?? rows(projects));
}

let wrapper: VueWrapper | undefined;

async function mountOverview() {
	await router.push("/");
	wrapper = mount(OverviewView, {
		attachTo: document.body,
		global: { plugins: [router] },
	});
	await flushPromises();
	return wrapper;
}

function headings(view: VueWrapper) {
	return view.findAll("h2").map((h) => h.text());
}

function link(view: VueWrapper, text: string) {
	return view.findAll("a").find((a) => a.text() === text);
}

function column(view: VueWrapper, name: string) {
	const found = view.find(`section[aria-label="${name}"]`);
	if (!found.exists()) throw new Error(`No column ${name}`);
	return found;
}

function cardTitles(view: VueWrapper, name: string) {
	return column(view, name)
		.findAll("article .overview-card-title")
		.map((title) => title.text());
}

function card(view: VueWrapper, title: string) {
	const found = view
		.findAll(".overview-card")
		.find((a) => a.find(".overview-card-title").text() === title);
	if (!found) throw new Error(`No card for ${title}`);
	return found;
}

describe("OverviewView", () => {
	beforeEach(() => {
		// jsdom does not implement scrolling, which the router's scrollBehavior calls.
		vi.spyOn(window, "scrollTo").mockImplementation(() => {});
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 9, 29, 9, 30));
		db.getSession.mockResolvedValue({
			data: { session: { access_token: "token" } },
			error: null,
		});
		db.select.mockReset();
		db.is.mockReset();
		db.limit.mockReset();
		db.order.mockReset();
		db.projects.mockReset();
		db.refresh.mockReset();
		refreshes();
		db.from.mockReset().mockImplementation((table: string) => ({
			select: (columns: string) => {
				db.select(columns);
				return {
					is: (...args: unknown[]) => {
						db.is(...args);
						if (table === "clients") return { limit: db.limit };
						if (table === "translators") return { order: db.order };
						return db.projects();
					},
				};
			},
		}));
		loads({});
	});

	afterEach(() => {
		wrapper?.unmount();
		wrapper = undefined;
		vi.useRealTimers();
	});

	it("loads non-archived clients, translators and projects, and nothing else", async () => {
		await mountOverview();

		expect(db.from.mock.calls.map((call) => call[0])).toEqual([
			"clients",
			"translators",
			"projects",
		]);
		expect(db.is.mock.calls).toEqual([
			["archived_at", null],
			["archived_at", null],
			["archived_at", null],
		]);
		const [clientColumns, translatorColumns, projectColumns] =
			db.select.mock.calls.map((call) => call[0]);
		expect(clientColumns).toBe("id");
		expect(db.limit).toHaveBeenCalledWith(1);
		expect(translatorColumns).toContain(
			"allocations (project_id, end_date, is_proposed, projects (archived_at))",
		);
		expect(db.order).toHaveBeenCalledWith("name");
		expect(projectColumns).toContain("archived_at");
		expect(projectColumns).toContain(
			"allocations (id, role, is_proposed, start_date, translator:translators (name))",
		);
		expect(projectColumns).toContain("project_steps (milestone, completed_at)");
		expect(projectColumns).toContain("follow_ups (state)");
	});

	it("shows the date line and greeting, and nothing below them until every load ends", async () => {
		let finish: (value: Result) => void = () => {};
		db.projects.mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		const view = await mountOverview();

		expect(view.find(".overview-date-line").text()).toBe("Thursday 29 October");
		expect(view.find("h1").text()).toBe("Good morning.");
		expect(view.find(".overview-intro").exists()).toBe(false);
		expect(headings(view)).toEqual([]);
		expect(link(view, "Add client")).toBeUndefined();

		finish(rows(projects));
		await flushPromises();

		expect(view.find(".overview-intro").text()).toBe(
			"3 things need you. 6 projects are moving.",
		);
		expect(headings(view)).toEqual([
			"Needs you",
			"Projects at a glance",
			"Who is on what",
		]);
	});

	it.each([
		[new Date(2026, 9, 29, 12, 0), "Good afternoon."],
		[new Date(2026, 9, 29, 18, 0), "Good evening."],
	])("greets by the local hour at %s", async (now, expected) => {
		vi.setSystemTime(now);
		const view = await mountOverview();

		expect(view.find("h1").text()).toBe(expected);
	});

	it.each(["clients", "translators", "projects"] as const)(
		"shows the error with Try again when the %s load fails, and loads again",
		async (table) => {
			loads({ [table]: failed });
			const view = await mountOverview();

			expect(view.find('[role="alert"]').text()).toBe(
				"Overview could not be loaded. Nothing was lost.",
			);
			expect(headings(view)).toEqual([]);
			expect(view.find(".overview-intro").exists()).toBe(false);
			expect(link(view, "New project")).toBeUndefined();

			loads({});
			const retry = view
				.findAll("button")
				.find((b) => b.text() === "Try again");
			expect(retry?.classes()).toContain("btn-primary");
			await retry?.trigger("click");
			await flushPromises();

			expect(db.from).toHaveBeenCalledTimes(6);
			expect(view.find('[role="alert"]').exists()).toBe(false);
			expect(headings(view)).toEqual([
				"Needs you",
				"Projects at a glance",
				"Who is on what",
			]);
		},
	);

	it("shows only the Getting started list on first run, each step marked by what exists", async () => {
		loads({ translators: rows([]), projects: rows([]) });
		const view = await mountOverview();

		expect(headings(view)).toEqual(["Getting started"]);
		expect(view.find("#needs").exists()).toBe(false);
		expect(view.text()).toContain(
			"This list goes away once all three are done.",
		);
		expect(view.find(".overview-intro").text()).toBe(
			"Three small steps and you are ready to start.",
		);
		const steps = view.findAll(".overview-step");
		expect(steps.map((step) => step.attributes("href"))).toEqual([
			"/clients/new",
			"/translators/new",
			"/projects/new",
		]);
		expect(
			steps.map((step) => step.find(".overview-step-label").text()),
		).toEqual(["Add a client", "Add a translator", "Create a project"]);
		expect(
			steps.map((step) => step.find(".overview-step-note").text()),
		).toEqual([
			"A name and a contact are enough.",
			"A name and an email are enough.",
			"Client, title, document type, due date and language pair.",
		]);
		expect(
			steps.map((step) => step.find(".overview-step-action").text()),
		).toEqual(["Done", "Start", "Start"]);
		expect(steps[0].find("svg").attributes("aria-hidden")).toBe("true");
		expect(
			steps.map((step) => step.find(".overview-step-mark").text()),
		).toEqual(["", "2", "3"]);
		expect(link(view, "Add client")).toBeUndefined();
		expect(link(view, "New project")).toBeUndefined();
		expect(view.text()).not.toContain("Projects at a glance");
		expect(view.text()).not.toContain("Who is on what");
	});

	it.each([
		["no client", { clients: rows([]) }, ["Start", "Done", "Done"]],
		["no translator", { translators: rows([]) }, ["Done", "Start", "Done"]],
		["no project", { projects: rows([]) }, ["Done", "Done", "Start"]],
	])("is first run with %s", async (_, results, actions) => {
		loads(results);
		const view = await mountOverview();

		expect(headings(view)).toEqual(["Getting started"]);
		expect(
			view.findAll(".overview-step-action").map((action) => action.text()),
		).toEqual(actions);
	});

	it("shows the header links, Needs you, board and Who is on what once all three exist", async () => {
		const view = await mountOverview();

		expect(headings(view)).toEqual([
			"Needs you",
			"Projects at a glance",
			"Who is on what",
		]);
		expect(view.text()).not.toContain("Getting started");
		expect(link(view, "Add client")?.attributes("href")).toBe("/clients/new");
		expect(link(view, "Add client")?.classes()).toEqual(["btn"]);
		expect(link(view, "New project")?.attributes("href")).toBe("/projects/new");
		expect(link(view, "New project")?.classes()).toContain("btn-primary");
		expect(link(view, "View all")?.attributes("href")).toBe("/projects");
		expect(link(view, "Translators")?.attributes("href")).toBe("/translators");
		expect(view.text()).not.toMatch(
			/Approval|Prepared reply|Open summary|Cover mode|Assisted/,
		);
	});

	it("reads No projects are moving when every project is delivered", async () => {
		loads({ projects: rows([brochure]) });
		refreshes([]);
		const view = await mountOverview();

		expect(view.find(".overview-intro").text()).toBe(
			"Nothing needs you right now. No projects are moving.",
		);
	});

	it("runs the follow-up rule before its own loads", async () => {
		db.refresh.mockImplementation(async () => {
			expect(db.from).not.toHaveBeenCalled();
			return { items: openItems, settings: resolveSettings(null) };
		});
		await mountOverview();

		expect(db.refresh).toHaveBeenCalledTimes(1);
		expect(db.from).toHaveBeenCalledTimes(3);
		expect(db.refresh.mock.invocationCallOrder[0]).toBeLessThan(
			db.from.mock.invocationCallOrder[0],
		);
	});

	it("shows the error with Try again when the follow-up refresh fails, and loads again", async () => {
		db.refresh.mockRejectedValueOnce({ message: "down" });
		const view = await mountOverview();

		expect(view.find('[role="alert"]').text()).toBe(
			"Overview could not be loaded. Nothing was lost.",
		);
		expect(headings(view)).toEqual([]);
		expect(view.find(".overview-intro").exists()).toBe(false);
		expect(db.from).not.toHaveBeenCalled();

		await view
			.findAll("button")
			.find((b) => b.text() === "Try again")
			?.trigger("click");
		await flushPromises();

		expect(db.refresh).toHaveBeenCalledTimes(2);
		expect(view.find('[role="alert"]').exists()).toBe(false);
		expect(headings(view)[0]).toBe("Needs you");
	});

	it("shows Needs you between the header and the board, with the items and their count", async () => {
		const view = await mountOverview();

		const sections = view.findAll("section[aria-labelledby]");
		expect(sections[0].attributes("aria-labelledby")).toBe("needs-h");
		expect(sections[1].attributes("aria-labelledby")).toBe("board-h");
		expect(
			sections[0].findAll("article .needs-who").map((who) => who.text()),
		).toEqual([
			"Demo Legal Client · Demo lease agreement",
			"Demo Legal Client · Demo property listing",
			"Demo Legal Client · Demo quarterly report",
		]);
	});

	it("drops the header count when an item is marked as sent", async () => {
		refreshes([
			{ ...openItems[0], state: "opened", opened_at: "2026-10-29T09:00:00Z" },
			openItems[1],
		]);
		const view = await mountOverview();
		db.from.mockReturnValue({
			update: () => ({ eq: () => Promise.resolve({ error: null }) }),
		});

		expect(view.find(".overview-intro").text()).toBe(
			"2 things need you. 6 projects are moving.",
		);
		await view
			.findAll("button")
			.find((b) => b.text().startsWith("Mark as sent"))
			?.trigger("click");
		await flushPromises();

		expect(view.find(".overview-intro").text()).toBe(
			"1 thing needs you. 6 projects are moving.",
		);
		expect(view.findAll("article .needs-who")).toHaveLength(1);
	});

	it("shows the empty Needs you message and header with no items", async () => {
		refreshes([]);
		const view = await mountOverview();

		expect(view.find(".needs-empty").text()).toBe(
			"Nothing needs you right now. Projects are moving, and anything new will appear here.",
		);
		expect(view.find(".overview-intro").text()).toBe(
			"Nothing needs you right now. 6 projects are moving.",
		);
	});

	it("places each project in its column, counted and sorted soonest due first", async () => {
		const view = await mountOverview();

		const region = view.find('[role="region"]');
		expect(region.attributes("aria-label")).toBe("Projects by stage");
		expect(region.attributes("tabindex")).toBe("0");
		const columns = region.findAll("section");
		expect(
			columns.map((c) => [
				c.attributes("aria-label"),
				c.find("h3").text(),
				c.find(".overview-column-count").text(),
			]),
		).toEqual([
			["Intake", "Intake", "3"],
			["In translation", "In translation", "1"],
			["In review", "In review", "1"],
			["With client", "With client", "1"],
			["Delivered", "Delivered", "1"],
		]);
		expect(cardTitles(view, "Intake")).toEqual([
			"Demo quarterly report",
			"Demo website FAQ",
			"Demo supplier contract",
		]);
		expect(cardTitles(view, "In translation")).toEqual(["Demo pump manual"]);
		expect(cardTitles(view, "In review")).toEqual(["Demo lease agreement"]);
		expect(cardTitles(view, "With client")).toEqual(["Demo property listing"]);
		expect(cardTitles(view, "Delivered")).toEqual(["Demo delivered brochure"]);
	});

	it("shows an empty column with 0 and no cards", async () => {
		loads({ projects: rows([faq]) });
		const view = await mountOverview();

		expect(
			column(view, "In review").find(".overview-column-count").text(),
		).toBe("0");
		expect(column(view, "In review").findAll("article")).toHaveLength(0);
	});

	it("shows each card's client, chips, progress, people and date, linking to the project", async () => {
		const view = await mountOverview();

		const pumpCard = card(view, "Demo pump manual");
		expect(pumpCard.find(".overview-card-title").attributes("href")).toBe(
			"/projects/p-pump",
		);
		expect(pumpCard.find(".overview-card-top").text()).toBe(
			"Demo Technical Client",
		);
		expect(
			pumpCard.findAll(".overview-chips .chip").map((c) => c.text()),
		).toEqual(["EN → ES", "Technical"]);
		expect(pumpCard.findAll(".overview-chips .chip")[1].classes()).toContain(
			"chip-duck",
		);
		expect(pumpCard.find(".overview-progress").attributes("aria-hidden")).toBe(
			"true",
		);
		expect(
			pumpCard.find(".overview-progress .overview-fill").attributes("style"),
		).toContain("width: 33.3");
		expect(pumpCard.find(".sr-only").text()).toBe("2 of 6 stages done");
		const avatars = pumpCard.findAll(".overview-person-avatar");
		expect(avatars.map((a) => a.text())).toEqual(["DE", "DL"]);
		expect(avatars[0].classes()).toContain("overview-person-translator");
		expect(pumpCard.find(".overview-more").text()).toBe("+1");
		expect(pumpCard.find(".overview-people .sr-only").text()).toBe(
			"Demo Erin, Demo Lena, Demo Rob",
		);
		expect(pumpCard.find(".overview-card-foot").text()).toContain(
			"Due 8 Nov 2026",
		);

		const leaseAvatars = card(view, "Demo lease agreement").findAll(
			".overview-person-avatar",
		);
		expect(leaseAvatars[1].classes()).toContain("overview-person-reviewer");
		expect(card(view, "Demo lease agreement").find(".sr-only").text()).toBe(
			"3 of 6 stages done",
		);
	});

	it("marks Follow up only on projects with a follow-up waiting", async () => {
		const view = await mountOverview();

		const withChip = view
			.findAll(".overview-card")
			.filter((a) => a.find(".chip-attention").exists())
			.map((a) => a.find(".overview-card-title").text());
		expect(withChip).toEqual([
			"Demo quarterly report",
			"Demo lease agreement",
			"Demo property listing",
		]);
		expect(
			card(view, "Demo lease agreement").find(".chip-attention").text(),
		).toBe("Follow up");
	});

	it("shows Unassigned on a card with no people", async () => {
		const view = await mountOverview();

		expect(card(view, "Demo website FAQ").find(".overview-people").text()).toBe(
			"Unassigned",
		);
		expect(
			card(view, "Demo quarterly report").find(".overview-people").text(),
		).not.toContain("Unassigned");
	});

	it("dates a Delivered card by its delivery step", async () => {
		const view = await mountOverview();

		const delivered = card(view, "Demo delivered brochure");
		expect(delivered.find(".overview-card-foot").text()).toContain(
			"Delivered 24 Oct 2026",
		);
		expect(delivered.find(".sr-only").text()).toBe("6 of 6 stages done");
		expect(
			delivered.find(".overview-progress .overview-fill").attributes("style"),
		).toContain("width: 100%");
	});

	it("lists every translator with pairs, specialisms and their current load", async () => {
		const view = await mountOverview();

		const team = view.find("section[aria-labelledby='team-h']");
		expect(team.text()).toContain("Current workload");
		const members = team.findAll("li");
		expect(
			members.map((m) => [
				m.find(".overview-member-name").text(),
				m.find(".overview-member-text .overview-small").exists()
					? m.find(".overview-member-text .overview-small").text()
					: null,
				m.find(".overview-load .overview-small").text(),
				m.find(".overview-fill").attributes("style"),
			]),
		).toEqual([
			[
				"Demo Translator One",
				"Dutch ↔ English · Legal, business",
				"1 project",
				"width: 50%;",
			],
			[
				"Demo Translator Three",
				"English → Spanish",
				"1 project",
				"width: 50%;",
			],
			["Demo Translator Two", "Technical", "2 projects", "width: 100%;"],
			["Demo Translator Five", null, "No projects", "width: 0%;"],
		]);
		expect(
			members[0].find(".overview-load-track").attributes("aria-hidden"),
		).toBe("true");
	});

	it("colours the avatars by position, as on the Translators page", async () => {
		const view = await mountOverview();

		const avatars = view.findAll("li .overview-avatar");
		expect(avatars.map((a) => a.text())).toEqual(["DO", "DT", "DT", "DF"]);
		expect(avatars.map((a) => a.classes())).toEqual([
			["overview-avatar", "overview-avatar-lavender"],
			["overview-avatar", "overview-avatar-duck"],
			["overview-avatar", "overview-avatar-blue"],
			["overview-avatar", "overview-avatar-neutral"],
		]);
	});
});
