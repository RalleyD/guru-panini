import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import FeedbackLog from "../components/FeedbackLog.vue";
import { type FeedbackEntry, feedbackColumns } from "../lib/feedback";

const db = vi.hoisted(() => ({
	from: vi.fn(),
	insert: vi.fn(),
	update: vi.fn(),
	eq: vi.fn(),
	select: vi.fn(),
	single: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({ supabase: { from: db.from } }));

const projectId = "de000000-0000-4000-8000-0000000000a1";

type Result = { data: unknown; error: unknown };

// Midday UTC, so the local date is the same day in any test time zone.
function entry(
	id: string,
	fields: Partial<FeedbackEntry> & { day: string },
): FeedbackEntry {
	const { day, ...rest } = fields;
	return {
		id,
		created_at: `${day}T12:00:00+00:00`,
		version: null,
		source: "reviewer",
		person: null,
		tag: null,
		body: `Demo feedback ${id}`,
		status: "open",
		...rest,
	};
}

function demoEntries(): FeedbackEntry[] {
	return [
		entry("fb-applied", {
			day: "2026-10-24",
			version: "Draft 1",
			person: "Demo Translator Two",
			tag: "Style",
			body: "Demo shorter sentences in section 2.",
			status: "applied",
		}),
		entry("fb-open", {
			day: "2026-10-28",
			version: "Draft 1",
			person: "Demo Translator Two",
			tag: "Terminology",
			body: "Demo use the glossary term.",
		}),
	];
}

// feedback_entries is insert().select().single() or update().eq().select().single().
function mockTable() {
	const chain = {
		insert: db.insert.mockReset().mockImplementation(() => chain),
		update: db.update.mockReset().mockImplementation(() => chain),
		eq: db.eq.mockReset().mockImplementation(() => chain),
		select: db.select.mockReset().mockImplementation(() => chain),
		single: db.single.mockReset(),
	};
	db.from.mockReset().mockReturnValue(chain);
}

// A save that stays pending until the test resolves it.
function pending() {
	let resolve: (result: Result) => void = () => {};
	db.single.mockReturnValueOnce(
		new Promise<Result>((done) => {
			resolve = done;
		}),
	);
	return (result: Result) => resolve(result);
}

function mountLog(entries = demoEntries()) {
	const wrapper = mount(FeedbackLog, {
		attachTo: document.body,
		props: {
			projectId,
			entries,
			"onUpdate:entries": (value: FeedbackEntry[]) =>
				wrapper.setProps({ entries: value }),
		},
	});
	return wrapper;
}

type Wrapper = ReturnType<typeof mountLog>;

function pills(wrapper: Wrapper) {
	return wrapper
		.findAll('[role="group"] button')
		.map((b) => [b.text(), b.attributes("aria-pressed")]);
}

function pill(wrapper: Wrapper, label: string) {
	return wrapper
		.findAll('[role="group"] button')
		.find((b) => b.text().startsWith(label)) as ReturnType<Wrapper["find"]>;
}

function articles(wrapper: Wrapper) {
	return wrapper.findAll("article");
}

function texts(wrapper: Wrapper) {
	return articles(wrapper).map((a) => a.find(".feedback-text").text());
}

function input(wrapper: Wrapper) {
	return wrapper.find('input[aria-label="Feedback to log"]');
}

function select(wrapper: Wrapper) {
	return wrapper.find('select[aria-label="Feedback source"]');
}

function logButton(wrapper: Wrapper) {
	return wrapper.find('button[type="submit"]');
}

function statusButton(wrapper: Wrapper, index = 0) {
	return articles(wrapper)[index].find("button");
}

function alert(wrapper: Wrapper) {
	return wrapper.find('[role="alert"]');
}

const failedText = "Your changes were not saved. Nothing was lost. Try again.";

describe("FeedbackLog", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
		mockTable();
	});

	it("shows the heading, the filter pills with counts and the entries newest first", () => {
		const wrapper = mountLog();

		const section = wrapper.find("section");
		expect(section.attributes("id")).toBe("feedback");
		expect(section.classes()).toContain("card");
		const heading = wrapper.find("h2");
		expect(heading.text()).toBe("Feedback log");
		expect(heading.classes()).toContain("h2");
		expect(heading.attributes("tabindex")).toBe("-1");
		expect(section.attributes("aria-labelledby")).toBe(
			heading.attributes("id"),
		);
		expect(wrapper.find('[role="group"]').attributes("aria-label")).toBe(
			"Filter feedback",
		);
		expect(pills(wrapper)).toEqual([
			["All 2", "true"],
			["Open 1", "false"],
			["Applied 1", "false"],
		]);

		const [open, applied] = articles(wrapper);
		expect(open.find(".feedback-date").text()).toBe("28 Oct 2026");
		expect(open.find(".feedback-version").text()).toBe("Draft 1");
		const source = open.find(".feedback-meta .chip");
		expect(source.text()).toBe("Reviewer");
		expect(source.classes()).toContain("chip-lavender");
		expect(open.find(".feedback-person").text()).toBe("Demo Translator Two");
		expect(open.find(".feedback-tag").text()).toBe("Terminology");
		expect(open.find(".feedback-text").text()).toBe(
			"Demo use the glossary term.",
		);
		const openChip = open.find(".feedback-status .chip");
		expect(openChip.text()).toBe("Open");
		expect(openChip.classes()).toContain("chip-attention");
		expect(open.find("button").text()).toBe("Mark as applied");

		expect(applied.find(".feedback-date").text()).toBe("24 Oct 2026");
		expect(applied.find(".feedback-tag").text()).toBe("Style");
		const appliedChip = applied.find(".feedback-status .chip");
		expect(appliedChip.text()).toBe("Applied");
		expect(appliedChip.classes()).toContain("chip-duck");
		expect(applied.find("button").text()).toBe("Mark as open");
	});

	it("shows a Client chip in duck and leaves out a missing version, person and tag", () => {
		const wrapper = mountLog([
			entry("fb-bare", { day: "2026-10-28", source: "client" }),
		]);
		const article = articles(wrapper)[0];

		const source = article.find(".feedback-meta .chip");
		expect(source.text()).toBe("Client");
		expect(source.classes()).toContain("chip-duck");
		expect(article.find(".feedback-version").exists()).toBe(false);
		expect(article.find(".feedback-person").exists()).toBe(false);
		expect(article.find(".feedback-tag").exists()).toBe(false);
		expect(article.find(".feedback-meta").text()).toBe("Client");
		expect(article.find(".feedback-when").text()).toBe("28 Oct 2026");
	});

	it("filters the entries without a request", async () => {
		const wrapper = mountLog();

		await pill(wrapper, "Open").trigger("click");
		expect(texts(wrapper)).toEqual(["Demo use the glossary term."]);
		expect(pills(wrapper)).toEqual([
			["All 2", "false"],
			["Open 1", "true"],
			["Applied 1", "false"],
		]);

		await pill(wrapper, "Applied").trigger("click");
		expect(texts(wrapper)).toEqual(["Demo shorter sentences in section 2."]);
		expect(pills(wrapper).map(([, pressed]) => pressed)).toEqual([
			"false",
			"false",
			"true",
		]);

		await pill(wrapper, "All").trigger("click");
		expect(texts(wrapper)).toEqual([
			"Demo use the glossary term.",
			"Demo shorter sentences in section 2.",
		]);
		expect(db.from).not.toHaveBeenCalled();
	});

	it("has the add row with Reviewer and Client only, and no Assistant", () => {
		const wrapper = mountLog();

		expect(input(wrapper).attributes("placeholder")).toBe(
			"Add feedback from a draft",
		);
		expect(input(wrapper).element.closest("form")).not.toBeNull();
		const options = select(wrapper).findAll("option");
		expect(options.map((o) => o.text())).toEqual(["Reviewer", "Client"]);
		expect((select(wrapper).element as HTMLSelectElement).value).toBe(
			"reviewer",
		);
		expect(logButton(wrapper).text()).toBe("Log");
		expect(logButton(wrapper).classes()).toEqual(["btn"]);
		expect(wrapper.html()).not.toMatch(/assistant/i);
	});

	it("logs the trimmed text and source, then shows the entry at the top", async () => {
		const wrapper = mountLog();
		await input(wrapper).setValue("  Demo check the heading  ");
		await select(wrapper).setValue("client");
		const resolve = pending();

		await wrapper.find("form").trigger("submit");

		expect(db.from).toHaveBeenCalledWith("feedback_entries");
		expect(db.insert).toHaveBeenCalledWith({
			project_id: projectId,
			source: "client",
			body: "Demo check the heading",
		});
		expect(db.select).toHaveBeenCalledWith(feedbackColumns);
		expect(logButton(wrapper).attributes("disabled")).toBeDefined();

		resolve({
			data: entry("fb-new", {
				day: "2026-10-29",
				source: "client",
				body: "Demo check the heading",
			}),
			error: null,
		});
		await flushPromises();

		expect(logButton(wrapper).attributes("disabled")).toBeUndefined();
		const top = articles(wrapper)[0];
		expect(top.find(".feedback-text").text()).toBe("Demo check the heading");
		expect(top.find(".feedback-meta .chip").classes()).toContain("chip-duck");
		expect(top.find(".feedback-status .chip").text()).toBe("Open");
		expect(top.find(".feedback-date").text()).toBe("29 Oct 2026");
		expect(top.find(".feedback-version").exists()).toBe(false);
		expect(top.find(".feedback-person").exists()).toBe(false);
		expect(top.find(".feedback-tag").exists()).toBe(false);
		expect(pills(wrapper).map(([label]) => label)).toEqual([
			"All 3",
			"Open 2",
			"Applied 1",
		]);
		expect(wrapper.emitted("update:entries")?.at(-1)?.[0]).toHaveLength(3);
		expect((input(wrapper).element as HTMLInputElement).value).toBe("");
		expect(document.activeElement).toBe(input(wrapper).element);
		expect((select(wrapper).element as HTMLSelectElement).value).toBe("client");
		expect(alert(wrapper).exists()).toBe(false);
	});

	it.each(["", "   "])(
		"asks for the feedback when the text is %j",
		async (text) => {
			const wrapper = mountLog();
			await input(wrapper).setValue(text);

			await wrapper.find("form").trigger("submit");

			const message = wrapper.find(".feedback-error");
			expect(message.text()).toBe("Enter the feedback");
			expect(input(wrapper).attributes("aria-invalid")).toBe("true");
			expect(input(wrapper).attributes("aria-describedby")).toBe(
				message.attributes("id"),
			);
			expect(document.activeElement).toBe(input(wrapper).element);
			expect(db.from).not.toHaveBeenCalled();
		},
	);

	it("clears the message after a valid log", async () => {
		const wrapper = mountLog();
		await wrapper.find("form").trigger("submit");
		db.single.mockResolvedValueOnce({
			data: entry("fb-new", { day: "2026-10-29" }),
			error: null,
		});

		await input(wrapper).setValue("Demo valid");
		await wrapper.find("form").trigger("submit");
		await flushPromises();

		expect(wrapper.find(".feedback-error").exists()).toBe(false);
		expect(input(wrapper).attributes("aria-invalid")).toBeUndefined();
		expect(input(wrapper).attributes("aria-describedby")).toBeUndefined();
	});

	it("marks an open entry as applied and keeps focus on its button", async () => {
		const wrapper = mountLog();
		const button = statusButton(wrapper);
		expect(button.attributes("aria-describedby")).toBe(
			articles(wrapper)[0].find(".feedback-text").attributes("id"),
		);
		(button.element as HTMLButtonElement).focus();
		const resolve = pending();

		await button.trigger("click");

		expect(db.update).toHaveBeenCalledWith({ status: "applied" });
		expect(db.eq).toHaveBeenCalledWith("id", "fb-open");
		expect(db.select).toHaveBeenCalledWith(feedbackColumns);
		expect(button.attributes("disabled")).toBeDefined();

		resolve({
			data: { ...demoEntries()[1], status: "applied" },
			error: null,
		});
		await flushPromises();

		const article = articles(wrapper)[0];
		expect(article.find(".feedback-status .chip").text()).toBe("Applied");
		expect(article.find("button").text()).toBe("Mark as open");
		expect(article.find("button").attributes("disabled")).toBeUndefined();
		expect(pills(wrapper).map(([label]) => label)).toEqual([
			"All 2",
			"Open 0",
			"Applied 2",
		]);
		expect(document.activeElement).toBe(article.find("button").element);
	});

	it("marks an applied entry as open", async () => {
		const wrapper = mountLog();
		db.single.mockResolvedValueOnce({
			data: { ...demoEntries()[0], status: "open" },
			error: null,
		});

		await statusButton(wrapper, 1).trigger("click");
		await flushPromises();

		expect(db.update).toHaveBeenCalledWith({ status: "open" });
		expect(db.eq).toHaveBeenCalledWith("id", "fb-applied");
		expect(pills(wrapper).map(([label]) => label)).toEqual([
			"All 2",
			"Open 2",
			"Applied 0",
		]);
	});

	it("moves focus to the heading when the entry leaves the chosen filter", async () => {
		const wrapper = mountLog();
		await pill(wrapper, "Open").trigger("click");
		db.single.mockResolvedValueOnce({
			data: { ...demoEntries()[1], status: "applied" },
			error: null,
		});

		await statusButton(wrapper).trigger("click");
		await flushPromises();

		expect(articles(wrapper)).toHaveLength(0);
		expect(wrapper.text()).toContain("Nothing here. Try another filter.");
		expect(document.activeElement).toBe(wrapper.find("h2").element);
	});

	it("keeps the entries and the text when the insert fails, until a later save works", async () => {
		const wrapper = mountLog();
		await input(wrapper).setValue("Demo check the heading");
		(logButton(wrapper).element as HTMLButtonElement).focus();
		db.single.mockResolvedValueOnce({
			data: null,
			error: { message: "failed" },
		});

		await wrapper.find("form").trigger("submit");
		await flushPromises();

		expect(alert(wrapper).text()).toBe(failedText);
		expect(articles(wrapper)).toHaveLength(2);
		expect(pills(wrapper).map(([label]) => label)).toEqual([
			"All 2",
			"Open 1",
			"Applied 1",
		]);
		expect((input(wrapper).element as HTMLInputElement).value).toBe(
			"Demo check the heading",
		);
		expect(wrapper.emitted("update:entries")).toBeUndefined();
		expect(document.activeElement).toBe(logButton(wrapper).element);

		db.single.mockResolvedValueOnce({
			data: entry("fb-new", { day: "2026-10-29" }),
			error: null,
		});
		await wrapper.find("form").trigger("submit");
		await flushPromises();

		expect(alert(wrapper).exists()).toBe(false);
		expect(articles(wrapper)).toHaveLength(3);
	});

	it("keeps the entry when the update fails, with focus back on its button", async () => {
		const wrapper = mountLog();
		const button = statusButton(wrapper);
		(button.element as HTMLButtonElement).focus();
		db.single.mockResolvedValueOnce({
			data: null,
			error: { message: "failed" },
		});

		await button.trigger("click");
		await flushPromises();

		expect(alert(wrapper).text()).toBe(failedText);
		expect(articles(wrapper)[0].find(".feedback-status .chip").text()).toBe(
			"Open",
		);
		expect(pills(wrapper)[1][0]).toBe("Open 1");
		expect(wrapper.emitted("update:entries")).toBeUndefined();
		expect(document.activeElement).toBe(button.element);

		db.single.mockResolvedValueOnce({
			data: { ...demoEntries()[1], status: "applied" },
			error: null,
		});
		await button.trigger("click");
		await flushPromises();

		expect(alert(wrapper).exists()).toBe(false);
	});

	it("shows the empty log with zero counts", () => {
		const wrapper = mountLog([]);

		expect(pills(wrapper).map(([label]) => label)).toEqual([
			"All 0",
			"Open 0",
			"Applied 0",
		]);
		expect(wrapper.find(".feedback-empty-title").text()).toBe(
			"No feedback yet",
		);
		expect(wrapper.find(".feedback-empty").text()).toContain(
			"Log comments from a draft here as they come in.",
		);
		expect(wrapper.text()).not.toContain("Nothing here");
		expect(articles(wrapper)).toHaveLength(0);
	});

	it("says when a filter matches nothing", async () => {
		const wrapper = mountLog([entry("fb-only", { day: "2026-10-28" })]);

		await pill(wrapper, "Applied").trigger("click");

		expect(wrapper.find(".feedback-none").text()).toBe(
			"Nothing here. Try another filter.",
		);
		expect(wrapper.text()).not.toContain("No feedback yet");
	});
});
