<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { localDate } from "../lib/allocations";
import {
	type FeedbackEntry,
	type FeedbackFilter,
	type FeedbackForm,
	feedbackColumns,
	feedbackCounts,
	feedbackFormSchema,
	feedbackSourceLabels,
	feedbackStatusLabels,
	filterFeedback,
} from "../lib/feedback";
import { formatDate } from "../lib/projects";
import { supabase } from "../lib/supabase";

// The Feedback log card on Project detail. The page owns the entries; this card saves them.
const props = defineProps<{ projectId: string }>();
const entries = defineModel<FeedbackEntry[]>("entries", { required: true });

const filterLabels: Record<FeedbackFilter, string> = {
	all: "All",
	...feedbackStatusLabels,
};
const sourceChipClasses: Record<FeedbackEntry["source"], string> = {
	reviewer: "chip chip-lavender",
	client: "chip chip-duck",
};
const statusChipClasses: Record<FeedbackEntry["status"], string> = {
	open: "chip chip-attention",
	applied: "chip chip-duck",
};

const filter = ref<FeedbackFilter>("all");
const form = ref<FeedbackForm>({ body: "", source: "reviewer" });
const bodyError = ref<string>();
const logging = ref(false);
// Ids of the entries whose status is being saved.
const updating = ref(new Set<string>());
const saveFailed = ref(false);
const heading = ref<HTMLElement>();
const bodyInput = ref<HTMLInputElement>();

const counts = computed(() => feedbackCounts(entries.value));
const shown = computed(() => filterFeedback(entries.value, filter.value));

function entryDate(entry: FeedbackEntry): string {
	return formatDate(localDate(new Date(entry.created_at)));
}

async function log() {
	const result = feedbackFormSchema.safeParse(form.value);
	if (!result.success) {
		bodyError.value = result.error.issues[0].message;
		await nextTick();
		bodyInput.value?.focus();
		return;
	}
	bodyError.value = undefined;
	const focused = document.activeElement as HTMLElement | null;
	logging.value = true;
	const { data, error } = await supabase
		.from("feedback_entries")
		.insert({ ...result.data, project_id: props.projectId })
		.select(feedbackColumns)
		.single();
	logging.value = false;
	saveFailed.value = Boolean(error);
	await nextTick();
	if (error) {
		// Disabling Log while it saved dropped its focus; give it back for a retry.
		focused?.focus();
		return;
	}
	entries.value = [...entries.value, data];
	form.value.body = "";
	bodyInput.value?.focus();
}

async function toggleStatus(entry: FeedbackEntry, event: Event) {
	const button = event.currentTarget as HTMLButtonElement;
	updating.value.add(entry.id);
	const { data, error } = await supabase
		.from("feedback_entries")
		.update({ status: entry.status === "open" ? "applied" : "open" })
		.eq("id", entry.id)
		.select(feedbackColumns)
		.single();
	updating.value.delete(entry.id);
	saveFailed.value = Boolean(error);
	if (!error) {
		entries.value = entries.value.map((row) =>
			row.id === data.id ? data : row,
		);
	}
	await nextTick();
	if (shown.value.some((row) => row.id === entry.id)) button.focus();
	else heading.value?.focus();
}
</script>

<template>
	<section id="feedback" aria-labelledby="feedback-h" class="card feedback">
		<div class="feedback-header">
			<h2 id="feedback-h" ref="heading" tabindex="-1" class="h2">Feedback log</h2>
			<div role="group" aria-label="Filter feedback" class="feedback-filters">
				<button
					v-for="(label, option) in filterLabels"
					:key="option"
					type="button"
					class="btn feedback-filter"
					:aria-pressed="filter === option ? 'true' : 'false'"
					@click="filter = option"
				>
					{{ label }} {{ counts[option] }}
				</button>
			</div>
		</div>

		<form class="feedback-add" novalidate @submit.prevent="log">
			<input
				ref="bodyInput"
				v-model="form.body"
				type="text"
				class="field feedback-body"
				aria-label="Feedback to log"
				placeholder="Add feedback from a draft"
				:aria-invalid="bodyError ? 'true' : undefined"
				:aria-describedby="bodyError ? 'feedback-body-error' : undefined"
			/>
			<select v-model="form.source" class="field feedback-source" aria-label="Feedback source">
				<option v-for="(label, source) in feedbackSourceLabels" :key="source" :value="source">
					{{ label }}
				</option>
			</select>
			<button type="submit" class="btn" :disabled="logging">Log</button>
			<p v-if="bodyError" id="feedback-body-error" class="feedback-error">{{ bodyError }}</p>
		</form>

		<p v-if="saveFailed" role="alert" class="feedback-alert">
			Your changes were not saved. Nothing was lost. Try again.
		</p>

		<div class="feedback-list">
			<article v-for="entry in shown" :key="entry.id" class="feedback-entry">
				<div class="feedback-when">
					<span class="feedback-date">{{ entryDate(entry) }}</span>
					<span v-if="entry.version" class="feedback-version">{{ entry.version }}</span>
				</div>
				<div class="feedback-main">
					<div class="feedback-meta">
						<span :class="sourceChipClasses[entry.source]">{{ feedbackSourceLabels[entry.source] }}</span>
						<span v-if="entry.person" class="feedback-person">{{ entry.person }}</span>
						<span v-if="entry.tag" class="feedback-tag">{{ entry.tag }}</span>
					</div>
					<p :id="`feedback-text-${entry.id}`" class="feedback-text">{{ entry.body }}</p>
				</div>
				<div class="feedback-status">
					<span :class="statusChipClasses[entry.status]">{{ feedbackStatusLabels[entry.status] }}</span>
					<button
						type="button"
						class="feedback-toggle"
						:aria-describedby="`feedback-text-${entry.id}`"
						:disabled="updating.has(entry.id)"
						@click="toggleStatus(entry, $event)"
					>
						{{ entry.status === "open" ? "Mark as applied" : "Mark as open" }}
					</button>
				</div>
			</article>
			<div v-if="entries.length === 0" class="feedback-empty">
				<p class="feedback-empty-title">No feedback yet</p>
				<p>Log comments from a draft here as they come in.</p>
			</div>
			<p v-else-if="shown.length === 0" class="feedback-none">Nothing here. Try another filter.</p>
		</div>
	</section>
</template>

<style scoped>
.feedback {
	display: flex;
	flex-direction: column;
	gap: 16px;
}

.feedback-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
}

.feedback-filters {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}

/* The Projects list's filter pills. */
.feedback-filter {
	padding: 0 14px;
	border-radius: var(--radius-chip);
	color: var(--color-nav-ink);
	font-size: 13px;
}

.feedback-filter[aria-pressed="true"],
.feedback-filter[aria-pressed="true"]:hover {
	border-color: var(--color-primary);
	background: var(--color-lavender-tint);
	color: var(--color-lavender-ink);
}

.feedback-add {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
}

.feedback-body {
	flex: 1 1 240px;
	min-width: 0;
}

.feedback-source {
	background: var(--color-surface);
}

.feedback-error {
	flex-basis: 100%;
	margin: 0;
	color: var(--color-attention-ink);
	font-size: 13px;
}

.feedback-alert {
	margin: 0;
	padding: 10px 14px;
	border-radius: var(--radius-field);
	background: var(--color-attention-tint);
	color: var(--color-attention-ink);
}

.feedback-list {
	display: flex;
	flex-direction: column;
}

.feedback-entry {
	display: flex;
	flex-wrap: wrap;
	gap: 8px 16px;
	padding: 18px 0;
	border-top: 1px solid var(--color-line);
}

.feedback-when {
	display: flex;
	flex: none;
	flex-direction: column;
	min-width: 76px;
}

.feedback-date {
	font-size: 13px;
	font-weight: 500;
	white-space: nowrap;
}

.feedback-version {
	color: var(--color-muted);
	font-size: 12px;
}

.feedback-main {
	display: flex;
	flex: 1 1 220px;
	flex-direction: column;
	gap: 8px;
	min-width: 0;
}

.feedback-meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}

.feedback-entry .chip {
	font-size: 11px;
}

.feedback-meta .chip {
	padding: 2px 8px;
}

.feedback-person {
	color: var(--color-nav-ink);
	font-size: 13px;
}

.feedback-tag {
	padding: 2px 8px;
	border: 1px solid var(--color-control-border);
	border-radius: var(--radius-chip);
	color: var(--color-nav-ink);
	font-size: 11px;
}

.feedback-text {
	margin: 0;
	overflow-wrap: anywhere;
}

/* Stays at the right edge when it wraps under the text on a phone. */
.feedback-status {
	display: flex;
	flex: none;
	flex-direction: column;
	align-items: flex-end;
	margin-left: auto;
}

/* The look of Change allocation. */
.feedback-toggle {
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

.feedback-toggle:disabled {
	opacity: 0.6;
	cursor: default;
}

.feedback-empty,
.feedback-none {
	margin: 0;
	padding: 18px 0 4px;
	border-top: 1px solid var(--color-line);
	color: var(--color-nav-ink);
}

.feedback-empty p {
	margin: 0;
}

.feedback-empty-title {
	color: var(--color-ink);
	font-weight: 500;
}
</style>
