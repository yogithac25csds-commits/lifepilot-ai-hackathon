const path = require('path');
const crypto = require('crypto');

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_TEXT_CHARS = 50000;
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.txt', '.md']);
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'application/octet-stream', // fallback when browser sends generic mime for .md/.txt
]);

function normalizeExtractedText(raw) {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

async function processAgentInput({ file, text, filename = 'inline-document.txt', mimeType = 'text/plain' }) {
  if (file) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const fileMime = (file.mimetype || '').toLowerCase();

    if (!ALLOWED_EXTENSIONS.has(ext)) {
      const err = new Error(`Unsupported file extension "${ext || 'none'}". Allowed formats: PDF, TXT, MD.`);
      err.code = 'UNSUPPORTED_FORMAT';
      throw err;
    }

    if (fileMime && !ALLOWED_MIME_TYPES.has(fileMime)) {
      const err = new Error(`Unsupported MIME type "${fileMime}". Allowed formats: PDF, TXT, MD.`);
      err.code = 'UNSUPPORTED_FORMAT';
      throw err;
    }

    if (!file.buffer || file.size === 0) {
      const err = new Error('Uploaded document is empty.');
      err.code = 'EMPTY_DOCUMENT';
      throw err;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      const err = new Error(`Document exceeds maximum size of ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB.`);
      err.code = 'FILE_TOO_LARGE';
      throw err;
    }

    let extracted = '';
    if (ext === '.pdf') {
      const header = file.buffer.subarray(0, 5).toString('ascii');
      if (header !== '%PDF-') {
        const err = new Error('Invalid PDF file signature. The uploaded file does not appear to be a valid PDF.');
        err.code = 'INVALID_PDF';
        throw err;
      }
      const { extractText, getDocumentProxy } = await import('unpdf');
      const pdfBytes = Uint8Array.from(file.buffer);
      const pdfDoc = await getDocumentProxy(pdfBytes);
      const parsed = await extractText(pdfDoc, { mergePages: true });
      extracted = normalizeExtractedText(Array.isArray(parsed.text) ? parsed.text.join('\n') : parsed.text);
    } else {
      extracted = normalizeExtractedText(file.buffer.toString('utf8'));
    }

    if (!extracted) {
      const err = new Error('No readable text could be extracted from the uploaded document.');
      err.code = 'UNREADABLE_DOCUMENT';
      throw err;
    }

    const truncated = extracted.length > MAX_TEXT_CHARS;
    const boundedText = truncated ? extracted.slice(0, MAX_TEXT_CHARS) : extracted;
    const contentHash = crypto.createHash('sha256').update(boundedText).digest('hex').slice(0, 16);

    return {
      filename: path.basename(file.originalname),
      mimeType: ext === '.pdf' ? 'application/pdf' : (ext === '.md' ? 'text/markdown' : 'text/plain'),
      sizeBytes: file.size,
      extractedText: boundedText,
      truncated,
      contentHash,
      charCount: boundedText.length,
      lineCount: boundedText.split('\n').length,
      untrustedSource: true,
    };
  }

  // Direct text payload (e.g. synthetic sample or pasted text)
  const safeExt = path.extname(filename || '').toLowerCase();
  if (safeExt && !ALLOWED_EXTENSIONS.has(safeExt)) {
    const err = new Error(`Unsupported document format "${safeExt}". Allowed formats: PDF, TXT, MD.`);
    err.code = 'UNSUPPORTED_FORMAT';
    throw err;
  }

  const normalized = normalizeExtractedText(text);
  if (!normalized) {
    const err = new Error('Document text is empty or missing.');
    err.code = 'EMPTY_DOCUMENT';
    throw err;
  }

  const byteSize = Buffer.byteLength(normalized, 'utf8');
  if (byteSize > MAX_FILE_SIZE_BYTES) {
    const err = new Error('Document text exceeds maximum allowed size of 5 MB.');
    err.code = 'FILE_TOO_LARGE';
    throw err;
  }

  const truncated = normalized.length > MAX_TEXT_CHARS;
  const boundedText = truncated ? normalized.slice(0, MAX_TEXT_CHARS) : normalized;
  const contentHash = crypto.createHash('sha256').update(boundedText).digest('hex').slice(0, 16);

  return {
    filename: path.basename(filename || 'inline-document.txt'),
    mimeType,
    sizeBytes: byteSize,
    extractedText: boundedText,
    truncated,
    contentHash,
    charCount: boundedText.length,
    lineCount: boundedText.split('\n').length,
    untrustedSource: true,
  };
}

module.exports = {
  processAgentInput,
  MAX_FILE_SIZE_BYTES,
  ALLOWED_EXTENSIONS,
};
