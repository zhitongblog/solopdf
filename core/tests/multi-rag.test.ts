import { describe, expect, it } from 'vitest'
import {
  buildComparisonMatrix,
  buildMultiAskMessages,
  parseMultiCitations,
  retrieveMultiDoc,
  type MultiDocInput,
} from '../src/multi-rag.js'

describe('multi-rag & comparison matrix', () => {
  const docs: MultiDocInput[] = [
    {
      docId: '/papers/transformer.pdf',
      label: 'Vaswani2017',
      title: 'Attention Is All You Need',
      pages: [
        { page: 1, text: 'We propose a new simple network architecture, the Transformer, based solely on attention mechanisms.' },
        { page: 2, text: 'Multi-head self-attention allows the model to jointly attend to information from different representation subspaces.' },
        { page: 3, text: 'Scaled dot-product attention computes weights using softmax over query and key dot products.' },
        { page: 4, text: 'Positional encodings are injected so the sequence order is preserved without recurrence.' },
      ],
    },
    {
      docId: '/papers/mamba.pdf',
      label: 'Gu2023',
      title: 'Mamba: Linear-Time Sequence Modeling',
      pages: [
        { page: 1, text: 'Selective state space models achieve linear-time sequence modeling without quadratic self-attention.' },
        { page: 2, text: 'Hardware-aware parallel scan avoids materializing expanded states in GPU HBM.' },
      ],
    },
  ]

  it('retrieves relevant passages across multiple documents with per-doc diversity cap', () => {
    const hits = retrieveMultiDoc(docs, 'attention sequence modeling', { k: 4, maxPerDoc: 2 })
    expect(hits.length).toBeGreaterThan(0)
    const labels = new Set(hits.map((h) => h.label))
    expect(labels.has('Vaswani2017')).toBe(true)
    expect(labels.has('Gu2023')).toBe(true)
    const vaswaniCount = hits.filter((h) => h.label === 'Vaswani2017').length
    expect(vaswaniCount).toBeLessThanOrEqual(2)
  })

  it('builds multi-doc ask messages with [CiteKey, p.N] format instructions', () => {
    const hits = retrieveMultiDoc(docs, 'selective state space', { k: 3 })
    const msgs = buildMultiAskMessages('Compare architectures', hits, 'Chinese')
    expect(msgs).toHaveLength(2)
    expect(msgs[0].content).toContain('[CiteKey, p.N]')
    expect(msgs[1].content).toContain('[Gu2023, p.1]')
  })

  it('parses [CiteKey, p.N] citations and filters by valid labels', () => {
    const text = 'Transformers use self-attention [Vaswani2017, p.2], whereas Mamba uses SSMs [Gu2023, p.1] and [Unknown99, p.5].'
    const segs = parseMultiCitations(text, new Set(['Vaswani2017', 'Gu2023']))
    const cites = segs.filter((s) => s.type === 'cite')
    expect(cites).toEqual([
      { type: 'cite', label: 'Vaswani2017', page: 2, raw: '[Vaswani2017, p.2]' },
      { type: 'cite', label: 'Gu2023', page: 1, raw: '[Gu2023, p.1]' },
    ])
  })

  it('builds an offline Markdown comparison matrix extracting reading-card fields', () => {
    const md = buildComparisonMatrix(
      [
        {
          citeKey: 'Vaswani2017',
          title: 'Attention Is All You Need',
          authors: 'Vaswani et al.',
          year: 2017,
          venue: 'NeurIPS',
          path: '/papers/transformer.pdf',
          annotations: [
            {
              id: 'a1',
              anchor: { page: 1, quads: [], pre: '', post: '' },
              excerpt: '',
              note: '研究问题：循环网络难以并行训练\n核心方法：完全基于多头自注意力机制\n实验结论：WMT14 英德翻译达到 28.4 BLEU\n局限：序列长度平方复杂度',
              color: 'yellow',
              kind: 'note',
              createdAt: '2026-11-27T00:00:00Z',
            },
          ],
        },
        {
          citeKey: 'Gu2023',
          title: 'Mamba',
          authors: 'Gu & Dao',
          year: 2023,
          venue: 'arXiv:2312.00752',
          path: '/papers/mamba.pdf',
        },
      ],
      { locale: 'zh' },
    )
    expect(md).toContain('# 文献对比矩阵')
    expect(md).toContain('**Vaswani2017**')
    expect(md).toContain('循环网络难以并行训练')
    expect(md).toContain('完全基于多头自注意力机制')
    expect(md).toContain('WMT14 英德翻译达到 28.4 BLEU')
    expect(md).toContain('序列长度平方复杂度')
    expect(md).toContain('solopdf://open?file=%2Fpapers%2Ftransformer.pdf&page=1')
    expect(md).toContain('**Gu2023**')
  })
})
