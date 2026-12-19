// Insight pages: sequences (with the "why" panel), substitutions, history.
(function (FT) {
  'use strict';
  if (typeof document === 'undefined') return;
  var U = FT.ui, app = U.app, EFFORT = U.EFFORT;
  var esc = FT.fmt.esc, seq = FT.fmt.seq, pct = FT.fmt.pct, fix = FT.fmt.fix, H = FT.html, R = FT.rows;

  // ---------- sequences ----------
  var seqTab = 'focus', seqSel = null, wordSel = null, allOpen = false, moveOpen = false, seqFind = '', seqSort = null;
  var seqTable = null;   // every sequence, those of the chosen group, every word, and their statistics, as last drawn
  var FOCUS_TOP = 8, TABLE_ROWS = 200, WORD_ROWS = 20;
  function viewSequences() { U.screen('insights/focus', { render: renderSequences }); }
  function renderSequences() {
    var t = app.trainer, evaluation = t.evaluate(), all = evaluation.all, ctxs = t.model.state().contexts;
    var targets = t.targets(), words = t.evaluateWords().all;
    var keys = Object.keys(all);
    var counts = { insufficient: 0 };
    keys.forEach(function (k) { if (all[k].state === 'insufficient') counts.insufficient++; });
    var top = targets.slice(0, FOCUS_TOP), wordsInTraining = t.wordTargets(), heldWords = t.heldWords();
    var html = '<section class="stack">' + U.sectionHead('insights') +
      (top.length || wordsInTraining.length || heldWords.length
        ? '<p class="muted">What LessTypos is training now, most useful first. These sequences appear inside ordinary words in your exercises' +
          (wordsInTraining.length || heldWords.length ? '; the words you stumble on come as themselves, a few times an exercise' : '') + '.</p>' +
          '<ol class="focuslist">' + top.map(function (target) {
            var c = all[target.key] || {};
            return '<li data-key="' + esc(target.key) + '"' + (seqSel === target.key ? ' class="selected"' : '') + U.action(selectSequence) + '>' + rowButton(target.key) + ' ' +
              FT.fmt.stagePill(target.stage) + ' <span class="muted">' + FT.fmt.focusReason(c, target.stage) + '</span></li>';
          }).join('') + wordsInTraining.map(function (target) {
            return focusWordRow(target, FT.fmt.wordReason(words[target.key], target.stage));
          }).join('') + heldWords.map(function (held) {
            return focusWordRow(held, FT.fmt.wordWaits(held.waitsFor));
          }).join('') + '</ol>' +
          '<details><summary>What the statuses mean</summary><p class="muted">' + FT.fmt.statusLegend() + '</p></details>'
        : '<p class="panel">Nothing needs extra practice yet. Sequences appear here once the evidence shows they cost errors or time on at least ' + FT.model.DEFAULTS.minDays + ' separate days.</p>') +
      (evaluation.late.length ? '<p class="muted" id="latenote">' + FT.fmt.lateNote(evaluation.late) + '</p>' : '') +
      '</section><section id="why"></section>' +
      '<details id="allseq" class="stack"' + (allOpen ? ' open' : '') + '><summary>All sequences</summary>' +
      '<p class="muted">Each sequence is the last one to four characters you typed, spaces included. It is flagged only when it is credibly worse than its shorter version in other words (for example ' + seq('str') + ' against ' + seq('tr') + '), so a single slip never flags anything.</p>' +
      '<div class="tabs" role="group">' +
      [['focus', 'Focus list'], ['kept', 'Consolidating and mastered'], ['all', 'All with enough evidence']].map(function (tab) {
        return '<button type="button" id="seqtab-' + tab[0] + '" data-tab="' + tab[0] + '" aria-pressed="' + groupApplies(tab[0]) + '"' + U.action(chooseTab) + '>' + esc(tab[1]) + '</button>';
      }).join('') + '</div>' +
      '<p class="muted num">' + keys.length + ' sequences observed; ' + counts.insufficient + ' do not have enough observations yet.</p>' +
      '<div class="row"><label for="seqfind">Find a sequence or word ' + U.shortcut({ key: '/', label: 'Find a sequence or word', act: findSequence }) + '</label><input type="text" id="seqfind" class="find" autocomplete="off" spellcheck="false" value="' + esc(seqFind) + '"></div>' +
      '<p id="seqcount" class="muted" aria-live="polite"></p><div id="seqrows" class="stack"></div><div id="wordrows" class="stack"></div></details>';
    var movements = movementTable(evaluation);
    if (movements) html += '<details id="moves" class="stack"' + (moveOpen ? ' open' : '') + '><summary>By movement type</summary>' + movements + '</details>';
    U.paint(html);
    seqTable = { all: all, ctxs: ctxs, group: groupRows(all, ctxs, targets), words: words };
    fillSequenceRows();
    document.getElementById('seqrows').addEventListener('click', onTableClick);
    document.getElementById('wordrows').addEventListener('click', onTableClick);
    var field = document.getElementById('seqfind');
    field.addEventListener('input', function (e) { findAnew(e.target.value); });
    field.addEventListener('keydown', onFindKey);
    document.getElementById('allseq').addEventListener('toggle', function (e) { allOpen = e.target.open; });
    var movesBox = document.getElementById('moves');
    if (movesBox) movesBox.addEventListener('toggle', function (e) { moveOpen = e.target.open; });
    if (seqSel && judges(all, seqSel)) showWhy(seqSel);
    if (wordSel && judges(words, wordSel)) showWordWhy(wordSel);
  }
  // A word in the focus list (a target, or held back: FT.words.heldBack), with why.
  function focusWordRow(item, why) {
    return '<li data-word="' + esc(item.key) + '"' + (wordSel === item.key ? ' class="selected"' : '') + U.action(selectWord) + '>' + rowButton(item.key) + ' ' +
      FT.fmt.wordMarker() + ' ' + FT.fmt.stagePill(item.stage) + ' <span class="muted">' + why + '</span></li>';
  }
  // The sequences of the chosen group; the focus list in the order of
  // training (the other groups are sorted by a column, currentSort).
  function groupRows(all, ctxs, targets) {
    var trainedAt = {};
    targets.forEach(function (target, i) { trainedAt[target.key] = i; });
    var trainingOrder = function (k) { return k in trainedAt ? trainedAt[k] : targets.length; };
    var rows = Object.keys(all).filter(function (k) {
      var c = all[k], st = ctxs[k].stage && ctxs[k].stage.name;
      if (seqTab === 'focus') return st === 'weak' || st === 'improving' || c.weak || c.hesitant || c.state === 'emerging';
      if (seqTab === 'kept') return st === 'consolidating' || st === 'mastered';
      return c.state !== 'insufficient' && c.state !== 'redundant';
    });
    if (seqTab !== 'focus') return rows;
    return rows.sort(function (a, b) { return trainingOrder(a) - trainingOrder(b) || all[b].latRel - all[a].latRel; });
  }
  // The group's tabs choose the rows while nothing is sought: a find searches
  // every sequence typed.
  function groupApplies(tab) { return !seqFind && seqTab === tab; }
  // Cleared, the find gives the group back in its own order.
  function findAnew(text) {
    seqFind = text;
    if (!seqFind) seqSort = null;
    fillSequenceRows();
  }
  // The sequences that contain what was typed in the find field (with it
  // empty, the chosen group's), in the order chosen, up to TABLE_ROWS of them.
  function fillSequenceRows() {
    var columns = sequenceColumns(), sort = currentSort(columns);
    var sought = seqFind ? Object.keys(seqTable.all) : seqTable.group;
    var found = sought.filter(function (k) { return R.findMatches(k, seqFind); });
    if (sort) found = R.sort(found, columnNamed(columns, sort.column).value, sort.descending);
    var shown = exactFirst(found).slice(0, TABLE_ROWS), words = foundWords();
    U.fill(document.getElementById('seqcount'), countLine(shown.length, found.length, words.length));
    markGroupTabs();
    U.fill(document.getElementById('seqrows'), shown.length ? sequenceTableHtml(columns, sort, shown) : emptyTable());
    U.fill(document.getElementById('wordrows'), words.length ? wordTableHtml(words) : '');
  }
  // The words typed (FT.words) that hold what was typed in the find field,
  // in any case, the most typed first, the word typed in full first; up to
  // WORD_ROWS (design choice: a find seeks a word, not every word).
  function foundWords() {
    if (!seqFind) return [];
    var sought = FT.words.fold(R.findText(seqFind)), words = seqTable.words;
    var found = R.sort(Object.keys(words).filter(function (k) { return k.indexOf(sought) >= 0; }), function (k) { return words[k].typed.n; }, true);
    var exact = found.indexOf(sought);
    return (exact > 0 ? [sought].concat(found.filter(function (k) { return k !== sought; })) : found).slice(0, WORD_ROWS);
  }
  function wordTableHtml(found) {
    var words = seqTable.words;
    return '<h3>Words</h3>' + H.table(['Word', 'Status', 'Seen', 'Errors (first try)', 'Time vs its letters'], found.map(function (k) {
      var c = words[k];
      return H.row([H.cell(rowButton(k)), H.cell(statusPill(c.stage, c)), H.cell(c.typed.n, 'num'),
        H.cell(fix(c.typed.errors) + ' <span class="muted">vs ' + fix(c.typed.expected, 1) + ' expected</span>', 'num'), H.cell('×' + fix(c.latRel, 2), 'num')],
        ' class="clickable' + (wordSel === k ? ' selected' : '') + '" data-word="' + esc(k) + '"');
    }));
  }
  function markGroupTabs() {
    app.$view.querySelectorAll('#allseq [data-tab]').forEach(function (tab) { tab.setAttribute('aria-pressed', groupApplies(tab.dataset.tab)); });
  }
  function countLine(shown, found, words) {
    if (seqFind && !found && !words) return 'No sequence you’ve typed contains ' + seq(R.findText(seqFind)) + '.';
    return shown < found ? shown + ' of ' + found + ' shown' : '';
  }
  // The sequence typed in full first, so neither the order nor the rows cut off hide it.
  function exactFirst(found) {
    var exact = R.findText(seqFind);
    return found.indexOf(exact) > 0 ? [exact].concat(found.filter(function (k) { return k !== exact; })) : found;
  }
  function sequenceTableHtml(columns, sort, shown) {
    var head = columns.map(function (col) {
      if (!col.value) return col.label;
      var sorted = sort && sort.column === col.id ? (sort.descending ? 'descending' : 'ascending') : null;
      return { label: col.label, id: 'seqsort-' + col.id, sorted: sorted, attrs: ' data-sort="' + col.id + '"' };
    });
    return H.table(head, shown.map(function (k) {
      return H.row(columns.map(function (col) { return col.cell(k); }),
        ' class="clickable' + (seqSel === k ? ' selected' : '') + '" data-key="' + esc(k) + '"');
    }));
  }
  // An empty group says so; finding nothing, the count line does.
  function emptyTable() {
    if (seqFind) return '';
    return '<p class="panel">' + (seqTab === 'focus' ? 'Nothing needs extra practice yet. Sequences appear here once the evidence shows they cost errors or time.' : 'No sequences in this group yet.') + '</p>';
  }
  // The table's columns: id, heading, the value it sorts by (none: it does
  // not sort), largestFirst (at its first press; else smallest or A first), and its cell.
  function sequenceColumns() {
    var all = seqTable.all, ctxs = seqTable.ctxs;
    var stage = function (k) { return ctxs[k].stage; };
    var columns = [
      { id: 'sequence', label: 'Sequence', value: function (k) { return k; },
        cell: function (k) { return H.cell(rowButton(k)); } },
      { id: 'status', label: 'Status', value: function (k) { return statusRank(stage(k), all[k]); },
        cell: function (k) { var st = stage(k); return H.cell(statusPill(st, all[k]) + (st && st.regressed ? ' <span class="muted">returned</span>' : '')); } },
      { id: 'seen', label: 'Seen', largestFirst: true, value: occurrences,
        cell: function (k) { return H.cell(fix(occurrences(k)), 'num'); } },
      { id: 'errors', label: 'Errors', largestFirst: true, value: function (k) { return all[k].errorRate; },
        cell: function (k) { return H.cell(pct(all[k].errorRate) + ' <span class="muted">vs ' + pct(all[k].parentErrorRate) + '</span>', 'num'); } },
      { id: 'time', label: 'Time vs shorter', largestFirst: true, value: function (k) { return all[k].latRel; },
        cell: function (k) { return H.cell('×' + fix(all[k].latRel, 2), 'num'); } },
    ];
    if (app.layout) columns.push({ id: 'movement', label: 'Movement', value: function (k) { return movement(k) || null; }, cell: function (k) { return H.cell(esc(movement(k))); } });
    columns.push({ id: 'examples', label: 'Examples', cell: function (k) { return H.cell(esc(ctxs[k].examples.slice(-3).reverse().join(', ')), 'ex'); } });
    return columns;
  }
  // Design choice: statuses in order of urgency, as the status column names
  // them (a training stage, else the judgement): the most urgent first. Same
  // as shorter comes after fine (it is judged, through its shorter sequence)
  // and before too few yet (not judged at all).
  var STATUS_ORDER = ['state weak', 'state hesitant', 'stage weak', 'stage improving', 'state emerging', 'stage waiting',
    'stage consolidating', 'stage mastered', 'state ok', 'state redundant', 'state insufficient'];
  function statusRank(stage, c) {
    var rank = STATUS_ORDER.indexOf(stage ? 'stage ' + stage.name : 'state ' + c.state);
    return rank < 0 ? STATUS_ORDER.length : rank;
  }
  function columnNamed(columns, id) { return columns.filter(function (col) { return col.id === id; })[0]; }
  // The order of the table: the column chosen, while the table has it (Movement
  // goes with the layout), else the group's own order (the order of training
  // for the focus list, the most seen first otherwise), the most seen first
  // while finding.
  function currentSort(columns) {
    if (seqSort && columnNamed(columns, seqSort.column)) return seqSort;
    return groupApplies('focus') ? null : { column: 'seen', descending: true };
  }
  // One handler for the table, whatever it holds as the find field changes:
  // a heading sorts, a sequence opens.
  function onTableClick(e) {
    var heading = e.target.closest('[data-sort]'), sequence = e.target.closest('[data-key]'), word = e.target.closest('[data-word]');
    if (heading) U.perform(sortSequences, heading.dataset.sort);
    else if (sequence) U.perform(selectSequence, sequence);
    else if (word) U.perform(selectWord, word);
  }
  // A column's heading sorts by it; pressed again, in reverse.
  function sortSequences(id) {
    var columns = sequenceColumns(), col = columnNamed(columns, id), now = currentSort(columns);
    seqSort = { column: col.id, descending: now && now.column === col.id ? !now.descending : !!col.largestFirst };
    fillSequenceRows();
    document.getElementById('seqsort-' + col.id).focus();
  }
  // Whether an evaluation (of sequences or of words) has k, as its own (not a name like constructor that every object has).
  function judges(all, k) { return Object.prototype.hasOwnProperty.call(all, k); }
  // How often sequence k was typed: its raw count over the sessions kept, not
  // the recency-weighted one it is judged on.
  function occurrences(k) { return seqTable.ctxs[k].buckets.reduce(function (n, b) { return n + b.count; }, 0); }
  function typedTimes(n) { return 'typed ' + n + (n === 1 ? ' time' : ' times'); }
  // A sequence's training stage, or its judgement before it has one.
  function statusPill(stage, c) { return stage ? FT.fmt.stagePill(stage.name) : FT.fmt.statePill(c.state); }
  // A sequence that the list keys reach and that opens it.
  function rowButton(k) { return '<button type="button" class="rowbtn" data-row>' + seq(k) + '</button>'; }
  // In the find field, ↓ moves to the first result and Enter opens the
  // sequence typed in full, else the word typed in full, else the first
  // result (the sequence typed in full is the first, exactFirst).
  function onFindKey(e) {
    var first = document.querySelector('#seqrows [data-key]') || document.querySelector('#wordrows [data-word]');
    if (!first || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      first.querySelector('[data-row]').focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      var chosen = exactRow() || first;
      if (chosen.dataset.word) selectWord(chosen); else selectSequence(chosen);
    }
  }
  // The row of the sequence typed in full, else of the word typed in full (as
  // words are known, FT.words.fold), or null.
  function exactRow() {
    var exact = R.findText(seqFind), word = FT.words.fold(exact);
    var rows = Array.prototype.slice.call(document.querySelectorAll('#seqrows [data-key], #wordrows [data-word]'));
    return rows.filter(function (r) { return r.dataset.key === exact; })[0] || rows.filter(function (r) { return r.dataset.word === word; })[0] || null;
  }
  // The find field, in the fold opened, its text selected to type anew.
  function findSequence() {
    var field = document.getElementById('seqfind');
    document.getElementById('allseq').open = allOpen = true;
    field.focus();
    field.select();
  }
  // A click on a sequence (in the focus list, the table or the movements) explains it; on a word, the word.
  function selectSequence(el) { seqSel = el.dataset.key; wordSel = null; showWhy(seqSel, true); markSel(); }
  function selectWord(el) { wordSel = el.dataset.word; seqSel = null; showWordWhy(wordSel, true); markSel(); }
  // A group chosen while finding takes the place of the find.
  function chooseTab(button) { seqTab = button.dataset.tab; seqSort = null; seqFind = ''; U.redraw(); }
  // Letter pairs grouped by movement type on the declared layout (descriptive).
  var MOVEMENT = { alternate: 'alternation (other hand)', 'roll-in': 'inward roll', 'roll-out': 'outward roll',
    sfb: 'same finger', repeat: 'same key twice', 'full-scissor': 'full scissor', 'half-scissor': 'half scissor', lsb: 'lateral stretch' };
  function movementTable(evaluation) {
    if (!app.layout) return '';
    var rows = FT.layout.breakdown(evaluation, app.layout);
    if (!rows.length) return '';
    return '<section class="stack" id="movement"><p class="muted">Every letter pair you have typed, grouped by how your fingers move on your layout. ' +
      'Typing research finds alternating hands usually fastest (Salthouse 1986), so it is the reference. Descriptive only: training does not use it.</p>' +
      H.table(['Movement', 'Share of your pairs', 'Pairs', 'Seen', 'Time vs alternation', 'Errors (first try)', 'Slowest pairs'], rows.map(function (r) {
        return H.row([H.cell(esc(MOVEMENT[r.type] || r.type) + (r.overlapping ? ' <span class="muted">(also in a row above)</span>' : '')), H.cell(pct(r.share), 'num'),
          H.cell(r.pairs, 'num'), H.cell(fix(r.n), 'num'), H.cell(r.time == null ? '–' : '×' + fix(r.time, 2), 'num'), H.cell(pct(r.errorRate), 'num'),
          H.cell(r.worst.map(function (k) { return '<button type="button" class="linkish" data-key="' + esc(k) + '"' + U.action(selectSequence) + '>' + seq(k) + '</button>'; }).join(' '))]);
      })) + '</section>';
  }
  function markSel() {
    app.$view.querySelectorAll('tr[data-key], .focuslist [data-key]').forEach(function (r) { r.classList.toggle('selected', r.dataset.key === seqSel); });
    app.$view.querySelectorAll('tr[data-word], .focuslist [data-word]').forEach(function (r) { r.classList.toggle('selected', r.dataset.word === wordSel); });
  }
  // Movement type of the last two or three key presses of a sequence, on the
  // declared layout. Across spaces only when the layout declares a space key.
  function movement(k) {
    var layout = app.layout;
    if (!layout) return '';
    var typed = layout.keys[' '] ? k : k.replace(/^.*\s/, '');
    var presses = FT.layout.presses(layout, typed);
    if (!presses || presses.length < 2 && !(presses.length === 1 && Array.from(presses[0]).length > 1)) return '';
    var found = FT.layout.classify(layout, presses.slice(-3).join('')) || FT.layout.classify(layout, presses.slice(-2).join(''));
    return found ? found.type + (found.tags.length ? ' (' + found.tags.join(', ') + ')' : '') : '';
  }
  // focus: move focus to the panel (when the user opened it, not on re-render)
  function showWhy(k, focus) {
    var why = app.trainer.explain(k), el = document.getElementById('why');
    if (!why || !el) return;
    var lines = [];
    var parent = why.parent ? seq(why.parent) : 'all your typing';
    lines.push(['Errors', pct(why.errorRate) + ' of first attempts, against ' + pct(why.parentErrorRate) + ' for ' + parent + ' elsewhere. ' +
      'Probability that it is genuinely worse: ' + pct(why.pWorse, 0) + '.']);
    lines.push(['Timing', why.lateKey
      ? 'Not judged: your keyboard sends ' + seq(k) + ' late (a tap-hold key), so its time against all your typing is shifted by the keyboard, not by you.'
      : 'Typed in ×' + fix(why.latency.relative, 2) + ' the time of ' + parent + ' elsewhere (' + fix(why.latency.n) + ' timed keystrokes). ' +
        'Probability that it is genuinely slower: ' + pct(why.latency.pSlower, 0) + '.']);
    lines.push(['Evidence', why.state === 'insufficient' ? evidenceShort(why)
      : fix(why.n) + ' recency-weighted observations across ' + why.sessions + ' session' + (why.sessions === 1 ? '' : 's') + '.']);
    var confirmation = FT.fmt.confirmation(why, parent);
    if (confirmation) lines.push(['Confirmation', confirmation]);
    lines.push(['Judgement', FT.fmt.statePill(why.state) + judgementReason(why, parent)]);
    if (why.stage) lines.push(trainingLine(why.stage, why.stage.joins ? ' until ' + esc(joinDate(why.stage.joins)) + ', then trained. If you practise it yourself before then, it stays in the comparison under Progress: Is training helping?, counted as practised by you.' : ''));
    if (app.layout) { var movementType = movement(k); if (movementType) lines.push(['Movement', esc(movementType)]); }
    lines.push(['Seen in', esc(why.examples.join(', '))]);
    paintWhy(el, seq(k), why, lines, practiseButton(k), focus);
  }
  // The why panel: its heading (named: the item, as markup), its state and
  // stage, the lines, and what follows them; focus: move focus to it.
  function paintWhy(el, named, why, lines, footer, focus) {
    el.className = 'panel stack';
    U.fill(el, '<h2>' + named + ': ' + esc(FT.fmt.stateLabel(why.state)) + (why.stage ? ', ' + esc(FT.fmt.stageLabel(why.stage.name)) : '') + '</h2><dl class="why">' +
      lines.map(function (l) { return '<dt>' + l[0] + '</dt><dd>' + l[1] + '</dd>'; }).join('') + '</dl>' + footer);
    var heading = el.querySelector('h2');
    heading.setAttribute('tabindex', '-1');
    if (focus) heading.focus();
  }
  // A stage's line in the why panel: the stage, when it is next checked,
  // and whether it came back after a failed check; more: what the stage
  // calls for besides (markup).
  function trainingLine(stage, more) {
    var nextCheck = FT.fmt.nextCheck(stage, U.today());
    return ['Training', FT.fmt.stagePill(stage.name) + (more || '') + (nextCheck ? ', ' + nextCheck : '') + (stage.regressed ? ', returned after a failed check' : '')];
  }

  // Why a word is judged as it is (FT.words.explain): against what its
  // letters predict, as the other words bear it out.
  function showWordWhy(k, focus) {
    var why = app.trainer.explainWord(k), el = document.getElementById('why');
    if (!why || !el) return;
    var against = 'its letters predict', minN = app.trainer.model.config.minN;
    var lines = [
      ['Errors', 'An error on the first try in ' + fix(why.typed.errors) + ' of the ' + why.typed.n + ' times you typed it, about ' + fix(why.typed.expected, 1) +
        ' expected from its letters, as your other words bear them out. Probability that it is genuinely worse: ' + pct(why.pWorse, 0) + '.'],
      ['Timing', 'Typed in ×' + fix(why.latency.relative, 2) + ' the time its letters predict, against your other words (' + fix(why.latency.n) + ' recency-weighted timed occurrences). ' +
        'Probability that it is genuinely slower: ' + pct(why.latency.pSlower, 0) + '.'],
      ['Evidence', why.state === 'insufficient'
        ? fix(Math.floor(why.n * 10) / 10, 1) + ' of the ' + minN + ' recency-weighted occurrences needed (' + typedTimes(why.typed.n) + '; older typing counts less).'
        : fix(why.n) + ' recency-weighted occurrences (' + typedTimes(why.typed.n) + ').'],
    ];
    var confirmation = FT.fmt.confirmation(why, against);
    if (confirmation) lines.push(['Confirmation', confirmation]);
    lines.push(['Judgement', FT.fmt.statePill(why.state) + (why.state === 'insufficient' ? ': not enough evidence yet to judge it.' : '')]);
    if (why.stage) lines.push(trainingLine(why.stage, why.waitsFor.length ? ', ' + FT.fmt.wordWaits(why.waitsFor) : ''));
    paintWhy(el, seq(k) + ' ' + FT.fmt.wordMarker(), why, lines, practiseRow(k, { pinnedWord: k }), focus);
  }

  // The evidence of a sequence with too little, against the bar to judge it.
  // Rounded down, so a count short of the bar never reads as reaching it.
  function evidenceShort(why) {
    return fix(Math.floor(why.n * 10) / 10, 1) + ' of the ' + app.trainer.model.config.minN + ' recency-weighted observations needed (' +
      typedTimes(occurrences(why.key)) + '; older typing counts less).';
  }
  // Why a sequence is judged as it is, where its state alone does not say (parent: its shorter sequence, as shown).
  function judgementReason(why, parent) {
    if (why.state === 'insufficient') return ': not enough evidence yet to judge it.';
    if (why.redundant) return ': every occurrence also belongs to ' + parent + ', so it is judged there.';
    return why.explainedBy ? ': the difficulty is explained by ' + why.explainedBy.map(seq).join(', ') + '.' : '';
  }

  // Practice of a sequence needs words that contain it.
  function practiseButton(k) {
    if (!app.trainer.corpus.hasCarriers(k)) {
      U.dropShortcut('p');   // a sequence opened before may have left it
      return '<p class="muted">No word in the word list contains it, so it cannot be practised.</p>';
    }
    return practiseRow(k, { pinned: [k] });
  }
  // The button (p) that practises k for 3 minutes; pinned: what the exercise is built around.
  function practiseRow(k, pinned) {
    var practise = function () { U.startExercise('targeted', Object.assign({ minutes: 3 }, pinned)); };
    return '<div class="row">' + U.keyButton({ label: 'Practise ' + seq(k) + ' for 3 minutes', key: 'p', id: 'practise', kind: 'primary', onClick: practise }) + '</div>';
  }

  // The local date of a day number (FT.days.number) from now.
  function joinDate(day) { var now = Date.now(); return new Date(FT.days.add(now, day - FT.days.number(now))).toLocaleDateString(); }

  // ---------- errors ----------
  function viewErrors() { U.screen('insights/errors', { render: renderErrors }); }
  function renderErrors() {
    var rows = app.trainer.substitutions().filter(function (r) { return r.count >= 2; }).slice(0, 40);
    var html = '<section class="stack">' + U.sectionHead('insights') + '<h2>Recurring substitutions</h2>' +
      '<p class="muted">Which key comes out when another was intended. Rates are per press of the intended key (a multi-letter key is a key of its own) and include errors you corrected. ' +
      'Chance for two keys is how often the first would come out as the second if its slips went to each key in that key\u2019s share of all your slips. ' +
      'The list is ordered by a rate shrunk toward chance, so a one-off does not top it. Confirmed: more often than chance for these two keys, credibly and by ' +
      pct(FT.subs.MIN_EXCESS) + ' of presses and ' + FT.subs.MIN_RATIO + '\u00d7 or more, with ' + FT.subs.MIN_SLIPS + ' slips or more in ' + FT.subs.MIN_SESSIONS + ' sessions or more (speed bursts and contrast words not counted).</p></section>';
    var layout = app.layout;
    if (layout) html += '<section class="stack"><h3>Errors by key</h3><p class="muted">All your exercises, on your layout.</p><div class="heatmap" id="hmall"></div></section>';
    if (layout) {
      // Kinds of slips across all substitutions on the declared layout.
      var kinds = {}, total = 0;
      app.trainer.substitutions({ minOpp: 1 }).forEach(function (r) {
        var rel = FT.layout.relation(layout, r.expected, r.actual);
        if (!rel) return;
        var k = kinds[rel.kind] || (kinds[rel.kind] = { n: 0 });
        k.n += r.count; total += r.count;
      });
      var KIND = FT.layout.KINDS;
      var list = Object.keys(kinds).sort(function (a, b) { return kinds[b].n - kinds[a].n; });
      if (total >= 3) {
        html += '<section class="stack"><h3>Kinds of slips</h3><p class="muted">How the typed key relates to the intended one on your layout, across ' + fix(total) + ' substitutions (letters typed early left out). ' +
          'In studies of skilled typists, neighbouring keys and mirror keys are the most common slips (Grudin 1983).</p><ul class="list">' +
          list.map(function (k) { return '<li><b class="num">' + pct(kinds[k].n / total, 0) + '</b> ' + esc(KIND[k]) + '</li>'; }).join('') + '</ul></section>';
      }
    }
    if (!rows.length) html += '<p class="panel">No recurring substitutions yet.</p>';
    else {
      html += H.table(['Intended', 'Typed'].concat(layout ? ['Kind'] : [], ['Rate per press', 'Times', 'Recent examples']), rows.map(function (r, i) {
        var rel = layout && FT.layout.relation(layout, r.expected, r.actual);
        return H.row([H.cell('<button type="button" class="rowbtn" data-row>' + seq(r.expected) + '</button>'),
          H.cell(seq(r.actual) + (r.confirmed ? ' <span class="pill confirmed" title="More often than chance for these two keys, seen in ' + r.evidence.sessions + ' sessions">confirmed</span>' : ''))].concat(
          layout ? [H.cell(esc(rel ? rel.label : ''))] : [], slipRate(r), [H.cell(esc(recentContexts(r)), 'ex')]), ' class="clickable" data-i="' + i + '"' + U.action(function () { showExamples(r); }));
      }), { id: 'slips' }) + '<section id="subex"></section>';
    }
    var early = app.trainer.prematureSlips().filter(function (r) { return r.count >= 2; }).slice(0, 20);
    if (early.length) {
      html += H.disclosure('Letters typed early <span class="muted">· ' + early.length + ' pairs</span>', '<p class="muted">A letter that comes later in the word, typed too soon: a slip in the order of the letters rather than of the fingers, so it is kept out of the list above.</p>' +
        H.table(['Intended', 'Typed', 'Rate per press', 'Times', 'Recent examples'], early.map(function (r) {
          return H.row([H.cell(seq(r.expected)), H.cell(seq(r.actual))].concat(slipRate(r), [H.cell(esc(recentContexts(r)), 'ex')]));
        })), { id: 'premature', className: 'stack' });
    }
    var apart = app.trainer.slipsApart().filter(function (r) { return r.count >= 2; }).slice(0, 20);
    if (apart.length) {
      html += H.disclosure('Capitals, punctuation and spaces <span class="muted">\u00b7 ' + apart.length + ' pairs</span>', '<p class="muted">A letter in the wrong case, a slip on punctuation or another symbol, and a space or line break typed for something else, or something else for it. They are kept out of the list above and are never confirmed.</p>' +
        H.table(['Kind', 'Intended', 'Typed', 'Rate per press', 'Times', 'Recent examples'], apart.map(function (r) {
          return H.row([H.cell(APART_KIND[r.kind]), H.cell(seq(r.expected)), H.cell(seq(r.actual))].concat(slipRate(r), [H.cell(esc(recentContexts(r)), 'ex')]));
        })), { id: 'apart', className: 'stack' });
    }
    var swaps = app.trainer.swaps({ minOpp: 10 }).filter(function (r) { return r.count >= 2; }).slice(0, 20);
    if (swaps.length) {
      html += '<section class="stack" id="swaps"><h3>Swapped letters</h3><p class="muted">Two neighbouring letters typed in the wrong order (a transposition, one of the error classes of Salthouse 1986), or two letters swapped around the letter between them (vil for liv). Each swap counts as one error. Rates are per occurrence of the intended letters.</p>' +
        H.table(['Intended', 'Typed', 'Rate', 'Times', 'Opportunities', 'Recent examples'], swaps.map(function (r) {
          return H.row([H.cell(seq(r.expected)), H.cell(seq(r.actual)), H.cell(pct(r.observedRate, 2), 'num'), H.cell(fix(r.count), 'num'),
            H.cell(r.opportunities, 'num'), H.cell(esc(recentContexts(r)), 'ex')]);
        })) + '</section>';
    }
    U.paint(html);
    if (layout) FT.chart.heatmap(document.getElementById('hmall'), FT.layout.grid(layout), FT.progress.sumKeys(app.trainer.history()));
  }
  var APART_KIND = { case: 'capital', symbol: 'punctuation or symbol', separator: 'space or line break' };
  // A slip pair's rate per press, the raw counts in its tooltip and beside it.
  function slipRate(r) {
    var times = slipCount(r.count) + ' of ' + r.opportunities;
    return ['<td class="num" title="' + esc(times + ' presses of ' + r.expected) + '">' + pct(r.observedRate, 2) + '</td>', H.cell(times, 'num muted')];
  }
  function slipCount(n) { return fix(n, n % 1 ? 1 : 0); }
  // The examples of one substitution, under the table.
  function showExamples(r) {
    var el = document.getElementById('subex');
    el.className = 'panel stack';
    U.fill(el, '<h2>' + seq(r.expected) + ' typed as ' + seq(r.actual) + '</h2>' +
      H.table(['Word', 'Where', 'Corrected', 'Exercise'], r.examples.map(function (e) {
        return H.row([H.cell(esc(e.word)), H.cell(seq(e.context)), H.cell(e.corrected ? 'yes' : 'no'), H.cell(esc(e.exercise || ''))]);
      })));
    var heading = el.querySelector('h2');
    heading.setAttribute('tabindex', '-1');
    heading.focus();
  }

  function recentContexts(r) { return r.examples.slice(0, 3).map(function (e) { return e.context; }).join(', '); }

  // ---------- history ----------
  // Progress over time: one small chart per measure, each on its own axis,
  // comparing only comparable sessions (FT.progress.series).
  var EFFORTLESS = FT.fluency.EFFORTLESS_MAX > 1 ? '1–' + FT.fluency.EFFORTLESS_MAX : '1';
  var PAUSES = 'pauses over ' + FT.timing.PAUSE_MS / 1000 + ' s';
  var EFFORTLESS_NEEDS = FT.fluency.MIN_SCALE_EXERCISES + ' relaxed exercises of ' + FT.history.MIN_WORDS + '+ words rated ' + EFFORTLESS;
  // One chart: its title and one sentence, the chart, then its data and its
  // method (about, and any further section) one step away.
  function chartCard(c, i) {
    var about = (c.about ? '<p class="muted">' + esc(c.about) + '</p>' : '') + (c.after || '');
    return '<section class="progress-chart stack"><h3>' + esc(c.title) + '</h3><p class="muted small lead">' + esc(c.lead) + '</p>' +
      '<div class="chart" id="pc' + i + '"></div><div class="row under">' +
      H.tableView(H.table(c.cols, c.rows.slice().reverse().map(function (p) { return H.row(c.cells(p).map(function (v) { return H.cell(v, 'num'); })); }))) +
      (about ? H.disclosure('About this measure', about, { className: 'about' }) : '') + '</div></section>';
  }
  function progressCharts(history) {
    var series = FT.progress.series(history), date = function (t) { return new Date(t).toLocaleDateString(); };
    // The headline measures first; the others fold under More measures.
    // lead: one sentence under the title; about: the method, one step away.
    var charts = [
      { title: 'Relaxed speed', headline: true, lead: 'Median WPM per day of relaxed practice.',
        about: 'Fill shows rated effort: hollow = not rated, light = little effort, solid = maximum.',
        label: 'Relaxed WPM', color: '--series-1', min: 1, rows: series.relaxed,
        point: function (p) { return { t: p.startedAt, y: p.wpm, fill: p.effort == null ? null : (p.effort - 1) / 4,
          tip: '<b>' + fix(p.wpm) + ' WPM</b> · ' + esc(date(p.startedAt)) + '<br>' + p.exercises + ' session' + (p.exercises > 1 ? 's' : '') + ', effort ' + (p.effort == null ? 'not rated' : fix(p.effort, 1) + ' (' + EFFORT[Math.round(p.effort) - 1][1].toLowerCase() + ')') }; },
        cols: ['Day', 'WPM', 'Accuracy', 'Effort'], cells: function (p) { return [esc(date(p.startedAt)), fix(p.wpm), pct(p.firstAttemptAccuracy), p.effort == null ? '–' : fix(p.effort, 1)]; } },
      { title: 'Accuracy', headline: true, lead: 'Accuracy (first try) per day of relaxed practice: corrected errors count too.',
        label: 'Relaxed accuracy (first try)', color: '--series-1', min: 1, yMax: 1, rows: series.relaxed, fmt: function (v) { return pct(v, 1); },
        point: function (p) { return { t: p.startedAt, y: p.firstAttemptAccuracy, tip: '<b>' + pct(p.firstAttemptAccuracy) + '</b> · ' + esc(date(p.startedAt)) }; },
        cols: ['Day', 'Accuracy'], cells: function (p) { return [esc(date(p.startedAt)), pct(p.firstAttemptAccuracy)]; } },
      { title: 'Benchmark', headline: true, lead: 'Median of each complete set of 3 one-minute trials; the line shows the range of the trials.',
        label: 'Benchmark WPM', color: '--series-2', min: 1, rows: series.benchmark,
        point: function (p) { return { t: p.startedAt, y: p.wpm, lo: p.min, hi: p.max, tip: '<b>' + fix(p.wpm) + ' WPM</b> · ' + esc(date(p.startedAt)) + '<br>trials ' + fix(p.min) + '–' + fix(p.max) + ', accuracy ' + pct(p.firstAttemptAccuracy) }; },
        cols: ['Day', 'Median WPM', 'Range', 'Accuracy'], cells: function (p) { return [esc(date(p.startedAt)), fix(p.wpm), fix(p.min) + '–' + fix(p.max), pct(p.firstAttemptAccuracy)]; } },
      { title: 'Fluency (experimental)', brief: 'fluency',
        lead: 'An experimental prediction, not a measurement: the relaxed speed your current sequence statistics predict on a fixed text of ' + FT.fluency.REFERENCE_WORDS.toLocaleString('en') + ' common words.',
        about: 'Our own method (design choice), not a validated one: each keystroke takes the time your statistics give it after the letters before it, as in keystroke-level models (Card, Moran & Newell 1980) with context-dependent timing (Gentner 1983; Salthouse 1986), and each error costs what your corrections cost in your recent relaxed practice (measured below). ' +
          'Errors cost time around the mistake, not just a keystroke (Salthouse 1986; post-error slowing, Kalfaoğlu & Stafford 2014), and faster typists mainly make fewer errors (Dhakal et al. 2018). ' +
          'Solid: predicted speed, at the pace of your recent relaxed practice. Dashed: effortless speed, where the error rates still come from all your practice; only its speed scale and correction cost come from the exercises you rated effort ' + EFFORTLESS + '. ' +
          'Both add your share of ' + PAUSES + ', since measured speed includes them. ' +
          'Shown once ' + pct(FT.progress.FLUENCY_MIN_COVERAGE, 0) + ' of the text is timed from sequences of two letters or more (coverage). Trust it only as far as the benchmark check below shows.',
        label: 'Predicted WPM', color: '--series-1', min: 1, rows: series.fluency,
        point: function (p) { return { t: p.startedAt, y: p.wpm, tip: '<b>' + fix(p.wpm) + ' WPM predicted</b> · ' + esc(date(p.startedAt)) + '<br>effortless ' + (p.effortlessWpm == null ? 'not yet (needs ' + EFFORTLESS_NEEDS + ')' : fix(p.effortlessWpm) + ' WPM') + ', coverage ' + pct(p.coverage, 0) +
          (p.keysChanged ? '<br>multi-letter keys changed' : '') }; },
        second: { color: '--series-2', points: series.fluency.filter(function (p) { return p.effortlessWpm != null; }).map(function (p) { return { t: p.startedAt, y: p.effortlessWpm }; }) },
        cols: ['Day', 'Predicted WPM', 'Effortless WPM', 'Coverage'], cells: function (p) { return [esc(date(p.startedAt)), fix(p.wpm), fix(p.effortlessWpm), pct(p.coverage, 0)]; },
        after: timeBreakdownLine(FT.fluency.breakdown(history)) + fluencyCheckSection(FT.progress.fluencyCheck(history), date) },
      { title: 'Common-pair timing', brief: 'common-pair timing',
        lead: 'Median time between the letters of the ' + FT.timing.COMMON_PAIRS.length + ' most common pairs inside words, in relaxed practice and only in the words not chosen to practise something, weighted by how many such pairs each exercise had.',
        about: 'Lower is faster. Pairs typed with a multi-letter key (such as th) are not timed. Log scale.',
        label: 'Common-pair timing in ms', color: '--series-1', min: 1, rows: series.commonPairMs, log: true, fmt: function (v) { return Math.round(v) + ''; },
        point: function (p) { return { t: p.startedAt, y: p.commonPairMs, tip: '<b>' + fix(p.commonPairMs) + ' ms</b> · ' + esc(date(p.startedAt)) }; },
        cols: ['Day', 'ms'], cells: function (p) { return [esc(date(p.startedAt)), fix(p.commonPairMs)]; } },
      { title: 'Effort signals (experimental)', brief: 'effort signals',
        lead: 'Measured signals that tend to fall as typing becomes automatic: the extra time before the first letter of each word (charted, research: Crump et al. 2019) and how uneven your keystroke timing is (rhythm, in the table and tooltip; Kalfaoglu & Stafford 2014).',
        about: 'They are proxies, not a validated measure of effort: compare them with your own ratings.',
        label: 'Extra time at word starts in ms', color: '--series-2', min: 1, rows: series.relaxed.filter(function (p) { return p.wordStartMs != null; }), fmt: function (v) { return Math.round(v) + ''; },
        point: function (p) { return { t: p.startedAt, y: p.wordStartMs, tip: '<b>+' + fix(p.wordStartMs) + ' ms</b> at word starts · ' + esc(date(p.startedAt)) + '<br>rhythm variation ' + fix(p.rhythmCv, 2) + ', rated effort ' + (p.effort == null ? 'not rated' : fix(p.effort, 1)) }; },
        cols: ['Day', 'Word starts (ms)', 'Rhythm', 'Rated effort'], cells: function (p) { return [esc(date(p.startedAt)), fix(p.wordStartMs), fix(p.rhythmCv, 2), p.effort == null ? '–' : fix(p.effort, 1)]; } },
    ];
    // charts without enough data are named once instead of shown empty
    var waiting = charts.filter(function (c) { return c.rows.length < c.min; }).map(function (c) { return c.title; });
    var shown = charts.map(function (c, i) { return c.rows.length < c.min ? null : { chart: c, html: chartCard(c, i) }; }).filter(Boolean);
    var headline = shown.filter(function (s) { return s.chart.headline; }), others = shown.filter(function (s) { return !s.chart.headline; });
    var cards = function (list) { return list.map(function (s) { return s.html; }).join(''); };
    var html = '<section class="stack">' +
      (waiting.length ? '<p class="muted">Not enough data yet for: ' + esc(waiting.join(', ')) + '.</p>' : '') +
      '<div class="progress-grid headline">' + cards(headline) + '</div>' +
      (others.length ? H.disclosure('More measures <span class="muted">· ' + esc(others.map(function (s) { return s.chart.brief; }).join(', ')) + '</span>',
        '<div class="progress-grid">' + cards(others) + '</div>', { id: 'moremeasures', className: 'stack' }) : '') + '</section>';
    return { html: html, draw: function () {
      charts.forEach(function (c, i) {
        var el = document.getElementById('pc' + i);
        if (el) FT.chart.progress(el, { points: c.rows.map(c.point), second: c.second, log: c.log, yMax: c.yMax, color: c.color, fmt: c.fmt, label: c.label });
      });
    } };
  }

  // Where recent relaxed typing time goes, measured (FT.fluency.breakdown).
  function timeBreakdownLine(b) {
    if (!b) return '';
    return '<p id="timebreakdown">Flow speed ' + fix(b.flowWpm) + ' WPM: your speed if corrections took no extra time, without ' + PAUSES + ' · ' +
      PAUSES + ' and corrections take ' + pct(b.pauseShare + b.correctionShare, 0) + ' of your typing time' +
      (b.errorCostMs == null ? '' : ' (about ' + fix(b.errorCostMs / 1000, 1) + ' s per error)') +
      '<span class="muted"> · measured over your last ' + b.exercises + ' relaxed exercise' + (b.exercises > 1 ? 's' : '') + ', not predicted.</span></p>';
  }

  // The fluency index against each benchmark set (FT.progress.fluencyCheck):
  // the prediction made before the set, the measured median, and the typical error.
  function fluencyCheckSection(check, date) {
    var signed = function (x) { return (x >= 0 ? '+' : '−') + fix(Math.abs(x), 1); };
    var typical = function (name, e) {
      return e ? name + ' was off by ' + fix(e.meanAbsoluteError, 1) + ' WPM on average over ' + e.sets + ' benchmark' + (e.sets > 1 ? 's' : '') +
        ', ' + (e.meanError >= 0 ? 'over' : 'under') + '-predicting by ' + fix(Math.abs(e.meanError), 1) + ' WPM on the whole.' : '';
    };
    if (!check.rows.length) {
      return '<p class="muted" id="fluencycheck">Benchmark check: none yet. After your next benchmark, the prediction made before it is compared with what you measured.</p>';
    }
    return '<section class="stack" id="fluencycheck"><h4>Benchmark check: predicted vs measured</h4>' +
      '<p class="muted">' + esc([typical('Predicted speed', check.fluency), typical('Effortless speed', check.effortless)].filter(Boolean).join(' ')) + '</p>' +
      H.table(['Benchmark', 'Measured', 'Predicted', 'Error', 'Effortless', 'Error'], check.rows.slice().reverse().map(function (r) {
        return H.row([H.cell(esc(date(r.startedAt)), 'num'), H.cell(fix(r.measured), 'num'), H.cell(fix(r.fluencyWpm), 'num'), H.cell(signed(r.fluencyWpm - r.measured), 'num'),
          H.cell(fix(r.effortlessWpm), 'num'), H.cell(r.effortlessWpm == null ? '–' : signed(r.effortlessWpm - r.measured), 'num')]);
      }), { className: 'compact' }) + '</section>';
  }

  // The exercise log: the latest LOG_RECENT in the main columns, or every
  // exercise in every column (a). Design choice: 8, about a week of practice.
  var LOG_RECENT = 8;
  var LOG_COLUMNS = [
    ['When', function (e) { return H.cell('<button type="button" class="rowbtn" data-row data-past="' + esc(e.id) + '">' + esc(FT.fmt.dateTime(e.startedAt)) + '</button>', 'num nowrap'); }],
    ['Exercise', function (e) { return H.cell(esc(FT.exercises.name(e.type))); }],
    ['Min', function (e) { return H.cell(fix(e.durationMs / 60000, 1), 'num'); }],
    ['WPM', function (e) { return H.cell(fix(e.wpm), 'num'); }],
    ['Accuracy', function (e) { return H.cell(pct(e.firstAttemptAccuracy), 'num'); }],
    ['Effort', function (e) { return H.cell(e.effort || '–', 'num'); }],
    ['Random words', function (e) { return H.cell(pct(e.randomFirstAttemptAccuracy), 'num'); }, 'all'],
    ['Hesitation', function (e) { return H.cell(pct(e.hesitationRate), 'num'); }, 'all'],
    ['Rhythm', function (e) { return H.cell(fix(e.rhythmCv, 2), 'num'); }, 'all'],
    ['Vocabulary', function (e) { return H.cell(Math.round(e.frontier), 'num'); }, 'all'],
  ];
  var logAll = false;
  function viewHistory() {
    logAll = false;
    showProgress();
  }
  // Progress with the log as it was left: the way back from a past exercise.
  function showProgress() { U.screen('insights/progress', { render: renderHistory }); }
  function toggleLog() {
    logAll = !logAll;
    U.redraw();
    document.getElementById('logall').focus();
  }
  function logSection(newestFirst) {
    var columns = LOG_COLUMNS.filter(function (c) { return logAll || !c[2]; });
    var entries = logAll ? newestFirst : newestFirst.slice(0, LOG_RECENT);
    var html = '<section class="stack"><h2>' + (logAll ? 'All exercises' : 'Recent exercises') + '</h2><p class="muted">Newest first; open a row for its summary.' +
      (logAll ? ' “Random words” is the unbiased sample that targeted practice never influences.' : '') + ' ' +
      U.legendKey({ id: 'logall', key: 'a', onClick: toggleLog, label: logAll ? 'Recent only' : 'All ' + newestFirst.length + ' exercises, all columns',
        help: logAll ? 'Recent exercises only' : 'All exercises and columns' }) + '</p></section>';
    if (!newestFirst.length) return html + '<p class="panel">No exercises yet.</p>';
    return html + H.table(columns.map(function (c) { return c[0]; }), entries.map(function (entry) {
      return H.row(columns.map(function (c) { return c[1](entry); }), ' class="clickable"' + U.action(function () { return openPast(entry.id); }));   // the date button inside handles the keyboard
    }), { id: 'alltable' });
  }
  function renderHistory() {
    var history = app.trainer.history(), pc = progressCharts(history);
    U.paint('<section class="stack">' + U.sectionHead('insights') + '</section>' + improvingSection(FT.progress.improving(history, Date.now())) + pc.html +
      conditionsSection(app.trainer.conditions()) + '<section class="stack">' + effectSection(app.trainer.effect()) + '</section>' + logSection(history.slice().reverse()));
    pc.draw();
  }
  // Am I improving? One sentence over the measures (FT.progress.improving),
  // a line per measure, and the way to the causal comparison (Is training helping?).
  function improvingSection(report) {
    var nudge = FT.fmt.benchmarkNudge(report.headline);
    var toEffect = '<button type="button" class="linkish textlink" id="toeffect"' + U.action(openEffect) + '>Is training helping?</button>';
    return '<section class="panel stack" id="improving"><h2>Am I improving?</h2><p class="answer">' + esc(FT.fmt.improvingHeadline(report.headline)) + '</p>' +
      '<ul class="trendlines muted small">' + report.measures.map(function (m) { return '<li>' + esc(FT.fmt.improvingLine(m)) + '</li>'; }).join('') + '</ul>' +
      (nudge ? '<p class="small" id="benchmarknudge">' + esc(nudge) + '</p>' : '') +
      '<p class="muted small">' + FT.fmt.trendsNotCauses(toEffect) + '</p>' +
      H.disclosure('About this measure', improvingMethod(), { id: 'improvingabout', className: 'about' }) + '</section>';
  }
  function openEffect() {
    var fold = document.getElementById('effect'), summary = fold.querySelector('summary');
    fold.open = true;
    summary.focus();
    summary.scrollIntoView({ block: 'nearest' });
  }
  function improvingMethod() {
    var P = FT.progress, weeks = function (days) { return days / 7 + ' weeks'; };
    return '<p class="muted">Each measure is taken once a day over the last ' + weeks(P.WINDOW_DAYS) + ' up to today (the weekly benchmark over the last ' + weeks(P.BENCHMARK_WINDOW_DAYS) + '): ' +
      'common-pair time (as charted under More measures), the mean rated effort and the median speed of the same rated relaxed practice (not while you fix the vocabulary by hand), ' +
      'and the median of the day’s complete benchmark sets.</p>' +
      '<p class="muted">Relaxed speed and effort depend on the words you are given, and a growing vocabulary brings in less common words. ' +
      'Common-pair time is timed on the most common letter pairs only, in the words not chosen to practise something (the random sample and frontier words); the benchmark always uses the same kind of common words. ' +
      'Both depend on the vocabulary less, though frontier words, and so the words around the pairs, still change with it. ' +
      'The vocabulary in use is the trainer’s own setting, a staircase that steps up or down with your accuracy, so it is described by its steps, not tested.</p>' +
      '<p class="muted">The verdict comes from the Mann–Kendall trend test (Mann 1945; Kendall 1975), which ranks the days and so copes with ratings that often tie: ' +
      'exact over every ordering of the days up to ' + FT.stats.EXACT_ORDERINGS_UP_TO + ' days (a permutation test, Pitman 1937), the normal approximation corrected for ties beyond. ' +
      'The change per week is the Theil–Sen slope (Theil 1950; Sen 1968), the median of the slopes between every two days, so one unusual day cannot tilt it much. ' +
      'Consecutive days are not independent (a good or a tiring spell carries over), so a verdict may be surer than it should be.</p>' +
      '<p class="muted">Several measures are tested at once, so the headline says yes only for what still holds after Holm’s correction (Holm 1979); what one measure shows on its own is only a perhaps. ' +
      'Speed is about the same only when Sen’s ' + pct(P.SAME_SPEED_CONFIDENCE, 0) + ' interval for its change lies within ' + P.SAME_SPEED_WPM + ' WPM a week either way (two one-sided tests, Schuirmann 1987).</p>' +
      '<p class="muted">Our own choices (design choices): a verdict needs ' + P.TREND_MIN_DAYS + ' days in its window, and ' + pct(P.TAIL, 1) + ' or less in its direction; ' +
      'the windows of ' + weeks(P.WINDOW_DAYS) + ' and ' + weeks(P.BENCHMARK_WINDOW_DAYS) + '; the margin of ' + P.SAME_SPEED_WPM + ' WPM a week. ' +
      'These are trends, not causes: anything else that changed over the same days moves them too.</p>';
  }
  // How relaxed practice differs with and without each condition (measurement only).
  function conditionsSection(rows) {
    var signed = function (x, digits, unit) { return (x >= 0 ? '+' : '−') + fix(Math.abs(x), digits) + unit; };
    var interval = function (d, scale, digits, unit) { return signed(d.difference * scale, digits, unit) + ' <span class="muted">(' + signed(d.low * scale, digits, '') + ' to ' + signed(d.high * scale, digits, unit) + ')</span>'; };
    return '<section class="stack"><h2>Conditions</h2><p class="muted small">Relaxed practice with each tag of yours, or at each time of day, against the rest.</p>' +
      (rows.length ? H.table(['Condition', 'Exercises with / without', 'WPM', 'Accuracy (first try)'], rows.map(function (r) {
        return H.row([H.cell(r.automatic ? esc(r.tag) + ' <span class="muted">(time of day)</span>' : '#' + esc(r.tag)), H.cell(r.with.n + ' / ' + r.without.n, 'num'),
          H.cell(interval(r.wpm, 1, 1, ''), 'num'), H.cell(interval(r.accuracy, 100, 1, ' pts'), 'num')]);
      }))
        : '<p class="panel">Not enough data yet: a condition is compared once ' + FT.conditions.MIN_EACH + ' relaxed exercises have it and ' + FT.conditions.MIN_EACH + ' do not. Add tags at the end of a sitting.</p>') +
      H.disclosure('About this comparison', '<p class="muted">The difference, and the range it lies in with ' + pct(FT.conditions.CONFIDENCE, 0) + ' confidence (bootstrap; Efron &amp; Tibshirani 1993). ' +
        'Tags that always come together, or that changed along with your progress, cannot be told apart.</p>', { id: 'conditionsabout', className: 'about' }) + '</section>';
  }
  // Is training helping? Trained items against items waiting their turn
  // (FT.effect), folded: preliminary, and measurement only. Only the kinds
  // of item the waiting list enrols are shown.
  var EFFECT_MEASURES = { errors: 'Sequences: errors (first try)', time: 'Sequences: time', slips: 'Slip pairs: slips per press' };
  function effectSection(report) {
    var items = report.items, total = items.trained + items.waiting;
    var measures = report.measures.filter(function (m) { return FT.effect.drawsFor(m.kind, FT.effect.WAITING_LIST); });
    var body = '<p class="muted small">Sequences and slip pairs in training against those drawn at random to wait their turn: sequences with more errors and those that are slower (the focus list trains both), and slip pairs (trained with contrast words in targeted practice), ' +
      'each over the ' + FT.effect.WAITING_DAYS + ' days after it was confirmed, in the words not chosen to practise it. Errors are compared on the sequences confirmed for errors, time on those confirmed as slower, slips per press of the intended key on the slip pairs. ' +
      'Below zero: fewer errors, less time or fewer slips than before.</p>' +
      (total ? '<p class="small">' + total + ' items: ' + items.trained + ' trained, ' + items.waiting + ' drawn to wait' + (items.waitingNow ? ' (' + items.waitingNow + ' waiting now)' : '') + '.</p>' +
        H.table(['Measure', 'Trained / waiting', 'Change in training', 'Change while waiting', 'Difference', 'Practice per item'], measures.map(effectRow), { className: 'compact' })
        : '<p class="muted">Not enough data yet: nothing has been confirmed to compare.</p>') +
      H.disclosure('How this is measured', effectMethod(), { id: 'effectabout', className: 'about' });
    return H.disclosure('Is training helping? <span class="muted">· preliminary · ' + total + ' item' + (total === 1 ? '' : 's') + '</span>', body, { id: 'effect', className: 'stack' });
  }
  // One measure: the items over on each side (and the waiting ones you
  // practised), then their changes, the difference with its interval and
  // each side's practice, or that there is not enough data yet.
  function effectRow(m) {
    var change = function (x) { return esc(FT.fmt.effectChange(m.measure, x)); };
    var practised = m.waiting.practised ? ' <span class="muted">(' + m.waiting.practised + ' practised by you)</span>' : '';
    var cells = [H.cell(esc(EFFECT_MEASURES[m.measure])), H.cell(m.trained.n + ' / ' + m.waiting.n + practised, 'num')];
    if (!m.enough) return H.row(cells.concat('<td class="muted" colspan="4">not enough data yet (' + FT.effect.MIN_EACH + ' each needed)</td>'));
    var d = m.difference, interval = ' <span class="muted">(' + change(d.low).replace(/ pts$/, '') + ' to ' + change(d.high) + ')</span>';
    return H.row(cells.concat([H.cell(change(m.trained.change), 'num'), H.cell(change(m.waiting.change), 'num'), H.cell(change(d.difference) + interval, 'num'),
      H.cell(practice(m.trained.practice) + ' / ' + practice(m.waiting.practice), 'num')]));
  }
  function practice(keystrokes) { return keystrokes == null ? '–' : String(Math.round(keystrokes)); }
  function effectMethod() {
    var days = FT.effect.WAITING_DAYS, each = FT.effect.MIN_EACH;
    return '<p class="muted">A waiting-list control: a common design; it can overstate effects when people wait for help (Cunningham et al. 2013). ' +
      'Each newly confirmed sequence, with more errors or slower, and each confirmed slip pair is drawn at random, from its name, to be trained at once or to wait ' + days + ' days before it is trained (your decision: half of them). ' +
      'A slip pair waiting its turn gets no contrast words; one confirmed before slip pairs joined the waiting list is trained and not compared. ' +
      'An item’s change is how it did in the ' + days + ' days after it was confirmed against the ' + days + ' days up to it, counted only in prose, random and frontier words, never in the words chosen to practise it, ' +
      'with the same statistics as the sequence model (errors on the first try, and the time against your typical interval, trimmed for outliers; Van Selst &amp; Jolicoeur 1994). ' +
      'Items are confirmed when they look worst, so they tend to look better afterwards anyway (regression to the mean; Barnett, van der Pols &amp; Dobson 2005): the waiting items show how much. ' +
      'The difference is the trained items’ mean change less the waiting items’, with the range it lies in with ' + pct(FT.effect.CONFIDENCE, 0) + ' confidence (a Welch t-interval over items; Welch 1947). ' +
      'A sequence and the longer ones containing it share keystrokes (he inside the), so the items are not independent and the range may be too narrow.</p>' +
      '<p class="muted">Every item stays on the side it was drawn for (intention to treat): a waiting sequence you practise yourself is counted, not left out. ' +
      'Practice per item is each side’s keystrokes of its items in the words chosen to practise something (for a slip pair, presses of its intended key in its contrast words), over the ' + days + ' days: training should make it far larger on the trained side. ' +
      'A waiting sequence inside a trained one is practised along with it, so the difference may understate what training does.</p>' +
      '<p class="muted">Preliminary. Our own choices (design choices): ' + each + ' items over on each side before a difference is shown, ' + FT.effect.MIN_KEYSTROKES + ' keystrokes (' + FT.effect.MIN_TIMED + ' timed) of a sequence and ' + FT.effect.MIN_PRESSES + ' presses of a slip pair’s intended key before and after.</p>';
  }
  // A past exercise's summary, rebuilt from its stored record (nothing is learned).
  function openPast(id) {
    return app.store.getSession(id).then(U.onThisScreen(function (raw) {
      if (!raw) { U.flash('The record of this exercise is no longer stored.'); return; }
      U.viewSummary(app.trainer.summarize(raw), { past: true, back: showProgress, opts: {} });
    })).catch(U.storageError);
  }

  U.route('insights/focus', viewSequences);
  U.route('insights/errors', viewErrors);
  U.route('insights/progress', viewHistory);
})(globalThis.FT);
