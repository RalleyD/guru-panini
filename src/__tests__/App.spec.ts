import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App.vue";
import AppShell from "../components/AppShell.vue";
import { needsYouCount } from "../lib/followUps";
import { resolveSettings } from "../lib/settings";
import router from "../router";

const auth = vi.hoisted(() => ({ getSession: vi.fn(), signOut: vi.fn() }));
// The settings load is from("settings").select("agency_name").maybeSingle().
const settings = vi.hoisted(() => ({
	from: vi.fn(),
	select: vi.fn(),
	maybeSingle: vi.fn(),
}));
// The Overview at / loads clients, translators and projects; each resolves with no rows.
const overview = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("../lib/supabase", () => ({
	supabase: {
		auth,
		from: (table: string) =>
			table === "settings" ? settings.from(table) : overview.from(table),
	},
}));

// App and the Overview run the follow-up rule; it has its own tests. Here a run sets the shared
// count to `followUps.count` and finds no items.
const followUps = vi.hoisted(() => ({ refresh: vi.fn(), count: 0 }));
vi.mock("../lib/followUps", async (importOriginal) => ({
	...(await importOriginal<typeof import("../lib/followUps")>()),
	refreshFollowUps: followUps.refresh,
}));

function noRows() {
	const result = Promise.resolve({ data: [], error: null });
	return {
		select: () => ({
			is: () =>
				Object.assign(result, { limit: () => result, order: () => result }),
		}),
	};
}

const signedOut = { data: { session: null }, error: null };
const signedIn = { data: { session: { access_token: "token" } }, error: null };

// A mounted App watches the shared router, so unmount it before the next test.
enableAutoUnmount(afterEach);

function loadsSettings(result: { data: unknown; error: unknown }) {
	settings.maybeSingle.mockResolvedValue(result);
}

function badges(wrapper: ReturnType<typeof mountApp>) {
	return wrapper.findAll(".shell-badge").map((badge) => badge.text());
}

function brands(wrapper: ReturnType<typeof mountApp>) {
	return wrapper.findAll(".shell-brand-name").map((brand) => brand.text());
}

function mountApp() {
	return mount(App, {
		global: {
			plugins: [router],
		},
	});
}

describe("App", () => {
	beforeEach(() => {
		// jsdom does not implement scrolling, which the router's scrollBehavior calls.
		vi.spyOn(window, "scrollTo").mockImplementation(() => {});
		overview.from.mockReset().mockImplementation(noRows);
		settings.from.mockReset().mockReturnValue({ select: settings.select });
		settings.select
			.mockReset()
			.mockReturnValue({ maybeSingle: settings.maybeSingle });
		settings.maybeSingle.mockReset();
		loadsSettings({
			data: { agency_name: "  Demo Translation Agency " },
			error: null,
		});
		needsYouCount.value = 0;
		followUps.count = 0;
		followUps.refresh.mockReset().mockImplementation(async () => {
			needsYouCount.value = followUps.count;
			return { items: [], settings: resolveSettings(null) };
		});
	});

	it("renders the Overview page at /", async () => {
		auth.getSession.mockResolvedValue(signedIn);
		router.push("/");
		await router.isReady();

		const wrapper = mountApp();
		await flushPromises();

		expect(overview.from.mock.calls.map((call) => call[0])).toEqual([
			"clients",
			"translators",
			"projects",
		]);
		expect(wrapper.find("h2").text()).toBe("Getting started");
	});

	it("renders /sign-in without the sidebar, top bar or tab bar", async () => {
		auth.getSession.mockResolvedValue(signedOut);
		await router.push("/sign-in");

		const wrapper = mountApp();

		expect(wrapper.find("h1").text()).toBe("Sign in");
		expect(wrapper.find("aside").exists()).toBe(false);
		expect(wrapper.find("header").exists()).toBe(false);
		expect(wrapper.find(".shell-tabbar").exists()).toBe(false);
	});

	it("signs out of this browser only and goes to /sign-in on the shell's sign-out", async () => {
		auth.getSession.mockResolvedValue(signedIn);
		auth.signOut.mockImplementation(async () => {
			auth.getSession.mockResolvedValue(signedOut);
			return { error: null };
		});
		await router.push("/");
		const wrapper = mountApp();

		wrapper.findComponent(AppShell).vm.$emit("sign-out");
		await flushPromises();

		expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
		expect(router.currentRoute.value.path).toBe("/sign-in");
		expect(wrapper.find("aside").exists()).toBe(false);
	});

	it("shows the trimmed agency name from settings in the shell, empty until it loads", async () => {
		auth.getSession.mockResolvedValue(signedIn);
		let finish: (value: unknown) => void = () => {};
		settings.maybeSingle.mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		await router.push("/");
		await router.isReady();

		const wrapper = mountApp();
		await flushPromises();

		expect(settings.from).toHaveBeenCalledWith("settings");
		expect(settings.select).toHaveBeenCalledWith("agency_name");
		expect(brands(wrapper)).toEqual(["", ""]);

		finish({ data: { agency_name: " Demo Translation Agency " }, error: null });
		await flushPromises();

		expect(brands(wrapper)).toEqual([
			"Demo Translation Agency",
			"Demo Translation Agency",
		]);
	});

	it.each([
		[
			"the row has no agency name",
			{ data: { agency_name: null }, error: null },
		],
		["the agency name is blank", { data: { agency_name: "  " }, error: null }],
		["there is no settings row", { data: null, error: null }],
		["the load fails", { data: null, error: { message: "down" } }],
	])("shows guru-panini when %s", async (_, result) => {
		auth.getSession.mockResolvedValue(signedIn);
		loadsSettings(result);
		await router.push("/");

		const wrapper = mountApp();
		await flushPromises();

		expect(brands(wrapper)).toEqual(["guru-panini", "guru-panini"]);
	});

	it("keeps guru-panini on the sign-in page and loads no settings there", async () => {
		auth.getSession.mockResolvedValue(signedOut);
		await router.push("/sign-in");

		const wrapper = mountApp();
		await flushPromises();

		expect(wrapper.text()).toContain("guru-panini");
		expect(settings.from).not.toHaveBeenCalled();
	});

	it("loads the agency name again after sign-out and a new sign-in", async () => {
		auth.getSession.mockResolvedValue(signedIn);
		auth.signOut.mockImplementation(async () => {
			auth.getSession.mockResolvedValue(signedOut);
			return { error: null };
		});
		await router.push("/");
		const wrapper = mountApp();
		await flushPromises();
		expect(settings.from).toHaveBeenCalledTimes(1);

		wrapper.findComponent(AppShell).vm.$emit("sign-out");
		await flushPromises();
		auth.getSession.mockResolvedValue(signedIn);
		loadsSettings({
			data: { agency_name: "Demo Agency Renamed" },
			error: null,
		});
		await router.push("/");
		await flushPromises();

		expect(settings.from).toHaveBeenCalledTimes(2);
		expect(brands(wrapper)).toEqual([
			"Demo Agency Renamed",
			"Demo Agency Renamed",
		]);
	});

	it("shows the follow-up count as the Overview badge and runs the rule on each page shown", async () => {
		auth.getSession.mockResolvedValue(signedIn);
		followUps.count = 3;
		await router.push("/");
		const wrapper = mountApp();
		await flushPromises();

		expect(followUps.refresh).toHaveBeenCalled();
		expect(badges(wrapper)).toEqual(["3 need you", "3 need you"]);

		const runs = followUps.refresh.mock.calls.length;
		followUps.count = 2;
		await router.push("/clients");
		await flushPromises();

		expect(followUps.refresh).toHaveBeenCalledTimes(runs + 1);
		expect(badges(wrapper)).toEqual(["2 need you", "2 need you"]);
	});

	it("keeps the last count when a run fails", async () => {
		auth.getSession.mockResolvedValue(signedIn);
		followUps.count = 3;
		await router.push("/");
		const wrapper = mountApp();
		await flushPromises();
		followUps.refresh.mockRejectedValue(new Error("down"));

		await router.push("/clients");
		await flushPromises();

		expect(badges(wrapper)).toEqual(["3 need you", "3 need you"]);
	});

	it("shows no badge when nothing needs you, and runs no rule on the sign-in page", async () => {
		auth.getSession.mockResolvedValue(signedOut);
		await router.push("/sign-in");
		const wrapper = mountApp();
		await flushPromises();

		expect(followUps.refresh).not.toHaveBeenCalled();

		auth.getSession.mockResolvedValue(signedIn);
		await router.push("/clients");
		await flushPromises();

		expect(followUps.refresh).toHaveBeenCalledTimes(1);
		expect(badges(wrapper)).toEqual([]);
	});
});
