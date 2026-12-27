import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Citation } from '../api/client';

const SAFE_URL_RE = /^(?:https?:\/\/|mailto:)/i;

function renderInline(
  text: string,
  keyPrefix: string,
  citations?: Citation[],
  onSelectCitation?: (citation: Citation, index: number) => void,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\([^)\s]+\)|\[\d+\])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      nodes.push(<strong key={key}>{renderInline(token.slice(2, -2), key, citations, onSelectCitation)}</strong>);
    } else if ((token.startsWith('*') && token.endsWith('*')) || (token.startsWith('_') && token.endsWith('_'))) {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), key, citations, onSelectCitation)}</em>);
    } else if (/^\[\d+\]$/.test(token) && citations && onSelectCitation) {
      const n = Number(token.slice(1, -1));
      const cited = n >= 1 && n <= citations.length ? citations[n - 1] : undefined;
      if (cited) {
        nodes.push(
          <button
            key={key}
            type="button"
            className="md-cite-ref"
            aria-label={`Citation ${n}: ${cited.title}`}
            title={`${cited.title}${cited.version ? ` v${cited.version}` : ''}`}
            onClick={() => onSelectCitation(cited, n)}
          >
            {token}
          </button>,
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (linkMatch && SAFE_URL_RE.test(linkMatch[2])) {
        nodes.push(
          <a key={key} href={linkMatch[2]} target="_blank" rel="noreferrer noopener">
            {renderInline(linkMatch[1], key, citations, onSelectCitation)}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      return;
    }
    if (!mountedRef.current) return;
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { if (mountedRef.current) setCopied(false); }, 1500);
  };

  return (
    <div className="md-code-block">
      <div className="md-code-head">
        <span className="md-code-lang">{language}</span>
        <button type="button" className="md-code-copy" onClick={handleCopy} aria-label="Copy code">
          {copied ? '✓ Copied' : 'Copy'}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function Markdown({
  text,
  citations,
  onSelectCitation,
}: {
  text: string;
  citations?: Citation[];
  onSelectCitation?: (citation: Citation, index: number) => void;
}) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let bKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    if (line.trimStart().startsWith('```')) {
      const language = line.trimStart().slice(3).trim().split(/\s+/)[0] ?? '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <CodeBlock key={`b-${bKey++}`} language={language} code={codeLines.join('\n')} />,
      );
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      blocks.push(<hr key={`b-${bKey++}`} />);
      i++;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(line.trimStart());
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2], `h-${bKey}`, citations, onSelectCitation);
      const key = `b-${bKey++}`;
      if (level === 1) blocks.push(<h1 key={key}>{content}</h1>);
      else if (level === 2) blocks.push(<h2 key={key}>{content}</h2>);
      else if (level === 3) blocks.push(<h3 key={key}>{content}</h3>);
      else if (level === 4) blocks.push(<h4 key={key}>{content}</h4>);
      else if (level === 5) blocks.push(<h5 key={key}>{content}</h5>);
      else blocks.push(<h6 key={key}>{content}</h6>);
      i++;
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('>')) {
        quoteLines.push(lines[i].trimStart().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote key={`b-${bKey++}`}>
          <Markdown text={quoteLines.join('\n')} citations={citations} onSelectCitation={onSelectCitation} />
        </blockquote>,
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: ReactNode[] = [];
      let itemIdx = 0;
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*[-*+]\s+/, '');
        const key = `ul-${bKey}-${itemIdx++}`;
        items.push(<li key={key}>{renderInline(itemText, key, citations, onSelectCitation)}</li>);
        i++;
      }
      blocks.push(<ul key={`b-${bKey++}`}>{items}</ul>);
      continue;
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: ReactNode[] = [];
      let itemIdx = 0;
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*\d+[.)]\s+/, '');
        const key = `ol-${bKey}-${itemIdx++}`;
        items.push(<li key={key}>{renderInline(itemText, key, citations, onSelectCitation)}</li>);
        i++;
      }
      blocks.push(<ol key={`b-${bKey++}`}>{items}</ol>);
      continue;
    }

    // Paragraph (consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trimStart().startsWith('```') &&
      !/^(#{1,6})\s+/.test(lines[i].trimStart()) &&
      !lines[i].trimStart().startsWith('>') &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    const key = `p-${bKey++}`;
    blocks.push(
      <p key={key}>
        {paraLines.flatMap((pl, plIdx) => (
          plIdx === 0
            ? renderInline(pl, `${key}-${plIdx}`, citations, onSelectCitation)
            : [<br key={`${key}-br-${plIdx}`} />, ...renderInline(pl, `${key}-${plIdx}`, citations, onSelectCitation)]
        ))}
      </p>,
    );
  }

  return <div className="md-body">{blocks}</div>;
}
