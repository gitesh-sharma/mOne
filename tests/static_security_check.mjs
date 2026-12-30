import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const WWW_DIR = path.join(ROOT, 'www');
const WORKER_DIR = path.join(ROOT, 'worker');

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else if (/\.(html|js|mjs|css|webmanifest)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const failures = [];

function checkFile(filePath, rules) {
  const rel = path.relative(ROOT, filePath);
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rule of rules) {
    const match = content.match(rule.pattern);
    if (match) {
      failures.push(`[${rule.id}] ${rel}: ${rule.message} (matched: ${JSON.stringify(match[0].slice(0, 80))})`);
    }
  }
}

const frontendRules = [
  { id: 'NO_GEMINI_DIRECT', pattern: /generativelanguage\.googleapis\.com/i, message: 'Never call Gemini API directly from www/ client code.' },
  { id: 'NO_CLIENT_API_KEY', pattern: /mone_gemini_key|AIza[0-9A-Za-z_-]{20,}/, message: 'API key reference or literal detected in frontend.' },
  { id: 'NO_INNER_HTML', pattern: /\.innerHTML\s*[+=]|\.outerHTML\s*[+=]|document\.write\s*\(/, message: 'Unsafe DOM HTML sink detected; use textContent/createElement instead.' },
  { id: 'NO_EVAL', pattern: /\beval\s*\(|new\s+Function\s*\(/, message: 'Dynamic code execution detected.' },
  { id: 'NO_PROMPT_ALERT', pattern: /\b(prompt|alert|confirm)\s*\(/, message: 'Blocking browser dialog detected; use inline accessible UI.' }
];

const htmlRules = [
  { id: 'NO_INLINE_EVENT_HANDLER', pattern: /\bon(click|change|input|submit|load|error)\s*=/i, message: 'Inline HTML event handler breaks strict CSP.' },
  { id: 'NO_INLINE_STYLE_ATTR', pattern: /\sstyle\s*=\s*["']/i, message: 'Inline style attribute detected; move styles to styles.css.' }
];

const workerRules = [
  { id: 'NO_QUERY_STRING_API_KEY', pattern: /generativelanguage\.googleapis\.com[^"'`]*[?&]key=/i, message: 'Never pass Gemini API key in URL query string; use x-goog-api-key header.' },
  { id: 'NO_HARDCODED_KEY', pattern: /AIza[0-9A-Za-z_-]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----/, message: 'Hardcoded secret detected in worker code.' },
  { id: 'NO_EVAL', pattern: /\beval\s*\(|new\s+Function\s*\(/, message: 'Dynamic code execution detected in worker.' },
  { id: 'NO_WILDCARD_CORS', pattern: /Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*/, message: 'Wildcard CORS header is disallowed; use explicit origin allowlist.' }
];

for (const file of walk(WWW_DIR)) {
  if (file.endsWith('.css')) continue;
  checkFile(file, frontendRules);

  if (file.endsWith('.html')) {
    checkFile(file, htmlRules);
    const html = fs.readFileSync(file, 'utf8');
    const blankLinks = [...html.matchAll(/<a\b[^>]*target=["']_blank["'][^>]*>/gi)];
    for (const m of blankLinks) {
      if (!/rel=["'][^"']*noopener/i.test(m[0])) {
        failures.push(`[TABNABBING] ${path.relative(ROOT, file)}: target="_blank" link missing rel="noopener noreferrer" -> ${m[0]}`);
      }
    }
    if (!/http-equiv=["']Content-Security-Policy["']/i.test(html)) {
      failures.push(`[MISSING_CSP] ${path.relative(ROOT, file)}: Missing CSP meta tag.`);
    }
  }
}

for (const file of walk(WORKER_DIR)) {
  checkFile(file, workerRules);
}

if (failures.length > 0) {
  console.error('Static security check FAILED:');
  for (const f of failures) console.error(' -', f);
  process.exit(1);
}

console.log('Static security check PASSED (0 issues found across www/ and worker/).');
