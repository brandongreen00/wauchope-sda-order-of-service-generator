import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

// The merge rule and the saved draft. Statically imported by both builds: it
// has no email readers and makes no requests.
//
// Rule: prefill fills a field only if it is empty AND has never been prefilled
// in this draft. It never overwrites. A newer, different value for a field it
// already filled becomes a suggestion that only "Apply" acts on.
//
// The saved draft holds form values, prefilled paths/values, flag kinds (never
// flag text, which can quote an email) and dismissals. Never raw email text.

export const DRAFT_PREFIX = 'oos-draft:';
const DRAFT_MAX_AGE_MS = 14 * 86400000;
const SAVE_DELAY_MS = 500;

const SLOTS = ['postOffering', 'beforeSermon', 'closing'];
const PEOPLE = ['av', 'pianist', 'songTeam'];
const CLASSES = ['frontOfChurch', 'backOfChurch', 'seekersHall', 'threeAngels'];

// Generic wording for a flag restored from storage, until a fresh load brings real text.
const KIND_TEXT = {
  placeholder: 'Not confirmed — check',
  fallback: "From last week's bulletin — may change",
  uncertain: 'Check this',
  info: 'To be chosen by the music team',
  story: "Check the children's story",
  truncated: 'Cut short — check',
};

// --- path helpers ---

function getPath(obj, path) {
  let cur = obj;
  for (const k of path.split('.')) {
    if (cur == null) return undefined;
    cur = cur[k];
  }
  return cur;
}

function setPath(obj, path, value) {
  const [head, ...rest] = path.split('.');
  const base = obj ?? {};
  return { ...base, [head]: rest.length ? setPath(base[head], rest.join('.'), value) : value };
}

// --- merge ---

const isBlank = (v) => v === undefined || v === null || v === '';
const sameValue = (a, b) => String(a ?? '') === String(b ?? '');
const slotOf = (form, slot) => ({ number: form.hymns?.[slot]?.number ?? null, title: form.hymns?.[slot]?.title ?? '' });
const slotEmpty = (u) => isBlank(u.number) && isBlank(u.title);
const sameSlot = (a, b) => sameValue(a.number, b.number) && sameValue(a.title, b.title);

function scalarPaths(form) {
  const paths = ['date.day', 'date.month'];
  for (const k of PEOPLE) if (form.people && k in form.people) paths.push(`people.${k}`);
  for (const k of CLASSES) if (form.classes && k in form.classes) paths.push(`classes.${k}`);
  return paths;
}

/**
 * merge({ form, prefilled, dismissed }, incoming) -> { form, prefilled, flags, suggestions }
 * incoming is assemblePrefill's output. flags holds only incoming flags that
 * belong on a field prefill owns (filled by prefill and unchanged, or still
 * empty); suggestions is a list of { path, value } (hymn slots carry
 * { number, title }, with path 'hymns.<slot>').
 */
export function merge({ form, prefilled = {}, dismissed = {} }, incoming) {
  const values = incoming?.values ?? {};
  let nextForm = form;
  const nextPrefilled = { ...prefilled };
  const suggestions = [];

  // One unit per path: scalars, hymn slots (number + title), the children's story.
  const units = [];
  for (const path of scalarPaths(form)) {
    if (path in values) units.push({ path, kind: 'scalar', value: values[path] });
  }
  for (const slot of SLOTS) {
    const n = `hymns.${slot}.number`;
    const t = `hymns.${slot}.title`;
    if (n in values || t in values) {
      units.push({ path: `hymns.${slot}`, kind: 'slot', value: { number: values[n] ?? null, title: values[t] ?? '' } });
    }
  }
  if (typeof values.childrensStory === 'boolean') {
    units.push({ path: 'childrensStory', kind: 'story', value: values.childrensStory });
  }

  for (const u of units) {
    const was = nextPrefilled[u.path];
    const hasWas = was !== undefined;
    if (u.kind === 'slot') {
      const cur = slotOf(nextForm, u.path.split('.')[1]);
      if (!hasWas) {
        if (slotEmpty(cur) && !slotEmpty(u.value)) {
          nextForm = setPath(nextForm, `${u.path}.number`, u.value.number);
          nextForm = setPath(nextForm, `${u.path}.title`, u.value.title);
          nextPrefilled[u.path] = { ...u.value };
        }
      } else if (!sameSlot(was, u.value) && !sameSlot(cur, u.value)) {
        suggestions.push({ path: u.path, value: { ...u.value }, flags: cleanFlags(incoming?.flags?.[u.path]) });
      }
      continue;
    }
    const cur = getPath(nextForm, u.path);
    if (!hasWas) {
      // The story is "empty" while still at the empty-state default (true).
      const fillable = u.kind === 'story' ? cur === true : isBlank(cur);
      if (fillable && !isBlank(u.value)) {
        nextForm = setPath(nextForm, u.path, u.value);
        nextPrefilled[u.path] = u.value;
      }
    } else if (!sameValue(was, u.value) && !sameValue(cur, u.value)) {
      suggestions.push({ path: u.path, value: u.value, flags: cleanFlags(incoming?.flags?.[u.path]) });
    }
  }

  const flags = {};
  for (const [path, list] of Object.entries(incoming?.flags ?? {})) {
    if (isDismissed(dismissed, nextForm, path) || !list?.length) continue;
    if (suggestions.some((sg) => sg.path === path)) continue; // these flags describe the suggested value, not the current one
    if (!flagApplies(nextForm, nextPrefilled, path)) continue;
    flags[path] = cleanFlags(list);
  }

  return { form: nextForm, prefilled: nextPrefilled, flags, suggestions };
}

const cleanFlags = (list) => (list ?? []).map((f) => ({ kind: f.kind, text: f.text }));

// A dismissal is tied to the value it was made on (path + value snapshot), so a new value's flag is not pre-dismissed.
// Older drafts stored `true`, which matches no value: the flag shows once more.
const isDismissed = (dismissed, form, path) => dismissed?.[path] === JSON.stringify(snapshot(form, path));

function flagApplies(form, prefilled, path) {
  if (path === 'hymns') return true;
  const was = prefilled[path];
  if (path.startsWith('hymns.')) {
    const cur = slotOf(form, path.split('.')[1]);
    return was ? sameSlot(cur, was) : slotEmpty(cur);
  }
  const cur = getPath(form, path);
  if (was !== undefined) return sameValue(cur, was);
  return isBlank(cur);
}

// --- storage ---

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const draftKey = (build, sabbathIso) => `${DRAFT_PREFIX}${build}:${sabbathIso}`;

function deepFill(base, saved) {
  if (Array.isArray(base)) return Array.isArray(saved) ? saved : base;
  if (base && typeof base === 'object') {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return base;
    const out = {};
    for (const k of Object.keys(base)) out[k] = deepFill(base[k], saved[k]);
    return out;
  }
  return saved === undefined || (typeof saved === 'object' && saved !== null) ? base : saved;
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

function readDraft(key, initialState, now) {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!isObj(d) || !isObj(d.form) || typeof d.savedAt !== 'number') return null;
    if (now - d.savedAt > DRAFT_MAX_AGE_MS) return null;
    const flagsRaw = {};
    if (isObj(d.flags)) {
      for (const [path, f] of Object.entries(d.flags)) {
        if (isObj(f) && typeof f.at === 'string' && Array.isArray(f.kinds)) {
          flagsRaw[path] = { at: f.at, list: f.kinds.filter((k) => typeof k === 'string').map((kind) => ({ kind, text: KIND_TEXT[kind] ?? 'Check this' })) };
        }
      }
    }
    return {
      form: deepFill(initialState, d.form),
      prefilled: isObj(d.prefilled) ? d.prefilled : {},
      dismissed: isObj(d.dismissed) ? d.dismissed : {},
      flagsRaw,
      suggestions: [],
      savedAt: d.savedAt,
    };
  } catch {
    return null;
  }
}

function pruneDrafts(build, sabbathIso, now) {
  const s = storage();
  if (!s) return;
  try {
    const prefix = `${DRAFT_PREFIX}${build}:`;
    const keys = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    for (const k of keys) {
      const iso = k.slice(prefix.length);
      let remove = iso < sabbathIso;
      if (!remove) {
        try {
          const d = JSON.parse(s.getItem(k));
          remove = !isObj(d) || typeof d.savedAt !== 'number' || now - d.savedAt > DRAFT_MAX_AGE_MS;
        } catch {
          remove = true;
        }
      }
      if (remove) s.removeItem(k);
    }
  } catch {
    // storage unavailable: nothing to prune
  }
}

function serialise(st, now) {
  const flags = {};
  for (const [path, f] of Object.entries(st.flagsRaw)) flags[path] = { at: f.at, kinds: f.list.map((x) => x.kind) };
  return JSON.stringify({ v: 1, savedAt: now, form: st.form, prefilled: st.prefilled, dismissed: st.dismissed, flags });
}

// --- hook ---

export function usePrefillDraft({ build, sabbathIso, initialState, now = () => Date.now() }) {
  const key = draftKey(build, sabbathIso);
  const [initial] = useState(() => initialState);
  const [state, setState] = useState(() => {
    const t = now();
    pruneDrafts(build, sabbathIso, t);
    const restored = readDraft(key, initial, t);
    return restored ?? { form: initial, prefilled: {}, dismissed: {}, flagsRaw: {}, suggestions: [], savedAt: null };
  });
  const [restoredAt, setRestoredAt] = useState(() => state.savedAt);
  const first = useRef(state); // the state nothing has changed from: never saved
  const latest = useRef(state);
  latest.current = state;
  const timer = useRef(null);
  // Callers usually pass an inline `now`; keep the latest in a ref so it never re-arms the save timer or listeners.
  const nowRef = useRef(now);
  nowRef.current = now;

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = null;
    const st = latest.current;
    if (st === first.current) return;
    const s = storage();
    if (!s) return;
    try {
      s.setItem(key, serialise(st, nowRef.current()));
    } catch {
      // storage full or blocked: the draft is a convenience only
    }
  }, [key]);

  useEffect(() => {
    if (state === first.current) return undefined;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
    return () => clearTimeout(timer.current);
  }, [state, flush]);

  useEffect(() => {
    const onHide = () => flush();
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [flush]);

  const setForm = useCallback((next) => {
    setState((st) => {
      const form = typeof next === 'function' ? next(st.form) : next;
      return form === st.form ? st : { ...st, form };
    });
  }, []);

  const applyPrefill = useCallback((incoming) => {
    setState((st) => {
      const r = merge({ form: st.form, prefilled: st.prefilled, dismissed: st.dismissed }, incoming);
      const flagsRaw = { ...st.flagsRaw };
      for (const [path, list] of Object.entries(r.flags)) {
        flagsRaw[path] = { at: JSON.stringify(snapshot(r.form, path)), list };
      }
      return { ...st, form: r.form, prefilled: r.prefilled, flagsRaw, suggestions: r.suggestions };
    });
  }, []);

  const applySuggestion = useCallback((path) => {
    setState((st) => {
      const sug = st.suggestions.find((s) => s.path === path);
      if (!sug) return st;
      let form = st.form;
      if (path.startsWith('hymns.')) {
        // A different hymn invalidates the old key and modulation, which belonged to the old hymn.
        const changed = !sameValue(slotOf(form, path.split('.')[1]).number, sug.value.number);
        form = setPath(form, `${path}.number`, sug.value.number);
        form = setPath(form, `${path}.title`, sug.value.title);
        if (changed) {
          form = setPath(form, `${path}.key`, '');
          form = setPath(form, `${path}.modulation`, null);
        }
      } else {
        form = setPath(form, path, sug.value);
      }
      // The new value brings its own flags (the old value's flags no longer apply).
      const flagsRaw = { ...st.flagsRaw };
      delete flagsRaw[path];
      if (sug.flags?.length) flagsRaw[path] = { at: JSON.stringify(snapshot(form, path)), list: sug.flags };
      return {
        ...st,
        form,
        flagsRaw,
        prefilled: { ...st.prefilled, [path]: sug.value },
        suggestions: st.suggestions.filter((s) => s.path !== path),
      };
    });
  }, []);

  const dismissFlag = useCallback((path) => {
    setState((st) => ({ ...st, dismissed: { ...st.dismissed, [path]: JSON.stringify(snapshot(st.form, path)) } }));
  }, []);

  const clearDraft = useCallback(() => {
    clearTimeout(timer.current);
    const s = storage();
    try {
      s?.removeItem(key);
    } catch {
      // ignore
    }
    const fresh = { form: initial, prefilled: {}, dismissed: {}, flagsRaw: {}, suggestions: [], savedAt: null };
    first.current = fresh;
    setRestoredAt(null);
    setState(fresh);
  }, [key, initial]);

  // A flag shows while its field still holds the value it had when flagged.
  const flags = useMemo(() => {
    const out = {};
    for (const [path, f] of Object.entries(state.flagsRaw)) {
      if (isDismissed(state.dismissed, state.form, path)) continue;
      if (JSON.stringify(snapshot(state.form, path)) === f.at) out[path] = f.list;
    }
    return out;
  }, [state.flagsRaw, state.dismissed, state.form]);

  return {
    form: state.form,
    setForm,
    prefilled: state.prefilled,
    flags,
    suggestions: state.suggestions,
    dismissed: state.dismissed,
    applyPrefill,
    applySuggestion,
    dismissFlag,
    clearDraft,
    restoredAt,
  };
}

// What a flag is tied to: a slot's number+title, otherwise the value at the path.
function snapshot(form, path) {
  if (/^hymns\.[^.]+$/.test(path)) return slotOf(form, path.split('.')[1]);
  return getPath(form, path);
}
