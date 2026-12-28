#!/usr/bin/env node
/**
 * Pemeriksa aturan dependensi SRS §2.7.4 (NFR-PEM-07) untuk CI.
 *
 * Aturan yang ditegakkan:
 * 1. `apps` boleh bergantung pada `packages`; `packages` tidak boleh bergantung
 *    pada `apps`; antar `apps` tidak boleh saling bergantung.
 * 2. Modul `core` tidak mengimpor bagian dalam modul `core` lain (deep import
 *    atau path relatif lintas modul).
 * 3. `core` tidak bergantung langsung pada adapter layanan luar (database,
 *    antrean, storage, notifikasi, klien eksternal).
 * 4. Tidak ada dependensi melingkar antar paket workspace.
 * 5. `packages/contracts` hanya berisi artefak netral (tanpa kode).
 * 6. `packages/ai` terpisah dari workspace Node dan tidak berimpor lintas bahasa.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const DEP_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const AI_SOURCE_EXTENSIONS = new Set([...SOURCE_EXTENSIONS, '.php']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'generated', 'vendor', '.git', 'coverage', '.phpunit.cache']);
const SERVICE_ADAPTER_PACKAGES = [
  'database',
  'queue',
  'storage',
  'notifications',
];
const FORBIDDEN_CORE_PACKAGES = new Set([
  ...SERVICE_ADAPTER_PACKAGES.map((name) => `@bridge/${name}`),
  'bullmq',
  'ioredis',
  'cloudinary',
  '@prisma/client',
  '@prisma/adapter-pg',
  'prisma',
  'pg',
  'nodemailer',
  '@bridge/ai',
]);
const ALLOWED_CONTRACT_EXTENSIONS = new Set(['.yaml', '.yml', '.json', '.md', '.txt']);

const violations = [];
const workspaceEdges = new Map();
const graphReasons = new Map();

function rel(absPath) {
  return path.relative(ROOT, absPath).split(path.sep).join('/');
}

function isInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function addViolation(rule, message) {
  violations.push({ rule, message });
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function parseWorkspacePatterns() {
  const workspaceFile = path.join(ROOT, 'pnpm-workspace.yaml');
  if (!existsSync(workspaceFile)) return [];

  const lines = readFileSync(workspaceFile, 'utf8').split(/\r?\n/);
  const patterns = [];
  let inPackages = false;

  for (const line of lines) {
    if (/^packages\s*:/.test(line)) {
      inPackages = true;
      continue;
    }
    if (!inPackages) continue;
    if (/^\s*-\s+/.test(line)) {
      const value = line
        .replace(/^\s*-\s+/, '')
        .replace(/\s+#.*$/, '')
        .trim()
        .replace(/^['"]|['"]$/g, '');
      if (value) patterns.push(value);
      continue;
    }
    if (/^\S/.test(line) && !line.startsWith('#')) break;
  }

  return patterns;
}

function expandWorkspacePattern(pattern) {
  if (!pattern.includes('*')) {
    return existsSync(path.join(ROOT, pattern)) && statSync(path.join(ROOT, pattern)).isDirectory()
      ? [pattern]
      : [];
  }

  const segments = pattern.split('/');
  if (segments[segments.length - 1] !== '*') return [];
  const base = segments.slice(0, -1).join('/');
  const baseDir = path.join(ROOT, base);
  if (!existsSync(baseDir) || !statSync(baseDir).isDirectory()) return [];

  return readdirSync(baseDir)
    .map((entry) => `${base}/${entry}`)
    .filter((candidate) => {
      const candidateDir = path.join(ROOT, candidate);
      return (
        statSync(candidateDir).isDirectory() &&
        existsSync(path.join(candidateDir, 'package.json'))
      );
    })
    .sort();
}

function walkFiles(dirAbs, visitor, skipRelativePrefixes = []) {
  if (!existsSync(dirAbs)) return;
  const entries = readdirSync(dirAbs, { withFileTypes: true });

  for (const entry of entries) {
    const abs = path.join(dirAbs, entry.name);
    const relative = rel(abs);
    if (
      entry.isDirectory() &&
      (SKIP_DIRS.has(entry.name) ||
        skipRelativePrefixes.some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`)))
    ) {
      continue;
    }

    if (entry.isDirectory()) {
      walkFiles(abs, visitor, skipRelativePrefixes);
    } else if (entry.isFile()) {
      visitor(abs, relative);
    }
  }
}

function extractImports(source) {
  const specifiers = new Set();
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /^\s*import\s+['"]([^'"]+)['"]/gm,
  ];

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(source)) !== null) {
      specifiers.add(match[1]);
    }
  }

  return [...specifiers];
}

const patterns = parseWorkspacePatterns();

if (patterns.some((pattern) => pattern === 'packages/ai' || pattern === 'packages/*' || pattern === 'packages/ai/*')) {
  addViolation(
    'pemisahan-ai',
    'packages/ai harus dikecualikan dari pnpm-workspace.yaml (SRS §2.7.4/TRD-00 §2.1).',
  );
}

const packageDirs = [...new Set(patterns.flatMap(expandWorkspacePattern))];
const packages = packageDirs
  .map((relDir) => {
    const absDir = path.join(ROOT, relDir);
    const manifestPath = path.join(absDir, 'package.json');
    if (!existsSync(manifestPath)) return null;
    const manifest = readJson(manifestPath);
    if (!manifest.name) {
      addViolation('manifest', `${relDir}/package.json tidak memiliki field name.`);
      return null;
    }
    const kind = relDir.startsWith('apps/')
      ? 'app'
      : relDir.startsWith('packages/core/')
        ? 'core'
        : 'package';
    return {
      name: manifest.name,
      relDir,
      absDir,
      kind,
      manifest,
      coreDir: kind === 'core' ? path.basename(relDir) : null,
    };
  })
  .filter(Boolean);

const packagesByName = new Map(packages.map((pkg) => [pkg.name, pkg]));
const packageByDir = new Map(packages.map((pkg) => [pkg.absDir, pkg]));

function findOwningPackage(fileAbs) {
  let best = null;
  for (const pkg of packages) {
    if (isInside(pkg.absDir, fileAbs) && (!best || pkg.absDir.length > best.absDir.length)) {
      best = pkg;
    }
  }
  return best;
}

function addGraphEdge(from, to, reason) {
  if (!from || !to || from === to) return;
  if (!workspaceEdges.has(from)) workspaceEdges.set(from, new Set());
  workspaceEdges.get(from).add(to);
  if (!graphReasons.has(`${from}->${to}`)) graphReasons.set(`${from}->${to}`, reason);
}

function checkDependencyEdge(sourcePkg, targetPkg, origin) {
  if (sourcePkg.kind === 'app' && targetPkg.kind === 'app') {
    addViolation(
      'apps-saling-bergantung',
      `${sourcePkg.name} tidak boleh bergantung pada ${targetPkg.name} (${origin}, SRS §2.7.4 #1).`,
    );
  }
  if (sourcePkg.kind !== 'app' && targetPkg.kind === 'app') {
    addViolation(
      'packages-ke-apps',
      `${sourcePkg.name} (packages) tidak boleh bergantung pada ${targetPkg.name} (apps) (${origin}, SRS §2.7.4 #1).`,
    );
  }
  if (sourcePkg.kind === 'core' && targetPkg.kind !== 'core' && targetPkg.relDir.startsWith('packages/')) {
    const topDir = targetPkg.relDir.split('/')[1];
    if (SERVICE_ADAPTER_PACKAGES.includes(topDir)) {
      addViolation(
        'core-adapter-langsung',
        `${sourcePkg.name} (core) tidak boleh bergantung langsung pada adapter ${targetPkg.name} (${origin}, SRS §2.7.4 #3).`,
      );
    }
  }
}

// 1. Periksa dependensi yang dideklarasikan di package.json.
for (const pkg of packages) {
  for (const section of DEP_SECTIONS) {
    const deps = pkg.manifest[section] ?? {};
    for (const [depName, spec] of Object.entries(deps)) {
      const target = packagesByName.get(depName);
      if (!target) {
        if (pkg.kind === 'core' && FORBIDDEN_CORE_PACKAGES.has(depName)) {
          addViolation(
            'core-adapter-langsung',
            `${pkg.name} (core) tidak boleh bergantung langsung pada "${depName}" di ${section} (SRS §2.7.4 #3).`,
          );
        }
        if (depName === '@bridge/ai' || String(spec).includes('packages/ai')) {
          addViolation(
            'pemisahan-ai',
            `${pkg.name} tidak boleh bergantung pada packages/ai (${section}: ${depName}).`,
          );
        }
        continue;
      }
      checkDependencyEdge(pkg, target, `package.json ${section}`);
      addGraphEdge(pkg.name, target.name, `package.json ${section}`);
    }
  }
}

// 2. Periksa import di source TS/JS workspace.
for (const pkg of packages) {
  walkFiles(pkg.absDir, (fileAbs, relative) => {
    const ext = path.extname(fileAbs);
    if (!SOURCE_EXTENSIONS.has(ext)) return;
    const source = readFileSync(fileAbs, 'utf8');
    const specifiers = extractImports(source);

    for (const specifier of specifiers) {
      if (specifier.startsWith('.')) {
        const resolved = path.resolve(path.dirname(fileAbs), specifier);
        const targetPkg = packages.find((candidate) => isInside(candidate.absDir, resolved));
        if (targetPkg && targetPkg !== pkg) {
          checkDependencyEdge(pkg, targetPkg, `import relatif ${specifier} di ${relative}`);
          addGraphEdge(pkg.name, targetPkg.name, `import ${specifier} di ${relative}`);
          if (pkg.kind === 'core' && targetPkg.kind === 'core') {
            addViolation(
              'core-internal-lintas-modul',
              `${pkg.name} (core) tidak boleh mengimpor bagian dalam modul core lain (${relative} -> ${specifier}).`,
            );
          }
        }
        if (isInside(path.join(ROOT, 'packages/ai'), resolved)) {
          addViolation(
            'pemisahan-ai',
            `${relative} tidak boleh mengimpor packages/ai (${specifier}).`,
          );
        }
        continue;
      }

      const matchedTarget = [...packages]
        .sort((a, b) => b.name.length - a.name.length)
        .find((candidate) => specifier === candidate.name || specifier.startsWith(`${candidate.name}/`));
      if (matchedTarget) {
        checkDependencyEdge(pkg, matchedTarget, `import ${specifier} di ${relative}`);
        addGraphEdge(pkg.name, matchedTarget.name, `import ${specifier} di ${relative}`);
        if (
          pkg.kind === 'core' &&
          matchedTarget.kind === 'core' &&
          matchedTarget !== pkg &&
          specifier !== matchedTarget.name
        ) {
          addViolation(
            'core-internal-lintas-modul',
            `${pkg.name} (core) tidak boleh mengimpor subpath internal ${matchedTarget.name} (${relative} -> ${specifier}).`,
          );
        }
        continue;
      }

      if (pkg.kind === 'core') {
        const externalRoot = specifier.startsWith('@')
          ? specifier.split('/').slice(0, 2).join('/')
          : specifier.split('/')[0];
        if (FORBIDDEN_CORE_PACKAGES.has(externalRoot) || FORBIDDEN_CORE_PACKAGES.has(specifier)) {
          addViolation(
            'core-adapter-langsung',
            `${pkg.name} (core) tidak boleh mengimpor layanan luar "${specifier}" (${relative}, SRS §2.7.4 #3).`,
          );
        }
      }

      if (specifier === '@bridge/ai' || specifier.startsWith('@bridge/ai/')) {
        addViolation(
          'pemisahan-ai',
          `${relative} tidak boleh mengimpor packages/ai melalui "${specifier}".`,
        );
      }
    }
  });
}

// 3. Kontrak hanya berupa artefak netral (tanpa kode).
const contractsDir = path.join(ROOT, 'packages/contracts');
walkFiles(contractsDir, (fileAbs, relative) => {
  const ext = path.extname(fileAbs).toLowerCase();
  if (!ALLOWED_CONTRACT_EXTENSIONS.has(ext)) {
    addViolation(
      'contracts-netral',
      `packages/contracts hanya boleh berisi kontrak/skema/contoh, bukan kode: ${relative}.`,
    );
  }
});

// 4. Pemisahan bahasa: packages/ai tidak boleh mengimpor kode TS workspace.
const aiDir = path.join(ROOT, 'packages/ai');
walkFiles(
  aiDir,
  (fileAbs, relative) => {
    const ext = path.extname(fileAbs).toLowerCase();
    if (!AI_SOURCE_EXTENSIONS.has(ext)) return;
    const source = readFileSync(fileAbs, 'utf8');
    if (/@bridge\/[a-z]/i.test(source)) {
      addViolation(
        'pemisahan-ai',
        `${relative} (packages/ai) tidak boleh mengimpor paket Node workspace (@bridge/*).`,
      );
    }
    const specifiers = extractImports(source);
    for (const specifier of specifiers) {
      if (!specifier.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(fileAbs), specifier);
      if (!isInside(aiDir, resolved) && !isInside(path.join(ROOT, 'node_modules'), resolved)) {
        addViolation(
          'pemisahan-ai',
          `${relative} (packages/ai) tidak boleh mengimpor kode di luar packages/ai (${specifier}).`,
        );
      }
    }
  },
  ['packages/ai/storage', 'packages/ai/vendor', 'packages/ai/bootstrap/cache'],
);

// 5. Deteksi siklus dependensi melingkar antar paket workspace.
function detectCycle() {
  const color = new Map(); // 0 = belum, 1 = sedang dikunjungi, 2 = selesai
  const stack = [];

  function visit(node) {
    color.set(node, 1);
    stack.push(node);
    for (const next of workspaceEdges.get(node) ?? []) {
      const state = color.get(next) ?? 0;
      if (state === 1) {
        const start = stack.indexOf(next);
        const cycle = [...stack.slice(start), next];
        const reason = graphReasons.get(`${node}->${next}`) ?? 'dependensi workspace';
        addViolation(
          'siklus-dependensi',
          `Dependensi melingkar terdeteksi: ${cycle.join(' -> ')} (${reason}).`,
        );
        return;
      }
      if (state === 0) {
        visit(next);
        if (violations.some((item) => item.rule === 'siklus-dependensi')) return;
      }
    }
    stack.pop();
    color.set(node, 2);
  }

  for (const pkg of packages) {
    if ((color.get(pkg.name) ?? 0) === 0) {
      visit(pkg.name);
      if (violations.some((item) => item.rule === 'siklus-dependensi')) return;
    }
  }
}
detectCycle();

if (violations.length > 0) {
  console.error(`[check-dependency-rules] ${violations.length} pelanggaran aturan dependensi:`);
  for (const violation of violations) {
    console.error(`  - [${violation.rule}] ${violation.message}`);
  }
  process.exit(1);
}

console.log(
  `[check-dependency-rules] OK: ${packages.length} paket workspace mematuhi SRS §2.7.4 (NFR-PEM-07).`,
);
