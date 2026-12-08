// Markup shared by the views: tables, tiles, selects, panels and disclosures. Pure string
// builders; the stylesheet and the end-to-end checks rely on this markup. Also the
// sorting and finding of table rows, pure as well.
(function (FT) {
  'use strict';
  var esc = FT.fmt.esc;

  function attributes(attrs) {
    return Object.keys(attrs || {}).map(function (name) { return ' ' + name + '="' + esc(attrs[name]) + '"'; }).join('');
  }
  // opts.id and opts.className, where given.
  function idAndClass(opts) {
    opts = opts || {};
    return attributes(opts.id ? { id: opts.id } : null) + attributes(opts.className ? { class: opts.className } : null);
  }
  // head: heading texts, or sort headings (see heading); rows: <tr> markup (see row).
  function table(head, rows, opts) {
    return '<div class="tablewrap"><table' + idAndClass(opts) + '><thead><tr>' +
      head.map(heading).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  var ARROWS = { ascending: '▲', descending: '▼' };
  // A heading text, or a button that sorts its column: { label (text),
  // sorted ('ascending' or 'descending' while its column is sorted), id, attrs (markup binding the press) }.
  function heading(h) {
    if (typeof h === 'string') return '<th>' + esc(h) + '</th>';
    return '<th' + attributes(h.sorted ? { 'aria-sort': h.sorted } : null) + '><button type="button" class="sorthead"' + attributes(h.id ? { id: h.id } : null) + (h.attrs || '') + '>' +
      esc(h.label) + (h.sorted ? ' <span class="arrow" aria-hidden="true">' + ARROWS[h.sorted] + '</span>' : '') + '</button></th>';
  }
  function row(cells, attrs) { return '<tr' + (attrs || '') + '>' + cells.join('') + '</tr>'; }
  function cell(html, cls) { return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + html + '</td>'; }
  // items: [value, label] pairs of markup; opts.plain: without their boxes.
  function tiles(items, opts) {
    return '<div class="tiles' + (opts && opts.plain ? ' plain' : '') + '">' + items.map(function (t) { return '<div class="tile"><b>' + t[0] + '</b><span>' + t[1] + '</span></div>'; }).join('') + '</div>';
  }
  // options: [value, label] pairs of text; chosen: the selected value, if any.
  function select(attrs, options, chosen) {
    return '<select' + attributes(attrs) + '>' + options.map(function (o) {
      var selected = chosen != null && String(o[0]) === String(chosen);
      return '<option value="' + esc(String(o[0])) + '"' + (selected ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select>';
  }
  function panel(title, body, opts) {
    return '<section class="panel stack"' + idAndClass({ id: opts && opts.id }) + '><h2>' + title + '</h2>' + body + '</section>';
  }
  // Markup folded under its summary (markup); opts: id, className, open.
  function disclosure(summary, body, opts) {
    return '<details' + idAndClass(opts) + (opts && opts.open ? ' open' : '') + '><summary>' + summary + '</summary>' + body + '</details>';
  }
  // A panel folded under its title, which stays its heading; opts: id, open.
  function foldedPanel(title, body, opts) {
    return disclosure('<h2>' + title + '</h2>', body, { id: opts && opts.id, className: 'panel stack fold', open: opts && opts.open });
  }
  // A chart's data, folded away under the chart.
  function tableView(tableHtml) { return disclosure('Show as table', tableHtml, { className: 'tableview' }); }
  // One dot per step, filled for the steps done.
  function progressDots(done, total) {
    done = Math.min(done, total);
    var dots = '';
    for (var i = 0; i < total; i++) dots += i < done ? '<i class="on"></i>' : '<i></i>';
    return '<span class="dots" role="img" aria-label="' + done + ' of ' + total + ' done">' + dots + '</span>';
  }

  // The rows in the order of value(row): numbers numerically, text
  // alphabetically; descending reverses it. Rows with equal values keep their
  // order, and rows without a value come last.
  function sortRows(rows, value, descending) {
    var missing = function (v) { return v == null || v !== v; };
    var valued = rows.map(function (r) { return { row: r, value: value(r) }; });   // each value worked out once
    return valued.sort(function (a, b) {
      var x = a.value, y = b.value;
      if (missing(x) || missing(y)) return missing(x) - missing(y);
      var order = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
      return descending ? -order : order;
    }).map(function (v) { return v.row; });
  }
  // The text sought by what was typed in a find field: ␣ and _ stand for the
  // space, as sequences show it (FT.fmt.seq).
  function findText(typed) { return typed.replace(/[␣_]/g, ' '); }
  function findMatches(text, typed) { return text.indexOf(findText(typed)) >= 0; }

  FT.html = { table: table, row: row, cell: cell, tiles: tiles, select: select, panel: panel, disclosure: disclosure, foldedPanel: foldedPanel, tableView: tableView, progressDots: progressDots,
    sortRows: sortRows, findText: findText, findMatches: findMatches };
})(globalThis.FT);
