import { useCallback, useEffect, useRef, useState } from 'react';
import { pdf } from '@react-pdf/renderer';
import OrderForm from './components/OrderForm.jsx';
import OrderOfServicePDF from './pdf/OrderOfServicePDF.jsx';
import { emptyState } from './data/emptyState.js';
import { comingSabbath, yearForDayMonth } from './prefill/sabbath.js';
import { usePrefillDraft } from './prefill/draft.js';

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
  const highlightTimer = useRef(null);

  useEffect(() => {
    if (!__PREFILL__) return undefined;
    let cancelled = false;
    const controller = new AbortController();
    import('./prefill/client.js')
      .then((m) => m.loadPrefill({ base: import.meta.env.BASE_URL, now: new Date(), signal: controller.signal }))
      .then((result) => {
        if (cancelled || result.status === 'aborted') return;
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

  const { clearDraft } = draft;
  const handleClearDraft = useCallback(() => {
    clearDraft();
    seen.current = new Set();
    if (__PREFILL__) retry();
  }, [clearDraft, retry]);
  const [generating, setGenerating] = useState(false);

  async function handleGenerate() {
    setGenerating(true);
    try {
      const blob = await pdf(<OrderOfServicePDF state={state} />).toBlob();
      const url = URL.createObjectURL(blob);
      const year = yearForDayMonth(state.date.day, state.date.month);
      const fileName = `Order of Service - ${state.date.day} ${state.date.month} ${year}.pdf`;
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
        <div className="masthead__inner">
          <p className="masthead__eyebrow">Wauchope SDA Church</p>
          <h1 className="masthead__title">Order of Service</h1>
          <p className="masthead__lede">
            Fill in this week’s details, then generate the printable PDF: A4 landscape, two copies to cut down the middle.
          </p>
        </div>
      </header>
      <main className="page">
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
          onClearDraft={handleClearDraft}
          onApplySuggestion={draft.applySuggestion}
          onDismissFlag={draft.dismissFlag}
        />
      </main>
    </div>
  );
}
