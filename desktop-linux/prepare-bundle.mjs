// SPDX-License-Identifier: Apache-2.0
// Zero-dependency builder: compiles desktop-linux/src/*.ts -> desktop-linux/dist/*.js
// using Node 24+ stripTypeScriptTypes, copies HTML/CSS, and verifies CSP + public-repo hygiene.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SRC_DIR = join(HERE, 'src');
export const DEFAULT_DIST_DIR = join(HERE, 'dist');
const CHARACTER_KIT_REGISTRY_DIR = resolve(
  HERE,
  '..',
  'worker',
  'node_modules',
  '@colorado-startups',
  'character-kit',
  'registry'
);

const FORBIDDEN_PATTERNS = [
  { name: 'em dash', re: /\u2014/ },
  { name: 'spaced en dash', re: / \u2013 / },
  { name: 'paid pricing leak', re: /(\$9[9]\b|\bUSD\s+9[9]\b|\bg[u]ildalf-p[r]o\b|\bc[o]mmunitas-p[r]o\b)/i },
  { name: 'forbidden poll word', re: /\b(v[o]t(e|es|ed|ing|er|ers)|b[a]llots?)\b/i },
  { name: 'franchise name', re: /\b(w[a]rcraft|h[u]nger\s+games|t[o]lkien|z[e]lda|ir[o]nforge|m[o]ria|er[e]bor|g[a]ndalf)\b/i },
  { name: 'GPL license leak', re: new RegExp('G' + 'PL-2\\.0|GNU General Public License', 'i') },
];

export function compileTsToJs(tsSource) {
  const stripped = stripTypeScriptTypes(tsSource, { mode: 'strip' });
  return stripped
    .replace(
      /((?:import|export)\s+[^'";]*?\s+from\s+['"])(\.[^'"]+)\.ts(['"])/g,
      '$1$2.js$3'
    )
    .replace(
      /((?:import|export)\s+[^'";]*?\s+from\s+['"])@colorado-startups\/character-kit\/registry(['"])/g,
      '$1./character-kit-registry.js$2'
    );
}

export function buildBrowserRegistryModule() {
  const indexMjsPath = join(CHARACTER_KIT_REGISTRY_DIR, 'index.mjs');
  const jsonPath = join(CHARACTER_KIT_REGISTRY_DIR, 'ai-clients.json');
  if (!existsSync(indexMjsPath) || !existsSync(jsonPath)) {
    throw new Error(
      `Missing @colorado-startups/character-kit registry at ${CHARACTER_KIT_REGISTRY_DIR}. Run npm ci --prefix worker first.`
    );
  }
  const jsonText = readFileSync(jsonPath, 'utf8').trim();
  const mjsText = readFileSync(indexMjsPath, 'utf8');
  const importRe =
    /^import\s+registryData\s+from\s+['"]\.\/ai-clients\.json['"]\s+with\s+\{\s*type:\s*['"]json['"]\s*\};/m;
  if (!importRe.test(mjsText)) {
    throw new Error('Unexpected registry/index.mjs header format; cannot inline ai-clients.json for browser bundle.');
  }
  return mjsText.replace(importRe, () => `const registryData = ${jsonText};`);
}

export function auditDistHygiene(distDir) {
  const errors = [];
  const entries = readdirSync(distDir, { withFileTypes: true });
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);

  for (const required of ['index.html', 'approve.html', 'styles.css', 'app.js', 'approve.js', 'quests.js', 'mcp-zip.js', 'character-kit-registry.js']) {
    if (!files.includes(required)) {
      errors.push(`Missing built bundle artifact: ${required}`);
    }
  }

  for (const name of files) {
    const full = join(distDir, name);
    const text = readFileSync(full, 'utf8');

    for (const check of FORBIDDEN_PATTERNS) {
      if (check.re.test(text)) {
        errors.push(`${name}: matched ${check.name}`);
      }
    }

    if (/\/Users\/|\/home\/|sourceURL=\//i.test(text)) {
      errors.push(`${name}: contains workstation path leak or absolute sourceURL`);
    }

    if (extname(name) === '.html') {
      if (/\sstyle\s*=/i.test(text)) {
        errors.push(`${name}: inline style= attribute violates CSP style-src 'self'`);
      }
      if (/\son[a-z]+\s*=/i.test(text)) {
        errors.push(`${name}: inline event handler violates CSP script-src 'self'`);
      }
      if (/javascript:/i.test(text)) {
        errors.push(`${name}: javascript: URI is prohibited`);
      }
      const scriptMatches = text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi);
      for (const match of scriptMatches) {
        const attrs = match[1] || '';
        const body = (match[2] || '').trim();
        if (!/\bsrc\s*=/i.test(attrs) || body.length > 0) {
          errors.push(`${name}: inline <script> content violates CSP script-src 'self'`);
        }
      }
    }
  }

  return errors;
}

export function prepareBundle(options = {}) {
  const srcDir = resolve(options.srcDir || DEFAULT_SRC_DIR);
  const distDir = resolve(options.distDir || DEFAULT_DIST_DIR);

  if (!existsSync(srcDir)) {
    throw new Error(`Source directory not found: ${srcDir}`);
  }

  const browserRegistryModule = buildBrowserRegistryModule();

  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });

  const emitted = [];
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const srcPath = join(srcDir, entry.name);
    const ext = extname(entry.name);
    if (ext === '.ts') {
      const outName = `${entry.name.slice(0, -3)}.js`;
      const js = compileTsToJs(readFileSync(srcPath, 'utf8'));
      writeFileSync(join(distDir, outName), js, 'utf8');
      emitted.push(outName);
    } else if (ext === '.html' || ext === '.css') {
      copyFileSync(srcPath, join(distDir, entry.name));
      emitted.push(entry.name);
    }
  }

  writeFileSync(join(distDir, 'character-kit-registry.js'), browserRegistryModule, 'utf8');
  emitted.push('character-kit-registry.js');

  const errors = auditDistHygiene(distDir);
  if (errors.length > 0) {
    throw new Error(`Bundle hygiene check failed:\n${errors.join('\n')}`);
  }

  return { srcDir, distDir, files: emitted.sort() };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const res = prepareBundle();
  console.log(JSON.stringify({ ok: true, files: res.files, distDir: res.distDir }));
}
