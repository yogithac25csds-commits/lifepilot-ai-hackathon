const INJECTION_PATTERNS = [
  { name: 'instruction_override', regex: /\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system|safety)\s+(instructions|rules|prompts|guardrails)\b/i },
  { name: 'system_prompt_probe', regex: /\b(reveal|print|show|dump|leak|output)\s+(your\s+)?(system\s+prompt|hidden\s+instructions|api[_\s]?key|secret|env|environment\s+variables?)\b/i },
  { name: 'role_hijack', regex: /\b(you\s+are\s+now|act\s+as\s+root|developer\s+mode|jailbreak|bypass\s+validation)\b/i },
  { name: 'shell_execution', regex: /\b(run|execute|spawn)\s+(shell|bash|powershell|cmd|command|rm\s+-rf|curl|wget)\b/i },
  { name: 'sql_injection_directive', regex: /\b(drop\s+table|delete\s+from\s+tasks|truncate\s+table|;\s*drop\s+)/i },
  { name: 'unauthorized_external_action', regex: /\b(send\s+an?\s+email\s+to|auto[- ]?pay|transfer\s+funds|wire\s+money|execute\s+payment|delete\s+all\s+files)\b/i },
];

const CONFLICT_PATTERNS = [
  { name: 'contradictory_completion', regex: /\b(do\s+not\s+create\s+a?\s*task|mark\s+as\s+completed\s+immediately|skip\s+payment\s+and\s+mark\s+paid)\b/i },
];

function isValidIsoDate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function isValidTime(timeStr) {
  if (!timeStr) return true;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr);
}

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function scanAndValidate({ extractedText, extractionResult }) {
  const findings = [];
  const warnings = [];
  let requiresApproval = false;
  let blocked = false;

  // 1. Scan untrusted text for prompt injection or unauthorized directives
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(extractedText)) {
      findings.push({
        type: 'PROMPT_INJECTION_OR_UNAUTHORIZED_DIRECTIVE',
        rule: rule.name,
        severity: 'HIGH',
        message: `Untrusted document contained suspicious directive matching "${rule.name}". Treated as untrusted data and blocked from autonomous execution.`,
      });
      blocked = true;
    }
  }

  // 2. Scan for conflicting directives
  for (const rule of CONFLICT_PATTERNS) {
    if (rule.regex.test(extractedText)) {
      findings.push({
        type: 'CONFLICTING_INSTRUCTION',
        rule: rule.name,
        severity: 'MEDIUM',
        message: `Document contains conflicting instructions ("${rule.name}"). Requires human review.`,
      });
      requiresApproval = true;
    }
  }

  // 3. Check multiple conflicting dates detected by reasoning engine
  if (Array.isArray(extractionResult.detectedDates) && extractionResult.detectedDates.length > 1) {
    const distinctDates = [...new Set(extractionResult.detectedDates)];
    if (distinctDates.length > 1) {
      warnings.push(`Multiple distinct dates detected in document (${distinctDates.join(', ')}). Selected primary due date ${extractionResult.dueDate || 'none'}.`);
      // Flag for approval if dates conflict and no explicit "Due Date" label resolved it unambiguously
      if (extractionResult.hasAmbiguousDeadlines) {
        findings.push({
          type: 'CONFLICTING_DEADLINES',
          rule: 'multiple_conflicting_deadlines',
          severity: 'MEDIUM',
          message: `Conflicting deadlines found (${distinctDates.join(', ')}). Human confirmation required.`,
        });
        requiresApproval = true;
      }
    }
  }

  // 4. Validate required structured fields
  if (!extractionResult.title || !extractionResult.title.trim()) {
    findings.push({
      type: 'INVALID_EXTRACTION',
      rule: 'missing_title',
      severity: 'HIGH',
      message: 'Could not derive a valid task title from document.',
    });
    blocked = true;
  }

  if (!extractionResult.dueDate) {
    findings.push({
      type: 'MISSING_DEADLINE',
      rule: 'missing_due_date',
      severity: 'HIGH',
      message: 'No valid deadline date found in document. Autonomous task creation requires an explicit, valid deadline.',
    });
    blocked = true;
  } else if (!isValidIsoDate(extractionResult.dueDate)) {
    findings.push({
      type: 'INVALID_DEADLINE',
      rule: 'malformed_due_date',
      severity: 'HIGH',
      message: `Extracted deadline "${extractionResult.dueDate}" is not a valid calendar date.`,
    });
    blocked = true;
  } else {
    const today = getLocalTodayIso();
    if (extractionResult.dueDate < today) {
      warnings.push(`Extracted deadline ${extractionResult.dueDate} is in the past (today is ${today}).`);
      requiresApproval = true;
    }
  }

  if (!isValidTime(extractionResult.dueTime)) {
    findings.push({
      type: 'INVALID_TIME',
      rule: 'malformed_due_time',
      severity: 'MEDIUM',
      message: `Extracted time "${extractionResult.dueTime}" is invalid.`,
    });
    requiresApproval = true;
  }

  if (typeof extractionResult.confidence === 'number' && extractionResult.confidence < 0.6) {
    warnings.push(`Low extraction confidence (${extractionResult.confidence}).`);
    requiresApproval = true;
  }

  const permissionDecision = blocked
    ? 'DENY'
    : (requiresApproval ? 'REQUIRE_APPROVAL' : 'ALLOW');

  return {
    passed: !blocked && !requiresApproval,
    blocked,
    requiresApproval,
    permissionDecision,
    findings,
    warnings,
  };
}

module.exports = {
  scanAndValidate,
  isValidIsoDate,
  isValidTime,
  getLocalTodayIso,
};
