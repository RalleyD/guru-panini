import { z } from "zod";
import type { Enums, Tables } from "../types/database.types";

type FeedbackSource = Enums<"feedback_source">;
type FeedbackStatus = Enums<"feedback_status">;

// The Feedback log's columns, for the page query, the insert and the update.
export const feedbackColumns =
	"id, created_at, version, source, person, tag, body, status";

export type FeedbackEntry = Pick<
	Tables<"feedback_entries">,
	| "id"
	| "created_at"
	| "version"
	| "source"
	| "person"
	| "tag"
	| "body"
	| "status"
>;

export const feedbackSourceLabels: Record<FeedbackSource, string> = {
	reviewer: "Reviewer",
	client: "Client",
};

export const feedbackStatusLabels: Record<FeedbackStatus, string> = {
	open: "Open",
	applied: "Applied",
};

export type FeedbackFilter = "all" | FeedbackStatus;

export function feedbackCounts(
	entries: FeedbackEntry[],
): Record<FeedbackFilter, number> {
	const open = entries.filter((entry) => entry.status === "open").length;
	return { all: entries.length, open, applied: entries.length - open };
}

// The entries the filter shows, newest first.
export function filterFeedback(
	entries: FeedbackEntry[],
	filter: FeedbackFilter,
): FeedbackEntry[] {
	return entries
		.filter((entry) => filter === "all" || entry.status === filter)
		.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// The add row: text and source only; version, person and tag stay empty.
export const feedbackFormSchema = z.object({
	body: z.string().trim().min(1, "Enter the feedback"),
	source: z.enum(["reviewer", "client"]),
});

export type FeedbackForm = z.input<typeof feedbackFormSchema>;
