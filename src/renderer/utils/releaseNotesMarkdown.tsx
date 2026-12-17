import React from 'react';

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .trim();
}

export function summarizeReleaseNotes(markdown: string): string {
  const lines = markdown
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const bulletItems: string[] = [];
  const otherLines: string[] = [];

  for (const line of lines) {
    if (/^#{1,6}\s+downloads\b/i.test(line)) break;
    if (/^#{1,6}\s+/.test(line)) continue;
    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      const cleaned = stripInlineMarkdown(bulletMatch[1]);
      if (cleaned) bulletItems.push(cleaned);
    } else {
      const cleaned = stripInlineMarkdown(line);
      if (cleaned) otherLines.push(cleaned);
    }
  }

  const chosen = bulletItems.length > 0 ? bulletItems : otherLines;
  return chosen.join(' • ');
}

function renderInlineNodes(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIdx = 0;
  let key = 0;

  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIdx) {
      nodes.push(text.slice(lastIdx, idx));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-medium text-[#EDEDED]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="px-1 py-0.5 rounded bg-[#232325] text-[#EDEDED] font-mono-tabular text-[10px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const m = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        nodes.push(
          <a
            key={key++}
            href={m[2]}
            target="_blank"
            rel="noreferrer"
            className="text-sky-400 hover:underline"
          >
            {m[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    }
    lastIdx = idx + token.length;
  }
  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

export const ReleaseNotesBody: React.FC<{ markdown: string }> = ({ markdown }) => {
  const lines = markdown.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  let key = 0;

  const flushBullets = () => {
    if (bullets.length === 0) return;
    blocks.push(
      <ul key={key++} className="space-y-1.5 pl-4 list-disc marker:text-[#85858B]">
        {bullets.map((b, idx) => (
          <li key={idx} className="text-[11px] leading-relaxed text-[#A1A1A6]">
            {renderInlineNodes(b)}
          </li>
        ))}
      </ul>
    );
    bullets = [];
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushBullets();
      continue;
    }
    if (/^#{1,6}\s+downloads\b/i.test(line)) {
      flushBullets();
      break;
    }
    if (/^#{1,2}\s+/.test(line)) {
      flushBullets();
      const heading = stripInlineMarkdown(line.replace(/^#{1,2}\s+/, ''));
      if (/^what's new/i.test(heading)) continue;
      blocks.push(
        <div key={key++} className="text-xs font-medium text-[#EDEDED] pt-1">
          {heading}
        </div>
      );
      continue;
    }
    if (/^#{3,6}\s+/.test(line)) {
      flushBullets();
      const heading = stripInlineMarkdown(line.replace(/^#{3,6}\s+/, ''));
      blocks.push(
        <div
          key={key++}
          className="text-[11px] font-medium text-[#EDEDED] uppercase tracking-wider pt-1"
        >
          {heading}
        </div>
      );
      continue;
    }
    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      bullets.push(bulletMatch[1]);
      continue;
    }
    flushBullets();
    blocks.push(
      <p key={key++} className="text-[11px] leading-relaxed text-[#A1A1A6]">
        {renderInlineNodes(line)}
      </p>
    );
  }
  flushBullets();

  if (blocks.length === 0) return null;
  return <div className="space-y-2">{blocks}</div>;
};
