import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseDocument } from 'yaml';

const root = process.cwd();
const skillsRoot = join(root, '.github', 'skills');
const errors: string[] = [];

const roleSkills = new Set([
  'product-manager',
  'requirements-engineer',
  'software-architect',
  'software-engineer',
  'principal-software-engineer',
  'qa-engineer',
  'cto',
  'project-manager',
  'pmo',
  'escalation-engineer',
]);

const requiredSkills = [...roleSkills, 'pr-workflow'];

const requiredRoleSections = [
  '## 目的',
  '## 使い分け',
  '## 共通契約',
  '## 入力を確認する',
  '## 専門ワークフロー',
  '## 成果物',
  '## 役割固有の品質ゲート',
  '## 責任境界',
  '## 連携',
  '## 停止・エスカレーション',
];

function fail(file: string, message: string): void {
  errors.push(`${file}: ${message}`);
}

function readMarkdown(file: string): string {
  return readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
}

function frontmatter(content: string): string | null {
  const match = content.match(/^---\n([\s\S]*?)\n---\n/);
  return match?.[1] ?? null;
}

function checkMarkdownLinks(file: string, content: string): void {
  for (const match of content.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const target = match[1].trim();
    if (target.startsWith('http') || target.startsWith('#') || target.startsWith('mailto:')) {
      continue;
    }
    const withoutAnchor = target.split('#', 1)[0];
    if (!withoutAnchor) {
      continue;
    }
    if (!existsSync(resolve(dirname(file), withoutAnchor))) {
      fail(file, `リンク先が存在しない: ${target}`);
    }
  }
}

function listFilesRecursive(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return listFilesRecursive(path);
    }
    return entry.isFile() ? [path] : [];
  });
}

function checkSkillFile(file: string): void {
  const content = readMarkdown(file);
  const skillName = basename(dirname(file));
  const fm = frontmatter(content);
  if (!fm) {
    fail(file, 'frontmatter がありません');
    return;
  }

  let name: string | null = null;
  let description: string | null = null;
  const yaml = parseDocument(fm);
  if (yaml.errors.length > 0) {
    fail(file, `frontmatter YAML が無効です: ${yaml.errors[0].message.split('\n', 1)[0]}`);
  } else {
    const parsed = yaml.toJS() as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      fail(file, 'frontmatter が YAML マップではありません');
    } else {
      const values = parsed as Record<string, unknown>;
      name = typeof values.name === 'string' ? values.name.trim() : null;
      description = typeof values.description === 'string' ? values.description.trim() : null;
      if (name !== skillName) {
        fail(file, `frontmatter name (${name ?? 'missing'}) がディレクトリ名 (${skillName}) と一致しません`);
      }
      if (!description || description.length < 80 || !description.includes('使用')) {
        fail(file, 'description が用途・典型依頼を示す十分な長さではありません');
      }
    }
  }

  checkMarkdownLinks(file, content);

  const referencesDir = join(dirname(file), 'references');
  if (existsSync(referencesDir)) {
    for (const entry of readdirSync(referencesDir)) {
      const referenceFile = join(referencesDir, entry);
      if (statSync(referenceFile).isFile() && entry.endsWith('.md')) {
        checkMarkdownLinks(referenceFile, readMarkdown(referenceFile));
      }
    }
  }

  const metadata = join(dirname(file), 'agents', 'ui_metadata.yaml');
  if (!existsSync(metadata)) {
    fail(metadata, 'ui_metadata.yaml がありません');
  } else {
    const metadataContent = readFileSync(metadata, 'utf8');
    const shortDescription = metadataContent.match(/short_description:\s*"([^"]+)"/)?.[1];
    if (!shortDescription || shortDescription.length < 12 || shortDescription === '専門的な分析と成果物作成を支援') {
      fail(metadata, 'short_description が役割固有ではありません');
    }
  }

  if (!roleSkills.has(skillName)) {
    return;
  }

  for (const section of requiredRoleSections) {
    if (!content.includes(`\n${section}\n`)) {
      fail(file, `必須セクションがありません: ${section}`);
    }
  }

  for (const removedSection of ['## 標準ワークフロー', '## ツールとセキュリティ', '## 応答規則']) {
    if (content.includes(`\n${removedSection}\n`)) {
      fail(file, `共通契約へ移した旧セクションが残っています: ${removedSection}`);
    }
  }

  if (!content.includes('docs/common-skill-specification.md')) {
    fail(file, '共通スキル仕様書への参照がありません');
  }
  if (!content.includes('docs/role-responsibility-matrix.md') || !content.includes('docs/overlap-and-conflict-review.md')) {
    fail(file, '役割境界ドキュメントへの参照がありません');
  }
  if (!content.includes('docs/skill-output-template-common.md')) {
    fail(file, '共通成果物テンプレートへの参照がありません');
  }

  const template = join(dirname(file), 'references', 'output-template.md');
  if (!existsSync(template)) {
    fail(template, '成果物テンプレートがありません');
  } else {
    const templateContent = readMarkdown(template);
    checkMarkdownLinks(template, templateContent);
    if (!templateContent.includes('docs/skill-output-template-common.md')) {
      fail(template, '共通成果物テンプレートへの参照がありません');
    }
    for (const duplicatedSection of ['## 最小メタデータ', '## 根拠ラベル', '## 引継ぎブロック']) {
      if (templateContent.includes(duplicatedSection)) {
        fail(template, `共通部を複写しています: ${duplicatedSection}`);
      }
    }
  }
}

if (!existsSync(skillsRoot)) {
  fail(skillsRoot, 'skills ディレクトリがありません');
} else {
  const skillFiles = readdirSync(skillsRoot)
    .map((entry) => join(skillsRoot, entry))
    .filter((entry) => statSync(entry).isDirectory())
    .map((entry) => join(entry, 'SKILL.md'))
    .filter((entry) => existsSync(entry));

  for (const file of skillFiles) {
    checkSkillFile(file);
  }

  for (const file of listFilesRecursive(skillsRoot).filter((entry) => entry.endsWith('.md') && !entry.endsWith('SKILL.md'))) {
    checkMarkdownLinks(file, readMarkdown(file));
  }

  for (const skill of requiredSkills) {
    const file = join(skillsRoot, skill, 'SKILL.md');
    if (!existsSync(file)) {
      fail(file, '必須スキルがありません');
    }
  }
}

for (const requiredDoc of [
  'docs/common-skill-specification.md',
  'docs/role-responsibility-matrix.md',
  'docs/overlap-and-conflict-review.md',
  'docs/skill-output-template-common.md',
]) {
  const file = join(root, requiredDoc);
  if (!existsSync(file)) {
    fail(file, '共通ドキュメントがありません');
  }
}

if (errors.length > 0) {
  console.error(`skills-check failed: ${errors.length} 件`);
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.log('skills-check passed');
