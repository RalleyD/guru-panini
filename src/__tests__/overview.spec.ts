import { describe, expect, it } from "vitest";
import {
	barWidth,
	boardColumns,
	boardGroups,
	cardDate,
	dateLine,
	firstRunSteps,
	greeting,
	movingSentence,
	needsSentence,
	translatorLine,
	workloadRows,
} from "../lib/overview";
import type { Milestone } from "../lib/projects";

describe("greeting", () => {
	it.each([
		[0, 0, "Good morning."],
		[11, 59, "Good morning."],
		[12, 0, "Good afternoon."],
		[17, 59, "Good afternoon."],
		[18, 0, "Good evening."],
		[23, 59, "Good evening."],
	])("at %i:%i says %s", (hour, minute, expected) => {
		expect(greeting(new Date(2026, 9, 29, hour, minute))).toBe(expected);
	});
});

describe("dateLine", () => {
	it("reads weekday, day and month without a year, in local time", () => {
		expect(dateLine(new Date(2026, 9, 29))).toBe("Thursday 29 October");
		expect(dateLine(new Date(2026, 8, 1, 23, 30))).toBe("Tuesday 1 September");
	});
});

describe("needsSentence", () => {
	it.each([
		[0, "Nothing needs you right now."],
		[1, "1 thing needs you."],
		[3, "3 things need you."],
	])("for %i reads %s", (count, expected) => {
		expect(needsSentence(count)).toBe(expected);
	});
});

describe("movingSentence", () => {
	it.each([
		[0, "No projects are moving."],
		[1, "1 project is moving."],
		[6, "6 projects are moving."],
	])("for %i reads %s", (count, expected) => {
		expect(movingSentence(count)).toBe(expected);
	});
});

describe("firstRunSteps", () => {
	it("lists the three steps with their links and marks each by what exists", () => {
		const steps = firstRunSteps({
			client: true,
			translator: false,
			project: false,
		});

		expect(steps).toEqual([
			{
				label: "Add a client",
				note: "A name and a contact are enough.",
				to: "/clients/new",
				done: true,
			},
			{
				label: "Add a translator",
				note: "A name and an email are enough.",
				to: "/translators/new",
				done: false,
			},
			{
				label: "Create a project",
				note: "Client, title, document type, due date and language pair.",
				to: "/projects/new",
				done: false,
			},
		]);
		expect(
			firstRunSteps({ client: true, translator: true, project: true }).every(
				(step) => step.done,
			),
		).toBe(true);
	});
});

type Allocation = {
	role: "translator" | "reviewer";
	is_proposed: boolean;
	start_date: string;
};

function project(
	title: string,
	dueDate: string,
	options: {
		allocations?: Allocation[];
		steps?: { milestone: Milestone; completed_at: string | null }[];
		followUps?: ("ready" | "opened" | "done")[];
	} = {},
) {
	return {
		title,
		due_date: dueDate,
		archived_at: null,
		allocations: options.allocations ?? [],
		project_steps: options.steps ?? [],
		follow_ups: (options.followUps ?? []).map((state) => ({ state })),
	};
}

const translator: Allocation = {
	role: "translator",
	is_proposed: false,
	start_date: "2026-10-20",
};
const reviewer: Allocation = {
	role: "reviewer",
	is_proposed: false,
	start_date: "2026-10-01",
};

function ticked(...milestones: Milestone[]) {
	return milestones.map((milestone) => ({
		milestone,
		completed_at: "2026-10-24T22:30:00Z",
	}));
}

describe("cardDate", () => {
	it("reads the due date outside Delivered", () => {
		expect(cardDate(project("Demo a", "2026-11-04"), "Intake")).toBe(
			"Due 4 Nov 2026",
		);
	});

	it("reads the local day the delivery step was ticked in Delivered", () => {
		const delivered = project("Demo a", "2026-10-20", {
			steps: ticked("draft", "review", "client_feedback", "delivery"),
		});
		const local = new Date("2026-10-24T22:30:00Z");
		const expected = `${local.getDate()} Oct 2026`;

		expect(cardDate(delivered, "Delivered")).toBe(`Delivered ${expected}`);
	});
});

describe("boardGroups", () => {
	it("puts every project in its column, soonest due first then by title", () => {
		const groups = boardGroups([
			project("Demo b", "2026-11-10"),
			project("Demo delivered", "2026-10-20", {
				allocations: [translator],
				steps: ticked("draft", "review", "client_feedback", "delivery"),
			}),
			project("Demo a", "2026-11-10"),
			project("Demo early", "2026-11-01", {
				allocations: [{ ...translator, is_proposed: true }],
			}),
			project("Demo drafting", "2026-11-05", { allocations: [translator] }),
			project("Demo reviewing", "2026-11-06", {
				allocations: [translator],
				steps: ticked("draft"),
				followUps: ["ready"],
			}),
			project("Demo with client", "2026-11-07", {
				allocations: [translator],
				steps: ticked("draft", "review"),
				followUps: ["done"],
			}),
		]);

		expect(groups.map((group) => group.name)).toEqual(boardColumns);
		expect(
			groups.map((group) => group.cards.map((card) => card.project.title)),
		).toEqual([
			["Demo early", "Demo a", "Demo b"],
			["Demo drafting"],
			["Demo reviewing"],
			["Demo with client"],
			["Demo delivered"],
		]);
		const cards = groups.flatMap((group) => group.cards);
		expect(cards.map((card) => card.doneCount)).toEqual([1, 1, 1, 2, 3, 4, 6]);
		expect(
			cards.filter((card) => card.followUp).map((card) => card.project.title),
		).toEqual(["Demo reviewing"]);
		expect(groups[4].cards[0].date).toMatch(/^Delivered \d+ Oct 2026$/);
		expect(groups[0].cards[0].date).toBe("Due 1 Nov 2026");
	});

	it("sorts each card's team translators first, then by start date", () => {
		const [intake] = boardGroups([
			project("Demo a", "2026-11-10", {
				allocations: [
					reviewer,
					{ ...translator, start_date: "2026-10-30", is_proposed: true },
					{ ...translator, start_date: "2026-10-10", is_proposed: true },
				],
			}),
		]);

		expect(
			intake.cards[0].team.map((a) => `${a.role} ${a.start_date}`),
		).toEqual([
			"translator 2026-10-10",
			"translator 2026-10-30",
			"reviewer 2026-10-01",
		]);
	});

	it("keeps empty columns", () => {
		expect(boardGroups([]).map((group) => group.cards.length)).toEqual([
			0, 0, 0, 0, 0,
		]);
	});
});

describe("barWidth", () => {
	it("is the share of the maximum, and 0% when the maximum is 0", () => {
		expect(barWidth(1, 2)).toBe("50%");
		expect(barWidth(6, 6)).toBe("100%");
		expect(barWidth(0, 6)).toBe("0%");
		expect(barWidth(0, 0)).toBe("0%");
	});
});

function person(
	name: string,
	options: {
		pairs?: string[];
		specialisms?: string[];
		projects?: string[];
	} = {},
) {
	return {
		name,
		language_pairs: options.pairs ?? [],
		specialisms: options.specialisms ?? [],
		allocations: (options.projects ?? []).map((project_id) => ({
			project_id,
			end_date: "2026-11-30",
			is_proposed: false,
			projects: { archived_at: null },
		})),
	};
}

describe("translatorLine", () => {
	it("joins pairs and specialisms, each only when present", () => {
		expect(
			translatorLine(
				person("Demo One", {
					pairs: ["nl-en", "en-nl"],
					specialisms: ["legal", "business"],
				}),
			),
		).toBe("Dutch ↔ English · Legal, business");
		expect(translatorLine(person("Demo Two", { pairs: ["en-es"] }))).toBe(
			"English → Spanish",
		);
		expect(
			translatorLine(person("Demo Three", { specialisms: ["technical"] })),
		).toBe("Technical");
		expect(translatorLine(person("Demo Four"))).toBe("");
	});
});

describe("workloadRows", () => {
	it("counts each translator's active projects, with bars relative to the busiest", () => {
		const rows = workloadRows(
			[
				person("Demo One", { projects: ["p1"] }),
				person("Demo Two", { projects: ["p2", "p3", "p2"] }),
				person("Demo Three"),
			],
			"2026-10-29",
		);

		expect(
			rows.map(({ translator, count, width }) => [
				translator.name,
				count,
				width,
			]),
		).toEqual([
			["Demo One", 1, "50%"],
			["Demo Two", 2, "100%"],
			["Demo Three", 0, "0%"],
		]);
	});

	it("draws no bar when nobody has a project", () => {
		expect(
			workloadRows([person("Demo One")], "2026-10-29").map((row) => row.width),
		).toEqual(["0%"]);
	});
});
