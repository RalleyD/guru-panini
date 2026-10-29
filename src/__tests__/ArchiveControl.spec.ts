import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArchiveControl from "../components/ArchiveControl.vue";

const archive = vi.fn<() => Promise<boolean>>();

function mountControl(nameInButtons = false) {
	return mount(ArchiveControl, {
		attachTo: document.body,
		props: {
			idleText: "Demo idle line.",
			label: "Archive thing",
			name: "Demo Thing",
			archive,
			nameInButtons,
		},
	});
}

type Wrapper = ReturnType<typeof mountControl>;

function buttons(wrapper: Wrapper) {
	return wrapper.findAll("button");
}

function button(wrapper: Wrapper, text: string) {
	return buttons(wrapper).find((b) => b.text() === text) as ReturnType<
		Wrapper["find"]
	>;
}

describe("ArchiveControl", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
		archive.mockReset();
	});

	it("shows the idle line and one button with the label", () => {
		const wrapper = mountControl();

		expect(wrapper.find("p").text()).toBe("Demo idle line.");
		expect(buttons(wrapper).map((b) => b.text())).toEqual(["Archive thing"]);
		expect(buttons(wrapper)[0].classes()).toEqual(["btn"]);
		expect(buttons(wrapper)[0].attributes("type")).toBe("button");
		expect(wrapper.find('[role="alert"]').exists()).toBe(false);
		expect(wrapper.text()).not.toMatch(/Delete|Remove/);
	});

	it("asks to confirm with focus on Cancel, and Cancel returns focus to the idle button", async () => {
		const wrapper = mountControl();

		await button(wrapper, "Archive thing").trigger("click");

		expect(wrapper.find("p").text()).toBe(
			"Archive “Demo Thing”? Nothing is deleted.",
		);
		expect(buttons(wrapper).map((b) => [b.text(), b.classes()])).toEqual([
			["Cancel", ["btn"]],
			["Archive", ["btn", "btn-primary"]],
		]);
		expect(document.activeElement).toBe(button(wrapper, "Cancel").element);
		expect(archive).not.toHaveBeenCalled();

		await button(wrapper, "Cancel").trigger("click");

		expect(wrapper.find("p").text()).toBe("Demo idle line.");
		expect(document.activeElement).toBe(
			button(wrapper, "Archive thing").element,
		);
		expect(archive).not.toHaveBeenCalled();
	});

	it("disables both buttons while archiving, so a second click sends nothing", async () => {
		let finish: (value: boolean) => void = () => {};
		archive.mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		const wrapper = mountControl();
		await button(wrapper, "Archive thing").trigger("click");

		await button(wrapper, "Archive").trigger("click");

		expect(archive).toHaveBeenCalledTimes(1);
		for (const b of buttons(wrapper)) {
			expect(b.attributes("disabled")).toBeDefined();
		}
		await button(wrapper, "Archive").trigger("click");
		expect(archive).toHaveBeenCalledTimes(1);

		finish(true);
		await flushPromises();
		expect(wrapper.find('[role="alert"]').exists()).toBe(false);
	});

	it("stays in confirm with an alert when archiving fails, and Archive retries", async () => {
		archive.mockResolvedValue(false);
		const wrapper = mountControl();
		await button(wrapper, "Archive thing").trigger("click");

		await button(wrapper, "Archive").trigger("click");
		await flushPromises();

		expect(wrapper.find("p").text()).toBe(
			"Archive “Demo Thing”? Nothing is deleted.",
		);
		expect(wrapper.find('[role="alert"]').text()).toBe(
			"Your changes were not saved. Nothing was lost. Try again.",
		);
		for (const b of buttons(wrapper)) {
			expect(b.attributes("disabled")).toBeUndefined();
		}
		expect(document.activeElement).toBe(button(wrapper, "Archive").element);

		archive.mockResolvedValue(true);
		await button(wrapper, "Archive").trigger("click");
		await flushPromises();

		expect(archive).toHaveBeenCalledTimes(2);
		expect(wrapper.find('[role="alert"]').exists()).toBe(false);
	});

	it("clears the alert when Cancel is pressed after a failure", async () => {
		archive.mockResolvedValue(false);
		const wrapper = mountControl();
		await button(wrapper, "Archive thing").trigger("click");
		await button(wrapper, "Archive").trigger("click");
		await flushPromises();

		await button(wrapper, "Cancel").trigger("click");

		expect(wrapper.find('[role="alert"]').exists()).toBe(false);
		expect(wrapper.find("p").text()).toBe("Demo idle line.");
	});

	it("adds the name to each button's accessible name when asked", async () => {
		const plain = mountControl();
		expect(plain.find(".sr-only").exists()).toBe(false);

		const wrapper = mountControl(true);
		const names = () =>
			buttons(wrapper).map((b) => [
				b.element.firstChild?.textContent?.trim(),
				b.find(".sr-only").text(),
				b.element.textContent?.trim(),
			]);

		expect(names()).toEqual([
			["Archive thing", "Demo Thing", "Archive thing Demo Thing"],
		]);
		await buttons(wrapper)[0].trigger("click");
		expect(names()).toEqual([
			["Cancel", "Demo Thing", "Cancel Demo Thing"],
			["Archive", "Demo Thing", "Archive Demo Thing"],
		]);
	});
});
