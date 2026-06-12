// ============================================================================
// Popup script — toolbar popup for 読解ブースト
// ============================================================================

// Load saved settings
chrome.storage.local.get(['rbSettings'], (res) => {
  const s = res.rbSettings || {};
  if (s.granularity !== undefined) document.getElementById('granularity').value = s.granularity;
  if (s.showRuby !== undefined) document.getElementById('ruby').checked = s.showRuby;
  if (s.showGrammar !== undefined) document.getElementById('grammar').checked = s.showGrammar;
});

// Save settings on change
function saveSettings() {
  chrome.storage.local.set({
    rbSettings: {
      granularity: parseInt(document.getElementById('granularity').value),
      showRuby: document.getElementById('ruby').checked,
      showGrammar: document.getElementById('grammar').checked,
    }
  });
}

document.getElementById('granularity').addEventListener('change', saveSettings);
document.getElementById('ruby').addEventListener('change', saveSettings);
document.getElementById('grammar').addEventListener('change', saveSettings);

// Enhance button → send message to active tab
document.getElementById('enhanceBtn').addEventListener('click', async () => {
  const status = document.getElementById('status');
  status.textContent = '正在获取选中文本…';

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) { status.textContent = '无法获取当前标签页'; return; }

    // Get selection from content script
    const resp = await chrome.tabs.sendMessage(tab.id, { type: 'getSelection' });
    if (resp && resp.text) {
      await chrome.tabs.sendMessage(tab.id, { type: 'enhance', text: resp.text });
      status.textContent = '✓ 已增强';
      setTimeout(() => window.close(), 800);
    } else {
      status.textContent = '请先在页面上框选日语文本';
    }
  } catch (err) {
    // Content script might not be ready — inject it
    status.textContent = '正在注入增强脚本…';
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['kanji-yomi.js', 'content.js']
      });
      await chrome.scripting.insertCSS({
        target: { tabId: tab.id },
        files: ['enhance.css']
      });
      // Retry
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'getSelection' });
      if (resp && resp.text) {
        await chrome.tabs.sendMessage(tab.id, { type: 'enhance', text: resp.text });
        status.textContent = '✓ 已增强';
        setTimeout(() => window.close(), 800);
      } else {
        status.textContent = '请先在页面上框选日语文本';
      }
    } catch (e2) {
      status.textContent = '错误: ' + e2.message;
    }
  }
});

