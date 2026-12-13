(function () {
  'use strict';

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function buildFontString(box, fontSize) {
    const style = box.italic ? 'italic ' : '';
    const weight = box.bold ? '700 ' : '400 ';
    return `${style}${weight}${fontSize}px ${box.fontFamily}`;
  }

  function wrapTextLines(ctx, text, maxWidth) {
    const paragraphs = String(text || '').replace(/\r/g, '').split('\n');
    const lines = [];

    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (!trimmed) {
        lines.push('');
        continue;
      }
      const words = trimmed.split(/\s+/);
      let current = '';

      for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (ctx.measureText(candidate).width <= maxWidth) {
          current = candidate;
        } else if (current) {
          lines.push(current);
          current = word;
        } else {
          const units = Array.from(word);
          let chunk = '';
          for (const ch of units) {
            const next = chunk + ch;
            if (ctx.measureText(next).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = next;
            }
          }
          current = chunk;
        }
      }
      if (current) lines.push(current);
    }

    return lines.length > 0 ? lines : [''];
  }

  function layoutBoxText(ctx, box, textToDraw) {
    const padX = Math.max(4, Math.min(14, box.width * 0.08));
    const padY = Math.max(3, Math.min(12, box.height * 0.07));
    const availW = Math.max(12, box.width - padX * 2);
    const availH = Math.max(12, box.height - padY * 2);

    let size = Math.max(9, Number(box.fontSize) || 18);
    if (!box.autoFit) {
      ctx.font = buildFontString(box, size);
      const lines = wrapTextLines(ctx, textToDraw, availW);
      return { fontSize: size, lines, lineHeight: size * 1.24 };
    }

    const minSize = 9;
    let bestSize = minSize;
    let bestLines = [textToDraw];

    while (size >= minSize) {
      ctx.font = buildFontString(box, size);
      const lines = wrapTextLines(ctx, textToDraw, availW);
      const lineHeight = size * 1.22;
      const totalHeight = lines.length * lineHeight;
      const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 0);

      if (totalHeight <= availH && widest <= availW + 2) {
        bestSize = size;
        bestLines = lines;
        break;
      }
      bestSize = size;
      bestLines = lines;
      size -= 1;
    }

    return { fontSize: bestSize, lines: bestLines, lineHeight: bestSize * 1.22 };
  }

  function drawCleanPatch(targetCtx, cleanImg, page, box) {
    const expand = Number(page.blendExpand) || 0;
    const feather = Number(page.blendFeather) || 0;
    const totalPad = expand + feather;

    const sx = Math.max(0, Math.floor(box.x - totalPad));
    const sy = Math.max(0, Math.floor(box.y - totalPad));
    const ex = Math.min(page.width, Math.ceil(box.x + box.width + totalPad));
    const ey = Math.min(page.height, Math.ceil(box.y + box.height + totalPad));
    const pw = Math.max(1, ex - sx);
    const ph = Math.max(1, ey - sy);

    const patchCanvas = document.createElement('canvas');
    patchCanvas.width = pw;
    patchCanvas.height = ph;
    const pCtx = patchCanvas.getContext('2d');
    if (!pCtx) return;

    const scaleX = cleanImg.naturalWidth / page.width;
    const scaleY = cleanImg.naturalHeight / page.height;
    pCtx.drawImage(
      cleanImg,
      sx * scaleX,
      sy * scaleY,
      pw * scaleX,
      ph * scaleY,
      0,
      0,
      pw,
      ph
    );

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = pw;
    maskCanvas.height = ph;
    const mCtx = maskCanvas.getContext('2d');
    if (mCtx) {
      const innerX = box.x - expand - sx;
      const innerY = box.y - expand - sy;
      const innerW = box.width + expand * 2;
      const innerH = box.height + expand * 2;
      const radius = Math.min(18, Math.min(innerW, innerH) * 0.25);

      if (feather > 0 && 'filter' in mCtx) {
        mCtx.filter = `blur(${feather}px)`;
      }
      mCtx.fillStyle = '#ffffff';
      drawRoundedRectPath(mCtx, innerX, innerY, innerW, innerH, radius);
      mCtx.fill();

      pCtx.globalCompositeOperation = 'destination-in';
      pCtx.drawImage(maskCanvas, 0, 0);
    }

    targetCtx.save();
    targetCtx.globalAlpha = typeof page.blendOpacity === 'number' ? page.blendOpacity : 1;
    targetCtx.drawImage(patchCanvas, sx, sy);
    targetCtx.restore();
  }

  function drawFallbackClean(ctx, box) {
    if (box.cleanFallback === 'none') return;
    ctx.save();
    ctx.fillStyle = box.bgColor;

    if (box.cleanFallback === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(
        box.x + box.width / 2,
        box.y + box.height / 2,
        box.width / 2 + 2,
        box.height / 2 + 2,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    } else {
      const radius = Math.min(14, Math.min(box.width, box.height) * 0.2);
      drawRoundedRectPath(ctx, box.x - 1, box.y - 1, box.width + 2, box.height + 2, radius);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBoxText(ctx, box, textToDraw) {
    if (!textToDraw.trim()) return;

    const layout = layoutBoxText(ctx, box, textToDraw);
    ctx.save();
    ctx.font = buildFontString(box, layout.fontSize);
    ctx.textBaseline = 'middle';
    ctx.textAlign = box.align || 'center';

    const padX = Math.max(4, Math.min(14, box.width * 0.08));
    const anchorX =
      box.align === 'left'
        ? box.x + padX
        : box.align === 'right'
        ? box.x + box.width - padX
        : box.x + box.width / 2;

    const totalTextH = layout.lines.length * layout.lineHeight;
    let cursorY = box.y + (box.height - totalTextH) / 2 + layout.lineHeight / 2;

    for (const line of layout.lines) {
      if (box.outlineWidth > 0) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = box.outlineWidth * 2;
        ctx.strokeStyle = box.outlineColor || '#ffffff';
        ctx.strokeText(line, anchorX, cursorY);
      }
      ctx.fillStyle = box.textColor || '#111111';
      ctx.fillText(line, anchorX, cursorY);
      cursorY += layout.lineHeight;
    }

    ctx.restore();
  }

  async function renderPageToCanvas(canvas, page, viewMode) {
    if (canvas.width !== page.width) canvas.width = page.width;
    if (canvas.height !== page.height) canvas.height = page.height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const origImg = await window.MTOcr.loadImage(page.originalUrl);
    ctx.clearRect(0, 0, page.width, page.height);
    ctx.drawImage(origImg, 0, 0, page.width, page.height);

    if (viewMode === 'original') return;

    if (page.cleanUrl && page.blendMode !== 'none') {
      const cleanImg = await window.MTOcr.loadImage(page.cleanUrl);
      if (page.blendMode === 'full') {
        ctx.save();
        ctx.globalAlpha = typeof page.blendOpacity === 'number' ? page.blendOpacity : 1;
        ctx.drawImage(cleanImg, 0, 0, page.width, page.height);
        ctx.restore();
      } else if (page.blendMode === 'region') {
        for (const box of page.boxes) {
          drawCleanPatch(ctx, cleanImg, page, box);
        }
      }
    }

    for (const box of page.boxes) {
      if (box.cleanFallback !== 'none') {
        drawFallbackClean(ctx, box);
      }
    }

    if (viewMode === 'clean_only') return;

    for (const box of page.boxes) {
      const text = String(box.translatedText || '').trim();
      if (text) {
        drawBoxText(ctx, box, text);
      }
    }
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error(`Failed to encode image as ${mime}`));
            return;
          }
          resolve(blob);
        },
        mime,
        quality
      );
    });
  }

  function replaceExtension(filename, mime) {
    const base = String(filename || 'comic').replace(/\.[^.]+$/, '');
    const ext = mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg';
    return `${base}_translated.${ext}`;
  }

  async function encodeWithTargetSize(canvas, mime, targetBytes) {
    const highQ = 0.92;
    const highBlob = await canvasToBlob(canvas, mime, highQ);
    if (highBlob.size <= targetBytes) {
      return { blob: highBlob, quality: highQ };
    }

    let low = 0.2;
    let high = highQ;
    let bestBlob = null;
    let bestQ = low;

    for (let i = 0; i < 8; i++) {
      const mid = (low + high) / 2;
      const blob = await canvasToBlob(canvas, mime, mid);
      if (blob.size <= targetBytes) {
        bestBlob = blob;
        bestQ = mid;
        low = mid;
      } else {
        high = mid;
      }
    }

    if (bestBlob) {
      return { blob: bestBlob, quality: Number(bestQ.toFixed(2)) };
    }

    const fallbackBlob = await canvasToBlob(canvas, mime, 0.18);
    return { blob: fallbackBlob, quality: 0.18 };
  }

  async function exportPageImage(page, options) {
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(canvas, page, 'translated');

    const ratio = (options && options.maxSizeRatio) || 1.0;
    const targetBytes = Math.max(8 * 1024, Math.round(page.originalBytes * ratio));
    const origMime =
      page.originalMime === 'image/webp'
        ? 'image/webp'
        : page.originalMime === 'image/png'
        ? 'image/png'
        : 'image/jpeg';

    let chosenMime = options && options.format !== 'auto' ? options.format : origMime;

    if (!options || !options.matchOriginalSize) {
      const q = chosenMime === 'image/png' ? undefined : 0.92;
      const blob = await canvasToBlob(canvas, chosenMime, q);
      return {
        blob,
        filename: replaceExtension(page.name, chosenMime),
        actualBytes: blob.size,
        originalBytes: page.originalBytes,
        mimeType: chosenMime,
        qualityUsed: q !== undefined ? q : null,
      };
    }

    if (chosenMime === 'image/png') {
      const pngBlob = await canvasToBlob(canvas, 'image/png');
      if (pngBlob.size <= targetBytes || (options && options.format === 'image/png')) {
        return {
          blob: pngBlob,
          filename: replaceExtension(page.name, 'image/png'),
          actualBytes: pngBlob.size,
          originalBytes: page.originalBytes,
          mimeType: 'image/png',
          qualityUsed: null,
        };
      }
      chosenMime = 'image/webp';
    }

    const encoded = await encodeWithTargetSize(canvas, chosenMime, targetBytes);
    return {
      blob: encoded.blob,
      filename: replaceExtension(page.name, chosenMime),
      actualBytes: encoded.blob.size,
      originalBytes: page.originalBytes,
      mimeType: chosenMime,
      qualityUsed: encoded.quality,
    };
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function exportAllPagesZip(pages, options, onProgress) {
    if (!window.JSZip) {
      throw new Error('JSZip library could not load. Please check internet connection or download pages individually.');
    }
    const zip = new window.JSZip();
    let totalBytes = 0;
    let originalTotalBytes = 0;

    for (let i = 0; i < pages.length; i++) {
      if (onProgress) onProgress(i + 1, pages.length);
      const res = await exportPageImage(pages[i], options);
      zip.file(res.filename, res.blob);
      totalBytes += res.actualBytes;
      originalTotalBytes += res.originalBytes;
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    return { blob: zipBlob, totalBytes, originalTotalBytes };
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    return `${(kb / 1024).toFixed(2)} MB`;
  }

  async function createSampleComicFiles() {
    const w = 900;
    const h = 1280;

    const drawBase = (ctx, withText) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = '#dbeafe';
      ctx.fillRect(36, 36, w - 72, 560);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 6;
      ctx.strokeRect(36, 36, w - 72, 560);

      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(250, 390, 95, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(150, 470, 200, 126);

      ctx.fillStyle = '#1e293b';
      ctx.fillRect(64, 62, 420, 118);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3;
      ctx.strokeRect(64, 62, 420, 118);

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(610, 270, 210, 105, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = '#fde68a';
      ctx.fillRect(36, 626, w - 72, 618);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 6;
      ctx.strokeRect(36, 626, w - 72, 618);

      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(650, 960, 100, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(540, 1045, 220, 195);

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.ellipse(275, 800, 195, 95, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.save();
      ctx.translate(220, 1110);
      ctx.rotate(-0.18);
      ctx.font = '900 96px sans-serif';
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#7f1d1d';
      ctx.strokeText('BOOM!', 0, 0);
      ctx.fillStyle = '#ef4444';
      ctx.fillText('BOOM!', 0, 0);
      ctx.restore();

      if (!withText) return;

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Late that night, the city', 274, 104);
      ctx.fillText('fell completely silent.', 274, 140);

      ctx.fillStyle = '#111827';
      ctx.font = '700 28px sans-serif';
      ctx.fillText('Hey! Did you hear', 610, 248);
      ctx.fillText('that strange noise?', 610, 288);

      ctx.fillStyle = '#1e293b';
      ctx.font = 'italic 600 25px sans-serif';
      ctx.fillText('(Something is wrong...', 275, 780);
      ctx.fillText('I should run now.)', 275, 818);
    };

    const toJpgFile = (canvas, name, quality) =>
      new Promise((resolve) => {
        canvas.toBlob(
          (blob) => resolve(new File([blob], name, { type: 'image/jpeg' })),
          'image/jpeg',
          quality
        );
      });

    const origCanvas = document.createElement('canvas');
    origCanvas.width = w;
    origCanvas.height = h;
    drawBase(origCanvas.getContext('2d'), true);

    const cleanCanvas = document.createElement('canvas');
    cleanCanvas.width = w;
    cleanCanvas.height = h;
    drawBase(cleanCanvas.getContext('2d'), false);

    const [originalFile, cleanFile] = await Promise.all([
      toJpgFile(origCanvas, 'chapter1_page1.jpg', 0.85),
      toJpgFile(cleanCanvas, 'chapter1_page1_clean.jpg', 0.85),
    ]);

    return { originalFile, cleanFile };
  }

  window.MTRender = {
    renderPageToCanvas,
    exportPageImage,
    exportAllPagesZip,
    triggerBlobDownload,
    formatBytes,
    createSampleComicFiles,
  };
})();
