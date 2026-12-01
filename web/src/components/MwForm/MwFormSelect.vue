<script>
import { fieldProps, useFormField } from './field.js';
import MwFormElement from './MwFormElement.vue';

import TrailingIcon from '../../assets/svg/trailing.svg';

export default {
  setup(props) { return useFormField(props); },
  components: {
    MwFormElement,
    TrailingIcon,
  },
  props: {
    ...fieldProps,
    modelValue: {
      type: [String, Number],
      default: '',
    },
    options: {
      type: Array,
      required: true,
    },
    label: {
      type: String,
      default: undefined,
    },
    error: {
      type: [String, Boolean],
      default: false,
    },
    small: {
      type: Boolean,
      default: false,
    },
    info: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['update:modelValue'],
};
</script>

<template>
  <MwFormElement
    class="&"
    v-bind="$props"
    :controlId="controlId"
    :errorId="errorId"
    :disabled="disabled"
    :isLoading="isLoading"
    :success="success"
    :hint="hint"
  >
    <div
      v-if="$slots.before"
      class="&__icon-before"
    >
      <slot name="before" />
    </div>
    <select
      v-bind="fieldAttrs"
      class="&__select"
      :value="modelValue"
      @change="$emit('update:modelValue', $event.target.value)"
    >
      <option
        v-for="option in options"
        :key="option.value"
        :value="option.value"
      >
        {{ option.name }}
      </option>
    </select>
    <div
      v-if="$slots.after"
      class="&__icon-after"
    >
      <slot name="after" />
    </div>
    <div
      class="&__icon-after"
    >
      <TrailingIcon />
    </div>
  </MwFormElement>
</template>

<style lang="scss">
  .#{ $filename } {
    &__select {
      appearance: none;
      flex: 1;
      min-width: 0;
      width: 100%;
      min-height: 3rem;
      padding: var(--space-xs) var(--space-sm);
      color: inherit;
      font: inherit;
      background: transparent;
      cursor: pointer;
      &:disabled { cursor: not-allowed; }
    }
    &.mw-form-element--small &__select { min-height: 2.75rem; }

    &__icon-before,
    &__icon-after {
      width: var(--spacing-xl);
      height: var(--spacing-xl);
      flex-shrink: 0;
      pointer-events: none;
    }
  }
  body .mw-form-select .mw-form-element__box { padding: 0; }
  .mw-form-select__icon-before { margin-inline-start: var(--space-sm); }
  .mw-form-select__icon-after { margin-inline-end: var(--space-sm); }
</style>
