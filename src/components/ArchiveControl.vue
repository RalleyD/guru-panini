<script setup lang="ts">
import { nextTick, ref } from "vue";

// The archive line and its inline confirm. On success the parent replaces the control.
const props = defineProps<{
	idleText: string;
	label: string;
	name: string;
	archive: () => Promise<boolean>;
	// Adds the name to each button's accessible name, for pages with several controls.
	nameInButtons?: boolean;
}>();

const confirming = ref(false);
const saving = ref(false);
const failed = ref(false);
const idleButton = ref<HTMLButtonElement>();
const cancelButton = ref<HTMLButtonElement>();
const archiveButton = ref<HTMLButtonElement>();

async function ask() {
	confirming.value = true;
	await nextTick();
	cancelButton.value?.focus();
}

async function cancel() {
	confirming.value = false;
	failed.value = false;
	await nextTick();
	idleButton.value?.focus();
}

async function confirm() {
	saving.value = true;
	failed.value = false;
	if (await props.archive()) return;
	saving.value = false;
	failed.value = true;
	// Disabling the button while it saved dropped its focus; give it back for a retry.
	await nextTick();
	archiveButton.value?.focus();
}
</script>

<template>
	<div class="archive-control">
		<p class="archive-control-text">
			{{ confirming ? `Archive “${name}”? Nothing is deleted.` : idleText }}
		</p>
		<div class="archive-control-buttons">
			<template v-if="confirming">
				<button ref="cancelButton" type="button" class="btn" :disabled="saving" @click="cancel">
					Cancel<span v-if="nameInButtons" class="sr-only">{{ ` ${name}` }}</span>
				</button>
				<button ref="archiveButton" type="button" class="btn btn-primary" :disabled="saving" @click="confirm">
					Archive<span v-if="nameInButtons" class="sr-only">{{ ` ${name}` }}</span>
				</button>
			</template>
			<button v-else ref="idleButton" type="button" class="btn" @click="ask">
				{{ label }}<span v-if="nameInButtons" class="sr-only">{{ ` ${name}` }}</span>
			</button>
		</div>
		<p v-if="failed" role="alert" class="archive-control-alert">
			Your changes were not saved. Nothing was lost. Try again.
		</p>
	</div>
</template>

<style scoped>
.archive-control {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 12px 24px;
}

.archive-control-text {
	flex: 1 1 280px;
	margin: 0;
	color: var(--color-muted);
	font-size: 13px;
}

.archive-control-buttons {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

/* Relative, so the hidden name stays inside the button and never widens the page. */
.archive-control-buttons .btn {
	position: relative;
}

.archive-control-alert {
	flex: 1 1 100%;
	margin: 0;
	padding: 10px 14px;
	border-radius: var(--radius-field);
	background: var(--color-attention-tint);
	color: var(--color-attention-ink);
}
</style>
