import type { Enums } from "../types/database.types";
import { localDate } from "./allocations";
import { isProjectFollowUpDue } from "./clients";
import {
	type BoardColumn,
	formatDate,
	type Milestone,
	projectStage,
	sortTeam,
} from "./projects";
import { activeProjectCount, pairsLabel, specialismLabel } from "./translators";

// Local time, so the owner sees their own hour.
export function greeting(date: Date): string {
	const hour = date.getHours();
	if (hour < 12) return "Good morning.";
	return hour < 18 ? "Good afternoon." : "Good evening.";
}

const dateLineParts = new Intl.DateTimeFormat("en-GB", {
	weekday: "long",
	day: "numeric",
	month: "long",
});

// "Thursday 29 October", in local time.
export function dateLine(date: Date): string {
	const parts = Object.fromEntries(
		dateLineParts.formatToParts(date).map((part) => [part.type, part.value]),
	);
	return `${parts.weekday} ${parts.day} ${parts.month}`;
}

export function needsSentence(count: number): string {
	if (count === 0) return "Nothing needs you right now.";
	return count === 1 ? "1 thing needs you." : `${count} things need you.`;
}

export function movingSentence(count: number): string {
	if (count === 0) return "No projects are moving.";
	return count === 1 ? "1 project is moving." : `${count} projects are moving.`;
}

type FirstRunStep = {
	label: string;
	note: string;
	to: string;
	done: boolean;
};

// Each step is done once a non-archived row of its kind exists.
export function firstRunSteps(has: {
	client: boolean;
	translator: boolean;
	project: boolean;
}): FirstRunStep[] {
	return [
		{
			label: "Add a client",
			note: "A name and a contact are enough.",
			to: "/clients/new",
			done: has.client,
		},
		{
			label: "Add a translator",
			note: "A name and an email are enough.",
			to: "/translators/new",
			done: has.translator,
		},
		{
			label: "Create a project",
			note: "Client, title, document type, due date and language pair.",
			to: "/projects/new",
			done: has.project,
		},
	];
}

export const boardColumns: BoardColumn[] = [
	"Intake",
	"In translation",
	"In review",
	"With client",
	"Delivered",
];

type BoardAllocation = {
	role: Enums<"allocation_role">;
	is_proposed: boolean;
	start_date: string;
};

type BoardProject = {
	title: string;
	due_date: string;
	archived_at: string | null;
	allocations: BoardAllocation[];
	project_steps: { milestone: Milestone | null; completed_at: string | null }[];
	follow_ups: { state: Enums<"follow_up_state"> }[];
};

// "Due 4 Nov 2026", or the local day the delivery step was ticked.
export function cardDate(project: BoardProject, column: BoardColumn): string {
	const delivered = project.project_steps.find(
		(step) => step.milestone === "delivery",
	)?.completed_at;
	if (column === "Delivered" && delivered) {
		return `Delivered ${formatDate(localDate(new Date(delivered)))}`;
	}
	return `Due ${formatDate(project.due_date)}`;
}

// Every project in its stage column, soonest due first, ties by title.
export function boardGroups<T extends BoardProject>(projects: T[]) {
	const cards = projects
		.map((project) => {
			const { column, doneCount } = projectStage(
				project.allocations,
				project.project_steps,
			);
			return {
				project,
				column,
				doneCount,
				team: sortTeam<T["allocations"][number]>(project.allocations),
				followUp: isProjectFollowUpDue(project),
				date: cardDate(project, column),
			};
		})
		.sort(
			(a, b) =>
				a.project.due_date.localeCompare(b.project.due_date) ||
				a.project.title.localeCompare(b.project.title),
		);
	return boardColumns.map((name) => ({
		name,
		cards: cards.filter((card) => card.column === name),
	}));
}

// A bar's CSS width; 0% when there is nothing to compare with.
export function barWidth(value: number, max: number): string {
	return `${max > 0 ? (value / max) * 100 : 0}%`;
}

type WorkloadTranslator = Parameters<typeof activeProjectCount>[0] & {
	language_pairs: string[];
	specialisms: string[];
};

// Pairs and specialisms joined with " · ", each only when present.
export function translatorLine(translator: WorkloadTranslator): string {
	const specialisms = translator.specialisms.join(", ");
	return [
		pairsLabel(translator.language_pairs),
		specialisms && specialismLabel(specialisms),
	]
		.filter(Boolean)
		.join(" · ");
}

// Each translator's active load, with the bar relative to the busiest one.
export function workloadRows<T extends WorkloadTranslator>(
	translators: T[],
	today: string,
) {
	const counts = translators.map((translator) =>
		activeProjectCount(translator, today),
	);
	const highest = Math.max(0, ...counts);
	return translators.map((translator, index) => ({
		translator,
		count: counts[index],
		width: barWidth(counts[index], highest),
		line: translatorLine(translator),
	}));
}
