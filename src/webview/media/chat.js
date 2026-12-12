(function () {
  // @ts-ignore
  const vscode = acquireVsCodeApi();

  const providerSelect = document.getElementById('providerSelect');
  const modeSelect = document.getElementById('modeSelect');
  const modelSelect = document.getElementById('modelSelect');
  const refreshModelsBtn = document.getElementById('refreshModelsBtn');
  const apiKeysBtn = document.getElementById('apiKeysBtn');
  const attachBtn = document.getElementById('attachBtn');
  const stopBtn = document.getElementById('stopBtn');
  const clearBtn = document.getElementById('clearBtn');
  const historyBtn = document.getElementById('historyBtn');
  const activeSessionTitle = document.getElementById('activeSessionTitle');
  const sessionsPanel = document.getElementById('sessionsPanel');
  const sessionsList = document.getElementById('sessionsList');
  const closeSessionsBtn = document.getElementById('closeSessionsBtn');
  const newSessionBtn = document.getElementById('newSessionBtn');
  const messagesEl = document.getElementById('messages');
  const focusBanner = document.getElementById('focusBanner');
  const focusText = document.getElementById('focusText');
  const stepsPanel = document.getElementById('stepsPanel');
  const stepsSummary = document.getElementById('stepsSummary');
  const stepsList = document.getElementById('stepsList');
  const stagingBar = document.getElementById('stagingBar');
  const mcpBadge = document.getElementById('mcpBadge');
  const contextChipsEl = document.getElementById('contextChips');
  const markedChipsEl = document.getElementById('markedChips');
  const promptInput = document.getElementById('promptInput');
  const slashMenu = document.getElementById('slashMenu');
  const sendBtn = document.getElementById('sendBtn');

  const SLASH_COMMANDS = [
    { cmd: '/plan', desc: 'Switch to Planning mode and draft plan' },
    { cmd: '/fix', desc: 'Find and fix active workspace errors' },
    { cmd: '/test', desc: 'Generate unit tests for active file' },
    { cmd: '/compact', desc: 'Summarize and compact chat history' },
    { cmd: '/clear', desc: 'Start a fresh chat session' },
  ];

  let isStreaming = false;
  let currentAssistantBody = null;
  let currentAssistantBuffer = '';
  let currentFileName = '';
  let currentErrorCount = 0;
  let markedSections = [];
  let workspaceFiles = [];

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
      removeBtn.title = 'Remove';
      removeBtn.addEventListener('click', () => {
        vscode.postMessage({ type: 'removeMarkedSection', id: sec.id });
      });

      chip.appendChild(removeBtn);
      markedChipsEl.appendChild(chip);
    }
  }

  function setStreaming(active) {
    isStreaming = active;
    stopBtn.classList.toggle('hidden', !active);
    sendBtn.classList.toggle('hidden', active);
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
    const text = (promptInput.innerText || promptInput.textContent || '').trim();
    if (!text || isStreaming) return;
    slashMenu.classList.add('hidden');
    promptInput.innerHTML = '';

    if (text === '/clear') {
      vscode.postMessage({ type: 'newSession' });
      return;
    }
    if (text.startsWith('/plan')) {
      modeSelect.value = 'planning';
      vscode.postMessage({ type: 'changeMode', mode: 'planning' });
      const rest = text.replace(/^\/plan\s*/, '').trim();
      if (!rest) return;
      vscode.postMessage({ type: 'sendPrompt', prompt: rest });
      return;
    }
    if (text === '/compact') {
      vscode.postMessage({
        type: 'sendPrompt',
        prompt: 'Summarize our conversation so far into concise bullet points so we can continue cleanly.',
      });
      return;
    }
    const expanded =
      text === '/fix'
        ? 'Check diagnostics and fix all errors in the active file.'
        : text === '/test'
        ? 'Generate comprehensive unit tests for the active file.'
        : text;

    vscode.postMessage({
      type: 'sendPrompt',
      prompt: expanded,
      provider: providerSelect.value,
      model: modelSelect.value,
    });
  }

  promptInput.addEventListener('input', () => {
    const val = (promptInput.innerText || promptInput.textContent || '').trimStart();
    if (val.startsWith('/') && !val.includes('\n') && !val.includes(' ')) {
      const matches = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(val.toLowerCase()));
      if (matches.length > 0) {
        slashMenu.innerHTML = '';
        for (const m of matches) {
          const item = document.createElement('div');
          item.className = 'slash-item';
          item.innerHTML = `<span class="slash-cmd">${m.cmd}</span><span class="slash-desc">${m.desc}</span>`;
          item.addEventListener('click', () => {
            promptInput.textContent = m.cmd + ' ';
            slashMenu.classList.add('hidden');
            promptInput.focus();
          });
          slashMenu.appendChild(item);
        }
        slashMenu.classList.remove('hidden');
        return;
      }
    }

    const atMatch = val.match(/(?:^|\s)@([^\s]*)$/);
    if (atMatch) {
      const needle = atMatch[1].toLowerCase();
      if (workspaceFiles.length === 0) {
        vscode.postMessage({ type: 'listWorkspaceFiles' });
      }
      const fileMatches = workspaceFiles
        .filter((f) => f.toLowerCase().includes(needle))
        .slice(0, 8);
      if (fileMatches.length > 0) {
        slashMenu.innerHTML = '';
        for (const f of fileMatches) {
          const item = document.createElement('div');
          item.className = 'slash-item';
          item.innerHTML = `<span class="slash-cmd">📄 ${f}</span>`;
          item.addEventListener('click', () => {
            // Remove the @needle typed text and attach the file as an inline badge
            const raw = (promptInput.innerText || promptInput.textContent || '');
            promptInput.textContent = raw.replace(/@[^\s]*$/, '');
            slashMenu.classList.add('hidden');
            vscode.postMessage({ type: 'attachRelativeFile', file: f });
          });
          slashMenu.appendChild(item);
        }
        slashMenu.classList.remove('hidden');
        return;
      }
    }

    slashMenu.classList.add('hidden');
  });

  sendBtn.addEventListener('click', sendPrompt);
  promptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendPrompt();
    }
  });

  attachBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'attachFiles' });
  });

  providerSelect.addEventListener('change', () => {
    vscode.postMessage({ type: 'changeProvider', provider: providerSelect.value });
  });

  modeSelect.addEventListener('change', () => {
    vscode.postMessage({ type: 'changeMode', mode: modeSelect.value });
  });

  modelSelect.addEventListener('change', () => {
    vscode.postMessage({ type: 'changeModel', model: modelSelect.value });
  });

  refreshModelsBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'refreshModels', provider: providerSelect.value });
  });

  apiKeysBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'manageApiKeys' });
  });

  stopBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'stop' });
  });

  clearBtn.addEventListener('click', () => {
    messagesEl.innerHTML =
      '<div class="empty-state"><strong>OmniCode AI</strong><br />Ask anything, press <code>Ctrl+L</code> to mark code, or drag &amp; drop / click <code>+</code> to attach files &amp; folders.</div>';
    vscode.postMessage({ type: 'clearChat' });
  });

  historyBtn.addEventListener('click', () => {
    sessionsPanel.classList.toggle('hidden');
  });

  closeSessionsBtn.addEventListener('click', () => {
    sessionsPanel.classList.add('hidden');
  });

  newSessionBtn.addEventListener('click', () => {
    sessionsPanel.classList.add('hidden');
    vscode.postMessage({ type: 'newSession' });
  });

  function extractDroppedUris(dataTransfer) {
    const uris = [];
    if (!dataTransfer) return uris;

    const uriKeys = ['text/uri-list', 'application/vnd.code.uri-list'];
    for (const key of uriKeys) {
      const val = dataTransfer.getData(key);
      if (val) {
        for (const line of val.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (trimmed && !trimmed.startsWith('#')) {
            uris.push(trimmed);
          }
        }
      }
    }

    if (uris.length === 0) {
      for (const jsonKey of ['resourceurls', 'codefiles']) {
        const rawJson = dataTransfer.getData(jsonKey);
        if (rawJson) {
          try {
            const parsed = JSON.parse(rawJson);
            if (Array.isArray(parsed)) {
              for (const u of parsed) {
                if (typeof u === 'string') {
                  uris.push(u);
                } else if (u && typeof u === 'object') {
                  const candidate =
                    u.resource?.external ||
                    u.resource?.path ||
                    u.resource?.fsPath ||
                    u.fsPath ||
                    u.path;
                  if (typeof candidate === 'string') {
                    uris.push(candidate);
                  }
                }
              }
            }
          } catch {
            // Ignore malformed JSON
          }
        }
        if (uris.length > 0) break;
      }
    }

    if (uris.length === 0 && dataTransfer.files && dataTransfer.files.length > 0) {
      for (const file of dataTransfer.files) {
        if (file.path) {
          uris.push(file.path);
        }
      }
    }

    if (uris.length === 0) {
      const plain = dataTransfer.getData('text/plain');
      if (plain && (plain.startsWith('file://') || /^[a-zA-Z]:[\\/]/.test(plain) || plain.startsWith('/'))) {
        for (const line of plain.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (trimmed) uris.push(trimmed);
        }
      }
    }

    return uris;
  }

  window.addEventListener(
    'dragenter',
    (e) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
      document.body.classList.add('drag-over');
    },
    true
  );

  window.addEventListener(
    'dragover',
    (e) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
      document.body.classList.add('drag-over');
    },
    true
  );

  window.addEventListener(
    'dragleave',
    (e) => {
      if (e.relatedTarget === null) {
        document.body.classList.remove('drag-over');
      }
    },
    true
  );

  window.addEventListener(
    'drop',
    async (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.body.classList.remove('drag-over');
      const uris = extractDroppedUris(e.dataTransfer);
      if (uris.length > 0) {
        vscode.postMessage({ type: 'dropResources', uris });
        return;
      }
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        const inlineFiles = [];
        for (const file of e.dataTransfer.files) {
          if (file.size <= 100_000) {
            try {
              const content = await file.text();
              inlineFiles.push({ name: file.name, content });
            } catch {
              // Ignore unreadable file
            }
          }
        }
        if (inlineFiles.length > 0) {
          vscode.postMessage({ type: 'dropInlineFiles', files: inlineFiles });
        }
      }
    },
    true
  );

  window.addEventListener('message', (event) => {
    const msg = event.data;
    switch (msg.type) {
      case 'state': {
        providerSelect.value = msg.provider;
        modelSelect.innerHTML = '';
        const models = msg.models || [];
        if (models.length === 0) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent =
            msg.provider === 'ollama'
              ? 'No local models found'
              : 'Set API key (⚙) & refresh (↻)';
          modelSelect.appendChild(opt);
        } else {
          for (const m of models) {
            const opt = document.createElement('option');
            opt.value = m;
            opt.textContent = m;
            if (m === msg.model) opt.selected = true;
            modelSelect.appendChild(opt);
          }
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
      case 'workspaceFilesList': {
        workspaceFiles = msg.files || [];
        break;
      }
      case 'insertPromptRef': {
        const refs = String(msg.ref || '').trim().split(/\s+/).filter(Boolean);
        for (const r of refs) {
          const badge = document.createElement('span');
          badge.className = 'inline-mention';
          badge.contentEditable = 'false';
          badge.textContent = r.replace(/^@/, '📄 ');
          promptInput.appendChild(badge);
          promptInput.appendChild(document.createTextNode(' '));
        }
        promptInput.focus();
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(promptInput);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        }
        break;
      }
      case 'sessions': {
        sessionsList.innerHTML = '';
        for (const s of msg.sessions || []) {
          if (s.id === msg.activeSessionId) {
            activeSessionTitle.textContent = s.title;
          }

          const row = document.createElement('div');
          row.className = `session-row${s.id === msg.activeSessionId ? ' active' : ''}`;

          const title = document.createElement('span');
          title.className = 'session-title';
          title.textContent = s.title;

          const meta = document.createElement('span');
          meta.className = 'session-meta';
          meta.textContent = `${s.count || 0}`;

          const delBtn = document.createElement('button');
          delBtn.className = 'session-delete';
          delBtn.textContent = '×';
          delBtn.title = 'Delete session';
          delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            vscode.postMessage({ type: 'deleteSession', id: s.id });
          });

          row.addEventListener('click', () => {
            sessionsPanel.classList.add('hidden');
            vscode.postMessage({ type: 'switchSession', id: s.id });
          });

          row.appendChild(title);
          row.appendChild(meta);
          row.appendChild(delBtn);
          sessionsList.appendChild(row);
        }
        break;
      }
      case 'loadSessionMessages': {
        messagesEl.innerHTML = '';
        const list = msg.messages || [];
        if (list.length === 0) {
          messagesEl.innerHTML =
            '<div class="empty-state"><strong>OmniCode AI</strong><br />Ask anything, press <code>Ctrl+L</code> to mark code, or drag &amp; drop / click <code>+</code> to attach files &amp; folders.</div>';
        } else {
          for (const m of list) {
            const displayText =
              m.role === 'user' ? m.content.split('\n\n---\nActive Editor Context:')[0] : m.content;
            appendMessage(m.role, displayText, false);
          }
        }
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
      case 'focusStatus': {
        if (msg.active && msg.text) {
          focusText.textContent = msg.text;
          focusBanner.classList.remove('hidden');
        } else {
          focusBanner.classList.add('hidden');
        }
        break;
      }
      case 'toolStart': {
        clearEmptyState();
        const details = document.createElement('details');
        details.className = 'tool-card';
        details.dataset.toolId = msg.id;

        const summary = document.createElement('summary');
        const label = document.createElement('span');
        label.textContent = `⏳ ${msg.summary || msg.name}`;
        const status = document.createElement('span');
        status.className = 'action-detail';
        status.textContent = 'Running...';

        summary.appendChild(label);
        summary.appendChild(status);
        details.appendChild(summary);
        messagesEl.appendChild(details);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        break;
      }
      case 'toolEnd': {
        const card = messagesEl.querySelector(`.tool-card[data-tool-id="${msg.id}"]`);
        if (card) {
          const summary = card.querySelector('summary');
          if (summary) {
            const spans = summary.querySelectorAll('span');
            if (spans[0]) {
              spans[0].textContent = `${msg.isError ? '✕' : '✓'} ${spans[0].textContent.replace(/^⏳\s*/, '')}`;
            }
            if (spans[1]) {
              spans[1].textContent = `${msg.durationMs}ms`;
            }
          }
          if (msg.outputPreview) {
            const pre = document.createElement('pre');
            pre.textContent = msg.outputPreview;
            card.appendChild(pre);
          }
        }
        break;
      }
      case 'approvalRequest': {
        clearEmptyState();
        const card = document.createElement('div');
        card.className = 'approval-card';

        const title = document.createElement('div');
        title.style.fontWeight = '600';
        title.style.fontSize = '12px';
        title.textContent = msg.title || 'Approval Required';

        const cmd = document.createElement('div');
        cmd.className = 'approval-cmd';
        cmd.textContent = msg.command;

        const actions = document.createElement('div');
        actions.className = 'approval-actions';

        const approveBtn = document.createElement('button');
        approveBtn.className = 'approve-btn';
        approveBtn.textContent = 'Approve';

        const denyBtn = document.createElement('button');
        denyBtn.className = 'deny-btn';
        denyBtn.textContent = 'Deny';

        const resolve = (approved) => {
          approveBtn.disabled = true;
          denyBtn.disabled = true;
          actions.innerHTML = `<span class="action-detail">${approved ? '✓ Approved' : '✕ Denied'}</span>`;
          vscode.postMessage({ type: 'approvalResponse', id: msg.id, approved });
        };

        approveBtn.addEventListener('click', () => resolve(true));
        denyBtn.addEventListener('click', () => resolve(false));

        actions.appendChild(approveBtn);
        actions.appendChild(denyBtn);
        card.appendChild(title);
        card.appendChild(cmd);
        card.appendChild(actions);
        messagesEl.appendChild(card);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        break;
      }
      case 'stepsUpdate': {
        const steps = msg.steps || [];
        if (steps.length === 0) {
          stepsPanel.classList.add('hidden');
          break;
        }
        stepsPanel.classList.remove('hidden');
        const doneCount = steps.filter((s) => s.status === 'done').length;
        stepsSummary.textContent = `Task Progress (${doneCount}/${steps.length})`;
        stepsList.innerHTML = '';
        const iconMap = {
          pending: '○',
          in_progress: '◉',
          done: '✓',
          failed: '✕',
        };
        for (const s of steps) {
          const row = document.createElement('div');
          row.className = `step-row step-${s.status}`;
          row.textContent = `${iconMap[s.status] || '○'} ${s.title}`;
          stepsList.appendChild(row);
        }
        break;
      }
      case 'artifactCard': {
        clearEmptyState();
        const card = document.createElement('div');
        card.className = 'artifact-card';

        const title = document.createElement('span');
        title.className = 'artifact-title';
        title.textContent = `📄 ${msg.name}`;

        const actions = document.createElement('div');
        actions.className = 'artifact-actions';

        const openBtn = document.createElement('button');
        openBtn.className = 'deny-btn';
        openBtn.textContent = 'Open';
        openBtn.addEventListener('click', () => {
          vscode.postMessage({ type: 'openArtifact', filePath: msg.filePath });
        });
        actions.appendChild(openBtn);

        if (msg.requiresApproval) {
          const proceedBtn = document.createElement('button');
          proceedBtn.className = 'approve-btn';
          proceedBtn.textContent = 'Proceed';
          proceedBtn.addEventListener('click', () => {
            proceedBtn.disabled = true;
            proceedBtn.textContent = 'Proceeding...';
            modeSelect.value = 'fast';
            vscode.postMessage({ type: 'approvePlan' });
          });
          actions.appendChild(proceedBtn);
        }

        card.appendChild(title);
        card.appendChild(actions);
        messagesEl.appendChild(card);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        break;
      }
      case 'stagingUpdate': {
        const files = msg.files || [];
        if (files.length === 0) {
          stagingBar.classList.add('hidden');
          stagingBar.innerHTML = '';
          break;
        }
        stagingBar.classList.remove('hidden');
        stagingBar.innerHTML = '';

        const header = document.createElement('div');
        header.className = 'staging-header';
        const title = document.createElement('span');
        title.textContent = `${files.length} file${files.length === 1 ? '' : 's'} changed`;

        const actions = document.createElement('div');
        actions.className = 'staging-actions';
        const acceptBtn = document.createElement('button');
        acceptBtn.className = 'approve-btn';
        acceptBtn.textContent = 'Accept All';
        acceptBtn.addEventListener('click', () => {
          vscode.postMessage({ type: 'acceptAllChanges' });
        });

        const rejectBtn = document.createElement('button');
        rejectBtn.className = 'deny-btn';
        rejectBtn.textContent = 'Reject All';
        rejectBtn.addEventListener('click', () => {
          vscode.postMessage({ type: 'rejectAllChanges' });
        });

        actions.appendChild(acceptBtn);
        actions.appendChild(rejectBtn);
        header.appendChild(title);
        header.appendChild(actions);
        stagingBar.appendChild(header);

        const list = document.createElement('div');
        list.className = 'staging-files';
        for (const f of files) {
          const row = document.createElement('div');
          row.className = 'staging-file-row';
          row.innerHTML = `<span>${f.relativePath}</span><span class="staging-delta"><span class="diff-add">+${f.addedLines}</span> <span class="diff-del">-${f.removedLines}</span></span>`;
          row.addEventListener('click', () => {
            vscode.postMessage({ type: 'openChangedFile', fullPath: f.fullPath });
          });
          list.appendChild(row);
        }
        stagingBar.appendChild(list);
        break;
      }
      case 'terminalOutput': {
        clearEmptyState();
        let card = messagesEl.querySelector(`.tool-card[data-term-id="${msg.id}"]`);
        if (!card) {
          card = document.createElement('details');
          card.className = 'tool-card';
          card.dataset.termId = msg.id;
          card.open = true;

          const summary = document.createElement('summary');
          summary.innerHTML = `<span>💻 ${msg.command}</span><span class="action-detail">Running...</span>`;
          const pre = document.createElement('pre');
          card.appendChild(summary);
          card.appendChild(pre);
          messagesEl.appendChild(card);
        }
        const pre = card.querySelector('pre');
        if (pre && msg.chunk) {
          pre.textContent += msg.chunk;
        }
        if (msg.done) {
          const status = card.querySelector('.action-detail');
          if (status) {
            status.textContent = `exit ${msg.exitCode}`;
          }
        }
        messagesEl.scrollTop = messagesEl.scrollHeight;
        break;
      }
      case 'mcpStatus': {
        if (msg.tools > 0) {
          mcpBadge.textContent = `MCP: ${msg.tools}`;
          mcpBadge.classList.remove('hidden');
        } else {
          mcpBadge.classList.add('hidden');
        }
        break;
      }
      case 'subagentStatus': {
        clearEmptyState();
        let card = messagesEl.querySelector(`.tool-card[data-subagent-id="${msg.id}"]`);
        if (!card) {
          card = document.createElement('details');
          card.className = 'tool-card';
          card.dataset.subagentId = msg.id;

          const summary = document.createElement('summary');
          summary.innerHTML = `<span>🤖 [${msg.role}] ${msg.task.slice(0, 60)}</span><span class="action-detail">Working...</span>`;
          card.appendChild(summary);
          messagesEl.appendChild(card);
        }
        const status = card.querySelector('.action-detail');
        if (status) {
          status.textContent =
            msg.status === 'working'
              ? 'Working...'
              : msg.status === 'completed'
              ? '✓ Done'
              : '✕ Failed';
        }
        if (msg.summary && !card.querySelector('pre')) {
          const pre = document.createElement('pre');
          pre.textContent = msg.summary;
          card.appendChild(pre);
        }
        messagesEl.scrollTop = messagesEl.scrollHeight;
        break;
      }
      case 'actionLog': {
        clearEmptyState();

        // Group consecutive actions into a single Antigravity-style collapsible group
        let group = messagesEl.lastElementChild;
        if (!group || !group.classList.contains('action-group')) {
          group = document.createElement('details');
          group.className = 'action-group';
          group.open = true;

          const summary = document.createElement('summary');
          summary.textContent = 'Agent activity';
          const list = document.createElement('div');
          list.className = 'action-group-list';
          group.appendChild(summary);
          group.appendChild(list);
          messagesEl.appendChild(group);
        }

        const list = group.querySelector('.action-group-list');
        const summary = group.querySelector('summary');

        const appendRow = (verbText, fileText, detailText) => {
          const row = document.createElement('div');
          row.className = 'ag-row';

          const verb = document.createElement('span');
          verb.className = 'ag-verb';
          verb.textContent = verbText === 'Updated' ? 'Edited' : verbText;

          const extMatch = fileText.match(/\.([a-zA-Z0-9]+)(?::|$)/);
          const ext = extMatch ? extMatch[1].toUpperCase() : '•';
          const extBadge = document.createElement('span');
          extBadge.className = 'ag-ext';
          extBadge.textContent = ext === 'CSS' ? '{}' : ext.slice(0, 4);

          const file = document.createElement('span');
          file.className = 'ag-file';
          file.textContent = fileText;

          row.appendChild(verb);
          row.appendChild(extBadge);
          row.appendChild(file);

          if (detailText) {
            const deltaMatch = detailText.match(/^\+(\d+)\s+-(\d+)$/);
            if (deltaMatch) {
              const addSpan = document.createElement('span');
              addSpan.className = 'diff-add';
              addSpan.textContent = `+${deltaMatch[1]}`;
              const delSpan = document.createElement('span');
              delSpan.className = 'diff-del';
              delSpan.textContent = `-${deltaMatch[2]}`;
              row.appendChild(addSpan);
              row.appendChild(delSpan);
            } else {
              const det = document.createElement('span');
              det.className = 'action-detail';
              det.textContent = detailText;
              row.appendChild(det);
            }
          }

          row.addEventListener('click', () => {
            vscode.postMessage({ type: 'openWorkspaceFile', file: fileText });
          });
          list.appendChild(row);
        };

        if (Array.isArray(msg.items) && msg.items.length > 0) {
          for (const itemText of msg.items) {
            appendRow(msg.verb, itemText, '');
          }
        } else {
          appendRow(msg.verb, msg.file, msg.detail || '');
        }

        const count = list.children.length;
        const verbs = Array.from(
          new Set(
            Array.from(list.querySelectorAll('.ag-verb')).map((el) =>
              el.textContent.toLowerCase()
            )
          )
        );
        summary.textContent = `${verbs.join(', ')} (${count} ${count === 1 ? 'step' : 'steps'})`;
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
