const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runtime, excelFile } = require('./helpers/fpo-import-runtime');

test('the 20-row sample imports all roles without phones when registration accepts them', async () => {
  const rt = runtime();
  const roles = Array.from({ length: 20 }, (_, index) => ['farmer', 'trader', 'vle'][index % 3]);
  await rt.submit(20, { file: excelFile(20, { roles, missingPhoneRows: [2, 7, 14, 18] }) });
  await rt.service.processFpoLeadImport(rt.calls.queued[0][1]);
  const result = [...rt.records.values()][0].result;
  assert.equal(result.imported_count, 20);
  assert.equal(result.failed_count, 0);
  assert.equal(result.role_counts.farmer, 7);
  assert.equal(result.role_counts.trader, 7);
  assert.equal(result.role_counts.vle, 6);
  assert.equal(rt.calls.rows.filter(row => row.phone_number === null).length, 4);
});

test('external phone validation errors retain the reason and row numbers instead of telling users to correct valid rows', async () => {
  const rt = runtime({ registrationError: {
    message: 'Request failed with status code 400',
    response: { status: 400, data: { message: 'mobile_number is required' } },
  } });
  const roles = Array.from({ length: 20 }, (_, index) => ['farmer', 'trader', 'vle'][index % 3]);
  await rt.submit(20, { file: excelFile(20, { roles, missingPhoneRows: [2, 7, 14, 18] }) });
  await rt.service.processFpoLeadImport(rt.calls.queued[0][1]);
  const result = [...rt.records.values()][0].result;
  assert.equal(result.imported_count, 16);
  assert.equal(result.failed_count, 4);
  assert.equal(result.role_counts.farmer, 6);
  assert.equal(result.role_counts.trader, 6);
  assert.equal(result.role_counts.vle, 4);
  assert.deepEqual(Array.from(result.failed, row => row.row), [4, 9, 16, 20]);
  assert(result.failed.every(row => row.code === 'REGISTRATION_API_ERROR' && row.http_status === 400 && row.phone_missing));
  assert(result.failed.every(row => row.error === 'mobile_number is required'));
  const final = rt.calls.sent.at(-1).text;
  assert.match(final, /registration service rejected/i);
  for (const row of [4, 9, 16, 20]) assert(final.includes(`Row ${row} (no phone): mobile_number is required`));
  assert(!final.includes('Please correct the file'));
  assert(final.length < 4096);
});

test('queued imports retain different roles without phones across a checkpoint and worker retry', async () => {
  const rt = runtime();
  await rt.submit(11, { file: excelFile(11, {
    missingPhoneRows: [0, 3, 4], roles: ['vle', 'farmer', 'farmer', 'trader', 'livestock_farmer'],
  }) });
  const data = rt.calls.queued[0][1];
  await assert.rejects(rt.service.processFpoLeadImport(data, async percentage => {
    if (percentage >= 18) throw new Error('Worker interrupted');
  }), /Worker interrupted/);
  assert.equal(rt.calls.rows.length, 2);
  await rt.service.processFpoLeadImport(data);
  const result = rt.records.get(data.jobId).result;
  assert.equal(result.imported_count, 11);
  assert.equal(result.failed_count, 0);
  assert.equal(result.role_counts.farmer, 8);
  assert.equal(result.role_counts.vle, 1);
  assert.equal(result.role_counts.trader, 1);
  assert.equal(result.role_counts.livestock_farmer, 1);
  assert.equal(rt.calls.rows.length, 11);
  assert.equal(rt.calls.rows.filter(row => row.phone_number === null && row.data.phone_number === null).length, 3);
  assert.equal(new Set(result.imported.map(row => row.user_id)).size, 11);
});

test('10 rows import immediately; 11 rows use the Excel queue with two progress updates and one completion', async () => {
  const small = runtime();
  assert.equal((await small.submit(10)).queued, false);
  assert.equal(small.calls.queued.length, 0);
  assert.equal(small.calls.rows.length, 10);

  const rt = runtime({ count: 11 });
  await rt.receive();
  assert.equal(rt.calls.imported.length, 0);
  assert.equal(rt.calls.sent.length, 0);
  assert.equal(rt.calls.normal.length, 0);
  assert.equal(rt.calls.queued.length, 1);
  const [, data, options] = rt.calls.queued[0];
  assert.equal(data.kind, 'fpo_leads');
  assert.equal(options.jobId, data.jobId);
  assert(data.fileBase64);
  assert.equal(data.filePath, undefined);
  await rt.service.processFpoLeadImport(data);
  assert.equal(rt.calls.rows.length, 11);
  assert.equal(rt.calls.sent.length, 3);
  assert.equal(rt.calls.sent[0].text, 'Contact import: 27% processed.\n3 Farmer added.\n3 of 11 contacts stored.');
  assert.equal(rt.calls.sent[1].text, 'Contact import: 54% processed.\n6 Farmer added.\n6 of 11 contacts stored.');
  assert.equal(rt.calls.sent[2].text, 'Contact import complete: 100%.\n11 Farmer added.');
  const record = rt.records.get(data.jobId);
  assert.equal(record.job_type, 'fpo_leads_import');
  assert.equal(record.status, 'completed');
  assert.equal(record.successful_rows, 11);
  assert.equal(record.processed_rows, 11);
  assert.equal(record.progress_percentage, 100);
});

test('a Redis queue timeout can be retried without losing the failed FPO import job', async () => {
  let queueAttempts = 0;
  const queue = {
    add: async () => {
      queueAttempts++;
      if (queueAttempts === 1) throw new Error('connect ETIMEDOUT');
      return {};
    },
  };
  const rt = runtime({ queue });

  await assert.rejects(rt.submit(11), { code: 'FPO_IMPORT_QUEUE_UNAVAILABLE' });
  const jobId = [...rt.records.keys()][0];
  assert.equal(rt.records.get(jobId).status, 'failed');

  const retry = await rt.submit(11);
  assert.equal(retry.queued, true);
  assert.equal(queueAttempts, 2);
  assert.equal(rt.records.get(jobId).status, 'queued');
});

test('concurrent deliveries and late redeliveries create only one import and one final summary', async () => {
  const rt = runtime();
  const [first, second] = await Promise.all([rt.submit(11), rt.submit(11)]);
  assert.equal(first.job_id, second.job_id);
  assert.equal(rt.calls.queued.length, 1);
  const data = rt.calls.queued[0][1];
  await rt.service.processFpoLeadImport(data);
  await rt.service.processFpoLeadImport(data);
  assert.equal((await rt.submit(11)).duplicate, true);
  assert.equal(rt.calls.rows.length, 11);
  assert.equal(rt.calls.queued.length, 1);
  assert.equal(rt.calls.sent.length, 3);
});

test('worker retry resumes checkpointed rows and retains correct counts', async () => {
  const rt = runtime();
  await rt.submit(11);
  const data = rt.calls.queued[0][1];
  await assert.rejects(rt.service.processFpoLeadImport(data, async percentage => {
    if (percentage >= 18) throw new Error('Worker interrupted');
  }), /Worker interrupted/);
  assert.equal(rt.calls.rows.length, 2);
  assert.equal(rt.calls.sent.length, 0);
  await rt.service.processFpoLeadImport(data);
  assert.equal(rt.calls.rows.length, 11);
  assert.equal(rt.records.get(data.jobId).result.imported_count, 11);
  assert.equal(rt.records.get(data.jobId).result.role_counts.farmer, 11);
  assert.equal(rt.calls.sent.length, 3);
});

test('delayed completion cannot advance a replaced session or another current node', async () => {
  for (const change of [{ id: 'new-session' }, { current_node_id: 'booking' }]) {
    const rt = runtime();
    await rt.submit(11);
    Object.assign(rt.session, change);
    await rt.service.processFpoLeadImport(rt.calls.queued[0][1]);
    assert.equal(rt.calls.sent.length, 3);
    assert.equal(rt.calls.updates.length, 0);
  }
});

test('unconfirmed completion sends never reimport, repeat a summary or send a later menu', async () => {
  for (const options of [{ sendFailure: true }, { sendThrows: true }]) {
    const rt = runtime(options);
    await rt.submit(11);
    const data = rt.calls.queued[0][1];
    await rt.service.processFpoLeadImport(data);
    await rt.service.processFpoLeadImport(data);
    assert.equal(rt.calls.imported.length, 1);
    assert.equal(rt.calls.rows.length, 11);
    assert.equal(rt.calls.sent.length, 3);
    assert.equal(rt.records.get(data.jobId).status, 'completed');
    assert.match(rt.records.get(data.jobId).error_message, /completed/);
  }
});

test('terminal failure sends one failure message, while API imports send no WhatsApp messages', async () => {
  const rt = runtime();
  await rt.submit(11);
  const data = rt.calls.queued[0][1];
  await rt.service.failFpoLeadImport(data, new Error('Import unavailable'));
  await rt.service.failFpoLeadImport(data, new Error('Import unavailable'));
  assert.equal(rt.calls.sent.length, 1);
  assert.equal(rt.records.get(data.jobId).status, 'failed');

  const api = runtime();
  const result = await api.submit(11, { document: undefined });
  await api.service.processFpoLeadImport(api.calls.queued[0][1]);
  assert.equal(api.records.get(result.job_id).status, 'completed');
  assert.equal(api.calls.sent.length, 0);
});

test('a 100-farmer WhatsApp upload confirms persisted counts at 20%, 50% and 100% using the uploader FPO', async () => {
  const rt = runtime({ count: 100 });
  await rt.receive();
  const data = rt.calls.queued[0][1];
  assert.equal(data.uploadingFpoPhone, rt.phone);
  assert.equal(data.phoneNumberId, rt.number);
  assert.notEqual(data.uploadingFpoPhone, data.phoneNumberId);
  await rt.service.processFpoLeadImport(data);
  assert.deepEqual(Array.from(rt.calls.sent, response => response.text), [
    'Contact import: 20% processed.\n20 Farmer added.\n20 of 100 contacts stored.',
    'Contact import: 50% processed.\n50 Farmer added.\n50 of 100 contacts stored.',
    'Contact import complete: 100%.\n100 Farmer added.',
  ]);
  assert.deepEqual(rt.calls.sentSnapshots, [
    { stored: 20, processed: 20, status: 'processing' },
    { stored: 50, processed: 50, status: 'processing' },
    { stored: 100, processed: 100, status: 'completed' },
  ]);
  assert(rt.calls.rows.every(row => row.data.parent_user_id === 'fpo' && row.data.fpo_phone_number === rt.phone));
  assert.equal(rt.calls.updates.length, 1);
});

test('restarting workers after both progress milestones does not repeat messages or checkpointed farmers', async () => {
  const rt = runtime();
  await rt.submit(100);
  const data = rt.calls.queued[0][1];
  for (const interruptAt of [25, 51]) {
    await assert.rejects(rt.service.processFpoLeadImport(data, async percentage => {
      if (percentage === interruptAt) throw new Error('Worker interrupted');
    }), /Worker interrupted/);
  }
  assert.equal(rt.calls.sent.length, 2);
  await rt.service.processFpoLeadImport(data);
  await rt.service.processFpoLeadImport(data);
  assert.equal(rt.calls.rows.length, 100);
  assert.equal(rt.calls.sent.length, 3);
  assert.match(rt.calls.sent[0].text, /20% processed.*\n20 Farmer added/);
  assert.match(rt.calls.sent[1].text, /50% processed.*\n50 Farmer added/);
  assert.match(rt.calls.sent[2].text, /complete: 100%.*\n100 Farmer added/);
});

test('partial imports report only successfully stored farmers at each milestone', async () => {
  const rt = runtime({ failRows: Array.from({ length: 10 }, (_, i) => `98765${String(i).padStart(5, '0')}`) });
  await rt.submit(100);
  await rt.service.processFpoLeadImport(rt.calls.queued[0][1]);
  assert.equal(rt.calls.sent.length, 3);
  assert.match(rt.calls.sent[0].text, /20% processed.*\n10 Farmer added.*\n10 of 100 contacts stored.*\n10 row/);
  assert.match(rt.calls.sent[1].text, /50% processed.*\n40 Farmer added/);
  assert.match(rt.calls.sent[2].text, /100% processed, with errors.*\n90 Farmer added.*\n10 row/);
  assert.equal(rt.calls.rows.length, 90);
  assert.equal(rt.session.current_node_id, 'upload');
});

test('failed progress messages do not stop storage or prevent the final completion message', async () => {
  const rt = runtime({ failProgressSends: true });
  await rt.submit(100);
  const data = rt.calls.queued[0][1];
  await rt.service.processFpoLeadImport(data);
  await rt.service.processFpoLeadImport(data);
  assert.equal(rt.calls.rows.length, 100);
  assert.equal(rt.calls.sent.length, 3);
  assert.match(rt.calls.sent[2].text, /complete: 100%.*\n100 Farmer added/);
  assert.equal(rt.records.get(data.jobId).status, 'completed');
});

test('Kannada import notifications retain the upload language after the chat session changes', async () => {
  const rt = runtime();
  rt.session.variables.native_language = 'ಕನ್ನಡ';
  await rt.submit(11);
  const data = rt.calls.queued[0][1];
  assert.equal(data.nativeLanguage, 'kannada');
  rt.session.variables.native_language = 'English';
  await rt.service.processFpoLeadImport(data);
  assert.equal(rt.calls.sent.length, 3);
  assert.match(rt.calls.sent[0].text, /27%/);
  assert.match(rt.calls.sent[1].text, /54%/);
  assert.match(rt.calls.sent[2].text, /ಸಂಪರ್ಕಗಳ ಆಮದು ಪೂರ್ಣಗೊಂಡಿದೆ: 100%/);
  assert.match(rt.calls.sent[2].text, /11 ರೈತ ಸಂಪರ್ಕಗಳನ್ನು ಸೇರಿಸಲಾಗಿದೆ/);
  assert(rt.calls.sent.every(message => !/Contact import|Farmer added/.test(message.text)));
});

test('Kannada upload validation and terminal job failures give localized recovery instructions', async () => {
  const invalid = runtime({ file: Buffer.from('not a valid workbook') });
  invalid.session.variables.native_language = 'kn';
  await invalid.receive();
  assert.match(invalid.calls.sent[0].text, /ಮಾದರಿಯಲ್ಲಿರುವ ಸ್ವರೂಪದಲ್ಲೇ/);
  assert.match(invalid.calls.sent[0].text, /name, phone, role, village, state, district/);
  const rt = runtime();
  rt.session.variables.native_language = 'ಕನ್ನಡ';
  await rt.submit(11);
  const data = rt.calls.queued[0][1];
  await rt.service.failFpoLeadImport(data, new Error('Import failed'));
  assert.match(rt.calls.sent[0].text, /ಈ Excel ಆಮದನ್ನು ಪೂರ್ಣಗೊಳಿಸಲಾಗಲಿಲ್ಲ/);
});
