<script>
import AuthStepLayout from '../../layouts/AuthStepLayout.vue';
import MwButton from '../../components/MwButton.vue';
import MwFormInput from '../../components/MwForm/MwFormInput.vue';
import MwStep from '../../components/MwStep.vue';
import { MidoriClient } from '../../lib/api/MidoriClient.js';
import { referralDraft, registrationDraft, saveRegistrationDraft } from '../../lib/referrals.js';
import { formatMidoriTag } from '../../lib/tags.js';
export default {
  components: { AuthStepLayout, MwButton, MwFormInput }, extends: MwStep,
  data() { const draft = registrationDraft(); return { email: draft?.email || '', marketingOptIn: draft?.marketingOptIn || false, tag: referralDraft(), busy: false, error: '' }; },
  computed: { invitation() { return formatMidoriTag(this.tag); } },
  methods: {
    async submit() {
      if (this.busy) return;
      const email = this.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) { this.error = this.$t('Invalid email address'); return; }
      this.busy = true; this.error = '';
      try {
        if (this.tag) await new MidoriClient({ origin: this.env.VITE_API_ORIGIN || window.location.origin }).request('POST', '/api/v1/referrals/resolve', { tag: this.tag });
        saveRegistrationDraft({ email, marketingOptIn: this.marketingOptIn, ...(this.tag ? { referralTag: this.tag } : {}) });
        this.next('passphraseGeneration');
      } catch (error) { this.error = this.$t(error.code === 'REFERRAL_NOT_FOUND' ? 'Invitation unavailable' : 'Could not save changes. Try again.'); }
      finally { this.busy = false; }
    },
  },
};
</script>
<template>
  <AuthStepLayout :title="$t('Email address')" :showBack="!busy">
    <p v-if="tag" class="&__invitation">{{ $t('Invited by {tag}', { tag: invitation }) }}</p>
    <form class="&__form" @submit.prevent="submit">
      <MwFormInput v-model="email" type="email" autocomplete="email" inputmode="email" :label="$t('Email address')" :error="error" required :disabled="busy" />
      <label class="&__consent"><input v-model="marketingOptIn" type="checkbox" :disabled="busy" /><span>{{ $t('Send me Midori promotions (optional)') }}</span></label>
      <MwButton type="primary" :isLoading="busy" @click="submit">{{ $t('Continue') }}</MwButton>
    </form>
  </AuthStepLayout>
</template>
<style lang="scss">
.#{ $filename } { &__form { display: grid; gap: var(--space-lg); } &__invitation { margin: 0; color: var(--color-accent); overflow-wrap: anywhere; } &__consent { display: flex; align-items: center; min-height: 2.75rem; gap: var(--space-sm); font-size: .875rem; line-height: 1.5; } input[type='checkbox'] { width: 1.25rem; height: 1.25rem; accent-color: var(--color-accent); flex: none; } }
</style>
