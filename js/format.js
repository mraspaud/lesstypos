// Small HTML/number formatting helpers shared by the views.
(function (FT) {
  'use strict';
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function seq(k) { return '<span class="seq">' + esc(String(k).replace(/ /g, '␣')) + '</span>'; }
  function pct(x, d) { return x == null ? '–' : (100 * x).toFixed(d == null ? 1 : d) + '%'; }
  function fix(x, d) { return x == null || !isFinite(x) ? '–' : x.toFixed(d == null ? 0 : d); }
  // An accuracy as a percentage, never 100% while under 1: '>99.9%'.
  function accuracy(x) { return x != null && x < 1 && pct(x) === pct(1) ? '>99.9%' : pct(x); }
  function pill(name) { return name ? '<span class="pill ' + esc(name) + '">' + esc(name) + '</span>' : ''; }

  function list(items) {
    return items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
  }
  // Keys the keyboard sends late (FT.keyevents.lateKeys), as shown on the Sequences page.
  function lateNote(chars) {
    if (!chars || !chars.length) return '';
    return 'Your keyboard sends ' + list(chars.map(seq)) + ' late: tap-hold keys arrive only once the keyboard has decided between tap and hold. ' +
      'Their single-key speed is not judged; their errors are, and so is the timing of longer sequences ending on them, which share the same delay.';
  }

  function size(bytes) {
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.round(bytes / 1024) + ' KB';
  }
  function storageLine(z) {
    return z.sessions + (z.sessions === 1 ? ' exercise takes ' : ' exercises take ') + size(z.sessionBytes) +
      '; statistics derived from them take ' + size(z.profileBytes) + '.';
  }

  // One name per thing: a sequence's training stage, and the model's judgement.
  var STAGES = { waiting: 'waiting its turn', weak: 'in training', improving: 'improving', consolidating: 'consolidating', mastered: 'mastered' };
  var STATES = { weak: 'more errors', hesitant: 'slower', emerging: 'not yet confirmed', ok: 'fine',
    insufficient: 'too few yet', redundant: 'same as shorter' };
  function stageLabel(name) { return STAGES[name] || name; }
  function stateLabel(name) { return STATES[name] || name; }
  function labelled(name, text) { return name ? '<span class="pill ' + esc(name) + '">' + esc(text) + '</span>' : ''; }
  function stagePill(name) { return labelled(name, stageLabel(name)); }
  function statePill(name) { return labelled(name, stateLabel(name)); }
  // The first intervals between consolidation checks on schedule, in days.
  function checkIntervals() {
    var cfg = FT.stages.DEFAULTS;
    return [0, 1, 2, 3].map(function (i) { return cfg.firstIntervalDays * Math.pow(cfg.intervalGrowth, i); }).join(', ');
  }
  // When a consolidating or mastered sequence is next checked, in days from today.
  function nextCheck(stage, today) {
    if (stage.due == null) return '';
    var days = stage.due - today;
    return 'next check ' + (days <= 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days');
  }
  // The sequences whose errors wait for enough typing (FT.judgement), from
  // minErrOrder characters: "sequence of 3 or 4 characters".
  function longSequence(from) {
    var longest = FT.model.MAX_ORDER;
    return 'sequence of ' + (from >= longest ? longest : from + (from + 1 === longest ? ' or ' : ' to ') + longest) + ' characters';
  }
  function statusLegend() {
    var model = FT.model.DEFAULTS;
    return '<b>In training</b>: practised often. <b>Improving</b>: shown fixed by its recent typing (its last ' + model.recentN + ' or more occurrences, on at least ' + model.recentDays + ' days; all its typing while it has less), still practised. ' +
      '<b>Consolidating</b>: checked again after ' + checkIntervals() + '… days: each passed check doubles the days since the last check, so a check passed after a break waits twice that break; several exercises on one day count as one day. ' +
      '<b>Mastered</b>: passed a check at least ' + FT.stages.DEFAULTS.masterySpanDays + ' days after its first passed check, so on at least 2 separate days; ' +
      'on schedule that is the 4th check, after about two weeks of passed checks. Checked rarely. ' +
      '<b>Slower</b> or <b>more errors</b>: credibly worse than the shorter sequence in other words, on at least ' + model.minDays + ' separate days. ' +
      '<b>Not yet confirmed</b>: worse, but on 1 day with at least ' + model.minDayN + ' occurrences so far, or, for more errors in a ' + longSequence(model.minErrOrder) +
      ', fewer than ' + model.minErrNLong + ' occurrences so far (recent ones count most), or not yet clearly enough among the many sequences judged at once. ' +
      '<b>Waiting its turn</b>: confirmed, but drawn at random to be not practised for ' + FT.effect.WAITING_DAYS + ' days, so that training can be compared with no training (see Progress: Is training helping?), then joins training (in training, or improving if its recent typing shows it fixed).';
  }

  // One sentence on the vocabulary decision of an exercise (difficulty.update).
  function vocabSentence(d, frontier) {
    if (!d) return '';
    var n = Math.round(frontier).toLocaleString('en-US') + ' most common words';
    var lead = { advance: 'Vocabulary grows to the ', hold: 'Vocabulary stays at the ', retreat: 'Vocabulary eases to the ',
      wait: 'Collecting evidence at the ', manual: 'Vocabulary fixed at the ' }[d.action] || 'Vocabulary: the ';
    return lead + n + (d.reasons && d.reasons.length ? ': ' + d.reasons.join('; ') : '') + '.';
  }
  // One sentence on an exercise's speed against comparable ones (progress.compare).
  function comparison(c) {
    if (c.kind === 'lower-effort') return 'About the same speed as your recent sessions at higher effort, with less effort.';
    return (c.deltaWpm >= 0 ? '+' : '') + c.deltaWpm.toFixed(1) + ' WPM compared with your recent sessions at effort ' + c.effort + '.';
  }
  // How far into a text a place is: "12% (word 1,200 of 10,000)".
  function textProgress(t, pos) {
    var total = t.words ? t.words.length : t.total;
    pos = Number(pos) || 0;
    return pct(total ? pos / total : 0, 0) + ' (word ' + pos.toLocaleString() + ' of ' + total.toLocaleString() + ')';
  }
  // Why a sequence is in the focus list, from its judgement (model.evaluate).
  function focusReason(c, stage) {
    var against = c.parent ? seq(c.parent) : 'all your typing';
    var where = c.parent ? ' elsewhere' : '';
    if (c.weak) return 'more errors: ' + pct(c.errorRate) + ' against ' + pct(c.parentErrorRate) + (c.parent ? ' for ' + against + where : ' overall');
    if (c.hesitant) return 'slower: ×' + fix(c.latRel, 1) + ' against ' + against + where;
    return stageLabel(stage || 'improving') + ': ×' + fix(c.latRel, 1) + ' against ' + against + ' now';
  }

  // Why a word is in the focus list (FT.words), against what its letters
  // predict: its errors as typed, or its time; else its stage.
  function wordReason(c, stage) {
    if (c.weak) return 'errors on ' + fix(c.typed.errors) + ' of ' + c.typed.n + ' times typed, about ' + fix(c.typed.expected) + ' expected from its letters';
    if (c.hesitant) return fix(c.latRel, 1) + '× slower than its letters predict';
    return stageLabel(stage || 'improving') + ': ×' + fix(c.latRel, 1) + ' against its letters now';
  }
  // Why a word in training waits (FT.words.heldBack): the sequences inside
  // it on the waiting list, the first WAITS_NAMED by name, until the last
  // one's wait ends.
  var WAITS_NAMED = 2;
  function wordWaits(waitsFor) {
    var until = Math.max.apply(null, waitsFor.map(function (s) { return s.until; })), more = waitsFor.length - WAITS_NAMED;
    var named = waitsFor.slice(0, WAITS_NAMED).map(keyOf), sequences = more > 0 ? named.join(', ') + ' and ' + more + ' more sequence' + (more === 1 ? '' : 's') : list(named);
    return 'waits while ' + sequences + (waitsFor.length === 1 ? ' is' : ' are') + ' on the waiting list (until ' + esc(dayDate(until)) + ')';
  }
  // A local day number (FT.days.number) as "2 Jan".
  function dayDate(n) { return new Date(1970, 0, 1 + n).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
  // What practising a waiting sequence yourself does, or a word held back
  // for some (FT.effect: intention to treat); staying: what stays in the
  // comparison.
  function practisedByYou(staying) {
    return 'If you practise it yourself before then, ' + staying + (staying === 'it' ? ' stays' : ' stay') +
      ' in the comparison under Progress: Is training helping?, counted as practised by you.';
  }
  // A quiet mark for a word among sequences.
  function wordMarker() { return '<span class="pill">word</span>'; }

  // Why a sequence is, or is not yet, confirmed (FT.judgement.explain), for
  // errors and time apart, against its shorter sequence (html): the measures
  // it is flagged on first, then those seen on too few days, typed too
  // little (the errors of a long sequence) or left out of their kind's set.
  // '' when there is nothing to confirm.
  var MEASURES = [
    { name: 'errors', worse: 'More errors than ', notClearly: 'not yet clearly enough more to matter',
      days: function (why) { return why.errorDays; }, matters: function (why) { return why.pWorseMatters; } },
    { name: 'time', worse: 'Slower than ', notClearly: 'not yet clearly slower by enough to matter',
      days: function (why) { return why.latencyDays; }, matters: function (why) { return why.latency.pSlowerMatters; } },
  ];
  function confirmation(why, against) {
    var worseOn = function (m) { return m.worse + against + ' on ' + m.days(why) + ' separate days'; };
    var flagged = MEASURES.filter(function (m) { return why.flagged[m.name]; }).map(function (m) { return worseOn(m) + '.'; });
    var pending = MEASURES.filter(function (m) { return why.unconfirmed[m.name]; }).map(function (m) {
      var reason = why.unconfirmed[m.name];
      return reason === 'days' ? unreplicated(m, why, against)
        : reason === 'typing' ? worseOn(m) + ', but ' + typedTooLittle(why)
        : worseOn(m) + ', but ' + m.notClearly + ' (probability ' + pct(m.matters(why), 0) + ').';
    });
    var leftOut = MEASURES.some(function (m) { return why.unconfirmed[m.name] === 'set'; });
    return flagged.concat(pending, leftOut ? [leftOutOf(why.kind || 'sequence')] : []).join(' ');
  }
  // A deficit on too few days: a day counts with at least minDayN
  // occurrences of the sequence (FT.judgement).
  function unreplicated(m, why, against) {
    var days = m.days(why), enough = 'at least ' + why.minDayN + ' occurrences', needs = 'it needs ' + why.minDays + ' such days before it is trained, so one unusual day cannot fill the training list.';
    if (!days) return m.worse + against + ' in all its typing, but not yet on a day with ' + enough + ': a day counts only when the ' + (why.kind || 'sequence') + ' comes ' + why.minDayN + ' or more times that day, and ' + needs;
    return m.worse + against + ' on ' + days + (days === 1 ? ' day' : ' days') + ' with ' + enough + ' so far; ' + needs;
  }
  // More errors in a long sequence typed too little (FT.judgement); its
  // typing is recency-weighted.
  function typedTooLittle(why) {
    return 'a ' + longSequence(why.minErrOrder) + ' needs ' + why.minErrNLong + ' or more occurrences before its errors are confirmed: ' +
      occurrencesSoFar(why.n) + ' so far, the recent ones counting most.';
  }
  // A recency-weighted count of occurrences, rounded down, so a count short
  // of a bar never reads as reaching it.
  function occurrencesSoFar(n) { return String(Math.floor(n)); }
  // The evidence behind a judged sequence (the Sequences page).
  function evidenceCount(why) {
    return occurrencesSoFar(why.n) + ' occurrences ' + (why.sessions === 1 ? 'in 1 session' : 'across ' + why.sessions + ' sessions') + ', the recent ones counting most.';
  }
  function leftOutOf(kind) { return 'Among the many ' + kind + 's judged at once, a few look worse by chance, so only the clearest are trained.'; }

  // A change on an effect measure (FT.effect): errors and slips in points,
  // time (a change of mean log ratio) in per cent.
  function effectChange(measure, x) {
    if (x == null) return '–';
    var shown = measure === 'time' ? 100 * (Math.exp(x) - 1) : 100 * x, digits = measure === 'time' ? 1 : 2;
    return (shown >= 0 ? '+' : '−') + Math.abs(shown).toFixed(digits) + (measure === 'time' ? '%' : ' pts');
  }

  // Today's focus (FT.focus.today) as a phrase: "telling t from d", "fewer
  // errors in nt and oun", "the words young and dwarfs"; '' for none.
  var FOCUS_PHRASES = {
    contrast: function (items) { return 'telling ' + list(items.map(function (p) { return seq(p.intended) + ' from ' + seq(p.typed); })); },
    errors: function (items) { return 'fewer errors in ' + list(items.map(keyOf)); },
    checks: function (items) { return 'checking ' + list(items.map(keyOf)) + ' again'; },
    smoother: function (items) { return 'smoother ' + list(items.map(keyOf)); },
    words: function (items) { return 'the word' + (items.length === 1 ? ' ' : 's ') + list(items.map(keyOf)); },
  };
  function keyOf(item) { return seq(item.key); }
  function focusPhrase(focus) { return focus ? FOCUS_PHRASES[focus.kind](focus.items) : ''; }
  // The line on Train, and the sentence on the training summary.
  function focusLine(focus) { return 'Today’s focus: ' + focusPhrase(focus); }
  function focusWas(focus) { return 'Today’s focus was ' + focusPhrase(focus) + '.'; }

  // The training summary's sentence on the Focus list (o: { targets,
  // words: the trainer's sequence and word targets; changes, wordChanges:
  // their stage changes in the exercise }): how many of each, led by the
  // first FOCUS_NAMED, then the first FOCUS_NAMED changes, the sequences'
  // first.
  var FOCUS_NAMED = 3;
  function focusListSentence(o) {
    var parts = [['sequence', o.targets], ['word', o.words]].filter(function (p) { return p[1].length; }).map(function (p) {
      return p[1].length + ' ' + p[0] + (p[1].length === 1 ? '' : 's') + ', led by ' + p[1].slice(0, FOCUS_NAMED).map(keyOf).join(', ');
    });
    var lead = parts.length ? 'Focus list: ' + parts.join('; ') + '.' : 'Nothing in the focus list yet.';
    var changes = (o.changes || []).map(function (c) { return [keyOf(c), c]; })
      .concat((o.wordChanges || []).map(function (c) { return ['the word ' + keyOf(c), c]; }));
    if (!changes.length) return lead;
    return lead + ' ' + changes.slice(0, FOCUS_NAMED).map(function (x) { return x[0] + ' ' + esc(x[1].from ? stageLabel(x[1].from) + ' → ' : 'now ') + esc(stageLabel(x[1].to)); }).join(', ') +
      (changes.length > FOCUS_NAMED ? ' and ' + (changes.length - FOCUS_NAMED) + ' more' : '') + '.';
  }

  // Local weekdays (0 for Sunday, FT.days.weekday), Monday first: "Mon, Thu".
  var WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function weekdayNames(days) {
    return days.slice().sort(function (a, b) { return (a + 6) % 7 - (b + 6) % 7; }).map(function (d) { return WEEKDAY_NAMES[d]; });
  }
  function weekdays(days) { return weekdayNames(days).join(', '); }
  // The daily training's minutes (o.minutes): in total, or today's (o.today),
  // with what a lighter day leaves out (o.leftOut, step types).
  function programmeMinutes(o) {
    var lighter = o.leftOut && o.leftOut.length ? ', a lighter day without ' + o.leftOut.map(function (type) { return FT.exercises.name(type).toLowerCase(); }).join(' or ') : '';
    return o.minutes + ' minutes ' + (o.today ? 'today' : 'in total') + lighter + '.';
  }
  // A day without training, and the weekday of the next one.
  function restDay(nextWeekday) { return 'No training planned today; next on ' + WEEKDAY_NAMES[nextWeekday] + '.'; }
  // When a daily-training step runs: "on Mon, Thu" or "every day".
  function schedule(step) { return step.days ? 'on ' + weekdays(step.days) : 'every day'; }

  // The sentence of a daily-training suggestion (FT.suggestions.all),
  // plain text, from its evidence.
  function count(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  var SUGGESTIONS = {
    'bursts-twice-weekly': function (e) {
      return 'Your speed bursts already run ' + fix(e.ratio, 2) + '× your relaxed speed (' + fix(e.burstWpm) + ' against ' + fix(e.relaxedWpm) + ' WPM) at ' +
        accuracy(e.burstAccuracy) + ' accuracy (first try). With speed bursts on ' + list(weekdayNames(e.days)) + ' only, the other days are ' + e.minutes + ' minutes shorter.';
    },
    'more-targeted': function (e) {
      var trained = [e.pairs && count(e.pairs, 'slip pair', 'slip pairs'), e.sequences && count(e.sequences, 'sequence with more errors', 'sequences with more errors')].filter(Boolean);
      var one = e.pairs + e.sequences === 1;
      return list(trained) + (one ? ' is' : ' are') + ' in training, with ' + e.minutes + ' minutes of targeted practice: ' + e.toMinutes + ' minutes' +
        (e.fromRelaxed ? ', ' + e.fromRelaxed + ' of them from relaxed practice,' : '') + ' would give ' + (one ? 'it' : 'them') + ' more practice.';
    },
    'more-prose': function (e) {
      var more = (e.toMinutes - e.minutes) + ' more minutes of prose';
      return 'Prose has ' + accuracy(e.proseAccuracy) + ' accuracy (first try) against ' + accuracy(e.relaxedAccuracy) + ' in relaxed practice, credibly lower (probability ' +
        pct(e.probability, 0) + '): ' + (e.capitalsAndPunctuation ? 'its capitals and punctuation cost more errors than its other keys, and ' + more + ' would practise them.'
          : more + ' would give it more practice.');
    },
    'lighter-day': function (e) {
      var leftOut = e.leftOut.map(function (type) { return FT.exercises.name(type).toLowerCase(); });
      return 'Your last training took effort ' + fix(e.meanEffort, 1) + ' on average over ' + count(e.rated, 'rated exercise', 'rated exercises') +
        ': a lighter day today would leave out ' + list(leftOut) + ', and your saved training stays as it is.';
    },
  };
  // Train's line on the pending suggestions.
  function suggestionCount(n) { return count(n, 'suggestion', 'suggestions') + ' for your daily training'; }
  function suggestion(s) { return SUGGESTIONS[s.rule](s.evidence); }

  // "Am I improving?" (FT.progress.improving): each measure's name, unit,
  // the digits of its values and of its change per week, and what the
  // headline says when it improves or gets worse.
  var TREND_MEASURES = {
    commonPairMs: { name: 'Common-pair time', unit: ' ms', digits: 0, changeDigits: 0,
      improving: 'common letter pairs are faster', worse: 'common letter pairs are slower' },
    effort: { name: 'Relaxed effort', unit: '', digits: 1, changeDigits: 1, improving: 'typing feels easier', worse: 'typing feels harder' },
    speed: { name: 'relaxed speed', unit: ' WPM', digits: 0, changeDigits: 1, improving: 'relaxed typing is faster', worse: 'relaxed typing is slower' },
    vocabulary: { name: 'Vocabulary in use', unit: ' words', digits: 0 },
    benchmark: { name: 'Benchmark', unit: ' WPM', digits: 0, changeDigits: 1, improving: 'your benchmark is faster', worse: 'your benchmark is slower' },
  };
  var VERDICTS = { improving: 'improving', worse: 'worse', 'no-clear-change': 'no clear change' };
  function signed(x, digits) {
    var shown = Math.abs(x).toFixed(digits);
    return +shown === 0 ? shown : (x > 0 ? '+' : '−') + shown;
  }
  // A local day ('2026-11-12') as "12 Nov".
  function shortDay(key) {
    var ymd = key.split('-').map(Number);
    return new Date(ymd[0], ymd[1] - 1, ymd[2]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }
  function weeks(days) { return days / 7 + ' weeks'; }
  function fromTo(m, how) { return fix(m.from, how.digits) + ' → ' + fix(m.to, how.digits) + how.unit; }
  function change(m, how) { return signed(m.perWeek, how.changeDigits) + how.unit + ' a week: ' + VERDICTS[m.verdict]; }
  function since(m) { return ' since ' + shortDay(m.since); }
  // One measure's line: since when, where it went, its change per week and
  // its verdict; relaxed effort with relaxed speed beside it; the
  // vocabulary with its steps up and down.
  function improvingLine(m) {
    var how = TREND_MEASURES[m.measure];
    if (m.measure === 'vocabulary') return how.name + (m.days.length ? since(m) + ': ' + fromTo(m, how) + ', ' + vocabularySteps(m) : ': no relaxed practice in the last ' + weeks(m.windowDays)) + '.';
    if (m.verdict === 'not-enough') {
      return how.name + ': ' + (m.days.length ? count(m.days.length, 'day', 'days') + ' in the last ' + weeks(m.windowDays) + '; a verdict needs ' + FT.progress.TREND_MIN_DAYS
        : 'none in the last ' + weeks(m.windowDays)) + '.';
    }
    var speed = TREND_MEASURES.speed, beside = m.speed && m.speed.verdict !== 'not-enough' ? '; ' + speed.name + ' ' + fromTo(m.speed, speed) + ', ' + change(m.speed, speed) : '';
    return how.name + since(m) + ': ' + fromTo(m, how) + ' on ' + m.days.length + ' days, ' + change(m, how) + beside + '.';
  }
  function vocabularySteps(m) {
    if (!m.up && !m.down) return 'no step up or down';
    return (m.up ? count(m.up, 'step', 'steps') : 'no step') + ' up, ' + (m.down ? count(m.down, 'step', 'steps') : 'none') + ' down';
  }

  // The headline (FT.progress.improving's headline, worded): what the tests
  // show, and how the vocabulary moved.
  var EASIER_AT_SAME_SPEED = 'typing feels easier at about the same speed';
  var VOCABULARY = { grew: ' You use more words', shrank: ' You use fewer words' };
  var SPEED_AS_VOCABULARY_GROWS = { same: ', at about the same speed', lower: ', at a lower speed' };
  function improvingHeadline(h) {
    var phrase = function (verdict) {
      return function (name) { return name === 'effort' && verdict === 'improving' && h.effortAtSameSpeed ? EASIER_AT_SAME_SPEED : TREND_MEASURES[name][verdict]; };
    };
    var better = list(h.improving.map(phrase('improving'))), worse = list(h.worse.map(phrase('worse')));
    var changes = better + (better && worse ? ', but ' : '') + worse;
    var lead = {
      together: !worse ? 'Yes, in what can be measured: ' + changes + '.' : !better ? 'Not lately: ' + changes + '.' : 'In part: ' + changes + '.',
      alone: 'Perhaps: ' + changes + ', though not clearly once all the measures are weighed together.',
      none: 'No clear change yet in what can be measured.',
      'not-enough': 'Not enough data yet: a verdict needs ' + FT.progress.TREND_MIN_DAYS + ' days of practice in the last ' + weeks(FT.progress.WINDOW_DAYS) + '.',
    }[h.level];
    var vocabulary = h.vocabulary ? VOCABULARY[h.vocabulary] + (SPEED_AS_VOCABULARY_GROWS[h.speedAsVocabularyGrows] || '') + '.' : '';
    return lead + vocabulary;
  }
  // The way from the trends to the causal comparison (link: its markup, a
  // question that ends the sentence).
  function trendsNotCauses(link) { return 'These are trends, not causes. For what training itself does, see ' + link; }
  // Until the first complete benchmark set: a nudge to take one ('' after).
  function benchmarkNudge(h) {
    return h.benchmarkTaken ? '' : 'No benchmark yet: take one from Train (' + FT.exercises.BENCHMARK_TRIALS + ' × ' +
      FT.exercises.BENCHMARK_MINUTES + ' min) for a yardstick that does not move with the vocabulary.';
  }

  // When an exercise started: its day and time, short.
  function dateTime(t) {
    var d = new Date(t);
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  FT.fmt = { improvingLine: improvingLine, trendsNotCauses: trendsNotCauses, improvingHeadline: improvingHeadline, benchmarkNudge: benchmarkNudge, suggestionCount: suggestionCount, programmeMinutes: programmeMinutes, restDay: restDay, accuracy: accuracy, focusPhrase: focusPhrase, focusLine: focusLine, focusWas: focusWas, focusListSentence: focusListSentence, weekdays: weekdays, schedule: schedule, suggestion: suggestion, nextCheck: nextCheck, confirmation: confirmation, evidenceCount: evidenceCount, effectChange: effectChange, dateTime: dateTime, vocabSentence: vocabSentence, textProgress: textProgress, comparison: comparison, focusReason: focusReason, wordReason: wordReason, wordWaits: wordWaits, dayDate: dayDate, practisedByYou: practisedByYou, wordMarker: wordMarker, stageLabel: stageLabel, stateLabel: stateLabel, stagePill: stagePill, statePill: statePill, statusLegend: statusLegend, storageLine: storageLine, esc: esc, seq: seq, pct: pct, fix: fix, pill: pill, lateNote: lateNote };
})(globalThis.FT);
