import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const banner = '// DASHBOARD MANUAL DEPLOYMENT BUNDLE. Generated from supabase/functions.\n// This file is standalone because the Supabase web editor does not upload _shared files.\n';
const entries = [
  ['chat', 'chat-dashboard-index.ts'],
  ['chat-api-proxy', 'chat-api-proxy-dashboard-index.ts'],
  ['club-drive', 'club-drive-dashboard-index.ts']
];
const check = process.argv.includes('--check');
for (const [name, output] of entries) {
  const sourcePath = path.join(root, 'supabase/functions', name, 'index.ts');
  const sharedRoot = path.resolve(root, 'supabase/functions/_shared');
  const helpers = new Map();
  function inline(file) {
    const source = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    return source.replace(/^import\s+[^;]+\s+from\s+['"]([^'"]+)['"];?\s*$/gm, (statement, relative) => {
      const helper = path.resolve(path.dirname(file), relative);
      if (!helper.startsWith(sharedRoot + path.sep)) throw new Error(`Unsupported import in ${file}: ${statement}`);
      if (!helpers.has(helper)) {
        helpers.set(helper, '');
        helpers.set(helper, inline(helper).replace(/^export\s+(?=(?:async\s+)?(?:class|function|const|let|type|interface)\b)/gm, '').trim());
      }
      return '';
    }).trim();
  }
  const entry = inline(sourcePath);
  const result = banner + [...helpers.values(), entry].join('\n\n') + '\n';
  const destination = path.join(root, 'docs/chat-deployment', output);
  if (check) {
    if (fs.readFileSync(destination, 'utf8').replace(/\r\n/g, '\n') !== result) throw new Error(`${output} is stale`);
    console.log(`PASS ${output} matches source and shared helpers`);
  } else {
    fs.writeFileSync(destination, result);
    console.log(`Built ${output}`);
  }
}

for (const name of ['club-chat-schema.sql', 'site-service-control.sql']) {
  const sqlSource = fs.readFileSync(path.join(root, 'supabase', name), 'utf8').replace(/\r\n/g, '\n');
  const sqlDestination = path.join(root, 'docs/chat-deployment', name);
  if (check) {
    if (fs.readFileSync(sqlDestination, 'utf8').replace(/\r\n/g, '\n') !== sqlSource) throw new Error(`Dashboard SQL copy ${name} is stale`);
    console.log(`PASS ${name} Dashboard SQL copy matches the complete main script`);
  } else {
    fs.writeFileSync(sqlDestination, sqlSource);
    console.log(`Copied complete ${name} for Dashboard SQL Editor`);
  }
}

// Keep the small Dashboard migration in sync with the canonical main SQL.
const mainSql = fs.readFileSync(path.join(root, 'supabase/club-chat-schema.sql'), 'utf8').replace(/\r\n/g, '\n');
const openCodeSql = mainSql.match(/-- BEGIN CHAT OPENCODE UPDATE[\s\S]*?-- END CHAT OPENCODE UPDATE/)?.[0];
if (!openCodeSql) throw new Error('Missing OpenCode provider migration in main SQL');
const openCodeOutput = '-- Generated from supabase/club-chat-schema.sql. Requires an existing Chat installation.\n' + openCodeSql + '\n';
const openCodeDestination = path.join(root, 'docs/chat-deployment/chat-opencode-provider-update.sql');
if (check) {
  if (fs.readFileSync(openCodeDestination, 'utf8').replace(/\r\n/g, '\n') !== openCodeOutput) throw new Error('OpenCode Dashboard migration is stale');
  console.log('PASS OpenCode Dashboard migration matches main SQL');
} else {
  fs.writeFileSync(openCodeDestination, openCodeOutput);
  console.log('Built chat-opencode-provider-update.sql');
}
