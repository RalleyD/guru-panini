import { strToU8, zipSync } from "fflate";
import type { Tables } from "../types/database.types";
import { localDate } from "./allocations";
import { resolveSettings } from "./settings";
import { supabase } from "./supabase";

type ExportTable =
	| "clients"
	| "projects"
	| "translators"
	| "allocations"
	| "feedback_entries"
	| "follow_ups"
	| "project_steps";

type Row = Record<string, unknown>;

type Cell = string | number | null;

export type Sheet = {
	name: string;
	file: string;
	columns: readonly string[];
	rows: Cell[][];
};

export type ExportData = {
	rows: Record<ExportTable, Row[]>;
	settings: Partial<Tables<"settings">> | null;
};

export type ExportFormat = "xlsx" | "zip";

// Columns filled from another sheet by id rather than read from the table.
const lookups: Record<
	string,
	{ key: string; table: ExportTable; field: string }
> = {
	client_name: { key: "client_id", table: "clients", field: "name" },
	project_title: { key: "project_id", table: "projects", field: "title" },
	translator_name: {
		key: "translator_id",
		table: "translators",
		field: "name",
	},
};

const tableSheets: {
	name: string;
	file: string;
	table: ExportTable;
	columns: readonly string[];
}[] = [
	{
		name: "Clients",
		file: "clients.csv",
		table: "clients",
		columns: [
			"id",
			"name",
			"contact_name",
			"contact_email",
			"usual_source_language",
			"usual_target_language",
			"usual_work_type",
			"has_glossary",
			"writing_preferences",
			"notes",
			"archived_at",
			"created_at",
		],
	},
	{
		name: "Projects",
		file: "projects.csv",
		table: "projects",
		columns: [
			"id",
			"title",
			"client_id",
			"client_name",
			"document_type",
			"source_language",
			"target_language",
			"word_count",
			"due_date",
			"source_file_name",
			"quote_sent_at",
			"question_sent_at",
			"notes",
			"archived_at",
			"created_at",
		],
	},
	{
		name: "Translators",
		file: "translators.csv",
		table: "translators",
		columns: [
			"id",
			"name",
			"email",
			"language_pairs",
			"specialisms",
			"availability",
			"archived_at",
			"created_at",
		],
	},
	{
		name: "Allocations",
		file: "allocations.csv",
		table: "allocations",
		columns: [
			"id",
			"project_id",
			"project_title",
			"translator_id",
			"translator_name",
			"role",
			"is_proposed",
			"start_date",
			"end_date",
			"created_at",
		],
	},
	{
		name: "Feedback",
		file: "feedback.csv",
		table: "feedback_entries",
		columns: [
			"id",
			"project_id",
			"project_title",
			"version",
			"source",
			"person",
			"tag",
			"body",
			"status",
			"created_at",
		],
	},
	{
		name: "Follow-ups",
		file: "follow-ups.csv",
		table: "follow_ups",
		columns: [
			"id",
			"project_id",
			"project_title",
			"reason",
			"state",
			"subject",
			"body",
			"waiting_since",
			"opened_at",
			"done_at",
			"created_at",
		],
	},
	{
		name: "Project steps",
		file: "project-steps.csv",
		table: "project_steps",
		columns: [
			"id",
			"project_id",
			"project_title",
			"milestone",
			"title",
			"due_date",
			"completed_at",
			"created_at",
		],
	},
];

const settingsColumns = [
	"agency_name",
	"owner_name",
	"email_provider",
	"sign_off",
	"follow_up_after_days",
	"reminder_draft_waiting",
	"reminder_quote_not_accepted",
	"reminder_question_waiting",
] as const;

const pageSize = 1000;

// Reads every row of one table, a page at a time, until a page comes back empty.
async function loadTable(table: ExportTable, columns: string): Promise<Row[]> {
	const rows: Row[] = [];
	for (;;) {
		const { data, error } = await supabase
			.from(table)
			.select(columns)
			.order("created_at")
			.order("id")
			.range(rows.length, rows.length + pageSize - 1);
		if (error) throw error;
		if (data.length === 0) return rows;
		rows.push(...(data as unknown as Row[]));
	}
}

// Rejects on the first failed request.
export async function loadExportData(): Promise<ExportData> {
	const [settings, ...tables] = await Promise.all([
		supabase.from("settings").select(settingsColumns.join(", ")).maybeSingle(),
		...tableSheets.map((sheet) =>
			loadTable(
				sheet.table,
				sheet.columns.filter((column) => !(column in lookups)).join(", "),
			),
		),
	]);
	if (settings.error) throw settings.error;
	return {
		rows: Object.fromEntries(
			tableSheets.map((sheet, index) => [sheet.table, tables[index]]),
		) as Record<ExportTable, Row[]>,
		settings: settings.data as Partial<Tables<"settings">> | null,
	};
}

// Null, an empty string and an empty array are all an empty cell.
function toCell(value: unknown): Cell {
	if (typeof value === "number") return value;
	const text = Array.isArray(value) ? value.join("; ") : String(value ?? "");
	return text === "" ? null : text;
}

export function buildSheets(data: ExportData): Sheet[] {
	const names = Object.fromEntries(
		Object.entries(lookups).map(([column, { table, field }]) => [
			column,
			new Map(data.rows[table].map((row) => [row.id, row[field]])),
		]),
	);
	const sheets: Sheet[] = tableSheets.map(({ name, file, table, columns }) => ({
		name,
		file,
		columns,
		rows: data.rows[table].map((row) =>
			columns.map((column) =>
				toCell(
					column in lookups
						? names[column].get(row[lookups[column].key])
						: row[column],
				),
			),
		),
	}));
	const settings = resolveSettings(data.settings);
	sheets.push({
		name: "Settings",
		file: "settings.csv",
		columns: settingsColumns,
		rows: [settingsColumns.map((column) => toCell(settings[column]))],
	});
	return sheets;
}

// Text a spreadsheet would run as a formula gets a leading '.
function csvField(value: Cell): string {
	if (value === null) return "";
	let text = String(value);
	if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
	return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function sheetCsv(sheet: Sheet): string {
	const lines = [sheet.columns, ...sheet.rows].map(
		(row) => `${row.map(csvField).join(",")}\r\n`,
	);
	return `\uFEFF${lines.join("")}`;
}

export function csvZip(sheets: Sheet[]): Uint8Array {
	return zipSync(
		Object.fromEntries(
			sheets.map((sheet) => [sheet.file, strToU8(sheetCsv(sheet))]),
		),
	);
}

const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const mainNamespace =
	"http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relationshipNamespace =
	"http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRelationshipNamespace =
	"http://schemas.openxmlformats.org/package/2006/relationships";
const contentTypePrefix = "application/vnd.openxmlformats-officedocument";

// Drops the characters XML 1.0 does not allow, then escapes markup.
function xmlText(text: string): string {
	return text
		.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function columnLetters(index: number): string {
	let letters = "";
	for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
		letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
	}
	return letters;
}

// Inline strings are never formulas, so text needs no ' guard here.
function worksheetXml(sheet: Sheet): string {
	const rows = [sheet.columns, ...sheet.rows].map((row, rowIndex) => {
		const cells = row.map((value, columnIndex) => {
			if (value === null) return "";
			const ref = `${columnLetters(columnIndex)}${rowIndex + 1}`;
			return typeof value === "number"
				? `<c r="${ref}"><v>${value}</v></c>`
				: `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
		});
		return `<row r="${rowIndex + 1}">${cells.join("")}</row>`;
	});
	return `${xmlHeader}<worksheet xmlns="${mainNamespace}"><sheetData>${rows.join("")}</sheetData></worksheet>`;
}

const stylesXml = `${xmlHeader}<styleSheet xmlns="${mainNamespace}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export function workbookXlsx(sheets: Sheet[]): Uint8Array {
	const numbers = sheets.map((_, index) => index + 1);
	const parts: Record<string, string> = {
		"[Content_Types].xml": `${xmlHeader}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${contentTypePrefix}.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${contentTypePrefix}.spreadsheetml.styles+xml"/>${numbers.map((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${contentTypePrefix}.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
		"_rels/.rels": `${xmlHeader}<Relationships xmlns="${packageRelationshipNamespace}"><Relationship Id="rId1" Type="${relationshipNamespace}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
		"xl/workbook.xml": `${xmlHeader}<workbook xmlns="${mainNamespace}" xmlns:r="${relationshipNamespace}"><sheets>${sheets.map((sheet, index) => `<sheet name="${xmlText(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": `${xmlHeader}<Relationships xmlns="${packageRelationshipNamespace}">${numbers.map((n) => `<Relationship Id="rId${n}" Type="${relationshipNamespace}/worksheet" Target="worksheets/sheet${n}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${relationshipNamespace}/styles" Target="styles.xml"/></Relationships>`,
		"xl/styles.xml": stylesXml,
	};
	for (const [index, sheet] of sheets.entries()) {
		parts[`xl/worksheets/sheet${index + 1}.xml`] = worksheetXml(sheet);
	}
	return zipSync(
		Object.fromEntries(
			Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)]),
		),
	);
}

const formats: Record<
	ExportFormat,
	{ build: (sheets: Sheet[]) => Uint8Array; type: string }
> = {
	xlsx: {
		build: workbookXlsx,
		type: `${contentTypePrefix}.spreadsheetml.sheet`,
	},
	zip: { build: csvZip, type: "application/zip" },
};

export function exportFileName(format: ExportFormat, today: string): string {
	return `guru-panini-export-${today}.${format}`;
}

function download(bytes: Uint8Array, name: string, type: string): void {
	const url = URL.createObjectURL(
		new Blob([bytes as Uint8Array<ArrayBuffer>], { type }),
	);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	URL.revokeObjectURL(url);
}

// Loads everything, builds the file and saves it. Rejects, with nothing saved, on any failure.
export async function exportAll(format: ExportFormat): Promise<void> {
	const { build, type } = formats[format];
	const bytes = build(buildSheets(await loadExportData()));
	download(bytes, exportFileName(format, localDate(new Date())), type);
}
