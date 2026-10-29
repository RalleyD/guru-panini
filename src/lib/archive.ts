import { supabase } from "./supabase";

// Sets archived_at on one row. Returns the saved time, or null when nothing was saved.
export async function archiveRow(
	table: "clients" | "projects" | "translators",
	id: string,
): Promise<string | null> {
	const { data, error } = await supabase
		.from(table)
		.update({ archived_at: new Date().toISOString() })
		.eq("id", id)
		.select("archived_at")
		.single();
	return error || !data ? null : data.archived_at;
}
