// Understands typed requests like "hold still from 5 to 8" or "less zoom at 0:12". No internet needed.
const ONE = '(?:\\d+:\\d{1,2}(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)', UNIT = '\\s*(?:seconds?|secs?|s)?\\b';
const time = s => { const p = s.split(':').map(Number); return p.length > 1 ? p[0] * 60 + p[1] : p[0]; };
export const stamp = t => { const x = Math.round(t * 10) / 10, s = +(x % 60).toFixed(1); return `${Math.floor(x / 60)}:${s < 10 ? '0' : ''}${s}`; };

export function understand(text, { s, dur, now }) {
  const spans = [], clip = t => Math.max(0, Math.min(dur, t));
  const keep = (a, b) => ` @${spans.push([clip(Math.min(a, b)), clip(Math.max(a, b))]) - 1}@ `;
  let q = ' ' + text.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ') + ' ';
  // pull the times out first, so "between 5 and 8" is not split at "and"
  q = q.replace(new RegExp(`(?:from |between )?(${ONE})${UNIT} ?(?:to|and|until|till|-|–) ?(${ONE})${UNIT}`, 'g'), (_, a, b) => keep(time(a), time(b)));
  q = q.replace(new RegExp(`(?:after|from) (${ONE})${UNIT}(?: on(?:wards?)?)?`, 'g'), (_, a) => keep(time(a), dur));
  q = q.replace(new RegExp(`(?:before|until) (${ONE})${UNIT}`, 'g'), (_, a) => keep(0, time(a)));
  q = q.replace(new RegExp(`(?:at|around|near) (?:the )?(${ONE})${UNIT}(?: mark)?`, 'g'), (_, a) => keep(time(a) - .75, time(a) + .75));
  q = q.replace(/(?:right )?\bhere\b|right now|(?:at |in |during )?this (?:part|bit|moment)/g, () => keep(now - .75, now + .75));
  q = q.replace(/(?:at|near|in) the end\b/g, () => keep(dur - 3, dur));

  const out = { s: { ...s }, edits: [], did: [], missed: [] };
  const set = (k, d, say) => { out.s[k] = Math.max(0, Math.min(1, out.s[k] + d)); out.did.push(say); };
  let last = null;
  for (let c of q.split(/,|;|\.(?:\s|$)|\bbut\b|\band\b|\bthen\b|!/)) {
    const m = /@(\d+)@/.exec(c), at = m ? spans[m[1]] : null;
    c = c.replace(/@\d+@/g, ' ').replace(/\b(please|can you|could you|make it|make|the|i want|id like)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!c) { if (at && last) last(at); continue; }
    const k = /\b(tiny|slightly|bit|little)\b/.test(c) ? .5 : /\b(way|much|lot|really|super|very)\b/.test(c) ? 2 : 1;
    const neg = /\b(less|fewer|too much|too many|too far|too close|reduce|not so|not as|dont|stop|no|without|isnt|tone)\b/.test(c), off = /\b(no|without|remove|off|stop)\b/.test(c);
    const edit = (make, say) => { last = a => { out.edits.push(make(a)); out.did.push(`${say} from ${stamp(a[0])} to ${stamp(a[1])}`); }; if (at) last(at); };
    const hold = () => edit(a => ({ kind: 'hold', a: a[0], b: a[1] }), 'Camera holds still');
    const zoom = inn => edit(a => ({ kind: 'zoom', a: a[0], b: a[1], by: inn ? 1 + .18 * k : 1 / (1 + .18 * k) }), inn ? 'Closer' : 'Wider');

    if (/\bcuts?\b|\bclose-?ups?\b|\bjumps?\b/.test(c) && !/jumpy/.test(c)) {
      out.s.cuts = neg || off ? 0 : 1; out.did.push(out.s.cuts ? 'Cuts and close-ups are on' : 'Cuts and close-ups are off');
    } else if (/\btilt|\brock|\bsway|side.to.side|\blean/.test(c)) {
      if (off) { out.s.rock = 0; out.did.push('Sway is off'); } else { out.s.rock ??= 0; set('rock', (neg ? -.3 : .3) * k, neg ? 'Less sway' : 'More sway'); }
    } else if (/\b(open|opening|intro|start|starting|beginning|first second|hook)\b/.test(c)) {
      const down = neg || /subtle|soft|small|slow|calm/.test(c);
      if (off) { out.s.open = 0; out.did.push('Opening zoom is off'); } else set('open', (down ? -.25 : .25) * k, down ? 'Softer opening zoom' : 'Stronger opening zoom');
    } else if (/\b(hold|still|freeze|stay put|static|lock)\b/.test(c) || /\b(dont|stop|no|not|shouldnt) (camera )?(mov|pan|follow)/.test(c)) {
      hold(); if (!at) last([clip(now), clip(now + 2)]);
    } else if (/\bbeats?\b|\bpulses?\b|\bpunch|\bbounc/.test(c)) {
      const down = neg || /soft|subtle|small/.test(c);
      if (off) { out.s.beat = 0; out.did.push('Beat zooms are off'); } else set('beat', (down ? -.3 : .3) * k, down ? 'Softer beat zooms' : 'Stronger beat zooms');
    } else if (/zoom|\bclose|\bwide|\btight|\bfar\b|further|farther/.test(c)) {
      const inn = /too (far|wide|zoomed out)|less wide|not close enough/.test(c) && !/zoom\w* in/.test(c) ? true : !(/zoom\w* out|wide|\bfar|further|too (close|tight|zoomed)|less/.test(c) || neg);
      if (at) zoom(inn); else set('zoom', (inn ? .22 : -.22) * k, inn ? 'Closer overall' : 'Wider overall');
    } else if (/\b(left|right|up|down|higher|lower)\b/.test(c)) {
      const [f, d, way] = /left/.test(c) ? ['tx', -.06, 'further left'] : /right/.test(c) ? ['tx', .06, 'further right'] : /\bup\b|higher/.test(c) ? ['ty', -.05, 'higher'] : ['ty', .05, 'lower'];
      out.s[f] = f === 'tx' ? Math.max(.25, Math.min(.7, out.s.tx + d * k)) : Math.max(.35, Math.min(.6, out.s.ty + d * k)); out.did.push(`Rat sits ${way}`);
    } else if (/calm|slow|smooth|gentl|muted|subtle|soft|relax|\bsad|chill|steady|mov|drama|shak|jump|jerk|crazy|fast|intens|energ|wild|\bbig|hype|lively|exagg/.test(c)) {
      const quietWord = /calm|slow|smooth|gentl|muted|subtle|soft|relax|\bsad|chill|steady/.test(c), shaky = /shak|jump|jerk/.test(c), flip = neg || /\btoo\b/.test(c);
      const calmer = shaky || (quietWord ? !flip : flip);
      if (at && calmer) hold(); else if (at) zoom(true); else set('move', (calmer ? -.25 : .25) * k, calmer ? 'Calmer camera' : 'Bigger camera moves');
    } else out.missed.push(c);
  }
  return out;
}
