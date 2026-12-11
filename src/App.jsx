import { useState } from 'react';
import { pdf } from '@react-pdf/renderer';
import OrderForm from './components/OrderForm.jsx';
import OrderOfServicePDF from './pdf/OrderOfServicePDF.jsx';
import { emptyState } from './data/emptyState.js';
import { yearForDayMonth } from './prefill/sabbath.js';

export default function App() {
  const [state, setState] = useState(() => emptyState());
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
      />
    </div>
  );
}
