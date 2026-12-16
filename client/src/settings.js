import { BASE, NS, en, styles, translate } from './data.js';
import { createShared } from './shared.js';

const TAB_DEFS = [
  ['assistant', 'settingsAssistant', 'si-settings-tab-assistant', 'si-settings-panel-assistant'],
  ['memory', 'settingsMemory', 'si-settings-tab-memory', 'si-settings-panel-memory'],
  ['capture', 'settingsCapture', 'si-settings-tab-capture', 'si-settings-panel-capture'],
  ['promotion', 'settingsPromotion', 'si-settings-tab-promotion', 'si-settings-panel-promotion'],
  ['judge', 'settingsJudge', 'si-settings-tab-judge', 'si-settings-panel-judge'],
  ['ruleset', 'tabRuleset', 'si-settings-tab-ruleset', 'si-settings-panel-ruleset'],
  ['scoped', 'tabScoped', 'si-settings-tab-scoped', 'si-settings-panel-scoped'],
  ['consolidate', 'tabConsolidate', 'si-settings-tab-consolidate', 'si-settings-panel-consolidate'],
  ['info', 'settingsInfo', 'si-settings-tab-info', 'si-settings-panel-info'],
];

export function createSettings({ React, h, ui }) {
  const { SegmentedTabs, Switch, Input, Button } = ui;
  const { select, contentLanguages } = createShared({ React, h, ui });

  function PluginSettings({ t: propT, ctx }) {
    const [summary, setSummary] = React.useState(undefined);
    const [draft, setDraft] = React.useState(undefined);
    const [loading, setLoading] = React.useState(true);
    const [saving, setSaving] = React.useState(false);
    const [saved, setSaved] = React.useState(false);
    const [error, setError] = React.useState(undefined);
    const [activeTab, setActiveTab] = React.useState('assistant');

    const t = typeof propT === 'function'
      ? propT
      : ctx && ctx.locale && typeof ctx.locale.bind === 'function'
        ? ctx.locale.bind(NS)
        : (key, vars) => translate(en, key, vars);

    const tRef = React.useRef(t);
    tRef.current = t;

    const load = React.useCallback(async () => {
      setError(undefined);
      setLoading(true);
      try {
        const response = await fetch(`${BASE}/summary`, { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error(tRef.current('requestFailed'));
        const data = await response.json();
        setSummary(data);
        setDraft(data.config ?? {});
      } catch (failure) {
        setError(failure instanceof TypeError ? tRef.current('unreachable') : String(failure?.message ?? failure));
      } finally {
        setLoading(false);
      }
    }, []);

    React.useEffect(() => {
      load();
    }, [load]);

    async function persist(patch) {
      setSaved(false);
      setError(undefined);
      setSaving(true);
      try {
        const response = await fetch(`${BASE}/settings`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ config: patch }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error?.message ?? t('requestFailed'));
        if (payload?.config) setDraft((current) => ({ ...current, ...payload.config }));
        setSaved(true);
      } catch (failure) {
        setError(failure instanceof TypeError ? t('unreachable') : String(failure?.message ?? failure));
      } finally {
        setSaving(false);
      }
    }

    function setTop(key, value) {
      setDraft((current) => ({ ...current, [key]: value }));
      persist({ [key]: value });
    }

    function setSection(key, value) {
      setDraft((current) => ({ ...current, [key]: value }));
      persist({ [key]: value });
    }

    function section(key) {
      return draft?.[key] !== null && typeof draft?.[key] === 'object' ? draft[key] : {};
    }

    function toggle(key, field, value) {
      setSection(key, { ...section(key), [field]: value });
    }

    function number(key, field, value, commit = false) {
      const next = { ...section(key), [field]: value };
      setDraft((current) => ({ ...current, [key]: next }));
      if (commit) persist({ [key]: next });
    }

    const header = [
      h('h2', { key: 'title', style: { ...styles.sectionTitle, margin: '0 0 4px' } }, t('settingsTitle')),
      h('p', { key: 'intro', style: { ...styles.note, marginTop: 0 } }, t('settingsIntro')),
    ];

    if (loading && draft === undefined) {
      return h(
        'div',
        { style: styles.settingsRoot, 'data-plugin-settings': true },
        ...header,
        h('p', { style: styles.note }, t('settingsLoading')),
      );
    }

    if (draft === undefined) {
      return h(
        'div',
        { style: styles.settingsRoot, 'data-plugin-settings': true },
        ...header,
        error
          ? h(
              'div',
              { role: 'alert', style: styles.error },
              h('p', { style: { margin: 0 } }, error),
              h(
                'div',
                { style: { marginTop: 8 } },
                h(Button, { variant: 'outline', size: 'sm', onClick: load }, t('retry')),
              ),
            )
          : null,
      );
    }

    const recall = section('recall');
    const review = section('review');
    const capture = section('capture');
    const promotion = section('promotion');
    const autoResolve = section('autoResolve');
    const judge = section('judge');
    const consolidate = section('consolidate');
    const scoped = section('scoped');
    const ruleset = section('ruleset');

    const toggleRow = (label, checked, onChange) =>
      h(
        'div',
        { key: label, style: styles.settingsRow },
        h('span', { style: styles.settingsRowLabel }, label),
        h(Switch, {
          checked: checked === true,
          onChange,
          label,
          disabled: saving,
        }),
      );

    const numberRow = (id, label, value, min, max, onChange, onCommit, step) =>
      h(
        'label',
        { key: id, style: styles.settingsFieldBox, htmlFor: id },
        h('span', { style: styles.settingsFieldLabel }, label),
        h(Input, {
          id,
          type: 'number',
          min,
          max,
          ...(step !== undefined ? { step } : {}),
          disabled: saving,
          style: { width: 150 },
          value: value ?? '',
          onChange: (event) => onChange(Number(event.target.value)),
          onBlur: (event) => onCommit(Number(event.target.value)),
        }),
      );

    const selectRow = (key, control, hint) =>
      h(
        'div',
        { key, style: styles.settingsFieldBox },
        control,
        hint ? h('p', { style: { ...styles.note, marginTop: 2 } }, hint) : null,
      );

    const languageState = contentLanguages(summary, draft.language);

    function assistantPanel() {
      return [
        h(
          'div',
          { key: 'language', style: styles.settingsFieldBox },
          select(
            t,
            t('contentLanguage'),
            languageState.options.map((code) => [code, code]),
            languageState.value,
            (value) => setTop('language', value),
            { disabled: saving },
          ),
          languageState.fallback
            ? h('span', { style: { ...styles.pill, alignSelf: 'flex-start' } }, t('contentLanguageFallback'))
            : null,
          h('p', { style: { ...styles.note, marginTop: 2 } }, t('settingsLanguageHint')),
        ),
        selectRow(
          'mode',
          select(
            t,
            t('mode'),
            [['agent', t('modeAgent')], ['manual', t('modeManual')]],
            promotion.mode ?? 'manual',
            (value) => setSection('promotion', { ...promotion, mode: value }),
            { disabled: saving },
          ),
        ),
      ];
    }

    function memoryPanel() {
      return [
        toggleRow(t('settingsRecall'), recall.enabled !== false, (value) => toggle('recall', 'enabled', value)),
        numberRow(
          'si-settings-recall-items',
          t('settingsRecallItems'),
          recall.maxItems ?? 2,
          1,
          5,
          (value) => number('recall', 'maxItems', value),
          (value) => number('recall', 'maxItems', value, true),
        ),
        toggleRow(t('settingsReview'), review.enabled !== false, (value) => toggle('review', 'enabled', value)),
        toggleRow(t('settingsReviewAuto'), review.autoApply !== false, (value) => toggle('review', 'autoApply', value)),
        toggleRow(t('settingsReviewDue'), review.notifyDue !== false, (value) => toggle('review', 'notifyDue', value)),
        numberRow(
          'si-settings-review-batch',
          t('settingsReviewBatch'),
          review.maxPerRun ?? 5,
          1,
          20,
          (value) => number('review', 'maxPerRun', value),
          (value) => number('review', 'maxPerRun', value, true),
        ),
      ];
    }

    function capturePanel() {
      return [
        toggleRow(t('settingsCaptureEnabled'), capture.enabled !== false, (value) => toggle('capture', 'enabled', value)),
        toggleRow(t('settingsCaptureNudge'), capture.nudge !== false, (value) => toggle('capture', 'nudge', value)),
        toggleRow(t('settingsSkipInstructions'), capture.skipAgentInstructions !== false, (value) =>
          toggle('capture', 'skipAgentInstructions', value),
        ),
        numberRow(
          'si-settings-repeat-threshold',
          t('settingsRepeat'),
          capture.repeatThreshold ?? 2,
          2,
          10,
          (value) => number('capture', 'repeatThreshold', value),
          (value) => number('capture', 'repeatThreshold', value, true),
        ),
      ];
    }

    function promotionPanel() {
      return [
        toggleRow(t('settingsAutoApply'), promotion.autoApply === true, (value) => toggle('promotion', 'autoApply', value)),
        toggleRow(t('settingsAutoResolve'), autoResolve.enabled === true, (value) => toggle('autoResolve', 'enabled', value)),
      ];
    }

    function judgePanel() {
      return [
        toggleRow(t('settingsJudgeEnabled'), judge.enabled !== false, (value) => toggle('judge', 'enabled', value)),
        numberRow(
          'si-settings-judge-batch',
          t('settingsJudgeBatch'),
          judge.maxEntriesPerRun ?? 5,
          1,
          20,
          (value) => number('judge', 'maxEntriesPerRun', value),
          (value) => number('judge', 'maxEntriesPerRun', value, true),
        ),
      ];
    }

    function rulesetPanel() {
      return [
        toggleRow(t('settingsRulesetEnabled'), ruleset.enabled !== false, (value) => toggle('ruleset', 'enabled', value)),
        toggleRow(t('settingsRulesetAutoExport'), ruleset.autoExport !== false, (value) => toggle('ruleset', 'autoExport', value)),
        toggleRow(t('settingsRulesetOnlyChecked'), ruleset.exportOnlyChecked !== false, (value) =>
          toggle('ruleset', 'exportOnlyChecked', value),
        ),
        toggleRow(t('settingsRulesetRemind'), ruleset.remindAfterChange !== false, (value) =>
          toggle('ruleset', 'remindAfterChange', value),
        ),
      ];
    }

    function scopedPanel() {
      return [
        toggleRow(t('settingsScopedEnabled'), scoped.enabled !== false, (value) => toggle('scoped', 'enabled', value)),
        numberRow(
          'si-settings-scoped-rules',
          t('settingsScopedRules'),
          scoped.maxRules ?? 3,
          1,
          5,
          (value) => number('scoped', 'maxRules', value),
          (value) => number('scoped', 'maxRules', value, true),
        ),
        numberRow(
          'si-settings-scoped-chars',
          t('settingsScopedChars'),
          scoped.maxChars ?? 1200,
          200,
          3000,
          (value) => number('scoped', 'maxChars', value),
          (value) => number('scoped', 'maxChars', value, true),
        ),
      ];
    }

    function consolidatePanel() {
      return [
        numberRow(
          'si-settings-threshold',
          t('settingsThreshold'),
          consolidate.threshold ?? 0.55,
          0.3,
          0.95,
          (value) => number('consolidate', 'threshold', value),
          (value) => number('consolidate', 'threshold', value, true),
          0.05,
        ),
        numberRow(
          'si-settings-clusters',
          t('settingsClusters'),
          consolidate.maxClusters ?? 20,
          1,
          50,
          (value) => number('consolidate', 'maxClusters', value),
          (value) => number('consolidate', 'maxClusters', value, true),
        ),
      ];
    }

    function infoPanel() {
      return [
        h(
          'p',
          { key: 'store', style: { ...styles.note, marginTop: 0 } },
          `${t('settingsStore')}: ${summary?.stats?.dir ?? summary?.config?.dataDir ?? '—'}`,
        ),
        h('p', { key: 'version', style: styles.note }, `${t('settingsVersion')}: ${summary?.version ?? '—'}`),
        h('p', { key: 'profile', style: { ...styles.note } }, t('settingsProfile')),
      ];
    }

    const panelContents = {
      assistant: assistantPanel,
      memory: memoryPanel,
      capture: capturePanel,
      promotion: promotionPanel,
      judge: judgePanel,
      ruleset: rulesetPanel,
      scoped: scopedPanel,
      consolidate: consolidatePanel,
      info: infoPanel,
    };

    const activeDef = TAB_DEFS.find((def) => def[0] === activeTab) ?? TAB_DEFS[0];
    const items = TAB_DEFS.map(([value, labelKey, id, panelId]) => ({
      value,
      label: t(labelKey),
      id,
      panelId,
    }));

    return h(
      'div',
      { style: styles.settingsRoot, 'data-plugin-settings': true },
      ...header,
      error ? h('div', { role: 'alert', style: { ...styles.error, marginBottom: 10 } }, error) : null,
      saved ? h('div', { role: 'status', style: { ...styles.banner, marginBottom: 10 } }, t('settingsSaved')) : null,
      h(
        'div',
        { style: styles.tabsWrap },
        h(
          'div',
          { style: styles.tabsInnerWide },
          h(SegmentedTabs, {
            items,
            value: activeDef[0],
            onChange: setActiveTab,
            label: t('settingsCategories'),
          }),
        ),
      ),
      h(
        'div',
        {
          role: 'tabpanel',
          id: activeDef[3],
          'aria-labelledby': activeDef[2],
          style: styles.settingsPanel,
        },
        ...(panelContents[activeDef[0]] ?? assistantPanel)(),
      ),
    );
  }

  return PluginSettings;
}
