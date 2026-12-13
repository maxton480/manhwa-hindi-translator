(function () {
  'use strict';

  function buildInstructionBlock(style, customInstruction) {
    const styleDesc =
      style === 'modern_hindi'
        ? 'Modern conversational Hindi (Devanagari script — natural spoken tone like modern Indian webtoons/dubbing, NOT overly formal/Sanskritized textbook Hindi. Use natural everyday Hindi words and occasional common English loanwords in Devanagari where natural, e.g., "क्या बकवास है!", "रुक जाओ!", "सिरियसली?").'
        : style === 'hinglish'
        ? 'Modern conversational Hinglish (Hindi written in Roman/Latin script — natural everyday Indian youth tone, e.g., "Kya bakwas hai!", "Ruk jao!", "Seriously?").'
        : (customInstruction && customInstruction.trim()) || 'Natural, modern conversational Hindi.';

    return [
      '=== AI TRANSLATION PROMPT (DO NOT REMOVE THIS SECTION WHEN SENDING TO AI) ===',
      'You are an expert Manhwa / Comic translator and localization editor.',
      `Task: Translate ALL comic lines listed below into: ${styleDesc}`,
      '',
      'Strict Rules:',
      '1. Understand the scene context across lines so pronouns, gender, formality (तुम/आप/तू), and emotion stay consistent.',
      '2. Respect the box type tag:',
      '   - [DIALOGUE] = spoken speech inside bubbles (punchy, natural, expressive)',
      '   - [NARRATION] = narrator captions / story boxes (smooth, dramatic or clear)',
      '   - [THINKING] = inner monologue / thoughts (personal, internal tone)',
      '3. Keep each translation concise enough to fit comfortably inside the original comic speech bubble.',
      '4. NEVER change, merge, skip, or rename any [P..._B...] ID tag.',
      '5. Output ONLY the translated entries in the EXACT same [ID] format (ideally as a downloadable .txt file or a single clean code block), with no extra commentary.',
      '',
      'Required Output Format Example:',
      '[P1_B1] अरे यार, तुम यहाँ क्या कर रहे हो?',
      '[P1_B2] मुझे लगा तुम चले गए होंगे।',
      '=== END OF PROMPT ===',
    ].join('\n');
  }

  function generateTranslationExport(pages, options) {
    const style = (options && options.style) || 'modern_hindi';
    const customInstruction = (options && options.customInstruction) || '';
    const format = (options && options.format) || 'txt';

    if (format === 'json') {
      const entries = [];
      pages.forEach((page, pageIdx) => {
        page.boxes.forEach((box) => {
          entries.push({
            id: box.code,
            page: pageIdx + 1,
            pageName: page.name,
            type: box.type.toUpperCase(),
            originalText: box.originalText,
            translatedText: box.translatedText || '',
          });
        });
      });

      return JSON.stringify(
        {
          ai_prompt: buildInstructionBlock(style, customInstruction),
          instructions_for_json_output:
            'Return a valid JSON object or array mapping each "id" to its "translatedText" in modern Hindi, keeping all IDs identical.',
          entries,
        },
        null,
        2
      );
    }

    const lines = [buildInstructionBlock(style, customInstruction), ''];
    pages.forEach((page, pageIdx) => {
      if (!page.boxes.length) return;
      lines.push(`--- PAGE ${pageIdx + 1}: ${page.name} ---`);
      page.boxes.forEach((box) => {
        const singleLineText = String(box.originalText || '').replace(/\n+/g, ' / ').trim() || '(empty)';
        lines.push(`[${box.code}] (${box.type.toUpperCase()}) ${singleLineText}`);
      });
      lines.push('');
    });

    return lines.join('\n');
  }

  function stripCodeFences(raw) {
    const trimmed = String(raw || '').trim();
    const fenceMatch = trimmed.match(/^```(?:json|txt|text|markdown)?\s*\n([\s\S]*?)\n```$/i);
    return fenceMatch ? fenceMatch[1].trim() : trimmed;
  }

  function normalizeCode(code) {
    return String(code || '').trim().toUpperCase().replace(/-/g, '_');
  }

  function cleanMatchedValue(val) {
    let cleaned = String(val || '').trim();
    cleaned = cleaned.replace(/^(?:\(|\[)(?:DIALOGUE|NARRATION|THINKING)(?:\)|\])\s*/i, '');
    cleaned = cleaned.replace(/\s+\/\s+/g, '\n');
    return cleaned.trim();
  }

  function parseTranslatedContent(rawInput) {
    const cleaned = stripCodeFences(rawInput);
    const map = new Map();

    if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
      try {
        const parsed = JSON.parse(cleaned);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item === 'object' && item.id) {
              const val = item.translatedText ?? item.translated ?? item.text ?? item.hindi;
              if (typeof val === 'string' && val.trim()) {
                map.set(normalizeCode(item.id), cleanMatchedValue(val));
              }
            }
          }
          if (map.size > 0) return map;
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.entries)) {
            for (const item of parsed.entries) {
              if (item && typeof item === 'object' && item.id) {
                const val = item.translatedText ?? item.translated ?? item.text ?? item.hindi;
                if (typeof val === 'string' && val.trim()) {
                  map.set(normalizeCode(item.id), cleanMatchedValue(val));
                }
              }
            }
          }
          for (const [k, v] of Object.entries(parsed)) {
            if (/^P\d+[_-]B\d+$/i.test(k) && typeof v === 'string' && v.trim()) {
              map.set(normalizeCode(k), cleanMatchedValue(v));
            }
          }
          if (map.size > 0) return map;
        }
      } catch (_err) {
        // Fallback to tagged parser
      }
    }

    const lines = cleaned.replace(/\r/g, '').split('\n');
    let activeCode = null;
    let activeBuffer = [];

    const flush = () => {
      if (activeCode && activeBuffer.length > 0) {
        const joined = cleanMatchedValue(activeBuffer.join('\n'));
        if (joined) map.set(activeCode, joined);
      }
      activeCode = null;
      activeBuffer = [];
    };

    const tagRegex = /^(?:\[?(P\d+[_-]B\d+)\]?)\s*(?::|-|–|=>)?\s*(.*)$/i;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (activeCode && activeBuffer.length > 0) flush();
        continue;
      }
      if (trimmed.startsWith('===') || /^---\s*PAGE\s+\d+/i.test(trimmed)) {
        flush();
        continue;
      }

      const match = trimmed.match(tagRegex);
      if (match) {
        flush();
        activeCode = normalizeCode(match[1]);
        if (match[2]) activeBuffer.push(match[2]);
      } else if (activeCode) {
        activeBuffer.push(trimmed);
      }
    }
    flush();

    return map;
  }

  function applyTranslatedContentToPages(pages, rawInput) {
    const map = parseTranslatedContent(rawInput);
    let matchedCount = 0;
    let totalBoxes = 0;
    const usedCodes = new Set();

    const updatedPages = pages.map((page) => ({
      ...page,
      boxes: page.boxes.map((box) => {
        totalBoxes++;
        const normCode = normalizeCode(box.code);
        const translated = map.get(normCode);
        if (translated !== undefined) {
          matchedCount++;
          usedCodes.add(normCode);
          return { ...box, translatedText: translated };
        }
        return box;
      }),
    }));

    const unmatchedCodes = [];
    for (const code of map.keys()) {
      if (!usedCodes.has(code)) unmatchedCodes.push(code);
    }

    return {
      pages: updatedPages,
      matchedCount,
      totalBoxes,
      unmatchedCodes,
    };
  }

  function reindexPageCodes(pages) {
    return pages.map((page, pageIdx) => ({
      ...page,
      boxes: page.boxes.map((box, boxIdx) => ({
        ...box,
        code: `P${pageIdx + 1}_B${boxIdx + 1}`,
      })),
    }));
  }

  window.MTSync = {
    generateTranslationExport,
    parseTranslatedContent,
    applyTranslatedContentToPages,
    reindexPageCodes,
  };
})();
