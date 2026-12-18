// Shared by the hymn-history component tests (notes and suggestions): the real form inside a
// hand-made history context, built from made-up history with the real hymnal catalogue.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useMemo, useState } from 'react';
import OrderForm from '../../src/components/OrderForm.jsx';
import { emptyState } from '../../src/data/emptyState.js';
import { HymnHistoryContext } from '../../src/history/context.js';
import { createMatcher } from '../../src/prefill/hymnal.js';
import { indexHistory, duplicatesInForm } from '../../src/history/songs.js';
import { serviceDateIso } from '../../src/pdf/naming.js';

export const catalogue = JSON.parse(readFileSync(join(process.cwd(), 'public/hymns.json'), 'utf8'));
export const matcher = createMatcher(catalogue);

// Tuesday 15 Dec 2026: the form's coming Sabbath is Saturday 19 December 2026.
export const NOW = new Date('2026-12-15T00:00:00Z');

// For HymnSearchInput's own hymnal load.
export const fetchCatalogue = async () => ({ ok: true, json: async () => catalogue });

// The date `weeks` whole weeks before 19 Dec 2026.
export function weeksBefore(weeks, iso = '2026-12-19') {
  const [y, mo, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d - weeks * 7)).toISOString().slice(0, 10);
}

// A history document from { 'YYYY-MM-DD': [[slot, number, title], ...] }.
export function historyDoc(services) {
  const out = {};
  for (const [date, songs] of Object.entries(services)) {
    out[date] = songs.map(([slot, number, title]) => ({ slot, number, title }));
  }
  return { v: 1, services: out, updatedAt: '2026-12-12T00:00:00.000Z' };
}

// A form song: a hymnal number (title from the catalogue) or a title only.
export function song(number, title) {
  return { number, title: title ?? matcher.byNumber(number)?.title ?? '', key: '', modulation: null };
}

// The empty form for 19 Dec 2026 with some songs filled in.
export function formWith({ pw, kids, hymns } = {}) {
  const base = emptyState(NOW);
  return {
    ...base,
    praiseWorship: pw ? pw.map((s, i) => ({ id: `pw${i + 1}`, ...s })) : base.praiseWorship,
    kidsSong: { ...base.kidsSong, ...(kids ?? {}) },
    hymns: { ...base.hymns, ...(hymns ?? {}) },
  };
}

// The real OrderForm with its state held here. With `doc`, the context is what App provides;
// with `doc: null`, the context is null (no history). The latest form is written to
// `latest.form` and shown in <output data-testid="state">.
export function HistoryForm({ doc, initial = formWith(), flags = {}, latest = {} }) {
  const [form, setForm] = useState(initial);
  const index = useMemo(() => (doc ? indexHistory(doc, matcher) : null), [doc]);
  const value = index
    ? {
        index,
        matcher,
        hymnal: catalogue,
        serviceIso: serviceDateIso(form.date, NOW),
        form,
        duplicates: duplicatesInForm(form, matcher),
      }
    : null;
  latest.form = form;
  return (
    <HymnHistoryContext.Provider value={value}>
      <OrderForm
        state={form}
        setState={setForm}
        onGenerate={() => {}}
        generating={false}
        flags={flags}
        suggestions={[]}
        prefill={{ status: 'off' }}
        highlight={new Set()}
      />
      <output data-testid="state">{JSON.stringify(form)}</output>
    </HymnHistoryContext.Provider>
  );
}

// The song row whose group is labelled `label` (e.g. 'Closing Hymn', 'Kids Song', 'Song 1').
export function rowFor(label) {
  const named = Array.from(document.querySelectorAll('.song-row')).find((row) => {
    const id = row.getAttribute('aria-labelledby');
    return id && document.getElementById(id)?.textContent === label;
  });
  if (!named) throw new Error(`No song row labelled ${label}`);
  return named;
}

// Waits for the hymnal catalogue load that every HymnSearchInput starts.
export const settle = () => new Promise((r) => setTimeout(r, 20));
