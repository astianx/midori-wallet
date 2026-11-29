<script>
import QRCode from 'qrcode-svg';
import MainLayout from '../../layouts/MainLayout.vue';
import MwButton from '../../components/MwButton.vue';
import MwModal from '../../components/MwModal.vue';
import MwFormInput from '../../components/MwForm/MwFormInput.vue';
import MwAppIcon from '../../components/MwAppIcon.vue';
import { invitationUrl, contactsAvailable, pickContacts, shareInvitation } from '../../lib/referrals.js';
import { selectReceivingText } from '../../lib/receive-actions.js';
import { formatMidoriTag } from '../../lib/tags.js';
export default {
  components: { MainLayout, MwButton, MwModal, MwFormInput, MwAppIcon },
  data() { return { tab: 'invite', summary: null, contacts: [], loading: false, busy: false, error: '', notice: '', search: '', candidateSearch: '', qrOpen: false, candidates: [], selection: [], manual: false, name: '', email: '', phone: '', active: false, timer: null }; },
  computed: {
    tag() { return formatMidoriTag(this.$account.tag?.alias); },
    url() { return this.tag ? invitationUrl(this.$account.siteUrl || window.location.origin, this.tag) : ''; },
    qr() { return this.url ? new QRCode({ content: this.url, padding: 4, join: true, container: 'svg-viewbox' }).svg() : ''; },
    candidateEntries() { const query = this.candidateSearch.toLowerCase(); return this.candidates.map((item,index) => ({item,index})).filter(({item}) => [item.name,...item.emails,...item.phones].join(' ').toLowerCase().includes(query)); },
    canImport() { return contactsAvailable(this.env.VITE_BUILD_TYPE); },
    filteredContacts() { const query = this.search.toLowerCase(); return this.contacts.filter(item => [item.name, ...item.emails, ...item.phones].join(' ').toLowerCase().includes(query)); },
    message() { return `${this.$t('Join me on Midori Wallet.')}\n${this.url}`; },
  },
  watch: { tab(value) { this.error = ''; this.notice = ''; if (value === 'referrals') this.markSeen(); } },
  mounted() { this.active = true; this.refresh(); document.addEventListener('visibilitychange', this.onReturn); document.addEventListener('resume', this.onReturn); this.timer = setInterval(() => { if (document.visibilityState === 'visible') this.refresh(false); }, 30000); },
  beforeUnmount() { this.active = false; clearInterval(this.timer); document.removeEventListener('visibilitychange', this.onReturn); document.removeEventListener('resume', this.onReturn); this.candidates = []; },
  methods: {
    request(url, method = 'get', data) { return this.$account.request({ url: `/api/v1/${url}`, method, ...(data ? { data } : {}) }); },
    onReturn() { if (document.visibilityState === 'visible') this.refresh(false); },
    async refresh(showLoading = true) {
      if (this.loading || !this.active || this.$account.isLocked) return;
      this.loading = true;
      if (showLoading) this.error = '';
      try {
        const [summary, contacts] = await Promise.all([this.request('referrals'), this.request('referral-contacts')]);
        if (!this.active || this.$account.isLocked) return;
        this.summary = summary; this.contacts = contacts.contacts; this.error = '';
        if (this.tab === 'referrals') this.markSeen();
      } catch { if (this.active) this.error = this.$t('Could not refresh. Try again.'); }
      finally { this.loading = false; }
    },
    async markSeen(ids = this.summary?.referrals.slice(0, 50).map(item => item.id)) {
      if (!this.active || this.$account.isLocked || !ids?.length) return;
      try { await this.request('referrals/seen', 'post', { ids }); if (this.active) window.dispatchEvent(new CustomEvent('midori:referrals-seen')); } catch { /* A later visit retries acknowledgement. */ }
    },
    async more() {
      if (this.busy || !this.summary?.cursor) return;
      this.busy = true;
      try { const page = await this.request(`referrals?before=${encodeURIComponent(this.summary.cursor)}`); if (this.active && !this.$account.isLocked) { this.summary.referrals.push(...page.referrals.filter(item => !this.summary.referrals.some(saved => saved.id === item.id))); this.summary.cursor = page.cursor; await this.markSeen(page.referrals.map(item => item.id)); } }
      catch { this.error = this.$t('Could not refresh. Try again.'); } finally { this.busy = false; }
    },
    async copy() {
      this.notice = ''; this.error = '';
      try { await navigator.clipboard.writeText(this.url); if (this.active) this.notice = this.$t('Copied!'); }
      catch { selectReceivingText(this.$refs.link); this.notice = this.$t('Text selected. Copy it manually.'); }
    },
    async share() {
      try { if (await shareInvitation(this.message, this.env.VITE_BUILD_TYPE) === 'fallback') await this.copy(); }
      catch { this.error = this.$t('Could not share. Copy or select the details instead.'); }
    },
    async importDevice() {
      if (this.busy) return;
      this.busy = true; this.error = ''; this.notice = '';
      try { const contacts = await pickContacts(this.env.VITE_BUILD_TYPE); if (this.active && !this.$account.isLocked) { this.candidates = contacts; this.candidateSearch = ''; this.selection = []; if (!contacts.length) this.notice = this.$t('No contacts found'); } }
      catch (error) { if (error?.name !== 'AbortError' && this.active) this.error = this.$t('Contacts unavailable. Add one manually.'); }
      finally { this.busy = false; }
    },
    async save(contacts, source) {
      if (this.busy || !contacts.length) return;
      this.busy = true; this.error = ''; this.notice = '';
      try {
        for (let index = 0; index < contacts.length; index += 100) {
          if (!this.active || this.$account.isLocked) return;
          await this.request('referral-contacts', 'post', { contacts: contacts.slice(index, index + 100), source, storageConsent: true });
        }
        if (!this.active || this.$account.isLocked) return;
        this.candidates = []; this.selection = []; this.manual = false; this.name = ''; this.email = ''; this.phone = ''; this.notice = this.$t('Changes saved'); await this.refresh(false);
      } catch (error) { this.error = this.$t(error.code === 'CONTACT_LIMIT' ? 'You can save up to 1000 contacts' : 'Could not save changes. Try again.'); }
      finally { this.busy = false; }
    },
    saveSelected() { return this.save(this.candidates.filter((item, index) => this.selection.includes(index)), 'device'); },
    saveManual() { return this.save([{ name: this.name.trim(), emails: this.email.trim() ? [this.email.trim()] : [], phones: this.phone.trim() ? [this.phone.trim()] : [] }], 'manual'); },
    async remove(id) {
      if (this.busy) return;
      this.busy = true; this.error = '';
      try { await this.request(`referral-contacts/${id}`, 'delete'); if (this.active) this.contacts = this.contacts.filter(item => item.id !== id); }
      catch { this.error = this.$t('Could not save changes. Try again.'); } finally { this.busy = false; }
    },
    emailContact(item) { this.$safeOpen(`mailto:${encodeURIComponent(item.emails[0])}?subject=Midori%20Wallet&body=${encodeURIComponent(this.message)}`); },
    whatsapp(item) { const phone = item.phones.find(value => /^\+[0-9]{7,15}$/.test(value)); if (phone) this.$safeOpen(`https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(this.message)}`); },
    international(item) { return item.phones.some(value => /^\+[0-9]{7,15}$/.test(value)); },
    date(value) { return new Intl.DateTimeFormat(this.$i18n.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); },
    status(item) { return this.$t(item.status === 'reward_paid' ? 'Reward paid' : item.status === 'reward_pending' ? 'Reward pending' : 'Registered'); },
  },
};
</script>
<template>
  <MainLayout class="&" :title="$t('Invite friends')" :onBack="() => $router.push({name:'settings'})" allowReadFailure>
    <nav class="&__tabs" :aria-label="$t('Invite friends')">
      <button v-for="item in [['invite','Share'],['referrals','My referrals'],['contacts','Contacts']]" :key="item[0]" type="button" :aria-current="tab === item[0] ? 'page' : undefined" @click="tab = item[0]">{{ $t(item[1]) }}<span v-if="item[0] === 'referrals' && summary?.counts.registered">{{ summary.counts.registered }}</span></button>
    </nav>
    <p v-if="error" class="&__error" role="alert">{{ error }} <button type="button" @click="refresh()">{{ $t('Try again') }}</button></p>
    <p v-if="notice" role="status" class="&__notice">{{ notice }}</p>
    <template v-if="tab === 'invite'">
      <section class="&__hero"><span class="&__symbol"><MwAppIcon name="user" /></span><h1>{{ tag || $t('Invite friends') }}</h1><p>{{ $t('Join me on Midori Wallet.') }}</p></section>
      <div class="&__reward"><MwAppIcon name="clock" /><div><strong>{{ $t('Reward for the first deposit') }}</strong><span>{{ $t('Coming soon') }}</span></div></div>
      <template v-if="url">
        <div class="&__link"><input ref="link" :value="url" readonly :aria-label="$t('Referral link')" @focus="$event.target.select()" /><MwButton type="secondary" small @click="copy">{{ $t('Copy') }}</MwButton></div>
        <MwButton type="primary" @click="share">{{ $t('Share') }}<MwAppIcon name="arrow" /></MwButton>
        <MwButton type="primary-link" small @click="qrOpen = true">{{ $t('QR code') }}</MwButton>
      </template>
      <template v-else><p>{{ $t('Choose your tag') }}</p><MwButton type="primary" @click="$router.push({name:'settings.account'})">{{ $t('Choose your tag') }}</MwButton></template>
      <ol class="&__steps"><li>{{ $t('Share') }}</li><li>{{ $t('Registered') }}</li><li>{{ $t('First deposit') }}</li></ol>
    </template>
    <section v-else-if="tab === 'referrals'" class="&__tracking" :aria-busy="loading">
      <div class="&__heading"><h1>{{ $t('My referrals') }}</h1><MwButton type="primary-link" small :isLoading="loading" :aria-label="$t('Refresh')" @click="refresh()"><MwAppIcon name="refresh" /></MwButton></div>
      <div v-if="summary" class="&__counts"><div><strong>{{ summary.counts.registered }}</strong><span>{{ $t('Registered') }}</span></div><div><strong>{{ summary.counts.deposited }}</strong><span>{{ $t('First deposit') }}</span></div></div>
      <p v-if="loading && !summary" role="status">{{ $t('Loading') }}</p>
      <p v-else-if="summary && !summary.referrals.length" class="&__empty">{{ $t('No registrations yet') }}</p>
      <ul v-if="summary?.referrals.length" class="&__list"><li v-for="item in summary.referrals" :key="item.id"><div><strong>{{ item.alias ? '$' + item.alias : item.email }}</strong><small>{{ date(item.registeredAt) }}</small></div><span class="&__status">{{ status(item) }}</span></li></ul>
      <MwButton v-if="summary?.cursor" type="secondary" :isLoading="busy" @click="more">{{ $t('Load more') }}</MwButton>
      <p class="&__muted">{{ $t('Reward for the first deposit') }} · {{ $t('Coming soon') }}</p>
    </section>
    <section v-else class="&__contacts">
      <div class="&__heading"><h1>{{ $t('Contacts') }}</h1><MwButton type="primary-link" small @click="manual = !manual">{{ $t('Add contact') }}</MwButton></div>
      <p class="&__muted">{{ $t('Selected contacts are saved in Midori for invitations and promotions.') }}</p>
      <MwButton v-if="canImport" type="primary" :isLoading="busy" @click="importDevice">{{ $t('Import contacts') }}</MwButton>
      <form v-if="manual" class="&__manual" @submit.prevent="saveManual"><MwFormInput v-model="name" :trim="false" :label="$t('First name')" autocomplete="name" maxlength="120" /><MwFormInput v-model="email" type="email" :label="$t('Email address')" autocomplete="email" maxlength="254" /><MwFormInput v-model="phone" type="tel" :label="$t('Phone number')" placeholder="+57" autocomplete="tel" maxlength="40" /><MwButton type="secondary" :disabled="!email && !phone" :isLoading="busy" @click="saveManual">{{ $t('Save') }}</MwButton></form>
      <MwFormInput v-if="contacts.length" v-model="search" type="search" :label="$t('Search')" />
      <p v-if="!filteredContacts.length && !loading" class="&__empty">{{ $t('No contacts found') }}</p>
      <ul class="&__list"><li v-for="item in filteredContacts" :key="item.id" class="&__contact"><div><strong>{{ item.name || item.emails[0] || item.phones[0] }}</strong><small v-for="value in [...item.emails,...item.phones]" :key="value">{{ value }}</small></div><div class="&__contact-actions"><MwButton v-if="url && item.emails.length" type="secondary" small @click="emailContact(item)">{{ $t('Email') }}</MwButton><MwButton v-if="url && international(item)" type="secondary" small @click="whatsapp(item)">WhatsApp</MwButton><MwButton type="primary-link" small :disabled="busy" @click="remove(item.id)">{{ $t('Delete') }}</MwButton></div></li></ul>
    </section>
    <MwModal :show="qrOpen" :title="$t('Referral link')" @close="qrOpen = false"><div class="&__qr" role="img" :aria-label="url"><!-- eslint-disable-next-line vue/no-v-html --><div v-html="qr" /></div><p class="&__tag">{{ tag }}</p></MwModal>
    <MwModal :show="candidates.length > 0" :title="$t('Import contacts')" @close="!busy && (candidates = [])"><p>{{ $t('Selected contacts are saved in Midori for invitations and promotions.') }}</p><MwFormInput v-model="candidateSearch" type="search" :label="$t('Search')" /><div class="&__selection"><label v-for="{item,index} in candidateEntries" :key="index"><input v-model="selection" type="checkbox" :value="index" :disabled="busy" /><span>{{ item.name || item.emails[0] || item.phones[0] }}<small>{{ [...item.emails,...item.phones].join(' · ') }}</small></span></label></div><p v-if="error" role="alert">{{ error }}</p><template #footer><MwButton type="primary" :disabled="!selection.length" :isLoading="busy" @click="saveSelected">{{ $t('Save') }} ({{ selection.length }})</MwButton></template></MwModal>
  </MainLayout>
</template>
<style lang="scss">
.#{ $filename } {
  h1 { overflow-wrap: anywhere; margin: 0; font-size: 1.5rem; font-weight: 600; line-height: 1.25; }
  p { margin: 0; line-height: 1.5; }
  &__tabs { display: flex; gap: var(--space-xs); flex-wrap: wrap; }
  &__tabs button { flex: 1 1 auto; min-height: 2.75rem; padding: var(--space-xs); border-radius: var(--radius-control); font-size: .875rem; color: var(--color-muted); }
  &__tabs button[aria-current] { background: var(--color-surface-tint); color: var(--color-accent); font-weight: 600; }
  &__tabs span { padding-inline-start: var(--space-xs); font-variant-numeric: tabular-nums; }
  &__hero { display: grid; gap: var(--space-sm); }
  &__hero p, &__muted, &__empty { color: var(--color-muted); font-size: .875rem; }
  &__symbol { display: grid; place-items: center; background: var(--color-surface-tint); color: var(--color-accent); width: 3rem; height: 3rem; border-radius: 50%; margin-bottom: var(--space-xs); }
  &__symbol svg { width: 1.5rem; height: 1.5rem; }
  &__reward { display: flex; align-items: center; gap: var(--space-md); padding: var(--space-md); border: 1px solid var(--color-rule); border-radius: var(--radius-panel); }
  &__reward > svg { width: 1.5rem; height: 1.5rem; color: var(--color-accent); flex: none; }
  &__reward strong { font-weight: 500; font-size: .9375rem; }
  &__reward span { display: block; margin-top: var(--space-2xs); font-size: .875rem; color: var(--color-muted); }
  &__link { display: flex; gap: var(--space-xs); align-items: center; padding: var(--space-xs); border: 1px solid var(--color-rule); border-radius: var(--radius-control); }
  &__link input { min-width: 0; flex: 1; width: 100%; padding: var(--space-xs); font-size: 1rem; }
  &__steps { display: grid; gap: var(--space-md); list-style: decimal inside; padding: var(--space-lg) 0 0; margin: 0; border-top: 1px solid var(--color-rule); color: var(--color-muted); font-size: .875rem; }
  &__heading { display: flex; align-items: center; justify-content: space-between; gap: var(--space-sm); }
  &__heading svg { width: 1.25rem; height: 1.25rem; }
  &__tracking, &__contacts, &__manual { display: grid; gap: var(--space-lg); }
  &__counts { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: var(--space-lg); padding-block: var(--space-md); }
  &__counts strong { display: block; font-size: 2rem; font-variant-numeric: tabular-nums; font-weight: 500; }
  &__counts span { color: var(--color-muted); font-size: .875rem; }
  &__list { padding: 0; margin: 0; list-style: none; }
  &__list li { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--space-sm); min-height: 4rem; padding-block: var(--space-md); border-bottom: 1px solid var(--color-rule); }
  &__list li > div { min-width: 0; overflow-wrap: anywhere; }
  &__list strong { font-size: .9375rem; font-weight: 500; }
  &__list small, &__selection small { display: block; color: var(--color-muted); font-size: .8125rem; margin-top: var(--space-2xs); line-height: 1.5; }
  &__status { font-size: .8125rem; color: var(--color-accent); }
  &__contact-actions { display: flex; flex-wrap: wrap; gap: var(--space-xs); }
  &__qr { width: min(16rem,100%); margin: auto; background: white; padding: var(--space-md); border-radius: var(--radius-control); }
  &__qr svg { width: 100%; height: auto; display: block; }
  &__tag { text-align: center; overflow-wrap: anywhere; }
  &__selection { max-height: 45dvh; overflow-y: auto; }
  &__selection label { display: flex; gap: var(--space-md); align-items: center; min-height: 3rem; padding-block: var(--space-xs); overflow-wrap: anywhere; }
  &__selection input { width: 1.25rem; height: 1.25rem; flex: none; accent-color: var(--color-accent); }
  &__error { color: var(--color-error); font-size: .875rem; }
  &__error button { text-decoration: underline; min-height: 2.75rem; }
  &__notice { font-size: .875rem; color: var(--color-accent); }
}
</style>
