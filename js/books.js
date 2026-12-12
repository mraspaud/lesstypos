// Books for the prose exercise: an EPUB or a Project Gutenberg text becomes
// chapters of ordinary text to type, without front matter, captions, page
// numbers or Gutenberg boilerplate. Stored as words with chapter starts.
(function (FT) {
  'use strict';
  var BODY_MIN_WORDS = 150; // design choice: shorter leading chapters are title pages and the like
  var NOT_PROSE = /project gutenberg|^(table of )?contents$|^(list of )?(illustrations|plates|figures)\b|^list of /i;

  // ---- words ----
  // Design choice: equivalence is per character (FT.text.equivalence), so letters
  // whose ASCII form is two letters are spelled out, as … becomes ... .
  var SPELLED = { 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE', 'ß': 'ss', '½': '1/2', '¼': '1/4', '¾': '3/4' };
  // Emphasis marks of plain-text books, and invisible characters no key types:
  // the soft hyphen and the zero-width ones.
  var UNTYPEABLE = /[_{}­​-‍⁠﻿]/g;
  function cleanWord(w) {
    if (/^\[[\w*]{1,3}\]$/.test(w)) return ''; // a footnote marker
    w = w.replace(UNTYPEABLE, '').replace(/[æÆœŒß½¼¾]/g, function (c) { return SPELLED[c]; });
    return /[\p{L}\p{N}]/u.test(w) ? w : '';
  }
  // Design choice: a paragraph opening with a word in capitals followed by a
  // lowercase word is a typographic flourish ("IT was the middle of winter"),
  // typed in normal case, unless the book prints that word in capitals
  // elsewhere too (NASA; capitalsKept).
  var OPENING_CAPS = /^(\s*[“‘"']?)(\p{Lu})(\p{Lu}+)(?=[\s,;:’'”"]+\p{Ll})/u;
  function softenOpening(paragraph, keep) {
    return paragraph.replace(OPENING_CAPS, function (m, lead, first, rest) { return keep[first + rest] ? m : lead + first + rest.toLowerCase(); });
  }
  // A chapter's words, and the indices of the words that end its paragraphs.
  function wordsOf(paragraphs, keep) {
    var words = [], breaks = [];
    paragraphs.forEach(function (p) {
      var got = paragraphWords(softenOpening(p, keep));
      if (!got.length) return;
      words.push.apply(words, got);
      breaks.push(words.length - 1);
    });
    return { words: words, breaks: breaks };
  }
  // A paragraph's words to type, split and cleaned.
  function paragraphWords(paragraph) {
    return FT.text.prepare(paragraph.replace(/(\d)([½¼¾])/g, '$1 $2')).map(cleanWord).filter(Boolean);
  }
  // A chapter title's words, as the same line in the book gives them.
  function titleWords(title) { return paragraphWords(title); }

  // A chapter title the import made up (the text before the first heading,
  // a text of one chapter) is marked synthetic: it is no title of the book.
  function withMark(chapter, from) {
    if (from.synthetic) chapter.synthetic = true;
    return chapter;
  }
  function book(title, author, chapters) {
    var split = chapters.map(function (c) { return { title: c.title, synthetic: c.synthetic, paragraphs: c.text.split(/\n\s*\n/) }; });
    // counted with every paragraph's flourish softened: those are typography too
    var keep = capitalsKept(split.map(function (c) { return importedPart(c, wordsOf(c.paragraphs, NOTHING_KEPT)); }));
    chapters = split.map(function (c) {
      var w = wordsOf(c.paragraphs, keep);
      caseOpening(importedPart(c, w), keep);
      return withMark({ title: c.title, words: w.words, breaks: w.breaks }, c);
    }).filter(function (c) { return c.words.length && !NOT_PROSE.test(c.title.trim()); });
    var start = chapters.findIndex(function (c) { return c.words.length >= BODY_MIN_WORDS; });
    return { title: title, author: author, chapters: chapters, start: Math.max(0, start) };
  }

  // ---- markup ----
  // HTML named entities: Latin-1 (U+00A0 to U+00FF, in order) and the common typographic ones.
  var LATIN1 = ('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot ' +
    'cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute ' +
    'Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml ' +
    'aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ' +
    'ucirc uuml yacute thorn yuml').split(' ');
  var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ',
    ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', lrm: '', rlm: '', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚',
    ldquo: '“', rdquo: '”', bdquo: '„', dagger: '†', Dagger: '‡', bull: '•', hellip: '…', prime: '′', Prime: '″', lsaquo: '‹', rsaquo: '›', euro: '€', trade: '™' };
  LATIN1.forEach(function (name, i) { ENTITIES[name] = String.fromCharCode(0xa0 + i); });
  ENTITIES.nbsp = ' ';
  var MAX_CODE_POINT = 0x10ffff;
  function decode(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, function (m, e) {
      if (e[0] === '#') {
        var code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1);
        return code > 0 && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : '';
      }
      var named = ENTITIES[e] != null ? ENTITIES[e] : ENTITIES[e.toLowerCase()];
      return named != null ? named : '';
    });
  }
  function attr(tag, name) {
    var found = new RegExp('\\s' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')', 'i').exec(tag);
    return found ? decode(found[2] != null ? found[2] : found[3]) : null;
  }
  function textOf(xml) { return decode(xml.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim(); }

  var BLOCK = /^(p|div|h[1-6]|li|blockquote|pre|tr|dt|dd|section|article|table|ul|ol|body)$/;
  var HEADING = /^h[1-6]$/;
  var VOID = /^(img|br|hr|meta|link|input|col|area|base|wbr)$/;
  var SKIPPED_TAG = /^(img|figure|figcaption|script|style|head|svg|sup|nav)$/;
  var SKIPPED_CLASS = /\b(fig\w*|caption|pagenum|pageno|pgheader|pg-header|pgfooter|pg-footer|pg-boilerplate|footnote|fnanchor|toc|transnote)\b/i;
  // A document as events in reading order: { anchor: id } and { text } per block.
  function readXhtml(xml) {
    var events = [], stack = [], skipping = 0, heading = 0, buf = '', inlineAnchors = [], re = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>|([^<]+)/g, m;
    function flush() {
      var t = buf.replace(/\s+/g, ' ').trim();
      if (t && !heading) events.push({ text: decode(t) });
      buf = '';
      inlineAnchors.splice(0).forEach(function (a) { events.push({ anchor: a }); });
    }
    xml = xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/gi, '');
    while ((m = re.exec(xml))) {
      if (m[5] != null) { if (!skipping) buf += m[5]; continue; }
      var closing = m[1] === '/', name = m[2].toLowerCase().replace(/^\w+:/, ''), tag = m[3], selfClosing = m[4] === '/' || VOID.test(name);
      if (closing) {
        for (var i = stack.length - 1; i >= 0; i--) {
          if (stack[i].name !== name) continue;
          var gone = stack.splice(i);
          gone.forEach(function (g) { if (BLOCK.test(g.name)) flush(); if (g.skip) skipping--; if (HEADING.test(g.name)) heading--; });
          break;
        }
        continue;
      }
      var id = attr(tag, 'id');
      // an anchor inside running text takes effect after its paragraph, which stays whole
      if (id && !skipping) { if (BLOCK.test(name) || !buf.trim()) { flush(); events.push({ anchor: id }); } else inlineAnchors.push(id); }
      if (name === 'br') { buf += ' '; continue; }
      if (selfClosing) continue;
      var skip = SKIPPED_TAG.test(name) || SKIPPED_CLASS.test(attr(tag, 'class') || '') || /^pg-(header|footer)/.test(id || '');
      if (BLOCK.test(name)) flush();
      if (skip) skipping++;
      if (HEADING.test(name)) heading++;
      stack.push({ name: name, skip: skip });
    }
    flush();
    return events;
  }

  // ---- EPUB ----
  function safeDecode(href) { try { return decodeURIComponent(href); } catch (e) { return href; } }
  function dirOf(p) { return p.indexOf('/') >= 0 ? p.slice(0, p.lastIndexOf('/') + 1) : ''; }
  function resolve(base, href) {
    var parts = (dirOf(base) + safeDecode(href)).split('/'), out = [];
    parts.forEach(function (x) { if (x === '..') out.pop(); else if (x !== '.') out.push(x); });
    return out.join('/');
  }
  function tocEntries(files, opfPath, opf, manifest) {
    var ncxId = attr((/<spine[^>]*>/i.exec(opf) || [''])[0], 'toc');
    var ncx = ncxId && manifest[ncxId];
    if (ncx && files[ncx.path]) {
      var ncxXml = new TextDecoder().decode(files[ncx.path]), out = [], navPoints = /<navLabel>\s*<text>([\s\S]*?)<\/text>\s*<\/navLabel>\s*(<content\b[^>]*>)/gi, point;
      var xml = (/<navMap\b[\s\S]*?<\/navMap>/i.exec(ncxXml) || [ncxXml])[0];   // the chapters, not the printed page list
      while ((point = navPoints.exec(xml))) { var src = attr(point[2], 'src'); if (src) out.push({ title: textOf(point[1]), src: resolve(ncx.path, src) }); }
      return out;
    }
    var nav = Object.keys(manifest).map(function (id) { return manifest[id]; }).filter(function (item) { return /\bnav\b/.test(item.properties || ''); })[0];
    if (!nav) return [];
    var html = new TextDecoder().decode(files[nav.path]), list = [], links = /(<a\b[^>]*>)([\s\S]*?)<\/a>/gi, link;
    var toc = /<nav[^>]*toc[^>]*>([\s\S]*?)<\/nav>/i.exec(html);
    while ((link = links.exec(toc ? toc[1] : html))) { var href = attr(link[1], 'href'); if (href) list.push({ title: textOf(link[2]), src: resolve(nav.path, href) }); }
    return list;
  }
  function fromEpub(bytes) {
    return FT.zip.read(bytes).then(function (files) {
      var text = function (p) { if (!files[p]) throw new Error('This EPUB is missing ' + p); return new TextDecoder().decode(files[p]); };
      var opfPath = attr((/<rootfile\s[^>]*>/i.exec(text('META-INF/container.xml')) || [''])[0], 'full-path');
      var opf = text(opfPath), manifest = {}, item, items = /<item\s[^>]*>/gi;
      while ((item = items.exec(opf))) manifest[attr(item[0], 'id')] = { path: resolve(opfPath, attr(item[0], 'href')), properties: attr(item[0], 'properties') };
      var spine = (opf.match(/<itemref\s[^>]*>/gi) || []).filter(function (ref) { return attr(ref, 'linear') !== 'no'; })
        .map(function (ref) { return manifest[attr(ref, 'idref')]; }).filter(function (doc) { return doc && files[doc.path]; }).map(function (doc) { return doc.path; });
      var title = textOf((/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opf) || ['', ''])[1]);
      var authors = (opf.match(/<dc:creator[^>]*>[\s\S]*?<\/dc:creator>/gi) || []).map(textOf);
      // one stream of events, with each document's start as an anchor
      var events = [];
      spine.forEach(function (p) {
        events.push({ anchor: p + '#' });
        readXhtml(text(p)).forEach(function (e) { events.push(e.anchor ? { anchor: p + '#' + e.anchor } : e); });
      });
      var at = {};
      events.forEach(function (e, i) { if (e.anchor && at[e.anchor] == null) at[e.anchor] = i; });
      var entries = tocEntries(files, opfPath, opf, manifest).map(function (entry) {
        var key = entry.src.indexOf('#') >= 0 ? entry.src : entry.src + '#';
        return { title: entry.title, from: at[key] };
      }).filter(function (entry) { return entry.from != null; }).sort(function (a, b) { return a.from - b.from; });
      var chapters = entries.map(function (entry, i) {
        var to = i + 1 < entries.length ? entries[i + 1].from : events.length;
        return { title: entry.title, text: events.slice(entry.from, to).filter(function (e) { return e.text; }).map(function (e) { return e.text; }).join('\n\n') };
      });
      if (!chapters.length) chapters = [{ title: title || 'Text', synthetic: true, text: events.filter(function (e) { return e.text; }).map(function (e) { return e.text; }).join('\n\n') }];
      return book(title, authors.join(', '), chapters);
    });
  }

  // ---- Project Gutenberg text ----
  function header(raw, field) { var line = new RegExp('^' + field + ':\\s*(.+)$', 'mi').exec(raw); return line ? line[1].trim() : null; }
  function bodyOf(raw) {
    var start = /^\*{3}\s*START OF.*$/mi.exec(raw), end = /^\*{3}\s*END OF.*$/mi.exec(raw);
    return raw.slice(start ? start.index + start[0].length : 0, end ? end.index : raw.length);
  }
  function stripEditorial(text) {
    return text.replace(/\[Illustration[\s\S]*?\]/gi, '')
      .replace(/^\s*Produced by[\s\S]*?(?=\n\s*\n|(?![\s\S]))/mi, '\n')
      .replace(/^\s*Transcriber['’]s Notes?[.:]?\s*\n\s*\n[\s\S]*?(?=\n\s*\n|(?![\s\S]))/mi, '\n');
  }
  var MADE_UP_LEAD = 'Opening';
  var PAGE_NUMBER = /\s{2,}(\d+|[ivxlc]+|Frontispiece)\s*$/i;
  function norm(s) { return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
  // Titles listed under "Contents": lines with a page number, or short plain
  // lines, until the body begins.
  var CONTENTS_LINE_MAX = 70, HEADING_LINE_MAX = 60;
  function contentsTitles(paragraphs) {
    var i = paragraphs.findIndex(function (p) { return /^\s*(table of )?contents\s*$/i.test(p); });
    if (i < 0) return { titles: [], at: 0, after: 0 };
    var titles = [], seen = {}, p = i + 1;
    for (; p < paragraphs.length; p++) {
      var lines = paragraphs[p].split('\n').filter(function (line) { return line.trim() && !/^\s*PAGE\s*$/i.test(line); });
      if (seen[norm(paragraphs[p])]) break;   // the first heading: the body begins
      var numbered = lines.filter(function (line) { return PAGE_NUMBER.test(line); });
      var listed = numbered.length ? numbered : lines.every(function (line) { return line.trim().length <= CONTENTS_LINE_MAX; }) ? lines : [];
      if (!listed.length) { if (titles.length || p > i + 2) break; continue; }
      listed.forEach(function (line) { var title = line.replace(PAGE_NUMBER, '').trim(); titles.push(title); seen[norm(title)] = true; });
    }
    return { titles: titles, at: i, after: p };
  }
  function isHeading(p) {
    var lines = p.split('\n');
    return lines.length <= 2 && lines.every(function (l) { return l.trim().length <= HEADING_LINE_MAX; });
  }
  function headingTitle(p) { return p.split('\n').map(function (l) { return l.trim(); }).join(' '); }
  var NUMBERED_HEADING = /^\s*(chapter|CHAPTER|Chapter|book|BOOK|Book|part|PART|Part)\s+([0-9]+|[IVXLCDM]+)(?=[.:]|\s|$)/;
  // A title page: a short paragraph followed by "by Author", near the start.
  function titlePage(paragraphs) {
    for (var j = 1; j < Math.min(paragraphs.length, 6); j++) {
      var by = /^\s*by\s+(.{2,60})$/i.exec(paragraphs[j]);
      if (by && isHeading(paragraphs[j - 1])) return { title: headingTitle(paragraphs[j - 1]), author: by[1].trim() };
    }
    return {};
  }
  function fromText(raw) {
    raw = String(raw).replace(/\r\n?/g, '\n');
    var paragraphs = stripEditorial(bodyOf(raw)).split(/\n\s*\n/).map(function (p) { return p.replace(/^\n+|\n+$/g, ''); }).filter(function (p) { return p.trim(); });
    var page = titlePage(paragraphs);
    var title = header(raw, 'Title') || page.title, author = header(raw, 'Author') || page.author;
    var contents = contentsTitles(paragraphs), headings = [], from = contents.after;
    contents.titles.forEach(function (listedTitle) {
      for (var j = from; j < paragraphs.length; j++) {
        if (isHeading(paragraphs[j]) && norm(paragraphs[j]) === norm(listedTitle)) { headings.push(j); from = j + 1; return; }
      }
    });
    if (!headings.length) {
      paragraphs.forEach(function (p, j) { if (isHeading(p) && p.indexOf('\n') < 0 && NUMBERED_HEADING.test(p)) headings.push(j); });
    }
    var inContents = function (j) { return contents.titles.length && j >= contents.at && j < contents.after; };
    var prose = function (from, to) {
      var kept = [];
      for (var j = from; j < to; j++) {
        if (!inContents(j) && !paragraphs[j].split('\n').every(function (l) { return PAGE_NUMBER.test(l) || !l.trim(); })) kept.push(paragraphs[j]);
      }
      return kept.join('\n\n');
    };
    if (!headings.length) return book(title, author, [{ title: title || 'Text', synthetic: true, text: prose(0, paragraphs.length) }]);
    var lead = headings[0] > 0 ? [{ title: title || MADE_UP_LEAD, synthetic: true, text: prose(0, headings[0]) }] : [];
    return book(title, author, lead.concat(headings.map(function (h, i) {
      return { title: headingTitle(paragraphs[h]), text: prose(h + 1, i + 1 < headings.length ? headings[i + 1] : paragraphs.length) };
    })));
  }

  // ---- stored form ----
  function toText(b, id) {
    var words = [], breaks = [];
    var chapters = b.chapters.map(function (c) {
      var start = words.length;
      words.push.apply(words, c.words);
      (c.breaks || []).forEach(function (i) { breaks.push(start + i); });
      return withMark({ title: c.title, start: start }, c);
    });
    if (breaks[breaks.length - 1] === words.length - 1) breaks.pop(); // the end of the text needs no Enter
    var text = { id: id, title: b.title || (words.slice(0, 5).join(' ')), words: words, breaks: breaks, chapters: chapters,
      pos: chapters.length ? chapters[b.start].start : 0, addedAt: Date.now() };
    if (b.author) text.author = b.author;
    return text;
  }
  // The words of the titles typed before their chapters, by chapter start
  // (user decision): in a text of several chapters, each title but a made-up
  // one, or one the chapter's text already opens with.
  function typedTitles(text) {
    var chapters = text.chapters || [], out = {};
    if (chapters.length < 2) return out;
    chapters.forEach(function (c, i) {
      var words = madeUp(c, i) ? [] : titleWords(c.title);
      if (words.length && !opensWith(text.words, c.start, words)) out[c.start] = words;
    });
    return out;
  }
  function opensWith(bookWords, start, words) {
    return norm(bookWords.slice(start, start + words.length).join(' ')) === norm(words.join(' '));
  }
  // Texts stored before made-up titles were marked: their lead is 'Opening'.
  function madeUp(chapter, index) { return !!chapter.synthetic || (index === 0 && chapter.title === MADE_UP_LEAD); }
  // ---- chapter openings ----
  // Design choice (user decision, 12 Dec): a chapter whose first words are
  // printed in capitals or small caps ("IT WAS THE best of times") is typed in
  // sentence case, as that is typography, not text. Known limitations: a name
  // or acronym the book never prints in capitals elsewhere is lowercased too
  // ("MR. DURSLEY" becomes "Mr. dursley"), and a title that is also the first
  // words is taken for the title ("One" before "ONE DAY I WENT out").
  function hasLetters(word) { return /\p{L}/u.test(word); }
  function inCapitals(word) { return /\p{Lu}/u.test(word) && !/\p{Ll}/u.test(word); }
  // "i", "i’m", "i'll", "i’d", "i've" within their punctuation
  var PRONOUN_I = /^(\P{L}*)i(?=(['’](m|ll|d|ve))?\P{L}*$)/u;
  // The word's first letter in capitals, unless a digit comes before it ("4th").
  function capitalFirst(word) { return word.replace(/^([^\p{L}\p{N}]*)(\p{L})/u, function (m, lead, c) { return lead + c.toUpperCase(); }); }
  // Design choice: a word ending in . ! or ?, before any closing quotes, ends
  // a sentence, unless it is one of these abbreviations.
  var ABBREVIATION = /^\P{L}*(mr|mrs|ms|dr|st|mt|jr|sr)\.\P{L}*$/iu;
  function endsSentence(word) { return /[.!?][”’"')\]]*$/u.test(word) && !ABBREVIATION.test(word); }
  // A word in lowercase, but for the pronoun I and the capitals the book
  // prints elsewhere (keep).
  function lowercase(word, keep) {
    return word.replace(/\p{L}+/gu, function (letters) { return keep[letters] ? letters : letters.toLowerCase(); }).replace(PRONOUN_I, '$1I');
  }
  function sentenceCase(run, keep) {
    var sentenceStart = true;
    return run.map(function (w) {
      var cased = lowercase(w, keep);
      if (hasLetters(w)) { if (sentenceStart) cased = capitalFirst(cased); sentenceStart = false; }
      if (endsSentence(w)) sentenceStart = true;
      return cased;
    });
  }
  // A paragraph that labels the chapter rather than opening it: a number
  // ("CHAPTER IV.") or no letters at all ("* * *").
  function isLabel(words) {
    var line = words.join(' ');
    return !hasLetters(line) || (line.length <= HEADING_LINE_MAX && NUMBERED_HEADING.test(line));
  }
  // The end (exclusive) of the paragraph that holds word `from`.
  function paragraphEndAt(breaks, from, chapterEnd) {
    var last = breaks.find(function (b) { return b >= from; });
    return last == null ? chapterEnd : Math.min(last + 1, chapterEnd);
  }
  // A stored text's chapters, or an imported chapter, as parts: the words a
  // chapter lies in (its text's or its own), the indices of those that end
  // paragraphs, its bounds [start, end), its title, and whether the import
  // made that up.
  function partsOf(text, words) {
    var chapters = text.chapters || [];
    return chapters.map(function (c, i) {
      return { words: words, breaks: text.breaks || [], title: c.title, start: c.start,
        end: i + 1 < chapters.length ? chapters[i + 1].start : words.length, madeUp: madeUp(c, i) };
    });
  }
  function importedPart(chapter, w) {
    return { words: w.words, breaks: w.breaks, title: chapter.title, start: 0, end: w.words.length, madeUp: !!chapter.synthetic };
  }
  var NOTHING_KEPT = Object.freeze(Object.create(null));
  // Where a chapter's opening run of capitals lies, as [from, to): in its
  // first paragraph, after the title if the text opens with it and after any
  // label paragraphs. Words without letters, such as a year, neither start nor
  // end it. A chapter the import made up has none.
  function openingRun(part) {
    if (part.madeUp) return [part.start, part.start];
    var words = part.words, title = titleWords(part.title), from = part.start + (opensWith(words, part.start, title) ? title.length : 0);
    var end = paragraphEndAt(part.breaks, from, part.end);
    while (end < part.end && isLabel(words.slice(from, end))) { from = end; end = paragraphEndAt(part.breaks, from, part.end); }
    while (from < end && !hasLetters(words[from])) from++;
    var to = from;
    while (to < end && (inCapitals(words[to]) || !hasLetters(words[to]))) to++;
    return [from, to];
  }
  // A part's paragraphs, as [from, end) each.
  function paragraphsOf(part) {
    var out = [];
    for (var from = part.start, end; from < part.end; from = end) { end = paragraphEndAt(part.breaks, from, part.end); out.push([from, end]); }
    return out;
  }
  // Design choice: a word is printed in capitals in its own right (NASA) only
  // amid words that are not, so headings, front matter and shouting in
  // capitals ("PRINTED IN THE UNITED STATES") do not count.
  function amidLowercase(words, i, from, end) {
    var before = i - 1, after = i + 1;
    while (before >= from && !hasLetters(words[before])) before--;
    while (after < end && !hasLetters(words[after])) after++;
    var neighbours = [before >= from && words[before], after < end && words[after]].filter(Boolean);
    return neighbours.length > 0 && !neighbours.some(inCapitals);
  }
  // A word's runs of two letters or more in capitals: NASA in NASA’S.
  function capitalsOf(word) { return (word.match(/\p{L}{2,}/gu) || []).filter(inCapitals); }
  // The words of two letters or more that the book prints in capitals in its
  // own right, outside its chapters' titles, labels and opening runs, as a set.
  function capitalsKept(parts) {
    var keep = Object.create(null);
    parts.forEach(function (part) {
      var typographyEnd = openingRun(part)[1];
      paragraphsOf(part).forEach(function (p) {
        for (var i = Math.max(p[0], typographyEnd); i < p[1]; i++) {
          if (inCapitals(part.words[i]) && amidLowercase(part.words, i, p[0], p[1])) capitalsOf(part.words[i]).forEach(function (letters) { keep[letters] = true; });
        }
      });
    });
    return keep;
  }
  // Puts a chapter's opening run in sentence case, in place; whether any word changed.
  function caseOpening(part, keep) {
    var run = openingRun(part), from = run[0], changed = false;
    sentenceCase(part.words.slice(from, run[1]), keep).forEach(function (w, k) {
      if (w !== part.words[from + k]) { part.words[from + k] = w; changed = true; }
    });
    return changed;
  }
  // The text's words with each chapter's opening run of capitals in sentence
  // case, but for chapters the import made up; null when none opens in capitals.
  function casedOpenings(text) {
    var words = text.words.slice(), parts = partsOf(text, words), keep = capitalsKept(parts), changed = false;
    parts.forEach(function (part) { if (caseOpening(part, keep)) changed = true; });
    return changed ? words : null;
  }
  function chapterAt(text, pos) {
    var found = null;
    (text.chapters || []).forEach(function (c) { if (c.start <= pos) found = c; });
    return found;
  }

  // ---- reading place ----
  var MATCH_RUN = 3;   // design choice: words that must match in a row to resume after a skip
  // The typed words that are the text's own: not a chapter's title.
  function textWords(typed) { return typed.filter(function (w) { return !FT.session.isTitle(w); }); }
  // A word typed as printed, or typed in capitals before a chapter's opening
  // was cased (casedOpenings).
  function sameWord(typed, book) { return typed === book || (typed != null && book != null && inCapitals(typed) && book.toUpperCase() === typed); }
  // The place typed words reach from `from`, counting the text's own words.
  function placeReached(from, typed) { return from + textWords(typed).length; }
  // The chapter the next word belongs to, after words typed from `from`: a
  // new chapter from the first word of its title on.
  function chapterReached(text, from, typed) { return chapterAt(text, placeReached(from, typed)); }
  // The place after typed words that follow the book from `from`; null if they don't.
  function placeAfter(text, from, typed) {
    var words = textWords(typed);
    for (var i = 0; i < words.length; i++) if (!sameWord(words[i].target, text.words[from + i])) return null;
    return from + words.length;
  }
  // The same, allowing forward skips (prose skipped part of the book until
  // the typing screen was fixed); null if the words can't be followed.
  function placeAfterSkip(text, from, typed) {
    var words = textWords(typed), at = from;
    for (var k = 0; k < words.length; k++) {
      if (!sameWord(words[k].target, text.words[at])) at = resumeAt(text, at, words, k);
      if (at < 0) return null;
      at++;
    }
    return at;
  }
  function resumeAt(text, after, words, k) {
    var run = Math.min(MATCH_RUN, words.length - k);
    for (var j = after + 1; j + run <= text.words.length; j++) {
      var same = true;
      for (var r = 0; r < run && same; r++) same = sameWord(words[k + r].target, text.words[j + r]);
      if (same) return j;
    }
    return -1;
  }
  // The place a text should have after its latest prose exercise, when the
  // saved one came from a skip; null when there is nothing to repair.
  function repairedPlace(text, exercise) {
    if (!exercise.text || text.pos !== exercise.text.to) return null;
    if (placeAfter(text, exercise.text.from, exercise.words) != null) return null;
    var place = placeAfterSkip(text, exercise.text.from, exercise.words);
    return place != null && place !== text.pos ? place : null;
  }

  var BUNDLED_ID = 'alice', bundledCache = null;
  // The bundled book as a stored text, marked bundled: its words come from the app.
  function bundledText() {
    if (!bundledCache) { var b = bundled(); if (!b) return null; bundledCache = toText(b, BUNDLED_ID); bundledCache.bundled = true; }
    return Object.assign({}, bundledCache, { addedAt: Date.now() });
  }
  function bundled() {
    var b = FT.data && FT.data.alice;
    if (!b) return null;
    return { title: b.title, author: b.author, start: b.start || 0,
      chapters: b.chapters.map(function (c) { return { title: c.title, words: c.text.split(' '), breaks: c.breaks || [] }; }) };
  }

  FT.books = { fromEpub: fromEpub, fromText: fromText, toText: toText, chapterAt: chapterAt, titleWords: titleWords, typedTitles: typedTitles, casedOpenings: casedOpenings, readXhtml: readXhtml,
    bundled: bundled, bundledText: bundledText, BUNDLED_ID: BUNDLED_ID,
    placeReached: placeReached, chapterReached: chapterReached, placeAfter: placeAfter, placeAfterSkip: placeAfterSkip, repairedPlace: repairedPlace };
})(globalThis.FT);
