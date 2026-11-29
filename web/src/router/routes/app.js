import ReferralsView from '../../views/Referrals/ReferralsView.vue';
import AppLayout from '../../layouts/AppLayout.vue';
import ReceiptVerifyView from '../../views/ReceiptVerifyView.vue';

import HomeView from '../../views/HomeView.vue';
import ActivityView from '../../views/ActivityView.vue';
import ReceiveView from '../../views/ReceiveView.vue';
import MoneyMovementView from '../../views/MoneyMovementView.vue';

import CryptoViewBuy from '../../views/Crypto/CryptoViewBuy.vue';
import CryptoViewInfo from '../../views/Crypto/CryptoViewInfo.vue';
import CryptoViewSell from '../../views/Crypto/CryptoViewSell.vue';

import CryptoAddView from '../../views/Crypto/Add/CryptoAddView.vue';
import CryptoDerivationView from '../../views/Crypto/Derivation/CryptoDerivationView.vue';
import CryptoExchangeView from '../../views/Crypto/Exchange/CryptoSwapView.vue';
import CryptoExportView from '../../views/Crypto/Export/CryptoExportView.vue';
import CryptoHistoryView from '../../views/Crypto/History/CryptoHistoryView.vue';
import CryptoImportView from '../../views/Crypto/Import/CryptoImportView.vue';
import CryptoIndexView from '../../views/Crypto/Index/CryptoIndexView.vue';
import CryptoReceiveView from '../../views/Crypto/Receive/CryptoReceiveView.vue';
import CryptoSendView from '../../views/Crypto/Send/CryptoSendView.vue';
import CryptoStakingView from '../../views/Crypto/Staking/CryptoStakingView.vue';

import SettingsAccountView from '../../views/Settings/Account/SettingsAccountView.vue';
import SettingsHardwareView from '../../views/Settings/Hardware/SettingsHardwareView.vue';
import SettingsPinView from '../../views/Settings/Pin/SettingsPinView.vue';
import SettingsTorView from '../../views/Settings/Tor/SettingsTorView.vue';
import SettingsAdvancedView from '../../views/Settings/SettingsAdvancedView.vue';
import SettingsHelpView from '../../views/Settings/SettingsHelpView.vue';
import SettingsView from '../../views/Settings/SettingsView.vue';
import SettingsRecoveryView from '../../views/Settings/SettingsRecoveryView.vue';
import SettingsWalletConnectView from '../../views/Settings/WalletConnect/WalletConnectView.vue';

import CardsView from '../../views/Cards/CardsView.vue';

import NotFound from '../../views/NotFound.vue';

import BaseExchange from '../../lib/exchanges/BaseExchange.js';
import { parseCryptoURI } from '../../lib/cryptoURI.js';
import schemes from '../../lib/schemes.js';

const CRYPTO_ID = ':cryptoId([A-Za-z0-9-_:]+@[a-z0-9-]+)';

const app = [
  { path: '/receipt', name: 'receipt.verify', component: ReceiptVerifyView },
  {
    path: '/',
    component: AppLayout,
    children: [{
      path: '',
      name: 'home',
      component: HomeView,
    }, {
      path: 'add-money',
      name: 'add-money',
      component: MoneyMovementView,
      props: { direction: 'add' },
      meta: { focusedFlow: true },
    }, {
      path: 'withdraw',
      name: 'withdraw',
      component: MoneyMovementView,
      props: { direction: 'withdraw' },
      meta: { focusedFlow: true },
    }, {
      path: 'activity',
      name: 'activity',
      component: ActivityView,
      meta: { activityView: true },
    }, {
      path: 'receive',
      name: 'receive',
      component: ReceiveView,
    }, {
      path: 'referrals', name: 'referrals', component: ReferralsView, meta: { navigation: 'settings' },
    }, {
      path: 'settings',
      meta: { navigation: 'settings' },
      children: [{
        path: '',
        name: 'settings',
        component: SettingsView,
      }, {
        path: 'account',
        name: 'settings.account',
        component: SettingsAccountView,
      }, {
        path: 'advanced', name: 'settings.advanced', component: SettingsAdvancedView,
      }, { path: 'help', name: 'settings.help', component: SettingsHelpView,
      }, { path: 'recovery',
        name: 'settings.recovery',
        component: SettingsRecoveryView,
      }, {
        path: 'hardware',
        name: 'settings.hardware',
        meta: { focusedFlow: true },
        component: SettingsHardwareView,
      }, {
        path: 'pin',
        name: 'settings.pin',
        meta: { focusedFlow: true },
        component: SettingsPinView,
      }, {
        path: 'tor',
        name: 'settings.tor',
        component: SettingsTorView,
      }, {
        path: 'walletconnect',
        name: 'settings.walletconnect',
        component: SettingsWalletConnectView,
      }],
    }, {
      path: `add/${CRYPTO_ID}`,
      redirect(to) {
        return {
          name: 'crypto.add',
          params: {},
          query: { cryptoId: to.params.cryptoId },
        };
      },
    }, {
      path: 'add',
      name: 'crypto.add',
      component: CryptoAddView,
    }, {
      path: CRYPTO_ID,
      meta: { crypto: true },
      children: [
        {
          path: '',
          name: 'crypto',
          component: CryptoIndexView,
        },
        {
          path: 'buy',
          name: 'crypto.buy',
          meta: { focusedFlow: true, preserveQueryState: true },
          component: CryptoViewBuy,
        },
        {
          path: 'sell',
          name: 'crypto.sell',
          meta: { focusedFlow: true, preserveQueryState: true },
          component: CryptoViewSell,
        },
        {
          path: 'info',
          name: 'crypto.info',
          component: CryptoViewInfo,
        },
        {
          path: 'derivation',
          name: 'crypto.derivation',
          component: CryptoDerivationView,
        },
        {
          path: 'export',
          name: 'crypto.export',
          meta: { focusedFlow: true },
          component: CryptoExportView,
        },
        {
          path: 'history',
          name: 'crypto.history',
          component: CryptoHistoryView,
        },
        {
          path: 'receive',
          name: 'crypto.receive',
          component: CryptoReceiveView,
        },
        {
          path: 'send',
          name: 'crypto.send',
          meta: { focusedFlow: true },
          component: CryptoSendView,
        },
        {
          path: 'exchange',
          name: 'crypto.exchange',
          redirect: { name: 'crypto.swap' },
        },
        {
          path: 'swap',
          name: 'crypto.swap',
          meta: { focusedFlow: true },
          component: CryptoExchangeView,
        },
        {
          path: 'import',
          name: 'crypto.import',
          meta: { focusedFlow: true },
          component: CryptoImportView,
        },
        {
          path: 'staking',
          name: 'crypto.staking',
          component: CryptoStakingView,
        },
      ],
    }, {
      //path: 'bip21/:data',
      path: `${CRYPTO_ID}?/bip21/:data`,
      redirect(to) {
        try {
          const parsed = parseCryptoURI(to.params.data);
          const crypto = parsed.scheme ? schemes.find((item) => item.scheme === parsed.scheme) : schemes[0];
          if (crypto) {
            return {
              name: 'crypto.send',
              query: {
                address: parsed.address,
                amount: parsed.amount,
                destinationTag: BaseExchange.EXTRA_ID.includes(crypto._id) ? parsed.destinationTag : undefined,
              },
              params: {
                cryptoId: parsed.token ? `${parsed.token}@base` : to.params.cryptoId || crypto._id,
              },
            };
          }
        } catch (err) {
          console.error('Midori Wallet operation failed');
        }
        return { name: 'home' };
      },
    },
    {
      path: 'cards',
      name: 'cards',
      component: CardsView,
      meta: { requiresCards: true },
    }],
    meta: { requiresAuth: true },
  },
  {
    path: '/wc',
    redirect(to) {
      return { name: 'settings.walletconnect', query: to.query };
    },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'notfound',
    component: NotFound,
  },
];

export default app;
