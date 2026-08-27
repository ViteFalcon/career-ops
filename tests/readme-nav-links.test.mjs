// tests/readme-nav-links.test.mjs — the README family stays navigable and its
// local links keep resolving, in all 17 languages.
//
// Two invariants, both language-invariant by construction. Neither reads prose:
// tests/readme-hitl-markers.test.mjs already records why that is the only
// approach that survives translation ("de A à F" / "من A إلى F" defeated three
// grep sweeps in Aug 2026). These check link TARGETS, which are filenames and
// therefore identical in every locale.
//
// 1. NAV PARITY. The language switcher at the top of each README is the only
//    path between translations. When a new translation lands, its own file gets
//    the full switcher and the 16 existing ones are forgotten -- so the new
//    language is reachable from itself and from nowhere else. Found exactly
//    that: README.ta.md and README.tr.md were linked from 2 of 17 entry points,
//    orphaning both from every reader who did not start in English.
//
//    Presence is asserted, NOT order. The translations do not agree on order
//    (README.ta.md lists Deutsch before Español) and there is no reason to make
//    them: a reader scans the bar for their own language, and forcing a
//    canonical order would mean re-editing 16 files for a cosmetic property.
//
// 2. LINK RESOLUTION. Every local target -- markdown links and <img>/<source>
//    assets alike -- must exist on disk. This is the regression that rots
//    silently: a doc is renamed in a PR that updates README.md, and 16
//    translations keep pointing at the old path with nothing to notice.
//
//    Resolution is CASE-EXACT, deliberately. macOS is case-insensitive, so
//    `docs/setup.md` against the real `docs/SETUP.md` passes on a maintainer's
//    laptop and 404s on GitHub -- existsSync() cannot see the difference. Each
//    path segment is matched against its parent's readdir instead.

import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { pass, fail, ROOT } from './helpers.mjs';

console.log('\nREADME nav parity + local link resolution');

const readmes = readdirSync(ROOT).filter((f) => /^README[\w.-]*\.md$/.test(f)).sort();

// A vacuous pass over an empty or mis-globbed list is the failure mode this
// suite exists to avoid -- same guard, and same reasoning, as the HITL test.
if (readmes.length >= 17) pass(`found ${readmes.length} README files (17 expected as of Aug 2026)`);
else fail(`only ${readmes.length} README*.md files found — glob broken or files removed`);

/** Resolve a repo-relative path, requiring every segment to match on case. */
const dirCache = new Map();
function existsExact(relPath) {
  const segments = relPath.split('/').filter((s) => s !== '' && s !== '.');
  let dir = ROOT;
  for (let i = 0; i < segments.length; i++) {
    let entries = dirCache.get(dir);
    if (!entries) {
      try { entries = readdirSync(dir); } catch { return false; }
      dirCache.set(dir, entries);
    }
    if (!entries.includes(segments[i])) return false;
    dir = join(dir, segments[i]);
  }
  return segments.length > 0;
}

/** True for targets that point outside the repo and cannot be checked here. */
const isExternal = (t) => /^(https?:|mailto:|data:|#|\/\/)/i.test(t);

// ---------------------------------------------------------------- nav parity
for (const file of readmes) {
  const content = readFileSync(join(ROOT, file), 'utf8');
  const navLine = content.split('\n').find((l) => l.includes('[English](README.md)'));
  if (!navLine) {
    fail(`${file}: no language switcher row (expected a line linking [English](README.md))`);
    continue;
  }
  const linked = new Set((navLine.match(/\(README[\w.-]*\.md\)/g) || []).map((m) => m.slice(1, -1)));
  const missing = readmes.filter((r) => !linked.has(r));
  if (missing.length === 0) {
    pass(`${file}: switcher links all ${readmes.length} languages`);
  } else {
    fail(`${file}: switcher is missing ${missing.join(', ')} — those translations are unreachable from here`);
  }
}

// ----------------------------------------------------------- link resolution
for (const file of readmes) {
  const content = readFileSync(join(ROOT, file), 'utf8');
  const targets = new Set();

  // Markdown links. The fragment is stripped: anchors are heading-derived and
  // translated, so only the file half is checkable.
  for (const m of content.matchAll(/\]\(([^)\s]+)\)/g)) targets.add(m[1].split('#')[0]);
  // HTML assets. srcset carries a candidate list, hence the comma split; the
  // optional descriptor ("2x") is dropped with the whitespace split.
  for (const m of content.matchAll(/(?:src|srcset)="([^"]+)"/g)) {
    for (const cand of m[1].split(',')) targets.add(cand.trim().split(/\s+/)[0]);
  }

  const broken = [...targets].filter((t) => t && !isExternal(t) && !existsExact(t)).sort();
  if (broken.length === 0) {
    pass(`${file}: every local link and asset resolves (case-exact)`);
  } else {
    fail(`${file}: ${broken.length} unresolved local target(s): ${broken.join(', ')}`);
  }
}
