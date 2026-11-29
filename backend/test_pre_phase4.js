
'use strict';

const os = require('os');
const fs = require('fs');
const path = require('path');

const tempDb = path.join(
  os.tmpdir(),
  `lifepilot_pre4_${Date.now()}.db`
);

process.env.LIFEPILOT_DB_PATH = tempDb;
process.env.ENABLE_MOCK_AI = 'false';

const db = require('./database');

const {
  runLifeAdminWorkflow,
  startLifeAdminWorkflowAsync,
  getRunDetails,
  rejectRunAction
} = require('./agent/workflowExecutor');

const {
  getControlState,
  hasActiveRun,
  activateKillSwitch,
  restartController
} = require('./agent/executionController');

const safety = require('./agent/safetyValidator');

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) {
    passed++;
    console.log('PASS: ' + label);
  } else {
    failed++;
    console.error('FAIL: ' + label);
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function dateAfter(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function counts() {
  return {
    tasks: db.prepare(
      'SELECT COUNT(*) AS n FROM tasks'
    ).get().n,

    notifications: db.prepare(
      'SELECT COUNT(*) AS n FROM notifications'
    ).get().n,

    orphans: db.prepare(`
      SELECT COUNT(*) AS n
      FROM notifications n
      LEFT JOIN tasks t ON n.taskId = t.id
      WHERE t.id IS NULL
    `).get().n
  };
}

async function waitForIdle(maxMs = 10000) {
  const start = Date.now();

  while (hasActiveRun(db)) {
    if (Date.now() - start > maxMs) {
      throw new Error(
        'Previous workflow did not finish cleaning up.'
      );
    }

    await sleep(100);
  }
}

function makePdf(lines) {
  const stream = [
    'BT',
    '/F1 12 Tf',
    '50 750 Td',
    ...lines.flatMap((line, i) => [
      ...(i ? ['0 -20 Td'] : []),
      '(' + line.replace(/[\\()]/g, '\\$&') + ') Tj'
    ]),
    'ET'
  ].join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];

  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xref = Buffer.byteLength(pdf);

  pdf += `xref\n0 ${offsets.length}\n`;
  pdf += '0000000000 65535 f \n';

  offsets.slice(1).forEach(offset => {
    pdf += String(offset).padStart(10, '0');
    pdf += ' 00000 n \n';
  });

  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xref}\n%%EOF\n`;

  return Buffer.from(pdf);
}

async function runTests() {
  console.log('\nLifePilot AI - Pre-Phase 4 Regression');
  console.log('Isolated database:', tempDb);

  // CHECK 1: PDF extraction

  console.log('\nCHECK 1: PDF extraction');

  const pdf = makePdf([
    'Electricity Bill',
    'Issuer: Regression Power Company',
    'Amount Due: INR 500',
    `Due Date: ${dateAfter(15)}`,
    'Due Time: 17:30',
    'Required Action: Pay electricity bill'
  ]);

const pdfRun = await runLifeAdminWorkflow(db, {
  file: {
    buffer: pdf,
    originalname: 'regression-bill.pdf',
    mimetype: 'application/pdf',
    size: pdf.length
  },
  storeDocumentText: false
});

console.log('PDF status:', pdfRun?.status);
console.log('PDF error:', pdfRun?.errorMessage);
  check(
    '1a: PDF workflow completed',
    pdfRun?.status === 'Completed'
  );

  check(
    '1b: PDF reasoning step completed',
    pdfRun?.steps?.[1]?.status === 'Completed'
  );

  if (pdfRun?.status === 'Waiting for Approval') {
    rejectRunAction(db, pdfRun.id, 'Test cleanup');
  }

  await waitForIdle();

  // CHECK 2: Conflicting deadlines

  console.log('\nCHECK 2: Conflicting deadlines');

  const beforeConflict = counts();

  const conflictRun = await runLifeAdminWorkflow(db, {
    text: [
      'Electricity Bill',
      'Issuer: Conflict Test Company',
      'Amount Due: INR 800',
      `Due Date: ${dateAfter(5)}`,
      `Deadline: ${dateAfter(20)}`,
      'Due Time: 17:30'
    ].join('\n'),
    filename: 'conflict-test.txt',
    mimeType: 'text/plain'
  });

  check(
    '2a: Conflicting deadlines require approval',
    conflictRun?.status === 'Waiting for Approval'
  );

  check(
    '2b: Warning message exists',
    Boolean(conflictRun?.warningMessage)
  );

  check(
    '2c: No task created before approval',
    counts().tasks === beforeConflict.tasks
  );

  if (conflictRun?.status === 'Waiting for Approval') {
    rejectRunAction(
      db,
      conflictRun.id,
      'Conflicting deadline test completed'
    );
  }

  await waitForIdle();

  // CHECK 3: Emergency kill switch

  console.log('\nCHECK 3: Kill switch');

  const beforeKill = counts();

  const killRun = startLifeAdminWorkflowAsync(db, {
    text: [
      'Electricity Bill',
      'Issuer: Kill Switch Test Company',
      'Amount Due: INR 900',
      `Due Date: ${dateAfter(25)}`,
      'Due Time: 17:30'
    ].join('\n'),
    filename: 'kill-test.txt',
    mimeType: 'text/plain',
    simulatedDelayMs: 3000
  });

  await sleep(150);

  activateKillSwitch(db, 'Regression test stop');

  await waitForIdle();

  const stopped = getRunDetails(db, killRun.id);
  const afterKill = counts();

  check(
    '3a: Workflow stopped',
    stopped?.status === 'Stopped'
  );

  check(
    '3b: Kill switch flag recorded',
    Boolean(stopped?.killSwitchTriggered)
  );

  check(
    '3c: No partial writes after cancellation',
    beforeKill.tasks === afterKill.tasks &&
    beforeKill.notifications === afterKill.notifications &&
    afterKill.orphans === 0
  );

  restartController(db);

  await waitForIdle();

  check(
    '3d: Controller restarted and idle',
    !getControlState(db)?.killSwitchActive &&
    !getControlState(db)?.requiresRestart &&
    !hasActiveRun(db)
  );

  // CHECK 4: Timeout

  console.log('\nCHECK 4: Timeout');

  const beforeTimeout = counts();

  const timeoutRun = await runLifeAdminWorkflow(db, {
    text: [
      'Electricity Bill',
      'Issuer: Timeout Test Company',
      'Amount Due: INR 1000',
      `Due Date: ${dateAfter(30)}`,
      'Due Time: 17:30'
    ].join('\n'),
    filename: 'timeout-test.txt',
    mimeType: 'text/plain',
    workflowTimeoutMs: 100,
    simulatedDelayMs: 500
  });

  await waitForIdle();

  check(
    '4a: Timeout workflow failed or stopped',
    ['Failed', 'Stopped'].includes(timeoutRun?.status)
  );

  check(
    '4b: Actual timeout reason recorded',
    /timeout|timed out/i.test(
      (timeoutRun?.errorMessage || '') +
      ' ' + (timeoutRun?.summary || '')
    )
  );

  const afterTimeout = counts();

  check(
    '4c: No partial writes after timeout',
    beforeTimeout.tasks === afterTimeout.tasks &&
    beforeTimeout.notifications === afterTimeout.notifications &&
    afterTimeout.orphans === 0
  );

  // CHECK 5: Safety validator

  console.log('\nCHECK 5: Safety validator');

  for (const name of [
    'scanAndValidate',
    'isValidIsoDate',
    'isValidTime',
    'getLocalTodayIso'
  ]) {
    check(
      `5: ${name} exported`,
      typeof safety[name] === 'function'
    );
  }

  const pastDate = dateAfter(-5);

  const result = safety.scanAndValidate({
    extractedText: `Electricity Bill\nDue Date: ${pastDate}`,
    extractionResult: {
      title: 'Past Due Bill',
      dueDate: pastDate,
      dueTime: '17:30',
      confidence: 0.98,
      detectedDates: [pastDate],
      hasAmbiguousDeadlines: false
    }
  });

  check(
    '5e: Past deadline requires human approval',
    result.requiresApproval === true &&
    result.blocked === false
  );

  console.log('\n====================================');
  console.log(`${passed} PASSED / ${failed} FAILED`);
  console.log('====================================');
}

runTests()
  .catch(error => {
    failed++;
    console.error('TEST ERROR:', error.message);
  })
  .finally(async () => {
    try {
      if (hasActiveRun(db)) {
        activateKillSwitch(db, 'Test cleanup');
        await waitForIdle();
      }

      db.close();

      for (const suffix of ['', '-wal', '-shm']) {
        const file = tempDb + suffix;

        if (fs.existsSync(file)) {
          fs.unlinkSync(file);
        }
      }

      console.log('Temporary database cleaned up.');
    } catch (error) {
      failed++;
      console.error('Cleanup error:', error.message);
    }

    process.exitCode = failed > 0 ? 1 : 0;
  });
