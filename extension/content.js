// ============================================================================
// 読解ブースト Edge Extension v3
// Ctrl+Alt → click text block → enhance in-place with segmentation + translation
// ============================================================================
console.log('[読解ブースト] v3 loaded');

(() => {
  let panel = null;
  let enhancedBlocks = [];
  let enhanceMode = false;
  let ctrlDown = false, altDown = false;

  const settings = {
    granularity: 1,
    showRuby: true,
    showGrammar: true,
  };

  chrome.storage.local.get(['rbSettings'], (res) => {
    if (res.rbSettings) Object.assign(settings, res.rbSettings);
  });
  function save() { chrome.storage.local.set({ rbSettings: settings }); }

  // ── Message handler ──
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'getSelection') {
      sendResponse({ text: getSelectedJapanese() }); return true;
    }
    if (msg.type === 'enhance') {
      const block = getSelectionBlock();
      if (block) enhanceBlock(block);
    }
  });

  // ── Helpers ──
  function hasJapanese(text) { return /[぀-ゟ゠-ヿ一-鿿]/.test(text); }
  function getSelectedJapanese() {
    const t = window.getSelection().toString().trim();
    return (t && hasJapanese(t)) ? t : '';
  }

  function getSelectionBlock() {
    const sel = window.getSelection();
    if (!sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    let node = range.commonAncestorContainer;
    while (node && node !== document.body) {
      if (node.nodeType === 1) {
        const tag = node.tagName.toLowerCase();
        if (['p','h1','h2','h3','h4','h5','h6','li','td','th','blockquote','dd','dt','div'].includes(tag)) {
          if (hasJapanese(node.textContent)) return node;
        }
      }
      node = node.parentNode;
    }
    return null;
  }

  // ── Segmentation + Enhanced HTML builder ──
  function buildEnhancedHTML(text, gran) {
    const sentences = text.split(/(?<=[。！？\n])/).filter(s => s.trim());
    if (!sentences.length) sentences.push(text);

    let html = '';
    for (const sent of sentences) {
      const clusters = segmentSentence(sent.trim(), gran);
      if (!clusters.length) continue;

      // Group clusters into visual lines by indent changes
      const lines = [];
      let cur = [], prevInd = -1;
      for (const cl of clusters) {
        const ind = cl.indent || 0;
        if (cur.length && ind !== prevInd) { lines.push({ segs: cur, indent: cur[0].indent || 0 }); cur = []; }
        cur.push(cl); prevInd = ind;
      }
      if (cur.length) lines.push({ segs: cur, indent: cur[0].indent || 0 });

      // Enforce max line length (~30 chars)
      const finalLines = [];
      for (const ln of lines) {
        let chars = 0, sub = [], lineInd = ln.indent;
        for (const seg of ln.segs) {
          if (sub.length && chars + seg.text.length > 30) {
            finalLines.push({ segs: sub, indent: lineInd });
            sub = []; chars = 0;
            lineInd = Math.min(lineInd + 1, 2);
          }
          sub.push(seg); chars += seg.text.length;
        }
        if (sub.length) finalLines.push({ segs: sub, indent: lineInd });
      }

      // Render each line
      for (const ln of finalLines) {
        // Japanese line
        html += '<div class="rb-ja-line">';
        if (ln.indent > 0) html += `<span class="rb-indent">${'┗'.repeat(ln.indent)}</span>`;
        for (const seg of ln.segs) {
          html += enhanceText(seg.text, settings);
        }
        html += '</div>';

        // Literal translation line
        html += '<div class="rb-lit-line">';
        if (ln.indent > 0) html += `<span class="rb-indent">${'┗'.repeat(ln.indent)}</span>`;
        for (let i = 0; i < ln.segs.length; i++) {
          const lit = getLiteralForSegment(ln.segs[i].text);
          html += `<span class="rb-lit">${lit || esc(ln.segs[i].text.slice(0,8)+'…')}</span>`;
          if (i < ln.segs.length - 1) html += '<span class="rb-lit-sep"> · </span>';
        }
        html += '</div>';
      }

      // Paraphrase placeholder (no real API)
      html += `<div class="rb-para">（整句意译须接入翻译API — 当前为原型演示）</div>`;
    }
    return html;
  }

  // ── In-place enhance / restore ──
  function enhanceBlock(el) {
    if (enhancedBlocks.find(b => b.el === el)) return;
    const origHTML = el.innerHTML;
    const origText = el.textContent.trim();
    if (!origText || !hasJapanese(origText)) return;

    enhancedBlocks.push({ el, originalHTML: origHTML });
    el.setAttribute('data-rb-enhanced', 'true');

    const label = document.createElement('div');
    label.className = 'rb-block-label';
    label.textContent = '🔍 読解ブースト';
    el.insertBefore(label, el.firstChild);

    const content = document.createElement('div');
    content.className = 'rb-enhanced-content';
    content.innerHTML = buildEnhancedHTML(origText, settings.granularity);

    while (el.children.length > 1) el.removeChild(el.lastChild);
    el.appendChild(content);
  }

  function restoreBlock(el) {
    const entry = enhancedBlocks.find(b => b.el === el);
    if (!entry) return;
    el.innerHTML = entry.originalHTML;
    el.removeAttribute('data-rb-enhanced');
    enhancedBlocks = enhancedBlocks.filter(b => b.el !== el);
  }

  function restoreAll() {
    for (const b of [...enhancedBlocks]) restoreBlock(b.el);
    enhancedBlocks = [];
    hidePanel();
  }

  function refreshAll() {
    for (const b of [...enhancedBlocks]) { restoreBlock(b.el); enhanceBlock(b.el); }
    updatePanel();
  }

  // ── Floating control panel ──
  function ensurePanel() {
    if (panel) return;
    panel = document.createElement('div');
    panel.className = 'rb-panel';
    panel.innerHTML = `
      <div class="rb-panel-header"><span class="rb-panel-title">読解ブースト</span><button class="rb-panel-close" id="rbClose">×</button></div>
      <div class="rb-panel-body"><span id="rbCount">0</span> 个文字块已增强</div>
      <div class="rb-controls">
        <div class="rb-control-row"><span class="rb-control-label">颗粒度</span>
          <div><input type="range" class="rb-slider" id="rbGranularity" min="0" max="2" value="${settings.granularity}" step="1">
          <div class="rb-slider-labels"><span>少拆</span><span>平衡</span><span>多拆</span></div></div>
        </div>
        <div class="rb-control-row"><span class="rb-control-label">注音</span>
          <label class="rb-toggle"><input type="checkbox" id="rbRuby" ${settings.showRuby?'checked':''}><span class="rb-toggle-slider"></span></label>
        </div>
        <div class="rb-control-row"><span class="rb-control-label">语法高亮</span>
          <label class="rb-toggle"><input type="checkbox" id="rbGrammar" ${settings.showGrammar?'checked':''}><span class="rb-toggle-slider"></span></label>
        </div>
        <button style="width:100%;margin-top:8px;padding:8px;background:#c75a4a;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:12px;font-family:inherit" id="rbRestoreAll">✕ 全部复原</button>
      </div>`;
    document.body.appendChild(panel);
    panel.querySelector('#rbClose').addEventListener('click', restoreAll);
    panel.querySelector('#rbRestoreAll').addEventListener('click', restoreAll);
    panel.querySelector('#rbGranularity').addEventListener('input', function(){
      settings.granularity = parseInt(this.value); save(); refreshAll();
    });
    panel.querySelector('#rbRuby').addEventListener('change', function(){
      settings.showRuby = this.checked; save(); refreshAll();
    });
    panel.querySelector('#rbGrammar').addEventListener('change', function(){
      settings.showGrammar = this.checked; save(); refreshAll();
    });
  }

  function showPanel() { ensurePanel(); panel.classList.add('rb-panel-show'); updatePanel(); }
  function hidePanel() { if (panel) panel.classList.remove('rb-panel-show'); }
  function updatePanel() {
    const c = panel && panel.querySelector('#rbCount');
    if (c) c.textContent = enhancedBlocks.length;
  }

  // ── Ctrl+Alt mode ──
  function updateMode() {
    const was = enhanceMode;
    enhanceMode = ctrlDown && altDown;
    if (enhanceMode && !was) document.body.classList.add('rb-enhance-mode');
    if (!enhanceMode && was) document.body.classList.remove('rb-enhance-mode');
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Control') { ctrlDown = true; updateMode(); }
    if (e.key === 'Alt') { altDown = true; updateMode(); }
  });
  document.addEventListener('keyup', e => {
    if (e.key === 'Control') { ctrlDown = false; updateMode(); }
    if (e.key === 'Alt') { altDown = false; updateMode(); }
  });

  // Click in enhance mode
  document.addEventListener('click', e => {
    if (!enhanceMode) return;
    const block = e.target.closest('p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote, dd, dt, div');
    if (!block) return;
    if (e.target.closest('a, button, input, .rb-panel, .rb-trigger')) return;
    if (!hasJapanese(block.textContent)) return;

    e.preventDefault(); e.stopPropagation();

    if (enhancedBlocks.find(b => b.el === block)) {
      restoreBlock(block);
      if (!enhancedBlocks.length) hidePanel();
    } else {
      enhanceBlock(block);
      showPanel();
    }
    ctrlDown = false; altDown = false; updateMode();
  });

  // Escape
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && enhancedBlocks.length) {
      if (panel && panel.classList.contains('rb-panel-show')) hidePanel();
      else restoreAll();
    }
  });

  console.log('[読解ブースト] ready — Ctrl+Alt+Click to enhance');
})();
