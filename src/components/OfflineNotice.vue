<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";

// Follows the browser's connection only; it never talks to Supabase.
const offline = ref(!navigator.onLine);

function update() {
	offline.value = !navigator.onLine;
}

onMounted(() => {
	window.addEventListener("offline", update);
	window.addEventListener("online", update);
});

onUnmounted(() => {
	window.removeEventListener("offline", update);
	window.removeEventListener("online", update);
});
</script>

<template>
	<!-- The status region is always rendered so screen readers announce the notice when it appears. -->
	<div role="status" class="offline-notice">
		<div v-if="offline" class="offline-notice-block">
			<strong>You seem to be offline</strong>
			<span>Changes cannot be saved until you are back online.</span>
		</div>
	</div>
</template>

<style scoped>
/* No box of its own, so an empty region adds no gap at the top of the page. */
.offline-notice {
	display: contents;
}

.offline-notice-block {
	display: flex;
	flex-direction: column;
	gap: 2px;
	padding: 10px 14px;
	border-radius: var(--radius-field);
	background: var(--color-attention-tint);
	color: var(--color-attention-ink);
}
</style>
