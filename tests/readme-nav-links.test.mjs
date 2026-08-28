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
//    the full switcher and the existing ones are forgotten -- so the new
//    language is reachable from itself and from almost nowhere else. Found
//    exactly that: at d6435ef, README.tr.md was linked from 2 of 17 entry
//    points and README.ta.md from 3 of 17 (README.md, README.es.md and its own
//    file), orphaning both from nearly every reader who did not start in
//    English.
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
//
//    Extraction must cover the syntax CommonMark actually allows, not the
//    subset today's READMEs happen to use. A first version of this file matched
//    only a bare inline destination followed immediately by ")" and only
//    double-quoted src/srcset; of the six forms in the FIXTURES below, five
//    extracted NOTHING and the sixth extracted a literal "<docs/x.md>" (which
//    would also false-FAIL on an existing file written as [x](<README.md>)).
//    A gate that certifies "every local link resolves" while silently skipping
//    titled links, angle-bracket destinations, reference definitions and
//    single-/unquoted HTML attributes defeats its own purpose, so the extractor
//    is exercised against adversarial fixtures before it is trusted on the
//    real files. See https://spec.commonmark.org/0.31.2/#links and
//    https://spec.commonmark.org/0.31.2/#raw-html

import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { pass, fail, ROOT } from './helpers.mjs';

console.log('\nREADME nav parity + local link resolution');

const readmes = readdirSync(ROOT).filter((f) => /^README[\w.-]*\.md$/.test(f)).sort();

// A vacuous pass over an empty or mis-globbed list is the failure mode this
// suite exists to avoid -- same guard, and same reasoning, as the HITL test.
if (readmes.length >= 17) pass(`found ${readmes.length} README files (17 expected as of Aug 2026)`);
else fail(`only ${readmes.length} README*.md files found — glob broken or files removed`);

/**
 * Strip fenced code blocks and inline code spans.
 *
 * Link syntax inside a fence is not a link -- the Project Structure tree and
 * the shell snippets are full of brackets and paths that must not be resolved
 * as targets. Removing them first is both the CommonMark reading and the only
 * way the reference-definition pattern below stays free of false positives.
 */
function stripCode(md) {
  return md
    .replace(/^[ ]{0,3}(```|~~~)[\s\S]*?^[ ]{0,3}\1[^\n]*$/gm, '')
    .replace(/`[^`\n]*`/g, '');
}

/** Unwrap a <...> destination and drop the #fragment. */
const cleanDest = (d) => {
  const inner = d.startsWith('<') && d.endsWith('>') ? d.slice(1, -1) : d;
  return inner.split('#')[0].trim();
};

/**
 * Every local link/asset target in a document.
 *
 * Covers, per CommonMark 0.31.2: inline destinations with an optional title in
 * "", '' or (); angle-bracket destinations; reference-link DEFINITIONS (the
 * half that carries the path -- `[g]: docs/x.md`); and src/srcset attributes
 * in double-, single- and unquoted form, including srcset candidate lists.
 */
export function extractTargets(md) {
  const src = stripCode(md);
  const targets = new Set();
  const add = (raw) => { const t = cleanDest(raw); if (t) targets.add(t); };

  // [text](dest), [text](<dest>), each with an optional "title" / 'title' / (title)
  for (const m of src.matchAll(/\]\(\s*(<[^<>\n]*>|[^\s()]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)/g)) add(m[1]);
  // [label]: dest "title"   (reference-link definitions)
  for (const m of src.matchAll(/^[ ]{0,3}\[[^\]\n]+\]:\s*(<[^<>\n]*>|\S+)/gm)) add(m[1]);
  // src=/srcset= in double, single, or unquoted form
  for (const m of src.matchAll(/\b(?:src|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'`]+))/gi)) {
    const value = m[1] ?? m[2] ?? m[3] ?? '';
    for (const cand of value.split(',')) {
      const url = cand.trim().split(/\s+/)[0];   // drop the "2x" / "480w" descriptor
      if (url) add(url);
    }
  }
  return targets;
}

/** True for targets that point outside the repo and cannot be checked here. */
export const isExternal = (t) => /^(https?:|mailto:|tel:|data:|#|\/\/)/i.test(t);

/** Resolve a repo-relative path, requiring every segment to match on case. */
const dirCache = new Map();
function existsExact(relPath, root = ROOT) {
  const segments = relPath.split('/').filter((s) => s !== '' && s !== '.');
  let dir = root;
  for (const segment of segments) {
    let entries = dirCache.get(dir);
    if (!entries) {
      try { entries = readdirSync(dir); } catch { return false; }
      dirCache.set(dir, entries);
    }
    if (!entries.includes(segment)) return false;
    dir = join(dir, segment);
  }
  return segments.length > 0;
}

/** The local targets in `md` that do not resolve on disk. */
function unresolved(md, root = ROOT) {
  return [...extractTargets(md)].filter((t) => !isExternal(t) && !existsExact(t, root)).sort();
}

// ------------------------------------------------------------------ fixtures
// Each fixture pairs a valid syntax with a target that does NOT exist, and the
// assertion is that the missing target actually reaches `unresolved`. Without
// these, the integration scan below passes for the wrong reason: an extractor
// that finds nothing reports nothing broken and looks identical to a clean run.
const FIXTURES = [
  ['inline destination with a title', '[guide](docs/MISSING1.md "setup")', 'docs/MISSING1.md'],
  ['angle-bracket destination', '[guide](<docs/MISSING2.md>)', 'docs/MISSING2.md'],
  ['reference-link definition', '[guide][g]\n\n[g]: docs/MISSING3.md', 'docs/MISSING3.md'],
  ['single-quoted HTML attribute', "<img src='docs/MISSING4.png'>", 'docs/MISSING4.png'],
  ['unquoted HTML attribute', '<img src=docs/MISSING5.png>', 'docs/MISSING5.png'],
  ['srcset candidate with a descriptor', '<source srcset="docs/MISSING6.svg 2x">', 'docs/MISSING6.svg'],
  ['title in single quotes', "[guide](docs/MISSING7.md 'setup')", 'docs/MISSING7.md'],
  ['plain inline destination', '[guide](docs/MISSING8.md)', 'docs/MISSING8.md'],
];
for (const [name, md, expected] of FIXTURES) {
  if (unresolved(md).includes(expected)) pass(`extractor: ${name} — missing target is caught`);
  else fail(`extractor: ${name} — "${expected}" is never extracted, so a broken link in this form passes silently`);
}

// The other half of the contract: real, resolvable targets in the same shapes
// must NOT be reported. The angle-bracket form is the specific regression --
// the first extractor returned "<README.md>" verbatim, which resolves to
// nothing and would have failed a correct link.
const CLEAN = [
  ['angle-bracket destination to a real file', '[x](<README.md>)'],
  ['titled link to a real file', '[x](README.md "home")'],
  ['fragment-only anchor', '[x](#section)'],
  ['external link with parens in the title', '[x](https://example.com "a (b)")'],
  ['path inside a fenced code block', '```\n[x](docs/NOT-A-LINK.md)\n```'],
  ['path inside an inline code span', '`[x](docs/NOT-A-LINK.md)`'],
];
for (const [name, md] of CLEAN) {
  const broken = unresolved(md);
  if (broken.length === 0) pass(`extractor: ${name} — correctly reports nothing broken`);
  else fail(`extractor: ${name} — false positive: ${broken.join(', ')}`);
}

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
  const broken = unresolved(readFileSync(join(ROOT, file), 'utf8'));
  if (broken.length === 0) {
    pass(`${file}: every local link and asset resolves (case-exact)`);
  } else {
    fail(`${file}: ${broken.length} unresolved local target(s): ${broken.join(', ')}`);
  }
}
