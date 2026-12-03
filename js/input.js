// Keyboard capture through a hidden textarea. beforeinput gives the produced
// text (including multi-character outputs and composed characters), keydown /
// keyup give key timing for rollover. Times are event.timeStamp (ms,
// high resolution, same clock for all events).
(function (FT) {
  'use strict';
  function attach(el, h) {
    function onKeyDown(e) {
      if (!e.repeat) h.onKey && h.onKey({ k: 'd', c: e.code || e.key, t: e.timeStamp });
      // Backspace is handled here: browsers do not reliably fire beforeinput
      // for deletions in an empty field.
      if (e.key === 'Backspace') {
        e.preventDefault();
        if (e.ctrlKey || e.altKey || e.metaKey) h.onBackWord(e.timeStamp); else h.onBack(e.timeStamp);
      } else if (e.key === 'Escape') { e.preventDefault(); h.onEscape && h.onEscape(); }
      else if (e.key === 'Tab') { e.preventDefault(); h.onTab && h.onTab(); }
      else if (e.key === 'Enter') { e.preventDefault(); h.onEnter && h.onEnter(e.timeStamp); }
      else if (e.key === 'Delete') { e.preventDefault(); h.onDelete && h.onDelete(); }
    }
    function onKeyUp(e) { h.onKey && h.onKey({ k: 'u', c: e.code || e.key, t: e.timeStamp }); }
    function onBeforeInput(e) {
      var t = e.timeStamp;
      switch (e.inputType) {
        case 'insertText':
          e.preventDefault(); if (e.data) h.onText(e.data, t); break;
        case 'deleteContentBackward':
          e.preventDefault(); h.onBack(t); break;
        case 'deleteWordBackward': case 'deleteSoftLineBackward': case 'deleteHardLineBackward':
          e.preventDefault(); h.onBackWord(t); break;
        case 'insertCompositionText':
          break; // composition: handled on compositionend
        default:
          e.preventDefault();
      }
    }
    function onCompositionEnd(e) {
      if (e.data) h.onText(e.data, e.timeStamp);
      el.value = '';
    }
    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('keyup', onKeyUp);
    el.addEventListener('beforeinput', onBeforeInput);
    el.addEventListener('compositionend', onCompositionEnd);
    el.addEventListener('input', function () { if (!el.isComposing) el.value = ''; });
    return function detach() {
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('keyup', onKeyUp);
      el.removeEventListener('beforeinput', onBeforeInput);
      el.removeEventListener('compositionend', onCompositionEnd);
    };
  }
  // Keys still in flight when an exercise ends act on nothing: for at least
  // IN_FLIGHT_MS after the end, and until the typist has paused for
  // IN_FLIGHT_PAUSE_MS (both design choices). lastKeyAt: the last key seen in
  // flight, so each one extends the window; endedAt 0: nothing in flight. A
  // clock stepped back (now before endedAt or lastKeyAt) settles the window
  // rather than holding every key until it catches up.
  var IN_FLIGHT_MS = 1500, IN_FLIGHT_PAUSE_MS = 1000;
  function within(ms, since) { return since >= 0 && since < ms; }
  function keysInFlight(endedAt, lastKeyAt, now) {
    if (!endedAt) return false;
    return within(IN_FLIGHT_MS, now - endedAt) || within(IN_FLIGHT_PAUSE_MS, now - lastKeyAt);
  }
  // Typing keys (a character, space, Backspace) extend the window; Enter,
  // Escape, Tab and the rest are ignored in it but do not extend it, so
  // pressing one again and again still gets through.
  function extendsFlight(key) { return key.length === 1 || key === 'Backspace'; }
  FT.input = { attach: attach, keysInFlight: keysInFlight, extendsFlight: extendsFlight };
})(globalThis.FT);
