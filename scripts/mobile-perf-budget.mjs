import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const failures = [];

// 1. Verify static image budget inside assets/images
const imagesDir = path.join(ROOT, 'assets', 'images');
const imageFiles = fs.existsSync(imagesDir) ? fs.readdirSync(imagesDir) : [];
let totalImageBytes = 0;
const imageReport = [];

for (const file of imageFiles) {
  const full = path.join(imagesDir, file);
  const stat = fs.statSync(full);
  if (!stat.isFile()) continue;
  totalImageBytes += stat.size;
  const kb = Number((stat.size / 1024).toFixed(2));
  imageReport.push({ file, kb });
  if (file === 'temp-icon.png') {
    failures.push('Dead unreferenced asset assets/images/temp-icon.png must not exist.');
  }
  if (stat.size > 100 * 1024) {
    failures.push(`Bundled asset ${file} (${kb} KB) exceeds 100 KB per-file budget.`);
  }
}

const totalImagesKb = Number((totalImageBytes / 1024).toFixed(2));
if (totalImagesKb > 500) {
  failures.push(`Total assets/images payload (${totalImagesKb} KB) exceeds 500 KB budget.`);
}

// 2. Guardrail: Core entity lists & detail screens must use @shopify/flash-list
const flashListTargets = [
  'app/(tabs)/leads.tsx',
  'app/(tabs)/deals.tsx',
  'app/(tabs)/contacts.tsx',
  'app/(tabs)/inventory.tsx',
  'app/(tabs)/projects.tsx',
  'app/(tabs)/bookings.tsx',
  'app/(tabs)/activities.tsx',
  'app/(tabs)/companies.tsx',
  'app/(tabs)/accounts.tsx',
  'app/conversation.tsx',
  'app/documents.tsx',
  'app/sequences.tsx',
];

for (const relPath of flashListTargets) {
  const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  if (!src.includes('@shopify/flash-list')) {
    failures.push(`${relPath} does not import @shopify/flash-list for virtualized scrolling.`);
  }
}

// 3. Guardrail: Root Context Providers must memoize Provider value
const contextDir = path.join(ROOT, 'context');
const contextFiles = fs.readdirSync(contextDir).filter((f) => f.endsWith('.tsx'));
for (const file of contextFiles) {
  const src = fs.readFileSync(path.join(contextDir, file), 'utf8');
  if (/<[A-Za-z0-9_.]+\.Provider\s+value=\{\s*\{/.test(src)) {
    failures.push(`context/${file} passes an un-memoized inline object literal to Provider value={{...}}.`);
  }
}

console.log('\n[MobilePerfBudget] Bundled Asset & Architecture Audit');
console.table(imageReport);
console.log(`Total assets/images: ${totalImagesKb} KB (Budget: <= 500 KB)`);
console.log(`Virtualized lists verified: ${flashListTargets.length}/${flashListTargets.length}`);
console.log(`Context providers checked: ${contextFiles.length}/${contextFiles.length}`);

if (failures.length > 0) {
  console.error('\n❌ Mobile Performance Budget Failures:');
  failures.forEach((f) => console.error(' - ' + f));
  process.exit(1);
}

console.log('✅ All Mobile CRM performance guardrails passed.\n');
