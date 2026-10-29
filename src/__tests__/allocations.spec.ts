import { describe, expect, it } from "vitest";
import {
	allocationFormSchema,
	allocationLabel,
	defaultAllocationDates,
	localDate,
	rangeText,
	timelineBars,
	timelineWindow,
} from "../lib/allocations";

describe("timelineWindow", () => {
	it("runs Monday to Friday of this week and next on a weekday", () => {
		expect(timelineWindow("2026-10-29")).toEqual([
			{ date: "2026-10-26", weekday: "Mon", label: "26 Oct" },
			{ date: "2026-10-27", weekday: "Tue", label: "27" },
			{ date: "2026-10-28", weekday: "Wed", label: "28" },
			{ date: "2026-10-29", weekday: "Thu", label: "29" },
			{ date: "2026-10-30", weekday: "Fri", label: "30" },
			{ date: "2026-11-02", weekday: "Mon", label: "2 Nov" },
			{ date: "2026-11-03", weekday: "Tue", label: "3" },
			{ date: "2026-11-04", weekday: "Wed", label: "4" },
			{ date: "2026-11-05", weekday: "Thu", label: "5" },
			{ date: "2026-11-06", weekday: "Fri", label: "6" },
		]);
	});

	it.each([
		["Monday", "2026-10-26"],
		["Friday", "2026-10-30"],
	])("starts on the same week's Monday on a %s", (_, today) => {
		expect(timelineWindow(today)[0].date).toBe("2026-10-26");
	});

	it.each([
		["Saturday", "2026-10-31"],
		["Sunday", "2026-11-01"],
	])("starts on the next Monday on a %s", (_, today) => {
		const days = timelineWindow(today);

		expect(days[0]).toEqual({
			date: "2026-11-02",
			weekday: "Mon",
			label: "2 Nov",
		});
		expect(days[9].date).toBe("2026-11-13");
		expect(days.map((day) => day.label)).toEqual([
			"2 Nov",
			"3",
			"4",
			"5",
			"6",
			"9",
			"10",
			"11",
			"12",
			"13",
		]);
	});

	it("shows the month on the first day of a new month mid-week", () => {
		expect(timelineWindow("2026-09-30").map((day) => day.label)).toEqual([
			"28 Sep",
			"29",
			"30",
			"1 Oct",
			"2",
			"5",
			"6",
			"7",
			"8",
			"9",
		]);
	});

	it("crosses a year end", () => {
		const days = timelineWindow("2026-12-30");

		expect(days[0].date).toBe("2026-12-28");
		expect(days.map((day) => day.label)).toEqual([
			"28 Dec",
			"29",
			"30",
			"31",
			"1 Jan",
			"4",
			"5",
			"6",
			"7",
			"8",
		]);
	});
});

describe("rangeText", () => {
	it("gives the day and short month of both dates with no year", () => {
		expect(rangeText("2025-10-27", "2025-11-07")).toBe("27 Oct to 7 Nov");
		expect(rangeText("2026-09-01", "2026-09-01")).toBe("1 Sep to 1 Sep");
	});
});

describe("allocationLabel", () => {
	it.each([
		["translator", false, "Demo pump manual"],
		["reviewer", false, "Review: Demo pump manual"],
		["translator", true, "Proposed: Demo pump manual"],
		["reviewer", true, "Proposed review: Demo pump manual"],
	] as const)("labels a %s with proposed %s", (role, proposed, label) => {
		expect(allocationLabel(role, proposed, "Demo pump manual")).toBe(label);
	});
});

describe("timelineBars", () => {
	const days = timelineWindow("2026-10-29");

	function allocation(
		start_date: string,
		end_date: string,
		options: {
			title?: string;
			role?: "translator" | "reviewer";
			proposed?: boolean;
			archived?: boolean;
		} = {},
	) {
		return {
			role: options.role ?? "translator",
			is_proposed: options.proposed ?? false,
			start_date,
			end_date,
			projects: {
				title: options.title ?? "Demo project",
				document_type: "technical" as const,
				archived_at: options.archived ? "2026-10-01T00:00:00Z" : null,
			},
		};
	}

	it("places a bar on its window columns with its label, type and full dates", () => {
		expect(
			timelineBars(days, [
				allocation("2026-10-27", "2026-10-29", {
					title: "Demo pump manual",
					role: "reviewer",
					proposed: true,
				}),
			]),
		).toEqual([
			{
				label: "Proposed review: Demo pump manual",
				documentType: "technical",
				proposed: true,
				startDate: "2026-10-27",
				endDate: "2026-10-29",
				start: 2,
				end: 4,
				lane: 1,
			},
		]);
	});

	it("clips allocations to the window and keeps their full dates", () => {
		const bars = timelineBars(days, [
			allocation("2026-10-01", "2026-10-27"),
			allocation("2026-11-04", "2026-12-31"),
			allocation("2026-10-31", "2026-11-03"),
			allocation("2026-10-30", "2026-11-01"),
		]);

		expect(
			bars.map(({ start, end, startDate, endDate }) => ({
				start,
				end,
				startDate,
				endDate,
			})),
		).toEqual([
			{ start: 1, end: 2, startDate: "2026-10-01", endDate: "2026-10-27" },
			{ start: 5, end: 5, startDate: "2026-10-30", endDate: "2026-11-01" },
			{ start: 6, end: 7, startDate: "2026-10-31", endDate: "2026-11-03" },
			{ start: 8, end: 10, startDate: "2026-11-04", endDate: "2026-12-31" },
		]);
	});

	it("drops allocations outside the window or only on its weekend", () => {
		expect(
			timelineBars(days, [
				allocation("2026-10-01", "2026-10-25"),
				allocation("2026-11-07", "2026-11-20"),
				allocation("2026-10-31", "2026-11-01"),
			]),
		).toEqual([]);
	});

	it("drops allocations on archived projects", () => {
		const bars = timelineBars(days, [
			allocation("2026-10-26", "2026-10-30", {
				title: "Demo archived",
				archived: true,
			}),
			allocation("2026-10-26", "2026-10-30", { title: "Demo live" }),
		]);

		expect(bars.map((bar) => bar.label)).toEqual(["Demo live"]);
		expect(bars[0].lane).toBe(1);
	});

	it("stacks overlapping bars onto the first lane where they fit", () => {
		const bars = timelineBars(days, [
			allocation("2026-11-02", "2026-11-04", { title: "D" }),
			allocation("2026-10-26", "2026-10-30", { title: "A" }),
			allocation("2026-10-26", "2026-10-27", { title: "B" }),
			allocation("2026-10-29", "2026-11-03", { title: "C" }),
			allocation("2026-11-05", "2026-11-06", { title: "E" }),
		]);

		expect(
			bars.map(({ label, start, end, lane }) => ({ label, start, end, lane })),
		).toEqual([
			{ label: "B", start: 1, end: 2, lane: 1 },
			{ label: "A", start: 1, end: 5, lane: 2 },
			{ label: "C", start: 4, end: 7, lane: 1 },
			{ label: "D", start: 6, end: 8, lane: 2 },
			{ label: "E", start: 9, end: 10, lane: 1 },
		]);
		for (const [i, a] of bars.entries()) {
			for (const b of bars.slice(i + 1)) {
				if (a.lane === b.lane) {
					expect(a.end < b.start || b.end < a.start).toBe(true);
				}
			}
		}
	});
});

describe("allocationFormSchema", () => {
	const valid = {
		translator_id: "tr-1",
		role: "reviewer" as const,
		start_date: "2026-11-02",
		end_date: "2026-11-04",
		is_proposed: true,
	};

	function messages(form: typeof valid | Record<string, unknown>) {
		const result = allocationFormSchema.safeParse(form);
		return result.success
			? {}
			: Object.fromEntries(
					result.error.issues.map((issue) => [issue.path[0], issue.message]),
				);
	}

	it("gives the allocations insert without the project", () => {
		expect(allocationFormSchema.parse(valid)).toEqual(valid);
		expect(
			allocationFormSchema.parse({ ...valid, end_date: valid.start_date }),
		).toEqual({ ...valid, end_date: "2026-11-02" });
	});

	it("asks for a person, a start date and an end date", () => {
		expect(
			messages({ ...valid, translator_id: "", start_date: "", end_date: "" }),
		).toEqual({
			translator_id: "Choose a person",
			start_date: "Choose a start date",
			end_date: "Choose an end date",
		});
	});

	it("reports an end date before the start date on To, with or without a person", () => {
		const reversed = { ...valid, end_date: "2026-11-01" };

		expect(messages(reversed)).toEqual({
			end_date: "The end date must be on or after the start date",
		});
		expect(messages({ ...reversed, translator_id: "" })).toEqual({
			translator_id: "Choose a person",
			end_date: "The end date must be on or after the start date",
		});
	});

	it("accepts only the two roles", () => {
		expect(
			allocationFormSchema.safeParse({ ...valid, role: "owner" }).success,
		).toBe(false);
	});
});

describe("defaultAllocationDates", () => {
	it("runs from today to the due date when the due date is later", () => {
		expect(defaultAllocationDates("2026-10-29", "2026-11-04")).toEqual({
			start_date: "2026-10-29",
			end_date: "2026-11-04",
		});
	});

	it("starts and ends on the due date when it has passed", () => {
		expect(defaultAllocationDates("2026-10-29", "2026-10-20")).toEqual({
			start_date: "2026-10-20",
			end_date: "2026-10-20",
		});
	});
});

describe("localDate", () => {
	it("gives the local calendar date as YYYY-MM-DD", () => {
		expect(localDate(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
		expect(localDate(new Date(2026, 10, 30, 0, 15))).toBe("2026-11-30");
	});
});
