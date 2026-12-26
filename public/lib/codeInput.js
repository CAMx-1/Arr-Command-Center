// A field for a two-factor code that also takes a recovery code. Codes from
// the authenticator app are digits, so the field opens the number pad.
// Recovery codes have letters and a dash (1a2b3-c4d5e), which the number pad
// can't type, so a link under the field switches to the normal keyboard.
// iPhones only change the keyboard when the field is focused again.
// The sign-in page (login.js) has its own copy, as it doesn't load modules.
import { h } from './ui.js';

export function twoFactorCodeField({ code = true, recovery = true, style = {} } = {}) {
  const input = h('input', { class: 'input', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', style });
  const toggle = code && recovery ? h('button', { class: 'text-btn', type: 'button' }) : null;
  const set = (on) => {
    input.inputMode = on ? 'text' : 'numeric';
    input.autocomplete = on ? 'off' : 'one-time-code';
    input.placeholder = on ? 'Recovery code, like 1a2b3-c4d5e' : 'Code from your authenticator app';
    if (toggle) toggle.textContent = on ? 'Use the code from your app' : 'Use a recovery code';
  };
  set(!code);
  if (toggle) {
    toggle.addEventListener('click', () => {
      input.blur();
      set(input.inputMode !== 'text');
      input.value = '';
      input.focus();
    });
  }
  return { input, toggle };
}
