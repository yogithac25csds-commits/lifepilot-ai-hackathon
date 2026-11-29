function getFutureDate(daysAhead) {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getSyntheticSamples() {
  const billDue = getFutureDate(4);
  const tuitionDue = getFutureDate(7);
  const renewalDue = getFutureDate(2);

  return [
    {
      id: 'sample-electricity-bill',
      filename: 'synthetic-electricity-bill.txt',
      mimeType: 'text/plain',
      label: 'Electricity Bill (Synthetic)',
      description: 'Monthly residential power bill with clear due date, amount, and timed payment cutoff.',
      content: [
        'METRO POWER & LIGHT UTILITY CORP',
        'DOCUMENT TYPE: Monthly Electricity Bill',
        'Invoice Number: INV-2026-88412',
        'Account Reference: ACCT-99201',
        'Billing Period: 01 Nov 2026 - 25 Nov 2026',
        'Total Amount Due: INR 2,480.00',
        `Due Date: ${billDue}`,
        'Payment Cutoff Time: 17:30',
        'Required Action: Pay electricity bill before cutoff to avoid late fee of INR 150.',
      ].join('\n'),
    },
    {
      id: 'sample-exam-fee',
      filename: 'synthetic-semester-exam-notice.md',
      mimeType: 'text/markdown',
      label: 'University Exam Fee Notice (Synthetic)',
      description: 'Academic administrative notice requiring exam registration and fee submission.',
      content: [
        '# Academic Affairs Office — Semester Examination Registration',
        'Issuer: Apex Institute of Technology',
        'Notice Ref: AIT-EXAM-2026-14',
        'Examination Fee: INR 1,850.00',
        `Submission Deadline: ${tuitionDue}`,
        'Deadline Time: 16:00',
        'Required Action: Submit semester exam registration form and clear exam fee at student portal.',
        'Category: Education',
      ].join('\n'),
    },
    {
      id: 'sample-software-renewal',
      filename: 'synthetic-domain-renewal.txt',
      mimeType: 'text/plain',
      label: 'Domain & Cloud Renewal Notice (Synthetic)',
      description: 'Urgent 48-hour renewal notice for project domain and hosting.',
      content: [
        'CLOUDNEST REGISTRAR NOTICE',
        'Document Type: Domain & Hosting Renewal Notice',
        'Reference: CNR-44019',
        'Amount Due: USD 18.99',
        `Renewal Deadline: ${renewalDue}`,
        'Required Action: Review and renew lifepilot-demo.org domain registration before expiration.',
        'Category: Work',
      ].join('\n'),
    },
  ];
}

module.exports = {
  getSyntheticSamples,
  getFutureDate,
};
