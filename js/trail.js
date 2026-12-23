// Remembers the last 12 things done in the app, so a feedback note says what it is about.
// It stays on the phone. It only leaves inside a note, and the person sees it before sending.
export const KEEP = 12;
const KEY = 'rat-hub-trail', cut = (s, n) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trim() + '…' : s; };
let list = []; try { list = JSON.parse(localStorage.getItem(KEY)) || []; } catch {}
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {} };
export function add(text, at = new Date()) { list.push({ at: at.toISOString(), text: cut(text, 140) }); list = list.slice(-KEEP); keep(); }
export function result(text) { const l = list.at(-1); if (l) { l.said = cut(text, 100); keep(); } } // what the app answered
export const steps = () => list.map(s => ({ ...s }));
const day = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), time = d => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const line = s => `${time(new Date(s.at))}: ${s.text}${s.said ? `. The app said “${s.said}”` : ''}`;
export function message(notes) {
  return 'Rat Hub notes\n\n' + notes.map((n, i) => typeof n === 'string' ? `${i + 1}. ${n}` : [`${i + 1}. ${n.text}`, `Written ${day(new Date(n.at))}, ${time(new Date(n.at))}, on ${n.screen}`, ...(n.steps?.length ? ['Last steps before this note:', ...n.steps.map(s => '- ' + line(s))] : []), n.phone].filter(Boolean).join('\n')).join('\n\n');
}
// Watches taps and changes for the whole page. where() names the screen in view.
export function watch(where) {
  addEventListener('pageshow', e => { if (e.persisted) try { list = JSON.parse(localStorage.getItem(KEY)) || []; } catch {} }); // back from the video editor
  const spot = el => { const d = el.closest('dialog'), t = d?.querySelector('h2')?.textContent; return t ? `in “${cut(t, 50)}”` : `on ${where()}`; };
  document.addEventListener('click', e => {
    const b = e.target.closest?.('button, a, .btn'); if (!b || b.closest('[data-quiet]')) return;
    const name = cut(b.getAttribute('aria-label') || b.querySelector('b')?.textContent || b.textContent, 60); if (!name) return;
    add(b.closest('#tabs') ? `Went to ${name.replace(/\d+$/, '').trim()}` : `Tapped “${name}” ${spot(b)}`);
  }, true);
  document.addEventListener('change', e => { const i = e.target; if (i.closest('[data-quiet]')) return; const l = i.closest('label'); if (l) add(`Changed “${cut([...l.childNodes].filter(n => n !== i).map(n => n.firstChild?.nodeValue ?? n.textContent).join(' ').replace(/:\s*$/, ''), 60)}” ${spot(i)}`); }, true);
  addEventListener('error', e => add(`Something broke: ${e.message}`)); addEventListener('unhandledrejection', e => add(`Something broke: ${e.reason?.message || e.reason}`));
}
