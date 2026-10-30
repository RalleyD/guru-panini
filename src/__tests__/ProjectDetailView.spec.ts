import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import router from "../router";
import ProjectDetailView from "../views/ProjectDetailView.vue";

const db = vi.hoisted(() => ({
	getSession: vi.fn(),
	from: vi.fn(),
	maybeSingle: vi.fn(),
	settings: vi.fn(),
	upsert: vi.fn(),
	update: vi.fn(),
	insert: vi.fn(),
	delete: vi.fn(),
	single: vi.fn(),
	translators: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({
	supabase: { auth: { getSession: db.getSession }, from: db.from },
}));

const projectId = "de000000-0000-4000-8000-0000000000a1";

type Result = { data: unknown; error: unknown };

function step(
	id: string,
	fields: {
		milestone?: string;
		title?: string;
		due_date?: string;
		completed?: boolean;
		created_at?: string;
	},
) {
	return {
		id,
		milestone: fields.milestone ?? null,
		title: fields.title ?? null,
		due_date: fields.due_date ?? null,
		completed_at: fields.completed ? "2026-10-20T09:00:00Z" : null,
		created_at: fields.created_at ?? "2026-10-01T09:00:00Z",
	};
}

function allocation(
	id: string,
	name: string,
	role: "translator" | "reviewer",
	startDate: string,
	isProposed = false,
	endDate = "2026-11-04",
) {
	return {
		id,
		role,
		is_proposed: isProposed,
		start_date: startDate,
		end_date: endDate,
		translator: { name },
	};
}

function feedback(id: string, status: "open" | "applied", createdAt: string) {
	return {
		id,
		created_at: createdAt,
		version: "Draft 1",
		source: "reviewer",
		person: "Demo Translator Two",
		tag: "Terminology",
		body: `Demo feedback ${id}`,
		status,
	};
}

function project(overrides = {}) {
	return {
		id: projectId,
		title: "Demo lease & sale",
		archived_at: null as string | null,
		source_language: "nl",
		target_language: "en",
		document_type: "legal",
		word_count: 12400,
		due_date: "2026-11-04",
		notes: "Keep metric units.\nNo imperial.",
		client: {
			id: "client-a",
			name: "Demo Legal Client",
			contact_name: "Demo Contact One",
			contact_email: "contact-one@example.com",
			has_glossary: true,
			archived_at: null,
		},
		allocations: [
			allocation("al-3", "Demo Reviewer Late", "reviewer", "2026-10-30"),
			allocation("al-2", "Demo Translator One", "reviewer", "2026-10-25", true),
			allocation("al-1", "Demo Translator Two", "translator", "2026-10-20"),
		],
		project_steps: [
			step("st-draft", { milestone: "draft", completed: true }),
			step("st-later", {
				title: "Demo later step",
				due_date: "2026-11-02",
				created_at: "2026-10-02T09:00:00Z",
			}),
			step("st-undated", {
				title: "Demo undated step",
				completed: true,
				created_at: "2026-10-01T09:00:00Z",
			}),
			step("st-first", {
				title: "Demo first step",
				due_date: "2026-11-01",
				created_at: "2026-10-03T09:00:00Z",
			}),
			step("st-same-day", {
				title: "Demo same-day step",
				due_date: "2026-11-01",
				created_at: "2026-10-04T09:00:00Z",
			}),
		],
		feedback_entries: [
			feedback("fb-open", "open", "2026-10-28T09:00:00Z"),
			feedback("fb-applied", "applied", "2026-10-27T09:00:00Z"),
		],
		...overrides,
	};
}

// One chain per table: projects is select().eq().maybeSingle(), or
// update().eq().select().single() to archive; project_steps is
// upsert().select().single() or update().eq().select().single(); settings is
// select().maybeSingle(), resolved by db.settings; allocations is
// insert().select().single(), update().eq().select().single() or
// delete().eq().select().single(); translators is select().is().order(),
// resolved by db.translators; feedback_entries is insert().select().single() or
// update().eq().select().single().
const chains = {
	projects: {} as Record<string, ReturnType<typeof vi.fn>>,
	project_steps: {} as Record<string, ReturnType<typeof vi.fn>>,
	settings: {} as Record<string, ReturnType<typeof vi.fn>>,
	allocations: {} as Record<string, ReturnType<typeof vi.fn>>,
	translators: {} as Record<string, ReturnType<typeof vi.fn>>,
	feedback_entries: {} as Record<string, ReturnType<typeof vi.fn>>,
};

function mockTables() {
	db.from.mockReset().mockImplementation((name: keyof typeof chains) => {
		const chain: Record<string, ReturnType<typeof vi.fn>> = {
			select: vi.fn(() => chain),
			eq: vi.fn(() => chain),
			is: vi.fn(() => chain),
			order: db.translators,
			maybeSingle: name === "settings" ? db.settings : db.maybeSingle,
			upsert: db.upsert.mockImplementation(() => chain),
			update: db.update.mockImplementation(() => chain),
			insert: db.insert.mockImplementation(() => chain),
			delete: db.delete.mockImplementation(() => chain),
			single: db.single,
		};
		chains[name] = chain;
		return chain;
	});
}

function loads(result: Result) {
	db.maybeSingle.mockResolvedValue(result);
}

function tablesLoaded() {
	return db.from.mock.calls.map(([name]) => name);
}

async function mountProject(id = projectId) {
	await router.push(`/projects/${id}`);
	const wrapper = mount(ProjectDetailView, {
		attachTo: document.body,
		global: { plugins: [router] },
	});
	await flushPromises();
	return wrapper;
}

type Wrapper = Awaited<ReturnType<typeof mountProject>>;

function stageChip(wrapper: Wrapper) {
	return wrapper.find(".project-chips .chip");
}

function stepRows(wrapper: Wrapper) {
	return wrapper.findAll(".project-now-column > .project-step");
}

function waitingRows(wrapper: Wrapper) {
	return wrapper.findAll(".project-waiting .project-step");
}

function waitingBox(wrapper: Wrapper, label: string) {
	const row = waitingRows(wrapper).find((r) =>
		r.find(".project-step-label").text().startsWith(label),
	);
	return row?.find("input") as ReturnType<Wrapper["find"]>;
}

function checkbox(wrapper: Wrapper, label: string) {
	const row = stepRows(wrapper).find((r) =>
		r.find(".project-step-label").text().startsWith(label),
	);
	return row?.find("input") as ReturnType<Wrapper["find"]>;
}

function stages(wrapper: Wrapper) {
	return wrapper.findAll(".project-stages li").map((li) => ({
		text: li.text(),
		current: li.attributes("aria-current"),
		tick: li.find("svg").exists(),
	}));
}

function savedStep(milestone: string | null, completed: boolean) {
	return {
		data: {
			...step(`st-${milestone}`, { milestone: milestone ?? undefined }),
			completed_at: completed ? "2026-10-28T10:00:00Z" : null,
		},
		error: null,
	};
}

describe("ProjectDetailView", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
		// jsdom does not implement scrolling, which the router's scrollBehavior calls.
		vi.spyOn(window, "scrollTo").mockImplementation(() => {});
		db.getSession.mockResolvedValue({
			data: { session: { access_token: "token" } },
			error: null,
		});
		db.maybeSingle.mockReset();
		db.settings.mockReset().mockResolvedValue({
			data: { email_provider: "default_app", sign_off: "Kind regards," },
			error: null,
		});
		db.upsert.mockReset();
		db.update.mockReset();
		db.insert.mockReset();
		db.delete.mockReset();
		db.single.mockReset();
		db.translators.mockReset().mockResolvedValue({
			data: [
				{ id: "tr-1", name: "Demo Translator One" },
				{ id: "tr-3", name: "Demo Translator Three" },
			],
			error: null,
		});
		mockTables();
		loads({ data: project(), error: null });
	});

	it("loads the project with its client, allocations, steps and feedback in one query", async () => {
		await mountProject();

		expect(tablesLoaded()).toEqual(["projects", "settings"]);
		const columns = chains.projects.select.mock.calls[0][0];
		expect(columns).toMatch(/^id, title, archived_at, /);
		for (const part of [
			"client:clients (",
			"allocations (id, role, is_proposed, start_date, end_date, translator:translators (name))",
			"project_steps (",
			"feedback_entries (id, created_at, version, source, person, tag, body, status)",
		]) {
			expect(columns).toContain(part);
		}
		expect(chains.projects.eq).toHaveBeenCalledWith("id", projectId);
		expect(db.maybeSingle).toHaveBeenCalledTimes(1);
	});

	it("shows the breadcrumb with the client linked, or plain when the client is archived", async () => {
		const wrapper = await mountProject();
		const crumbs = wrapper.find('nav[aria-label="Breadcrumb"]');

		expect(crumbs.text()).toBe("Projects/Demo Legal Client/Demo lease & sale");
		expect(
			crumbs.findAll("a").map((a) => [a.text(), a.attributes("href")]),
		).toEqual([
			["Projects", "/projects"],
			["Demo Legal Client", "/clients?client=client-a#client"],
		]);

		loads({
			data: project({
				client: { ...project().client, archived_at: "2026-10-01T00:00:00Z" },
			}),
			error: null,
		});
		const archived = await mountProject();
		const links = archived.find('nav[aria-label="Breadcrumb"]').findAll("a");
		expect(links.map((a) => a.text())).toEqual(["Projects"]);
		expect(archived.find('nav[aria-label="Breadcrumb"]').text()).toContain(
			"Demo Legal Client",
		);
	});

	it("shows the title, the stage, pair and document type chips and the words line", async () => {
		const wrapper = await mountProject();

		expect(wrapper.find("h1").text()).toBe("Demo lease & sale");
		const chips = wrapper.findAll(".project-chips .chip");
		expect(chips.map((chip) => chip.text())).toEqual([
			"In review",
			"NL → EN",
			"Legal",
		]);
		expect(chips[0].classes()).toContain("chip-duck");
		expect(chips[1].classes()).toEqual(["chip"]);
		expect(chips[2].classes()).toContain("chip-lavender");
		expect(wrapper.find(".project-words").text()).toBe(
			"12,400 words · Due 4 Nov 2026",
		);

		loads({
			data: project({ word_count: null, document_type: "technical" }),
			error: null,
		});
		const noWords = await mountProject();
		expect(noWords.find(".project-words").text()).toBe("Due 4 Nov 2026");
		expect(noWords.findAll(".project-chips .chip")[2].classes()).toContain(
			"chip-duck",
		);
	});

	function messageClient(wrapper: Wrapper) {
		return wrapper.findAll("a").find((a) => a.text() === "Message client");
	}

	it("links Message client to the contact with the title as subject and the sign-off as body", async () => {
		const wrapper = await mountProject();
		const message = messageClient(wrapper);

		expect(chains.settings.select).toHaveBeenCalledWith(
			"email_provider, sign_off, owner_name, agency_name",
		);
		expect(message?.classes()).toContain("btn");
		expect(message?.attributes("href")).toBe(
			"mailto:contact-one@example.com?subject=Demo%20lease%20%26%20sale&body=Kind%20regards%2C",
		);
		expect(message?.attributes("target")).toBeUndefined();
		expect(message?.attributes("rel")).toBeUndefined();
	});

	it("opens Message client in Outlook on the web in a new tab when that is the provider", async () => {
		db.settings.mockResolvedValue({
			data: { email_provider: "outlook", sign_off: "Kind regards," },
			error: null,
		});
		const wrapper = await mountProject();
		const message = messageClient(wrapper);

		expect(message?.attributes("href")).toBe(
			"https://outlook.office.com/mail/deeplink/compose?to=contact-one%40example.com&subject=Demo%20lease%20%26%20sale&body=Kind%20regards%2C",
		);
		expect(message?.attributes("target")).toBe("_blank");
		expect(message?.attributes("rel")).toBe("noopener noreferrer");
	});

	it.each([
		["the owner has no settings row", { data: null, error: null }],
		["the settings fail to load", { data: null, error: { message: "down" } }],
	])("uses the default provider and sign-off when %s", async (_, result) => {
		db.settings.mockResolvedValue(result);
		const wrapper = await mountProject();

		expect(wrapper.find("h1").text()).toBe("Demo lease & sale");
		expect(messageClient(wrapper)?.attributes("href")).toBe(
			"mailto:contact-one@example.com?subject=Demo%20lease%20%26%20sale&body=Kind%20regards%2C",
		);
	});

	it("uses the saved owner and agency names in the default sign-off", async () => {
		db.settings.mockResolvedValue({
			data: {
				email_provider: null,
				sign_off: null,
				owner_name: "Demo Owner",
				agency_name: "Demo Agency",
			},
			error: null,
		});
		const wrapper = await mountProject();

		expect(messageClient(wrapper)?.attributes("href")).toBe(
			`mailto:contact-one@example.com?subject=Demo%20lease%20%26%20sale&body=${encodeURIComponent("Kind regards,\nDemo Owner\nDemo Agency")}`,
		);
	});

	describe("when the email app does not open", () => {
		const emailAppText =
			"Some devices block email links. Use Copy text, then paste it into your email.";

		beforeEach(() => {
			document.addEventListener("click", stopNavigation);
		});

		afterEach(() => {
			document.removeEventListener("click", stopNavigation);
			vi.unstubAllGlobals();
			vi.useRealTimers();
		});

		// The mailto: link would navigate jsdom; the page's own click handler still runs.
		function stopNavigation(event: Event) {
			event.preventDefault();
		}

		// Mounts with real timers, so the loads settle, then fakes the email app wait.
		async function mountAndClick() {
			const wrapper = await mountProject();
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			await messageClient(wrapper)?.trigger("click");
			return wrapper;
		}

		function emailBlock(wrapper: Wrapper) {
			return wrapper.find(".project-email-error");
		}

		function copyButton(wrapper: Wrapper) {
			return emailBlock(wrapper).find("button");
		}

		it("shows the block under the header after the wait, with a primary Copy text", async () => {
			const wrapper = await mountAndClick();
			await vi.advanceTimersByTimeAsync(1999);
			expect(emailBlock(wrapper).exists()).toBe(false);
			await vi.advanceTimersByTimeAsync(1);

			const block = emailBlock(wrapper);
			expect(block.attributes("role")).toBe("alert");
			expect(block.find("strong").text()).toBe("Your email app did not open");
			expect(block.text()).toContain(emailAppText);
			expect(copyButton(wrapper).text()).toBe("Copy text");
			expect(copyButton(wrapper).classes()).toEqual(["btn", "btn-primary"]);
			expect(copyButton(wrapper).attributes("type")).toBe("button");
			expect(block.element.previousElementSibling?.tagName).toBe("HEADER");
		});

		it("copies the address, subject and sign-off, then reads Copied", async () => {
			const writeText = vi.fn().mockResolvedValue(undefined);
			vi.stubGlobal("navigator", { clipboard: { writeText } });
			const wrapper = await mountAndClick();
			await vi.advanceTimersByTimeAsync(2000);

			await copyButton(wrapper).trigger("click");
			await vi.advanceTimersByTimeAsync(0);

			expect(writeText).toHaveBeenCalledWith(
				"To: contact-one@example.com\nSubject: Demo lease & sale\n\nKind regards,",
			);
			expect(copyButton(wrapper).text()).toBe("Copied");
		});

		it("leaves out the sign-off when it is empty", async () => {
			db.settings.mockResolvedValue({
				data: { email_provider: "default_app", sign_off: "" },
				error: null,
			});
			const writeText = vi.fn().mockResolvedValue(undefined);
			vi.stubGlobal("navigator", { clipboard: { writeText } });
			const wrapper = await mountAndClick();
			await vi.advanceTimersByTimeAsync(2000);

			await copyButton(wrapper).trigger("click");
			await vi.advanceTimersByTimeAsync(0);

			expect(writeText).toHaveBeenCalledWith(
				"To: contact-one@example.com\nSubject: Demo lease & sale",
			);
		});

		it("shows the copy alert in the block when the clipboard rejects", async () => {
			vi.stubGlobal("navigator", {
				clipboard: {
					writeText: vi.fn().mockRejectedValue(new Error("denied")),
				},
			});
			const wrapper = await mountAndClick();
			await vi.advanceTimersByTimeAsync(2000);

			await copyButton(wrapper).trigger("click");
			await vi.advanceTimersByTimeAsync(0);

			expect(emailBlock(wrapper).text()).toContain(
				"The text could not be copied. Nothing was lost. Try again.",
			);
			expect(copyButton(wrapper).text()).toBe("Copy text");
		});

		it("hides the block when a later click opens the email app", async () => {
			const wrapper = await mountAndClick();
			await vi.advanceTimersByTimeAsync(2000);
			expect(emailBlock(wrapper).exists()).toBe(true);

			await messageClient(wrapper)?.trigger("click");
			window.dispatchEvent(new Event("blur"));
			await vi.advanceTimersByTimeAsync(0);

			expect(emailBlock(wrapper).exists()).toBe(false);
		});

		it("shows nothing when the window loses focus within the wait", async () => {
			const wrapper = await mountAndClick();
			window.dispatchEvent(new Event("blur"));
			await vi.advanceTimersByTimeAsync(2000);

			expect(emailBlock(wrapper).exists()).toBe(false);
		});

		it("shows nothing for Outlook after the wait", async () => {
			db.settings.mockResolvedValue({
				data: { email_provider: "outlook", sign_off: "Kind regards," },
				error: null,
			});
			const wrapper = await mountAndClick();
			await vi.advanceTimersByTimeAsync(2000);

			expect(emailBlock(wrapper).exists()).toBe(false);
			expect(wrapper.find('[role="alert"]').exists()).toBe(false);
		});
	});

	it("draws the tracker with done and current stages and nothing to click", async () => {
		const wrapper = await mountProject();
		const tracker = wrapper.find('ol[aria-label="Project stages"]');

		expect(wrapper.find("section#now").attributes("aria-label")).toBe(
			"Where this project is",
		);
		expect(stages(wrapper)).toEqual([
			{ text: "Intake, done", current: undefined, tick: true },
			{ text: "Allocated, done", current: undefined, tick: true },
			{ text: "Draft, done", current: undefined, tick: true },
			{ text: "Review, current stage", current: "step", tick: false },
			{ text: "Client feedback", current: undefined, tick: false },
			{ text: "Delivery", current: undefined, tick: false },
		]);
		expect(tracker.find(".project-stage-current .sr-only").text()).toBe(
			", current stage",
		);
		expect(tracker.findAll("button, a, input, [onclick]")).toHaveLength(0);
	});

	it("lists the milestones, then free-form steps by due date (undated last) then creation", async () => {
		const wrapper = await mountProject();

		expect(
			stepRows(wrapper).map((row) => ({
				label: row.find(".project-step-label").text(),
				date: row.find(".project-step-date").exists()
					? row.find(".project-step-date").text()
					: null,
				checked: (row.find("input").element as HTMLInputElement).checked,
			})),
		).toEqual([
			{ label: "Draft finished", date: null, checked: true },
			{ label: "Review finished", date: null, checked: false },
			{ label: "Client feedback dealt with", date: null, checked: false },
			{ label: "Delivered", date: null, checked: false },
			{ label: "Demo first step", date: "By 1 Nov 2026", checked: false },
			{ label: "Demo same-day step", date: "By 1 Nov 2026", checked: false },
			{ label: "Demo later step", date: "By 2 Nov 2026", checked: false },
			{ label: "Demo undated step", date: null, checked: true },
		]);
		expect(stepRows(wrapper)[0].element.tagName).toBe("LABEL");
		expect(wrapper.find("h2.h3").text()).toBe("Next steps");
	});

	it("upserts a ticked milestone, disables it while saving and updates the stage chip", async () => {
		let finish: (value: Result) => void = () => {};
		db.single.mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		const wrapper = await mountProject();
		const review = checkbox(wrapper, "Review finished");

		await review.setValue(true);

		expect(db.from).toHaveBeenLastCalledWith("project_steps");
		expect(db.upsert).toHaveBeenCalledWith(
			{
				project_id: projectId,
				milestone: "review",
				completed_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
			},
			{ onConflict: "project_id,milestone" },
		);
		expect(review.attributes("disabled")).toBeDefined();

		finish(savedStep("review", true));
		await flushPromises();

		expect(review.attributes("disabled")).toBeUndefined();
		expect(document.activeElement).toBe(review.element);
		expect((review.element as HTMLInputElement).checked).toBe(true);
		expect(stageChip(wrapper).text()).toBe("With client");
		expect(stageChip(wrapper).classes()).toContain("chip-blue");
		expect(stages(wrapper)[3]).toEqual({
			text: "Review, done",
			current: undefined,
			tick: true,
		});
		expect(stages(wrapper)[4].current).toBe("step");
	});

	it("sends completed_at null when a milestone is un-ticked", async () => {
		db.single.mockResolvedValue(savedStep("draft", false));
		const wrapper = await mountProject();

		await checkbox(wrapper, "Draft finished").setValue(false);
		await flushPromises();

		expect(db.upsert).toHaveBeenCalledWith(
			{ project_id: projectId, milestone: "draft", completed_at: null },
			{ onConflict: "project_id,milestone" },
		);
		expect(stageChip(wrapper).text()).toBe("In translation");
		expect(stages(wrapper)[2].current).toBe("step");
	});

	it("updates a free-form step by id", async () => {
		db.single.mockResolvedValue({
			data: {
				...step("st-first", {
					title: "Demo first step",
					due_date: "2026-11-01",
					created_at: "2026-10-03T09:00:00Z",
				}),
				completed_at: "2026-10-28T10:00:00Z",
			},
			error: null,
		});
		const wrapper = await mountProject();

		await checkbox(wrapper, "Demo first step").setValue(true);
		await flushPromises();

		expect(db.upsert).not.toHaveBeenCalled();
		expect(db.update).toHaveBeenCalledWith({
			completed_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
		});
		expect(chains.project_steps.eq).toHaveBeenCalledWith("id", "st-first");
		expect(
			(checkbox(wrapper, "Demo first step").element as HTMLInputElement)
				.checked,
		).toBe(true);
		expect(stageChip(wrapper).text()).toBe("In review");
	});

	it("restores the checkbox and shows the alert when a save fails, until the next success", async () => {
		db.single.mockResolvedValue({ data: null, error: { message: "down" } });
		const wrapper = await mountProject();
		const review = checkbox(wrapper, "Review finished");

		await review.setValue(true);
		await flushPromises();

		expect((review.element as HTMLInputElement).checked).toBe(false);
		expect(review.attributes("disabled")).toBeUndefined();
		expect(document.activeElement).toBe(review.element);
		expect(wrapper.find('#now [role="alert"]').text()).toBe(
			"Your changes were not saved. Nothing was lost. Try again.",
		);
		expect(stageChip(wrapper).text()).toBe("In review");

		db.single.mockResolvedValue(savedStep("review", true));
		await review.setValue(true);
		await flushPromises();

		expect(wrapper.find('[role="alert"]').exists()).toBe(false);
		expect(stageChip(wrapper).text()).toBe("With client");
	});

	describe("waiting on the client", () => {
		function waiting(quote: string | null, question: string | null) {
			return { quote_sent_at: quote, question_sent_at: question };
		}

		function rows(wrapper: Wrapper) {
			return waitingRows(wrapper).map((row) => ({
				label: row.find(".project-step-label").text(),
				date: row.find(".project-step-date").exists()
					? row.find(".project-step-date").text()
					: null,
				checked: (row.find("input").element as HTMLInputElement).checked,
			}));
		}

		beforeEach(() => {
			loads({
				data: project(waiting(null, "2026-10-23T09:00:00Z")),
				error: null,
			});
		});

		it("selects both columns and shows the group below the steps, with Since on a ticked box", async () => {
			const wrapper = await mountProject();
			const group = wrapper.find("fieldset.project-waiting");

			expect(chains.projects.select.mock.calls[0][0]).toContain(
				"notes, quote_sent_at, question_sent_at, client:clients (",
			);
			expect(group.find("legend").text()).toBe("Waiting on the client");
			expect(
				group.element.parentElement?.querySelector("h2")?.textContent,
			).toBe("Next steps");
			expect(group.element.previousElementSibling?.classList).toContain(
				"project-step",
			);
			expect(rows(wrapper)).toEqual([
				{ label: "Quote sent, not yet accepted", date: null, checked: false },
				{
					label: "Question sent, not yet answered",
					date: "Since 23 Oct 2026",
					checked: true,
				},
			]);
			expect(waitingRows(wrapper)[0].element.tagName).toBe("LABEL");
		});

		it("saves a ticked box as now, disabled while saving, and shows Since", async () => {
			let finish: (value: Result) => void = () => {};
			db.single.mockReturnValue(
				new Promise((resolve) => {
					finish = resolve;
				}),
			);
			const wrapper = await mountProject();
			const quote = waitingBox(wrapper, "Quote sent");

			await quote.setValue(true);

			expect(db.from).toHaveBeenLastCalledWith("projects");
			expect(db.update).toHaveBeenCalledWith({
				quote_sent_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
			});
			expect(chains.projects.eq).toHaveBeenCalledWith("id", projectId);
			expect(chains.projects.select).toHaveBeenCalledWith(
				"quote_sent_at, question_sent_at",
			);
			expect(quote.attributes("disabled")).toBeDefined();

			finish({
				data: waiting("2026-10-30T10:00:00Z", "2026-10-23T09:00:00Z"),
				error: null,
			});
			await flushPromises();

			expect(quote.attributes("disabled")).toBeUndefined();
			expect(document.activeElement).toBe(quote.element);
			expect(rows(wrapper)[0]).toEqual({
				label: "Quote sent, not yet accepted",
				date: "Since 30 Oct 2026",
				checked: true,
			});
		});

		it("saves null when a box is unticked and drops its Since line", async () => {
			db.single.mockResolvedValue({ data: waiting(null, null), error: null });
			const wrapper = await mountProject();

			await waitingBox(wrapper, "Question sent").setValue(false);
			await flushPromises();

			expect(db.update).toHaveBeenCalledWith({ question_sent_at: null });
			expect(rows(wrapper)[1]).toEqual({
				label: "Question sent, not yet answered",
				date: null,
				checked: false,
			});
		});

		it("puts the box back and shows the save alert when a save fails", async () => {
			db.single.mockResolvedValue({ data: null, error: { message: "down" } });
			const wrapper = await mountProject();
			const question = waitingBox(wrapper, "Question sent");

			await question.setValue(false);
			await flushPromises();

			expect((question.element as HTMLInputElement).checked).toBe(true);
			expect(question.attributes("disabled")).toBeUndefined();
			expect(document.activeElement).toBe(question.element);
			expect(rows(wrapper)[1].date).toBe("Since 23 Oct 2026");
			const alert = wrapper.find('#now [role="alert"]');
			expect(alert.text()).toBe(
				"Your changes were not saved. Nothing was lost. Try again.",
			);
			expect(alert.element.previousElementSibling?.tagName).toBe("FIELDSET");
		});
	});

	it.each([
		[[], "Nothing needs attention."],
		[
			[
				feedback("fb-1", "open", "2026-10-28T09:00:00Z"),
				feedback("fb-2", "applied", "2026-10-27T09:00:00Z"),
			],
			"1 open feedback point",
		],
		[
			[
				feedback("fb-1", "open", "2026-10-28T09:00:00Z"),
				feedback("fb-2", "open", "2026-10-27T09:00:00Z"),
			],
			"2 open feedback points",
		],
	])("words Needs attention for %j", async (entries, text) => {
		loads({ data: project({ feedback_entries: entries }), error: null });
		const wrapper = await mountProject();
		const column = wrapper.findAll(".project-now-column")[1];
		const open = entries.some((entry) => entry.status === "open");

		expect(column.find("h2").text()).toBe("Needs attention");
		expect(column.find(open ? ".project-attention span" : "p").text()).toBe(
			text,
		);
		expect(column.find(".project-attention").exists()).toBe(open);
		const link = column.find("a");
		expect(link.exists()).toBe(open);
		if (open) {
			expect(link.text()).toBe("See feedback");
			expect(link.attributes("href")).toMatch(/#feedback$/);
			expect(link.attributes("aria-current")).toBeUndefined();
		}
	});

	it("goes to the Feedback log from See feedback", async () => {
		const wrapper = await mountProject();
		vi.mocked(window.scrollTo).mockClear();

		await wrapper.find(".project-attention a").trigger("click");
		await flushPromises();

		expect(router.currentRoute.value.fullPath).toBe(
			`/projects/${projectId}#feedback`,
		);
		expect(window.scrollTo).toHaveBeenCalledTimes(1);
	});

	it("shows the Feedback log between the Now card and the three cards", async () => {
		const wrapper = await mountProject();
		const log = wrapper.find("section#feedback");

		expect(log.find("h2").text()).toBe("Feedback log");
		expect(log.element.previousElementSibling?.id).toBe("now");
		expect(log.element.nextElementSibling?.classList).toContain(
			"project-cards",
		);
		expect(
			log.findAll('[aria-label="Filter feedback"] button').map((b) => b.text()),
		).toEqual(["All 2", "Open 1", "Applied 1"]);
		expect(log.findAll("article .feedback-text").map((p) => p.text())).toEqual([
			"Demo feedback fb-open",
			"Demo feedback fb-applied",
		]);
	});

	it("updates Needs attention from the Feedback log without a reload", async () => {
		const wrapper = await mountProject();
		const attention = () =>
			wrapper.findAll(".project-now-column")[1].find(".project-attention");
		expect(attention().find("span").text()).toBe("1 open feedback point");

		db.single.mockResolvedValueOnce({
			data: feedback("fb-new", "open", "2026-10-29T09:00:00Z"),
			error: null,
		});
		await wrapper
			.find('input[aria-label="Feedback to log"]')
			.setValue("Demo check the heading");
		await wrapper.find("form.feedback-add").trigger("submit");
		await flushPromises();

		expect(chains.feedback_entries.insert).toHaveBeenCalledWith({
			project_id: projectId,
			source: "reviewer",
			body: "Demo check the heading",
		});
		expect(attention().find("span").text()).toBe("2 open feedback points");

		for (const id of ["fb-new", "fb-open"]) {
			db.single.mockResolvedValueOnce({
				data: feedback(id, "applied", "2026-10-29T09:00:00Z"),
				error: null,
			});
			const button = wrapper
				.findAll("article")
				.find((article) => article.text().includes(`Demo feedback ${id}`))
				?.find(".feedback-toggle");
			await button?.trigger("click");
			await flushPromises();
		}

		expect(chains.feedback_entries.update).toHaveBeenCalledWith({
			status: "applied",
		});
		expect(attention().exists()).toBe(false);
		expect(wrapper.findAll(".project-now-column")[1].find("p").text()).toBe(
			"Nothing needs attention.",
		);
		expect(db.maybeSingle).toHaveBeenCalledTimes(1);
	});

	it("lists translators before reviewers by start date, then the client contact", async () => {
		const wrapper = await mountProject();
		const team = wrapper.find("section#team");

		expect(team.attributes("aria-labelledby")).toBe(
			team.find("h2").attributes("id"),
		);
		expect(team.find("h2").text()).toBe("Who is on this");
		expect(
			team.findAll(".project-person").map((person) => ({
				initials: person.find(".project-avatar").text(),
				name: person.find(".project-person-name").text(),
				role: person.find(".project-person-role").text(),
			})),
		).toEqual([
			{
				initials: "DT",
				name: "Demo Translator Two",
				role: "Translator · 20 Oct to 4 Nov",
			},
			{
				initials: "DO",
				name: "Demo Translator One",
				role: "Reviewer, proposed · 25 Oct to 4 Nov",
			},
			{
				initials: "DL",
				name: "Demo Reviewer Late",
				role: "Reviewer · 30 Oct to 4 Nov",
			},
			{ initials: "DO", name: "Demo Contact One", role: "Client contact" },
		]);
		const avatars = team.findAll(".project-avatar");
		expect(avatars[0].classes()).toContain("project-avatar-translator");
		expect(avatars[1].classes()).toContain("project-avatar-reviewer");
		expect(avatars[3].classes()).toEqual(["project-avatar"]);
		expect(team.text()).not.toContain("No translator yet.");
	});

	it("says there is no translator yet when the project has no allocation", async () => {
		loads({ data: project({ allocations: [] }), error: null });
		const wrapper = await mountProject();
		const team = wrapper.find("section#team");

		expect(team.find("p").text()).toBe("No translator yet.");
		expect(
			team.findAll(".project-person-name").map((name) => name.text()),
		).toEqual(["Demo Contact One"]);
		expect(stageChip(wrapper).text()).toBe("Intake");
		expect(stages(wrapper)[1].current).toBe("step");
	});

	it("shows the details, with Words only when there is a word count", async () => {
		const wrapper = await mountProject();
		const details = () =>
			wrapper
				.find("section#details dl")
				.findAll("dt")
				.map((dt) => [dt.text(), dt.element.nextElementSibling?.textContent]);

		expect(details()).toEqual([
			["Client", "Demo Legal Client"],
			["Languages", "Dutch to English"],
			["Document type", "Legal"],
			["Words", "12,400"],
			["Glossary", "Supplied by client"],
			["Deadline", "4 Nov 2026"],
		]);

		loads({
			data: project({
				word_count: null,
				client: { ...project().client, has_glossary: false },
			}),
			error: null,
		});
		const other = await mountProject();
		expect(
			other
				.find("section#details dl")
				.findAll("dt")
				.map((dt) => [dt.text(), dt.element.nextElementSibling?.textContent]),
		).toEqual([
			["Client", "Demo Legal Client"],
			["Languages", "Dutch to English"],
			["Document type", "Legal"],
			["Glossary", "None yet"],
			["Deadline", "4 Nov 2026"],
		]);
	});

	it("shows the notes, or No notes yet.", async () => {
		const wrapper = await mountProject();
		expect(wrapper.find("section#notes h2").text()).toBe("Notes");
		expect(wrapper.find("section#notes p").element.textContent).toBe(
			"Keep metric units.\nNo imperial.",
		);

		loads({ data: project({ notes: null }), error: null });
		const empty = await mountProject();
		expect(empty.find("section#notes p").text()).toBe("No notes yet.");
	});

	it.each([
		["an id that is not a GUID", "not-a-uuid"],
		["a project that does not exist", projectId],
	])("shows Project not found for %s", async (_, id) => {
		loads({ data: null, error: null });
		const wrapper = await mountProject(id);

		expect(wrapper.find("h1").text()).toBe("Project not found");
		expect(wrapper.text()).toContain(
			"Check the link, or find the project on Projects.",
		);
		const back = wrapper
			.findAll("a")
			.find((a) => a.text() === "Back to projects");
		expect(back?.attributes("href")).toBe("/projects");
		expect(tablesLoaded()).toEqual(
			id === projectId ? ["projects", "settings"] : [],
		);
		expect(wrapper.find("#now").exists()).toBe(false);
	});

	it("renders nothing while the project loads", async () => {
		db.maybeSingle.mockReturnValue(new Promise(() => {}));
		const wrapper = await mountProject();

		expect(wrapper.text()).toBe("");
	});

	it("shows a load error with Try again, which loads again", async () => {
		db.maybeSingle.mockResolvedValueOnce({
			data: null,
			error: { message: "down" },
		});
		const wrapper = await mountProject();

		expect(wrapper.find('[role="alert"]').text()).toBe(
			"This project could not be loaded. Nothing was lost.",
		);
		expect(wrapper.text()).not.toContain("Project not found");

		const retry = wrapper
			.findAll("button")
			.find((button) => button.text() === "Try again");
		expect(retry?.classes()).toEqual(["btn", "btn-primary"]);
		await retry?.trigger("click");
		await flushPromises();

		expect(db.maybeSingle).toHaveBeenCalledTimes(2);
		expect(wrapper.find('[role="alert"]').exists()).toBe(false);
		expect(wrapper.find("h1").text()).toBe("Demo lease & sale");
	});

	it("has no cover-mode, assistant or delete UI", async () => {
		const wrapper = await mountProject();

		for (const text of [
			"Assistant",
			"Assisted draft",
			"Cover mode",
			"Ask the assistant",
			"Delete",
		]) {
			expect(wrapper.text()).not.toContain(text);
		}
		expect(
			[...document.querySelectorAll("section[id]")].map(
				(section) => section.id,
			),
		).toEqual(["now", "feedback", "team", "details", "notes", "archive"]);
	});

	describe("archive footer", () => {
		function footer(wrapper: Wrapper) {
			return wrapper.find("section#archive");
		}

		function button(wrapper: Wrapper, text: string) {
			return footer(wrapper)
				.findAll("button")
				.find((b) => b.text() === text) as ReturnType<Wrapper["find"]>;
		}

		async function confirmArchive(wrapper: Wrapper) {
			await button(wrapper, "Archive project").trigger("click");
			await button(wrapper, "Archive").trigger("click");
		}

		it("ends the page with the archive line and Archive project, not as a card", async () => {
			const wrapper = await mountProject();
			const section = footer(wrapper);

			expect(section.attributes("aria-label")).toBe("Archive this project");
			expect(section.classes()).not.toContain("card");
			expect(section.element.previousElementSibling?.className).toBe(
				"project-cards",
			);
			expect(section.find("p").text()).toBe(
				"Hide this project from the lists. You can bring it back from the Archived filter.",
			);
			expect(section.findAll("button").map((b) => b.text())).toEqual([
				"Archive project",
			]);
		});

		it("confirms with the title and focus on Cancel, and Cancel goes back", async () => {
			const wrapper = await mountProject();

			await button(wrapper, "Archive project").trigger("click");

			expect(footer(wrapper).find("p").text()).toBe(
				"Archive “Demo lease & sale”? Nothing is deleted.",
			);
			expect(
				footer(wrapper)
					.findAll("button")
					.map((b) => b.text()),
			).toEqual(["Cancel", "Archive"]);
			expect(document.activeElement).toBe(button(wrapper, "Cancel").element);

			await button(wrapper, "Cancel").trigger("click");

			expect(footer(wrapper).find("p").text()).toBe(
				"Hide this project from the lists. You can bring it back from the Archived filter.",
			);
			expect(document.activeElement).toBe(
				button(wrapper, "Archive project").element,
			);
			expect(db.update).not.toHaveBeenCalled();
		});

		it("archives the project row and shows the done line with focus on it", async () => {
			let finish: (value: Result) => void = () => {};
			db.single.mockReturnValue(
				new Promise((resolve) => {
					finish = resolve;
				}),
			);
			const wrapper = await mountProject();

			await confirmArchive(wrapper);

			expect(db.from).toHaveBeenLastCalledWith("projects");
			expect(db.update).toHaveBeenCalledWith({
				archived_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
			});
			expect(chains.projects.eq).toHaveBeenLastCalledWith("id", projectId);
			expect(chains.projects.select).toHaveBeenLastCalledWith("archived_at");
			for (const b of footer(wrapper).findAll("button")) {
				expect(b.attributes("disabled")).toBeDefined();
			}

			finish({ data: { archived_at: "2026-10-29T10:00:00Z" }, error: null });
			await flushPromises();

			const done = footer(wrapper).find("p");
			expect(done.text()).toBe(
				"Archived. Find it under the Archived filter on Projects.",
			);
			expect(done.attributes("tabindex")).toBe("-1");
			expect(document.activeElement).toBe(done.element);
			expect(footer(wrapper).find("button").exists()).toBe(false);
			expect(db.update).toHaveBeenCalledTimes(1);
		});

		it.each([
			["the update fails", { data: null, error: { message: "down" } }],
			["no row comes back", { data: null, error: null }],
		])("stays in confirm with an alert when %s", async (_, result) => {
			db.single.mockResolvedValue(result);
			const wrapper = await mountProject();

			await confirmArchive(wrapper);
			await flushPromises();

			expect(footer(wrapper).find("p").text()).toBe(
				"Archive “Demo lease & sale”? Nothing is deleted.",
			);
			expect(footer(wrapper).find('[role="alert"]').text()).toBe(
				"Your changes were not saved. Nothing was lost. Try again.",
			);
			expect(document.activeElement).toBe(button(wrapper, "Archive").element);
			expect(wrapper.text()).not.toContain("Archived. Find it");
		});

		it("shows the done line and no button for a project already archived", async () => {
			loads({
				data: project({ archived_at: "2026-10-01T00:00:00Z" }),
				error: null,
			});
			const wrapper = await mountProject();

			expect(footer(wrapper).text()).toBe(
				"Archived. Find it under the Archived filter on Projects.",
			);
			expect(footer(wrapper).find("button").exists()).toBe(false);
		});
	});

	describe("change allocation", () => {
		const failedText =
			"Your changes were not saved. Nothing was lost. Try again.";

		beforeEach(() => {
			vi.useFakeTimers({ toFake: ["Date"] });
			vi.setSystemTime(new Date(2026, 9, 29, 12));
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		function team(wrapper: Wrapper) {
			return wrapper.find("section#team");
		}

		function button(wrapper: Wrapper, text: string) {
			return team(wrapper)
				.findAll("button")
				.find((b) => b.text() === text) as ReturnType<Wrapper["find"]>;
		}

		function changeButton(wrapper: Wrapper) {
			return button(wrapper, "Change allocation");
		}

		async function openEditor(wrapper: Wrapper) {
			await changeButton(wrapper).trigger("click");
			await flushPromises();
		}

		function field(wrapper: Wrapper, id: string) {
			return team(wrapper).find(`#project-add-${id}`);
		}

		function value(wrapper: Wrapper, id: string) {
			return (field(wrapper, id).element as HTMLInputElement).value;
		}

		function roles(wrapper: Wrapper) {
			return team(wrapper)
				.findAll(".project-person-role")
				.map((role) => role.text());
		}

		function alertText(wrapper: Wrapper) {
			const alert = team(wrapper).find('[role="alert"]');
			return alert.exists() ? alert.text() : null;
		}

		function savedAllocation(
			fields: Partial<ReturnType<typeof allocation>> = {},
		): Result {
			return {
				data: {
					...allocation(
						"al-new",
						"Demo Translator Three",
						"translator",
						"2026-10-29",
					),
					...fields,
				},
				error: null,
			};
		}

		// No steps, so the chip and tracker follow the allocations alone.
		function loadsWith(allocations: ReturnType<typeof allocation>[]) {
			loads({
				data: project({ allocations, project_steps: [] }),
				error: null,
			});
		}

		it("shows Change allocation collapsed at the card's foot, but not on an archived project", async () => {
			const wrapper = await mountProject();
			const change = changeButton(wrapper);

			expect(change.attributes("aria-expanded")).toBe("false");
			expect(change.classes()).toEqual(["project-change"]);
			expect(
				team(wrapper).element.lastElementChild?.contains(change.element),
			).toBe(true);
			expect(team(wrapper).find("form").exists()).toBe(false);
			expect(team(wrapper).find("button.btn").exists()).toBe(false);
			expect(tablesLoaded()).not.toContain("translators");

			loads({
				data: project({ archived_at: "2026-10-01T00:00:00Z" }),
				error: null,
			});
			const archived = await mountProject();
			expect(archived.text()).not.toContain("Change allocation");
			expect(team(archived).find("button").exists()).toBe(false);
		});

		it("loads the active translators on the first open and shows the form with its defaults", async () => {
			const wrapper = await mountProject();

			await openEditor(wrapper);

			expect(changeButton(wrapper).attributes("aria-expanded")).toBe("true");
			expect(chains.translators.select).toHaveBeenCalledWith("id, name");
			expect(chains.translators.is).toHaveBeenCalledWith("archived_at", null);
			expect(db.translators).toHaveBeenCalledWith("name");
			const form = team(wrapper).find("form");
			expect(form.find("h3").text()).toBe("Add a person");
			expect(
				field(wrapper, "person")
					.findAll("option")
					.map((option) => option.text()),
			).toEqual([
				"Choose a person",
				"Demo Translator One",
				"Demo Translator Three",
			]);
			expect(value(wrapper, "person")).toBe("");
			expect(
				field(wrapper, "role")
					.findAll("option")
					.map((option) => option.text()),
			).toEqual(["Translator", "Reviewer"]);
			expect(value(wrapper, "role")).toBe("translator");
			expect(value(wrapper, "from")).toBe("2026-10-29");
			expect(value(wrapper, "to")).toBe("2026-11-04");
			expect(field(wrapper, "from").attributes("type")).toBe("date");
			const proposed = form.find('input[type="checkbox"]');
			expect((proposed.element as HTMLInputElement).checked).toBe(false);
			expect(proposed.element.closest("label")?.textContent?.trim()).toBe(
				"Proposed, not yet confirmed",
			);
			for (const label of form.findAll("label.field-label")) {
				expect(form.find(`#${label.attributes("for")}`).classes()).toContain(
					"field",
				);
			}
			expect(button(wrapper, "Add").classes()).toContain("btn");
			expect(button(wrapper, "Done").classes()).toContain("btn");

			await button(wrapper, "Done").trigger("click");
			await openEditor(wrapper);
			expect(db.translators).toHaveBeenCalledTimes(1);
		});

		it("starts From on the due date when the due date has passed", async () => {
			loads({ data: project({ due_date: "2026-10-20" }), error: null });
			const wrapper = await mountProject();

			await openEditor(wrapper);

			expect(value(wrapper, "from")).toBe("2026-10-20");
			expect(value(wrapper, "to")).toBe("2026-10-20");
		});

		it("shows Confirm on proposals only and Remove on every row, named with the person and role", async () => {
			const wrapper = await mountProject();

			await openEditor(wrapper);

			expect(
				team(wrapper)
					.findAll(".project-person")
					.map((person) =>
						person.findAll("button").map((b) => b.element.textContent?.trim()),
					),
			).toEqual([
				["Remove Demo Translator Two, Translator"],
				[
					"Confirm Demo Translator One, Reviewer",
					"Remove Demo Translator One, Reviewer",
				],
				["Remove Demo Reviewer Late, Reviewer"],
				[],
			]);
			expect(team(wrapper).find(".project-person .sr-only").text()).toBe(
				"Demo Translator Two, Translator",
			);
		});

		it("Done closes the editor and gives focus back to Change allocation", async () => {
			const wrapper = await mountProject();
			await openEditor(wrapper);

			await button(wrapper, "Done").trigger("click");
			await flushPromises();

			expect(team(wrapper).find("form").exists()).toBe(false);
			expect(button(wrapper, "Done")).toBeUndefined();
			expect(changeButton(wrapper).attributes("aria-expanded")).toBe("false");
			expect(document.activeElement).toBe(changeButton(wrapper).element);
		});

		it("adds a person, updating the list, chip and tracker, then resets the form and focuses Person", async () => {
			let finish: (value: Result) => void = () => {};
			db.single.mockReturnValue(
				new Promise((resolve) => {
					finish = resolve;
				}),
			);
			loadsWith([]);
			const wrapper = await mountProject();
			expect(stageChip(wrapper).text()).toBe("Intake");
			await openEditor(wrapper);

			await field(wrapper, "person").setValue("tr-3");
			await field(wrapper, "to").setValue("2026-11-02");
			await team(wrapper).find("form").trigger("submit");

			expect(db.from).toHaveBeenLastCalledWith("allocations");
			expect(db.insert).toHaveBeenCalledWith({
				translator_id: "tr-3",
				role: "translator",
				start_date: "2026-10-29",
				end_date: "2026-11-02",
				is_proposed: false,
				project_id: projectId,
			});
			expect(chains.allocations.select).toHaveBeenCalledWith(
				"id, role, is_proposed, start_date, end_date, translator:translators (name)",
			);
			expect(button(wrapper, "Add").attributes("disabled")).toBeDefined();

			finish(savedAllocation({ end_date: "2026-11-02" }));
			await flushPromises();

			expect(button(wrapper, "Add").attributes("disabled")).toBeUndefined();
			expect(roles(wrapper)).toEqual([
				"Translator · 29 Oct to 2 Nov",
				"Client contact",
			]);
			expect(team(wrapper).text()).toContain("Demo Translator Three");
			expect(team(wrapper).text()).not.toContain("No translator yet.");
			expect(stageChip(wrapper).text()).toBe("In translation");
			expect(stages(wrapper)[1]).toEqual({
				text: "Allocated, done",
				current: undefined,
				tick: true,
			});
			expect(value(wrapper, "person")).toBe("");
			expect(value(wrapper, "to")).toBe("2026-11-04");
			expect(document.activeElement).toBe(field(wrapper, "person").element);
			expect(alertText(wrapper)).toBeNull();
		});

		it("adds a proposed reviewer as chosen", async () => {
			db.single.mockResolvedValue(
				savedAllocation({ role: "reviewer", is_proposed: true }),
			);
			loadsWith([]);
			const wrapper = await mountProject();
			await openEditor(wrapper);

			await field(wrapper, "person").setValue("tr-1");
			await field(wrapper, "role").setValue("reviewer");
			await team(wrapper).find('input[type="checkbox"]').setValue(true);
			await team(wrapper).find("form").trigger("submit");
			await flushPromises();

			expect(db.insert).toHaveBeenCalledWith(
				expect.objectContaining({
					translator_id: "tr-1",
					role: "reviewer",
					is_proposed: true,
				}),
			);
			expect(roles(wrapper)[0]).toBe("Reviewer, proposed · 29 Oct to 4 Nov");
			expect(stageChip(wrapper).text()).toBe("Intake");
		});

		it("shows Choose a person under Person and saves nothing", async () => {
			const wrapper = await mountProject();
			await openEditor(wrapper);

			await team(wrapper).find("form").trigger("submit");
			await flushPromises();

			const person = field(wrapper, "person");
			expect(person.attributes("aria-invalid")).toBe("true");
			expect(person.attributes("aria-describedby")).toBe(
				"project-add-person-error",
			);
			expect(team(wrapper).find("#project-add-person-error").text()).toBe(
				"Choose a person",
			);
			expect(document.activeElement).toBe(person.element);
			expect(field(wrapper, "to").attributes("aria-invalid")).toBeUndefined();
			expect(db.insert).not.toHaveBeenCalled();
		});

		it("shows the date order message under To and saves nothing", async () => {
			const wrapper = await mountProject();
			await openEditor(wrapper);

			await field(wrapper, "person").setValue("tr-1");
			await field(wrapper, "to").setValue("2026-10-28");
			await team(wrapper).find("form").trigger("submit");
			await flushPromises();

			const to = field(wrapper, "to");
			expect(to.attributes("aria-invalid")).toBe("true");
			expect(to.attributes("aria-describedby")).toBe("project-add-to-error");
			expect(team(wrapper).find("#project-add-to-error").text()).toBe(
				"The end date must be on or after the start date",
			);
			expect(
				field(wrapper, "person").attributes("aria-invalid"),
			).toBeUndefined();
			expect(db.insert).not.toHaveBeenCalled();
		});

		it("asks for both dates when they are cleared", async () => {
			const wrapper = await mountProject();
			await openEditor(wrapper);

			await field(wrapper, "person").setValue("tr-1");
			await field(wrapper, "from").setValue("");
			await field(wrapper, "to").setValue("");
			await team(wrapper).find("form").trigger("submit");
			await flushPromises();

			expect(team(wrapper).find("#project-add-from-error").text()).toBe(
				"Choose a start date",
			);
			expect(team(wrapper).find("#project-add-to-error").text()).toBe(
				"Choose an end date",
			);
			expect(db.insert).not.toHaveBeenCalled();
		});

		it("keeps the list and the typed values when the insert fails, until a later success", async () => {
			db.single.mockResolvedValue({ data: null, error: { message: "down" } });
			loadsWith([]);
			const wrapper = await mountProject();
			await openEditor(wrapper);

			await field(wrapper, "person").setValue("tr-3");
			await field(wrapper, "role").setValue("reviewer");
			await field(wrapper, "to").setValue("2026-11-03");
			const add = button(wrapper, "Add");
			(add.element as HTMLButtonElement).focus();
			await team(wrapper).find("form").trigger("submit");
			await flushPromises();

			expect(alertText(wrapper)).toBe(failedText);
			expect(roles(wrapper)).toEqual(["Client contact"]);
			expect(team(wrapper).text()).toContain("No translator yet.");
			expect(stageChip(wrapper).text()).toBe("Intake");
			expect(value(wrapper, "person")).toBe("tr-3");
			expect(value(wrapper, "role")).toBe("reviewer");
			expect(value(wrapper, "to")).toBe("2026-11-03");
			expect(add.attributes("disabled")).toBeUndefined();
			expect(document.activeElement).toBe(add.element);

			db.single.mockResolvedValue(savedAllocation({ role: "reviewer" }));
			await team(wrapper).find("form").trigger("submit");
			await flushPromises();

			expect(alertText(wrapper)).toBeNull();
			expect(roles(wrapper)).toHaveLength(2);
		});

		it("confirms a proposal, updating the row, chip and tracker, with focus on its Remove", async () => {
			let finish: (value: Result) => void = () => {};
			db.single.mockReturnValue(
				new Promise((resolve) => {
					finish = resolve;
				}),
			);
			loadsWith([
				allocation(
					"al-p",
					"Demo Translator One",
					"translator",
					"2026-11-02",
					true,
				),
			]);
			const wrapper = await mountProject();
			expect(stageChip(wrapper).text()).toBe("Intake");
			await openEditor(wrapper);

			const confirm = button(
				wrapper,
				"Confirm Demo Translator One, Translator",
			);
			await confirm.trigger("click");

			expect(db.from).toHaveBeenLastCalledWith("allocations");
			expect(db.update).toHaveBeenCalledWith({ is_proposed: false });
			expect(chains.allocations.eq).toHaveBeenCalledWith("id", "al-p");
			expect(confirm.attributes("disabled")).toBeDefined();
			expect(
				button(wrapper, "Remove Demo Translator One, Translator").attributes(
					"disabled",
				),
			).toBeDefined();

			finish({
				data: allocation(
					"al-p",
					"Demo Translator One",
					"translator",
					"2026-11-02",
				),
				error: null,
			});
			await flushPromises();

			expect(roles(wrapper)[0]).toBe("Translator · 2 Nov to 4 Nov");
			expect(
				button(wrapper, "Confirm Demo Translator One, Translator"),
			).toBeUndefined();
			expect(stageChip(wrapper).text()).toBe("In translation");
			expect(stages(wrapper)[1].text).toBe("Allocated, done");
			expect(document.activeElement).toBe(
				button(wrapper, "Remove Demo Translator One, Translator").element,
			);
		});

		it("removes a person, updating the list, chip and tracker, with focus on the heading", async () => {
			db.single.mockResolvedValue({ data: { id: "al-1" }, error: null });
			loadsWith([
				allocation("al-1", "Demo Translator Three", "translator", "2026-10-29"),
			]);
			const wrapper = await mountProject();
			expect(stageChip(wrapper).text()).toBe("In translation");
			await openEditor(wrapper);

			await button(wrapper, "Remove Demo Translator Three, Translator").trigger(
				"click",
			);
			await flushPromises();

			expect(db.from).toHaveBeenLastCalledWith("allocations");
			expect(db.delete).toHaveBeenCalled();
			expect(chains.allocations.eq).toHaveBeenCalledWith("id", "al-1");
			expect(chains.allocations.select).toHaveBeenCalledWith("id");
			expect(roles(wrapper)).toEqual(["Client contact"]);
			expect(team(wrapper).text()).toContain("No translator yet.");
			expect(stageChip(wrapper).text()).toBe("Intake");
			const heading = team(wrapper).find("h2");
			expect(heading.attributes("tabindex")).toBe("-1");
			expect(document.activeElement).toBe(heading.element);
		});

		it.each([
			[
				"the update fails",
				"Confirm",
				{ data: null, error: { message: "down" } },
			],
			[
				"the delete fails",
				"Remove",
				{ data: null, error: { message: "down" } },
			],
			["the delete removes no row", "Remove", { data: null, error: null }],
		])("leaves the list as it was when %s", async (_, action, result) => {
			db.single.mockResolvedValue(result);
			const wrapper = await mountProject();
			await openEditor(wrapper);
			const before = roles(wrapper);

			const control = button(
				wrapper,
				`${action} Demo Translator One, Reviewer`,
			);
			(control.element as HTMLButtonElement).focus();
			await control.trigger("click");
			await flushPromises();

			expect(alertText(wrapper)).toBe(failedText);
			expect(roles(wrapper)).toEqual(before);
			expect(stageChip(wrapper).text()).toBe("In review");
			expect(control.attributes("disabled")).toBeUndefined();
			expect(document.activeElement).toBe(control.element);
		});

		it("shows the load error with Try again when the translators cannot be loaded", async () => {
			db.translators.mockResolvedValueOnce({
				data: null,
				error: { message: "down" },
			});
			const wrapper = await mountProject();
			await openEditor(wrapper);

			expect(alertText(wrapper)).toBe(
				"Translators could not be loaded. Nothing was lost.",
			);
			expect(team(wrapper).find("form").exists()).toBe(false);
			expect(button(wrapper, "Try again").classes()).toEqual([
				"btn",
				"btn-primary",
			]);

			await button(wrapper, "Try again").trigger("click");
			await flushPromises();

			expect(db.translators).toHaveBeenCalledTimes(2);
			expect(alertText(wrapper)).toBeNull();
			expect(team(wrapper).find("form").exists()).toBe(true);
		});

		it("says there are no translators yet, with Add translator, when none are active", async () => {
			db.translators.mockResolvedValue({ data: [], error: null });
			const wrapper = await mountProject();
			await openEditor(wrapper);

			expect(team(wrapper).find("form").exists()).toBe(false);
			const empty = team(wrapper).find(".project-no-translators");
			expect(empty.text()).toBe("No translators yet. Add translator");
			expect(empty.find("a").attributes("href")).toBe("/translators/new");
			expect(button(wrapper, "Done").exists()).toBe(true);
		});
	});
});
