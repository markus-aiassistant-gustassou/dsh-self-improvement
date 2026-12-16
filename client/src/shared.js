import { styles } from './data.js';
import { createSearchableSelect } from './searchable-select.js';

/**
 * Shared browser controls for the panel and the settings page.
 *
 * Every single-select is the local searchable select built on the native
 * Menu atom; there is no native select element anywhere in the plugin UI.
 */
export function createShared({ React, h, ui }) {
  const { Menu } = ui;
  const SearchableSelect = createSearchableSelect({ React, Menu });

  function select(t, label, options, value, onChange, extra = {}) {
    const normalized = options.map(([optionValue, optionLabel, disabled]) => ({
      value: optionValue,
      label: optionLabel,
      disabled: disabled === true,
    }));
    return h(SearchableSelect, {
      label,
      value: value ?? '',
      options: normalized,
      onChange,
      placeholder: extra.placeholder ?? t('selectPlaceholder'),
      searchLabel: extra.searchLabel ?? t('searchOptions'),
      emptyMessage: t('noMatches'),
      clearLabel: t('clearSearch'),
      disabled: extra.disabled === true,
      portal: extra.portal !== false,
    });
  }

  function contentLanguages(summary, current) {
    const configured = summary?.config?.language ?? 'en';
    const value = current ?? configured;
    const configuredList = Array.isArray(summary?.config?.languages) && summary.config.languages.length > 0
      ? summary.config.languages
      : ['en', 'pt-BR', 'es', 'fr', 'de', 'it', 'ja', 'zh-CN'];
    const known = [...new Set(configuredList.map(String))];
    const options = known.includes(value) ? known : [...known, value];
    return { value, options, fallback: !known.includes(value) };
  }

  /**
   * Content language picker. This is product configuration (the language the
   * entries are written in), not the host UI locale; the UI follows the shell.
   */
  function contentLanguageControl(t, summary, current, onChange, saved) {
    const state = contentLanguages(summary, current);
    return h(
      'div',
      { style: { display: 'flex', alignItems: 'flex-end', gap: 6 } },
      select(t, t('contentLanguage'), state.options.map((code) => [code, code]), state.value, onChange),
      saved !== undefined && saved === state.value ? h('span', { style: styles.pill }, t('contentLanguageSaved')) : null,
      state.fallback ? h('span', { style: styles.pill }, t('contentLanguageFallback')) : null,
    );
  }

  /** Decision-mode picker: agent writes the rule, manual keeps the approval step. */
  function modeControl(t, current, onChange, saved) {
    const value = current === 'agent' ? 'agent' : 'manual';
    return h(
      'div',
      { style: { display: 'flex', alignItems: 'flex-end', gap: 6 } },
      select(t, t('mode'), [['agent', t('modeAgent')], ['manual', t('modeManual')]], value, onChange),
      saved !== undefined ? h('span', { style: styles.pill }, t('modeSaved')) : null,
    );
  }

  function field(t, key, control) {
    const label = t(key);
    const labelled = React.isValidElement(control) && control.props['aria-label'] === undefined
      ? React.cloneElement(control, { 'aria-label': label })
      : control;
    return h('div', { style: styles.field }, h('span', { style: styles.label }, label), labelled);
  }

  function textarea(value, onChange, rows) {
    return h('textarea', {
      style: styles.textarea,
      rows: rows ?? 3,
      value: value ?? '',
      onChange: (event) => onChange(event.target.value),
    });
  }

  return { SearchableSelect, select, contentLanguages, contentLanguageControl, modeControl, field, textarea };
}
