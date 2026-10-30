<script setup lang="ts">
import type { QueryData } from "@supabase/supabase-js";
import { computed, ref } from "vue";
import NeedsYou from "../components/NeedsYou.vue";
import { localDate } from "../lib/allocations";
import { shortPairLabel } from "../lib/clients";
import { type FollowUpItem, refreshFollowUps } from "../lib/followUps";
import {
	barWidth,
	boardGroups,
	dateLine,
	firstRunSteps,
	greeting,
	movingSentence,
	needsSentence,
	workloadRows,
} from "../lib/overview";
import {
	type BoardColumn,
	documentTypeChipClasses,
	documentTypeLabels,
	isProjectActive,
} from "../lib/projects";
import { resolveSettings } from "../lib/settings";
import { supabase } from "../lib/supabase";
import { avatarColours, initials, loadLabel } from "../lib/translators";

function clientsQuery() {
	return supabase.from("clients").select("id").is("archived_at", null).limit(1);
}

function translatorsQuery() {
	return supabase
		.from("translators")
		.select(
			"id, name, language_pairs, specialisms, allocations (project_id, end_date, is_proposed, projects (archived_at))",
		)
		.is("archived_at", null)
		.order("name");
}

function projectsQuery() {
	return supabase
		.from("projects")
		.select(
			"id, title, source_language, target_language, document_type, due_date, archived_at, client:clients (name), allocations (id, role, is_proposed, start_date, translator:translators (name)), project_steps (milestone, completed_at), follow_ups (state)",
		)
		.is("archived_at", null);
}

type Translator = QueryData<ReturnType<typeof translatorsQuery>>[number];
type Project = QueryData<ReturnType<typeof projectsQuery>>[number];

const now = new Date();
const today = localDate(now);

const hasClient = ref(false);
const translators = ref<Translator[]>([]);
const projects = ref<Project[]>([]);
const followUps = ref<FollowUpItem[]>([]);
const settings = ref(resolveSettings(null));
const loading = ref(true);
const loadFailed = ref(false);

async function load() {
	loading.value = true;
	loadFailed.value = false;
	// The rule runs first, so the board's Follow up chips read the rows it wrote.
	const refreshed = await refreshFollowUps().catch(() => undefined);
	if (!refreshed) {
		loading.value = false;
		loadFailed.value = true;
		return;
	}
	const [clientRows, translatorRows, projectRows] = await Promise.all([
		clientsQuery(),
		translatorsQuery(),
		projectsQuery(),
	]);
	loading.value = false;
	if (clientRows.error || translatorRows.error || projectRows.error) {
		loadFailed.value = true;
		return;
	}
	followUps.value = refreshed.items;
	settings.value = refreshed.settings;
	hasClient.value = clientRows.data.length > 0;
	translators.value = translatorRows.data;
	projects.value = projectRows.data;
}

load();

const loaded = computed(() => !loading.value && !loadFailed.value);

const steps = computed(() =>
	firstRunSteps({
		client: hasClient.value,
		translator: translators.value.length > 0,
		project: projects.value.length > 0,
	}),
);

const firstRun = computed(() => steps.value.some((step) => !step.done));

const columns = computed(() => boardGroups(projects.value));

const introSentence = computed(() =>
	firstRun.value
		? "Three small steps and you are ready to start."
		: `${needsSentence(followUps.value.length)} ${movingSentence(projects.value.filter(isProjectActive).length)}`,
);

const workload = computed(() => workloadRows(translators.value, today));

const dotClasses: Record<BoardColumn, string> = {
	Intake: "overview-dot-grey",
	"In translation": "overview-dot-lavender",
	"In review": "overview-dot-duck",
	"With client": "overview-dot-blue",
	Delivered: "overview-dot-grey",
};

function avatarClass(index: number): string {
	return `overview-avatar-${avatarColours[index % avatarColours.length]}`;
}
</script>

<template>
	<header class="overview-header">
		<div>
			<p class="overview-date-line">{{ dateLine(now) }}</p>
			<h1 class="h1">{{ greeting(now) }}</h1>
			<p v-if="loaded" class="overview-intro">{{ introSentence }}</p>
		</div>
		<div v-if="loaded && !firstRun" class="overview-actions">
			<RouterLink to="/clients/new" class="btn">Add client</RouterLink>
			<RouterLink to="/projects/new" class="btn btn-primary">New project</RouterLink>
		</div>
	</header>

	<div v-if="loadFailed" class="card overview-message">
		<p role="alert" class="overview-error">Overview could not be loaded. Nothing was lost.</p>
		<div>
			<button type="button" class="btn btn-primary" @click="load">Try again</button>
		</div>
	</div>

	<section v-else-if="loaded && firstRun" aria-labelledby="start-h" class="card overview-start">
		<h2 id="start-h" class="h2">Getting started</h2>
		<p class="overview-muted overview-start-note">This list goes away once all three are done.</p>
		<ol class="overview-list">
			<li v-for="(step, index) in steps" :key="step.to">
				<RouterLink :to="step.to" class="overview-step">
					<span class="overview-step-mark" :class="{ 'overview-step-done': step.done }">
						<svg
							v-if="step.done"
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
						<template v-else>{{ index + 1 }}</template>
					</span>
					<span class="overview-step-text">
						<span class="overview-step-label">{{ step.label }}</span>
						<span class="overview-muted overview-step-note">{{ step.note }}</span>
					</span>
					<span class="overview-step-action" :class="{ 'overview-step-action-done': step.done }">
						{{ step.done ? "Done" : "Start" }}
					</span>
				</RouterLink>
			</li>
		</ol>
	</section>

	<template v-else-if="loaded">
		<NeedsYou v-model:items="followUps" :settings="settings" />

		<section aria-labelledby="board-h" class="overview-board-section">
			<div class="overview-section-head">
				<h2 id="board-h" class="h2">Projects at a glance</h2>
				<RouterLink to="/projects" class="overview-link">View all</RouterLink>
			</div>
			<div class="overview-board-scroll" role="region" aria-label="Projects by stage" tabindex="0">
				<div class="overview-board">
					<section
						v-for="column in columns"
						:key="column.name"
						:aria-label="column.name"
						class="overview-column"
					>
						<div class="overview-column-head">
							<span class="overview-dot" :class="dotClasses[column.name]" aria-hidden="true"></span>
							<h3 class="overview-column-name">{{ column.name }}</h3>
							<span class="overview-column-count">{{ column.cards.length }}</span>
						</div>
						<article v-for="card in column.cards" :key="card.project.id" class="overview-card">
							<div class="overview-card-top">
								<span class="overview-small">{{ card.project.client.name }}</span>
								<span v-if="card.followUp" class="chip chip-attention overview-chip">Follow up</span>
							</div>
							<RouterLink :to="`/projects/${card.project.id}`" class="overview-card-title">
								{{ card.project.title }}
							</RouterLink>
							<div class="overview-chips">
								<span class="chip overview-chip overview-chip-plain">
									{{ shortPairLabel(card.project.source_language, card.project.target_language) }}
								</span>
								<span
									class="overview-chip overview-chip-plain"
									:class="documentTypeChipClasses[card.project.document_type]"
								>
									{{ documentTypeLabels[card.project.document_type] }}
								</span>
							</div>
							<div class="overview-track overview-progress" aria-hidden="true">
								<div class="overview-fill" :style="{ width: barWidth(card.doneCount, 6) }"></div>
							</div>
							<span class="sr-only">{{ card.doneCount }} of 6 stages done</span>
							<div class="overview-card-foot">
								<div class="overview-people">
									<template v-if="card.team.length > 0">
										<span
											v-for="allocation in card.team.slice(0, 2)"
											:key="allocation.id"
											class="overview-person-avatar"
											:class="allocation.role === 'reviewer' ? 'overview-person-reviewer' : 'overview-person-translator'"
											aria-hidden="true"
										>
											{{ initials(allocation.translator.name) }}
										</span>
										<span v-if="card.team.length > 2" class="overview-more" aria-hidden="true">
											+{{ card.team.length - 2 }}
										</span>
										<span class="sr-only">
											{{ card.team.map((allocation) => allocation.translator.name).join(", ") }}
										</span>
									</template>
									<span v-else class="overview-unassigned">Unassigned</span>
								</div>
								<span class="overview-small overview-card-date">{{ card.date }}</span>
							</div>
						</article>
					</section>
				</div>
			</div>
		</section>

		<section aria-labelledby="team-h" class="card overview-team">
			<div class="overview-section-head">
				<h2 id="team-h" class="h2">Who is on what</h2>
				<RouterLink to="/translators" class="overview-link">Translators</RouterLink>
			</div>
			<p class="overview-muted overview-team-note">Current workload</p>
			<ul class="overview-list">
				<li v-for="(row, index) in workload" :key="row.translator.id" class="overview-member">
					<span class="overview-avatar" :class="avatarClass(index)" aria-hidden="true">
						{{ initials(row.translator.name) }}
					</span>
					<div class="overview-member-text">
						<div class="overview-member-name">{{ row.translator.name }}</div>
						<div v-if="row.line" class="overview-small">{{ row.line }}</div>
					</div>
					<div class="overview-load">
						<div class="overview-track overview-load-track" aria-hidden="true">
							<div class="overview-fill" :style="{ width: row.width }"></div>
						</div>
						<span class="overview-small">{{ loadLabel(row.count) }}</span>
					</div>
				</li>
			</ul>
		</section>
	</template>
</template>

<style scoped>
.overview-header {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-end;
	justify-content: space-between;
	gap: 20px;
}

.overview-date-line {
	margin: 0 0 6px;
	color: var(--color-muted);
	font-size: 13px;
}

.overview-intro {
	max-width: 52ch;
	margin: 8px 0 0;
	color: var(--color-muted);
	font-size: 16px;
}

.overview-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
}

.overview-message {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.overview-error {
	margin: 0;
	padding: 10px 14px;
	border-radius: var(--radius-field);
	background: var(--color-attention-tint);
	color: var(--color-attention-ink);
}

.overview-muted {
	margin: 0;
	color: var(--color-muted);
	font-size: 13px;
}

.overview-small {
	color: var(--color-muted);
	font-size: 12px;
}

.overview-list {
	margin: 0;
	padding: 0;
	list-style: none;
}

.overview-start {
	display: flex;
	flex-direction: column;
	gap: 4px;
	max-width: 720px;
}

.overview-start-note {
	margin-bottom: 12px;
}

.overview-step {
	box-sizing: border-box;
	display: flex;
	align-items: center;
	gap: 14px;
	min-height: var(--touch-target);
	padding: 14px 0;
	border-top: 1px solid var(--color-line);
}

.overview-step-mark {
	box-sizing: border-box;
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 28px;
	height: 28px;
	border: 2px solid var(--color-dot-lavender);
	border-radius: 50%;
	background: var(--color-surface);
	color: var(--color-lavender-ink);
	font-size: 12px;
	font-weight: 600;
}

.overview-step-done {
	border-color: var(--color-duck-border);
	background: var(--color-duck-border);
	color: var(--color-duck-ink);
}

.overview-step-text {
	flex: 1 1 auto;
	min-width: 0;
}

.overview-step-label,
.overview-step-note {
	display: block;
}

.overview-step-label {
	font-weight: 500;
}

.overview-step-action {
	flex: none;
	color: var(--color-primary);
	font-size: 13px;
	font-weight: 500;
}

.overview-step-action-done {
	color: var(--color-muted);
}

.overview-section-head {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 12px;
}

.overview-link {
	box-sizing: border-box;
	display: inline-flex;
	align-items: center;
	min-height: var(--touch-target);
	color: var(--color-primary);
	font-size: 13px;
	font-weight: 500;
}

.overview-board-section {
	display: flex;
	flex-direction: column;
	gap: 16px;
	min-width: 0;
}

.overview-board-scroll {
	overflow-x: auto;
	padding-bottom: 4px;
}

.overview-board {
	display: grid;
	grid-template-columns: repeat(5, minmax(0, 1fr));
	gap: 14px;
	min-width: 1060px;
}

.overview-column {
	display: flex;
	flex-direction: column;
	gap: 12px;
	align-self: start;
	padding: 12px;
	border-radius: 18px;
	background: var(--color-board-ground);
}

.overview-column-head {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 2px 4px;
}

.overview-dot {
	flex: none;
	width: 8px;
	height: 8px;
	border-radius: 50%;
}

.overview-dot-grey {
	background: var(--color-dot-grey);
}

.overview-dot-lavender {
	background: var(--color-dot-lavender);
}

.overview-dot-duck {
	background: var(--color-dot-duck);
}

.overview-dot-blue {
	background: var(--color-dot-blue);
}

.overview-column-name {
	margin: 0;
	font-size: 13px;
	font-weight: 600;
}

.overview-column-count {
	margin-left: auto;
	color: var(--color-muted);
	font-size: 12px;
}

/* Relative, so the title's stretched link covers the card. */
.overview-card {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 10px;
	padding: 14px;
	border: 1px solid var(--color-line);
	border-radius: 14px;
	background: var(--color-surface);
}

.overview-card-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}

/* The padding gives the link itself a 44 px target; the negative margin keeps the card's spacing. */
.overview-card-title {
	padding: 12px 0;
	margin: -12px 0;
	color: var(--color-ink);
	font-size: 15px;
	font-weight: 500;
	line-height: 1.35;
}

.overview-card-title::after {
	content: "";
	position: absolute;
	inset: 0;
	border-radius: 14px;
}

.overview-card-title:hover {
	color: var(--color-primary);
}

.overview-card-title:focus-visible {
	outline: none;
}

.overview-card-title:focus-visible::after {
	outline: var(--focus-ring-width) solid var(--focus-ring-color);
	outline-offset: 2px;
}

.overview-chips {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
}

.overview-chip {
	padding: 2px 8px;
	font-size: 11px;
}

.overview-chip-plain {
	font-weight: 500;
}

.overview-track {
	overflow: hidden;
	border-radius: var(--radius-chip);
	background: var(--color-track);
}

.overview-progress {
	height: 4px;
}

.overview-fill {
	height: 100%;
	border-radius: var(--radius-chip);
	background: var(--color-primary);
}

/* The date drops below the people rather than breaking inside a narrow column. */
.overview-card-foot {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}

.overview-card-date {
	white-space: nowrap;
}

.overview-people {
	display: flex;
	align-items: center;
}

.overview-person-avatar {
	box-sizing: border-box;
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 26px;
	height: 26px;
	border-radius: 50%;
	font-size: 10px;
	font-weight: 600;
}

.overview-person-avatar + .overview-person-avatar {
	margin-left: -6px;
	border: 2px solid var(--color-surface);
}

.overview-person-translator {
	background: var(--color-duck-tint);
	color: var(--color-duck-ink);
}

.overview-person-reviewer {
	background: var(--color-lavender-tint-strong);
	color: var(--color-lavender-ink);
}

.overview-more {
	margin-left: 4px;
	color: var(--color-muted);
	font-size: 12px;
}

.overview-unassigned {
	padding: 3px 10px;
	border: 1px dashed var(--color-dashed-border);
	border-radius: var(--radius-chip);
	color: var(--color-nav-ink);
	font-size: 12px;
	font-weight: 500;
}

.overview-team {
	display: flex;
	flex-direction: column;
	gap: 4px;
}

.overview-team-note {
	margin-bottom: 8px;
}

.overview-member {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 12px 0;
	border-top: 1px solid var(--color-line);
}

.overview-avatar {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: 36px;
	height: 36px;
	border-radius: 50%;
	font-size: 12px;
	font-weight: 600;
}

.overview-avatar-lavender {
	background: var(--color-lavender-tint-strong);
	color: var(--color-lavender-ink);
}

.overview-avatar-duck {
	background: var(--color-duck-tint);
	color: var(--color-duck-ink);
}

.overview-avatar-blue {
	background: var(--color-blue-tint-strong);
	color: var(--color-blue-ink);
}

.overview-avatar-neutral {
	background: var(--color-neutral-tint);
	color: var(--color-nav-ink);
}

.overview-member-text {
	flex: 1 1 auto;
	min-width: 0;
}

.overview-member-name {
	font-weight: 500;
	overflow-wrap: anywhere;
}

.overview-load {
	display: flex;
	flex: none;
	flex-direction: column;
	align-items: flex-end;
	gap: 4px;
	width: 88px;
}

.overview-load-track {
	width: 100%;
	height: 6px;
}

@media (max-width: 899px) {
	.overview-board {
		grid-template-columns: repeat(5, 272px);
		min-width: 0;
	}
}
</style>
