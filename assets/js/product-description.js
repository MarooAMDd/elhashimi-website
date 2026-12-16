/*
 * Safe renderer for the product "full description" field.
 *
 * The admin writes plain text in a textarea. Conventions supported here:
 *   - blank line .............. separates paragraphs / blocks
 *   - single line break ....... <br> inside the same paragraph
 *   - "## Heading" ........... sub-heading ("#" to "####")
 *   - a short line ending ":" . sub-heading (e.g. "أبرز المميزات:")
 *   - "- item", "* item" ...... bullet list ("•" also works)
 *   - "1. item", "1) item" .... numbered list
 *   - "**bold**" .............. bold inline word
 *
 * Everything from the description is inserted as text nodes (or escaped when
 * building HTML strings), so no HTML/JS from the stored text is ever executed.
 * This file is also the reference for the copy used on the server in
 * api/product-page.js.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.ProductDescription = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var BULLET = /^[-*•·]\s+(.+)$/;
  var NUMBERED = /^(?:\d+|[٠-٩]+)[.)]\s+(.+)$/;
  var HEADING = /^(#{1,4})\s+(.+?)\s*#*$/;
  var COLON_HEADING_MAX = 80;

  function normalize(text) {
    return String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  }

  /* Group the text into blocks: p (with lines), h (level/text), ul/ol (items). */
  function parse(text) {
    var lines = normalize(text).split('\n');
    var blocks = [];
    var para = null;
    var list = null;

    function closePara() { if (para) { blocks.push(para); para = null; } }
    function closeList() { if (list) { blocks.push(list); list = null; } }
    function closeAll() { closePara(); closeList(); }

    lines.forEach(function (raw) {
      var trimmed = raw.replace(/[ \t]+$/, '').trim();
      if (!trimmed) { closeAll(); return; }

      var heading = HEADING.exec(trimmed);
      if (heading) {
        closeAll();
        blocks.push({ type: 'h', level: heading[1].length <= 2 ? 3 : 4, text: heading[2] });
        return;
      }

      var bullet = BULLET.exec(trimmed);
      if (bullet) {
        closePara();
        if (!list || list.type !== 'ul') { closeList(); list = { type: 'ul', items: [] }; }
        list.items.push(bullet[1]);
        return;
      }

      var numbered = NUMBERED.exec(trimmed);
      if (numbered) {
        closePara();
        if (!list || list.type !== 'ol') { closeList(); list = { type: 'ol', items: [] }; }
        list.items.push(numbered[1]);
        return;
      }

      if (trimmed.length <= COLON_HEADING_MAX && /[:：]$/.test(trimmed)) {
        closeAll();
        blocks.push({ type: 'h', level: 3, text: trimmed });
        return;
      }

      closeList();
      if (!para) { para = { type: 'p', lines: [] }; }
      para.lines.push(trimmed);
    });

    closeAll();
    return blocks;
  }

  /* Split a line into plain/bold pieces for **bold** and __bold__. */
  function inlineTokens(text) {
    var parts = String(text).split(/(\*\*[^*]+\*\*|__[^_]+__)/g);
    var tokens = [];
    parts.forEach(function (part) {
      if (!part) { return; }
      var bold = /^(\*\*|__)([\s\S]+)\1$/.exec(part);
      if (bold) { tokens.push({ text: bold[2], bold: true }); }
      else { tokens.push({ text: part, bold: false }); }
    });
    return tokens;
  }

  /* Build DOM nodes with createElement/textContent only (never innerHTML). */
  function renderInto(element, text) {
    if (!element) { return; }
    var doc = element.ownerDocument || document;
    element.textContent = '';

    function appendInline(parent, value) {
      inlineTokens(value).forEach(function (token) {
        if (token.bold) {
          var strong = doc.createElement('strong');
          strong.textContent = token.text;
          parent.appendChild(strong);
        } else {
          parent.appendChild(doc.createTextNode(token.text));
        }
      });
    }

    parse(text).forEach(function (block) {
      if (block.type === 'p') {
        var p = doc.createElement('p');
        block.lines.forEach(function (line, index) {
          if (index) { p.appendChild(doc.createElement('br')); }
          appendInline(p, line);
        });
        element.appendChild(p);
        return;
      }
      if (block.type === 'h') {
        var h = doc.createElement('h' + block.level);
        appendInline(h, block.text);
        element.appendChild(h);
        return;
      }
      var list = doc.createElement(block.type);
      block.items.forEach(function (item) {
        var li = doc.createElement('li');
        appendInline(li, item);
        list.appendChild(li);
      });
      element.appendChild(list);
    });
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* Safe HTML string (all text escaped, only whitelisted tags emitted). */
  function toHTML(text) {
    function inline(value) {
      return inlineTokens(value).map(function (token) {
        return token.bold ? '<strong>' + escapeHtml(token.text) + '</strong>' : escapeHtml(token.text);
      }).join('');
    }
    return parse(text).map(function (block) {
      if (block.type === 'p') { return '<p>' + block.lines.map(inline).join('<br>') + '</p>'; }
      if (block.type === 'h') { return '<h' + block.level + '>' + inline(block.text) + '</h' + block.level + '>'; }
      return '<' + block.type + '>' + block.items.map(function (item) {
        return '<li>' + inline(item) + '</li>';
      }).join('') + '</' + block.type + '>';
    }).join('');
  }

  return { parse: parse, renderInto: renderInto, toHTML: toHTML, escapeHtml: escapeHtml };
});
