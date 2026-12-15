// Pre-deploy check: the relay serves terms and privacy policy, so it must not deploy with an empty operator.
import fs from 'node:fs';

for (const f of ['PRIVACY.md', 'TERMS.md']) {
  if (/\[(CONTROLLER|EMAIL)\]/.test(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'))) {
    console.error(`Το ${f} δεν έχει όνομα υπευθύνου. Συμπλήρωσέ το πριν από το deploy.`);
    process.exit(1);
  }
}
