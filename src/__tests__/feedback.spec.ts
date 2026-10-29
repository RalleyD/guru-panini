import { describe, expect, it } from "vitest";
import {
	type FeedbackEntry,
	feedbackColumns,
	feedbackCounts,
	feedbackFormSchema,
	feedbackSourceLabels,
	feedbackStatusLabels,
	filterFeedback,
} from "../lib/feedback";

function entry(
	id: string,
	status: FeedbackEntry["status"],
	createdAt: string,
): FeedbackEntry {
	return {
		id,
		created_at: createdAt,
		version: null,
		source: "reviewer",
		person: null,
		tag: null,
		body: `Demo feedback ${id}`,
		status,
	};
}

const entries = [
	entry("fb-old", "applied", "2026-10-20T09:00:00+00:00"),
	entry("fb-new", "open", "2026-10-28T09:00:00.5+00:00"),
	entry("fb-mid", "open", "2026-10-24T09:00:00+00:00"),
];

describe("feedbackColumns", () => {
	it("lists the log's columns", () => {
		expect(feedbackColumns).toBe(
			"id, created_at, version, source, person, tag, body, status",
		);
	});
});

describe("labels", () => {
	it("names each source and status", () => {
		expect(feedbackSourceLabels).toEqual({
			reviewer: "Reviewer",
			client: "Client",
		});
		expect(feedbackStatusLabels).toEqual({ open: "Open", applied: "Applied" });
	});
});

describe("feedbackCounts", () => {
	it("counts all, open and applied entries", () => {
		expect(feedbackCounts(entries)).toEqual({ all: 3, open: 2, applied: 1 });
	});

	it("counts zero with no entries", () => {
		expect(feedbackCounts([])).toEqual({ all: 0, open: 0, applied: 0 });
	});
});

describe("filterFeedback", () => {
	const ids = (list: FeedbackEntry[]) => list.map((e) => e.id);

	it("shows every entry newest first under All", () => {
		expect(ids(filterFeedback(entries, "all"))).toEqual([
			"fb-new",
			"fb-mid",
			"fb-old",
		]);
	});

	it("shows only open entries under Open, newest first", () => {
		expect(ids(filterFeedback(entries, "open"))).toEqual(["fb-new", "fb-mid"]);
	});

	it("shows only applied entries under Applied", () => {
		expect(ids(filterFeedback(entries, "applied"))).toEqual(["fb-old"]);
	});

	it("returns a sorted copy and leaves the entries in place", () => {
		const before = ids(entries);
		filterFeedback(entries, "all");
		expect(ids(entries)).toEqual(before);
	});
});

describe("feedbackFormSchema", () => {
	it("trims the text and keeps the source", () => {
		expect(
			feedbackFormSchema.parse({ body: "  Demo check  ", source: "client" }),
		).toEqual({ body: "Demo check", source: "client" });
	});

	it.each(["", "   "])("asks for the feedback when the text is %j", (body) => {
		const result = feedbackFormSchema.safeParse({ body, source: "reviewer" });
		expect(result.success).toBe(false);
		expect(result.error?.issues.map((issue) => issue.message)).toEqual([
			"Enter the feedback",
		]);
	});

	it("rejects a source other than reviewer or client", () => {
		const result = feedbackFormSchema.safeParse({
			body: "Demo check",
			source: "assistant",
		});
		expect(result.success).toBe(false);
		expect(result.error?.issues[0].path).toEqual(["source"]);
	});
});
