(function () {
  'use strict';

  const STORAGE_KEY = 'manhwa_translator_settings_v2';
  const TYPE_COLORS = {
    dialogue: '#38bdf8',
    narration: '#fbbf24',
    thinking: '#c084fc',
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return {
          ocrLang: 'eng',
          vision: {
            mode: 'local',
            provider: 'gemini',
            apiKey: '',
            baseUrl: 'https://api.openai.com/v1',
            model: 'gemini-2.5-flash',
          },
        };
      }
      const parsed = JSON.parse(raw);
      return {
        ocrLang: parsed.ocrLang || 'eng',
        vision: {
          mode: 'local',
          provider: 'gemini',
          apiKey: '',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gemini-2.5-flash',
          ...(parsed.vision || {}),
        },
      };
    } catch (_err) {
      return {
        ocrLang: 'eng',
        vision: {
          mode: 'local',
          provider: 'gemini',
          apiKey: '',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gemini-2.5-flash',
        },
      };
    }
  }

  const saved = loadSettings();

  const state = {
    pages: [],
    activePageId: null,
    selectedBoxId: null,
    tool: 'select',
    viewMode: 'translated',
    zoom: 1,
    inspectorTab: 'boxes',
    mobilePane: 'pages',
    showSfxDrawer: false,
    isDetecting: false,
    isExporting: false,
    lastExportInfo: null,
    ocrLang: saved.ocrLang,
    visionSettings: saved.vision,
    exportOptions: {
      matchOriginalSize: true,
      format: 'auto',
      maxSizeRatio: 1.0,
    },
    drag: null,
  };

  const $ = (id) => document.getElementById(id);

  const el = {
    app: $('app'),
    fileUploadPages: $('fileUploadPages'),
    fileUploadCleanSingle: $('fileUploadCleanSingle'),
    fileUploadCleanBatch: $('fileUploadCleanBatch'),
    fileUploadTranslated: $('fileUploadTranslated'),
    btnTopUpload: $('btnTopUpload'),
    btnDetectPage: $('btnDetectPage'),
    btnDetectAll: $('btnDetectAll'),
    btnExportPrompt: $('btnExportPrompt'),
    btnOpenBlend: $('btnOpenBlend'),
    btnOpenTranslated: $('btnOpenTranslated'),
    btnTopDownload: $('btnTopDownload'),
    btnOpenSettings: $('btnOpenSettings'),
    statusBanner: $('statusBanner'),
    statusText: $('statusText'),
    btnDismissStatus: $('btnDismissStatus'),
    mobilePagesCount: $('mobilePagesCount'),
    pagesCount: $('pagesCount'),
    btnSidebarAdd: $('btnSidebarAdd'),
    pageList: $('pageList'),
    workspace: $('workspace'),
    canvasSubbar: $('canvasSubbar'),
    selectViewMode: $('selectViewMode'),
    btnZoomOut: $('btnZoomOut'),
    btnZoomIn: $('btnZoomIn'),
    btnFitW: $('btnFitW'),
    btnFitPage: $('btnFitPage'),
    zoomLabel: $('zoomLabel'),
    canvasEmpty: $('canvasEmpty'),
    btnEmptyUpload: $('btnEmptyUpload'),
    btnEmptySample: $('btnEmptySample'),
    canvasViewport: $('canvasViewport'),
    canvasStage: $('canvasStage'),
    mainCanvas: $('mainCanvas'),
    overlayLayer: $('overlayLayer'),
    drawPreviewRect: $('drawPreviewRect'),
    tabBoxCount: $('tabBoxCount'),
    inspectorBody: $('inspectorBody'),
    modalPrompt: $('modalPrompt'),
    promptModalSubtitle: $('promptModalSubtitle'),
    promptStyleSelect: $('promptStyleSelect'),
    promptFormatSelect: $('promptFormatSelect'),
    customPromptWrap: $('customPromptWrap'),
    customPromptInput: $('customPromptInput'),
    promptPreviewArea: $('promptPreviewArea'),
    btnCopyPrompt: $('btnCopyPrompt'),
    btnDownloadPrompt: $('btnDownloadPrompt'),
    modalTranslated: $('modalTranslated'),
    btnPickTranslatedFile: $('btnPickTranslatedFile'),
    translatedMatchPill: $('translatedMatchPill'),
    translatedPasteArea: $('translatedPasteArea'),
    btnApplyTranslated: $('btnApplyTranslated'),
    modalSettings: $('modalSettings'),
    settingOcrLang: $('settingOcrLang'),
    settingVisionMode: $('settingVisionMode'),
    visionAiFields: $('visionAiFields'),
    settingProvider: $('settingProvider'),
    settingApiKey: $('settingApiKey'),
    settingModel: $('settingModel'),
    settingBaseUrlWrap: $('settingBaseUrlWrap'),
    settingBaseUrl: $('settingBaseUrl'),
    btnSaveSettings: $('btnSaveSettings'),
  };

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ocrLang: state.ocrLang, vision: state.visionSettings })
      );
    } catch (_err) {
      // ignore storage errors
    }
  }

  function getActivePage() {
    return state.pages.find((p) => p.id === state.activePageId) || null;
  }

  function getSelectedBox() {
    const page = getActivePage();
    if (!page) return null;
    return page.boxes.find((b) => b.id === state.selectedBoxId) || null;
  }

  function getTotalBoxes() {
    return state.pages.reduce((acc, p) => acc + p.boxes.length, 0);
  }

  function setStatus(msg) {
    if (!msg) {
      el.statusBanner.style.display = 'none';
      el.statusText.textContent = '';
      return;
    }
    el.statusBanner.style.display = 'flex';
    el.statusText.textContent = msg;
  }

  function setMobilePane(pane) {
    state.mobilePane = pane;
    el.workspace.classList.remove('mobile-show-pages', 'mobile-show-canvas', 'mobile-show-inspector');
    el.workspace.classList.add(`mobile-show-${pane}`);
    document.querySelectorAll('.mobile-pane-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-pane') === pane);
    });
    if (pane === 'canvas' && getActivePage()) {
      setTimeout(() => {
        autoFitCanvas();
        renderCanvasAndOverlays();
      }, 30);
    }
  }

  function setInspectorTab(tab) {
    state.inspectorTab = tab;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
    });
    renderInspector();
  }

  function setTool(tool) {
    state.tool = tool;
    document.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-tool') === tool);
    });
    el.canvasViewport.classList.remove('tool-select', 'tool-draw', 'tool-pan');
    el.canvasViewport.classList.add(`tool-${tool}`);
  }

  function updateHeaderButtons() {
    const page = getActivePage();
    const total = getTotalBoxes();
    el.pagesCount.textContent = String(state.pages.length);
    el.mobilePagesCount.textContent = String(state.pages.length);
    el.tabBoxCount.textContent = String(page ? page.boxes.length : 0);

    el.btnDetectPage.disabled = !page || state.isDetecting;
    el.btnDetectPage.querySelector('span').textContent = state.isDetecting ? 'Scanning...' : '1. Detect Text';

    if (state.pages.length > 1) {
      el.btnDetectAll.style.display = 'inline-flex';
      el.btnDetectAll.disabled = state.isDetecting;
      el.btnDetectAll.querySelector('span').textContent = `Detect All (${state.pages.length})`;
    } else {
      el.btnDetectAll.style.display = 'none';
    }

    el.btnExportPrompt.disabled = total === 0;
    el.btnExportPrompt.querySelector('span').textContent = `2. Prompt + Text (${total})`;
    el.btnOpenBlend.disabled = !page;
    el.btnOpenTranslated.disabled = total === 0;
    el.btnTopDownload.disabled = !page || state.isExporting;
    el.btnTopDownload.querySelector('span').textContent = state.isExporting ? 'Saving...' : '5. Download';
  }

  function renderPageList() {
    if (state.pages.length === 0) {
      el.pageList.innerHTML = `
        <div class="empty-sidebar">
          <p>No images uploaded yet.</p>
          <button id="btnEmptySidebarUpload" type="button" class="btn-outline">Upload Comic Pages</button>
          <button id="btnEmptySidebarSample" type="button" class="btn-ghost-sm">Try Sample Page</button>
        </div>
      `;
      $('btnEmptySidebarUpload').addEventListener('click', () => el.fileUploadPages.click());
      $('btnEmptySidebarSample').addEventListener('click', handleLoadSample);
      return;
    }

    el.pageList.innerHTML = state.pages
      .map((page, idx) => {
        const isActive = page.id === state.activePageId;
        const translatedCount = page.boxes.filter((b) => String(b.translatedText || '').trim()).length;
        return `
          <div class="page-card ${isActive ? 'active' : ''}" data-page-id="${page.id}">
            <img src="${page.originalUrl}" alt="${escapeHtml(page.name)}" class="page-thumb" />
            <div class="page-meta">
              <div class="page-name" title="${escapeHtml(page.name)}">#${idx + 1} ${escapeHtml(page.name)}</div>
              <div class="page-stats">
                <span>${page.width}×${page.height}</span>
                <span>•</span>
                <span>${window.MTRender.formatBytes(page.originalBytes)}</span>
              </div>
              <div class="page-badges">
                <span class="mini-badge">${translatedCount}/${page.boxes.length} boxes</span>
                ${page.cleanUrl ? '<span class="mini-badge blend-ok">Blend</span>' : ''}
              </div>
            </div>
            <button type="button" class="icon-btn danger-hover" data-delete-page="${page.id}" title="Remove page">&times;</button>
          </div>
        `;
      })
      .join('');

    el.pageList.querySelectorAll('[data-page-id]').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.getAttribute('data-page-id');
        state.activePageId = id;
        state.selectedBoxId = null;
        state.lastExportInfo = null;
        setMobilePane('canvas');
        autoFitCanvas();
        renderAll();
      });
    });

    el.pageList.querySelectorAll('[data-delete-page]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleDeletePage(btn.getAttribute('data-delete-page'));
      });
    });
  }

  function autoFitCanvas(mode) {
    const page = getActivePage();
    if (!page) return;
    const availW = Math.max(240, (el.canvasViewport.clientWidth || window.innerWidth - 40) - 44);
    const availH = Math.max(240, (el.canvasViewport.clientHeight || window.innerHeight - 180) - 44);

    let scale;
    if (mode === 'width' || (!mode && page.height > page.width * 1.9)) {
      scale = availW / page.width;
    } else if (mode === 'page') {
      scale = Math.min(availW / page.width, availH / page.height);
    } else {
      scale = Math.min(availW / page.width, availH / page.height);
    }
    state.zoom = Math.min(1.5, Math.max(0.12, Number(scale.toFixed(3))));
  }

  function applyCanvasDisplaySize() {
    const page = getActivePage();
    if (!page) return;
    const displayW = Math.round(page.width * state.zoom);
    const displayH = Math.round(page.height * state.zoom);
    el.canvasStage.style.width = `${displayW}px`;
    el.canvasStage.style.height = `${displayH}px`;
    el.mainCanvas.style.width = `${displayW}px`;
    el.mainCanvas.style.height = `${displayH}px`;
    el.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function renderOverlays() {
    const page = getActivePage();
    if (!page) {
      el.overlayLayer.innerHTML = '';
      return;
    }

    const z = state.zoom;
    el.overlayLayer.innerHTML = page.boxes
      .map((box) => {
        const isSelected = box.id === state.selectedBoxId;
        const color = TYPE_COLORS[box.type] || '#38bdf8';
        const handles = isSelected
          ? ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w']
              .map((h) => `<div class="resize-handle handle-${h}" data-handle="${h}"></div>`)
              .join('')
          : '';
        const deleteBtn = isSelected
          ? `<button type="button" class="box-quick-delete" data-quick-del="${box.id}" title="Remove box">&times;</button>`
          : '';

        return `
          <div
            class="overlay-box ${isSelected ? 'selected' : ''}"
            data-box-id="${box.id}"
            style="left:${box.x * z}px;top:${box.y * z}px;width:${box.width * z}px;height:${box.height * z}px;border-color:${color};"
          >
            <span class="box-badge" style="background:${color};">${escapeHtml(box.code)}</span>
            ${deleteBtn}
            ${handles}
          </div>
        `;
      })
      .join('');

    el.overlayLayer.querySelectorAll('[data-quick-del]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleDeleteBox(btn.getAttribute('data-quick-del'));
      });
    });

    el.overlayLayer.querySelectorAll('.overlay-box').forEach((boxEl) => {
      const boxId = boxEl.getAttribute('data-box-id');
      boxEl.addEventListener('pointerdown', (e) => {
        if (state.tool !== 'select') return;
        const handleEl = e.target.closest('[data-handle]');
        e.stopPropagation();

        if (state.selectedBoxId !== boxId) {
          state.selectedBoxId = boxId;
          state.inspectorTab = 'boxes';
          renderOverlays();
          renderInspector();
          document.querySelectorAll('.tab-btn').forEach((b) => {
            b.classList.toggle('active', b.getAttribute('data-tab') === 'boxes');
          });
        }

        const activePage = getActivePage();
        const targetBox = activePage && activePage.boxes.find((b) => b.id === boxId);
        if (!targetBox) return;
        const pt = clientToImageCoords(e.clientX, e.clientY);

        if (handleEl) {
          state.drag = {
            kind: 'resize',
            boxId,
            handle: handleEl.getAttribute('data-handle'),
            startX: pt.x,
            startY: pt.y,
            origBox: { x: targetBox.x, y: targetBox.y, width: targetBox.width, height: targetBox.height },
          };
        } else {
          state.drag = {
            kind: 'move',
            boxId,
            startX: pt.x,
            startY: pt.y,
            origX: targetBox.x,
            origY: targetBox.y,
          };
        }
      });
    });
  }

  async function renderCanvasOnly() {
    const page = getActivePage();
    if (!page) return;
    try {
      await window.MTRender.renderPageToCanvas(el.mainCanvas, page, state.viewMode);
    } catch (err) {
      setStatus(`Render error: ${err instanceof Error ? err.message : 'Failed to draw canvas'}`);
    }
  }

  function renderCanvasAndOverlays() {
    const page = getActivePage();
    if (!page) {
      el.canvasSubbar.style.display = 'none';
      el.canvasViewport.style.display = 'none';
      el.canvasEmpty.style.display = 'flex';
      return;
    }

    el.canvasEmpty.style.display = 'none';
    el.canvasSubbar.style.display = 'flex';
    el.canvasViewport.style.display = 'flex';
    el.selectViewMode.value = state.viewMode;
    applyCanvasDisplaySize();
    renderOverlays();
    renderCanvasOnly();
  }

  function renderInspector() {
    const page = getActivePage();
    if (!page) {
      el.inspectorBody.innerHTML =
        '<div class="empty-inspector">Upload or select a comic page to edit text boxes, Image Blend, and size-matched export.</div>';
      return;
    }

    if (state.inspectorTab === 'boxes') {
      const box = getSelectedBox();
      const boxEditorHtml = box
        ? `
          <div class="card-section">
            <div class="card-header-row">
              <span class="code-pill">${escapeHtml(box.code)}</span>
              <div class="inline-actions">
                <button id="btnSampleColors" type="button" class="btn-ghost-xs">Sample Color</button>
                <button id="btnDeleteSelectedBox" type="button" class="btn-danger-xs">Remove</button>
              </div>
            </div>

            <label class="field-label">
              <span>Type (No SFX)</span>
              <select id="boxTypeInput">
                <option value="dialogue" ${box.type === 'dialogue' ? 'selected' : ''}>Dialogue (Speech Bubble)</option>
                <option value="narration" ${box.type === 'narration' ? 'selected' : ''}>Narration (Box)</option>
                <option value="thinking" ${box.type === 'thinking' ? 'selected' : ''}>Thinking (Inner Thought)</option>
              </select>
            </label>

            <label class="field-label">
              <span>Original Detected Text</span>
              <textarea id="boxOrigTextInput" rows="2" placeholder="Original comic text...">${escapeHtml(box.originalText)}</textarea>
            </label>

            <label class="field-label">
              <span>Translated Text (Modern Hindi)</span>
              <textarea id="boxTransTextInput" rows="3" placeholder="यहाँ अनुवादित हिंदी टेक्स्ट दिखेगा...">${escapeHtml(box.translatedText)}</textarea>
            </label>

            <div class="grid-2">
              <label class="field-label">
                <span>Font Size (px)</span>
                <input id="boxFontSizeInput" type="number" min="9" max="120" value="${box.fontSize}" />
              </label>
              <label class="field-label">
                <span>Font Family</span>
                <select id="boxFontFamilyInput">
                  <option value="'Noto Sans Devanagari', 'Kalam', sans-serif" ${box.fontFamily.includes('Noto Sans Devanagari') && !box.fontFamily.startsWith("'Kalam'") ? 'selected' : ''}>Noto Sans Devanagari</option>
                  <option value="'Kalam', 'Noto Sans Devanagari', cursive" ${box.fontFamily.startsWith("'Kalam'") ? 'selected' : ''}>Kalam (Comic Hindi)</option>
                  <option value="'Comic Neue', 'Noto Sans Devanagari', sans-serif" ${box.fontFamily.startsWith("'Comic Neue'") ? 'selected' : ''}>Comic Neue</option>
                  <option value="sans-serif" ${box.fontFamily === 'sans-serif' ? 'selected' : ''}>System Sans</option>
                </select>
              </label>
            </div>

            <label class="checkbox-row">
              <input id="boxAutoFitInput" type="checkbox" ${box.autoFit ? 'checked' : ''} />
              <span>Auto-fit text inside original box bounds</span>
            </label>

            <div class="grid-2">
              <label class="field-label">
                <span>Text Color</span>
                <div class="color-input-wrap">
                  <input id="boxTextColorInput" type="color" value="${box.textColor}" />
                  <span id="boxTextColorHex">${box.textColor}</span>
                </div>
              </label>
              <label class="field-label">
                <span>BG Color</span>
                <div class="color-input-wrap">
                  <input id="boxBgColorInput" type="color" value="${box.bgColor}" />
                  <span id="boxBgColorHex">${box.bgColor}</span>
                </div>
              </label>
            </div>

            <div class="style-toolbar">
              <button id="btnToggleBold" type="button" class="mini-toggle ${box.bold ? 'active' : ''}">B</button>
              <button id="btnToggleItalic" type="button" class="mini-toggle italic ${box.italic ? 'active' : ''}">I</button>
              <button type="button" class="mini-toggle ${box.align === 'left' ? 'active' : ''}" data-align="left">L</button>
              <button type="button" class="mini-toggle ${box.align === 'center' ? 'active' : ''}" data-align="center">C</button>
              <button type="button" class="mini-toggle ${box.align === 'right' ? 'active' : ''}" data-align="right">R</button>
            </div>

            <div class="grid-2">
              <label class="field-label">
                <span>Outline (<span id="outlineVal">${box.outlineWidth}</span>px)</span>
                <input id="boxOutlineInput" type="range" min="0" max="6" step="0.5" value="${box.outlineWidth}" />
              </label>
              <label class="field-label">
                <span>No-Blend Fill</span>
                <select id="boxFallbackInput">
                  <option value="none" ${box.cleanFallback === 'none' ? 'selected' : ''}>None (Use Image Blend)</option>
                  <option value="ellipse" ${box.cleanFallback === 'ellipse' ? 'selected' : ''}>Auto Ellipse Fill</option>
                  <option value="rect" ${box.cleanFallback === 'rect' ? 'selected' : ''}>Auto Box Fill</option>
                </select>
              </label>
            </div>
          </div>
        `
        : `<div class="hint-card">Tap any text box on the canvas (or list below) to edit/remove it, or add a new text box.</div>`;

      const listHtml =
        page.boxes.length === 0
          ? '<p class="muted-text">No text boxes yet. Click "1. Detect Text" or add one manually.</p>'
          : page.boxes
              .map(
                (b) => `
                  <div class="box-list-item ${box && box.id === b.id ? 'active' : ''}" data-list-box="${b.id}">
                    <div class="box-list-top">
                      <span class="type-dot type-${b.type}">${escapeHtml(b.code)}</span>
                      <span class="box-list-meta">
                        ${b.type} • ${b.fontSize}px • <span class="swatch" style="background:${b.textColor};"></span>
                      </span>
                      <button type="button" class="icon-btn danger-hover" data-list-del="${b.id}" title="Remove box">&times;</button>
                    </div>
                    <div class="box-list-text" data-list-text="${b.id}">
                      ${escapeHtml(String(b.translatedText || '').trim() || String(b.originalText || '').trim() || '(empty box)')}
                    </div>
                  </div>
                `
              )
              .join('');

      const sfxHtml =
        page.filteredSfx.length > 0
          ? `
            <div class="card-section">
              <button id="btnToggleSfx" type="button" class="collapse-toggle">
                <span>Skipped SFX (${page.filteredSfx.length})</span>
                <span>${state.showSfxDrawer ? 'Hide' : 'Show'}</span>
              </button>
              ${
                state.showSfxDrawer
                  ? `<div class="box-list">${page.filteredSfx
                      .map(
                        (s) => `
                          <div class="sfx-item">
                            <span class="sfx-text">${escapeHtml(s.originalText)}</span>
                            <button type="button" class="btn-ghost-xs" data-restore-sfx="${s.id}">Restore</button>
                          </div>
                        `
                      )
                      .join('')}</div>`
                  : ''
              }
            </div>
          `
          : '';

      el.inspectorBody.innerHTML = `
        <div class="stack-md">
          <div class="action-row">
            <button id="btnDrawBoxMode" type="button" class="btn-outline-sm">+ Draw Text Box</button>
            <button id="btnQuickAddBox" type="button" class="btn-outline-sm">+ Quick Center Box</button>
            ${page.boxes.length ? '<button id="btnClearBoxes" type="button" class="btn-danger-ghost-sm">Clear All</button>' : ''}
          </div>
          ${boxEditorHtml}
          <div class="card-section">
            <span class="section-label">Detected Text Boxes (${page.boxes.length})</span>
            <div class="box-list">${listHtml}</div>
          </div>
          ${sfxHtml}
        </div>
      `;

      $('btnDrawBoxMode').addEventListener('click', () => {
        setTool('draw');
        setMobilePane('canvas');
        setStatus('Drag anywhere on the image to draw a new text box.');
      });
      $('btnQuickAddBox').addEventListener('click', handleQuickCenterBox);
      if ($('btnClearBoxes')) {
        $('btnClearBoxes').addEventListener('click', () => {
          page.boxes = [];
          state.selectedBoxId = null;
          renderAll();
        });
      }

      if (box) {
        $('btnSampleColors').addEventListener('click', () => handleResampleBoxColors(box.id));
        $('btnDeleteSelectedBox').addEventListener('click', () => handleDeleteBox(box.id));
        $('boxTypeInput').addEventListener('change', (e) => {
          box.type = e.target.value;
          renderOverlays();
          renderInspector();
        });
        $('boxOrigTextInput').addEventListener('input', (e) => {
          box.originalText = e.target.value;
          const preview = el.inspectorBody.querySelector(`[data-list-text="${box.id}"]`);
          if (preview) {
            preview.textContent = box.translatedText.trim() || box.originalText.trim() || '(empty box)';
          }
        });
        $('boxTransTextInput').addEventListener('input', (e) => {
          box.translatedText = e.target.value;
          const preview = el.inspectorBody.querySelector(`[data-list-text="${box.id}"]`);
          if (preview) {
            preview.textContent = box.translatedText.trim() || box.originalText.trim() || '(empty box)';
          }
          renderCanvasOnly();
        });
        $('boxFontSizeInput').addEventListener('input', (e) => {
          box.fontSize = Math.max(9, Number(e.target.value) || 14);
          renderCanvasOnly();
        });
        $('boxFontFamilyInput').addEventListener('change', (e) => {
          box.fontFamily = e.target.value;
          renderCanvasOnly();
        });
        $('boxAutoFitInput').addEventListener('change', (e) => {
          box.autoFit = e.target.checked;
          renderCanvasOnly();
        });
        $('boxTextColorInput').addEventListener('input', (e) => {
          box.textColor = e.target.value;
          $('boxTextColorHex').textContent = box.textColor;
          renderCanvasOnly();
        });
        $('boxBgColorInput').addEventListener('input', (e) => {
          box.bgColor = e.target.value;
          $('boxBgColorHex').textContent = box.bgColor;
          renderCanvasOnly();
        });
        $('btnToggleBold').addEventListener('click', () => {
          box.bold = !box.bold;
          $('btnToggleBold').classList.toggle('active', box.bold);
          renderCanvasOnly();
        });
        $('btnToggleItalic').addEventListener('click', () => {
          box.italic = !box.italic;
          $('btnToggleItalic').classList.toggle('active', box.italic);
          renderCanvasOnly();
        });
        el.inspectorBody.querySelectorAll('[data-align]').forEach((btn) => {
          btn.addEventListener('click', () => {
            box.align = btn.getAttribute('data-align');
            el.inspectorBody.querySelectorAll('[data-align]').forEach((b) => {
              b.classList.toggle('active', b === btn);
            });
            renderCanvasOnly();
          });
        });
        $('boxOutlineInput').addEventListener('input', (e) => {
          box.outlineWidth = Number(e.target.value);
          $('outlineVal').textContent = String(box.outlineWidth);
          renderCanvasOnly();
        });
        $('boxFallbackInput').addEventListener('change', (e) => {
          box.cleanFallback = e.target.value;
          renderCanvasOnly();
        });
      }

      el.inspectorBody.querySelectorAll('[data-list-box]').forEach((item) => {
        item.addEventListener('click', () => {
          state.selectedBoxId = item.getAttribute('data-list-box');
          renderOverlays();
          renderInspector();
        });
      });
      el.inspectorBody.querySelectorAll('[data-list-del]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          handleDeleteBox(btn.getAttribute('data-list-del'));
        });
      });

      if ($('btnToggleSfx')) {
        $('btnToggleSfx').addEventListener('click', () => {
          state.showSfxDrawer = !state.showSfxDrawer;
          renderInspector();
        });
      }
      el.inspectorBody.querySelectorAll('[data-restore-sfx]').forEach((btn) => {
        btn.addEventListener('click', () => handleRestoreSfx(btn.getAttribute('data-restore-sfx')));
      });
      return;
    }

    if (state.inspectorTab === 'blend') {
      el.inspectorBody.innerHTML = `
        <div class="stack-md">
          <div class="card-section">
            <div class="card-header-row">
              <span class="section-label">Clean (Text-Hidden) Image</span>
              ${page.cleanUrl ? '<button id="btnRemoveClean" type="button" class="btn-danger-xs">Remove</button>' : ''}
            </div>
            <p class="muted-text">
              Upload your text-hidden image for this page. Image Blend removes old text using the clean image while
              preserving original artwork.
            </p>
            <div class="action-col">
              <button id="btnPickCleanSingle" type="button" class="btn-primary-sm full-w">
                ${page.cleanUrl ? 'Replace Clean Image (This Page)' : 'Upload Clean Image (This Page)'}
              </button>
              <button id="btnPickCleanBatch" type="button" class="btn-outline-sm full-w">
                Batch Upload Clean Images (All Pages)
              </button>
            </div>
            ${
              page.cleanUrl
                ? `<div class="clean-preview-row">
                    <img src="${page.cleanUrl}" alt="Clean preview" class="clean-mini-thumb" />
                    <div>
                      <div class="clean-name">${escapeHtml(page.cleanName || 'Clean image attached')}</div>
                      <div class="muted-text">Ready for Image Blend</div>
                    </div>
                  </div>`
                : ''
            }
          </div>

          <div class="card-section">
            <span class="section-label">Blend Settings</span>
            <label class="field-label">
              <span>Blend Mode</span>
              <select id="blendModeSelect">
                <option value="region" ${page.blendMode === 'region' ? 'selected' : ''}>Smart Box Region Blend (Recommended)</option>
                <option value="full" ${page.blendMode === 'full' ? 'selected' : ''}>Full Clean Image Base</option>
                <option value="none" ${page.blendMode === 'none' ? 'selected' : ''}>Off (Original Image Only)</option>
              </select>
            </label>
            ${
              page.blendMode === 'region'
                ? `
                  <label class="field-label">
                    <span>Region Expand (<span id="expandVal">${page.blendExpand}</span>px)</span>
                    <input id="blendExpandInput" type="range" min="0" max="28" value="${page.blendExpand}" />
                  </label>
                  <label class="field-label">
                    <span>Edge Feather Softness (<span id="featherVal">${page.blendFeather}</span>px)</span>
                    <input id="blendFeatherInput" type="range" min="0" max="24" value="${page.blendFeather}" />
                  </label>
                `
                : ''
            }
            <label class="field-label">
              <span>Blend Opacity (<span id="opacityVal">${Math.round(page.blendOpacity * 100)}</span>%)</span>
              <input id="blendOpacityInput" type="range" min="0.1" max="1" step="0.05" value="${page.blendOpacity}" />
            </label>
          </div>

          <div class="card-section">
            <span class="section-label">Quick Fallback (Without Clean Image)</span>
            <p class="muted-text">Auto-fill bubbles using sampled background colors if no clean image is uploaded:</p>
            <div class="action-row">
              <button id="btnAutoFillAll" type="button" class="btn-outline-sm">Auto Fill Bubbles</button>
              <button id="btnClearFillAll" type="button" class="btn-ghost-sm">Clear Auto Fill</button>
            </div>
          </div>
        </div>
      `;

      $('btnPickCleanSingle').addEventListener('click', () => el.fileUploadCleanSingle.click());
      $('btnPickCleanBatch').addEventListener('click', () => el.fileUploadCleanBatch.click());
      if ($('btnRemoveClean')) {
        $('btnRemoveClean').addEventListener('click', handleRemoveCleanImage);
      }
      $('blendModeSelect').addEventListener('change', (e) => {
        page.blendMode = e.target.value;
        state.lastExportInfo = null;
        renderInspector();
        renderCanvasOnly();
      });
      if ($('blendExpandInput')) {
        $('blendExpandInput').addEventListener('input', (e) => {
          page.blendExpand = Number(e.target.value);
          $('expandVal').textContent = String(page.blendExpand);
          renderCanvasOnly();
        });
      }
      if ($('blendFeatherInput')) {
        $('blendFeatherInput').addEventListener('input', (e) => {
          page.blendFeather = Number(e.target.value);
          $('featherVal').textContent = String(page.blendFeather);
          renderCanvasOnly();
        });
      }
      $('blendOpacityInput').addEventListener('input', (e) => {
        page.blendOpacity = Number(e.target.value);
        $('opacityVal').textContent = String(Math.round(page.blendOpacity * 100));
        renderCanvasOnly();
      });
      $('btnAutoFillAll').addEventListener('click', () => {
        page.boxes.forEach((b) => {
          b.cleanFallback = 'ellipse';
        });
        setStatus('Applied auto bubble fill on this page.');
        renderCanvasOnly();
      });
      $('btnClearFillAll').addEventListener('click', () => {
        page.boxes.forEach((b) => {
          b.cleanFallback = 'none';
        });
        setStatus('Cleared auto bubble fill on this page.');
        renderCanvasOnly();
      });
      return;
    }

    // Export Tab
    const estHtml = state.lastExportInfo
      ? `
        <div class="size-row highlight">
          <span>Estimated / Output Size:</span>
          <strong>
            ${window.MTRender.formatBytes(state.lastExportInfo.actualBytes)}
            (${state.lastExportInfo.mimeType.replace('image/', '').toUpperCase()}${
          state.lastExportInfo.qualityUsed !== null
            ? ` Q${Math.round(state.lastExportInfo.qualityUsed * 100)}`
            : ''
        })
          </strong>
        </div>
      `
      : '';

    el.inspectorBody.innerHTML = `
      <div class="stack-md">
        <div class="card-section">
          <span class="section-label">Original vs Output Size</span>
          <div class="size-compare-box">
            <div class="size-row">
              <span>Original Image Size:</span>
              <strong>${window.MTRender.formatBytes(page.originalBytes)}</strong>
            </div>
            <div class="size-row">
              <span>Dimensions:</span>
              <strong>${page.width} × ${page.height} px</strong>
            </div>
            <div class="size-row">
              <span>Original Format:</span>
              <strong>${escapeHtml(page.originalMime.replace('image/', '').toUpperCase())}</strong>
            </div>
            ${estHtml}
          </div>
        </div>

        <div class="card-section">
          <span class="section-label">Size-Matched Download Settings</span>
          <label class="checkbox-row">
            <input id="exportMatchSizeInput" type="checkbox" ${state.exportOptions.matchOriginalSize ? 'checked' : ''} />
            <span>Keep downloaded size &le; original image size (kam size)</span>
          </label>
          <label class="field-label">
            <span>Output Format</span>
            <select id="exportFormatSelect">
              <option value="auto" ${state.exportOptions.format === 'auto' ? 'selected' : ''}>Auto (Match Original / WebP if PNG bloats)</option>
              <option value="image/jpeg" ${state.exportOptions.format === 'image/jpeg' ? 'selected' : ''}>JPEG (.jpg)</option>
              <option value="image/webp" ${state.exportOptions.format === 'image/webp' ? 'selected' : ''}>WebP (.webp — smallest)</option>
              <option value="image/png" ${state.exportOptions.format === 'image/png' ? 'selected' : ''}>PNG (.png — lossless)</option>
            </select>
          </label>
          <div class="action-col">
            <button id="btnCheckExportSize" type="button" class="btn-outline-sm full-w" ${state.isExporting ? 'disabled' : ''}>
              Check Estimated Output Size
            </button>
            <button id="btnDownloadCurrent" type="button" class="btn-primary full-w" ${state.isExporting ? 'disabled' : ''}>
              ${state.isExporting ? 'Rendering...' : 'Download This Translated Image'}
            </button>
            ${
              state.pages.length > 1
                ? `<button id="btnDownloadAllZip" type="button" class="btn-outline full-w" ${state.isExporting ? 'disabled' : ''}>
                    Download All ${state.pages.length} Pages (.zip)
                  </button>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    $('exportMatchSizeInput').addEventListener('change', (e) => {
      state.exportOptions.matchOriginalSize = e.target.checked;
      state.lastExportInfo = null;
      renderInspector();
    });
    $('exportFormatSelect').addEventListener('change', (e) => {
      state.exportOptions.format = e.target.value;
      state.lastExportInfo = null;
      renderInspector();
    });
    $('btnCheckExportSize').addEventListener('click', handleCheckExportSize);
    $('btnDownloadCurrent').addEventListener('click', handleDownloadCurrentPage);
    if ($('btnDownloadAllZip')) {
      $('btnDownloadAllZip').addEventListener('click', handleDownloadAllZip);
    }
  }

  function renderAll() {
    updateHeaderButtons();
    renderPageList();
    renderCanvasAndOverlays();
    renderInspector();
  }

  function clientToImageCoords(clientX, clientY) {
    const page = getActivePage();
    if (!page) return { x: 0, y: 0 };
    const rect = el.mainCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    const x = ((clientX - rect.left) / rect.width) * page.width;
    const y = ((clientY - rect.top) / rect.height) * page.height;
    return {
      x: Math.max(0, Math.min(page.width, x)),
      y: Math.max(0, Math.min(page.height, y)),
    };
  }

  async function handleUploadPages(files) {
    if (!files || !files.length) return;
    const added = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) {
        continue;
      }
      const url = URL.createObjectURL(file);
      try {
        const img = await window.MTOcr.loadImage(url);
        added.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          originalUrl: url,
          originalBytes: file.size,
          originalMime: file.type || 'image/jpeg',
          width: img.naturalWidth,
          height: img.naturalHeight,
          blendMode: 'region',
          blendFeather: 6,
          blendExpand: 6,
          blendOpacity: 1,
          boxes: [],
          filteredSfx: [],
        });
      } catch (_err) {
        URL.revokeObjectURL(url);
      }
    }

    if (added.length > 0) {
      state.pages = window.MTSync.reindexPageCodes([...state.pages, ...added]);
      if (!state.activePageId) {
        state.activePageId = added[0].id;
      }
      setMobilePane('canvas');
      autoFitCanvas();
      renderAll();
      setStatus(`Uploaded ${added.length} image(s). Click "1. Detect Text" to scan dialogue, narration & thinking.`);
    } else {
      setStatus('Could not read the selected file(s). Please upload valid PNG/JPG/WebP images.');
    }
  }

  async function handleLoadSample() {
    setStatus('Creating sample comic page...');
    const sample = await window.MTRender.createSampleComicFiles();
    const origUrl = URL.createObjectURL(sample.originalFile);
    const cleanUrl = URL.createObjectURL(sample.cleanFile);
    const img = await window.MTOcr.loadImage(origUrl);

    const samplePage = {
      id: `${Date.now()}_sample`,
      name: sample.originalFile.name,
      originalUrl: origUrl,
      originalBytes: sample.originalFile.size,
      originalMime: sample.originalFile.type,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanUrl,
      cleanName: sample.cleanFile.name,
      blendMode: 'region',
      blendFeather: 6,
      blendExpand: 6,
      blendOpacity: 1,
      boxes: [],
      filteredSfx: [],
    };

    state.pages = window.MTSync.reindexPageCodes([...state.pages, samplePage]);
    state.activePageId = samplePage.id;
    state.selectedBoxId = null;
    setMobilePane('canvas');
    autoFitCanvas();
    renderAll();
    setStatus('Sample comic + Clean Image attached! Click "1. Detect Text" to scan text (BOOM! SFX skipped).');
  }

  function handleDeletePage(pageId) {
    const target = state.pages.find((p) => p.id === pageId);
    if (target) {
      window.MTOcr.clearCachedImage(target.originalUrl);
      URL.revokeObjectURL(target.originalUrl);
      if (target.cleanUrl) {
        window.MTOcr.clearCachedImage(target.cleanUrl);
        URL.revokeObjectURL(target.cleanUrl);
      }
    }
    state.pages = window.MTSync.reindexPageCodes(state.pages.filter((p) => p.id !== pageId));
    if (state.activePageId === pageId) {
      state.activePageId = state.pages[0] ? state.pages[0].id : null;
      state.selectedBoxId = null;
      if (state.activePageId) autoFitCanvas();
    }
    renderAll();
  }

  async function handleDetectCurrentPage() {
    const page = getActivePage();
    if (!page || state.isDetecting) return;
    const pageIdx = state.pages.findIndex((p) => p.id === page.id);
    state.isDetecting = true;
    state.viewMode = 'original';
    updateHeaderButtons();

    try {
      const res = await window.MTOcr.detectTextOnPage(
        page.originalUrl,
        pageIdx,
        state.ocrLang,
        state.visionSettings,
        (msg) => setStatus(msg)
      );
      page.boxes = res.boxes;
      page.filteredSfx = res.filteredSfx;
      state.pages = window.MTSync.reindexPageCodes(state.pages);
      const updated = getActivePage();
      state.selectedBoxId = updated && updated.boxes[0] ? updated.boxes[0].id : null;
      setStatus(
        `Detected ${res.boxes.length} text box(es) (skipped ${res.filteredSfx.length} SFX). Edit/remove boxes or download Prompt + Text.`
      );
    } catch (err) {
      setStatus(`Detection failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      state.isDetecting = false;
      renderAll();
    }
  }

  async function handleDetectAllPages() {
    if (!state.pages.length || state.isDetecting) return;
    state.isDetecting = true;
    updateHeaderButtons();
    let totalBoxes = 0;
    let totalSfx = 0;

    try {
      for (let i = 0; i < state.pages.length; i++) {
        const p = state.pages[i];
        setStatus(`Detecting page ${i + 1}/${state.pages.length}: ${p.name}...`);
        const res = await window.MTOcr.detectTextOnPage(
          p.originalUrl,
          i,
          state.ocrLang,
          state.visionSettings
        );
        p.boxes = res.boxes;
        p.filteredSfx = res.filteredSfx;
        totalBoxes += res.boxes.length;
        totalSfx += res.filteredSfx.length;
      }
      state.pages = window.MTSync.reindexPageCodes(state.pages);
      setStatus(`Finished ${state.pages.length} pages: ${totalBoxes} text boxes detected, ${totalSfx} SFX skipped.`);
    } catch (err) {
      setStatus(`Batch detection failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      state.isDetecting = false;
      renderAll();
    }
  }

  function handleDeleteBox(boxId) {
    const page = getActivePage();
    if (!page) return;
    page.boxes = page.boxes.filter((b) => b.id !== boxId);
    state.pages = window.MTSync.reindexPageCodes(state.pages);
    if (state.selectedBoxId === boxId) {
      state.selectedBoxId = null;
    }
    state.lastExportInfo = null;
    renderAll();
  }

  function handleRestoreSfx(sfxId) {
    const page = getActivePage();
    if (!page) return;
    const target = page.filteredSfx.find((s) => s.id === sfxId);
    if (!target) return;
    page.filteredSfx = page.filteredSfx.filter((s) => s.id !== sfxId);
    page.boxes.push({ ...target, source: 'manual' });
    state.pages = window.MTSync.reindexPageCodes(state.pages);
    state.selectedBoxId = target.id;
    renderAll();
  }

  async function handleResampleBoxColors(boxId) {
    const page = getActivePage();
    if (!page) return;
    const box = page.boxes.find((b) => b.id === boxId);
    if (!box) return;
    const img = await window.MTOcr.loadImage(page.originalUrl);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const sampled = window.MTOcr.sampleBoxColors(
      ctx,
      img.naturalWidth,
      img.naturalHeight,
      box.x,
      box.y,
      box.width,
      box.height
    );
    box.textColor = sampled.textColor;
    box.bgColor = sampled.bgColor;
    box.outlineColor = window.MTOcr.getContrastOutline(sampled.textColor);
    renderInspector();
    renderCanvasOnly();
    setStatus(`Re-sampled colors for ${box.code}: text ${box.textColor}, bg ${box.bgColor}`);
  }

  async function handleCreateBox(rect) {
    const page = getActivePage();
    if (!page) return;
    const newId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let bgColor = '#ffffff';
    let textColor = '#111111';
    const estFontSize = Math.max(12, Math.min(34, Math.round(rect.height * 0.25)));

    try {
      const img = await window.MTOcr.loadImage(page.originalUrl);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const sampled = window.MTOcr.sampleBoxColors(
          ctx,
          img.naturalWidth,
          img.naturalHeight,
          rect.x,
          rect.y,
          rect.width,
          rect.height
        );
        bgColor = sampled.bgColor;
        textColor = sampled.textColor;
      }
    } catch (_err) {
      // ignore
    }

    const newBox = {
      id: newId,
      code: 'P1_B1',
      type: 'dialogue',
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      originalText: '',
      translatedText: '',
      fontSize: estFontSize,
      autoFit: true,
      textColor,
      bgColor,
      fontFamily: "'Noto Sans Devanagari', 'Kalam', sans-serif",
      bold: true,
      italic: false,
      align: 'center',
      outlineWidth: 0,
      outlineColor: window.MTOcr.getContrastOutline(textColor),
      cleanFallback: 'none',
      source: 'manual',
    };

    page.boxes.push(newBox);
    state.pages = window.MTSync.reindexPageCodes(state.pages);
    state.selectedBoxId = newId;
    setTool('select');
    state.inspectorTab = 'boxes';
    renderAll();

    try {
      setStatus('Reading text inside newly added box...');
      const ocr = await window.MTOcr.ocrSingleRegion(page.originalUrl, rect, state.ocrLang);
      if (ocr.text) {
        newBox.originalText = ocr.text;
        newBox.fontSize = ocr.fontSize;
        newBox.textColor = ocr.textColor;
        newBox.bgColor = ocr.bgColor;
        newBox.outlineColor = window.MTOcr.getContrastOutline(ocr.textColor);
        renderAll();
        setStatus(`Added box with text: "${ocr.text.slice(0, 40)}"`);
      } else {
        setStatus('Added manual text box. You can type original or Hindi text in the inspector.');
      }
    } catch (_err) {
      setStatus('Added manual text box.');
    }
  }

  function handleQuickCenterBox() {
    const page = getActivePage();
    if (!page) return;
    const w = Math.min(260, Math.round(page.width * 0.4));
    const h = Math.min(130, Math.round(page.height * 0.16));
    const x = Math.round((page.width - w) / 2);
    const y = Math.round((page.height - h) / 2);
    setMobilePane('canvas');
    handleCreateBox({ x, y, width: w, height: h });
  }

  function handleUploadCleanSingle(file) {
    const page = getActivePage();
    if (!file || !page) return;
    if (page.cleanUrl) {
      window.MTOcr.clearCachedImage(page.cleanUrl);
      URL.revokeObjectURL(page.cleanUrl);
    }
    page.cleanUrl = URL.createObjectURL(file);
    page.cleanName = file.name;
    if (page.blendMode === 'none') page.blendMode = 'region';
    state.viewMode = 'translated';
    state.lastExportInfo = null;
    renderAll();
    setStatus(`Attached clean image "${file.name}" for Image Blend.`);
  }

  function handleUploadCleanBatch(files) {
    if (!files || !files.length || !state.pages.length) return;
    const cleanList = Array.from(files);
    const normalizeStem = (name) =>
      name
        .toLowerCase()
        .replace(/\.[^.]+$/, '')
        .replace(/(_|-|\s)*(clean|cleaned|inpaint|notext|hide)$/i, '');

    let matched = 0;
    const used = new Set();

    state.pages.forEach((page, idx) => {
      const stem = normalizeStem(page.name);
      let cIdx = cleanList.findIndex((f, i) => !used.has(i) && normalizeStem(f.name) === stem);
      if (cIdx === -1 && idx < cleanList.length && !used.has(idx)) cIdx = idx;
      if (cIdx === -1) return;

      used.add(cIdx);
      matched++;
      const file = cleanList[cIdx];
      if (page.cleanUrl) {
        window.MTOcr.clearCachedImage(page.cleanUrl);
        URL.revokeObjectURL(page.cleanUrl);
      }
      page.cleanUrl = URL.createObjectURL(file);
      page.cleanName = file.name;
      if (page.blendMode === 'none') page.blendMode = 'region';
    });

    state.viewMode = 'translated';
    state.lastExportInfo = null;
    renderAll();
    setStatus(`Batch Image Blend: attached ${matched} clean image(s) to pages.`);
  }

  function handleRemoveCleanImage() {
    const page = getActivePage();
    if (!page || !page.cleanUrl) return;
    window.MTOcr.clearCachedImage(page.cleanUrl);
    URL.revokeObjectURL(page.cleanUrl);
    page.cleanUrl = undefined;
    page.cleanName = undefined;
    state.lastExportInfo = null;
    renderAll();
    setStatus('Removed clean image from this page.');
  }

  async function handleCheckExportSize() {
    const page = getActivePage();
    if (!page) return;
    state.isExporting = true;
    renderAll();
    try {
      const res = await window.MTRender.exportPageImage(page, state.exportOptions);
      state.lastExportInfo = {
        actualBytes: res.actualBytes,
        originalBytes: res.originalBytes,
        mimeType: res.mimeType,
        qualityUsed: res.qualityUsed,
      };
      setStatus(
        `Estimated output: ${window.MTRender.formatBytes(res.actualBytes)} (Original: ${window.MTRender.formatBytes(
          res.originalBytes
        )})`
      );
    } catch (err) {
      setStatus(`Size check failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      state.isExporting = false;
      renderAll();
    }
  }

  async function handleDownloadCurrentPage() {
    const page = getActivePage();
    if (!page) return;
    state.isExporting = true;
    renderAll();
    try {
      const res = await window.MTRender.exportPageImage(page, state.exportOptions);
      state.lastExportInfo = {
        actualBytes: res.actualBytes,
        originalBytes: res.originalBytes,
        mimeType: res.mimeType,
        qualityUsed: res.qualityUsed,
      };
      window.MTRender.triggerBlobDownload(res.blob, res.filename);
      setStatus(
        `Downloaded ${res.filename} (${window.MTRender.formatBytes(res.actualBytes)} vs Original ${window.MTRender.formatBytes(
          res.originalBytes
        )})`
      );
    } catch (err) {
      setStatus(`Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      state.isExporting = false;
      renderAll();
    }
  }

  async function handleDownloadAllZip() {
    if (!state.pages.length) return;
    state.isExporting = true;
    renderAll();
    try {
      const res = await window.MTRender.exportAllPagesZip(state.pages, state.exportOptions, (cur, total) => {
        setStatus(`Exporting page ${cur}/${total}...`);
      });
      window.MTRender.triggerBlobDownload(res.blob, 'translated_comic_pages.zip');
      setStatus(
        `Downloaded ZIP (${window.MTRender.formatBytes(res.totalBytes)} vs Original total ${window.MTRender.formatBytes(
          res.originalTotalBytes
        )})`
      );
    } catch (err) {
      setStatus(`ZIP export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      state.isExporting = false;
      renderAll();
    }
  }

  function refreshPromptModalPreview() {
    const style = el.promptStyleSelect.value;
    const format = el.promptFormatSelect.value;
    el.customPromptWrap.style.display = style === 'custom' ? 'flex' : 'none';
    el.promptModalSubtitle.textContent = `Includes ${getTotalBoxes()} dialogue/narration/thinking boxes (SFX excluded) ready for ChatGPT, Gemini, or Claude.`;
    el.promptPreviewArea.value = window.MTSync.generateTranslationExport(state.pages, {
      style,
      customInstruction: el.customPromptInput.value,
      format,
    });
    el.btnDownloadPrompt.textContent = `Download .${format} File`;
  }

  function refreshTranslatedMatchPreview() {
    const raw = el.translatedPasteArea.value;
    if (!raw.trim()) {
      el.translatedMatchPill.style.display = 'none';
      el.btnApplyTranslated.disabled = true;
      return;
    }
    const parsed = window.MTSync.parseTranslatedContent(raw);
    let total = 0;
    let matched = 0;
    state.pages.forEach((p) =>
      p.boxes.forEach((b) => {
        total++;
        if (parsed.has(b.code.toUpperCase())) matched++;
      })
    );
    el.translatedMatchPill.style.display = 'inline-block';
    el.translatedMatchPill.className = `match-pill ${matched > 0 ? 'ok' : 'warn'}`;
    el.translatedMatchPill.textContent = `Matched ${matched} / ${total} boxes`;
    el.btnApplyTranslated.disabled = matched === 0;
  }

  function openSettingsModal() {
    el.settingOcrLang.value = state.ocrLang;
    el.settingVisionMode.value = state.visionSettings.mode;
    el.settingProvider.value = state.visionSettings.provider;
    el.settingApiKey.value = state.visionSettings.apiKey || '';
    el.settingModel.value = state.visionSettings.model || '';
    el.settingBaseUrl.value = state.visionSettings.baseUrl || 'https://api.openai.com/v1';
    el.visionAiFields.style.display = state.visionSettings.mode === 'vision_ai' ? 'flex' : 'none';
    el.settingBaseUrlWrap.style.display = state.visionSettings.provider === 'openai' ? 'flex' : 'none';
    el.modalSettings.style.display = 'flex';
  }

  function bindEvents() {
    // Upload buttons -> reliable .click()
    el.btnTopUpload.addEventListener('click', () => el.fileUploadPages.click());
    el.btnSidebarAdd.addEventListener('click', () => el.fileUploadPages.click());
    el.btnEmptyUpload.addEventListener('click', () => el.fileUploadPages.click());
    el.btnEmptySample.addEventListener('click', handleLoadSample);

    el.fileUploadPages.addEventListener('change', (e) => {
      handleUploadPages(e.target.files);
      e.target.value = '';
    });
    el.fileUploadCleanSingle.addEventListener('change', (e) => {
      handleUploadCleanSingle(e.target.files && e.target.files[0]);
      e.target.value = '';
    });
    el.fileUploadCleanBatch.addEventListener('change', (e) => {
      handleUploadCleanBatch(e.target.files);
      e.target.value = '';
    });
    el.fileUploadTranslated.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) {
        el.translatedPasteArea.value = await file.text();
        refreshTranslatedMatchPreview();
      }
      e.target.value = '';
    });

    // Global Drag & Drop
    let dragCounter = 0;
    el.app.addEventListener('dragenter', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
        dragCounter++;
        el.app.classList.add('drag-over');
      }
    });
    el.app.addEventListener('dragleave', () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) el.app.classList.remove('drag-over');
    });
    el.app.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    el.app.addEventListener('drop', (e) => {
      e.preventDefault();
      dragCounter = 0;
      el.app.classList.remove('drag-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        handleUploadPages(e.dataTransfer.files);
      }
    });

    // Top bar actions
    el.btnDetectPage.addEventListener('click', handleDetectCurrentPage);
    el.btnDetectAll.addEventListener('click', handleDetectAllPages);
    el.btnExportPrompt.addEventListener('click', () => {
      refreshPromptModalPreview();
      el.modalPrompt.style.display = 'flex';
    });
    el.btnOpenBlend.addEventListener('click', () => {
      setInspectorTab('blend');
      setMobilePane('inspector');
    });
    el.btnOpenTranslated.addEventListener('click', () => {
      refreshTranslatedMatchPreview();
      el.modalTranslated.style.display = 'flex';
    });
    el.btnTopDownload.addEventListener('click', handleDownloadCurrentPage);
    el.btnOpenSettings.addEventListener('click', openSettingsModal);
    el.btnDismissStatus.addEventListener('click', () => setStatus(null));

    // Mobile & Inspector tabs
    document.querySelectorAll('.mobile-pane-btn').forEach((btn) => {
      btn.addEventListener('click', () => setMobilePane(btn.getAttribute('data-pane')));
    });
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => setInspectorTab(btn.getAttribute('data-tab')));
    });

    // Canvas subbar
    document.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => setTool(btn.getAttribute('data-tool')));
    });
    el.selectViewMode.addEventListener('change', (e) => {
      state.viewMode = e.target.value;
      renderCanvasOnly();
    });
    el.btnZoomOut.addEventListener('click', () => {
      state.zoom = Math.max(0.1, Number((state.zoom - 0.1).toFixed(2)));
      applyCanvasDisplaySize();
      renderOverlays();
    });
    el.btnZoomIn.addEventListener('click', () => {
      state.zoom = Math.min(3, Number((state.zoom + 0.1).toFixed(2)));
      applyCanvasDisplaySize();
      renderOverlays();
    });
    el.btnFitW.addEventListener('click', () => {
      autoFitCanvas('width');
      applyCanvasDisplaySize();
      renderOverlays();
    });
    el.btnFitPage.addEventListener('click', () => {
      autoFitCanvas('page');
      applyCanvasDisplaySize();
      renderOverlays();
    });

    // Stage pointer interactions (Pan / Draw / Move / Resize)
    el.canvasStage.addEventListener('pointerdown', (e) => {
      const page = getActivePage();
      if (!page) return;
      if (state.tool === 'pan' || e.button === 1) {
        state.drag = {
          kind: 'pan',
          startClientX: e.clientX,
          startClientY: e.clientY,
          scrollLeft: el.canvasViewport.scrollLeft,
          scrollTop: el.canvasViewport.scrollTop,
        };
        return;
      }
      if (state.tool === 'draw') {
        const pt = clientToImageCoords(e.clientX, e.clientY);
        state.drag = { kind: 'draw', startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y };
        el.drawPreviewRect.style.display = 'block';
        el.drawPreviewRect.style.left = `${pt.x * state.zoom}px`;
        el.drawPreviewRect.style.top = `${pt.y * state.zoom}px`;
        el.drawPreviewRect.style.width = '0px';
        el.drawPreviewRect.style.height = '0px';
        return;
      }
      if (e.target === el.mainCanvas || e.target === el.canvasStage) {
        if (state.selectedBoxId !== null) {
          state.selectedBoxId = null;
          renderOverlays();
          renderInspector();
        }
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!state.drag) return;
      const page = getActivePage();
      if (!page) return;

      if (state.drag.kind === 'pan') {
        el.canvasViewport.scrollLeft = state.drag.scrollLeft - (e.clientX - state.drag.startClientX);
        el.canvasViewport.scrollTop = state.drag.scrollTop - (e.clientY - state.drag.startClientY);
        return;
      }

      const pt = clientToImageCoords(e.clientX, e.clientY);
      const z = state.zoom;

      if (state.drag.kind === 'draw') {
        state.drag.curX = pt.x;
        state.drag.curY = pt.y;
        const x = Math.min(state.drag.startX, pt.x);
        const y = Math.min(state.drag.startY, pt.y);
        const w = Math.abs(pt.x - state.drag.startX);
        const h = Math.abs(pt.y - state.drag.startY);
        el.drawPreviewRect.style.left = `${x * z}px`;
        el.drawPreviewRect.style.top = `${y * z}px`;
        el.drawPreviewRect.style.width = `${w * z}px`;
        el.drawPreviewRect.style.height = `${h * z}px`;
        return;
      }

      const box = page.boxes.find((b) => b.id === state.drag.boxId);
      const boxDom = el.overlayLayer.querySelector(`[data-box-id="${state.drag.boxId}"]`);
      if (!box) return;

      if (state.drag.kind === 'move') {
        box.x = Math.round(Math.max(0, Math.min(page.width - box.width, state.drag.origX + (pt.x - state.drag.startX))));
        box.y = Math.round(Math.max(0, Math.min(page.height - box.height, state.drag.origY + (pt.y - state.drag.startY))));
        if (boxDom) {
          boxDom.style.left = `${box.x * z}px`;
          boxDom.style.top = `${box.y * z}px`;
        }
        return;
      }

      if (state.drag.kind === 'resize') {
        const dx = pt.x - state.drag.startX;
        const dy = pt.y - state.drag.startY;
        const orig = state.drag.origBox;
        const h = state.drag.handle;
        let x = orig.x;
        let y = orig.y;
        let w = orig.width;
        let ht = orig.height;

        if (h.includes('e')) w = Math.max(20, orig.width + dx);
        if (h.includes('s')) ht = Math.max(18, orig.height + dy);
        if (h.includes('w')) {
          const nextX = Math.min(orig.x + orig.width - 20, orig.x + dx);
          w = orig.width + (orig.x - nextX);
          x = nextX;
        }
        if (h.includes('n')) {
          const nextY = Math.min(orig.y + orig.height - 18, orig.y + dy);
          ht = orig.height + (orig.y - nextY);
          y = nextY;
        }

        box.x = Math.round(Math.max(0, x));
        box.y = Math.round(Math.max(0, y));
        box.width = Math.round(Math.min(page.width - box.x, w));
        box.height = Math.round(Math.min(page.height - box.y, ht));

        if (boxDom) {
          boxDom.style.left = `${box.x * z}px`;
          boxDom.style.top = `${box.y * z}px`;
          boxDom.style.width = `${box.width * z}px`;
          boxDom.style.height = `${box.height * z}px`;
        }
      }
    });

    window.addEventListener('pointerup', () => {
      if (!state.drag) return;
      const d = state.drag;
      state.drag = null;
      el.drawPreviewRect.style.display = 'none';

      if (d.kind === 'draw') {
        const x = Math.round(Math.min(d.startX, d.curX));
        const y = Math.round(Math.min(d.startY, d.curY));
        const width = Math.round(Math.abs(d.curX - d.startX));
        const height = Math.round(Math.abs(d.curY - d.startY));
        if (width >= 18 && height >= 14) {
          handleCreateBox({ x, y, width, height });
        }
      } else if (d.kind === 'move' || d.kind === 'resize') {
        state.lastExportInfo = null;
        renderCanvasOnly();
      }
    });

    // Modals close
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $(btn.getAttribute('data-close-modal')).style.display = 'none';
      });
    });
    [el.modalPrompt, el.modalTranslated, el.modalSettings].forEach((modal) => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.style.display = 'none';
      });
    });

    // Prompt Modal
    el.promptStyleSelect.addEventListener('change', refreshPromptModalPreview);
    el.promptFormatSelect.addEventListener('change', refreshPromptModalPreview);
    el.customPromptInput.addEventListener('input', refreshPromptModalPreview);
    el.btnCopyPrompt.addEventListener('click', async () => {
      await navigator.clipboard.writeText(el.promptPreviewArea.value);
      el.btnCopyPrompt.textContent = 'Copied!';
      setTimeout(() => {
        el.btnCopyPrompt.textContent = 'Copy Prompt + Text';
      }, 1800);
    });
    el.btnDownloadPrompt.addEventListener('click', () => {
      const ext = el.promptFormatSelect.value === 'json' ? 'json' : 'txt';
      const blob = new Blob([el.promptPreviewArea.value], { type: 'text/plain;charset=utf-8' });
      window.MTRender.triggerBlobDownload(blob, `comic_text_hindi_prompt.${ext}`);
    });

    // Translated Modal
    el.btnPickTranslatedFile.addEventListener('click', () => el.fileUploadTranslated.click());
    el.translatedPasteArea.addEventListener('input', refreshTranslatedMatchPreview);
    el.btnApplyTranslated.addEventListener('click', () => {
      const result = window.MTSync.applyTranslatedContentToPages(state.pages, el.translatedPasteArea.value);
      state.pages = result.pages;
      el.modalTranslated.style.display = 'none';
      state.viewMode = 'translated';
      state.lastExportInfo = null;
      renderAll();
      setStatus(
        `Matched ${result.matchedCount}/${result.totalBoxes} translated text boxes and placed them at original positions, sizes & colors!`
      );
    });

    // Settings Modal
    el.settingVisionMode.addEventListener('change', (e) => {
      el.visionAiFields.style.display = e.target.value === 'vision_ai' ? 'flex' : 'none';
    });
    el.settingProvider.addEventListener('change', (e) => {
      el.settingBaseUrlWrap.style.display = e.target.value === 'openai' ? 'flex' : 'none';
    });
    el.btnSaveSettings.addEventListener('click', () => {
      state.ocrLang = el.settingOcrLang.value;
      state.visionSettings = {
        mode: el.settingVisionMode.value,
        provider: el.settingProvider.value,
        apiKey: el.settingApiKey.value,
        model: el.settingModel.value,
        baseUrl: el.settingBaseUrl.value,
      };
      saveSettings();
      el.modalSettings.style.display = 'none';
      setStatus(`Saved settings (OCR Language: ${state.ocrLang}).`);
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedBoxId) {
        e.preventDefault();
        handleDeleteBox(state.selectedBoxId);
      } else if (e.key.toLowerCase() === 'v') {
        setTool('select');
      } else if (e.key.toLowerCase() === 'b') {
        setTool('draw');
      } else if (e.key.toLowerCase() === 'h') {
        setTool('pan');
      }
    });
  }

  bindEvents();
  renderAll();
})();
