import { createContext, useContext } from 'react';

// The hymn history as the form sees it. The value is null when there is no history: the
// GitHub Pages copy, a failed load, or a store with no services. Then notes and suggestions
// render nothing and the form works as before.
//
// Otherwise App provides:
//   index       indexHistory(doc, matcher) from ./songs.js
//   matcher     createMatcher(hymnal)
//   hymnal      the catalogue array (public/hymns.json)
//   serviceIso  the form's service date, 'YYYY-MM-DD'
//   form        the form state as it is now (for suggestions to skip songs already on it)
//   duplicates  duplicatesInForm(form, matcher): keys picked more than once on this form
export const HymnHistoryContext = createContext(null);

export function useHymnHistory() {
  return useContext(HymnHistoryContext);
}
