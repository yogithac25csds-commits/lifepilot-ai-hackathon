const {
  isValidIsoDate,
  getLocalTodayIso,
  scanAndValidate
} = require('./safetyValidator');

const { reasonWithAI } = require('./geminiReasoner');

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

// Convert date into YYYY-MM-DD format
function toIsoDate(year, month, day) {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');

  const candidate = `${y}-${m}-${d}`;

  return isValidIsoDate(candidate)
    ? candidate
    : null;
}

// Extract possible dates from the document
function parseDateCandidates(text) {
  const matches = [];
  const lines = text.split('\n');

  for (const line of lines) {
    const isDueLine =
      /(due\s*date|deadline|pay\s*by|before|expires|renewal\s*date|last\s*date|submission\s*deadline)/i.test(line);

    // YYYY-MM-DD
    for (const m of line.matchAll(
      /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g
    )) {
      const iso = toIsoDate(
        Number(m[1]),
        Number(m[2]),
        Number(m[3])
      );

      if (iso) {
        matches.push({
          iso,
          isDueLine,
          raw: m[0]
        });
      }
    }

    // DD/MM/YYYY or DD-MM-YYYY
    for (const m of line.matchAll(
      /\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/g
    )) {
      const iso = toIsoDate(
        Number(m[3]),
        Number(m[2]),
        Number(m[1])
      );

      if (iso) {
        matches.push({
          iso,
          isDueLine,
          raw: m[0]
        });
      }
    }

    // DD Month YYYY
    for (const m of line.matchAll(
      /\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?),?\s+(20\d{2})\b/gi
    )) {
      const monthNum = MONTHS[m[2].toLowerCase()];

      const iso = monthNum
        ? toIsoDate(
            Number(m[3]),
            monthNum,
            Number(m[1])
          )
        : null;

      if (iso) {
        matches.push({
          iso,
          isDueLine,
          raw: m[0]
        });
      }
    }

    // Month DD, YYYY
    for (const m of line.matchAll(
      /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})\b/gi
    )) {
      const monthNum = MONTHS[m[1].toLowerCase()];

      const iso = monthNum
        ? toIsoDate(
            Number(m[3]),
            monthNum,
            Number(m[2])
          )
        : null;

      if (iso) {
        matches.push({
          iso,
          isDueLine,
          raw: m[0]
        });
      }
    }
  }

  return matches;
}

// Extract deadline time
function parseTimeCandidate(text) {
  const lines = text.split('\n');

  for (const line of lines) {
    if (!/(time|cutoff|by|before|deadline|at)/i.test(line)) {
      continue;
    }

    // 12-hour format
    const m12 = line.match(
      /\b(\d{1,2}):(\d{2})\s*(AM|PM)\b/i
    );

    if (m12) {
      let hh = Number(m12[1]);
      const mm = Number(m12[2]);
      const meridiem = m12[3].toUpperCase();

      if (hh >= 1 && hh <= 12 && mm <= 59) {
        if (meridiem === 'PM' && hh !== 12) {
          hh += 12;
        }

        if (meridiem === 'AM' && hh === 12) {
          hh = 0;
        }

        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      }
    }

    // 24-hour format
    const m24 = line.match(
      /\b([01]?\d|2[0-3]):([0-5]\d)\b/
    );

    if (m24) {
      return `${String(Number(m24[1])).padStart(2, '0')}:${m24[2]}`;
    }
  }

  return '';
}

// Identify document type
function detectDocumentType(text) {
  const lower = text.toLowerCase();

  if (/electricity|power|kwh|meter|utility bill/.test(lower)) {
    return 'Electricity Bill';
  }

  if (/water bill|gas bill|broadband|internet bill/.test(lower)) {
    return 'Utility Bill';
  }

  if (/exam|tuition|semester|university|college|academic/.test(lower)) {
    return 'Education Fee / Notice';
  }

  if (/insurance|policy|premium/.test(lower)) {
    return 'Insurance Renewal';
  }

  if (/domain|hosting|subscription|license|renewal/.test(lower)) {
    return 'Subscription Renewal';
  }

  if (/tax|filing|compliance|government|passport|aadhaar|pan/.test(lower)) {
    return 'Government / Tax Notice';
  }

  if (/invoice|amount due|payable/.test(lower)) {
    return 'Invoice';
  }

  return 'Administrative Notice';
}

// Identify task category
function detectCategory(docType, text) {
  const explicit = text.match(
    /Category:\s*(Personal|Education|Work|Health|Other)/i
  );

  if (explicit) {
    const val = explicit[1];

    return val.charAt(0).toUpperCase() +
      val.slice(1).toLowerCase();
  }

  if (docType === 'Education Fee / Notice') {
    return 'Education';
  }

  if (
    docType === 'Subscription Renewal' ||
    docType === 'Invoice'
  ) {
    return 'Work';
  }

  if (/medical|clinic|health|pharmacy|doctor|insurance/i.test(text)) {
    return 'Health';
  }

  return 'Personal';
}

// Extract amount and currency
function extractAmount(text) {
  const m = text.match(
    /(?:Total\s+Amount\s+Due|Amount\s+Due|Examination\s+Fee|Fee|Amount|Total|Payable)\s*:?\s*(INR|USD|EUR|Rs\.?|₹|\$|€)?\s*([\d,]+(?:\.\d{1,2})?)/i
  );

  if (m) {
    return {
      currency: (m[1] || 'INR').replace(/\.$/, ''),
      amount: m[2],
    };
  }

  const symbolMatch = text.match(
    /(₹|INR|USD|\$|€)\s*([\d,]+(?:\.\d{1,2})?)/i
  );

  if (symbolMatch) {
    return {
      currency: symbolMatch[1],
      amount: symbolMatch[2],
    };
  }

  return {
    currency: '',
    amount: ''
  };
}

// Extract document issuer
function extractIssuer(text, filename) {
  const explicit = text.match(
    /(?:Issuer|From|Vendor|Provider|Biller|Company)\s*:\s*([^\n]+)/i
  );

  if (explicit) {
    return explicit[1].trim().slice(0, 60);
  }

  const firstLine = text
    .split('\n')
    .map((l) => l.trim())
    .find(
      (l) =>
        l.length > 3 &&
        !l.startsWith('DOCUMENT TYPE')
    );

  if (firstLine) {
    return firstLine
      .replace(/^#+\s*/, '')
      .slice(0, 60);
  }

  return filename;
}

// Extract required action
function extractRequiredAction(text, docType, amountObj) {
  const actionLine = text.match(
    /(?:Required\s+Action|Action\s+Required|Next\s+Step)\s*:\s*([^\n]+)/i
  );

  if (actionLine) {
    return actionLine[1].trim();
  }

  if (amountObj.amount) {
    return `Review and settle ${docType.toLowerCase()} (${amountObj.currency} ${amountObj.amount}) before deadline.`;
  }

  return `Review and complete required action for ${docType.toLowerCase()}.`;
}

// Calculate priority based on deadline
function computePriority(dueDate) {
  if (!dueDate) return 'Medium';

  const today = new Date(
    `${getLocalTodayIso()}T00:00:00`
  );

  const due = new Date(
    `${dueDate}T00:00:00`
  );

  const diffDays = Math.round(
    (due - today) / (1000 * 60 * 60 * 24)
  );

  if (diffDays <= 3) return 'High';
  if (diffDays <= 10) return 'Medium';

  return 'Low';
}

// Local deterministic reasoning engine
function runDeterministicReasoning({
  extractedText,
  filename
}) {
  const docType = detectDocumentType(extractedText);

  const issuer = extractIssuer(
    extractedText,
    filename
  );

  const amountObj = extractAmount(extractedText);

  const dateMatches = parseDateCandidates(
    extractedText
  );

  const dueLineDates = [
    ...new Set(
      dateMatches
        .filter((d) => d.isDueLine)
        .map((d) => d.iso)
    )
  ];

  const allDates = [
    ...new Set(
      dateMatches.map((d) => d.iso)
    )
  ];

  let dueDate = '';
  let hasAmbiguousDeadlines = false;

  if (dueLineDates.length === 1) {
    dueDate = dueLineDates[0];

  } else if (dueLineDates.length > 1) {
    dueDate = dueLineDates[0];
    hasAmbiguousDeadlines = true;

  } else if (allDates.length > 0) {
    dueDate = allDates[allDates.length - 1];

    if (allDates.length > 1) {
      hasAmbiguousDeadlines = true;
    }
  }

  const dueTime = parseTimeCandidate(extractedText);

  const requiredAction = extractRequiredAction(
    extractedText,
    docType,
    amountObj
  );

  const category = detectCategory(
    docType,
    extractedText
  );

  const priority = computePriority(dueDate);

  const amountLabel = amountObj.amount
    ? ` (${amountObj.currency} ${amountObj.amount})`
    : '';

  const title =
    `${docType}${amountLabel} — ${issuer}`
      .slice(0, 120);

  // Calculate extraction confidence
  let confidence = 0.4;

  if (dueDate) {
    confidence += 0.3;
  }

  if (docType !== 'Administrative Notice') {
    confidence += 0.15;
  }

  if (
    amountObj.amount ||
    /Required\s+Action/i.test(extractedText)
  ) {
    confidence += 0.15;
  }

  confidence = Number(
    Math.min(confidence, 0.98).toFixed(2)
  );

  return {
    engineMode: 'deterministic-fallback',
    usedFallback: true,
    fallbackReason:
      'Using local deterministic Life Admin engine.',

    documentType: docType,
    issuer,
    amount: amountObj.amount,
    currency: amountObj.currency,
    dueDate,
    dueTime,

    detectedDates: dueLineDates.length
      ? dueLineDates
      : allDates,

    hasAmbiguousDeadlines,
    requiredAction,
    title,

    description:
      `${requiredAction} [Source: ${filename}]`,

    priority,
    category,
    estimatedMinutes: 30,
    confidence,
    externalTransmission: false
  };
}

// Phase 5: Main reasoning engine
async function reasonAboutDocument({
  extractedText,
  filename,
  allowMockAi = false,
  signal = null
}) {
  // Check cancellation before reasoning
  if (signal?.aborted) {
    throw signal.reason ||
      new Error('Reasoning cancelled.');
  }

  // Step 1: Extract information locally
  const localResult = runDeterministicReasoning({
    extractedText,
    filename
  });

  // Step 2: Preliminary safety validation
  const safety = scanAndValidate({
    extractedText,
    extractionResult: localResult
  });

  // Step 3: Keep unsafe or ambiguous documents
  // in local reasoning mode
  if (safety.blocked || safety.requiresApproval) {
    return {
      ...localResult,

      engineMode: 'deterministic-fallback',
      usedFallback: true,

      fallbackReason:
        'Document requires safety review.',

      externalTransmission: false
    };
  }

  // Check cancellation again
  if (signal?.aborted) {
    throw signal.reason ||
      new Error('Reasoning cancelled.');
  }

  // Step 4: Process through local mock AI adapter
  const result = await reasonWithAI({
    localResult,
    allowMockAi,
    signal
  });

  // Step 5: Return validated result
  return result;
}

module.exports = {
  reasonAboutDocument,
  runDeterministicReasoning
};