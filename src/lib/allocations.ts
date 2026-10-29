import { z } from "zod";
import type { Enums, TablesInsert } from "../types/database.types";
import type { DocumentType } from "./projects";

type Role = Enums<"allocation_role">;

export type WindowDay = { date: string; weekday: string; label: string };

const dayMs = 24 * 60 * 60 * 1000;

// UTC throughout, so a YYYY-MM-DD date never shifts a day.
function toUtc(date: string): Date {
	return new Date(`${date}T00:00:00Z`);
}

const shortMonth = new Intl.DateTimeFormat("en-US", {
	month: "short",
	timeZone: "UTC",
});
const shortWeekday = new Intl.DateTimeFormat("en-US", {
	weekday: "short",
	timeZone: "UTC",
});

// "2026-11-04" -> "4 Nov".
function dayMonth(date: Date): string {
	return `${date.getUTCDate()} ${shortMonth.format(date)}`;
}

// Monday to Friday of this week and next; on a weekend, from the next Monday.
export function timelineWindow(today: string): WindowDay[] {
	const start = toUtc(today);
	const weekday = start.getUTCDay();
	const toMonday = weekday === 6 ? 2 : weekday === 0 ? 1 : 1 - weekday;
	const monday = start.getTime() + toMonday * dayMs;
	const dates = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11].map(
		(offset) => new Date(monday + offset * dayMs),
	);
	return dates.map((date, index) => ({
		date: date.toISOString().slice(0, 10),
		weekday: shortWeekday.format(date),
		label:
			index === 0 || date.getUTCMonth() !== dates[index - 1].getUTCMonth()
				? dayMonth(date)
				: String(date.getUTCDate()),
	}));
}

// "2026-10-27", "2026-11-07" -> "27 Oct to 7 Nov".
export function rangeText(from: string, to: string): string {
	return `${dayMonth(toUtc(from))} to ${dayMonth(toUtc(to))}`;
}

export function allocationLabel(
	role: Role,
	proposed: boolean,
	title: string,
): string {
	if (proposed) {
		return role === "reviewer"
			? `Proposed review: ${title}`
			: `Proposed: ${title}`;
	}
	return role === "reviewer" ? `Review: ${title}` : title;
}

type BarAllocation = {
	role: Role;
	is_proposed: boolean;
	start_date: string;
	end_date: string;
	projects: {
		title: string;
		document_type: DocumentType;
		archived_at: string | null;
	} | null;
};

export type TimelineBar = {
	label: string;
	documentType: DocumentType;
	proposed: boolean;
	startDate: string;
	endDate: string;
	// Window columns, 1 to 10, inclusive.
	start: number;
	end: number;
	// Grid row, from 1; overlapping bars stack onto later lanes.
	lane: number;
};

// One translator's bars in the window: archived projects and allocations
// outside the window are dropped, the rest are clipped to it.
export function timelineBars(
	days: WindowDay[],
	allocations: BarAllocation[],
): TimelineBar[] {
	const bars: TimelineBar[] = [];
	for (const allocation of allocations) {
		const project = allocation.projects;
		if (!project || project.archived_at !== null) continue;
		const start =
			days.findIndex((day) => day.date >= allocation.start_date) + 1;
		// Days are in date order, so this is the last day on or before the end.
		const end = days.filter((day) => day.date <= allocation.end_date).length;
		if (start === 0 || start > end) continue;
		bars.push({
			label: allocationLabel(
				allocation.role,
				allocation.is_proposed,
				project.title,
			),
			documentType: project.document_type,
			proposed: allocation.is_proposed,
			startDate: allocation.start_date,
			endDate: allocation.end_date,
			start,
			end,
			lane: 0,
		});
	}
	bars.sort((a, b) => a.start - b.start || a.end - b.end);
	// The last column used in each lane so far.
	const laneEnds: number[] = [];
	for (const bar of bars) {
		const lane = laneEnds.findIndex((laneEnd) => laneEnd < bar.start);
		bar.lane = (lane === -1 ? laneEnds.length : lane) + 1;
		laneEnds[bar.lane - 1] = bar.end;
	}
	return bars;
}

const allocationDates = z.object({
	start_date: z.iso.date("Choose a start date"),
	end_date: z.iso.date("Choose an end date"),
});

// The add-person form on Project detail.
export const allocationFormSchema = z
	.object({
		translator_id: z.string().min(1, "Choose a person"),
		role: z.enum(["translator", "reviewer"]),
		...allocationDates.shape,
		is_proposed: z.boolean(),
	})
	.refine((form) => form.end_date >= form.start_date, {
		message: "The end date must be on or after the start date",
		path: ["end_date"],
		// Checked whenever both dates are valid, even if the person is missing.
		when: (payload) => allocationDates.safeParse(payload.value).success,
	})
	.transform((form): Omit<TablesInsert<"allocations">, "project_id"> => form);

export type AllocationForm = z.input<typeof allocationFormSchema>;

// The same rule as create_project: from the earlier of today and the due date, to the due date.
export function defaultAllocationDates(
	today: string,
	dueDate: string,
): Pick<AllocationForm, "start_date" | "end_date"> {
	return { start_date: today < dueDate ? today : dueDate, end_date: dueDate };
}

// A date's local YYYY-MM-DD, for "today".
export function localDate(date: Date): string {
	return [
		date.getFullYear(),
		String(date.getMonth() + 1).padStart(2, "0"),
		String(date.getDate()).padStart(2, "0"),
	].join("-");
}
