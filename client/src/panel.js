import { BASE, en, styles, translate } from './data.js';
import { createShared } from './shared.js';
import { EMPTY_FILTER, pageCount, clampPage, offsetFor, entriesFilter, promotionsFilter, isEntriesClean, isPromotionsClean, isStatusActive, isDueActive, isVerdictActive } from './logic.js';

export function createPanel({ React, h, ui }) {
  const {
    Button, Tooltip, Modal, Switch, Checkbox, Input, SegmentedTabs, Pill, IconSettingsOutlineRegular,
  } = ui;
  const { select, contentLanguageControl, modeControl, field, textarea } = createShared({ React, h, ui });
  function Panel({ t: hostT, refreshSeconds, openSettings }) {
    const [summary, setSummary] = React.useState(undefined);
    const [rows, setRows] = React.useState([]);
    const [error, setError] = React.useState(undefined);
    const [loading, setLoading] = React.useState(true);
    const [filter, setFilter] = React.useState({ ...EMPTY_FILTER });
    const [tab, setTab] = React.useState('entries');
    const [page, setPage] = React.useState(1);
    const [pageSize, setPageSize] = React.useState(25);
    const [rowTotal, setRowTotal] = React.useState(0);
    const [awaitingEntries, setAwaitingEntries] = React.useState([]);
    const [awaitingPromotions, setAwaitingPromotions] = React.useState([]);
    const [open, setOpen] = React.useState(undefined);
    const [draft, setDraft] = React.useState(undefined);
    const [saved, setSaved] = React.useState(undefined);
    const [language, setLanguage] = React.useState(undefined);
    const [languageSaved, setLanguageSaved] = React.useState(undefined);
    const [modeSaved, setModeSaved] = React.useState(undefined);
    const [judge, setJudge] = React.useState(undefined);
    const [judgeForm, setJudgeForm] = React.useState(undefined);
    const [judgeOpen, setJudgeOpen] = React.useState(false);
    const [promptOpen, setPromptOpen] = React.useState(false);
    const [judgeBusy, setJudgeBusy] = React.useState(false);
    const [judgeResult, setJudgeResult] = React.useState(undefined);
    const [judgeSaved, setJudgeSaved] = React.useState(false);
    const [probe, setProbe] = React.useState(undefined);
    const [reviewOpen, setReviewOpen] = React.useState(false);
    const [review, setReview] = React.useState(undefined);
    const [reviewMode, setReviewMode] = React.useState('manual');
    const [reviewBusy, setReviewBusy] = React.useState(false);
    const [reviewRun, setReviewRun] = React.useState(undefined);
    const [reviewMessage, setReviewMessage] = React.useState(undefined);
    const [reviewError, setReviewError] = React.useState(undefined);
    const [reviewEdits, setReviewEdits] = React.useState({});
    const [reviewVerdicts, setReviewVerdicts] = React.useState({});
    const [consolidateOpen, setConsolidateOpen] = React.useState(false);
    const [consolidate, setConsolidate] = React.useState(undefined);
    const [consolidateBusy, setConsolidateBusy] = React.useState(false);
    const [consolidateError, setConsolidateError] = React.useState(undefined);
    const [consolidateMessage, setConsolidateMessage] = React.useState(undefined);
    const [ruleset, setRuleset] = React.useState(undefined);
    const [rulesetOpen, setRulesetOpen] = React.useState(false);
    const [rulesetBusy, setRulesetBusy] = React.useState(false);
    const [rulesetMessage, setRulesetMessage] = React.useState(undefined);
    const [rulesetError, setRulesetError] = React.useState(undefined);
    const [confirm, setConfirm] = React.useState(undefined);
    const loadGeneration = React.useRef(0);
    const loadAbort = React.useRef(undefined);
    const [narrow, setNarrow] = React.useState(() => {
      try {
        return window.matchMedia('(max-width: 760px)').matches;
      } catch {
        return false;
      }
    });

    React.useEffect(() => {
      let media;
      try {
        media = window.matchMedia('(max-width: 760px)');
      } catch {
        return undefined;
      }
      const update = () => setNarrow(media.matches);
      update();
      media.addEventListener?.('change', update);
      return () => media.removeEventListener?.('change', update);
    }, []);

    // The UI follows the host locale, never the content-language setting.
    const t = typeof hostT === 'function' ? hostT : (key, vars) => translate(en, key, vars);
    const label = (prefix, value) => {
      if (value === undefined || value === null || value === '') return '—';
      const key = `${prefix}.${value}`;
      const text = t(key);
      return text === key ? String(value) : text;
    };
    const typeLabel = (value) => label('type', value);
    const statusLabel = (value) => label('status', value);
    const verdictLabel = (value) => label('verdict', value);
    const judgementLabel = (value) => label('judgement', value);
    const memoryLabel = (value) => label('memory', value);
    const targetLabel = (value) => label('target', value);
    const priorityLabel = (value) => label('priority', value);

    const load = React.useCallback(async () => {
      const generation = ++loadGeneration.current;
      loadAbort.current?.abort();
      const controller = new AbortController();
      loadAbort.current = controller;
      try {
        const base = { headers: { accept: 'application/json' }, signal: controller.signal };
        if (tab === 'awaiting') {
          const [nextSummary, entryList, promoList, nextJudge, nextRuleset] = await Promise.all([
            fetch(`${BASE}/summary`, base).then((r) => r.json()),
            fetch(`${BASE}/entries?kind=entry&status=pending&limit=10`, base).then((r) => r.json()),
            fetch(`${BASE}/entries?kind=promotion&limit=100`, base).then((r) => r.json()),
            fetch(`${BASE}/judge`, base).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined),
            fetch(`${BASE}/ruleset`, base).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined),
          ]);
          if (generation !== loadGeneration.current) return;
          setSummary(nextSummary);
          setAwaitingEntries(Array.isArray(entryList.entries) ? entryList.entries : []);
          setAwaitingPromotions(
            (Array.isArray(promoList.entries) ? promoList.entries : []).filter((row) => ['pending', 'proposed'].includes(String(row.state ?? ''))),
          );
          setRows([]);
          setRowTotal(0);
          if (nextRuleset !== undefined) setRuleset(nextRuleset);
          if (nextJudge !== undefined) {
            setJudge(nextJudge);
            setJudgeForm((current) => current ?? nextJudge.config);
          }
          setError(undefined);
          return;
        }
        const kind = tab === 'promotions' ? 'promotion' : 'entry';
        const query = new URLSearchParams({
          kind,
          limit: String(pageSize),
          offset: String(offsetFor(page, pageSize)),
        });
        if (filter.q.length > 0) query.set('q', filter.q);
        if (kind === 'entry') {
          if (filter.type.length > 0) query.set('type', filter.type);
          if (filter.memory.length > 0) query.set('memory', filter.memory);
          if (filter.status.length > 0) query.set('status', filter.status);
          if (filter.judgement.length > 0) query.set('judgement', filter.judgement);
        } else {
          if (filter.state.length > 0) query.set('state', filter.state);
          if (filter.verdict.length > 0) query.set('verdict', filter.verdict);
          if (filter.due === true) query.set('dueReview', 'true');
        }
        const [nextSummary, list, nextJudge, nextRuleset] = await Promise.all([
          fetch(`${BASE}/summary`, base).then((r) => r.json()),
          fetch(`${BASE}/entries?${query.toString()}`, base).then((r) => r.json()),
          fetch(`${BASE}/judge`, base).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined),
          fetch(`${BASE}/ruleset`, base).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined),
        ]);
        if (generation !== loadGeneration.current) return;
        setSummary(nextSummary);
        const total = Number(list.total ?? 0);
        setRows(Array.isArray(list.entries) ? list.entries : []);
        setRowTotal(total);
        // An empty page falls back to the last page that exists. The clamp lives
        // in logic.js so the panel and its Node tests share one rule.
        setPage((current) => clampPage(current, total, pageSize));
        if (nextRuleset !== undefined) setRuleset(nextRuleset);
        if (nextJudge !== undefined) {
          setJudge(nextJudge);
          setJudgeForm((current) => current ?? nextJudge.config);
        }
        setError(undefined);
      } catch (failure) {
        if (failure?.name === 'AbortError' || generation !== loadGeneration.current) return;
        setError(String(failure?.message ?? failure));
      } finally {
        if (generation === loadGeneration.current) setLoading(false);
      }
    }, [tab, page, pageSize, filter.q, filter.type, filter.memory, filter.status, filter.judgement, filter.state, filter.verdict, filter.due]);

    React.useEffect(() => {
      load();
      const seconds = Number(refreshSeconds) > 0 ? Number(refreshSeconds) : 30;
      const timer = setInterval(load, seconds * 1000);
      return () => {
        clearInterval(timer);
        loadAbort.current?.abort();
      };
    }, [load, refreshSeconds]);

    async function send(path, body) {
      const response = await fetch(`${BASE}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => undefined);
      if (!response.ok) throw new Error(payload?.error?.message ?? t('requestFailed'));
      return payload;
    }

    async function get(path) {
      const response = await fetch(`${BASE}${path}`, { headers: { accept: 'application/json' } });
      const payload = await response.json().catch(() => undefined);
      if (!response.ok) throw new Error(payload?.error?.message ?? t('requestFailed'));
      return payload;
    }

    function button(labelText, onClick, options = {}) {
      const style = { ...(options.style ?? {}) };
      if (options.danger === true) style.color = 'var(--dsw-alias-state-error-primary)';
      if (options.fullWidth === true) style.width = '100%';
      return h(
        Button,
        {
          key: options.key,
          variant: options.variant ?? 'outline',
          size: options.size ?? 'sm',
          disabled: options.disabled === true,
          onClick,
          ...(Object.keys(style).length > 0 ? { style } : {}),
          ...(options.ariaLabel !== undefined ? { 'aria-label': options.ariaLabel } : {}),
        },
        labelText,
      );
    }

    function textInput(value, onChange, placeholder) {
      return h(Input, {
        value: value ?? '',
        placeholder: placeholder ?? '',
        onChange: (event) => onChange(event.target.value),
      });
    }

    function numberInput(value, onChange, bounds = {}) {
      return h(Input, {
        type: 'number',
        ...(bounds.min !== undefined ? { min: bounds.min } : {}),
        ...(bounds.max !== undefined ? { max: bounds.max } : {}),
        ...(bounds.step !== undefined ? { step: bounds.step } : {}),
        style: { width: 130 },
        value: value ?? '',
        onChange: (event) => onChange(Number(event.target.value)),
      });
    }

    async function openReview() {
      setReviewOpen(true);
      setReviewError(undefined);
      setReviewMessage(undefined);
      setReview(undefined);
      try {
        const payload = await get('/review');
        setReview(payload);
      } catch (failure) {
        setReviewError(String(failure?.message ?? failure));
      }
    }

    async function openConsolidate() {
      setConsolidateOpen(true);
      setConsolidateError(undefined);
      setConsolidateMessage(undefined);
      setConsolidate(undefined);
      try {
        setConsolidate(await get('/consolidate'));
      } catch (failure) {
        setConsolidateError(String(failure?.message ?? failure));
      }
    }

    async function mergeCluster(cluster) {
      setConsolidateBusy(true);
      setConsolidateError(undefined);
      setConsolidateMessage(undefined);
      try {
        const ids = cluster.items.map((item) => item.id).filter((id) => id !== cluster.canonical.id);
        await send('/consolidate', { canonical: cluster.canonical.id, ids });
        setConsolidateMessage(t('consolidateDone'));
        setConsolidate(await get('/consolidate'));
        await load();
      } catch (failure) {
        setConsolidateError(String(failure?.message ?? failure));
      } finally {
        setConsolidateBusy(false);
      }
    }

    async function refreshRuleset() {
      setRulesetError(undefined);
      try {
        setRuleset(await get('/ruleset'));
      } catch (failure) {
        setRulesetError(String(failure?.message ?? failure));
      }
    }

    async function reAuditRuleset() {
      setRulesetBusy(true);
      setRulesetError(undefined);
      setRulesetMessage(undefined);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 60000);
      try {
        const response = await fetch('/api/dsh-ruleset/audit', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ window_hours: Number(ruleset?.report?.windowHours ?? 720) || 720 }),
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => undefined);
        if (!response.ok || payload?.ok === false) {
          throw new Error(payload?.error?.message ?? `HTTP ${response.status}`);
        }
        setRulesetMessage(t('rulesetAudited'));
        await refreshRuleset();
      } catch (failure) {
        setRulesetError(failure?.name === 'AbortError' ? t('rulesetTimeout') : String(failure?.message ?? failure));
      } finally {
        clearTimeout(timer);
        setRulesetBusy(false);
      }
    }

    async function exportRuleset() {
      setRulesetBusy(true);
      setRulesetError(undefined);
      setRulesetMessage(undefined);
      try {
        const result = await send('/ruleset/export', {});
        setRulesetMessage(result?.instructions ?? t('rulesetExported'));
        await refreshRuleset();
      } catch (failure) {
        setRulesetError(String(failure?.message ?? failure));
      } finally {
        setRulesetBusy(false);
      }
    }

    async function refreshReview() {
      const [nextReview, nextSummary] = await Promise.all([get('/review'), get('/summary')]);
      setReview(nextReview);
      setSummary(nextSummary);
      return nextReview;
    }

    async function actOnReview(item, decision, extra = {}) {
      setReviewBusy(true);
      setReviewError(undefined);
      setReviewMessage(undefined);
      try {
        await send('/review', { id: item.id, decision, ...extra });
        setReviewMessage(`${item.id}: ${decision === 'keep' ? t('reviewKept') : decision === 'retire' ? t('reviewRetired') : decision === 'revise' ? t('reviewRevised') : t('reviewApplied')}`);
        await refreshReview();
      } catch (failure) {
        setReviewError(String(failure?.message ?? failure));
      } finally {
        setReviewBusy(false);
      }
    }

    async function runAgentReview() {
      setReviewBusy(true);
      setReviewError(undefined);
      setReviewRun(undefined);
      try {
        const payload = await send('/review/agent', { mode: reviewMode });
        setReviewRun(payload);
        await refreshReview();
      } catch (failure) {
        setReviewError(String(failure?.message ?? failure));
      } finally {
        setReviewBusy(false);
      }
    }

    async function save(id) {
      try {
        await send('/entry', { id, ...draft });
        setSaved(id);
        setOpen(undefined);
        setDraft(undefined);
        await load();
      } catch (failure) {
        setError(String(failure?.message ?? failure));
      }
    }

    async function applyLanguage(next) {
      setError(undefined);
      setLanguageSaved(undefined);
      try {
        const payload = await send('/language', { language: next });
        setLanguage(payload.language);
        setLanguageSaved(payload.language);
        await load();
      } catch (failure) {
        setError(String(failure?.message ?? failure));
      }
    }

    async function applyMode(next) {
      setError(undefined);
      setModeSaved(undefined);
      try {
        const payload = await send('/mode', { mode: next });
        setModeSaved(payload.mode);
        await load();
      } catch (failure) {
        setError(String(failure?.message ?? failure));
      }
    }

    async function remove(id) {
      try {
        await send('/entry', { id, op: 'delete' });
        setOpen(undefined);
        setDraft(undefined);
        await load();
      } catch (failure) {
        setError(String(failure?.message ?? failure));
      }
    }

    async function decide(id, decision, verdict) {
      try {
        await send('/promotion', { id, decision, verdict });
        await load();
      } catch (failure) {
        setError(String(failure?.message ?? failure));
      }
    }

    async function saveJudge() {
      if (judgeForm === undefined) return;
      setJudgeSaved(false);
      try {
        const payload = await send('/judge', {
          op: 'save',
          models: judgeForm.models,
          prompt: judgeForm.prompt,
          fast: judgeForm.fast,
          escalation: judgeForm.escalation,
          privacy: judgeForm.privacy,
          auto: judgeForm.auto,
        });
        setJudgeForm(payload.config);
        setJudgeSaved(true);
        await load();
      } catch (failure) {
        setError(String(failure?.message ?? failure));
      }
    }

    async function resetPrompt() {
      try {
        const payload = await send('/judge', { op: 'reset-prompt' });
        setJudgeForm(payload.config);
        setJudgeSaved(true);
      } catch (failure) {
        setError(String(failure?.message ?? failure));
      }
    }

    async function testFast() {
      setProbe({ pending: true });
      try {
        const payload = await send('/judge', { op: 'probe-fast', fast: judgeForm?.fast });
        setProbe(payload);
      } catch (failure) {
        setProbe({ ok: false, problem: String(failure?.message ?? failure) });
      }
    }

    async function runJudge(ids) {
      setJudgeBusy(true);
      setJudgeResult(undefined);
      try {
        const payload = await send('/judge', { op: 'run', ids });
        if (payload.started !== true) {
          setJudgeResult(payload);
          await load();
          return;
        }
        setJudgeResult({ ...payload, judging: true });
        const deadline = Date.now() + 15 * 60 * 1000;
        while (Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          const next = await get('/judge');
          setJudge(next);
          if (next.running !== true) {
            setJudgeResult(next.lastResult ?? { ok: true, judged: [], skipped: [], errors: [] });
            await load();
            return;
          }
        }
        setJudgeResult({ ok: false, problem: t('judgeStillRunning') });
      } catch (failure) {
        setJudgeResult({ ok: false, problem: String(failure?.message ?? failure) });
        try {
          await load();
        } catch {
          // The page can still show the error without the refreshed status.
        }
      } finally {
        setJudgeBusy(false);
      }
    }

    function toggleModel(provider, id) {
      setJudgeSaved(false);
      setJudgeForm((current) => {
        if (current === undefined) return current;
        const exists = current.models.some((model) => model.provider === provider && model.id === id);
        const models = exists
          ? current.models.filter((model) => !(model.provider === provider && model.id === id))
          : current.models.length >= 3
            ? current.models
            : [...current.models, { provider, id }];
        return { ...current, models };
      });
    }

    function patchFast(patch) {
      setJudgeSaved(false);
      setJudgeForm((current) => (current === undefined ? current : { ...current, fast: { ...current.fast, ...patch } }));
    }

    function patchEscalation(patch) {
      setJudgeSaved(false);
      setJudgeForm((current) => (current === undefined ? current : { ...current, escalation: { ...current.escalation, ...patch } }));
    }

    function patchAuto(patch) {
      setJudgeSaved(false);
      setJudgeForm((current) => (current === undefined ? current : { ...current, auto: { ...current.auto, ...patch } }));
    }

    function patchPrivacy(patch) {
      setJudgeSaved(false);
      setJudgeForm((current) => (current === undefined ? current : { ...current, privacy: { ...current.privacy, ...patch } }));
    }

    function openRow(row) {
      if (open === row.id) {
        setOpen(undefined);
        setDraft(undefined);
        return;
      }
      setOpen(row.id);
      setSaved(undefined);
      setDraft({
        status: row.status,
        priority: row.priority,
        memory: row.memory ?? 'lesson',
        tags: row.tags,
        summary: row.summary,
        details: row.details,
        action: row.action,
        resolution: row.resolution,
        quote: row.quote ?? '',
        session: row.session ?? '',
      });
    }

    const stats = summary?.stats;
    const promotions = tab === 'promotions' ? rows : [];
    const entries = tab === 'entries' ? rows : [];
    const approved = Array.isArray(summary?.approved) ? summary.approved : [];
    const currentMode = summary?.config?.promotion?.mode === 'agent' ? 'agent' : 'manual';
    const agentMode = currentMode === 'agent';
    const byVerdict = stats?.promotions?.byVerdict ?? {};
    const entriesClean = isEntriesClean(filter, tab);
    const acceptedActive = isStatusActive(filter, tab, 'approved');
    const pendingActive = isStatusActive(filter, tab, 'pending');
    const promotionsClean = isPromotionsClean(filter, tab);
    const dueActive = isDueActive(filter, tab);
    const awaitingActive = tab === 'awaiting';
    const awaitingCount = Number(summary?.awaiting ?? 0);

    React.useEffect(() => {
      if (tab === 'awaiting' && (agentMode || awaitingCount === 0)) setTab('entries');
    }, [tab, agentMode, awaitingCount]);

    function updateFilter(patch) {
      setFilter((current) => ({ ...current, ...patch }));
      setPage(1);
    }

    function applyEntries(patch = {}) {
      setTab('entries');
      setPage(1);
      setOpen(undefined);
      setDraft(undefined);
      setFilter(entriesFilter(patch));
    }

    function applyPromotions(patch = {}) {
      setTab('promotions');
      setPage(1);
      setOpen(undefined);
      setDraft(undefined);
      setFilter(promotionsFilter(patch));
    }

    function applyAwaiting() {
      setTab('awaiting');
      setPage(1);
      setOpen(undefined);
      setDraft(undefined);
      setFilter({ ...EMPTY_FILTER });
    }

    function switchTab(next) {
      if (next === 'entries') applyEntries();
      else if (next === 'promotions') applyPromotions();
      else applyAwaiting();
    }

    function healthMeter() {
      return h(
        'div',
        { key: 'health', style: styles.meter },
        h('div', { style: styles.meterLabel }, t('reviewHealth')),
        h(
          'div',
          { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 } },
          ...['helped', 'neutral', 'hurt'].map((value) => {
            const active = isVerdictActive(filter, tab, value);
            return h(
              Pill,
              {
                key: value,
                active,
                'aria-pressed': active,
                onClick: () => (active ? applyPromotions() : applyPromotions({ verdict: value })),
              },
              `${verdictLabel(value)} ${byVerdict[value] ?? 0}`,
            );
          }),
        ),
      );
    }

    function pagination() {
      const pages = pageCount(rowTotal, pageSize);
      return h(
        'div',
        { style: styles.pagination },
        h('span', { style: styles.note }, t('pageOf', { page: String(page), pages: String(pages) }), ' · ', t('totalItems', { total: String(rowTotal) })),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          button(t('previous'), () => setPage(page - 1), { disabled: page <= 1 }),
          select(
            t,
            t('perPage'),
            [['25', '25'], ['50', '50'], ['100', '100']],
            String(pageSize),
            (value) => {
              setPageSize(Number(value));
              setPage(1);
            },
          ),
          button(t('next'), () => setPage(page + 1), { disabled: page >= pages }),
        ),
      );
    }

    function awaitingView() {
      if (agentMode || awaitingCount === 0) return h('p', { style: styles.note }, t('awaitingEmpty'));
      const compact = (row) =>
        h(
          'div',
          { key: row.id, style: { ...styles.detail, marginBottom: 6 } },
          h('div', { style: { fontWeight: 500, wordBreak: 'break-word' } }, row.summary || row.pattern || row.id),
          h(
            'div',
            { style: { ...styles.mono, color: 'var(--dsw-alias-label-secondary)' } },
            `${row.id} · ${row.area || ''} · ${statusLabel(row.type === 'promotion' ? row.state || 'pending' : row.status)}`,
          ),
        );
      return h(
        React.Fragment,
        null,
        h('h2', { style: styles.sectionTitle }, t('awaitingEntries')),
        awaitingEntries.length === 0 ? h('p', { style: styles.note }, t('awaitingEmpty')) : awaitingEntries.map(compact),
        button(t('viewAll'), () => applyEntries({ status: 'pending' })),
        h('h2', { style: styles.sectionTitle }, t('awaitingPromotions')),
        awaitingPromotions.length === 0 ? h('p', { style: styles.note }, t('awaitingEmpty')) : awaitingPromotions.map(compact),
        button(t('viewAll'), () => applyPromotions()),
      );
    }

    const meterCards = [
      ...(agentMode ? [] : [meter(t('awaiting'), awaitingCount, { key: 'awaiting', active: awaitingActive, onClick: applyAwaiting })]),
      meter(t('entries'), stats?.entriesTotal ?? stats?.total, { key: 'entries', active: entriesClean, onClick: () => applyEntries() }),
      meter(t(agentMode ? 'acceptedStatus' : 'approvedStatus'), stats?.byStatus?.approved ?? 0, {
        key: 'approved',
        active: acceptedActive,
        onClick: () => (acceptedActive ? applyEntries() : applyEntries({ status: 'approved' })),
      }),
      meter(t('pending'), stats?.byStatus?.pending ?? 0, {
        key: 'pending',
        active: pendingActive,
        onClick: () => (pendingActive ? applyEntries() : applyEntries({ status: 'pending' })),
      }),
      meter(t('promotions'), stats?.promotions?.total ?? 0, { key: 'promotions', active: promotionsClean, onClick: () => applyPromotions() }),
      meter(t('dueReview'), stats?.promotions?.due ?? 0, {
        key: 'due',
        active: dueActive,
        onClick: () => (dueActive ? applyPromotions() : applyPromotions({ due: true })),
      }),
      healthMeter(),
    ];
    const pendingCount = stats?.byStatus?.pending ?? 0;
    const judgeModels = (judge?.resolved?.models ?? []).map((model) => `${model.provider}/${model.id}`);
    const usingDefault = judge?.resolved?.source === 'default';
    const maxBatch = Math.max(1, Number(judge?.limits?.maxEntriesPerRun ?? summary?.config?.judge?.maxEntriesPerRun ?? 5));
    const batchCount = Math.min(pendingCount, maxBatch);
    const judgeRunning = judgeBusy || judge?.running === true;
    const modelCount = Math.max(1, judgeForm?.models?.length ?? 0);
    const fastEnabled = judgeForm?.fast?.enabled === true;

    function judgeSection() {
      if (judge === undefined || judgeForm === undefined) return null;
      const saved = judgeSaved ? h('span', { style: { ...styles.pill, marginLeft: 8 } }, t('judgeSaved')) : null;
      const status = usingDefault
        ? `${t('judgeDefaultModel')}: ${judgeModels[0] ?? '—'}`
        : judgeModels.length > 0
          ? judgeModels.join(', ')
          : t('judgeNoModel');

      return h(
        'div',
        { style: styles.judgeCard },
        h(
          'div',
          { style: { ...styles.head, ...(narrow ? { flexDirection: 'column', alignItems: 'stretch', gap: 8 } : {}) } },
          h(
            'div',
            null,
            h('h2', { style: { ...styles.sectionTitle, margin: '0 0 4px' } }, t('judge')),
            h('p', { style: styles.note }, status, saved),
            judge?.log?.length > 0
              ? h(
                  'p',
                  { style: styles.note },
                  t('judgeLastRun', {
                    fast: String(judge.log.filter((line) => line.stage === 'fast').length),
                    escalated: String(judge.log.filter((line) => line.stage === 'text').length),
                    errors: String(judge.log.filter((line) => line.result === 'error').length),
                  }),
                )
              : h('p', { style: styles.note }, t('judgeNone')),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            button(judgeOpen ? t('judgeClose') : t('judgeOpen'), () => setJudgeOpen(!judgeOpen)),
            button(
              judgeRunning ? t('judgeRunning') : t('judgePending', { count: String(batchCount) }),
              () => runJudge(),
              { variant: 'primary', disabled: judgeRunning || pendingCount === 0 },
            ),
          ),
        ),

        h(
          'p',
          { style: styles.note },
          t('judgeCost', {
            entries: String(batchCount),
            fast: fastEnabled ? String(batchCount) : '0',
            generations: String(batchCount * modelCount),
          }),
        ),

        judgeResult === undefined
          ? null
          : h(
              'div',
              { style: judgeResult.ok === false ? styles.error : styles.banner },
              judgeResult.judging === true
                ? t('judgeRunning')
                : judgeResult.ok === false
                  ? judgeResult.problem
                  : (judgeResult.judged ?? [])
                      .map((item) => `${item.id}: ${judgementLabel(item.verdict)} ${item.applied ? '✓' : t('judgeNotApplied')}`)
                      .concat((judgeResult.skipped ?? []).map((item) => `${item.id}: ${t('judgeSkipped')}`))
                      .concat((judgeResult.errors ?? []).map((item) => `${item.id}: ${t('judgeError')} (${item.problem})`))
                      .join(' · ') || '—',
            ),

        judgeOpen
          ? h(
              'div',
              { style: styles.judgeBody },
              h('h3', { style: styles.judgeSubtitle }, t('judgeModelList')),
              h('p', { style: styles.note }, t('judgeModelHint')),
              h(
                'div',
                { style: styles.modelList },
                h(Checkbox, {
                  key: 'judge-default-model',
                  label: `${t('judgeDefaultModel')}${judge?.defaultModel ? `: ${judge.defaultModel.provider}/${judge.defaultModel.model}` : ''}`,
                  checked: (judgeForm.models ?? []).length === 0,
                  onChange: () => {
                    setJudgeSaved(false);
                    setJudgeForm({ ...judgeForm, models: [] });
                  },
                }),
                (judge?.providers ?? []).map((provider) =>
                  h(
                    'div',
                    { key: provider.id },
                    h('div', { style: { ...styles.label, marginTop: 6 } }, provider.name),
                    provider.problem !== undefined
                      ? h('div', { style: styles.note }, provider.problem)
                      : null,
                    (provider.models ?? []).map((model) =>
                      h(Checkbox, {
                        key: `${provider.id}/${model.id}`,
                        label: model.name ? `${provider.id}/${model.id} · ${model.name}` : `${provider.id}/${model.id}`,
                        checked: (judgeForm.models ?? []).some((item) => item.provider === provider.id && item.id === model.id),
                        onChange: () => toggleModel(provider.id, model.id),
                      }),
                    ),
                  ),
                ),
              ),

              h('h3', { style: styles.judgeSubtitle }, t('judgeFast')),
              h('p', { style: styles.note }, t('judgeFastHint')),
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 } },
                h('span', { style: { fontSize: 12.5 } }, t('judgeFast')),
                h(Switch, {
                  checked: fastEnabled,
                  onChange: (next) => patchFast({ enabled: next }),
                  label: t('judgeFast'),
                }),
              ),
              fastEnabled
                ? h(
                    'div',
                    null,
                    h(
                      'div',
                      { style: styles.filters },
                      select(t, t('judgeKind'), [['systemone', t('judgeKindSystemone')], ['openai', t('judgeKindOpenai')]], judgeForm.fast.kind, (value) =>
                        patchFast({ kind: value }),
                      ),
                      field(t, 'judgeBaseURL', textInput(judgeForm.fast.baseURL, (value) => patchFast({ baseURL: value }), t('judgeBaseURLPlaceholder'))),
                      field(t, 'judgePath', textInput(judgeForm.fast.path, (value) => patchFast({ path: value }), t('judgePathPlaceholder'))),
                      field(t, 'judgeModel', textInput(judgeForm.fast.model, (value) => patchFast({ model: value }))),
                    ),
                    h(
                      'div',
                      { style: styles.filters },
                      field(t, 'judgeKeyEnv', textInput(judgeForm.fast.apiKeyEnv, (value) => patchFast({ apiKeyEnv: value }), t('judgeKeyEnvPlaceholder'))),
                      field(t, 'judgeCredential', textInput(judgeForm.fast.credential, (value) => patchFast({ credential: value }))),
                      field(t, 'judgeAuthHeader', textInput(judgeForm.fast.authHeader, (value) => patchFast({ authHeader: value }))),
                      field(t, 'judgeAuthScheme', textInput(judgeForm.fast.authScheme, (value) => patchFast({ authScheme: value }))),
                    ),
                    h(
                      'div',
                      { style: styles.actions },
                      button(probe?.pending === true ? t('judgeTesting') : t('judgeTest'), testFast, {
                        disabled: probe?.pending === true,
                      }),
                      probe === undefined
                        ? null
                        : h(
                            'span',
                            { style: styles.note },
                            probe.pending
                              ? ''
                              : probe.ok
                                ? [
                                    t('judgeTestOk', { model: probe.model ?? '?', ms: String(probe.latencyMs ?? 0) }),
                                    probe.auth?.source
                                      ? ` · ${t('judgeAuthFrom', { source: probe.auth.source })}`
                                      : ` · ${t('judgeAuthMissing')}`,
                                  ].join('')
                                : t('judgeTestFail', { problem: probe.problem ?? probe.status ?? '?' }),
                          ),
                    ),
                  )
                : null,

              h('h3', { style: styles.judgeSubtitle }, t('escalation')),
              h('p', { style: styles.note }, t('escalationHint')),
              h(
                'div',
                { style: styles.filters },
                field(
                  t,
                  'escalateBelow',
                  numberInput(judgeForm.escalation.escalateBelow, (value) => patchEscalation({ escalateBelow: value }), {
                    min: 0,
                    max: 1,
                    step: 0.05,
                  }),
                ),
                field(
                  t,
                  'applyAbove',
                  numberInput(judgeForm.escalation.applyAbove, (value) => patchEscalation({ applyAbove: value }), {
                    min: 0,
                    max: 1,
                    step: 0.05,
                  }),
                ),
              ),

              h('h3', { style: styles.judgeSubtitle }, t('judgeAuto')),
              h('p', { style: styles.note }, t('judgeAutoHint')),
              h(
                'div',
                { style: styles.filters },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 } },
                  h('span', { style: { fontSize: 12.5 } }, t('judgeAuto')),
                  h(Switch, {
                    checked: judgeForm.auto?.enabled !== false,
                    onChange: (next) => patchAuto({ enabled: next }),
                    label: t('judgeAuto'),
                  }),
                ),
                field(
                  t,
                  'judgeAutoLimit',
                  numberInput(judgeForm.auto?.maxPerHour ?? 20, (value) => patchAuto({ maxPerHour: value }), {
                    min: 1,
                    max: 200,
                    step: 1,
                  }),
                ),
              ),

              h('h3', { style: styles.judgeSubtitle }, t('marks')),
              h('p', { style: styles.note }, t('marksHint')),
              field(
                t,
                'marks',
                h('textarea', {
                  style: { ...styles.textarea, minHeight: 48 },
                  placeholder: t('marksPlaceholder'),
                  value: (judgeForm.privacy?.markers ?? []).join('\n'),
                  onChange: (event) =>
                    patchPrivacy({ markers: event.target.value.split('\n').map((line) => line.trim()).filter((line) => line.length > 0) }),
                }),
              ),

              h(
                'div',
                { style: styles.actions },
                button(t('judgePrompt'), () => setPromptOpen(!promptOpen)),
                h('span', { style: styles.pill }, judgeForm.prompt === null ? t('judgePromptDefault') : t('judgePromptCustom')),
                button(t('judgeRestore'), resetPrompt),
                button(t('judgeSave'), saveJudge, { variant: 'primary' }),
              ),
              promptOpen
                ? h('textarea', {
                    style: { ...styles.textarea, minHeight: 220 },
                    'aria-label': t('judgePrompt'),
                    value: judgeForm.prompt ?? judge?.defaultPrompt ?? '',
                    onChange: (event) => {
                      setJudgeSaved(false);
                      setJudgeForm({ ...judgeForm, prompt: event.target.value });
                    },
                  })
                : null,
            )
          : null,
      );
    }

    function reviewItem(item) {
      const verdict = reviewVerdicts[item.id] ?? 'neutral';
      const edit = reviewEdits[item.id] ?? item.rule;
      return h(
        'div',
        { key: item.id, style: { ...styles.detail, marginBottom: 10 } },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', ...(narrow ? { flexDirection: 'column' } : {}) } },
          h(
            'div',
            null,
            h(
              'div',
              { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
              h('span', { style: styles.pill }, statusLabel(item.state || 'applied')),
              h('span', { style: styles.mono }, item.id),
              h('span', { style: styles.mono }, item.pattern || ''),
              item.due ? h('span', { style: styles.pill }, t('reviewDue')) : null,
              item.private ? h('span', { style: styles.pill }, t('reviewPrivate')) : null,
            ),
            h('div', { style: { marginTop: 4, wordBreak: 'break-word' } }, item.rule || '—'),
            h(
              'div',
              { style: { ...styles.note, ...styles.mono, wordBreak: 'break-word' } },
              `${item.target ? targetLabel(item.target) : '—'} ${item.path || '—'}${item.pathInferred ? ` ${t('reviewInferred')}` : ''}`,
            ),
            item.check ? h('div', { style: { ...styles.note, ...styles.mono } }, `${t('reviewCheck')}: ${item.check}`) : null,
          ),
        ),
        h(
          'div',
          { style: { ...styles.note, marginTop: 6 } },
          h('strong', null, `${t('reviewChecks')}: `),
          item.checks?.length ? item.checks.join(' · ') : t('reviewNoIssues'),
        ),
        item.entry
          ? h(
              'div',
              { style: { ...styles.note, ...styles.mono } },
              `${t('reviewEvidence')}: ${item.entry.id} ${statusLabel(item.entry.status)} ${item.entry.count}x ${item.entry.last}`,
            )
          : null,
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8, alignItems: 'flex-end' } },
          select(
            t,
            t('reviewDecision'),
            [
              ['helped', t('reviewHelped')],
              ['neutral', t('reviewNeutral')],
              ['hurt', t('reviewHurt')],
            ],
            verdict,
            (value) => setReviewVerdicts({ ...reviewVerdicts, [item.id]: value }),
            { disabled: reviewBusy },
          ),
          button(t('reviewKeep'), () => actOnReview(item, 'keep', { verdict }), { disabled: reviewBusy }),
          item.state === 'approved'
            ? button(t('reviewApply'), () => actOnReview(item, 'apply'), { variant: 'primary', disabled: reviewBusy })
            : null,
          button(t('reviewRetire'), () => setConfirm({ kind: 'retire', item }), { danger: true, disabled: reviewBusy }),
        ),
        h(
          'div',
          { style: { marginTop: 6 } },
          h('textarea', {
            style: { ...styles.textarea, minHeight: 54 },
            'aria-label': t('reviewRule'),
            value: edit,
            onChange: (event) => setReviewEdits({ ...reviewEdits, [item.id]: event.target.value }),
          }),
          button(t('reviewRevise'), () => actOnReview(item, 'revise', { rule: edit }), {
            disabled: reviewBusy,
            style: { marginTop: 4 },
          }),
        ),
      );
    }

    function reviewSection() {
      if (!reviewOpen) return null;
      const items = Array.isArray(review?.items) ? review.items : [];
      const counts = review?.summary ?? {};
      const maxPerRun = summary?.config?.review?.maxPerRun ?? 5;
      const decisionLabels = {
        keep: t('reviewKeep'),
        retire: t('reviewRetire'),
        revise: t('reviewRevise'),
        apply: t('reviewApply'),
      };
      return h(
        'div',
        { style: { ...styles.detail, marginBottom: 16 } },
        h(
          'div',
          { style: { ...styles.head, marginBottom: 8, ...(narrow ? { flexDirection: 'column', alignItems: 'stretch' } : {}) } },
          h(
            'div',
            null,
            h('h2', { style: { ...styles.sectionTitle, margin: 0 } }, t('reviewTitle')),
            h(
              'p',
              { style: styles.note },
              t('reviewSummary', {
                total: String(counts.total ?? 0),
                due: String(counts.due ?? 0),
                duplicate: String(counts.duplicate ?? 0),
                missing: String(counts.missing ?? 0),
              }),
            ),
          ),
          h(
            'div',
            { style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' } },
            select(
              t,
              t('reviewMode'),
              [
                ['manual', t('reviewManual')],
                ['agent', t('reviewAgent')],
              ],
              reviewMode,
              setReviewMode,
              { disabled: reviewBusy },
            ),
            reviewMode === 'agent'
              ? button(reviewBusy ? t('reviewRunning') : t('reviewRun'), runAgentReview, { variant: 'primary', disabled: reviewBusy })
              : null,
            button(t('reviewClose'), () => setReviewOpen(false)),
          ),
        ),
        h('p', { style: styles.note }, t(reviewMode === 'agent' ? 'reviewAgentHint' : 'reviewManualHint')),
        reviewMode === 'agent' ? h('p', { style: styles.note }, t('reviewCost', { count: String(maxPerRun) })) : null,
        reviewError ? h('div', { role: 'alert', style: { ...styles.error, marginBottom: 8 } }, reviewError) : null,
        reviewMessage ? h('div', { role: 'status', style: { ...styles.banner, marginBottom: 8 } }, reviewMessage) : null,
        reviewRun
          ? h(
              'div',
              { style: { ...styles.detail, marginBottom: 10 } },
              h('strong', null, t('reviewAgentResult')),
              reviewRun.note ? h('div', { style: styles.note }, reviewRun.note) : null,
              (reviewRun.results ?? []).map((result) =>
                h(
                  'div',
                  { key: result.id, style: { ...styles.note, ...styles.mono } },
                  `${result.id}: ${decisionLabels[result.decision] ?? result.decision ?? t('judgeError')} ${
                    result.confidence !== undefined ? result.confidence.toFixed(2) : ''
                  } ${result.applied ? '✓' : t('reviewStaged')} ${result.reason ?? result.problem ?? ''}`,
                ),
              ),
            )
          : null,
        items.length === 0 ? h('p', { style: styles.note }, t('reviewEmpty')) : items.map((item) => reviewItem(item)),
      );
    }

    function rulesetSection() {
      if (ruleset === undefined) return null;
      if (ruleset.enabled === false) return null;
      const report = ruleset.report;
      const rows = Array.isArray(report?.rows) ? report.rows : [];
      const ruleSummary = report?.summary ?? {};
      const rulesetStatus = (value) =>
        ({ pass: t('rulesetPass'), violation: t('rulesetViolation'), warn: t('rulesetWarn'), stat: t('rulesetStat'), unknown: t('rulesetUnknown') })[value] ?? value;
      const statusColor = (value) =>
        value === 'violation' ? 'var(--dsw-alias-state-error-primary)' : value === 'warn' ? 'var(--dsw-alias-state-warning-primary)' : 'var(--dsw-alias-label-secondary)';
      const rowDetail = (row) =>
        row.status === 'unknown' && /未声明谓词|semantic 规则/.test(String(row.detail ?? '')) ? t('rulesetNoPredicate') : row.detail || '';
      const localeTag = typeof document !== 'undefined' && document.documentElement.lang ? document.documentElement.lang : undefined;
      return h(
        'div',
        { style: { ...styles.judgeCard, marginBottom: 16 } },
        h(
          'div',
          { style: { ...styles.head, ...(narrow ? { flexDirection: 'column', alignItems: 'stretch', gap: 8 } : {}) } },
          h(
            'div',
            null,
            h('h2', { style: { ...styles.sectionTitle, margin: '0 0 4px' } }, t('rulesetTitle')),
            h('p', { style: styles.note }, ruleset.available ? t('rulesetIntro') : t('rulesetMissing')),
          ),
          h(
            'div',
            { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
            button(t('rulesetAuditNow'), reAuditRuleset, { disabled: rulesetBusy }),
            button(t('rulesetRefresh'), refreshRuleset),
            button(t('rulesetExport'), exportRuleset, { disabled: rulesetBusy }),
          ),
        ),
        ruleset.available
          ? h(
              'div',
              { style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 } },
              ...['pass', 'violation', 'warn', 'stat', 'unknown'].map((status) =>
                h(
                  'span',
                  { key: status, style: { ...styles.pill, color: statusColor(status) } },
                  `${rulesetStatus(status)}: ${Number(ruleSummary[status] ?? 0)}`,
                ),
              ),
            )
          : null,
        ruleset.available
          ? h(
              'div',
              { style: { ...styles.note, marginTop: 6 } },
              h(
                'span',
                {
                  style: {
                    ...styles.pill,
                    color: ruleset.stale ? 'var(--dsw-alias-state-warning-primary)' : 'var(--dsw-alias-label-secondary)',
                  },
                },
                ruleset.stale ? t('rulesetStale') : t('rulesetFresh'),
              ),
              ruleset.sidecar ? ` ${t('rulesetSidecar')}` : '',
            )
          : null,
        report?.at
          ? h('div', { style: { ...styles.note, ...styles.mono, marginTop: 6 } }, `${t('rulesetLast')}: ${new Date(report.at).toLocaleString(localeTag)}`)
          : null,
        rulesetError ? h('div', { role: 'alert', style: { ...styles.error, marginTop: 8 } }, rulesetError) : null,
        rulesetMessage ? h('div', { role: 'status', style: { ...styles.banner, marginTop: 8 } }, rulesetMessage) : null,
        rows.length > 0
          ? button(rulesetOpen ? t('rulesetHide') : t('rulesetDetails'), () => setRulesetOpen((value) => !value), {
              style: { marginTop: 8 },
            })
          : null,
        rulesetOpen && rows.length > 0
          ? h(
              'div',
              { style: { maxHeight: 360, overflow: 'auto', marginTop: 8 } },
              rows.map((row) =>
                h(
                  'div',
                  { key: row.id, style: { ...styles.detail, marginBottom: 6 } },
                  h(
                    'div',
                    { style: { display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                    h('strong', { style: { fontWeight: 500 } }, row.title || row.id),
                    h('span', { style: { ...styles.pill, color: statusColor(row.status) } }, rulesetStatus(row.status)),
                  ),
                  h(
                    'div',
                    { style: { ...styles.note, ...styles.mono, wordBreak: 'break-word' } },
                    `${row.id} · ${Number(row.hits ?? 0)}/${Number(row.base ?? 0)} · ${rowDetail(row)}`,
                  ),
                ),
              ),
            )
          : null,
        ruleset.available && rows.length === 0 ? h('p', { style: styles.note }, t('rulesetNoRules')) : null,
      );
    }

    function consolidateSection() {
      if (!consolidateOpen) return null;
      const clusters = Array.isArray(consolidate?.clusters) ? consolidate.clusters : [];
      const conflicts = Array.isArray(consolidate?.conflicts) ? consolidate.conflicts : [];
      return h(
        'div',
        { style: { ...styles.detail, marginBottom: 16 } },
        h(
          'div',
          { style: { ...styles.head, marginBottom: 8, ...(narrow ? { flexDirection: 'column', alignItems: 'stretch' } : {}) } },
          h(
            'div',
            null,
            h('h2', { style: { ...styles.sectionTitle, margin: 0 } }, t('consolidateTitle')),
            h('p', { style: styles.note }, t('consolidateIntro')),
          ),
          button(t('consolidateClose'), () => setConsolidateOpen(false)),
        ),
        consolidateError
          ? h('div', { role: 'alert', style: { ...styles.error, marginBottom: 8 } }, consolidateError)
          : null,
        consolidateMessage
          ? h('div', { role: 'status', style: { ...styles.banner, marginBottom: 8 } }, consolidateMessage)
          : null,
        consolidate === undefined ? h('p', { style: styles.note }, t('settingsLoading')) : null,
        consolidate !== undefined && clusters.length === 0
          ? h('p', { style: styles.note }, t('consolidateEmpty'))
          : clusters.map((cluster) =>
              h(
                'div',
                { key: cluster.id, style: { ...styles.detail, marginBottom: 10 } },
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' } },
                  h(
                    'div',
                    null,
                    h('div', { style: { fontWeight: 500, wordBreak: 'break-word' } }, cluster.canonical.summary || cluster.canonical.id),
                    h(
                      'div',
                      { style: { ...styles.mono, color: 'var(--dsw-alias-label-secondary)' } },
                      `${cluster.canonical.id} · ${memoryLabel(cluster.canonical.memory)} · ${t('consolidateEntries', { count: String(cluster.size) })}`,
                    ),
                  ),
                  button(t('consolidateMerge'), () => setConfirm({ kind: 'merge', cluster }), {
                    variant: 'primary',
                    disabled: consolidateBusy,
                  }),
                ),
                cluster.items
                  .filter((item) => item.id !== cluster.canonical.id)
                  .map((item) =>
                    h(
                      'div',
                      { key: item.id, style: { ...styles.note, ...styles.mono, wordBreak: 'break-word' } },
                      `${item.id} · ${memoryLabel(item.memory)} · ${item.count}x · ${t('consolidateSimilarity')} ${item.similarity.toFixed(2)}`,
                    ),
                  ),
              ),
            ),
        conflicts.length > 0
          ? h(
              'div',
              { style: { ...styles.banner, marginTop: 8 } },
              h('strong', null, t('consolidateConflict')),
              conflicts.map((conflict) =>
                h(
                  'div',
                  { key: `${conflict.a.id}-${conflict.b.id}`, style: { ...styles.note, ...styles.mono } },
                  `${conflict.a.id} ↔ ${conflict.b.id}: ${conflict.a.action} / ${conflict.b.action}`,
                ),
              ),
            )
          : null,
      );
    }

    const tabItems = [
      {
        value: 'entries',
        label: h(
          'span',
          { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
          t('entries'),
          h('span', { style: styles.pill }, String(stats?.entriesTotal ?? stats?.total ?? 0)),
        ),
        id: 'si-tab-entries',
        panelId: 'si-panel-entries',
      },
      {
        value: 'promotions',
        label: h(
          'span',
          { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
          t('promotions'),
          h('span', { style: styles.pill }, String(stats?.promotions?.total ?? 0)),
        ),
        id: 'si-tab-promotions',
        panelId: 'si-panel-promotions',
      },
      ...(!agentMode && awaitingCount > 0
        ? [
            {
              value: 'awaiting',
              label: h(
                'span',
                { style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
                t('awaiting'),
                h('span', { style: styles.pill }, String(awaitingCount)),
              ),
              id: 'si-tab-awaiting',
              panelId: 'si-panel-awaiting',
            },
          ]
        : []),
    ];
    const activeTab = tab === 'awaiting' && (agentMode || awaitingCount === 0) ? 'entries' : tab;
    const confirmInfo = confirm === undefined
      ? undefined
      : confirm.kind === 'merge'
        ? {
            title: t('confirmConsolidateTitle'),
            description: t('confirmConsolidate'),
            confirmLabel: t('consolidateMerge'),
            tone: undefined,
            run: () => mergeCluster(confirm.cluster),
          }
        : confirm.kind === 'remove'
          ? {
              title: t('confirmRemoveTitle'),
              description: t('confirmRemove'),
              confirmLabel: t('remove'),
              tone: 'warning',
              run: () => remove(confirm.id),
            }
          : {
              title: t('confirmRetireTitle'),
              description: t('reviewConfirmRetire'),
              confirmLabel: t('reviewRetire'),
              tone: 'warning',
              run: () => actOnReview(confirm.item, 'retire'),
            };

    function searchInput() {
      return h(Input, {
        style: { width: narrow ? 240 : 200 },
        placeholder: t('searchPlaceholder'),
        value: filter.q,
        onChange: (event) => updateFilter({ q: event.target.value }),
        'aria-label': t('search'),
      });
    }

    return h(
      'div',
      { style: { ...styles.page, ...(narrow ? { padding: '14px 14px 32px' } : {}) }, 'data-self-improvement-panel': true },
      h(
        'header',
        { style: { ...styles.head, ...(narrow ? { flexDirection: 'column', alignItems: 'stretch' } : {}) } },
        h(
          'div',
          null,
          h('h1', { style: styles.title }, t('title')),
          h('p', { style: styles.sub }, t(agentMode ? 'agentSubtitle' : 'subtitle')),
          stats === undefined
            ? null
            : h('p', { style: { ...styles.sub, ...styles.mono } }, `${t('store')}: ${stats.dir}`),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' } },
          loading ? h('span', { style: styles.pill }, t('indexing')) : null,
          modeControl(t, currentMode, applyMode, modeSaved),
          contentLanguageControl(t, summary, language, applyLanguage, languageSaved),
          button(t('refresh'), load),
          h(
            Tooltip,
            { label: t('openSettings'), side: 'bottom', align: 'end' },
            h(Button, {
              variant: 'ghost',
              'aria-label': t('openSettings'),
              'data-plugin-settings-shortcut': true,
              icon: h(IconSettingsOutlineRegular, { size: 18 }),
              onClick: () => {
                if (typeof openSettings !== 'function' || openSettings() !== true) setError(t('settingsUnavailable'));
              },
            }),
          ),
        ),
      ),

      error === undefined
        ? null
        : h(
            'div',
            { role: 'alert', style: styles.error },
            h('strong', null, t('errorTitle')),
            h('p', { style: { margin: '4px 0 0' } }, error),
            button(t('retry'), load, { style: { marginTop: 8 } }),
          ),

      stats === undefined ? null : judgeSection(),

      rulesetSection(),

      stats === undefined ? null : h('div', { style: styles.meters }, ...meterCards),

      activeTab !== 'promotions' || agentMode || approved.length === 0
        ? null
        : h(
            'div',
            { style: styles.banner },
            `${t('approvedBanner')} ${approved.map((row) => row.id).join(', ')}`,
          ),

      h(
        'div',
        { style: styles.tabsWrap },
        h(
          'div',
          { style: styles.tabsInner },
          h(SegmentedTabs, {
            items: tabItems,
            value: activeTab,
            onChange: switchTab,
            label: t('panel'),
          }),
        ),
      ),

      h(
        'div',
        { role: 'tabpanel', id: `si-panel-${activeTab}`, 'aria-labelledby': `si-tab-${activeTab}` },
        activeTab === 'entries'
          ? h(
              'div',
              { key: 'entries-filters', style: styles.filters },
              searchInput(),
              select(
                t,
                t('type'),
                [
                  ['', t('allTypes')],
                  ...['correction', 'knowledge-gap', 'best-practice', 'capability-gap', 'environment', 'tool-error'].map((value) => [value, typeLabel(value)]),
                ],
                filter.type,
                (value) => updateFilter({ type: value }),
              ),
              select(
                t,
                t('memory'),
                [
                  ['', t('allMemories')],
                  ...['lesson', 'directive', 'failure', 'profile'].map((value) => [value, memoryLabel(value)]),
                ],
                filter.memory,
                (value) => updateFilter({ memory: value }),
              ),
              select(
                t,
                t('status'),
                [
                  ['', t('allStatuses')],
                  ...['pending', 'approved', 'resolved', 'promoted', 'wont-fix'].map((value) => [value, statusLabel(value)]),
                ],
                filter.status,
                (value) => updateFilter({ status: value }),
              ),
              select(
                t,
                t('judgeVerdict'),
                [
                  ['', t('judgeAllVerdicts')],
                  ...['promote', 'keep', 'deny', 'needs-evidence'].map((value) => [value, judgementLabel(value)]),
                ],
                filter.judgement,
                (value) => updateFilter({ judgement: value }),
              ),
            )
          : activeTab === 'promotions'
            ? h(
                'div',
                { key: 'promotion-filters', style: styles.filters },
                searchInput(),
                select(
                  t,
                  t('status'),
                  [
                    ['', t('allStates')],
                    ...['pending', 'proposed', 'approved', 'applied', 'rejected', 'verified'].map((value) => [value, statusLabel(value)]),
                  ],
                  filter.state,
                  (value) => updateFilter({ state: value }),
                ),
                select(
                  t,
                  t('verdict'),
                  [
                    ['', t('allPromotionVerdicts')],
                    ...['helped', 'neutral', 'hurt'].map((value) => [value, verdictLabel(value)]),
                  ],
                  filter.verdict,
                  (value) => updateFilter({ verdict: value }),
                ),
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 } },
                  h('span', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)' } }, t('dueOnly')),
                  h(Switch, {
                    checked: filter.due === true,
                    onChange: (next) => updateFilter({ due: next }),
                    label: t('dueOnly'),
                  }),
                ),
              )
            : null,

        activeTab === 'entries'
          ? h(
              'div',
              { key: 'consolidate-action', style: { display: 'flex', justifyContent: 'flex-end', marginBottom: 8 } },
              button(t('consolidateButton'), openConsolidate, { fullWidth: narrow }),
            )
          : null,
        activeTab === 'entries' && consolidateOpen ? consolidateSection() : null,
        activeTab === 'entries'
          ? entries.length === 0
            ? h(
                'p',
                { style: styles.note },
                filter.q.length > 0 || filter.type.length > 0 || filter.memory.length > 0 || filter.status.length > 0 || filter.judgement.length > 0
                  ? t('emptyFiltered')
                  : t('empty'),
              )
            : h(
                'table',
                { style: { ...styles.table, ...(narrow ? { tableLayout: 'fixed' } : {}) } },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', { style: { ...styles.th, ...(narrow ? { width: 78 } : {}) } }, t('type')),
                    h('th', { style: styles.th }, t('summary')),
                    h('th', { style: { ...styles.th, ...(narrow ? { width: 104 } : {}) } }, t('pattern')),
                    narrow ? null : h('th', { style: styles.th }, t('seen')),
                    narrow ? null : h('th', { style: styles.th }, t('last')),
                    narrow ? null : h('th', { style: styles.th }, t('judgeVerdict')),
                    narrow ? null : h('th', { style: styles.th }, t('status')),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  entries.map((row) =>
                    h(
                      React.Fragment,
                      { key: row.id },
                      h(
                        'tr',
                        {
                          style: styles.row,
                          tabIndex: 0,
                          role: 'button',
                          onClick: () => openRow(row),
                          onKeyDown: (event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              openRow(row);
                            }
                          },
                        },
                        h(
                          'td',
                          { style: { ...styles.td, ...(narrow ? { width: 78 } : {}) } },
                          h('span', { style: styles.pill }, typeLabel(row.type)),
                        ),
                        h(
                          'td',
                          { style: styles.td },
                          h('div', null, row.summary),
                          h(
                            'div',
                            { style: { ...styles.mono, color: 'var(--dsw-alias-label-secondary)', wordBreak: 'break-word' } },
                            `${row.id} · ${row.area}${row.memory && row.memory !== 'lesson' ? ` · ${memoryLabel(row.memory)}` : ''}`,
                          ),
                          narrow
                            ? h(
                                'div',
                                { style: { ...styles.note, margin: '4px 0 0' } },
                                `${row.count}x · ${row.last}${row.memory && row.memory !== 'lesson' ? ` · ${memoryLabel(row.memory)}` : ''}`,
                                row.judgement ? ` · ${judgementLabel(row.judgement)}` : '',
                                ' ',
                                h('span', { style: styles.pill }, statusLabel(row.status)),
                              )
                            : null,
                        ),
                        h(
                          'td',
                          { style: { ...styles.td, ...styles.mono, ...(narrow ? { width: 104, wordBreak: 'break-word' } : {}) } },
                          row.pattern || '—',
                        ),
                        narrow ? null : h('td', { style: styles.td }, String(row.count)),
                        narrow ? null : h('td', { style: { ...styles.td, ...styles.mono } }, row.last),
                        narrow
                          ? null
                          : h(
                              'td',
                              { style: styles.td },
                              row.judgement
                                ? h('span', { style: styles.pill }, `${judgementLabel(row.judgement)} ${row.confidence ?? ''}`.trim())
                                : h('span', { style: { ...styles.note } }, '—'),
                              row.decidedBy ? h('div', { style: { ...styles.mono, color: 'var(--dsw-alias-label-secondary)' } }, row.decidedBy) : null,
                            ),
                        narrow
                          ? null
                          : h(
                              'td',
                              { style: styles.td },
                              h('span', { style: styles.pill }, statusLabel(row.status)),
                              saved === row.id ? h('span', { style: { ...styles.pill, marginLeft: 6 } }, t('saved')) : null,
                            ),
                      ),
                      open === row.id && draft !== undefined
                        ? h(
                            'tr',
                            { key: `${row.id}-detail` },
                            h(
                              'td',
                              { colSpan: narrow ? 3 : 7, style: styles.td },
                              h(
                                'div',
                                { style: styles.detail },
                                h('div', { style: { ...styles.mono, marginBottom: 8 } }, `${row.file} · ${row.scope} · ${row.source}`),
                                field(t, 'summary', textarea(draft.summary, (value) => setDraft({ ...draft, summary: value }))),
                                field(t, 'details', textarea(draft.details, (value) => setDraft({ ...draft, details: value }))),
                                field(t, 'action', textarea(draft.action, (value) => setDraft({ ...draft, action: value }))),
                                field(
                                  t,
                                  'resolution',
                                  textarea(draft.resolution, (value) => setDraft({ ...draft, resolution: value }), 40),
                                ),
                                row.judged
                                  ? h(
                                      'div',
                                      { style: { ...styles.banner, marginBottom: 10 } },
                                      h(
                                        'div',
                                        { style: styles.mono },
                                        `${judgementLabel(row.judgement)} · ${row.confidence} · ${t('judgeDecidedBy')} ${row.decidedBy || row.judge || '—'} · ${row.judged}`,
                                      ),
                                      row.judgeReason ? h('p', { style: { margin: '4px 0 0' } }, row.judgeReason) : null,
                                    )
                                  : null,
                                h(
                                  'div',
                                  { style: styles.filters },
                                  select(
                                    t,
                                    t('status'),
                                    ['pending', 'approved', 'resolved', 'promoted', 'wont-fix'].map((value) => [value, statusLabel(value)]),
                                    draft.status,
                                    (value) => setDraft({ ...draft, status: value }),
                                  ),
                                  select(
                                    t,
                                    t('priority'),
                                    ['low', 'medium', 'high', 'critical'].map((value) => [value, priorityLabel(value)]),
                                    draft.priority,
                                    (value) => setDraft({ ...draft, priority: value }),
                                  ),
                                  select(
                                    t,
                                    t('memory'),
                                    ['lesson', 'directive', 'failure', 'profile'].map((value) => [value, memoryLabel(value)]),
                                    draft.memory,
                                    (value) => setDraft({ ...draft, memory: value }),
                                  ),
                                ),
                                field(t, 'quote', textarea(draft.quote ?? '', (value) => setDraft({ ...draft, quote: value }))),
                                h(
                                  'div',
                                  { style: { ...styles.note, ...styles.mono, margin: '0 0 8px' } },
                                  `${t('session')}: ${draft.session || '—'}`,
                                ),
                                h(
                                  'div',
                                  { style: styles.actions },
                                  button(t('save'), () => save(row.id)),
                                  button(t('judgeThis'), () => runJudge([row.id]), { disabled: judgeBusy }),
                                  button(t('remove'), () => setConfirm({ kind: 'remove', id: row.id }), { danger: true }),
                                  button(t('close'), () => openRow(row)),
                                ),
                              ),
                            ),
                          )
                        : null,
                    ),
                  ),
                ),
              )
          : null,
        activeTab === 'entries' ? pagination() : null,

        activeTab === 'promotions'
          ? h(
              'div',
              {
                key: 'promotions-head',
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  ...(narrow ? { flexDirection: 'column', alignItems: 'stretch' } : {}),
                },
              },
              h('h2', { style: styles.sectionTitle }, t('promotions')),
              stats?.promotions?.total > 0
                ? button(t('reviewAccepted'), openReview, { fullWidth: narrow })
                : null,
            )
          : null,
        activeTab === 'promotions' && reviewOpen ? reviewSection() : null,
        activeTab === 'promotions' && agentMode ? h('p', { style: styles.note }, t('promotionsHint')) : null,
        activeTab === 'promotions'
          ? promotions.length === 0
            ? h(
                'p',
                { style: styles.note },
                t(filter.q || filter.state || filter.verdict || filter.due ? 'promotionsEmpty' : agentMode ? 'noPromotionsAgent' : 'noPromotions'),
              )
            : h(
                'table',
                { style: { ...styles.table, ...(narrow ? { tableLayout: 'fixed' } : {}) } },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', { style: styles.th }, t('state')),
                    narrow ? null : h('th', { style: styles.th }, t('pattern')),
                    narrow ? null : h('th', { style: styles.th }, t('target')),
                    h('th', { style: styles.th }, t('action')),
                    narrow ? null : h('th', { style: styles.th }, t('verdict')),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  promotions.map((row) =>
                    h(
                      'tr',
                      { key: row.id },
                      h(
                        'td',
                        { style: { ...styles.td, ...(narrow ? { width: 82 } : {}) } },
                        h('span', { style: styles.pill }, statusLabel(row.state || 'pending')),
                      ),
                      narrow
                        ? null
                        : h(
                            'td',
                            { style: styles.td },
                            h('div', { style: styles.mono }, row.pattern || '—'),
                            h('div', { style: { ...styles.mono, color: 'var(--dsw-alias-label-secondary)' } }, row.id),
                          ),
                      narrow ? null : h('td', { style: { ...styles.td, ...styles.mono } }, row.target ? targetLabel(row.target) : '—'),
                      h(
                        'td',
                        { style: { ...styles.td, ...(narrow ? { wordBreak: 'break-word' } : {}) } },
                        row.summary || row.action || '—',
                        narrow
                          ? h(
                              'div',
                              { style: { ...styles.mono, color: 'var(--dsw-alias-label-secondary)', marginTop: 4, wordBreak: 'break-word' } },
                              `${row.pattern || '—'} · ${row.target || '—'} · ${row.id}`,
                            )
                          : null,
                        narrow && row.verdict
                          ? h('div', { style: { marginTop: 4 } }, h('span', { style: styles.pill }, verdictLabel(row.verdict)))
                          : null,
                        narrow && !agentMode
                          ? h(
                              'div',
                              { style: { ...styles.actions, flexWrap: 'wrap', marginTop: 6 } },
                              row.state === 'pending' || row.state === 'proposed'
                                ? button(t('approve'), () => decide(row.id, 'approve'))
                                : null,
                              row.state === 'pending' || row.state === 'proposed'
                                ? button(t('reject'), () => decide(row.id, 'reject'))
                                : null,
                              row.state === 'applied'
                                ? button(t('verify'), () => decide(row.id, 'verify', 'helped'))
                                : null,
                            )
                          : null,
                      ),
                      narrow
                        ? null
                        : h(
                            'td',
                            { style: styles.td },
                            row.verdict ? h('span', { style: styles.pill }, verdictLabel(row.verdict)) : null,
                            agentMode
                              ? null
                              : h(
                                  'div',
                                  { style: { ...styles.actions, flexWrap: 'wrap' } },
                                  row.state === 'pending' || row.state === 'proposed'
                                    ? button(t('approve'), () => decide(row.id, 'approve'))
                                    : null,
                                  row.state === 'pending' || row.state === 'proposed'
                                    ? button(t('reject'), () => decide(row.id, 'reject'))
                                    : null,
                                  row.state === 'applied'
                                    ? button(t('verify'), () => decide(row.id, 'verify', 'helped'))
                                    : null,
                                ),
                          ),
                    ),
                  ),
                ),
              )
          : null,
        activeTab === 'promotions' ? pagination() : null,

        activeTab === 'awaiting' ? awaitingView() : null,
      ),

      h('p', { style: styles.note }, t('privacy')),
      h('p', { style: styles.note }, t('footer')),

      confirmInfo === undefined
        ? null
        : h(Modal, {
            open: true,
            onClose: () => setConfirm(undefined),
            title: confirmInfo.title,
            closeLabel: t('close'),
            description: confirmInfo.description,
            ...(confirmInfo.tone !== undefined ? { tone: confirmInfo.tone } : {}),
            footer: h(
              'div',
              { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
              button(t('cancel'), () => setConfirm(undefined), { variant: 'ghost' }),
              button(
                confirmInfo.confirmLabel,
                () => {
                  const run = confirmInfo.run;
                  setConfirm(undefined);
                  run();
                },
                { variant: 'primary' },
              ),
            ),
          }),
    );
  }

  function meter(label, value, options = {}) {
    const active = options.active === true;
    return h(
      Button,
      {
        key: options.key ?? label,
        variant: 'outline',
        style: {
          ...styles.meter,
          ...(active ? styles.meterActive : null),
          display: 'block',
          width: '100%',
          height: 'auto',
          textAlign: 'left',
          cursor: 'pointer',
          color: 'inherit',
          fontFamily: 'inherit',
        },
        'aria-pressed': active,
        onClick: options.onClick,
      },
      h('div', { style: styles.meterLabel }, label),
      h('div', { style: styles.meterValue }, String(value ?? 0)),
    );
  }

  return Panel;
}
