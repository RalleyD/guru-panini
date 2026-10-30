<script setup lang="ts">
import type { QueryData } from "@supabase/supabase-js";
import { computed, nextTick, ref } from "vue";
import { useRoute } from "vue-router";
import { z } from "zod";
import ArchiveControl from "../components/ArchiveControl.vue";
import FeedbackLog from "../components/FeedbackLog.vue";
import {
	type AllocationForm,
	allocationFormSchema,
	defaultAllocationDates,
	localDate,
	rangeText,
} from "../lib/allocations";
import { archiveRow } from "../lib/archive";
import { longPairLabel, shortPairLabel } from "../lib/clients";
import {
	composeUrl,
	newTabAttrs,
	opensInNewTab,
	watchEmailApp,
	withSignOff,
} from "../lib/email";
import { feedbackColumns, feedbackCounts } from "../lib/feedback";
import {
	columnChipClasses,
	documentTypeChipClasses,
	documentTypeLabels,
	formatDate,
	type Milestone,
	milestoneLabels,
	projectStage,
	sortTeam,
} from "../lib/projects";
import { resolveSettings } from "../lib/settings";
import { supabase } from "../lib/supabase";
import { initials } from "../lib/translators";

const stepColumns = "id, milestone, title, due_date, completed_at, created_at";
const allocationColumns =
	"id, role, is_proposed, start_date, end_date, translator:translators (name)";

function projectQuery(id: string) {
	return supabase
		.from("projects")
		.select(
			`id, title, archived_at, source_language, target_language, document_type, word_count, due_date, notes, quote_sent_at, question_sent_at, client:clients (id, name, contact_name, contact_email, has_glossary, archived_at), allocations (${allocationColumns}), project_steps (${stepColumns}), feedback_entries (${feedbackColumns})`,
		)
		.eq("id", id)
		.maybeSingle();
}

// The add-person picker: active translators, as on the New project form.
function translatorsQuery() {
	return supabase
		.from("translators")
		.select("id, name")
		.is("archived_at", null)
		.order("name");
}

type Project = NonNullable<QueryData<ReturnType<typeof projectQuery>>>;
type Allocation = Project["allocations"][number];
type Translator = QueryData<ReturnType<typeof translatorsQuery>>[number];
type FormField = "translator_id" | "start_date" | "end_date";
type WaitingColumn = "quote_sent_at" | "question_sent_at";
type StepRow = {
	key: string;
	label: string;
	dueDate: string | null;
	done: boolean;
	milestone?: Milestone;
	id?: string;
};

const route = useRoute();
const id = route.params.id as string;
const validId = z.guid().safeParse(id).success;
const project = ref<Project | null>(null);
const loading = ref(validId);
const loadFailed = ref(false);
const saving = ref(new Set<string>());
const saveFailed = ref(false);
const archivedLine = ref<HTMLElement>();

async function load() {
	loading.value = true;
	loadFailed.value = false;
	const { data, error } = await projectQuery(id);
	loading.value = false;
	if (error) {
		loadFailed.value = true;
		return;
	}
	project.value = data;
}

// Message client follows the email settings; without them it uses the defaults.
const emailSettings = ref(resolveSettings(null));

async function loadEmailSettings() {
	const { data, error } = await supabase
		.from("settings")
		.select("email_provider, sign_off, owner_name, agency_name")
		.maybeSingle();
	if (!error) emailSettings.value = resolveSettings(data);
}

if (validId) {
	load();
	loadEmailSettings();
}

const notFound = computed(
	() => !loading.value && !loadFailed.value && !project.value,
);

const stage = computed(
	() =>
		project.value &&
		projectStage(project.value.allocations, project.value.project_steps),
);

const wordsLine = computed(() => {
	if (!project.value) return "";
	const due = `Due ${formatDate(project.value.due_date)}`;
	const count = project.value.word_count;
	return count === null
		? due
		: `${count.toLocaleString("en-GB")} words · ${due}`;
});

const messageClient = computed(() => {
	const { email_provider, sign_off } = emailSettings.value;
	return {
		href: project.value
			? composeUrl(email_provider, {
					to: project.value.client.contact_email,
					subject: project.value.title,
					body: sign_off,
				})
			: "",
		...newTabAttrs(email_provider),
	};
});

// Shown when a default-app Message client link opened nothing; Copy text is the next step.
const emailAppFailed = ref(false);
const copyStatus = ref<"copied" | "failed">();

async function watchMessageClient() {
	if (opensInNewTab(emailSettings.value.email_provider)) return;
	emailAppFailed.value = !(await watchEmailApp());
	copyStatus.value = undefined;
}

async function copyMessage() {
	if (!project.value) return;
	const { contact_email } = project.value.client;
	try {
		await navigator.clipboard.writeText(
			withSignOff(
				`To: ${contact_email}\nSubject: ${project.value.title}`,
				emailSettings.value.sign_off,
			),
		);
	} catch {
		copyStatus.value = "failed";
		return;
	}
	copyStatus.value = "copied";
}

// Milestones in label order, then free-form steps by due date (no date last), then creation.
const stepRows = computed((): StepRow[] => {
	const steps = project.value?.project_steps ?? [];
	const milestones = (Object.keys(milestoneLabels) as Milestone[]).map(
		(milestone) => {
			const step = steps.find((s) => s.milestone === milestone);
			return {
				key: milestone,
				label: milestoneLabels[milestone],
				dueDate: step?.due_date ?? null,
				done: Boolean(step?.completed_at),
				milestone,
			};
		},
	);
	const freeForm = steps
		.filter((step) => step.milestone === null)
		.sort(
			(a, b) =>
				(a.due_date ?? "9999-12-31").localeCompare(
					b.due_date ?? "9999-12-31",
				) || a.created_at.localeCompare(b.created_at),
		)
		.map((step) => ({
			key: step.id,
			label: step.title ?? "",
			dueDate: step.due_date,
			done: Boolean(step.completed_at),
			id: step.id,
		}));
	return [...milestones, ...freeForm];
});

const openFeedback = computed(
	() => feedbackCounts(project.value?.feedback_entries ?? []).open,
);

const team = computed(() => sortTeam(project.value?.allocations ?? []));

function roleName(allocation: Allocation): string {
	return allocation.role === "reviewer" ? "Reviewer" : "Translator";
}

function roleLine(allocation: Allocation): string {
	const role = roleName(allocation);
	const range = rangeText(allocation.start_date, allocation.end_date);
	return `${allocation.is_proposed ? `${role}, proposed` : role} · ${range}`;
}

const editing = ref(false);
const translators = ref<Translator[]>();
const translatorsLoading = ref(false);
const translatorsFailed = ref(false);
const form = ref<AllocationForm>(emptyForm());
const errors = ref<Partial<Record<FormField, string>>>({});
// "add" or the id of the allocation being confirmed or removed.
const changing = ref(new Set<string>());
const changeFailed = ref(false);
const changeButton = ref<HTMLButtonElement>();
const teamHeading = ref<HTMLElement>();
const personSelect = ref<HTMLSelectElement>();
const teamSection = ref<HTMLElement>();

function emptyForm(): AllocationForm {
	return {
		translator_id: "",
		role: "translator",
		...defaultAllocationDates(
			localDate(new Date()),
			project.value?.due_date ?? "",
		),
		is_proposed: false,
	};
}

async function loadTranslators() {
	translatorsLoading.value = true;
	translatorsFailed.value = false;
	const { data, error } = await translatorsQuery();
	translatorsLoading.value = false;
	if (error) translatorsFailed.value = true;
	else translators.value = data;
}

async function toggleEditor() {
	editing.value = !editing.value;
	if (!editing.value) return;
	form.value = emptyForm();
	errors.value = {};
	if (!translators.value && !translatorsLoading.value) await loadTranslators();
}

async function closeEditor() {
	editing.value = false;
	await nextTick();
	changeButton.value?.focus();
}

// Runs one add, confirm or remove; a failure shows the alert and gives focus back.
async function change(
	key: string,
	request: () => Promise<boolean>,
): Promise<boolean> {
	const focused = document.activeElement as HTMLElement | null;
	changing.value.add(key);
	const saved = await request();
	changing.value.delete(key);
	changeFailed.value = !saved;
	if (!saved) {
		// Disabling the button while it saved dropped its focus.
		await nextTick();
		focused?.focus();
	}
	return saved;
}

async function addPerson() {
	const result = allocationFormSchema.safeParse(form.value);
	if (!result.success) {
		const found: Partial<Record<FormField, string>> = {};
		for (const issue of result.error.issues) {
			const field = issue.path[0] as FormField;
			found[field] ??= issue.message;
		}
		errors.value = found;
		await nextTick();
		teamSection.value
			?.querySelector<HTMLElement>('[aria-invalid="true"]')
			?.focus();
		return;
	}
	errors.value = {};
	const added = await change("add", async () => {
		const { data, error } = await supabase
			.from("allocations")
			.insert({ ...result.data, project_id: id })
			.select(allocationColumns)
			.single();
		if (error || !project.value) return false;
		project.value.allocations = [...project.value.allocations, data];
		return true;
	});
	if (!added) return;
	form.value = emptyForm();
	await nextTick();
	personSelect.value?.focus();
}

async function confirmAllocation(allocation: Allocation) {
	const confirmed = await change(allocation.id, async () => {
		const { data, error } = await supabase
			.from("allocations")
			.update({ is_proposed: false })
			.eq("id", allocation.id)
			.select(allocationColumns)
			.single();
		if (error || !project.value) return false;
		project.value.allocations = project.value.allocations.map((row) =>
			row.id === data.id ? data : row,
		);
		return true;
	});
	if (!confirmed) return;
	await nextTick();
	document.getElementById(`project-remove-${allocation.id}`)?.focus();
}

async function removeAllocation(allocation: Allocation) {
	const removed = await change(allocation.id, async () => {
		const { data, error } = await supabase
			.from("allocations")
			.delete()
			.eq("id", allocation.id)
			.select("id")
			.single();
		if (error || !data || !project.value) return false;
		project.value.allocations = project.value.allocations.filter(
			(row) => row.id !== allocation.id,
		);
		return true;
	});
	if (!removed) return;
	await nextTick();
	teamHeading.value?.focus();
}

// Saves a Next steps or Waiting on the client box at once; a failure puts it back.
async function toggle(
	key: string,
	event: Event,
	save: (at: string | null) => Promise<boolean>,
) {
	const input = event.target as HTMLInputElement;
	const checked = input.checked;
	saving.value.add(key);
	const saved = await save(checked ? new Date().toISOString() : null);
	saving.value.delete(key);
	if (!saved) input.checked = !checked;
	saveFailed.value = !saved;
	// Disabling the box while it saved dropped its focus; give it back once it is enabled.
	await nextTick();
	input.focus();
}

function stepRequest(row: StepRow, completedAt: string | null) {
	const steps = supabase.from("project_steps");
	if (row.milestone) {
		return steps
			.upsert(
				{
					project_id: id,
					milestone: row.milestone,
					completed_at: completedAt,
				},
				{ onConflict: "project_id,milestone" },
			)
			.select(stepColumns)
			.single();
	}
	return steps
		.update({ completed_at: completedAt })
		.eq("id", row.id ?? "")
		.select(stepColumns)
		.single();
}

async function saveStep(row: StepRow, completedAt: string | null) {
	const { data, error } = await stepRequest(row, completedAt);
	if (error || !project.value) return false;
	project.value.project_steps = [
		...project.value.project_steps.filter((step) => step.id !== data.id),
		data,
	];
	return true;
}

// Ticked means waiting on the client since now; unticked means no longer waiting.
const waitingLabels: Record<WaitingColumn, string> = {
	quote_sent_at: "Quote sent, not yet accepted",
	question_sent_at: "Question sent, not yet answered",
};

const waitingRows = computed(() =>
	(Object.keys(waitingLabels) as WaitingColumn[]).map((column) => {
		const sentAt = project.value?.[column];
		return {
			column,
			label: waitingLabels[column],
			since: sentAt ? formatDate(localDate(new Date(sentAt))) : null,
		};
	}),
);

async function saveWaiting(column: WaitingColumn, sentAt: string | null) {
	const values: Partial<Record<WaitingColumn, string | null>> = {
		[column]: sentAt,
	};
	const { data, error } = await supabase
		.from("projects")
		.update(values)
		.eq("id", id)
		.select("quote_sent_at, question_sent_at")
		.single();
	if (error || !project.value) return false;
	project.value[column] = data[column];
	return true;
}

async function archiveProject(): Promise<boolean> {
	const archivedAt = await archiveRow("projects", id);
	if (!archivedAt || !project.value) return false;
	project.value.archived_at = archivedAt;
	await nextTick();
	archivedLine.value?.focus();
	return true;
}
</script>

<template>
	<div v-if="notFound" class="card project-message">
		<h1 class="h1">Project not found</h1>
		<p class="project-muted">Check the link, or find the project on Projects.</p>
		<div>
			<RouterLink to="/projects" class="btn">Back to projects</RouterLink>
		</div>
	</div>

	<div v-else-if="loadFailed" class="card project-message">
		<p role="alert" class="project-alert">This project could not be loaded. Nothing was lost.</p>
		<div>
			<button type="button" class="btn btn-primary" @click="load">Try again</button>
		</div>
	</div>

	<template v-else-if="project && stage">
		<nav aria-label="Breadcrumb" class="project-breadcrumb">
			<RouterLink to="/projects">Projects</RouterLink>
			<span aria-hidden="true">/</span>
			<RouterLink
				v-if="!project.client.archived_at"
				:to="{ path: '/clients', query: { client: project.client.id }, hash: '#client' }"
			>
				{{ project.client.name }}
			</RouterLink>
			<span v-else>{{ project.client.name }}</span>
			<span aria-hidden="true">/</span>
			<span class="project-breadcrumb-current">{{ project.title }}</span>
		</nav>

		<header class="project-header">
			<div class="project-heading">
				<h1 class="h1">{{ project.title }}</h1>
				<div class="project-chips">
					<span :class="columnChipClasses[stage.column]">{{ stage.column }}</span>
					<span class="chip">{{ shortPairLabel(project.source_language, project.target_language) }}</span>
					<span :class="documentTypeChipClasses[project.document_type]">
						{{ documentTypeLabels[project.document_type] }}
					</span>
					<span class="project-words">{{ wordsLine }}</span>
				</div>
			</div>
			<a class="btn" v-bind="messageClient" @click="watchMessageClient">Message client</a>
		</header>

		<div v-if="emailAppFailed" role="alert" class="project-email-error">
			<strong>Your email app did not open</strong>
			<span>Some devices block email links. Use Copy text, then paste it into your email.</span>
			<span v-if="copyStatus === 'failed'">The text could not be copied. Nothing was lost. Try again.</span>
			<div>
				<button type="button" class="btn btn-primary" @click="copyMessage">
					{{ copyStatus === "copied" ? "Copied" : "Copy text" }}
				</button>
			</div>
		</div>

		<section id="now" aria-label="Where this project is" class="card project-now">
			<ol aria-label="Project stages" class="project-stages">
				<li
					v-for="(item, index) in stage.stages"
					:key="item.name"
					class="project-stage"
					:class="{ 'project-stage-done': item.done, 'project-stage-current': item.current }"
					:aria-current="item.current ? 'step' : undefined"
				>
					<span class="project-stage-dot">
						<svg
							v-if="item.done"
							width="12"
							height="12"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="3"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M5 12.5l4.5 4.5L19 7.5" />
						</svg>
					</span>
					<span class="project-stage-label">
						{{ item.name }}<span v-if="item.done" class="sr-only">, done</span>
						<span v-else-if="item.current" class="sr-only">, current stage</span>
					</span>
					<span v-if="index < stage.stages.length - 1" class="project-stage-line" aria-hidden="true"></span>
				</li>
			</ol>

			<div class="project-now-body">
				<div class="project-now-column">
					<h2 class="h3">Next steps</h2>
					<label v-for="row in stepRows" :key="row.key" class="project-step">
						<input
							type="checkbox"
							class="project-step-box"
							:checked="row.done"
							:disabled="saving.has(row.key)"
							@change="toggle(row.key, $event, (at) => saveStep(row, at))"
						/>
						<span>
							<span class="project-step-label">{{ row.label }}</span>
							<span v-if="row.dueDate" class="project-step-date">By {{ formatDate(row.dueDate) }}</span>
						</span>
					</label>
					<fieldset class="project-waiting">
						<legend class="field-label project-waiting-legend">Waiting on the client</legend>
						<label v-for="row in waitingRows" :key="row.column" class="project-step">
							<input
								type="checkbox"
								class="project-step-box"
								:checked="row.since !== null"
								:disabled="saving.has(row.column)"
								@change="toggle(row.column, $event, (at) => saveWaiting(row.column, at))"
							/>
							<span>
								<span class="project-step-label">{{ row.label }}</span>
								<span v-if="row.since" class="project-step-date">Since {{ row.since }}</span>
							</span>
						</label>
					</fieldset>
					<p v-if="saveFailed" role="alert" class="project-alert">
						Your changes were not saved. Nothing was lost. Try again.
					</p>
				</div>
				<div class="project-now-column">
					<h2 class="h3">Needs attention</h2>
					<div v-if="openFeedback > 0" class="project-attention">
						<span>{{ openFeedback }} open feedback {{ openFeedback === 1 ? "point" : "points" }}</span>
						<!-- Custom, so the link to this page's own section gets no aria-current. -->
						<RouterLink v-slot="{ href, navigate }" :to="{ hash: '#feedback' }" custom>
							<a :href="href" class="project-attention-link" @click="navigate">See feedback</a>
						</RouterLink>
					</div>
					<p v-else class="project-nothing">Nothing needs attention.</p>
				</div>
			</div>
		</section>

		<FeedbackLog v-model:entries="project.feedback_entries" :project-id="id" />

		<div class="project-cards">
			<section id="team" ref="teamSection" aria-labelledby="project-team-h" class="card project-card">
				<h2 id="project-team-h" ref="teamHeading" tabindex="-1" class="h3">Who is on this</h2>
				<div v-for="allocation in team" :key="allocation.id" class="project-person">
					<span
						class="project-avatar"
						:class="allocation.role === 'reviewer' ? 'project-avatar-reviewer' : 'project-avatar-translator'"
					>
						{{ initials(allocation.translator.name) }}
					</span>
					<div class="project-person-text">
						<div class="project-person-name">{{ allocation.translator.name }}</div>
						<div class="project-person-role">{{ roleLine(allocation) }}</div>
					</div>
					<div v-if="editing && !project.archived_at" class="project-person-actions">
						<button
							v-if="allocation.is_proposed"
							type="button"
							class="btn"
							:disabled="changing.has(allocation.id)"
							@click="confirmAllocation(allocation)"
						>
							Confirm <span class="sr-only">{{ allocation.translator.name }}, {{ roleName(allocation) }}</span>
						</button>
						<button
							:id="`project-remove-${allocation.id}`"
							type="button"
							class="btn"
							:disabled="changing.has(allocation.id)"
							@click="removeAllocation(allocation)"
						>
							Remove <span class="sr-only">{{ allocation.translator.name }}, {{ roleName(allocation) }}</span>
						</button>
					</div>
				</div>
				<p v-if="team.length === 0" class="project-muted">No translator yet.</p>
				<div class="project-person">
					<span class="project-avatar">{{ initials(project.client.contact_name) }}</span>
					<div class="project-person-text">
						<div class="project-person-name">{{ project.client.contact_name }}</div>
						<div class="project-person-role">Client contact</div>
					</div>
				</div>
				<template v-if="!project.archived_at">
					<div>
						<button
							ref="changeButton"
							type="button"
							class="project-change"
							:aria-expanded="editing ? 'true' : 'false'"
							@click="toggleEditor"
						>
							Change allocation
						</button>
					</div>
					<div v-if="editing" class="project-editor">
						<div v-if="translatorsFailed" class="project-editor-message">
							<p role="alert" class="project-alert">Translators could not be loaded. Nothing was lost.</p>
							<div>
								<button type="button" class="btn btn-primary" @click="loadTranslators">Try again</button>
							</div>
						</div>
						<p v-else-if="translators && translators.length === 0" class="project-no-translators">
							No translators yet.
							<RouterLink to="/translators/new" class="project-link">Add translator</RouterLink>
						</p>
						<form
							v-else-if="translators"
							aria-labelledby="project-add-h"
							class="project-add"
							novalidate
							@submit.prevent="addPerson"
						>
							<h3 id="project-add-h" class="project-add-heading">Add a person</h3>
							<div class="project-field">
								<label for="project-add-person" class="field-label">Person</label>
								<select
									id="project-add-person"
									ref="personSelect"
									v-model="form.translator_id"
									class="field"
									:aria-invalid="errors.translator_id ? 'true' : undefined"
									:aria-describedby="errors.translator_id ? 'project-add-person-error' : undefined"
								>
									<option value="">Choose a person</option>
									<option v-for="translator in translators" :key="translator.id" :value="translator.id">
										{{ translator.name }}
									</option>
								</select>
								<p v-if="errors.translator_id" id="project-add-person-error" class="project-error">
									{{ errors.translator_id }}
								</p>
							</div>
							<div class="project-field">
								<label for="project-add-role" class="field-label">Role</label>
								<select id="project-add-role" v-model="form.role" class="field">
									<option value="translator">Translator</option>
									<option value="reviewer">Reviewer</option>
								</select>
							</div>
							<div class="project-dates">
								<div class="project-field">
									<label for="project-add-from" class="field-label">From</label>
									<input
										id="project-add-from"
										v-model="form.start_date"
										class="field project-date"
										type="date"
										:aria-invalid="errors.start_date ? 'true' : undefined"
										:aria-describedby="errors.start_date ? 'project-add-from-error' : undefined"
									/>
									<p v-if="errors.start_date" id="project-add-from-error" class="project-error">
										{{ errors.start_date }}
									</p>
								</div>
								<div class="project-field">
									<label for="project-add-to" class="field-label">To</label>
									<input
										id="project-add-to"
										v-model="form.end_date"
										class="field project-date"
										type="date"
										:aria-invalid="errors.end_date ? 'true' : undefined"
										:aria-describedby="errors.end_date ? 'project-add-to-error' : undefined"
									/>
									<p v-if="errors.end_date" id="project-add-to-error" class="project-error">
										{{ errors.end_date }}
									</p>
								</div>
							</div>
							<label class="project-proposed">
								<input v-model="form.is_proposed" type="checkbox" class="project-step-box" />
								<span>Proposed, not yet confirmed</span>
							</label>
							<div>
								<button type="submit" class="btn btn-primary" :disabled="changing.has('add')">Add</button>
							</div>
						</form>
						<div>
							<button type="button" class="btn" @click="closeEditor">Done</button>
						</div>
					</div>
					<p v-if="changeFailed" role="alert" class="project-alert">
						Your changes were not saved. Nothing was lost. Try again.
					</p>
				</template>
			</section>

			<section id="details" aria-labelledby="project-details-h" class="card project-card">
				<h2 id="project-details-h" class="h3">Details</h2>
				<dl class="project-details">
					<dt>Client</dt>
					<dd>{{ project.client.name }}</dd>
					<dt>Languages</dt>
					<dd>{{ longPairLabel(project.source_language, project.target_language) }}</dd>
					<dt>Document type</dt>
					<dd>{{ documentTypeLabels[project.document_type] }}</dd>
					<template v-if="project.word_count !== null">
						<dt>Words</dt>
						<dd>{{ project.word_count.toLocaleString("en-GB") }}</dd>
					</template>
					<dt>Glossary</dt>
					<dd>{{ project.client.has_glossary ? "Supplied by client" : "None yet" }}</dd>
					<dt>Deadline</dt>
					<dd>{{ formatDate(project.due_date) }}</dd>
				</dl>
			</section>

			<section id="notes" aria-labelledby="project-notes-h" class="card project-card project-notes">
				<h2 id="project-notes-h" class="h3">Notes</h2>
				<p class="project-notes-text">{{ project.notes ?? "No notes yet." }}</p>
			</section>
		</div>

		<section id="archive" aria-label="Archive this project" class="project-archive">
			<p v-if="project.archived_at" ref="archivedLine" tabindex="-1" class="project-archived">
				Archived. Find it under the Archived filter on Projects.
			</p>
			<ArchiveControl
				v-else
				idle-text="Hide this project from the lists. You can bring it back from the Archived filter."
				label="Archive project"
				:name="project.title"
				:archive="archiveProject"
			/>
		</section>
	</template>
</template>

<style scoped>
.project-message {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.project-muted {
	margin: 0;
	color: var(--color-muted);
}

.project-alert {
	margin: 0;
	padding: 10px 14px;
	border-radius: var(--radius-field);
	background: var(--color-attention-tint);
	color: var(--color-attention-ink);
}

.project-email-error {
	display: flex;
	flex-direction: column;
	gap: 2px;
	padding: 10px 14px;
	border-radius: var(--radius-field);
	background: var(--color-attention-tint);
	color: var(--color-attention-ink);
}

.project-email-error div {
	margin-top: 8px;
}

.project-breadcrumb {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0 8px;
	color: var(--color-muted);
	font-size: 13px;
}

.project-breadcrumb a {
	display: inline-flex;
	align-items: center;
	min-height: var(--touch-target);
}

.project-breadcrumb a:hover {
	color: var(--color-primary);
}

.project-breadcrumb-current {
	color: var(--color-ink);
}

.project-header {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-end;
	justify-content: space-between;
	gap: 20px;
}

.project-heading {
	display: flex;
	flex-direction: column;
	gap: 12px;
	min-width: 0;
}

.project-chips {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}

.project-words {
	margin-left: 6px;
	color: var(--color-muted);
	font-size: 13px;
}

.project-now {
	display: flex;
	flex-direction: column;
	gap: 24px;
}

.project-stages {
	display: flex;
	align-items: center;
	gap: 12px;
	margin: 0;
	padding: 0;
	overflow-x: auto;
	list-style: none;
}

/* Relative, so the hidden state text stays inside the scrolling list and never widens the page. */
.project-stage {
	position: relative;
	display: flex;
	flex: 1 1 140px;
	align-items: center;
	gap: 12px;
}

/* At the item's left edge, so the last item's hidden text cannot overflow the list by a pixel. */
.project-stage .sr-only {
	left: 0;
}

.project-stage:last-child {
	flex: 0 0 auto;
}

.project-stage-dot {
	box-sizing: border-box;
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 24px;
	border: 2px solid var(--color-line);
	border-radius: 50%;
	background: var(--color-line);
	color: var(--color-duck-ink);
}

.project-stage-label {
	color: var(--color-muted);
	font-size: 13px;
	white-space: nowrap;
}

.project-stage-line {
	flex: 1 1 24px;
	min-width: 16px;
	height: 2px;
	border-radius: 2px;
	background: var(--color-line);
}

.project-stage-done .project-stage-dot,
.project-stage-done .project-stage-line {
	border-color: var(--color-duck-border);
	background: var(--color-duck-border);
}

.project-stage-done .project-stage-label,
.project-stage-current .project-stage-label {
	color: var(--color-ink);
}

.project-stage-current .project-stage-dot {
	border-color: var(--color-primary);
	background: var(--color-surface);
}

.project-stage-current .project-stage-label {
	font-weight: 600;
}

.project-now-body {
	display: flex;
	flex-wrap: wrap;
	gap: 24px 40px;
}

.project-now-column {
	display: flex;
	flex: 1 1 280px;
	flex-direction: column;
	gap: 8px;
	min-width: 0;
}

.project-step {
	box-sizing: border-box;
	display: flex;
	align-items: flex-start;
	gap: 12px;
	min-height: var(--touch-target);
	padding-top: 8px;
	cursor: pointer;
}

.project-step-box {
	flex: none;
	width: 20px;
	height: 20px;
	margin: 2px 0 0;
	accent-color: var(--color-primary);
}

.project-step-label {
	display: block;
	font-weight: 500;
}

.project-step-date {
	color: var(--color-muted);
	font-size: 12px;
}

.project-waiting {
	display: flex;
	flex-direction: column;
	gap: 8px;
	min-width: 0;
	margin: 8px 0 0;
	padding: 0;
	border: 0;
}

.project-waiting-legend {
	padding: 0;
}

.project-attention {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px 12px;
	padding: 12px 14px;
	border-radius: 12px;
	background: var(--color-attention-tint);
	color: var(--color-attention-ink);
}

.project-attention > span {
	flex: 1 1 200px;
	min-width: 0;
}

.project-attention-link {
	display: inline-flex;
	align-items: center;
	min-height: var(--touch-target);
	color: var(--color-attention-ink);
	font-size: 13px;
	font-weight: 500;
	text-decoration: underline;
}

.project-nothing {
	margin: 0;
	padding-top: 8px;
	color: var(--color-nav-ink);
}

.project-cards {
	display: flex;
	flex-wrap: wrap;
	align-items: stretch;
	gap: 24px;
}

.project-card {
	display: flex;
	flex: 1 1 280px;
	flex-direction: column;
	gap: 8px;
	min-width: 0;
}

.project-person {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	padding: 8px 0;
}

.project-avatar {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 36px;
	height: 36px;
	border-radius: 50%;
	background: var(--color-neutral-tint);
	color: var(--color-nav-ink);
	font-size: 12px;
	font-weight: 600;
}

.project-avatar-translator {
	background: var(--color-duck-tint);
	color: var(--color-duck-ink);
}

.project-avatar-reviewer {
	background: var(--color-lavender-tint-strong);
	color: var(--color-lavender-ink);
}

.project-person-text {
	flex: 1 1 0;
	min-width: 0;
}

.project-person-name {
	font-weight: 500;
}

.project-person-role {
	color: var(--color-muted);
	font-size: 12px;
}

.project-person-actions {
	display: flex;
	flex-wrap: wrap;
	flex-basis: 100%;
	gap: 8px;
	/* On its own line, under the name: the avatar's width plus the row gap. */
	padding-left: 48px;
}

/* Narrower than .btn, so Confirm and Remove fit side by side in the desktop card. */
.project-person-actions .btn {
	padding: 0 14px;
}

.project-change {
	display: inline-flex;
	align-items: center;
	min-height: var(--touch-target);
	padding: 0;
	border: 0;
	background: none;
	color: var(--color-primary);
	font-size: 13px;
	font-weight: 500;
	cursor: pointer;
}

.project-editor,
.project-add,
.project-editor-message {
	display: flex;
	flex-direction: column;
	gap: 14px;
}

.project-editor-message {
	gap: 8px;
}

.project-add-heading {
	margin: 0;
	font-size: 14px;
	font-weight: 600;
}

.project-field {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.project-dates {
	display: flex;
	flex-wrap: wrap;
	gap: 14px;
}

.project-dates > .project-field {
	flex: 1 1 140px;
	min-width: 0;
}

/* The date picker button inside the field takes focus without matching :focus-visible. */
.project-date:focus-within {
	outline: var(--focus-ring-width) solid var(--focus-ring-color);
	outline-offset: 2px;
}

.project-proposed {
	display: flex;
	align-items: center;
	gap: 12px;
	min-height: var(--touch-target);
	cursor: pointer;
}

.project-proposed .project-step-box {
	margin: 0;
}

.project-error {
	margin: 0;
	color: var(--color-attention-ink);
	font-size: 13px;
}

.project-no-translators {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0 8px;
	margin: 0;
	color: var(--color-muted);
	font-size: 13px;
}

.project-link {
	display: inline-flex;
	align-items: center;
	min-height: var(--touch-target);
	color: var(--color-primary);
	font-weight: 500;
}

.project-details {
	display: grid;
	grid-template-columns: auto 1fr;
	gap: 10px 16px;
	margin: 0;
	font-size: 13px;
}

.project-details dt {
	color: var(--color-muted);
}

.project-details dd {
	margin: 0;
	text-align: right;
	overflow-wrap: anywhere;
}

.project-notes {
	border-color: var(--color-blue-tint-strong);
	background: var(--color-blue-tint);
	color: var(--color-blue-ink);
}

.project-notes-text {
	margin: 0;
	white-space: pre-line;
}

.project-archive {
	padding: 4px 4px 0;
}

.project-archived {
	margin: 0;
	color: var(--color-muted);
	font-size: 13px;
}

/* Section link targets clear the page top, and the sticky top bar on phones. */
section[id] {
	scroll-margin-top: 24px;
}

@media (max-width: 899px) {
	section[id] {
		scroll-margin-top: 72px;
	}
}
</style>
