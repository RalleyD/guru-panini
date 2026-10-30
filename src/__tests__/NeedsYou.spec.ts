import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NeedsYou from "../components/NeedsYou.vue";
import {
	type FollowUpItem,
	followUpColumns,
	needsYouCount,
} from "../lib/followUps";
import { type ResolvedSettings, resolveSettings } from "../lib/settings";

// follow_ups is update().eq().select().single() for Open and update().eq() for Mark as sent.
const db = vi.hoisted(() => ({
	from: vi.fn(),
	update: vi.fn(),
	eq: vi.fn(),
	select: vi.fn(),
	single: vi.fn(),
	done: vi.fn(),
}));
vi.mock("../lib/supabase", () => ({ supabase: { from: db.from } }));

type Result = { data: unknown; error: unknown };

const failed: Result = { data: null, error: { message: "down" } };

const settings = resolveSettings({
	owner_name: "Demo Owner",
	sign_off: "Kind regards, Demo Owner",
});

const draftBody =
	"Dear Demo Contact Four,\n\nI hope you are well. A gentle reminder that the draft of Demo quarterly report was sent on 24 Oct 2026. When you have a moment, we would be glad to hear your comments.";

function item(
	id: string,
	fields: Partial<FollowUpItem> & Pick<FollowUpItem, "project_title">,
): FollowUpItem {
	return {
		id,
		reason: "question_waiting",
		state: "ready",
		subject: `${fields.project_title}: a question for you`,
		body: `Dear Demo Contact One,\n\nA question came up in ${fields.project_title}.`,
		waiting_since: "2026-10-23T09:00:00Z",
		opened_at: null,
		done_at: null,
		client_name: "Demo Legal Client",
		contact_email: "contact-one@example.com",
		...fields,
	};
}

function demoItems(): FollowUpItem[] {
	return [
		item("fu-property", {
			project_title: "Demo property listing",
			client_name: "Demo Property Client",
			contact_email: "contact-two@example.com",
			reason: "quote_not_accepted",
			state: "opened",
			subject: "Demo property listing: your quote",
			waiting_since: "2026-10-22T09:00:00Z",
			opened_at: "2026-10-29T09:00:00Z",
		}),
		item("fu-lease", { project_title: "Demo lease agreement" }),
		item("fu-quarterly", {
			project_title: "Demo quarterly report",
			client_name: "Demo Mixed Client",
			contact_email: "contact-four@example.com",
			reason: "draft_waiting",
			subject: "Demo quarterly report: draft for your comments",
			body: draftBody,
			waiting_since: "2026-10-24T09:00:00Z",
		}),
	];
}

function mockTable() {
	db.single.mockReset();
	db.done.mockReset().mockResolvedValue({ error: null });
	db.select.mockReset().mockImplementation(() => ({ single: db.single }));
	db.eq.mockReset();
	db.update.mockReset().mockImplementation((values: { state: string }) => ({
		eq: (...args: unknown[]) => {
			db.eq(...args);
			return values.state === "opened" ? { select: db.select } : db.done();
		},
	}));
	db.from.mockReset().mockReturnValue({ update: db.update });
}

function mountNeedsYou(
	items = demoItems(),
	withSettings: ResolvedSettings = settings,
) {
	const wrapper = mount(NeedsYou, {
		attachTo: document.body,
		props: {
			settings: withSettings,
			items,
			"onUpdate:items": (value: FollowUpItem[]) =>
				wrapper.setProps({ items: value }),
		},
	});
	return wrapper;
}

type Wrapper = ReturnType<typeof mountNeedsYou>;

function article(wrapper: Wrapper, title: string) {
	const found = wrapper
		.findAll("article")
		.find((a) => a.find(".needs-who").text().endsWith(title));
	if (!found) throw new Error(`No item for ${title}`);
	return found;
}

function action(wrapper: Wrapper, title: string, label: string) {
	const found = article(wrapper, title)
		.findAll("a, button")
		.find((control) => control.text().startsWith(label));
	if (!found) throw new Error(`No ${label} on ${title}`);
	return found;
}

function labels(wrapper: Wrapper, title: string) {
	return article(wrapper, title)
		.findAll(".needs-actions > *")
		.map((control) => control.text());
}

const failedText = "Your changes were not saved. Nothing was lost. Try again.";

// The email link would navigate jsdom; the component's own click handler still runs.
function stopNavigation(event: Event) {
	event.preventDefault();
}

describe("NeedsYou", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date("2026-10-30T10:00:00Z"));
		needsYouCount.value = 3;
		mockTable();
		document.addEventListener("click", stopNavigation);
	});

	afterEach(() => {
		document.removeEventListener("click", stopNavigation);
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("shows the heading, the note and one article per item", () => {
		const wrapper = mountNeedsYou();

		const section = wrapper.find("section");
		expect(section.classes()).toContain("card");
		const heading = wrapper.find("h2");
		expect(heading.text()).toBe("Needs you");
		expect(heading.classes()).toContain("h2");
		expect(heading.attributes("tabindex")).toBe("-1");
		expect(section.attributes("aria-labelledby")).toBe(
			heading.attributes("id"),
		);
		expect(wrapper.find(".needs-note").text()).toBe(
			"Opening your email app does not send anything. A reply stays here until you mark it as sent.",
		);
		expect(
			wrapper.findAll("article").map((a) => a.find(".needs-who").text()),
		).toEqual([
			"Demo Property Client · Demo property listing",
			"Demo Legal Client · Demo lease agreement",
			"Demo Mixed Client · Demo quarterly report",
		]);
		expect(wrapper.text()).not.toContain("Nothing needs you");
		expect(wrapper.text()).not.toMatch(
			/Approval|Prepared reply|Open summary|Cover mode/,
		);
	});

	it("shows a ready item's chip, reason, actions and reminder preview", () => {
		const wrapper = mountNeedsYou();
		const quarterly = article(wrapper, "Demo quarterly report");

		const chips = quarterly.findAll(".chip");
		expect(chips.map((chip) => chip.text())).toEqual(["Follow-up"]);
		expect(chips[0].classes()).toContain("chip-attention");
		expect(quarterly.find(".needs-reason").text()).toBe(
			"Draft sent 6 days ago, no feedback yet.",
		);
		expect(labels(wrapper, "Demo quarterly report")).toEqual([
			"Open in email app Demo quarterly report",
			"Copy text Demo quarterly report",
		]);
		expect(quarterly.find(".needs-preview-label").text()).toBe("Reminder text");
		expect(quarterly.find(".needs-preview").text()).toBe(
			"Reminder textI hope you are well. A gentle reminder that the draft of Demo quarterly report was sent on 24 Oct 2026. When you have a moment, we would be glad to hear your comments.",
		);
		expect(quarterly.find(".needs-opened").exists()).toBe(false);
		for (const control of quarterly.findAll(".needs-actions > *")) {
			expect(control.classes()).toContain("btn");
			expect(control.find(".sr-only").text()).toBe("Demo quarterly report");
		}
	});

	it("shows an opened item's chips, Mark as sent first and the opened line", () => {
		const wrapper = mountNeedsYou();
		const property = article(wrapper, "Demo property listing");

		const chips = property.findAll(".chip");
		expect(chips.map((chip) => chip.text())).toEqual([
			"Follow-up",
			"Opened, not marked as sent",
		]);
		expect(chips[1].classes()).toContain("chip-blue");
		expect(property.find(".needs-reason").text()).toBe(
			"Quote sent 8 days ago, not yet accepted.",
		);
		expect(labels(wrapper, "Demo property listing")).toEqual([
			"Mark as sent Demo property listing",
			"Open again Demo property listing",
			"Copy text Demo property listing",
		]);
		expect(
			action(wrapper, "Demo property listing", "Mark as sent").classes(),
		).toContain("btn-primary");
		expect(property.find(".needs-opened").text()).toBe(
			"Opened yesterday. Opening your email app does not send anything, so this stays here until you mark it as sent.",
		);
	});

	it("links to the default email app with the contact, subject and signed body", () => {
		const wrapper = mountNeedsYou();
		const link = action(wrapper, "Demo quarterly report", "Open in email app");

		const href = link.attributes("href") ?? "";
		expect(href).toMatch(
			/^mailto:contact-four@example\.com\?subject=Demo%20quarterly%20report%3A%20draft%20for%20your%20comments&body=/,
		);
		const body = decodeURIComponent(href.split("&body=")[1]);
		expect(body).toBe(`${draftBody}\n\nKind regards, Demo Owner`);
		expect(link.attributes("target")).toBeUndefined();
		expect(link.attributes("rel")).toBeUndefined();
	});

	it("opens Gmail in a new tab when that is the provider", () => {
		const wrapper = mountNeedsYou(demoItems(), {
			...settings,
			email_provider: "gmail",
		});
		const link = action(wrapper, "Demo quarterly report", "Open in email app");

		expect(link.attributes("href")).toMatch(
			/^https:\/\/mail\.google\.com\/mail\/\?view=cm&fs=1&to=contact-four%40example\.com&su=/,
		);
		expect(link.attributes("target")).toBe("_blank");
		expect(link.attributes("rel")).toBe("noopener noreferrer");
	});

	it("saves a ready item as opened when its link is clicked, keeping focus on Open again", async () => {
		const wrapper = mountNeedsYou();
		const lease = demoItems()[1];
		db.single.mockResolvedValueOnce({
			data: { ...lease, state: "opened", opened_at: "2026-10-30T10:00:00Z" },
			error: null,
		});
		const link = action(wrapper, "Demo lease agreement", "Open in email app");
		(link.element as HTMLElement).focus();

		await link.trigger("click");
		await flushPromises();

		expect(db.from).toHaveBeenCalledWith("follow_ups");
		expect(db.update).toHaveBeenCalledWith({
			state: "opened",
			opened_at: "2026-10-30T10:00:00.000Z",
		});
		expect(db.eq).toHaveBeenCalledWith("id", "fu-lease");
		expect(db.select).toHaveBeenCalledWith(followUpColumns);
		expect(labels(wrapper, "Demo lease agreement")).toEqual([
			"Mark as sent Demo lease agreement",
			"Open again Demo lease agreement",
			"Copy text Demo lease agreement",
		]);
		expect(
			article(wrapper, "Demo lease agreement").find(".chip-blue").text(),
		).toBe("Opened, not marked as sent");
		expect(
			article(wrapper, "Demo lease agreement").find(".needs-opened").text(),
		).toMatch(/^Opened today\. /);
		expect(document.activeElement).toBe(link.element);
		expect(document.activeElement?.textContent).toContain("Open again");
		expect(wrapper.emitted("update:items")).toHaveLength(1);
	});

	it("saves nothing on Open again", async () => {
		const wrapper = mountNeedsYou();

		await action(wrapper, "Demo property listing", "Open again").trigger(
			"click",
		);
		await flushPromises();

		expect(db.from).not.toHaveBeenCalled();
	});

	it("leaves the item ready and shows the alert in it when the open save fails", async () => {
		const wrapper = mountNeedsYou();
		db.single.mockResolvedValueOnce(failed);

		await action(wrapper, "Demo lease agreement", "Open in email app").trigger(
			"click",
		);
		await flushPromises();

		const lease = article(wrapper, "Demo lease agreement");
		expect(lease.find('[role="alert"]').text()).toBe(failedText);
		expect(labels(wrapper, "Demo lease agreement")).toEqual([
			"Open in email app Demo lease agreement",
			"Copy text Demo lease agreement",
		]);
		expect(lease.find(".chip-blue").exists()).toBe(false);
		expect(wrapper.emitted("update:items")).toBeUndefined();
		expect(wrapper.findAll('[role="alert"]')).toHaveLength(1);
	});

	it("removes an item on Mark as sent, drops the count and focuses the heading", async () => {
		const wrapper = mountNeedsYou();

		await action(wrapper, "Demo property listing", "Mark as sent").trigger(
			"click",
		);
		await flushPromises();

		expect(db.update).toHaveBeenCalledWith({
			state: "done",
			done_at: "2026-10-30T10:00:00.000Z",
		});
		expect(db.eq).toHaveBeenCalledWith("id", "fu-property");
		expect(
			wrapper.findAll("article").map((a) => a.find(".needs-who").text()),
		).toEqual([
			"Demo Legal Client · Demo lease agreement",
			"Demo Mixed Client · Demo quarterly report",
		]);
		expect(needsYouCount.value).toBe(2);
		expect(document.activeElement).toBe(wrapper.find("h2").element);
	});

	it("disables Mark as sent while it saves, and on failure keeps the item and gives focus back", async () => {
		const wrapper = mountNeedsYou();
		let finish: (result: { error: unknown }) => void = () => {};
		db.done.mockReturnValueOnce(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		const button = action(wrapper, "Demo property listing", "Mark as sent");

		await button.trigger("click");
		expect(button.attributes("disabled")).toBeDefined();
		finish({ error: { message: "down" } });
		await flushPromises();

		const property = article(wrapper, "Demo property listing");
		expect(property.find('[role="alert"]').text()).toBe(failedText);
		expect(button.attributes("disabled")).toBeUndefined();
		expect(document.activeElement).toBe(button.element);
		expect(wrapper.findAll("article")).toHaveLength(3);
		expect(property.find(".chip-blue").exists()).toBe(true);
		expect(needsYouCount.value).toBe(3);
		expect(wrapper.emitted("update:items")).toBeUndefined();
	});

	it("copies the subject, a blank line and the signed body, then reads Copied", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		const wrapper = mountNeedsYou();

		await action(wrapper, "Demo quarterly report", "Copy text").trigger(
			"click",
		);
		await flushPromises();

		expect(writeText).toHaveBeenCalledWith(
			`Demo quarterly report: draft for your comments\n\n${draftBody}\n\nKind regards, Demo Owner`,
		);
		expect(labels(wrapper, "Demo quarterly report")[1]).toBe(
			"Copied Demo quarterly report",
		);
		expect(wrapper.find('[role="status"]').text()).toBe("Copied");
		expect(wrapper.find('[role="status"]').classes()).toContain("sr-only");
		expect(db.from).not.toHaveBeenCalled();

		await action(wrapper, "Demo lease agreement", "Copy text").trigger("click");
		await flushPromises();

		expect(labels(wrapper, "Demo quarterly report")[1]).toBe(
			"Copy text Demo quarterly report",
		);
		expect(labels(wrapper, "Demo lease agreement")[1]).toBe(
			"Copied Demo lease agreement",
		);
	});

	it("shows the copy alert in the item when the clipboard rejects", async () => {
		vi.stubGlobal("navigator", {
			clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
		});
		const wrapper = mountNeedsYou();

		await action(wrapper, "Demo lease agreement", "Copy text").trigger("click");
		await flushPromises();

		expect(
			article(wrapper, "Demo lease agreement").find('[role="alert"]').text(),
		).toBe("The text could not be copied. Nothing was lost. Try again.");
		expect(labels(wrapper, "Demo lease agreement")[1]).toBe(
			"Copy text Demo lease agreement",
		);
		expect(wrapper.find('[role="status"]').text()).toBe("");
	});

	describe("when the email app does not open", () => {
		const emailAppText =
			"Your email app did not open. Some devices block email links. Use Copy text, then paste it into your email.";

		beforeEach(() => {
			vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
			vi.setSystemTime(new Date("2026-10-30T10:00:00Z"));
			db.single.mockResolvedValue({
				data: { state: "opened", opened_at: "2026-10-30T10:00:00Z" },
				error: null,
			});
		});

		function alertsShown(wrapper: Wrapper) {
			return wrapper.findAll('[role="alert"]').map((alert) => alert.text());
		}

		it("shows the email app alert on that item only after the wait with no blur", async () => {
			const wrapper = mountNeedsYou();

			await action(
				wrapper,
				"Demo lease agreement",
				"Open in email app",
			).trigger("click");
			await vi.advanceTimersByTimeAsync(1999);
			expect(alertsShown(wrapper)).toEqual([]);
			await vi.advanceTimersByTimeAsync(1);

			expect(
				article(wrapper, "Demo lease agreement").find('[role="alert"]').text(),
			).toBe(emailAppText);
			expect(alertsShown(wrapper)).toEqual([emailAppText]);
			expect(labels(wrapper, "Demo lease agreement")).toEqual([
				"Mark as sent Demo lease agreement",
				"Open again Demo lease agreement",
				"Copy text Demo lease agreement",
			]);
		});

		it("watches Open again too", async () => {
			const wrapper = mountNeedsYou();

			await action(wrapper, "Demo property listing", "Open again").trigger(
				"click",
			);
			await vi.advanceTimersByTimeAsync(2000);

			expect(
				article(wrapper, "Demo property listing").find('[role="alert"]').text(),
			).toBe(emailAppText);
			expect(db.from).not.toHaveBeenCalled();
		});

		it("shows nothing when the window loses focus within the wait", async () => {
			const wrapper = mountNeedsYou();

			await action(
				wrapper,
				"Demo lease agreement",
				"Open in email app",
			).trigger("click");
			await vi.advanceTimersByTimeAsync(300);
			window.dispatchEvent(new Event("blur"));
			await vi.advanceTimersByTimeAsync(2000);

			expect(alertsShown(wrapper)).toEqual([]);
		});

		it("shows nothing for Gmail after the wait", async () => {
			const wrapper = mountNeedsYou(demoItems(), {
				...settings,
				email_provider: "gmail",
			});

			await action(
				wrapper,
				"Demo lease agreement",
				"Open in email app",
			).trigger("click");
			await vi.advanceTimersByTimeAsync(2000);

			expect(alertsShown(wrapper)).toEqual([]);
			expect(vi.getTimerCount()).toBe(0);
		});

		it("keeps a failed save's alert", async () => {
			db.single.mockResolvedValueOnce(failed);
			const wrapper = mountNeedsYou();

			await action(
				wrapper,
				"Demo lease agreement",
				"Open in email app",
			).trigger("click");
			await flushPromises();
			await vi.advanceTimersByTimeAsync(2000);

			expect(alertsShown(wrapper)).toEqual([failedText]);
		});

		it("clears the email app alert after a successful copy", async () => {
			vi.stubGlobal("navigator", {
				clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
			});
			const wrapper = mountNeedsYou();

			await action(
				wrapper,
				"Demo lease agreement",
				"Open in email app",
			).trigger("click");
			await vi.advanceTimersByTimeAsync(2000);
			await action(wrapper, "Demo lease agreement", "Copy text").trigger(
				"click",
			);
			await flushPromises();

			expect(alertsShown(wrapper)).toEqual([]);
			expect(labels(wrapper, "Demo lease agreement")[2]).toBe(
				"Copied Demo lease agreement",
			);
		});
	});

	it("shows the empty message with no items", () => {
		const wrapper = mountNeedsYou([]);

		expect(wrapper.find("h2").text()).toBe("Needs you");
		expect(wrapper.find(".needs-empty").text()).toBe(
			"Nothing needs you right now. Projects are moving, and anything new will appear here.",
		);
		expect(wrapper.findAll("article")).toHaveLength(0);
	});

	it("shows the empty message once the last item is marked as sent", async () => {
		const wrapper = mountNeedsYou([demoItems()[0]]);

		await action(wrapper, "Demo property listing", "Mark as sent").trigger(
			"click",
		);
		await flushPromises();

		expect(wrapper.find(".needs-empty").exists()).toBe(true);
		expect(needsYouCount.value).toBe(0);
	});
});
