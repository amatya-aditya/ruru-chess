// Moderation CLI: reports and deletions on the Friends server.
//
//   node admin.mjs reports                     open reports
//   node admin.mjs test-accounts               legacy test accounts (list only)
//   node admin.mjs remove-message <report>     deletes the reported message (and its file)
//   node admin.mjs delete-team <teamId>        deletes a team and all its chat
//   node admin.mjs delete-user <id | Name#TAG> permanently deletes an account (irreversible)
//   node admin.mjs close <report>              marks the report as reviewed and deletes it
//   node admin.mjs feedback                    messages from the app Feedback button
//   node admin.mjs close-feedback <id>         marks the message as read and deletes it
//
// Requires ADMIN_KEY (matching the Worker secret) and RELAY_URL in env (no default, so
// deletions never accidentally hit the production server instead of the local one).
const { ADMIN_KEY, RELAY_URL } = process.env;
const [action, id = ''] = process.argv.slice(2);
const ACTIONS = ['reports', 'test-accounts', 'remove-message', 'delete-team', 'delete-user', 'close', 'feedback', 'close-feedback'];

if (!ADMIN_KEY || !RELAY_URL || !ACTIONS.includes(action) || (!['reports', 'test-accounts', 'feedback'].includes(action) && !id)) {
  console.error(`Χρήση (με ADMIN_KEY και RELAY_URL στο περιβάλλον): node admin.mjs <${ACTIONS.join(' | ')}> [id]`);
  process.exitCode = 2;
} else {
  const r = await fetch(`${RELAY_URL.replace(/\/+$/, '')}/api/admin`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ADMIN_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, id }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.ok === false) {
    console.error(`Δεν έγινε (${r.status}):`, data.error ?? data);
    process.exitCode = 1;
  } else if (action === 'reports') {
    for (const x of data.reports) console.log(JSON.stringify({ ...x, at: new Date(x.at).toLocaleString('el-GR') }, null, 2));
    console.log(`${data.reports.length} αναφορές`);
  } else if (action === 'test-accounts') {
    for (const x of data.accounts) console.log(`${x.id}  ${x.name}#${x.tag}  ${new Date(x.at).toLocaleString('el-GR')}`);
    console.log(`${data.accounts.length} λογαριασμοί`);
  } else if (action === 'feedback') {
    for (const x of data.feedback) {
      console.log(`\n[${x.id}] ${new Date(x.at).toLocaleString('el-GR')} · ${x.kind} · v${x.version || '?'} · ${x.lang}${x.email ? ` · ${x.email}` : ''}`);
      console.log(x.text);
    }
    console.log(`\n${data.feedback.length} μηνύματα`);
  } else console.log('Έγινε.');
}
