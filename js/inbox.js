// Sends feedback notes to a private spreadsheet, through a form that anyone may write to but only its owner can read.
// Notes wait on the phone until they are sent, so none is lost without signal.
import { details } from './trail.js';
const FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSdVwOajrGb-l6DNWnPSfzZPD-zhKc2APvyFcwEQIi8T9zuN1w/formResponse', KEY = 'rat-hub-outbox';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } }, write = l => localStorage.setItem(KEY, JSON.stringify(l));
let busy = null;
// true when nothing is left waiting
export const flush = () => busy ||= (async () => {
  await null; // so busy is set before this can finish
  try {
    for (let l = read(); l.length; l = read()) {
      const n = l[0], body = new URLSearchParams({ 'entry.714226025': n.text, 'entry.486816383': details(n) });
      await fetch(FORM, { method: 'POST', mode: 'no-cors', credentials: 'omit', body, signal: AbortSignal.timeout?.(15000) }); write(read().slice(1)); // the form's answer cannot be read from here; no signal throws
    }
    return true;
  } catch { return false; } finally { busy = null; }
})();
export async function send(notes) { write([...read(), ...notes.map(n => typeof n === 'string' ? { text: n } : n)]); return await flush() ? 'Sent. Thank you.' : 'Saved. It sends by itself once you have signal and open the app.'; }
addEventListener('online', flush); flush();
