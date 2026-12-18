import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pdf } from '@react-pdf/renderer';
import OrderForm from './components/OrderForm.jsx';
import OrderOfServicePDF from './pdf/OrderOfServicePDF.jsx';
import { emptyState } from './data/emptyState.js';
import { comingSabbath } from './prefill/sabbath.js';
import { usePrefillDraft } from './prefill/draft.js';
import PrefillRefresh from './components/PrefillRefresh.jsx';
import SendPanel from './components/SendPanel.jsx';
import { pdfFileName, serviceDateIso } from './pdf/naming.js';
import SettingsMenu from './components/SettingsMenu.jsx';
import { HymnHistoryContext } from './history/context.js';
import { createMatcher, loadHymnal } from './prefill/hymnal.js';
import { duplicatesInForm, indexHistory, songsFromForm } from './history/songs.js';

const HYMNAL_WAIT_MS = 5000; // the longest a PDF build waits for the history modules and hymnal

export default function App() {
  const [sabbathIso] = useState(() => comingSabbath().iso);
  const draft = usePrefillDraft({
    build: __PREFILL__ ? 'cf' : 'pages',
    sabbathIso,
    initialState: emptyState(),
  });
  const { form: state, setForm: setState, applyPrefill, prefilled } = draft;
  // Status, notices and sources for the summary UI.
  const [prefillInfo, setPrefillInfo] = useState({ status: __PREFILL__ ? 'loading' : 'off', notices: [], sources: null });
  const [loadTick, setLoadTick] = useState(0);
  const [highlight, setHighlight] = useState(() => new Set());
  const seen = useRef(null);
  const knownIds = useRef(null); // ids of the emails the last load saw, to count what a refresh finds new
  const highlightTimer = useRef(null);
  const [menuItems, setMenuItems] = useState([]);
  const [menuRequest, setMenuRequest] = useState(null); // { id }: open that ⋮ item's panel
  const openSendSettings = useCallback(() => setMenuRequest({ id: 'sending' }), []);

  // The ⋮ menu's items (Cloudflare build only): the Pages build never loads src/menu.
  useEffect(() => {
    if (!__PREFILL__) return undefined;
    let cancelled = false;
    import('./menu/items.js')
      .then((m) => m.loadMenuItems({ base: import.meta.env.BASE_URL }))
      .then((items) => !cancelled && setMenuItems(items))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!__PREFILL__) return undefined;
    let cancelled = false;
    const controller = new AbortController();
    import('./prefill/client.js')
      .then((m) => m.loadPrefill({ base: import.meta.env.BASE_URL, now: new Date(), signal: controller.signal }))
      .then((result) => {
        if (cancelled || result.status === 'aborted') return;
        if (result.emailIds) knownIds.current = new Set(result.emailIds);
        if (result.prefill) applyPrefill(result.prefill);
        setPrefillInfo({
          status: result.status,
          notices: result.prefill?.notices ?? [],
          sources: result.prefill?.sources ?? null,
          error: result.error,
        });
      })
      .catch((error) => {
        if (!cancelled) setPrefillInfo({ status: 'network', notices: [], sources: null, error });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [applyPrefill, loadTick]);

  // The hymn history (Cloudflare build only). history/client.js comes in by dynamic import, so the
  // Pages build has no history API code; history/songs.js is imported statically (SongRow and
  // SuggestionList use it in both builds).
  // loadModules() resolves to { client, hymnal, matcher } (hymnal and matcher null when the hymnal
  // can't be loaded) and is shared by the effect below and buildPdf, so a Send or Share pressed while
  // things are still loading waits for it (up to HYMNAL_WAIT_MS) instead of building an empty
  // snapshot. It rejects when client.js can't be loaded; the next call tries again.
  const modulesRef = useRef(null);
  const loadModules = useCallback(() => {
    if (!__PREFILL__) return Promise.resolve(null);
    modulesRef.current ??= (async () => {
      const [client, hymnal] = await Promise.all([import('./history/client.js'), loadHymnal().catch(() => null)]);
      const catalogue = Array.isArray(hymnal) ? hymnal : null;
      return { client, hymnal: catalogue, matcher: catalogue ? createMatcher(catalogue) : null };
    })().catch((error) => {
      modulesRef.current = null;
      throw error;
    });
    return modulesRef.current;
  }, []);

  // `tools` is { client, matcher, hymnal, doc }: set as soon as the modules and hymnal are in,
  // with doc null until the history has been read (and still null when there is no usable history).
  // The history is read once when the page opens (Refresh does not re-read it).
  const [tools, setTools] = useState(null);
  useEffect(() => {
    if (!__PREFILL__) return undefined;
    let cancelled = false;
    (async () => {
      const mods = await loadModules();
      if (cancelled) return;
      setTools({ ...mods, doc: null });
      const doc = await mods.client.fetchHistory({ base: import.meta.env.BASE_URL });
      if (!cancelled) setTools((t) => (t ? { ...t, doc } : t));
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadModules]);

  // Fields prefill has just filled get a brief highlight (the class goes after about 2 s).
  useEffect(() => {
    const keys = Object.keys(prefilled);
    if (seen.current === null) {
      seen.current = new Set(keys); // restored from the draft: not new
      return;
    }
    const fresh = keys.filter((k) => !seen.current.has(k));
    seen.current = new Set(keys);
    if (!fresh.length) return;
    setHighlight(new Set(fresh));
    clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlight(new Set()), 2000);
  }, [prefilled]);
  useEffect(() => () => clearTimeout(highlightTimer.current), []);

  const retry = useCallback(() => {
    setPrefillInfo({ status: 'loading', notices: [], sources: null });
    setLoadTick((n) => n + 1);
  }, []);

  // A Refresh runs the same load again and goes through the same never-overwrite merge:
  // what differs from the typed form comes back as an "Apply" suggestion. Returns how many
  // emails are new since the last load (null when there was no earlier load to compare with).
  const handleRefreshResult = useCallback(
    (result) => {
      if (result.prefill) applyPrefill(result.prefill);
      setPrefillInfo({
        status: result.status,
        notices: result.prefill?.notices ?? [],
        sources: result.prefill?.sources ?? null,
        error: result.error,
      });
      if (!result.emailIds) return null;
      const before = knownIds.current;
      knownIds.current = new Set(result.emailIds);
      return before ? result.emailIds.filter((id) => !before.has(id)).length : null;
    },
    [applyPrefill],
  );

  const { clearDraft } = draft;
  const handleClearDraft = useCallback(() => {
    clearDraft();
    seen.current = new Set();
    if (__PREFILL__) retry();
  }, [clearDraft, retry]);
  const [generating, setGenerating] = useState(false);

  // The history as the form sees it (see src/history/context.js), or null: no history (or one with
  // no usable songs), no hymnal, or a form date that isn't a real date. The index only changes when the history loads.
  const historyIndex = useMemo(
    () => (tools?.doc && tools.matcher ? indexHistory(tools.doc, tools.matcher) : null),
    [tools],
  );
  const serviceIso = serviceDateIso(state.date);
  const historyValue = useMemo(
    () =>
      historyIndex && !historyIndex.isEmpty && serviceIso
        ? {
            index: historyIndex,
            matcher: tools.matcher,
            hymnal: tools.hymnal,
            serviceIso,
            form: state,
            duplicates: duplicatesInForm(state, tools.matcher),
          }
        : null,
    [historyIndex, tools, serviceIso, state],
  );

  // The PDF of the form as it is now, for Generate and for Send. `songs` is the form's songs at
  // this same moment, for the hymn history. It waits for the history modules if they are still
  // loading; the songs are the form's own even if they can't be loaded (then without titles filled in from numbers).
  async function buildPdf() {
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), HYMNAL_WAIT_MS);
    });
    const mods = await Promise.race([loadModules(), late]).catch(() => null);
    clearTimeout(timer);
    const songs = songsFromForm(state, mods?.matcher ?? null);
    const blob = await pdf(<OrderOfServicePDF state={state} />).toBlob();
    return { blob, fileName: pdfFileName(state.date), date: serviceDateIso(state.date), songs };
  }

  // Always there in the Cloudflare build: it imports the client itself (it needs no hymnal), and a
  // module that won't load rejects, which SendPanel reports as a failed save.
  const saveHistory = useMemo(
    () =>
      __PREFILL__
        ? async ({ date, songs }) => {
            const client = await import('./history/client.js');
            return client.saveWeek({ base: import.meta.env.BASE_URL, date, songs });
          }
        : undefined,
    [],
  );

  async function handleGenerate() {
    setGenerating(true);
    try {
      const { blob, fileName } = await buildPdf();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="app">
      <header className="masthead">
        {__PREFILL__ && <SettingsMenu items={menuItems} openRequest={menuRequest} />}
        <div className="masthead__inner">
          <p className="masthead__eyebrow">Wauchope SDA Church</p>
          <h1 className="masthead__title">Order of Service</h1>
          <p className="masthead__lede">
            Fill in this week’s details, then generate the printable PDF: A4 landscape, two copies to cut down the middle.
          </p>
        </div>
      </header>
      <main className="page">
        <HymnHistoryContext.Provider value={historyValue}>
          <OrderForm
            state={state}
            setState={setState}
            onGenerate={handleGenerate}
            generating={generating}
            flags={draft.flags}
            suggestions={draft.suggestions}
            prefill={prefillInfo}
            highlight={highlight}
            restoredAt={draft.restoredAt}
            appPath={import.meta.env.BASE_URL}
            onRetry={retry}
            refresh={__PREFILL__ ? <PrefillRefresh base={import.meta.env.BASE_URL} onResult={handleRefreshResult} /> : null}
            send={__PREFILL__ ? <SendPanel base={import.meta.env.BASE_URL} buildPdf={buildPdf} saveHistory={saveHistory} onOpenSettings={openSendSettings} /> : null}
            onClearDraft={handleClearDraft}
            onApplySuggestion={draft.applySuggestion}
            onDismissFlag={draft.dismissFlag}
          />
        </HymnHistoryContext.Provider>
      </main>
    </div>
  );
}
