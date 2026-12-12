(function () {
  // @ts-ignore
  const vscode = acquireVsCodeApi();

  const providerSelect = document.getElementById('providerSelect');
  const modelSelect = document.getElementById('modelSelect');
  const refreshModelsBtn = document.getElementById('refreshModelsBtn');
  const stopBtn = document.getElementById('stopBtn');
  const clearBtn = document.getElementById('clearBtn');
  const messagesEl = document.getElementById('messages');
  const contextChipsEl = document.getElementById('contextChips');
  const markedChipsEl = document.getElementById('markedChips');
  const promptInput = document.getElementById('promptInput');
  const sendBtn = document.getElementById('sendBtn');

  let isStreaming = false;
  let currentAssistantBody = null;
  let currentAssistantBuffer = '';
  let currentFileName = '';
  let currentErrorCount = 0;
  let markedSections = [];

  function renderChips() {
    contextChipsEl.innerHTML = '';
    if (currentFileName) {
      const fileChip = document.createElement('span');
      fileChip.className = 'chip';
      fileChip.textContent = currentFileName;
      contextChipsEl.appendChild(fileChip);
    }
    if (currentErrorCount > 0) {
      const errChip = document.createElement('span');
      errChip.className = 'chip error-chip';
      errChip.textContent = `${currentErrorCount} error${currentErrorCount === 1 ? '' : 's'}`;
      contextChipsEl.appendChild(errChip);
    }
    markedChipsEl.innerHTML = '';
    for (const sec of markedSections) {
      const chip = document.createElement('span');
      chip.className = 'chip marked-chip';
      chip.textContent = sec.label;

      const removeBtn = document.createElement('button');
      removeBtn.className = 'chip-remove';
      removeBtn.textContent = '×';
      removeBtn.title = 'Remove marked section';
      removeBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'removeMarkedSection', id: sec.id });
      });

      chip.appendChild(removeBtn);
      markedChipsEl.appendChild(chip);
    }
  }

  function setStreaming(active) {
    isStreaming = active;
    stopBtn.disabled = !active;
    sendBtn.disabled = active;
  }

  function clearEmptyState() {
    const empty = messagesEl.querySelector('.empty-state');
    if (empty) {
      empty.remove();
    }
  }

  function appendMessage(role, text, isError) {
    clearEmptyState();
    const wrapper = document.createElement('div');
    wrapper.className = `message ${role}${isError ? ' error' : ''}`;

    const roleLabel = document.createElement('div');
    roleLabel.className = 'message-role';
    roleLabel.textContent = role === 'user' ? 'You' : isError ? 'Error' : 'OmniCode AI';

    const body = document.createElement('div');
    body.className = 'message-body';
    renderMarkdownInto(body, text);

    wrapper.appendChild(roleLabel);
    wrapper.appendChild(body);
    messagesEl.appendChild(wrapper);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return body;
  }

  function renderMarkdownInto(container, markdown) {
    container.innerHTML = '';
    const fenceRegex = /```([a-zA-Z0-9_-]*)(?:\r?\n|\s+)([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    while ((match = fenceRegex.exec(markdown)) !== null) {
      if (match.index > lastIndex) {
        appendProse(container, markdown.slice(lastIndex, match.index));
      }
      appendCodeBlock(container, match[1] || 'text', match[2]);
      lastIndex = fenceRegex.lastIndex;
    }

    if (lastIndex < markdown.length) {
      appendProse(container, markdown.slice(lastIndex));
    }
  }

  function appendProse(container, text) {
    const paragraphs = text.split(/\n{2,}/);
    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (!trimmed) continue;
      const p = document.createElement('p');
      p.style.margin = '4px 0';
      const parts = trimmed.split(/(`[^`]+`)/g);
      for (const part of parts) {
        if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
          const code = document.createElement('code');
          code.className = 'inline-code';
          code.textContent = part.slice(1, -1);
          p.appendChild(code);
        } else {
          p.appendChild(document.createTextNode(part));
        }
      }
      container.appendChild(p);
    }
  }

  function appendCodeBlock(container, lang, codeText) {
    const block = document.createElement('div');
    block.className = 'code-block';

    const header = document.createElement('div');
    header.className = 'code-header';

    const langSpan = document.createElement('span');
    langSpan.textContent = lang;

    const actions = document.createElement('div');
    actions.className = 'code-actions';

    const copyBtn = document.createElement('button');
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'copyCode', code: codeText });
    });

    const insertBtn = document.createElement('button');
    insertBtn.textContent = 'Insert';
    insertBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'insertCode', code: codeText });
    });

    const diffBtn = document.createElement('button');
    diffBtn.textContent = 'Apply Diff';
    diffBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'applyDiff', code: codeText });
    });

    const createFileBtn = document.createElement('button');
    createFileBtn.textContent = 'Create File';
    createFileBtn.addEventListener('click', () => {
      vscode.postMessage({ type: 'createFile', code: codeText, lang: lang });
    });

    actions.appendChild(copyBtn);
    actions.appendChild(insertBtn);
    actions.appendChild(diffBtn);
    actions.appendChild(createFileBtn);

    header.appendChild(langSpan);
    header.appendChild(actions);

    const pre = document.createElement('pre');
    const codeEl = document.createElement('code');
    codeEl.textContent = codeText;
    pre.appendChild(codeEl);

    block.appendChild(header);
    block.appendChild(pre);
    container.appendChild(block);
  }

  function sendPrompt() {
    const text = promptInput.value.trim();
    if (!text || isStreaming) return;
    promptInput.value = '';
    vscode.postMessage({
      type: 'sendPrompt',
      prompt: text,
      provider: providerSelect.value,
      model: modelSelect.value,
    });
  }

  sendBtn.addEventListener('click', sendPrompt);
  promptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendPrompt();
    }
  });

  providerSelect.addEventListener('change', () => {
    vscode.postMessage({ type: 'changeProvider', provider: providerSelect.value });
  });

  modelSelect.addEventListener('change', () => {
    vscode.postMessage({ type: 'changeModel', model: modelSelect.value });
  });

  refreshModelsBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'refreshModels', provider: providerSelect.value });
  });

  stopBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'stop' });
  });

  clearBtn.addEventListener('click', () => {
    messagesEl.innerHTML =
      '<div class="empty-state">Ask OmniCode AI to generate code, debug errors, or explain your current file. Active file context and diagnostics are attached automatically.</div>';
    vscode.postMessage({ type: 'clearChat' });
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    switch (msg.type) {
      case 'state': {
        providerSelect.value = msg.provider;
        modelSelect.innerHTML = '';
        const models = msg.models && msg.models.length ? msg.models : [msg.model];
        for (const m of models) {
          const opt = document.createElement('option');
          opt.value = m;
          opt.textContent = m;
          if (m === msg.model) opt.selected = true;
          modelSelect.appendChild(opt);
        }
        break;
      }
      case 'context': {
        currentFileName = msg.fileName || '';
        currentErrorCount = msg.errorCount || 0;
        renderChips();
        break;
      }
      case 'markedSections': {
        markedSections = msg.sections || [];
        renderChips();
        break;
      }
      case 'focusInput': {
        promptInput.focus();
        break;
      }
      case 'insertPromptRef': {
        const ref = `${msg.ref} `;
        const start = promptInput.selectionStart ?? promptInput.value.length;
        const end = promptInput.selectionEnd ?? promptInput.value.length;
        promptInput.value =
          promptInput.value.slice(0, start) +
          ref +
          promptInput.value.slice(end);
        promptInput.selectionStart = promptInput.selectionEnd =
          start + ref.length;
        promptInput.focus();
        break;
      }
      case 'userMessage': {
        appendMessage('user', msg.text, false);
        break;
      }
      case 'streamStart': {
        setStreaming(true);
        currentAssistantBuffer = '';
        currentAssistantBody = appendMessage('assistant', 'Thinking...', false);
        break;
      }
      case 'streamToken': {
        if (currentAssistantBody) {
          currentAssistantBuffer += msg.token;
          renderMarkdownInto(currentAssistantBody, currentAssistantBuffer);
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
        break;
      }
      case 'streamEnd': {
        setStreaming(false);
        if (currentAssistantBody && /###\s*`?[a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+`?/.test(currentAssistantBuffer)) {
          const details = document.createElement('details');
          const summary = document.createElement('summary');
          summary.textContent = 'View generated file diff / source';
          summary.style.cursor = 'pointer';
          summary.style.fontSize = '11px';
          summary.style.color = 'var(--vscode-descriptionForeground)';
          details.appendChild(summary);
          while (currentAssistantBody.firstChild) {
            details.appendChild(currentAssistantBody.firstChild);
          }
          currentAssistantBody.appendChild(details);
        }
        currentAssistantBody = null;
        break;
      }
      case 'actionLog': {
        clearEmptyState();
        const row = document.createElement('div');
        row.className = `action-item${msg.isError ? ' action-error' : ''}`;

        const verb = document.createElement('span');
        verb.className = 'action-verb';
        verb.textContent = msg.verb;

        const file = document.createElement('span');
        file.className = 'action-file';
        file.textContent = msg.file;

        row.appendChild(verb);
        row.appendChild(file);

        if (msg.detail) {
          const detail = document.createElement('span');
          detail.className = 'action-detail';
          detail.textContent = msg.detail;
          row.appendChild(detail);
        }

        messagesEl.appendChild(row);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        break;
      }
      case 'streamError': {
        setStreaming(false);
        if (currentAssistantBody && !currentAssistantBuffer) {
          currentAssistantBody.parentElement.remove();
        }
        currentAssistantBody = null;
        appendMessage('assistant', msg.error, true);
        break;
      }
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
