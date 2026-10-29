<script setup lang="ts">
import type { QueryData } from "@supabase/supabase-js";
import { computed, nextTick, ref } from "vue";
import ArchiveControl from "../components/ArchiveControl.vue";
import { rangeText, timelineBars, timelineWindow } from "../lib/allocations";
import { archiveRow } from "../lib/archive";
import { type DocumentType, documentTypeLabels } from "../lib/projects";
import { supabase } from "../lib/supabase";
import {
	activeProjectCount,
	initials,
	introLine,
	loadLabel,
	pairsLabel,
	specialismLabel,
} from "../lib/translators";

function translatorsQuery() {
	return supabase
		.from("translators")
		.select(
			"id, name, language_pairs, specialisms, availability, allocations (project_id, role, start_date, end_date, is_proposed, projects (title, document_type, archived_at))",
		)
		.is("archived_at", null)
		.order("name");
}

type Translator = QueryData<ReturnType<typeof translatorsQuery>>[number];

const translators = ref<Translator[]>([]);
const loading = ref(true);
const loadFailed = ref(false);
const archivedName = ref("");
const archivedStatus = ref<HTMLElement>();

// Today's local date as YYYY-MM-DD, to compare with allocation end dates.
const now = new Date();
const today = [
	now.getFullYear(),
	String(now.getMonth() + 1).padStart(2, "0"),
	String(now.getDate()).padStart(2, "0"),
].join("-");
const days = timelineWindow(today);

async function load() {
	loading.value = true;
	loadFailed.value = false;
	const { data, error } = await translatorsQuery();
	loading.value = false;
	if (error) {
		loadFailed.value = true;
		return;
	}
	translators.value = data;
}

load();

function archiveLine(count: number): string {
	const projects =
		count === 1 ? "1 active project" : `${count} active projects`;
	return `To archive this translator, finish or archive their ${projects} first. Archiving hides a translator from the lists and keeps their history.`;
}

async function archiveTranslator(translator: Translator): Promise<boolean> {
	if (!(await archiveRow("translators", translator.id))) return false;
	translators.value = translators.value.filter((t) => t.id !== translator.id);
	archivedName.value = translator.name;
	await nextTick();
	archivedStatus.value?.focus();
	return true;
}

const avatarColours = ["lavender", "duck", "blue", "neutral"];

function avatarClass(index: number): string {
	return `translators-avatar-${avatarColours[index % avatarColours.length]}`;
}

const timeline = computed(() =>
	translators.value.map((translator) => ({
		translator,
		bars: timelineBars(days, translator.allocations),
	})),
);

// Business and other share the grey; the wireframe has no colour for other.
const barColours: Record<DocumentType, string> = {
	legal: "legal",
	technical: "technical",
	real_estate: "real-estate",
	business: "business",
	other: "business",
};

const legend = [
	{ colour: "legal", label: "Legal" },
	{ colour: "technical", label: "Technical" },
	{ colour: "real-estate", label: "Real estate" },
	{ colour: "business", label: "Business and other" },
];
</script>

<template>
	<header class="translators-header">
		<div>
			<h1 class="h1">Translators</h1>
			<p v-if="translators.length > 0" class="translators-intro">{{ introLine(translators) }}</p>
		</div>
		<RouterLink to="/translators/new" class="btn btn-primary">Add translator</RouterLink>
	</header>

	<p v-if="archivedName" ref="archivedStatus" role="status" tabindex="-1" class="translators-archived">
		“{{ archivedName }}” is archived. Nothing was deleted.
	</p>

	<div v-if="loadFailed" class="card translators-message">
		<p role="alert" class="translators-error">Translators could not be loaded. Nothing was lost.</p>
		<div>
			<button type="button" class="btn" @click="load">Try again</button>
		</div>
	</div>

	<div v-else-if="!loading && translators.length === 0" class="card translators-message">
		<h2 class="h3">No translators yet</h2>
		<p class="translators-muted">Add the people you work with so you can allocate them to projects.</p>
		<div>
			<RouterLink to="/translators/new" class="btn btn-primary">Add translator</RouterLink>
		</div>
	</div>

	<section v-else-if="!loading" aria-label="People" class="translators-people">
		<article
			v-for="(translator, index) in translators"
			:key="translator.id"
			class="card translators-card"
		>
			<div class="translators-who">
				<span class="translators-avatar" :class="avatarClass(index)" aria-hidden="true">
					{{ initials(translator.name) }}
				</span>
				<div class="translators-who-text">
					<h2 class="translators-name">{{ translator.name }}</h2>
					<div v-if="pairsLabel(translator.language_pairs)" class="translators-pairs">
						{{ pairsLabel(translator.language_pairs) }}
					</div>
				</div>
			</div>
			<div v-if="translator.specialisms.length > 0" class="translators-specialisms">
				<span
					v-for="specialism in translator.specialisms"
					:key="specialism"
					class="chip translators-specialism"
				>
					{{ specialismLabel(specialism) }}
				</span>
			</div>
			<div class="translators-status">
				<span v-if="translator.availability" class="chip chip-blue translators-availability">
					{{ translator.availability }}
				</span>
				<span class="translators-load">{{ loadLabel(activeProjectCount(translator, today)) }}</span>
			</div>
			<div class="translators-archive">
				<p v-if="activeProjectCount(translator, today) > 0" class="translators-archive-line">
					{{ archiveLine(activeProjectCount(translator, today)) }}
				</p>
				<ArchiveControl
					v-else
					idle-text="Archiving hides a translator from the lists and keeps their history."
					label="Archive translator"
					:name="translator.name"
					:archive="() => archiveTranslator(translator)"
					name-in-buttons
				/>
			</div>
		</article>
		<RouterLink to="/translators/new" class="translators-add">Add a translator</RouterLink>
	</section>

	<section
		v-if="!loading && !loadFailed && translators.length > 0"
		id="allocation"
		aria-labelledby="allocation-heading"
		class="card allocation"
	>
		<div>
			<h2 id="allocation-heading" class="h2">Allocation, next two weeks</h2>
			<p class="allocation-muted">
				{{ rangeText(days[0].date, days[days.length - 1].date) }}, working days. The dashed bar is a proposal, not yet confirmed.
			</p>
		</div>
		<div class="allocation-scroll" role="region" aria-label="Allocation timeline" tabindex="0">
			<div class="allocation-grid">
				<div class="allocation-row" aria-hidden="true">
					<div class="allocation-who"></div>
					<div class="allocation-columns">
						<div v-for="day in days" :key="day.date" class="allocation-day">
							<div>{{ day.weekday }}</div>
							<div class="allocation-day-label">{{ day.label }}</div>
						</div>
					</div>
				</div>
				<ul class="allocation-list">
					<li
						v-for="({ translator, bars }, index) in timeline"
						:key="translator.id"
						class="allocation-row allocation-person"
					>
						<div class="allocation-who">
							<span class="allocation-avatar" :class="avatarClass(index)" aria-hidden="true">
								{{ initials(translator.name) }}
							</span>
							<span class="allocation-name">{{ translator.name }}</span>
						</div>
						<ul class="allocation-list allocation-columns allocation-bars">
							<li
								v-for="(bar, barIndex) in bars"
								:key="barIndex"
								class="allocation-bar"
								:class="[`allocation-bar-${barColours[bar.documentType]}`, { 'allocation-bar-proposed': bar.proposed }]"
								:style="{ gridColumn: `${bar.start} / ${bar.end + 1}`, gridRow: bar.lane }"
							>{{ bar.label }}<span class="sr-only">, {{ documentTypeLabels[bar.documentType] }}, {{ rangeText(bar.startDate, bar.endDate) }}</span></li>
						</ul>
					</li>
				</ul>
			</div>
		</div>
		<p v-if="timeline.every((row) => row.bars.length === 0)" class="allocation-muted">
			Nothing is allocated in these two weeks.
		</p>
		<ul class="allocation-list allocation-legend">
			<li v-for="item in legend" :key="item.colour" class="allocation-legend-item">
				<span class="allocation-swatch" :class="`allocation-bar-${item.colour}`" aria-hidden="true"></span>
				{{ item.label }}
			</li>
		</ul>
	</section>
</template>

<style scoped>
.translators-header {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-end;
	justify-content: space-between;
	gap: 20px;
}

.translators-intro {
	max-width: 52ch;
	margin: 8px 0 0;
	color: var(--color-muted);
	font-size: 16px;
}

.translators-archived {
	margin: 0;
	color: var(--color-muted);
}

.translators-message {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.translators-error {
	margin: 0;
	padding: 10px 14px;
	border-radius: var(--radius-field);
	background: var(--color-attention-tint);
	color: var(--color-attention-ink);
}

.translators-muted {
	margin: 0;
	color: var(--color-muted);
}

.translators-people {
	display: flex;
	flex-wrap: wrap;
	gap: 20px;
}

.translators-card,
.translators-add {
	flex: 1 1 240px;
	min-width: 0;
}

.translators-card {
	display: flex;
	flex-direction: column;
	gap: 14px;
}

.translators-who {
	display: flex;
	align-items: center;
	gap: 14px;
}

.translators-who-text {
	min-width: 0;
}

.translators-avatar {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 48px;
	height: 48px;
	border-radius: 50%;
	font-size: 15px;
	font-weight: 600;
}

.translators-avatar-lavender {
	background: var(--color-lavender-tint-strong);
	color: var(--color-lavender-ink);
}

.translators-avatar-duck {
	background: var(--color-duck-tint);
	color: var(--color-duck-ink);
}

.translators-avatar-blue {
	background: var(--color-blue-tint-strong);
	color: var(--color-blue-ink);
}

.translators-avatar-neutral {
	background: var(--color-neutral-tint);
	color: var(--color-nav-ink);
}

.translators-name {
	margin: 0;
	font-family: var(--font-heading);
	font-size: 19px;
	font-weight: 500;
	overflow-wrap: anywhere;
}

.translators-pairs {
	color: var(--color-muted);
	font-size: 13px;
}

.translators-specialisms {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}

.translators-specialism {
	padding: 2px 8px;
	font-size: 11px;
	font-weight: 500;
}

.translators-status {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}

.translators-availability {
	min-width: 0;
	max-width: 100%;
	box-sizing: border-box;
	white-space: normal;
	overflow-wrap: anywhere;
}

.translators-load {
	color: var(--color-muted);
	font-size: 12px;
}

.translators-archive {
	padding-top: 16px;
	border-top: 1px solid var(--color-line);
}

.translators-archive-line {
	margin: 0;
	color: var(--color-muted);
	font-size: 13px;
}

.translators-add {
	display: flex;
	align-items: center;
	justify-content: center;
	box-sizing: border-box;
	min-height: 168px;
	padding: 24px;
	border: 1px dashed var(--color-muted);
	border-radius: var(--radius-card);
	color: var(--color-nav-ink);
	font-size: 14px;
	font-weight: 500;
	text-align: center;
}

.allocation {
	display: flex;
	flex-direction: column;
	gap: 16px;
	min-width: 0;
}

.allocation-muted {
	margin: 4px 0 0;
	color: var(--color-muted);
	font-size: 13px;
}

/* Relative, so the bars' visually hidden text stays inside the scroll box. */
.allocation-scroll {
	position: relative;
	overflow-x: auto;
}

.allocation-grid {
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 820px;
}

.allocation-list {
	margin: 0;
	padding: 0;
	list-style: none;
}

.allocation-row {
	display: flex;
	align-items: flex-end;
	gap: 16px;
}

.allocation-person {
	align-items: center;
	padding: 10px 0;
	border-bottom: 1px solid var(--color-line);
}

.allocation-who {
	display: flex;
	flex: none;
	align-items: center;
	gap: 10px;
	width: 160px;
}

.allocation-avatar {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 28px;
	height: 28px;
	border-radius: 50%;
	font-size: 10px;
	font-weight: 600;
}

.allocation-name {
	min-width: 0;
	font-weight: 500;
	overflow-wrap: anywhere;
}

.allocation-columns {
	display: grid;
	flex: 1 1 auto;
	grid-template-columns: repeat(10, minmax(0, 1fr));
	gap: 6px;
	min-width: 0;
}

.allocation-bars {
	grid-auto-rows: 30px;
}

.allocation-day {
	padding-bottom: 6px;
	border-bottom: 1px solid var(--color-line);
	color: var(--color-muted);
	font-size: 12px;
	text-align: center;
}

.allocation-day-label {
	color: var(--color-nav-ink);
	font-weight: 600;
}

.allocation-bar {
	box-sizing: border-box;
	padding: 0 10px;
	border: 1.5px solid transparent;
	border-radius: 8px;
	overflow: hidden;
	font-size: 12px;
	font-weight: 500;
	line-height: 27px;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.allocation-bar-legal {
	background: var(--color-bar-legal);
	color: var(--color-bar-legal-ink);
}

.allocation-bar-technical {
	background: var(--color-bar-technical);
	color: var(--color-bar-technical-ink);
}

.allocation-bar-real-estate {
	background: var(--color-bar-real-estate);
	color: var(--color-bar-real-estate-ink);
}

.allocation-bar-business {
	background: var(--color-bar-business);
	color: var(--color-bar-business-ink);
}

.allocation-bar.allocation-bar-proposed {
	border: 1.5px dashed var(--color-bar-proposed-border);
	background: var(--color-surface);
}

.allocation-legend {
	display: flex;
	flex-wrap: wrap;
	gap: 16px;
	color: var(--color-muted);
	font-size: 12px;
}

.allocation-legend-item {
	display: inline-flex;
	align-items: center;
	gap: 6px;
}

.allocation-swatch {
	width: 10px;
	height: 10px;
	border-radius: 3px;
}
</style>
