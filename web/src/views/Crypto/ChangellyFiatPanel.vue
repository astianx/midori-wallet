<script>
import { reservePaymentWindow } from '../../lib/account/checkout-window.js';
import { canEmbedCheckout, inAppPaymentMethod } from '../../../../config/ramp-checkout.js';
import { useId } from 'vue';
import MwButton from '../../components/MwButton.vue';
import MwAmountInput from '../../components/MwAmountInput.vue';
import MwCountrySelect from '../../components/MwCountrySelect.vue';
import MwFormSelect from '../../components/MwForm/MwFormSelect.vue';
import MwCryptoLogo from '../../components/MwCryptoLogo.vue';
import MwModal from '../../components/MwModal.vue';
import MwPaymentIcon from '../../components/MwPaymentIcon.vue';
import MwAppIcon from '../../components/MwAppIcon.vue';
import MwLoader from '../../components/MwLoader.vue';
import { rampError } from '../../lib/account/ramp-errors.js';
import { rampAmount, rampStatus, rampStatusMessage, rampProvider } from '../../lib/account/ramp-presentation.js';
import eventBus from '../../lib/eventBus.js';

const preferences = new WeakMap();

export default {
  components: { MwCountrySelect, MwButton, MwAmountInput, MwFormSelect, MwCryptoLogo, MwModal, MwLoader, MwPaymentIcon, MwAppIcon },
  props: { kind: { type: String, required: true } },
  setup() { return { amountId: `fiat-amount-${useId()}` }; },
  data() {
    const previous = preferences.get(this.$account) || {};
    return {
      options: null, country: previous.country || '', state: previous.state || '',
      fiatCurrency: previous.fiatCurrency || this.$currency, amount: undefined,
      quotes: [], quoteId: '', paymentMethod: '', order: null, sheet: '', pendingOrderId: '',
      busy: false, error: '', partial: false, disposed: false, revision: 0,
      idempotencyKey: '', now: Date.now(), timer: null, online: navigator.onLine !== false,
    };
  },
  computed: {
    countries() { return [{ value: '', name: this.$t('Select country') }, ...(this.options?.countries || []).map(item => ({ value: item.code, name: item.name }))]; },
    states() { return [{ value: '', name: this.$t('Select region') }, ...(this.options?.countries.find(item => item.code === this.country)?.states || []).map(item => ({ value: item.code, name: item.name }))]; },
    currencies() { return (this.options?.currencies || []).map(item => ({ value: item.code, name: item.code })); },
    decimals() { return this.$wallet.crypto.decimals; },
    quote() { return this.quotes.find(item => item.id === this.quoteId); },
    expired() { return !this.quote || Date.parse(this.quote.expiresAt) <= this.now; },
    methods() { return [...new Map(this.quotes.map(item => [this.method(item.paymentMethod), { value: this.method(item.paymentMethod), name: item.paymentMethodName || item.paymentMethod }])).values()]; },
    visibleQuotes() { return this.quotes.filter(item => this.method(item.paymentMethod) === this.paymentMethod); },
    bestId() { return this.visibleQuotes.find(item => item.environment === 'PRODUCTION')?.id; },
    ready() { return this.online && !!this.amount && this.amount.value > 0n && !!this.country && (this.country !== 'US' || !!this.state); },
    reviewing() { return this.$route.query.preview === '1' && !!this.quotes.length; },
    network() { return this.$wallet.crypto.platform === 'spark' ? 'Bitcoin → Spark' : this.$wallet.crypto.platform === 'bitcoin' ? 'Bitcoin' : this.$wallet.platform.name; },
    quoteNetwork() { return this.quote?.environment === 'STAGING' && this.quote.network === 'base' ? 'Base Sepolia' : this.network; },
    outputCurrency() { return this.kind === 'buy' ? this.$wallet.crypto.symbol : this.fiatCurrency; },
    paymentName() { return this.methods.find(item => item.value === this.paymentMethod)?.name; },
    available() { return !!this.options?.countries.length && !!this.options?.currencies.length; },
    walletLabel() { return this.$t(this.kind === 'buy' ? 'To your Midori wallet' : 'From your Midori wallet'); },
  },
  watch: {
    '$route.query.preview'(value) { if (value !== '1') { this.order = null; this.sheet = ''; } },
  },
  mounted() {
    this.load();
    eventBus.on('rampCheckoutUpdate', this.checkoutUpdated);
    this.timer = setInterval(() => { this.now = Date.now(); }, 1000);
    window.addEventListener('online', this.connectivity);
    window.addEventListener('offline', this.connectivity);
  },
  beforeUnmount() {
    eventBus.off('rampCheckoutUpdate', this.checkoutUpdated);
    this.disposed = true;
    this.revision++;
    clearInterval(this.timer);
    window.removeEventListener('online', this.connectivity);
    window.removeEventListener('offline', this.connectivity);
  },
  methods: {
    money: rampAmount,
    method(value) { return value === 'credit_debit_card' ? 'card' : value; },
    provider: rampProvider,
    popupRequired(offer) { return this.env.VITE_BUILD_TYPE === 'web' && !canEmbedCheckout(offer, this.env.VITE_CHANGELLY_MOONPAY_IFRAME_ENABLED === 'true'); },
    reservePopup(offer) { if (!this.popupRequired(offer)) return null; const popup = reservePaymentWindow(this.$t('Continue to payment')); if (!popup) throw new Error(this.$t('Allow pop-ups for Midori to open the payment window.')); return popup; },
    message(order) { return rampStatusMessage(order, this.$t); },
    status(order) { return rampStatus(order, this.$t); },
    shortAddress(value) { return value?.length > 22 ? `${value.slice(0, 10)}…${value.slice(-8)}` : value; },
    connectivity() { this.online = navigator.onLine !== false; },
    edited() { this.revision++; this.quotes = []; this.quoteId = ''; this.idempotencyKey = ''; this.error = ''; this.partial = false; this.pendingOrderId = ''; },
    selectMethod() { this.quoteId = this.bestId || this.visibleQuotes[0]?.id || ''; this.idempotencyKey = ''; },
    async load() {
      if (this.busy) return;
      this.busy = true;
      this.error = '';
      try {
        if (this.$account.capabilities.ramp) {
          const options = await this.$wallet.fiatOptions(this.kind);
          if (this.disposed) return;
          this.options = options;
          if (!this.currencies.some(item => item.value === this.fiatCurrency)) this.fiatCurrency = this.currencies.find(item => item.value === 'USD')?.value || this.currencies[0]?.value || '';
          if (!this.countries.some(item => item.value === this.country)) { this.country = ''; this.state = ''; }
          if (this.state && !this.states.some(item => item.value === this.state)) this.state = '';
        }
      } catch (error) { if (!this.disposed) this.error = rampError(error, this.$t); }
      finally { if (!this.disposed) this.busy = false; }
    },
    async review() {
      if (this.busy || !this.ready) return;
      document.activeElement?.blur();
      const revision = this.revision;
      this.busy = true;
      this.error = '';
      this.idempotencyKey = '';
      try {
        const result = await this.$wallet.fiatQuote({ kind: this.kind, fiatCurrency: this.fiatCurrency, country: this.country, ...(this.country === 'US' ? { state: this.state } : {}), amount: this.amount.toString(), ...(this.kind === 'buy' ? { amountType: 'receive' } : {}) });
        if (this.disposed || revision !== this.revision) return;
        this.quotes = result.quotes.filter(q => inAppPaymentMethod(q, this.env.VITE_BUILD_TYPE, this.env.VITE_CHANGELLY_MOONPAY_IFRAME_ENABLED === 'true'));
        this.partial = result.partial;
        this.paymentMethod = this.methods.find(item => item.value === this.paymentMethod)?.value || this.methods.find(item => item.value === 'card')?.value || this.methods[0]?.value || '';
        this.selectMethod();
        if (!this.quotes.length) {
          this.error = this.$t('No provider supports this amount, country and network.');
          await this.closePreview();
          return;
        }
        preferences.set(this.$account, { country: this.country, state: this.state, fiatCurrency: this.fiatCurrency });
        if (this.$route.query.preview !== '1') await this.$router.push({ query: { ...this.$route.query, preview: '1' } });
        await this.$nextTick();
        this.$refs.preview?.focus({ preventScroll: true });
      } catch (error) { if (!this.disposed && revision === this.revision) this.error = rampError(error, this.$t); }
      finally { if (!this.disposed) this.busy = false; }
    },
    async create() {
      if (this.busy || this.expired || !this.online) return;
      let popup;
      try { popup = this.reservePopup(this.quote); } catch (error) { this.error = error.message; return; }
      this.busy = true;
      this.error = '';
      this.idempotencyKey ||= crypto.randomUUID();
      try {
        const order = await this.$wallet.fiatCreate({ quoteId: this.quoteId, idempotencyKey: this.idempotencyKey });
        if (this.disposed || this.$route.query.preview !== '1') { popup?.window?.close(); return; }
        this.order = order;
        await this.openCheckout(order, popup);
      } catch (error) {
        popup?.window?.close();
        if (!this.disposed) {
          this.error = rampError(error, this.$t);
          if (error.code === 'RAMP_ORDER_PENDING') this.pendingOrderId = error.details?.orderId || '';
          if (error.code === 'QUOTE_EXPIRED') this.quotes = this.quotes.map(item => item.id === this.quoteId ? { ...item, expiresAt: new Date(0).toISOString() } : item);
        }
      }
      finally { if (!this.disposed) this.busy = false; }
    },
    async openCheckout(order, popup) {
      if (!['awaiting_payment', 'created', 'processing'].includes(order.status)) { popup?.window?.close(); return; }
      if (order.provider === 'transak') {
        const checkout = order.widgetUrl ? order : await this.$wallet.resumeRamp(order.id);
        if (!this.disposed && this.$route.query.preview === '1') { this.order = { ...checkout, providerCode: 'transak', checkoutUrl: checkout.widgetUrl }; eventBus.emit('openRampCheckout', checkout); }
      } else if (order.checkoutUrl) eventBus.emit('openRampCheckout', order, popup);
      else popup?.window?.close();
    },
    async refresh(id) {
      if (this.busy) return;
      this.busy = true;
      this.error = '';
      try {
        const order = await this.$wallet.fiatOrder(id);
        if (!this.disposed) {
          this.order = order;
          this.sheet = '';
          if (this.$route.query.preview !== '1') await this.$router.push({ query: { ...this.$route.query, preview: '1' } });
          }
      } catch (error) { if (!this.disposed) this.error = rampError(error, this.$t); }
      finally { if (!this.disposed) this.busy = false; }
    },
    async checkout() {
      if (this.busy || !this.online) return;
      this.busy = true;
      this.error = '';
      try { const popup = this.reservePopup(this.order); await this.openCheckout(this.order, popup); }
      catch (error) { if (!this.disposed) this.error = rampError(error, this.$t); }
      finally { if (!this.disposed) this.busy = false; }
    },
    checkoutUpdated(order) { if (!this.disposed && order?.id === this.order?.id) this.refresh(order.id); },
    async closePreview() {
      if (this.$route.query.preview !== '1') return;
      const previous = this.$router.options.history.state.back;
      const resolved = previous && this.$router.resolve(previous);
      if (resolved?.path === this.$route.path && !resolved.query.preview) this.$router.back();
      else await this.$router.replace({ query: { ...this.$route.query, preview: undefined } });
    },
    back() {
      if (this.sheet) { this.sheet = ''; return true; }
      if (this.order || this.reviewing) {
        this.order = null;
        this.closePreview();
        return true;
      }
      return false;
    },
  },
};
</script>

<template>
  <div class="&" :aria-busy="busy">
    <div class="&__context">
      <div class="&__asset"><MwCryptoLogo :crypto="$wallet.crypto" :platform="$wallet.platform" /><span>{{ $wallet.crypto.symbol }}<small>{{ reviewing ? quoteNetwork : network }}</small></span></div>

    </div>
    <p v-if="!$account.capabilities.ramp" role="status">{{ $t('The payment service is unavailable. Try again shortly.') }}</p>
    <p v-if="!online" role="status">{{ $t('The connection was interrupted. Check this order before trying again.') }}</p>
    <p v-if="error" role="alert" class="&__error">{{ error }}</p>
    <RouterLink v-if="pendingOrderId" class="&__activity-link" :to="{ name: 'activity', query: { source: 'ramp', entry: pendingOrderId } }">{{ $t('View existing order') }}<MwAppIcon name="arrow" /></RouterLink>

    <section v-if="order" class="&__order">
      <div class="&__order-status" role="status"><MwAppIcon :name="order.status === 'completed' ? 'check' : 'clock'" /><h1>{{ order.checkoutExpired ? $t('Payment link expired') : status(order) }}</h1></div>
      <p>{{ provider(order) }}</p>
      <p role="status">{{ message(order) }}</p>
      <dl><div><dt>{{ $t('Reference') }}</dt><dd>{{ order.id }}</dd></div></dl>
      <details class="&__details"><summary>{{ $t('Wallet details') }}</summary><p>{{ walletLabel }} · {{ network }}</p><p dir="ltr">{{ order.walletAddress }}</p></details>
      <p v-if="order.environment === 'STAGING'" role="status">{{ $t('Test mode. Do not use real money.') }}</p>
      <p v-if="order.network === 'spark'">{{ $t('Changelly uses the Bitcoin network. Spark conversion costs are reviewed separately.') }}</p>
      <div class="&__footer">
        <MwButton v-if="(order.checkoutUrl || order.provider === 'transak') && ['awaiting_payment', 'created', 'processing'].includes(order.status)" type="primary" :isLoading="busy" :disabled="!online" @click="checkout">{{ $t('Open payment') }}<MwAppIcon name="arrow" /></MwButton>
        <MwButton type="secondary" :isLoading="busy" :disabled="!online" @click="refresh(order.id)">{{ $t('Check payment status') }}</MwButton>
        <RouterLink class="&__activity-link" :to="{ name: 'activity', query: { source: 'ramp', entry: order.id } }">{{ $t('View in Activity') }}<MwAppIcon name="arrow" /></RouterLink>
      </div>
    </section>

    <section v-else-if="reviewing && quote" class="&__review">
      <div ref="preview" tabindex="-1" class="&__total">
        <p>{{ $t('Estimated received') }}</p>
        <h1 dir="ltr">{{ money(quote.amountTo, outputCurrency) }}</h1>
        <button type="button" class="&__text-button" :disabled="busy" @click="back">{{ money(amount?.toString(), $wallet.crypto.symbol) }} · {{ $t('Edit amount') }}</button>
      </div>
      <div class="&__summary">
        <button type="button" class="&__provider" :disabled="busy" @click="sheet = 'providers'">
          <MwPaymentIcon :method="paymentMethod" /><span class="&__provider-copy"><small>{{ $t('Provider') }}</small><strong>{{ provider(quote) }}</strong><small>{{ paymentName }}<span v-if="quote.id === bestId" class="&__best"> · {{ $t('Best price') }}</span></small></span><span class="&__change">{{ $t('Change') }}<MwAppIcon name="chevron" /></span>
        </button>
        <dl>
          <div><dt>{{ $t('Provider fee (included)') }}</dt><dd>{{ money(quote.fee, fiatCurrency) }}</dd></div>
          <div v-if="kind === 'buy'" class="&__pay-total"><dt>{{ $t('Total to pay') }}</dt><dd>{{ money(quote.amount, fiatCurrency) }}</dd></div><div v-else><dt>{{ $t('Network') }}</dt><dd>{{ quoteNetwork }}</dd></div>
        </dl>
        <details class="&__details"><summary><span>{{ walletLabel }}</span><span dir="ltr">{{ shortAddress(quote.walletAddress) }}</span></summary><p>{{ $t('Network') }} · {{ quoteNetwork }}</p><p dir="ltr">{{ quote.walletAddress }}</p></details>
      </div>
      <p v-if="quote.environment === 'STAGING'" role="status" class="&__notice">{{ $t('Test mode. Do not use real money.') }}</p>
      <p v-if="quote.network === 'spark'">{{ $t('Changelly uses the Bitcoin network. Spark conversion costs are reviewed separately.') }}</p>
      <div class="&__footer">
        <p class="&__checkout-note"><MwAppIcon name="shield" />{{ $t('Payment and identity details are entered securely with the provider.') }}</p>
        <p v-if="expired" role="status">{{ $t('This quote expired. Review the conversion again.') }}</p>
        <MwButton v-if="expired" type="primary" :isLoading="busy" :disabled="!online" @click="review">{{ $t('Refresh quote') }}</MwButton>
        <MwButton v-if="!expired" type="primary" :isLoading="busy" :disabled="!online" @click="create">{{ $t('Continue to payment') }}<MwAppIcon name="arrow" /></MwButton>
      </div>
    </section>

    <form v-else-if="available" class="&__entry" @submit.prevent="review">
      <div class="&__amount">
        <label :for="amountId">{{ $t(kind === 'buy' ? 'You receive' : 'You sell') }}</label>
        <div class="&__amount-line">
          <MwAmountInput :id="amountId" v-model="amount" :key="`${kind}-${fiatCurrency}`" :decimals="decimals" :disabled="busy || !online" placeholder="0" :class="{ '&__amount--long': (amount?.toString().length || 0) > 10 }" @update:modelValue="edited" />
          <span>{{ $wallet.crypto.symbol }}</span>
        </div>
      </div>
      <fieldset :disabled="busy || !online" class="&__location">
        <MwCountrySelect v-model="country" :label="$t('Country/region')" :options="countries" @update:modelValue="state = ''; edited()" />
        <MwFormSelect v-model="fiatCurrency" :label="$t('Local currency')" :options="currencies" @update:modelValue="edited" />
        <MwFormSelect v-if="country === 'US'" class="&__region" v-model="state" :label="$t('Region')" :options="states" @update:modelValue="edited" />
      </fieldset>
      <p class="&__destination">{{ walletLabel }} · {{ network }}</p>
      <div class="&__footer"><MwButton type="primary" :disabled="!ready" :isLoading="busy" @click="review">{{ $t('Preview') }}</MwButton></div>
    </form>
    <template v-else><MwLoader v-if="busy" /><p v-else-if="options">{{ $t('No provider supports this asset on its current network.') }}</p><MwButton v-if="error" type="secondary" :disabled="!online" @click="load">{{ $t('Refresh') }}</MwButton></template>

    <MwModal :show="sheet === 'providers'" :title="$t('Payment options')" @close="sheet = ''">
      <p v-if="partial" role="status">{{ $t('Some offers are unavailable.') }}</p>
      <div class="&__methods" role="group" :aria-label="$t('Payment method')"><button v-for="item in methods" :key="item.value" type="button" class="&__method" :aria-pressed="paymentMethod === item.value" :disabled="busy" @click="paymentMethod = item.value; selectMethod()"><MwPaymentIcon :method="item.value" /><span>{{ item.name }}</span><MwAppIcon v-if="paymentMethod === item.value" name="check" /></button></div>
      <fieldset :disabled="busy || !online" class="&__offers" :aria-label="$t('Provider')">
        <label v-for="item in visibleQuotes" :key="item.id" class="&__offer" :class="{ '&__offer--selected': quoteId === item.id }">
          <input v-model="quoteId" type="radio" name="ramp-provider" :value="item.id" @change="idempotencyKey = ''">
          <span class="&__provider-mark" aria-hidden="true">{{ provider(item).includes('Transak') ? 'T' : 'C' }}</span><span><strong>{{ provider(item) }}</strong><small v-if="item.id === bestId">{{ $t('Best price') }}</small><small v-if="item.environment === 'STAGING'">{{ $t('Test mode. Do not use real money.') }}</small></span>
          <span class="&__received">{{ money(kind === 'buy' ? item.amount : item.amountTo, fiatCurrency) }}</span>
        </label>
      </fieldset>
      <template #footer><MwButton type="primary" @click="sheet = ''">{{ $t('Done') }}</MwButton></template>
    </MwModal>

  </div>
</template>

<style lang="scss">
.#{ $filename } {
  display: flex; flex: 1; flex-direction: column; gap: var(--space-md); min-width: 0; width: 100%; max-width: 28rem; margin-inline: auto;
  p { margin: 0; color: var(--color-muted); font-size: var(--text-label); line-height: 1.5; overflow-wrap: anywhere; }
  &__context { display: flex; align-items: center; justify-content: space-between; gap: var(--space-sm); }
  &__asset { display: flex; align-items: center; gap: var(--space-sm); font-weight: 600; }
  &__asset .mw-crypto-logo { width: 2.25rem; height: 2.25rem; flex: none; }
  &__asset small { display: block; margin-top: var(--space-2xs); color: var(--color-muted); font-size: 0.75rem; font-weight: 400; }
  &__text-button { min-height: 2.75rem; padding-inline: var(--space-xs); color: var(--color-accent); font-size: var(--text-label); text-align: start; }
  &__entry, &__review, &__order { display: flex; flex: 1; flex-direction: column; min-width: 0; gap: var(--space-md); }
  &__amount { padding-block: var(--space-xl); }
  &__total { padding-block: var(--space-sm); }
  &__amount > label { color: var(--color-muted); font-size: var(--text-label); }
  &__amount-line { display: flex; align-items: center; gap: var(--space-sm); margin-top: var(--space-sm); min-width: 0; }
  &__amount-line .mw-amount-input { min-width: 0; min-height: 4rem; padding: var(--space-2xs); font-size: clamp(2.5rem, 9vw, 3.5rem); font-weight: 550; letter-spacing: -0.04em; line-height: 1.2; background: transparent; border-radius: 0; color: var(--color-ink); outline: none; box-shadow: none; }
  &__amount-line .mw-amount-input:focus, &__amount-line .mw-amount-input:focus-visible { outline: none; box-shadow: none; border: 0; }
  &__amount:has(.mw-amount-input:focus-visible) > label { text-decoration: underline; text-underline-offset: 0.25em; color: var(--color-ink); }
  &__amount-line .mw-amount-input.#{ $filename }__amount--long { font-size: 1.75rem; letter-spacing: -0.02em; }
  &__amount-line select, &__amount-line > span { flex: none; min-height: 2.75rem; max-width: 6rem; padding: var(--space-xs); font-size: 1rem; color: var(--color-ink); border-radius: var(--radius-control); background: var(--color-surface-subtle); }
  &__location { display: grid; grid-template-columns: minmax(0, 1fr) 6.5rem; gap: var(--space-sm); border: 0; padding: 0; margin: 0; min-width: 0; }
  &__region { grid-column: 1 / -1; }
  &__location .mw-form-element__message:empty { display: none; }
  &__destination { padding-top: var(--space-xs); }
  &__total h1 { margin-block: var(--space-sm) 0; font-size: clamp(1.75rem, 7vw, 2.5rem); font-weight: 600; line-height: 1.25; letter-spacing: -0.04em; overflow-wrap: anywhere; }
  &__summary { border-block: 1px solid var(--color-rule); }
  &__provider { display: flex; align-items: center; justify-content: space-between; gap: var(--space-md); width: 100%; min-height: 4.25rem; padding-block: var(--space-sm); text-align: start; }
  &__provider-copy { flex: 1; min-width: 0; }
  &__provider strong { display: block; font-size: var(--text-label); font-weight: 600; overflow-wrap: anywhere; }
  &__provider small { display: block; margin-block: var(--space-2xs); font-size: 0.75rem; color: var(--color-muted); }
  &__change { display: flex; align-items: center; gap: var(--space-2xs); }
  &__change svg { width: 1rem; height: 1rem; }
  &__change, &__best { color: var(--color-accent); font-size: var(--text-label); }
  &__best { font-size: inherit; }
  dl { margin: 0; }
  dl > div { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-md); padding-block: var(--space-sm); }
  dt { color: var(--color-muted); font-size: var(--text-label); }
  dd { margin: 0; text-align: end; overflow-wrap: anywhere; font-size: var(--text-label); font-variant-numeric: tabular-nums; }
  &__pay-total dt, &__pay-total dd { color: var(--color-ink); font-weight: 600; }
  &__details { min-width: 0; font-size: var(--text-label); }
  &__details summary { display: flex; align-items: center; justify-content: space-between; gap: var(--space-sm); min-height: 2.75rem; cursor: pointer; color: var(--color-muted); list-style: none; }
  &__details summary::after { content: '+'; flex: none; color: var(--color-accent); }
  &__details[open] summary::after { content: '−'; }
  &__details summary::-webkit-details-marker { display: none; }
  &__details summary span[dir] { font-size: 0.75rem; overflow-wrap: anywhere; }
  &__details p { padding-bottom: var(--space-sm); }
  &__footer { display: flex; flex-direction: column; gap: var(--space-sm); margin-top: auto; padding-top: var(--space-sm); }
  &__footer > p { font-size: 0.75rem; }
  &__order-status { display: flex; align-items: center; gap: var(--space-sm); padding-top: var(--space-lg); color: var(--color-accent); }
  &__order-status > svg { flex: none; width: 1.75rem; height: 1.75rem; }
  &__order-status h1 { margin: 0; font-size: var(--text-title); font-weight: 600; }
  &__error { color: var(--color-error) !important; }
  &__notice { padding: var(--space-sm); background: var(--color-surface-tint); border-radius: var(--radius-control); }

  &__methods { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-xs); }
  &__method { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-xs); padding: var(--space-sm); min-height: 6rem; border: 1px solid var(--color-rule); border-radius: var(--radius-control); text-align: start; background: var(--color-surface); color: var(--color-ink); font-size: 0.8125rem; }
  &__method[aria-pressed='true'] { border-color: var(--color-accent); background: var(--color-surface-tint); }
  &__method > svg { position: absolute; top: var(--space-sm); inset-inline-end: var(--space-sm); width: 1rem; height: 1rem; color: var(--color-accent); }
  &__provider-mark { display: grid; place-items: center; flex: none; width: 1.75rem; height: 1.75rem; border-radius: 0.5rem; background: var(--color-surface-subtle); color: var(--color-accent); font-size: 0.875rem; font-weight: 600; }
  &__checkout-note { display: flex; align-items: flex-start; gap: var(--space-xs); }
  &__checkout-note svg { flex: none; width: 1rem; height: 1rem; color: var(--color-accent); }
  &__activity-link { display: flex; align-items: center; justify-content: center; gap: var(--space-xs); min-height: 2.75rem; color: var(--color-accent); font-size: var(--text-label); }
  &__activity-link svg { width: 1rem; height: 1rem; }
  &__offers { display: flex; flex-direction: column; gap: var(--space-xs); border: 0; padding: 0; margin: 0; min-width: 0; }
  &__offer { display: flex; align-items: center; gap: var(--space-sm); padding: var(--space-sm); min-height: 4.5rem; border: 1px solid var(--color-rule); border-radius: var(--radius-control); cursor: pointer; }
  &__offer--selected { border-color: var(--color-accent); background: var(--color-surface-tint); }
  &__offer input { accent-color: var(--color-accent); flex-shrink: 0; }
  &__offer strong { font-size: var(--text-label); }
  &__offer small { display: block; margin-top: var(--space-2xs); color: var(--color-accent); font-size: 0.75rem; }
  &__received { margin-inline-start: auto; text-align: end; font-size: var(--text-label); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  @media (max-width: 22rem) { &__details summary { flex-wrap: wrap; gap: var(--space-2xs); } &__amount { padding-block: var(--space-lg); } }
}
</style>

<style lang="scss">
.changelly-fiat-panel__offer > span { min-width: 0; }
@media (max-width: 40rem) and (max-height: 44rem) {
  .changelly-fiat-panel, .changelly-fiat-panel__review { gap: var(--space-sm); }
  .changelly-fiat-panel__total { padding-block: 0; }
}
@media (min-width: 40rem) {
  .changelly-fiat-panel { flex: 0; }
  .changelly-fiat-panel__entry { min-height: 24rem; }
  .changelly-fiat-panel__review { min-height: 30rem; }
}
</style>
