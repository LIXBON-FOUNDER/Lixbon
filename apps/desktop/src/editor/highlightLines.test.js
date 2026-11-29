import { describe, expect, it } from 'vitest';
import { javascript } from '@codemirror/lang-javascript';
import { tagHighlighter, tags } from '@lezer/highlight';
import { highlight } from './highlightLines';

const style = tagHighlighter([{ tag: tags.keyword, class: 'kw' }, { tag: tags.string, class: 'str' }]);

describe('highlight', () => {
  it('devuelve los trozos de cada línea con su clase', () => {
    const parser = javascript().language.parser;
    const lines = highlight(parser, style, ['const a = "x";', 'return a;']);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContainEqual(['const', 'kw']);
    expect(lines[0]).toContainEqual(['"x"', 'str']);
    expect(lines[1].map(([text]) => text).join('')).toBe('return a;');
  });
});
