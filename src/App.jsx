import { useEffect, useState } from 'react';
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
  const { form: state, setForm: setState, applyPrefill } = draft;
  // Status, notices and sources for the summary UI (Unit 10).
  const [prefillInfo, setPrefillInfo] = useState({ status: __PREFILL__ ? 'loading' : 'off', notices: [], sources: null });

  useEffect(() => {
    if (!__PREFILL__) return undefined;
    let cancelled = false;
    import('./prefill/run.js')
      .then((m) => m.loadPrefill({ base: import.meta.env.BASE_URL, now: new Date() }))
      .then((result) => {
        if (cancelled) return;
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
    };
  }, [applyPrefill]);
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
      <h1>Order of Service Generator</h1>
      <p className="subtitle">Wauchope SDA — generates a printable PDF (A4 landscape, two halves to cut down the middle).</p>
      <OrderForm
        state={state}
        setState={setState}
        onGenerate={handleGenerate}
        generating={generating}
        flags={draft.flags}
        suggestions={draft.suggestions}
        prefill={prefillInfo}
        onApplySuggestion={draft.applySuggestion}
        onDismissFlag={draft.dismissFlag}
      />
    </div>
  );
}
