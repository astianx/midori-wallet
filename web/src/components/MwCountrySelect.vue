<script>
import { useId } from 'vue';
import { fieldProps, useFormField } from './MwForm/field.js';
import MwFormElement from './MwForm/MwFormElement.vue';
import MwFormInput from './MwForm/MwFormInput.vue';
import MwModal from './MwModal.vue';
import MwAppIcon from './MwAppIcon.vue';
const searchable = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();
export default {
  components: { MwFormElement, MwFormInput, MwModal, MwAppIcon },
  props: { ...fieldProps, modelValue: { type: String, default: '' }, options: { type: Array, required: true }, label: { type: String, default: '' }, error: { type: [String,Boolean], default: false } },
  emits: ['update:modelValue'],
  setup(props) { return { ...useFormField(props), dialogId: `countries-${useId()}` }; },
  data() { return { show: false, query: '' }; },
  computed: {
    countries() {
      let names;
      try { names = new Intl.DisplayNames([this.$i18n.locale], { type: 'region' }); } catch { /* API names remain available. */ }
      return this.options.filter(item => item.value).map(item => { let name; try { name = names?.of(item.value); } catch { /* Fall back to the supplied name. */ } return { ...item, name: name || item.name, search: searchable(`${item.name} ${name || ''} ${item.value}`) }; }).sort((a,b) => a.name.localeCompare(b.name,this.$i18n.locale));
    },
    selected() { return this.countries.find(item => item.value === this.modelValue); },
    filtered() { const query = searchable(this.query.trim()); return this.countries.filter(item => item.search.includes(query)); },
    initialFocus() { return this.modelValue ? `[data-country="${window.CSS.escape(this.modelValue)}"]` : '[data-country]'; },
  },
  watch: { disabled(value) { if (value) this.show = false; } },
  methods: {
    open() { if (!this.disabled && !this.isLoading) { this.query = ''; this.show = true; } },
    choose(value) { if (this.disabled) return; if (value !== this.modelValue) this.$emit('update:modelValue', value); this.show = false; },
    navigate(event) {
      if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
      const nodes = [...event.currentTarget.querySelectorAll('[role="option"]')], index = nodes.indexOf(document.activeElement);
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? nodes.length - 1 : Math.min(nodes.length - 1, Math.max(0,index + (event.key === 'ArrowDown' ? 1 : -1)));
      nodes[next]?.focus();
    },
  },
};
</script>
<template>
  <MwFormElement class="&" v-bind="$props" :controlId="controlId" :errorId="errorId">
    <button v-bind="fieldAttrs" type="button" role="combobox" aria-haspopup="dialog" :aria-expanded="show" :aria-controls="dialogId" class="&__trigger" @click="open" @keydown.down.prevent="open"><span>{{ selected?.name || $t('Select country') }}</span><MwAppIcon name="chevron" /></button>
  </MwFormElement>
  <MwModal :show="show" :title="label" :initialFocus="initialFocus" @close="show = false">
    <div :id="dialogId" class="&__picker">
      <MwFormInput v-model="query" type="search" :ariaLabel="$t('Search')" :placeholder="$t('Search')" />
      <ul class="&__list" role="listbox" :aria-label="label" @keydown="navigate"><li v-for="item in filtered" :key="item.value" role="presentation"><button type="button" role="option" :data-country="item.value" :aria-selected="modelValue === item.value" @click="choose(item.value)"><span class="&__code" aria-hidden="true">{{ item.value }}</span><span>{{ item.name }}</span><MwAppIcon v-if="modelValue === item.value" name="check" /></button></li></ul>
      <p v-if="!filtered.length" role="status">{{ $t('No results') }}</p>
    </div>
  </MwModal>
</template>
<style lang="scss">
.#{ $filename } {
  &__trigger { display: flex; align-items: center; justify-content: space-between; gap: var(--space-sm); width: 100%; min-height: 2rem; padding: 0; text-align: start; font: inherit; }
  &__trigger > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  &__trigger > svg { width: 1rem; height: 1rem; flex: none; transform: rotate(90deg); }
  &__picker { display: flex; min-height: 0; flex-direction: column; gap: var(--space-sm); }
  &__list { max-height: min(50dvh, 24rem); overflow-y: auto; overscroll-behavior: contain; margin: 0; padding: 0; list-style: none; }
  &__list button { display: flex; align-items: center; gap: var(--space-sm); width: 100%; min-height: 3rem; padding: var(--space-xs); border-radius: var(--radius-control); text-align: start; font-size: var(--text-label); }
  &__list button[aria-selected='true'], &__list button:hover { background: var(--color-surface-tint); color: var(--color-accent); }
  &__list button > svg { width: 1rem; height: 1rem; margin-inline-start: auto; flex: none; }
  &__code { display: grid; place-items: center; flex: none; min-width: 2rem; min-height: 2rem; background: var(--color-surface-subtle); border-radius: var(--radius-control); color: var(--color-muted); font-size: 0.75rem; }
}
</style>
