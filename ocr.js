(function () {
  'use strict';

  const imageCache = new Map();
  let cachedWorker = null;
  let cachedLang = null;
  let activeProgressCb = null;

  function loadImage(url) {
    if (imageCache.has(url)) {
      return imageCache.get(url);
    }
    const promise = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = (err) => {
        imageCache.delete(url);
        reject(err || new Error('Failed to load image'));
      };
      img.src = url;
    });
    imageCache.set(url, promise);
    return promise;
  }

  function clearCachedImage(url) {
    if (url) imageCache.delete(url);
  }

  function toHex(r, g, b) {
    const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
    return (
      '#' +
      [clamp(r), clamp(g), clamp(b)]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')
    );
  }

  function colorDist(r1, g1, b1, r2, g2, b2) {
    return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
  }

  function medianChannel(values) {
    if (!values.length) return 0;
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  function getContrastOutline(textHex) {
    const clean = String(textHex || '#111111').replace('#', '');
    const r = parseInt(clean.slice(0, 2) || '17', 16);
    const g = parseInt(clean.slice(2, 4) || '17', 16);
    const b = parseInt(clean.slice(4, 6) || '17', 16);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    return lum > 135 ? '#0f172a' : '#ffffff';
  }

  function sampleBoxColors(ctx, imgWidth, imgHeight, x, y, w, h) {
    const pad = 4;
    const sx = Math.max(0, Math.floor(x - pad));
    const sy = Math.max(0, Math.floor(y - pad));
    const ex = Math.min(imgWidth, Math.ceil(x + w + pad));
    const ey = Math.min(imgHeight, Math.ceil(y + h + pad));
    const rw = Math.max(1, ex - sx);
    const rh = Math.max(1, ey - sy);

    const data = ctx.getImageData(sx, sy, rw, rh).data;
    const borderR = [];
    const borderG = [];
    const borderB = [];

    for (let py = 0; py < rh; py++) {
      for (let px = 0; px < rw; px++) {
        if (px >= 4 && py >= 4 && px < rw - 4 && py < rh - 4) continue;
        const idx = (py * rw + px) * 4;
        borderR.push(data[idx]);
        borderG.push(data[idx + 1]);
        borderB.push(data[idx + 2]);
      }
    }

    const bgR = medianChannel(borderR);
    const bgG = medianChannel(borderG);
    const bgB = medianChannel(borderB);

    let uniformCount = 0;
    for (let i = 0; i < borderR.length; i++) {
      if (colorDist(borderR[i], borderG[i], borderB[i], bgR, bgG, bgB) < 38) {
        uniformCount++;
      }
    }
    const bgUniformity = borderR.length > 0 ? uniformCount / borderR.length : 0;

    const fgR = [];
    const fgG = [];
    const fgB = [];
    const step = rw * rh > 20000 ? 2 : 1;

    for (let py = 4; py < rh - 4; py += step) {
      for (let px = 4; px < rw - 4; px += step) {
        const idx = (py * rw + px) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        if (colorDist(r, g, b, bgR, bgG, bgB) > 55) {
          fgR.push(r);
          fgG.push(g);
          fgB.push(b);
        }
      }
    }

    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
    let textR = bgLum > 128 ? 17 : 248;
    let textG = bgLum > 128 ? 17 : 248;
    let textB = bgLum > 128 ? 17 : 248;
    let textHueVariance = 0;

    if (fgR.length >= 6) {
      textR = medianChannel(fgR);
      textG = medianChannel(fgG);
      textB = medianChannel(fgB);

      let distSum = 0;
      for (let i = 0; i < fgR.length; i++) {
        distSum += colorDist(fgR[i], fgG[i], fgB[i], textR, textG, textB);
      }
      textHueVariance = distSum / fgR.length;
    }

    return {
      bgColor: toHex(bgR, bgG, bgB),
      textColor: toHex(textR, textG, textB),
      bgUniformity,
      textHueVariance,
    };
  }

  async function getOcrWorker(lang, onProgress) {
    activeProgressCb = onProgress || null;
    if (!window.Tesseract || typeof window.Tesseract.createWorker !== 'function') {
      throw new Error('OCR engine could not load. Please check internet connection or add boxes manually.');
    }
    if (cachedWorker && cachedLang === lang) {
      return cachedWorker;
    }
    if (cachedWorker) {
      await cachedWorker.terminate();
      cachedWorker = null;
    }
    const worker = await window.Tesseract.createWorker(lang, undefined, {
      logger: (m) => {
        if (m && (m.status === 'loading language traineddata' || m.status === 'initializing api')) {
          const pct = Math.round((m.progress || 0) * 100);
          if (activeProgressCb) activeProgressCb(`Preparing OCR (${lang}): ${pct}%`);
        }
      },
    });
    cachedWorker = worker;
    cachedLang = lang;
    return worker;
  }

  function cleanOcrText(raw) {
    return String(raw || '')
      .replace(/\r/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function isGarbageLine(text, confidence, width, height) {
    const stripped = text.replace(/\s+/g, '');
    if (!stripped) return true;
    if (width < 8 || height < 8) return true;
    if (confidence < 28) return true;
    if (/^[|\\/_\-=~.*•·`'"^°<>]+$/.test(stripped)) return true;
    if (stripped.length === 1 && !/[A-Za-z0-9\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF]/.test(stripped)) {
      return true;
    }
    return false;
  }

  function mergeLinesIntoBubbles(lines) {
    if (!lines.length) return [];
    const sorted = lines.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    const groups = [];

    for (const line of sorted) {
      let matchedGroup = null;
      for (const group of groups) {
        let gx0 = Infinity;
        let gy0 = Infinity;
        let gx1 = -Infinity;
        let gy1 = -Infinity;
        let totalH = 0;

        for (const item of group) {
          gx0 = Math.min(gx0, item.x);
          gy0 = Math.min(gy0, item.y);
          gx1 = Math.max(gx1, item.x + item.width);
          gy1 = Math.max(gy1, item.y + item.height);
          totalH += item.height;
        }

        const avgH = totalH / group.length;
        const refH = Math.max(avgH, line.height);
        const vGap = line.y - gy1;
        const overlapX = Math.min(gx1, line.x + line.width) - Math.max(gx0, line.x);
        const minW = Math.min(gx1 - gx0, line.width);
        const centerDistX = Math.abs((gx0 + gx1) / 2 - (line.x + line.width / 2));

        const closeVertically = vGap >= -refH * 0.5 && vGap <= refH * 1.15;
        const alignedHorizontally =
          overlapX > -refH * 0.6 ||
          centerDistX < Math.max(gx1 - gx0, line.width) * 0.65 ||
          overlapX > minW * 0.2;

        if (closeVertically && alignedHorizontally) {
          matchedGroup = group;
          break;
        }
      }

      if (matchedGroup) {
        matchedGroup.push(line);
      } else {
        groups.push([line]);
      }
    }

    return groups.map((group) => {
      group.sort((a, b) => a.y - b.y || a.x - b.x);
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      let confSum = 0;
      const textParts = [];

      for (const item of group) {
        x0 = Math.min(x0, item.x);
        y0 = Math.min(y0, item.y);
        x1 = Math.max(x1, item.x + item.width);
        y1 = Math.max(y1, item.y + item.height);
        confSum += item.confidence;
        textParts.push(item.text);
      }

      return {
        text: cleanOcrText(textParts.join('\n')),
        x: x0,
        y: y0,
        width: Math.max(10, x1 - x0),
        height: Math.max(10, y1 - y0),
        confidence: confSum / group.length,
      };
    });
  }

  function deduplicateMergedBoxes(boxes) {
    const result = [];
    for (const box of boxes) {
      const duplicateIdx = result.findIndex((existing) => {
        const ix0 = Math.max(existing.x, box.x);
        const iy0 = Math.max(existing.y, box.y);
        const ix1 = Math.min(existing.x + existing.width, box.x + box.width);
        const iy1 = Math.min(existing.y + existing.height, box.y + box.height);
        if (ix1 <= ix0 || iy1 <= iy0) return false;
        const interArea = (ix1 - ix0) * (iy1 - iy0);
        const minArea = Math.min(existing.width * existing.height, box.width * box.height);
        return interArea / minArea > 0.45;
      });

      if (duplicateIdx === -1) {
        result.push(box);
      } else if (box.text.length > result[duplicateIdx].text.length) {
        result[duplicateIdx] = box;
      }
    }
    return result;
  }

  const COMMON_SFX_WORDS = new Set([
    'bam', 'boom', 'pow', 'wham', 'thud', 'slam', 'crash', 'crack', 'snap', 'pop',
    'whoosh', 'swoosh', 'slash', 'swish', 'zing', 'clang', 'clank', 'bang', 'kaboom',
    'splat', 'splash', 'drip', 'tick', 'tock', 'buzz', 'ring', 'beep', 'roar', 'growl',
    'hiss', 'creak', 'rumble', 'tremble', 'shatter', 'smack', 'slap', 'punch', 'kick',
    'thump', 'step', 'tap', 'clack', 'sfx',
  ]);

  function classifyBox(text, width, height, imgWidth, bgColor, bgUniformity, textHueVariance, confidence) {
    const lines = text.split('\n').filter((l) => l.trim().length > 0);
    const lineCount = Math.max(1, lines.length);
    const estFontSize = Math.max(11, Math.min(72, Math.round((height / lineCount) * 0.72)));

    const normalizedWord = text.replace(/[^a-zA-Z]/g, '').toLowerCase();
    const isSingleShortWord = lineCount === 1 && text.trim().split(/\s+/).length <= 2;

    const hugeDisplayText =
      estFontSize > imgWidth * 0.082 ||
      (isSingleShortWord && estFontSize > 44 && bgUniformity < 0.65);
    const noisyArtworkText = bgUniformity < 0.34 && (textHueVariance > 48 || confidence < 62);
    const knownSfx = COMMON_SFX_WORDS.has(normalizedWord) && bgUniformity < 0.68;
    const veryLowConfSingle = isSingleShortWord && confidence < 45 && bgUniformity < 0.55;

    const isSfx = hugeDisplayText || noisyArtworkText || knownSfx || veryLowConfSingle;

    const bgHex = bgColor.replace('#', '');
    const r = parseInt(bgHex.slice(0, 2) || 'ff', 16);
    const g = parseInt(bgHex.slice(2, 4) || 'ff', 16);
    const b = parseInt(bgHex.slice(4, 6) || 'ff', 16);
    const bgLum = 0.299 * r + 0.587 * g + 0.114 * b;
    const aspect = width / Math.max(1, height);

    let category = 'dialogue';
    if (/^\(.*\)$/.test(text.trim()) || /^\[.*\]$/.test(text.trim())) {
      category = 'thinking';
    } else if (bgLum < 95 || (aspect > 2.3 && bgUniformity > 0.78 && lineCount <= 3)) {
      category = 'narration';
    }

    return { isSfx, category, estFontSize };
  }

  async function detectWithVisionAI(imageUrl, pageIndex, visionSettings, onProgress) {
    if (onProgress) onProgress('Running Vision AI bubble detection...');
    const img = await loadImage(imageUrl);
    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = img.naturalWidth;
    fullCanvas.height = img.naturalHeight;
    const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
    if (!fullCtx) throw new Error('Canvas 2D unavailable');
    fullCtx.drawImage(img, 0, 0);

    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const sendCanvas = document.createElement('canvas');
    sendCanvas.width = Math.round(img.naturalWidth * scale);
    sendCanvas.height = Math.round(img.naturalHeight * scale);
    const sCtx = sendCanvas.getContext('2d');
    if (sCtx) sCtx.drawImage(img, 0, 0, sendCanvas.width, sendCanvas.height);
    const dataUrl = sendCanvas.toDataURL('image/jpeg', 0.88);

    const prompt = [
      'Detect ONLY speech bubbles (dialogue), narration boxes (narration), and thought bubbles (thinking) in this comic/manhwa image.',
      'STRICTLY EXCLUDE SFX / sound effects / decorative background text.',
      'Return a JSON array where each element has:',
      '- "type": "dialogue" | "narration" | "thinking"',
      '- "box_2d": [ymin, xmin, ymax, xmax] normalized 0 to 1000',
      '- "text": exact original text inside the box',
      '- "fontSizePx": estimated font size in pixels relative to the image height',
      'Return ONLY valid JSON array.',
    ].join('\n');

    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error('Image encoding failed');
    const mimeType = match[1];
    const base64Data = match[2];

    let rawText = '[]';
    if (visionSettings.provider === 'gemini') {
      const targetModel = visionSettings.model || 'gemini-2.5-flash';
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        targetModel
      )}:generateContent?key=${encodeURIComponent(visionSettings.apiKey.trim())}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: base64Data } },
              ],
            },
          ],
          generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error((payload && payload.error && payload.error.message) || 'Gemini Vision error');
      rawText = (payload && payload.candidates && payload.candidates[0] && payload.candidates[0].content && payload.candidates[0].content.parts && payload.candidates[0].content.parts[0] && payload.candidates[0].content.parts[0].text) || '[]';
    } else {
      const endpointBase = (visionSettings.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const res = await fetch(`${endpointBase}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${visionSettings.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: visionSettings.model || 'gpt-4o-mini',
          temperature: 0.1,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error((payload && payload.error && payload.error.message) || 'Vision API error');
      rawText = (payload && payload.choices && payload.choices[0] && payload.choices[0].message && payload.choices[0].message.content) || '[]';
    }

    const cleaned = String(rawText || '[]')
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned);
    const boxes = [];
    let counter = 1;

    for (const item of parsed) {
      if (!item || !Array.isArray(item.box_2d) || item.box_2d.length < 4) continue;
      const ymin = item.box_2d[0];
      const xmin = item.box_2d[1];
      const ymax = item.box_2d[2];
      const xmax = item.box_2d[3];
      const x = Math.max(0, Math.round((xmin / 1000) * img.naturalWidth));
      const y = Math.max(0, Math.round((ymin / 1000) * img.naturalHeight));
      const width = Math.max(12, Math.round(((xmax - xmin) / 1000) * img.naturalWidth));
      const height = Math.max(12, Math.round(((ymax - ymin) / 1000) * img.naturalHeight));

      const colors = sampleBoxColors(fullCtx, img.naturalWidth, img.naturalHeight, x, y, width, height);
      const cat = item.type === 'narration' || item.type === 'thinking' ? item.type : 'dialogue';

      boxes.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        code: `P${pageIndex + 1}_B${counter++}`,
        type: cat,
        x,
        y,
        width,
        height,
        originalText: String(item.text || '').trim(),
        translatedText: '',
        fontSize: Math.max(11, Math.min(72, Math.round(item.fontSizePx || height * 0.25))),
        autoFit: true,
        textColor: colors.textColor,
        bgColor: colors.bgColor,
        fontFamily: "'Noto Sans Devanagari', 'Kalam', sans-serif",
        bold: cat !== 'thinking',
        italic: cat === 'thinking',
        align: 'center',
        outlineWidth: 0,
        outlineColor: getContrastOutline(colors.textColor),
        cleanFallback: 'none',
        source: 'auto',
        confidence: 95,
      });
    }

    return { boxes, filteredSfx: [] };
  }

  async function detectTextOnPage(imageUrl, pageIndex, lang, visionSettings, onProgress) {
    if (visionSettings && visionSettings.mode === 'vision_ai' && visionSettings.apiKey && visionSettings.apiKey.trim()) {
      return detectWithVisionAI(imageUrl, pageIndex, visionSettings, onProgress);
    }

    if (onProgress) onProgress('Loading image & OCR engine...');
    const img = await loadImage(imageUrl);
    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = img.naturalWidth;
    fullCanvas.height = img.naturalHeight;
    const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
    if (!fullCtx) throw new Error('Canvas 2D context unavailable');
    fullCtx.drawImage(img, 0, 0);

    const worker = await getOcrWorker(lang, onProgress);
    const psmSparse = (window.Tesseract && window.Tesseract.PSM && window.Tesseract.PSM.SPARSE_TEXT) || '11';
    await worker.setParameters({ tessedit_pageseg_mode: psmSparse });

    const sliceH = 1500;
    const overlap = 150;
    const totalH = img.naturalHeight;
    const totalW = img.naturalWidth;

    const slices = [];
    if (totalH <= sliceH + 200) {
      slices.push({ y: 0, h: totalH });
    } else {
      let cursor = 0;
      while (cursor < totalH) {
        const h = Math.min(sliceH, totalH - cursor);
        slices.push({ y: cursor, h });
        if (cursor + h >= totalH) break;
        cursor += sliceH - overlap;
      }
    }

    const rawLines = [];
    for (let i = 0; i < slices.length; i++) {
      const slice = slices[i];
      if (onProgress) {
        onProgress(
          slices.length > 1
            ? `Scanning strip slice ${i + 1}/${slices.length}...`
            : 'Detecting dialogue, narration & thinking...'
        );
      }

      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = totalW;
      sliceCanvas.height = slice.h;
      const sCtx = sliceCanvas.getContext('2d');
      if (!sCtx) continue;
      sCtx.drawImage(fullCanvas, 0, slice.y, totalW, slice.h, 0, 0, totalW, slice.h);

      const result = await worker.recognize(sliceCanvas, {}, { blocks: true });
      const lines = (result && result.data && result.data.lines) || [];
      for (const line of lines) {
        const text = cleanOcrText(line.text || '');
        const x = line.bbox.x0;
        const y = line.bbox.y0 + slice.y;
        const width = line.bbox.x1 - line.bbox.x0;
        const height = line.bbox.y1 - line.bbox.y0;
        if (isGarbageLine(text, line.confidence, width, height)) continue;
        rawLines.push({ text, x, y, width, height, confidence: line.confidence });
      }
    }

    const merged = deduplicateMergedBoxes(mergeLinesIntoBubbles(rawLines));
    const boxes = [];
    const filteredSfx = [];
    let keptCounter = 1;
    let sfxCounter = 1;

    for (const item of merged) {
      const padX = Math.max(6, Math.round(item.width * 0.06));
      const padY = Math.max(4, Math.round(item.height * 0.08));
      const bx = Math.max(0, Math.round(item.x - padX));
      const by = Math.max(0, Math.round(item.y - padY));
      const bw = Math.min(totalW - bx, Math.round(item.width + padX * 2));
      const bh = Math.min(totalH - by, Math.round(item.height + padY * 2));

      const colors = sampleBoxColors(fullCtx, totalW, totalH, bx, by, bw, bh);
      const info = classifyBox(
        item.text,
        bw,
        bh,
        totalW,
        colors.bgColor,
        colors.bgUniformity,
        colors.textHueVariance,
        item.confidence
      );

      const boxObj = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        code: info.isSfx ? `P${pageIndex + 1}_SFX${sfxCounter++}` : `P${pageIndex + 1}_B${keptCounter++}`,
        type: info.category,
        x: bx,
        y: by,
        width: bw,
        height: bh,
        originalText: item.text,
        translatedText: '',
        fontSize: info.estFontSize,
        autoFit: true,
        textColor: colors.textColor,
        bgColor: colors.bgColor,
        fontFamily: "'Noto Sans Devanagari', 'Kalam', sans-serif",
        bold: info.category !== 'thinking',
        italic: info.category === 'thinking',
        align: 'center',
        outlineWidth: 0,
        outlineColor: getContrastOutline(colors.textColor),
        cleanFallback: 'none',
        source: 'auto',
        confidence: Math.round(item.confidence),
      };

      if (info.isSfx) {
        filteredSfx.push(boxObj);
      } else {
        boxes.push(boxObj);
      }
    }

    return { boxes, filteredSfx };
  }

  async function ocrSingleRegion(imageUrl, rect, lang) {
    const img = await loadImage(imageUrl);
    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = img.naturalWidth;
    fullCanvas.height = img.naturalHeight;
    const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
    if (!fullCtx) throw new Error('Canvas unavailable');
    fullCtx.drawImage(img, 0, 0);

    const colors = sampleBoxColors(
      fullCtx,
      img.naturalWidth,
      img.naturalHeight,
      rect.x,
      rect.y,
      rect.width,
      rect.height
    );

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = Math.max(1, Math.round(rect.width));
    cropCanvas.height = Math.max(1, Math.round(rect.height));
    const cCtx = cropCanvas.getContext('2d');
    let text = '';
    let estFontSize = Math.max(12, Math.min(34, Math.round(rect.height * 0.24)));

    if (cCtx) {
      cCtx.drawImage(
        fullCanvas,
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        0,
        0,
        cropCanvas.width,
        cropCanvas.height
      );
      const worker = await getOcrWorker(lang);
      const psmBlock = (window.Tesseract && window.Tesseract.PSM && window.Tesseract.PSM.SINGLE_BLOCK) || '6';
      await worker.setParameters({ tessedit_pageseg_mode: psmBlock });
      const result = await worker.recognize(cropCanvas);
      text = cleanOcrText((result && result.data && result.data.text) || '');
      const lineCount = Math.max(1, ((result && result.data && result.data.lines) || []).length);
      if (text) {
        estFontSize = Math.max(11, Math.min(64, Math.round((rect.height / lineCount) * 0.68)));
      }
    }

    return {
      text,
      fontSize: estFontSize,
      textColor: colors.textColor,
      bgColor: colors.bgColor,
    };
  }

  window.MTOcr = {
    loadImage,
    clearCachedImage,
    sampleBoxColors,
    getContrastOutline,
    detectTextOnPage,
    ocrSingleRegion,
  };
})();
