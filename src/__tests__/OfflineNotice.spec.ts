import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import OfflineNotice from "../components/OfflineNotice.vue";

function setOnline(online: boolean) {
	vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
}

describe("OfflineNotice", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("renders an empty status region while online", () => {
		setOnline(true);
		const wrapper = mount(OfflineNotice);
		const status = wrapper.find('[role="status"]');

		expect(status.exists()).toBe(true);
		expect(status.text()).toBe("");
	});

	it("shows the notice with no button when offline at mount", () => {
		setOnline(false);
		const wrapper = mount(OfflineNotice);
		const status = wrapper.find('[role="status"]');

		expect(status.find("strong").text()).toBe("You seem to be offline");
		expect(status.find("span").text()).toBe(
			"Changes cannot be saved until you are back online.",
		);
		expect(wrapper.find("button").exists()).toBe(false);
	});

	it("follows the window's offline and online events", async () => {
		setOnline(true);
		const wrapper = mount(OfflineNotice);

		setOnline(false);
		window.dispatchEvent(new Event("offline"));
		await flushPromises();
		expect(wrapper.text()).toContain("You seem to be offline");

		setOnline(true);
		window.dispatchEvent(new Event("online"));
		await flushPromises();
		expect(wrapper.text()).toBe("");
	});

	it("removes its listeners on unmount", () => {
		const remove = vi.spyOn(window, "removeEventListener");
		const wrapper = mount(OfflineNotice);

		wrapper.unmount();

		const events = remove.mock.calls.map(([type]) => type);
		expect(events).toContain("offline");
		expect(events).toContain("online");
	});
});
