<script setup lang="ts">
import { nextTick, ref } from "vue";
import {
	composeUrl,
	newTabAttrs,
	opensInNewTab,
	watchEmailApp,
	withSignOff,
} from "../lib/email";
import {
	type FollowUpItem,
	followUpColumns,
	needsYouCount,
	openedLabel,
	reasonLine,
	reminderPreview,
} from "../lib/followUps";
import type { ResolvedSettings } from "../lib/settings";
import { supabase } from "../lib/supabase";

// The Overview's Needs you card. The page owns the items; this card saves them.
const props = defineProps<{ settings: ResolvedSettings }>();
const items = defineModel<FollowUpItem[]>("items", { required: true });

const saveAlert = "Your changes were not saved. Nothing was lost. Try again.";
const copyAlert = "The text could not be copied. Nothing was lost. Try again.";
const emailAppAlert =
	"Your email app did not open. Some devices block email links. Use Copy text, then paste it into your email.";

const now = new Date();
// Ids of the items being saved, and each item's alert after a failed save or copy.
const saving = ref(new Set<string>());
const alerts = ref<Record<string, string>>({});
const copiedId = ref<string>();
const heading = ref<HTMLElement>();

function signedBody(item: FollowUpItem): string {
	return withSignOff(item.body, props.settings.sign_off);
}

function emailLink(item: FollowUpItem) {
	const provider = props.settings.email_provider;
	return {
		href: composeUrl(provider, {
			to: item.contact_email,
			subject: item.subject,
			body: signedBody(item),
		}),
		...newTabAttrs(provider),
	};
}

function setAlert(item: FollowUpItem, alert = "") {
	alerts.value = { ...alerts.value, [item.id]: alert };
}

// A default-app link that opens nothing points to Copy text, unless the item already has an alert.
async function watchLink(item: FollowUpItem) {
	if (opensInNewTab(props.settings.email_provider)) return;
	if (!(await watchEmailApp()) && !alerts.value[item.id]) {
		setAlert(item, emailAppAlert);
	}
}

// The link still opens; a ready item is saved as opened, and Open again saves nothing.
async function open(item: FollowUpItem) {
	watchLink(item);
	if (item.state !== "ready" || saving.value.has(item.id)) return;
	saving.value.add(item.id);
	const { data, error } = await supabase
		.from("follow_ups")
		.update({ state: "opened", opened_at: new Date().toISOString() })
		.eq("id", item.id)
		.select(followUpColumns)
		.single();
	saving.value.delete(item.id);
	if (error) {
		setAlert(item, saveAlert);
		return;
	}
	items.value = items.value.map((row) =>
		row.id === item.id ? { ...item, ...data } : row,
	);
	setAlert(item);
}

async function markSent(item: FollowUpItem, event: Event) {
	const button = event.currentTarget as HTMLButtonElement;
	saving.value.add(item.id);
	const { error } = await supabase
		.from("follow_ups")
		.update({ state: "done", done_at: new Date().toISOString() })
		.eq("id", item.id);
	saving.value.delete(item.id);
	if (error) {
		setAlert(item, saveAlert);
		await nextTick();
		// Disabling the button while it saved dropped its focus; give it back for a retry.
		button.focus();
		return;
	}
	const remaining = items.value.filter((row) => row.id !== item.id);
	items.value = remaining;
	needsYouCount.value = remaining.length;
	await nextTick();
	heading.value?.focus();
}

async function copy(item: FollowUpItem) {
	try {
		await navigator.clipboard.writeText(
			`${item.subject}\n\n${signedBody(item)}`,
		);
	} catch {
		setAlert(item, copyAlert);
		return;
	}
	copiedId.value = item.id;
	setAlert(item);
}
</script>

<template>
	<section id="needs" aria-labelledby="needs-h" class="card needs">
		<h2 id="needs-h" ref="heading" tabindex="-1" class="h2">Needs you</h2>
		<p class="needs-note">
			Opening your email app does not send anything. A reply stays here until you mark it as sent.
		</p>
		<p role="status" class="sr-only">{{ copiedId ? "Copied" : "" }}</p>
		<p v-if="items.length === 0" class="needs-empty">
			Nothing needs you right now. Projects are moving, and anything new will appear here.
		</p>
		<article v-for="item in items" :key="item.id" class="needs-item">
			<div class="needs-top">
				<div class="needs-text">
					<div class="needs-chips">
						<span class="chip chip-attention needs-chip">Follow-up</span>
						<span v-if="item.state === 'opened'" class="chip chip-blue needs-chip">
							Opened, not marked as sent
						</span>
					</div>
					<div class="needs-who">{{ item.client_name }} · {{ item.project_title }}</div>
					<div class="needs-reason">{{ reasonLine(item, now) }}</div>
				</div>
				<div class="needs-actions">
					<button
						v-if="item.state === 'opened'"
						type="button"
						class="btn btn-primary"
						:disabled="saving.has(item.id)"
						@click="markSent(item, $event)"
					>
						Mark as sent<span class="sr-only">{{ ` ${item.project_title}` }}</span>
					</button>
					<a class="btn" v-bind="emailLink(item)" @click="open(item)">
						{{ item.state === "opened" ? "Open again" : "Open in email app" }}<span class="sr-only">{{ ` ${item.project_title}` }}</span>
					</a>
					<button type="button" class="btn" @click="copy(item)">
						{{ copiedId === item.id ? "Copied" : "Copy text" }}<span class="sr-only">{{ ` ${item.project_title}` }}</span>
					</button>
				</div>
			</div>
			<p v-if="alerts[item.id]" role="alert" class="needs-alert">{{ alerts[item.id] }}</p>
			<p class="needs-preview">
				<span class="needs-preview-label">Reminder text</span>{{ reminderPreview(item.body) }}
			</p>
			<p v-if="item.state === 'opened' && item.opened_at" class="needs-opened">
				{{ openedLabel(item.opened_at, now) }}. Opening your email app does not send anything, so
				this stays here until you mark it as sent.
			</p>
		</article>
	</section>
</template>

<style scoped>
.needs {
	display: flex;
	flex-direction: column;
	gap: 4px;
}

.needs-note,
.needs-reason,
.needs-opened {
	margin: 0;
	color: var(--color-muted);
	font-size: 13px;
}

.needs-note {
	margin-bottom: 8px;
}

.needs-empty {
	margin: 0;
	padding: 20px 0 4px;
	border-top: 1px solid var(--color-line);
	color: var(--color-nav-ink);
}

.needs-item {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 20px 0;
	border-top: 1px solid var(--color-line);
}

.needs-top {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-start;
	justify-content: space-between;
	gap: 12px;
}

.needs-text {
	flex: 1 1 260px;
	min-width: 0;
}

.needs-chips {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	margin-bottom: 6px;
}

.needs-chip {
	padding: 2px 10px;
	font-size: 11px;
}

.needs-who {
	font-weight: 500;
	overflow-wrap: anywhere;
}

.needs-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

.needs-alert {
	margin: 0;
	padding: 10px 14px;
	border-radius: var(--radius-field);
	background: var(--color-attention-tint);
	color: var(--color-attention-ink);
}

.needs-preview {
	margin: 0;
	padding: 12px 14px;
	border-radius: 12px;
	background: var(--color-ground);
	color: var(--color-nav-ink);
	font-size: 13px;
	overflow-wrap: anywhere;
}

.needs-preview-label {
	display: block;
	margin-bottom: 2px;
	color: var(--color-muted);
	font-size: 11px;
	font-weight: 600;
	letter-spacing: 0.06em;
	text-transform: uppercase;
}

/* Below 900 px the actions wrap under the text. */
@media (max-width: 899px) {
	.needs-text {
		flex-basis: 100%;
	}
}
</style>
