import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('stitch_quiz_arena_ui_ux_masterplan');
const output = path.resolve('docs/STITCH_REFERENCE_HTML_AUDIT.md');
const files = [];

function visit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) visit(absolute);
    else if (entry.name.toLowerCase().endsWith('.html')) files.push(absolute);
  }
}

function textContent(value) {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchAllText(source, expression) {
  return [...source.matchAll(expression)].map((match) => textContent(match.at(-1) ?? '')).filter(Boolean);
}

visit(root);
files.sort((a, b) => a.localeCompare(b));

const lines = [
  '# Stitch source HTML structure audit',
  '',
  `Generated from ${files.length} HTML references under \`${path.relative(process.cwd(), root).replaceAll('\\', '/')}\`.`,
  '',
  'This is a source inspection aid: titles, heading text, visible link/button labels, landmarks, native controls, image references, and responsive CSS clues are extracted from each HTML file. The source HTML remains a design reference and is not executed by the application. Static extraction does not prove visual fidelity or runtime behavior.',
  '',
  '| # | Reference | HTML title | Heading hierarchy | Interactive labels | Landmarks / controls | Responsive / imagery clues |',
  '|---:|---|---|---|---|---|---|',
];

for (const [index, file] of files.entries()) {
  const source = fs.readFileSync(file, 'utf8');
  const title = textContent(source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  const headings = [...source.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map((match) => `h${match[1]}: ${textContent(match[2]).slice(0, 60)}`)
    .filter(Boolean);
  const links = matchAllText(source, /<(?:a|button)\b[^>]*>([\s\S]*?)<\/(?:a|button)>/gi)
    .filter((text) => text.length > 1)
    .slice(0, 8)
    .map((text) => text.slice(0, 42));
  const landmarkNames = ['header', 'nav', 'main', 'aside', 'section', 'footer', 'form', 'dialog'];
  const landmarks = landmarkNames.filter((name) => new RegExp(`<${name}\\b`, 'i').test(source));
  const controls = [
    ['button', (source.match(/<button\b/gi) ?? []).length],
    ['input', (source.match(/<input\b/gi) ?? []).length],
    ['select', (source.match(/<select\b/gi) ?? []).length],
    ['textarea', (source.match(/<textarea\b/gi) ?? []).length],
  ].filter(([, count]) => count > 0).map(([name, count]) => `${name} ${count}`);
  const imageCount = (source.match(/<img\b/gi) ?? []).length;
  const svgCount = (source.match(/<svg\b/gi) ?? []).length;
  const responsive = /@media\s*\(/i.test(source) ? 'media rules present' : 'no media rule found';
  const safe = (value) => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
  const ref = path.relative(root, file).replaceAll('\\', '/');
  lines.push(`| ${index + 1} | \`${safe(ref)}\` | ${safe(title) || '—'} | ${safe(headings.join(' → ')) || 'No heading text found'} | ${safe(links.join('; ')) || 'No labelled links/buttons found'} | ${[...landmarks, ...controls].join(', ') || 'No semantic landmark/control found'} | ${responsive}; ${imageCount} img; ${svgCount} svg |`);
}

fs.writeFileSync(output, `${lines.join('\n')}\n`, 'utf8');
console.log(`Audited ${files.length} HTML references; wrote ${path.relative(process.cwd(), output)}.`);
