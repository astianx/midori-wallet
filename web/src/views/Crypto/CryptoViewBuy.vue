<script>
import ChangellyFiatPanel from './ChangellyFiatPanel.vue';
import CryptoRampPanel from './CryptoRampPanel.vue';
import MainLayout from '../../layouts/MainLayout.vue';

export default {
  components: {
    CryptoRampPanel, ChangellyFiatPanel,
    MainLayout,
  },
  methods: {
    back() {
      if (this.$refs.panel?.back()) return;
      const previous = this.$router.options.history.state.back;
      if (previous && this.$router.resolve(previous).name === 'add-money' && this.$router.resolve(previous).query.method === 'buy') this.$router.back();
      else this.$router.replace({ name: 'add-money', query: { method: 'buy' } });
    },
  },
};
</script>

<template>
  <MainLayout
    :title="$t('Buy {symbol}', { symbol: $wallet.crypto.symbol })"
    :onBack="back"
    allowReadFailure
  >
    <ChangellyFiatPanel ref="panel" v-if="['changelly', 'marketplace'].includes($account.capabilities.rampProvider)" kind="buy" />
    <CryptoRampPanel v-else kind="buy" />
  </MainLayout>
</template>
