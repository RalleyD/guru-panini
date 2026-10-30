import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localDate } from "../lib/allocations";
import {
	buildSheets,
	csvZip,
	type ExportData,
	exportAll,
	exportFileName,
	loadExportData,
	type Sheet,
	sheetCsv,
	workbookXlsx,
} from "../lib/export";
import { resolveSettings } from "../lib/settings";

type Row = Record<string, unknown>;

// Each table is select().order().order().range(from, to), served from db.tables;
// settings is select().maybeSingle(). db.fail makes one range call return an error.
const db = vi.hoisted(() => ({
	from: vi.fn(),
	select: vi.fn(),
	range: vi.fn(),
	tables: {} as Record<string, Row[]>,
	settings: null as Row | null,
	settingsError: null as unknown,
	fail: null as { table: string; from: number } | null,
}));
vi.mock("../lib/supabase", () => ({ supabase: { from: db.from } }));

const tableNames = [
	"clients",
	"projects",
	"translators",
	"allocations",
	"feedback_entries",
	"follow_ups",
	"project_steps",
];

const sheetNames = [
	"Clients",
	"Projects",
	"Translators",
	"Allocations",
	"Feedback",
	"Follow-ups",
	"Project steps",
	"Settings",
];

const csvFiles = [
	"clients.csv",
	"projects.csv",
	"translators.csv",
	"allocations.csv",
	"feedback.csv",
	"follow-ups.csv",
	"project-steps.csv",
	"settings.csv",
];

const headers = [
	"id,name,contact_name,contact_email,usual_source_language,usual_target_language,usual_work_type,has_glossary,writing_preferences,notes,archived_at,created_at",
	"id,title,client_id,client_name,document_type,source_language,target_language,word_count,due_date,source_file_name,quote_sent_at,question_sent_at,notes,archived_at,created_at",
	"id,name,email,language_pairs,specialisms,availability,archived_at,created_at",
	"id,project_id,project_title,translator_id,translator_name,role,is_proposed,start_date,end_date,created_at",
	"id,project_id,project_title,version,source,person,tag,body,status,created_at",
	"id,project_id,project_title,reason,state,subject,body,waiting_since,opened_at,done_at,created_at",
	"id,project_id,project_title,milestone,title,due_date,completed_at,created_at",
	"agency_name,owner_name,email_provider,sign_off,follow_up_after_days,reminder_draft_waiting,reminder_quote_not_accepted,reminder_question_waiting",
];

const created = "2026-10-01T09:00:00.123456+00:00";

const client = {
	id: "c1",
	name: "Demo Client",
	contact_name: "Demo Contact",
	contact_email: "contact@example.com",
	usual_source_language: "French",
	usual_target_language: null,
	usual_work_type: "real_estate",
	has_glossary: true,
	writing_preferences: null,
	notes: null,
	archived_at: "2026-10-20T10:00:00+00:00",
	created_at: created,
	owner_id: "owner",
};

const project = {
	id: "p1",
	title: "Demo Project",
	client_id: "c1",
	document_type: "contract",
	source_language: "French",
	target_language: "English",
	word_count: 1200,
	due_date: "2026-11-06",
	source_file_name: "demo.docx",
	source_file_path: "owner/file.docx",
	quote_sent_at: null,
	question_sent_at: null,
	notes: null,
	archived_at: null,
	created_at: created,
	owner_id: "owner",
};

const translator = {
	id: "t1",
	name: "Demo Translator",
	email: "translator@example.com",
	language_pairs: ["FR > EN", "DE > EN"],
	specialisms: [],
	availability: null,
	archived_at: null,
	created_at: created,
	owner_id: "owner",
};

const allocation = {
	id: "a1",
	project_id: "p1",
	translator_id: "t1",
	role: "translator",
	is_proposed: false,
	start_date: "2026-10-27",
	end_date: "2026-11-06",
	created_at: created,
};

function exportData(
	overrides: Partial<Record<string, Row[]>> = {},
): ExportData {
	return {
		rows: {
			clients: [client],
			projects: [project],
			translators: [translator],
			allocations: [allocation],
			feedback_entries: [
				{
					id: "f1",
					project_id: "p1",
					version: "v1",
					source: "client",
					person: null,
					tag: null,
					body: "Demo comment",
					status: "open",
					created_at: created,
				},
			],
			follow_ups: [],
			project_steps: [
				{
					id: "s1",
					project_id: "missing",
					milestone: "draft_sent",
					title: null,
					due_date: null,
					completed_at: created,
					created_at: created,
				},
			],
			...overrides,
		},
		settings: null,
	};
}

function sheet(rows: (string | number | null)[][]): Sheet {
	return { name: "Demo", file: "demo.csv", columns: ["a", "b"], rows };
}

function parse(bytes: Uint8Array): Document {
	return new DOMParser().parseFromString(strFromU8(bytes), "application/xml");
}

describe("buildSheets", () => {
	it("builds the eight sheets in order with their header rows", () => {
		const sheets = buildSheets(exportData());
		expect(sheets.map((s) => s.name)).toEqual(sheetNames);
		expect(sheets.map((s) => s.file)).toEqual(csvFiles);
		expect(sheets.map((s) => s.columns.join(","))).toEqual(headers);
	});

	it("looks up client, project and translator names by id", () => {
		const [, projects, , allocations, feedback, , steps] = buildSheets(
			exportData(),
		);
		expect(projects.rows[0][3]).toBe("Demo Client");
		expect(allocations.rows[0].slice(1, 5)).toEqual([
			"p1",
			"Demo Project",
			"t1",
			"Demo Translator",
		]);
		expect(feedback.rows[0][2]).toBe("Demo Project");
		// An id with no match gives an empty cell.
		expect(steps.rows[0][2]).toBeNull();
	});

	it("never exports owner_id, source_file_path or photo_path", () => {
		const sheets = buildSheets({
			...exportData(),
			settings: { photo_path: "owner/photo.png" },
		});
		const values = sheets.flatMap((s) => [...s.columns, ...s.rows.flat()]);
		for (const hidden of [
			"owner_id",
			"source_file_path",
			"photo_path",
			"owner",
			"owner/file.docx",
			"owner/photo.png",
		]) {
			expect(values).not.toContain(hidden);
		}
	});

	it("keeps stored values: arrays joined, booleans as text, nulls empty", () => {
		const [clients, projects, translators, allocations] = buildSheets(
			exportData(),
		);
		expect(clients.rows[0]).toEqual([
			"c1",
			"Demo Client",
			"Demo Contact",
			"contact@example.com",
			"French",
			null,
			"real_estate",
			"true",
			null,
			null,
			"2026-10-20T10:00:00+00:00",
			created,
		]);
		expect(projects.rows[0][7]).toBe(1200);
		expect(projects.rows[0][8]).toBe("2026-11-06");
		expect(translators.rows[0][3]).toBe("FR > EN; DE > EN");
		expect(translators.rows[0][4]).toBeNull();
		expect(allocations.rows[0][6]).toBe("false");
	});

	it("gives the Settings sheet one row from resolveSettings when there is no row", () => {
		const settings = buildSheets(exportData()).at(-1);
		const resolved = resolveSettings(null);
		expect(settings?.rows).toEqual([
			[
				null,
				null,
				"default_app",
				resolved.sign_off,
				5,
				resolved.reminder_draft_waiting,
				resolved.reminder_quote_not_accepted,
				resolved.reminder_question_waiting,
			],
		]);
	});

	it("gives the Settings sheet the saved values when there is a row", () => {
		const settings = buildSheets({
			...exportData(),
			settings: {
				agency_name: "Demo Agency",
				owner_name: "Demo Owner",
				email_provider: "gmail",
				sign_off: null,
				follow_up_after_days: 7,
			},
		}).at(-1);
		expect(settings?.rows[0].slice(0, 5)).toEqual([
			"Demo Agency",
			"Demo Owner",
			"gmail",
			"Kind regards,\nDemo Owner\nDemo Agency",
			7,
		]);
	});
});

describe("CSV", () => {
	it("quotes a value with a comma, a quote or a line break, doubling inner quotes", () => {
		expect(
			sheetCsv(
				sheet([
					['Say "hi", then', "line\nbreak"],
					["cr\rhere", "plain"],
				]),
			),
		).toBe(
			'\uFEFFa,b\r\n"Say ""hi"", then","line\nbreak"\r\n"cr\rhere",plain\r\n',
		);
	});

	it("prefixes text that a spreadsheet would run as a formula", () => {
		const csv = sheetCsv(
			sheet([
				["=SUM(A1)", "+1"],
				["-1", "@x"],
				["\tTab", "\rReturn"],
				["a=b", 5],
			]),
		);
		expect(csv.split("\r\n").slice(1)).toEqual([
			"'=SUM(A1),'+1",
			"'-1,'@x",
			"'\tTab,\"'\rReturn\"",
			"a=b,5",
			"",
		]);
	});

	it("starts each file with the BOM, ends rows in CRLF and leaves nulls empty", () => {
		const csv = sheetCsv(sheet([[null, "x"]]));
		expect(csv).toBe("\uFEFFa,b\r\n,x\r\n");
	});

	it("zips the eight files at the archive root", () => {
		const files = unzipSync(csvZip(buildSheets(exportData())));
		expect(Object.keys(files)).toEqual(csvFiles);
		const clients = files["clients.csv"];
		expect([...clients.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
		expect(strFromU8(clients.slice(3))).toBe(
			`${headers[0]}\r\nc1,Demo Client,Demo Contact,contact@example.com,French,,real_estate,true,,,2026-10-20T10:00:00+00:00,${created}\r\n`,
		);
	});
});

describe("workbookXlsx", () => {
	const parts = [
		"[Content_Types].xml",
		"_rels/.rels",
		"xl/workbook.xml",
		"xl/_rels/workbook.xml.rels",
		"xl/styles.xml",
		...Array.from({ length: 8 }, (_, i) => `xl/worksheets/sheet${i + 1}.xml`),
	];

	it("holds the workbook parts, each well-formed XML", () => {
		const files = unzipSync(workbookXlsx(buildSheets(exportData())));
		expect(Object.keys(files).sort()).toEqual([...parts].sort());
		for (const part of parts) {
			expect(
				parse(files[part]).getElementsByTagName("parsererror"),
				part,
			).toHaveLength(0);
		}
	});

	it("names the eight sheets in order", () => {
		const files = unzipSync(workbookXlsx(buildSheets(exportData())));
		const sheets = parse(files["xl/workbook.xml"]).getElementsByTagName(
			"sheet",
		);
		expect([...sheets].map((s) => s.getAttribute("name"))).toEqual(sheetNames);
	});

	it("escapes markup, drops disallowed characters and keeps formulas as text", () => {
		const files = unzipSync(
			workbookXlsx([sheet([["a < b & c\u0001d", "=SUM(A1)"]])]),
		);
		const xml = strFromU8(files["xl/worksheets/sheet1.xml"]);
		expect(xml).toContain(
			'<c r="A2" t="inlineStr"><is><t xml:space="preserve">a &lt; b &amp; cd</t></is></c>',
		);
		expect(xml).toContain(
			'<c r="B2" t="inlineStr"><is><t xml:space="preserve">=SUM(A1)</t></is></c>',
		);
		expect(xml).not.toContain("'=");
		const cells = parse(files["xl/worksheets/sheet1.xml"]).getElementsByTagName(
			"t",
		);
		expect(cells[2].textContent).toBe("a < b & cd");
	});

	it("writes numbers as number cells and leaves empty values out", () => {
		const files = unzipSync(workbookXlsx(buildSheets(exportData())));
		const projects = strFromU8(files["xl/worksheets/sheet2.xml"]);
		expect(projects).toContain('<c r="H2"><v>1200</v></c>');
		expect(projects).not.toContain('r="K2"');
		const settings = strFromU8(files["xl/worksheets/sheet8.xml"]);
		expect(settings).toContain('<c r="E2"><v>5</v></c>');
		expect(settings).not.toContain('r="A2"');
	});
});

describe("loading and saving", () => {
	let blobs: Blob[];
	let downloads: string[];

	beforeEach(() => {
		db.tables = Object.fromEntries(tableNames.map((table) => [table, []]));
		db.settings = null;
		db.settingsError = null;
		db.fail = null;
		db.from.mockImplementation((table: string) => ({
			select: (columns: string) => {
				db.select(table, columns);
				const query = {
					order: () => query,
					range: async (from: number, to: number) => {
						db.range(table, from, to);
						if (db.fail?.table === table && db.fail.from === from) {
							return { data: null, error: { message: "failed" } };
						}
						return {
							data: db.tables[table].slice(from, to + 1),
							error: null,
						};
					},
					maybeSingle: async () => ({
						data: db.settings,
						error: db.settingsError,
					}),
				};
				return query;
			},
		}));
		blobs = [];
		downloads = [];
		URL.createObjectURL = vi.fn((blob: Blob) => {
			blobs.push(blob);
			return "blob:export";
		});
		URL.revokeObjectURL = vi.fn();
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
			this: HTMLAnchorElement,
		) {
			downloads.push(`${this.href} ${this.download}`);
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		db.from.mockReset();
		db.select.mockReset();
		db.range.mockReset();
	});

	it("selects the stored columns without owner or storage paths", async () => {
		await loadExportData();
		const selects = Object.fromEntries(db.select.mock.calls);
		expect(selects.projects).toBe(
			"id, title, client_id, document_type, source_language, target_language, word_count, due_date, source_file_name, quote_sent_at, question_sent_at, notes, archived_at, created_at",
		);
		expect(selects.settings).toBe(
			"agency_name, owner_name, email_provider, sign_off, follow_up_after_days, reminder_draft_waiting, reminder_quote_not_accepted, reminder_question_waiting",
		);
		for (const columns of Object.values(selects)) {
			expect(columns).not.toMatch(/owner_id|_path/);
		}
	});

	it("pages through a table until a page comes back empty", async () => {
		db.tables.clients = Array.from({ length: 1005 }, (_, i) => ({
			...client,
			id: `c${i}`,
		}));
		const sheets = buildSheets(await loadExportData());
		expect(sheets[0].rows).toHaveLength(1005);
		expect(
			db.range.mock.calls.filter(([table]) => table === "clients"),
		).toEqual([
			["clients", 0, 999],
			["clients", 1000, 1999],
			["clients", 1005, 2004],
		]);
	});

	it("rejects when any page fails", async () => {
		db.tables.clients = Array.from({ length: 1005 }, (_, i) => ({
			...client,
			id: `c${i}`,
		}));
		db.fail = { table: "clients", from: 1000 };
		await expect(loadExportData()).rejects.toEqual({ message: "failed" });
		db.fail = { table: "project_steps", from: 0 };
		await expect(loadExportData()).rejects.toEqual({ message: "failed" });
	});

	it("rejects with nothing saved when the settings read fails", async () => {
		db.settingsError = { message: "failed" };
		await expect(exportAll("zip")).rejects.toEqual({ message: "failed" });
		expect(URL.createObjectURL).not.toHaveBeenCalled();
		expect(downloads).toEqual([]);
	});

	it("saves nothing when a table read fails", async () => {
		db.fail = { table: "translators", from: 0 };
		await expect(exportAll("xlsx")).rejects.toBeTruthy();
		expect(downloads).toEqual([]);
	});

	it("names the files by today's date", () => {
		expect(exportFileName("xlsx", "2026-10-30")).toBe(
			"guru-panini-export-2026-10-30.xlsx",
		);
		expect(exportFileName("zip", "2026-10-30")).toBe(
			"guru-panini-export-2026-10-30.zip",
		);
	});

	it("downloads the zip through a temporary link and revokes the URL", async () => {
		db.tables.clients = [client];
		await exportAll("zip");
		expect(downloads).toEqual([
			`blob:export guru-panini-export-${localDate(new Date())}.zip`,
		]);
		expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:export");
		expect(blobs[0].type).toBe("application/zip");
		const files = unzipSync(new Uint8Array(await blobs[0].arrayBuffer()));
		expect(Object.keys(files)).toEqual(csvFiles);
		expect(strFromU8(files["clients.csv"])).toContain("Demo Client");
	});

	it("downloads the workbook with the spreadsheet MIME type", async () => {
		await exportAll("xlsx");
		expect(downloads).toEqual([
			`blob:export guru-panini-export-${localDate(new Date())}.xlsx`,
		]);
		expect(blobs[0].type).toBe(
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		);
		const files = unzipSync(new Uint8Array(await blobs[0].arrayBuffer()));
		expect(Object.keys(files)).toContain("xl/workbook.xml");
	});
});
