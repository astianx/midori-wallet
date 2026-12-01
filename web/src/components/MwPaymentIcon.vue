<script>
import MwAppIcon from './MwAppIcon.vue';
export default {
  components: { MwAppIcon },
  props: { method: { type: String, default: '' } },
  computed: {
    kind() {
      const value = this.method.toLowerCase();
      if (value.includes('apple')) return 'apple';
      if (value.includes('google')) return 'google';
      if (value.includes('revolut')) return 'revolut';
      if (/card|credit|debit/.test(value)) return 'card';
      if (/bank|sepa|ach|wire|transfer/.test(value)) return 'bank';
      return 'wallet';
    },
  },
};
</script>
<template>
  <span class="&" :data-method="kind" aria-hidden="true">
    <svg v-if="kind === 'apple'" viewBox="0 0 24 24" fill="currentColor"><path d="M17.8 12.6c0-2 1.6-3 1.7-3.1-1-1.5-2.6-1.7-3.2-1.7-1.4-.2-2.7.8-3.4.8-.7 0-1.8-.8-2.9-.8-1.5 0-2.9.9-3.7 2.2-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.6 2.2 2.8 2.1 1.1 0 1.5-.7 2.9-.7s1.8.7 3 .7 2-1.1 2.7-2.1c.9-1.2 1.2-2.4 1.2-2.5-.1 0-2.3-.9-2.3-3.4ZM15.6 6.3c.6-.8 1.1-1.9 1-3-.9.1-2.1.6-2.8 1.4-.6.7-1.2 1.8-1 2.9 1 .1 2.1-.5 2.8-1.3Z" /></svg>
    <svg v-else-if="kind === 'google'" viewBox="0 0 24 24"><path fill="#4285f4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12V14h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3Z"/><path fill="#34a853" d="M12 22c2.7 0 5-.9 6.6-2.5L15.4 17c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.2H3.1v2.6A10 10 0 0 0 12 22Z"/><path fill="#fbbc05" d="M6.4 13.8a6 6 0 0 1 0-3.6V7.6H3.1a10 10 0 0 0 0 8.8Z"/><path fill="#ea4335" d="M12 6c1.5 0 2.8.5 3.8 1.5L18.6 4A9.5 9.5 0 0 0 12 2a10 10 0 0 0-8.9 5.6l3.3 2.6C7.2 7.8 9.4 6 12 6Z"/></svg>
    <strong v-else-if="kind === 'revolut'">R</strong>
    <MwAppIcon v-else :name="kind" />
  </span>
</template>
<style lang="scss">
.#{ $filename } { display: grid; flex: none; place-items: center; width: 2.5rem; height: 2.5rem; border-radius: 0.75rem; background: var(--color-surface-subtle); color: var(--color-ink); }
.#{ $filename } svg { width: 1.5rem; height: 1.5rem; }
.#{ $filename } strong { font-size: 1.5rem; font-weight: 650; }
</style>
