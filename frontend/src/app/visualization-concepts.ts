// Which Visual Lab visualization explains which research concept, and how to find those
// concepts in a paper's structured analysis. Pure and deterministic: no model request, so
// every recommendation can say exactly which sentence of the analysis it came from.
//
// No imports, so `node --test` can run it directly (app/visualizations.ts holds the titles
// and icons). Adding a visualization: its id here, its concepts below, its catalog entry.

export const VIZ_IDS = ['gradient-descent', 'forward-pass', 'self-attention', 'transformer', 'rag-pipeline'] as const
export type VizId = (typeof VIZ_IDS)[number]

/**
 * shows: the visualization shows this thing itself.
 * background: it shows the idea this builds on, not the thing (Adam → gradient descent).
 */
export type Fit = 'shows' | 'background'

export type Concept = {
  id: string
  name: string
  /** The name inside a sentence, when it isn't just the name with a lowercase first letter. */
  inline?: string
  viz: VizId
  fit: Fit
  /** Matched against analysis items. Use word boundaries; acronyms are case-sensitive. */
  patterns: RegExp[]
  /** What the visualization shows of this concept, and what it doesn't. */
  relation: string
  /** Opens the visualization at the relevant part (values from its spec.ts; tested). */
  params?: Record<string, string>
}

// Order matters within a visualization: the first matched concept decides the link's params.
export const CONCEPTS: Concept[] = [
  // --- gradient descent -------------------------------------------------------------------
  {
    id: 'gradient-descent',
    name: 'Gradient descent',
    viz: 'gradient-descent',
    fit: 'shows',
    patterns: [/\bgradient descent\b/i, /\bSGD\b/, /\bmini-?batch gradients?\b/i],
    relation:
      'The visualization runs gradient descent on two-parameter loss surfaces you can see. Training a real model follows noisy mini-batch gradients over millions of parameters, which it doesn’t show.',
  },
  {
    id: 'adaptive-optimizers',
    name: 'Adaptive optimizers',
    viz: 'gradient-descent',
    fit: 'background',
    // Not "Adam Smith": a capitalized word after it is a surname.
    patterns: [/\bAdam(W|ax)?\b(?! [A-Z][a-z])/, /\bRMSProp\b/i, /\bAda(grad|delta|factor)\b/i, /\bLAMB optimi[sz]er\b/i],
    relation:
      'Optimizers like Adam are gradient descent with momentum and a separate step size for each parameter. The visualization shows the momentum and how the step size decides convergence; it doesn’t show the per-parameter scaling.',
  },
  {
    id: 'momentum',
    name: 'Momentum',
    viz: 'gradient-descent',
    fit: 'shows',
    patterns: [/\bmomentum\b/i],
    relation: 'Momentum is one of the visualization’s controls: watch it speed up descent along a valley, or overshoot.',
  },
  {
    id: 'learning-rate',
    name: 'Learning rate',
    viz: 'gradient-descent',
    fit: 'shows',
    patterns: [/\blearning[- ]rates?\b/i],
    relation: 'The learning rate is the visualization’s main control, with the bound past which descent diverges. A schedule (warm-up, decay) changes it during training; the visualization keeps it fixed.',
  },
  {
    id: 'backpropagation',
    name: 'Backpropagation',
    viz: 'gradient-descent',
    fit: 'background',
    patterns: [/\bback-?propagation\b/i],
    relation: 'Backpropagation computes the gradient. The visualization takes the gradient as given and shows what the optimizer does with it.',
  },

  // --- forward pass ------------------------------------------------------------------------
  {
    id: 'fully-connected',
    name: 'Fully connected layers',
    viz: 'forward-pass',
    fit: 'shows',
    patterns: [/\bmulti-?layer perceptrons?\b/i, /\bMLPs?\b/, /\bfeed-?forward (neural )?(networks?|layers?)\b/i, /\bfully[- ]connected\b/i, /\bdense layers?\b/i],
    relation:
      'The visualization is a small fully connected network: each layer computes Wx + b and then an activation, and you can follow every value. Its weights are set by hand, not trained.',
  },
  {
    id: 'activations',
    name: 'Activation functions and softmax',
    viz: 'forward-pass',
    fit: 'shows',
    patterns: [/\bReLUs?\b/i, /\bsigmoid\b/i, /\btanh\b/i, /\bsoftmax\b/i, /\bactivation functions?\b/i],
    relation: 'The visualization switches the hidden layer between ReLU, sigmoid and tanh, and turns its output scores into probabilities with softmax.',
  },
  {
    id: 'smooth-activations',
    name: 'GELU and related activations',
    viz: 'forward-pass',
    fit: 'background',
    patterns: [/\bGELUs?\b/i, /\bSiLU\b/i, /\bSwi(sh|GLU)\b/i],
    relation: 'GELU, SiLU and Swish are smooth relatives of ReLU. The visualization offers ReLU, sigmoid and tanh, not these.',
  },

  // --- self-attention ----------------------------------------------------------------------
  {
    id: 'self-attention',
    name: 'Self-attention',
    viz: 'self-attention',
    fit: 'shows',
    patterns: [/\bself-?attention\b/i, /\bscaled dot-?product attention\b/i, /\bintra-?attention\b/i],
    relation:
      'The visualization computes self-attention step by step: queries, keys and values, the scaled scores, softmax, and the weighted sum. It uses one head with hand-set weights on a short sentence.',
  },
  {
    id: 'multi-head-attention',
    name: 'Multi-head attention',
    viz: 'self-attention',
    fit: 'shows',
    patterns: [/\bmulti-?head(ed)? (self-)?attention\b/i, /\battention heads?\b/i],
    relation: 'The visualization shows one head at a time: switch between three hand-set heads to see each look for a different relation. Multi-head attention runs several heads in parallel and joins their outputs.',
  },
  {
    id: 'causal-mask',
    name: 'Causal masking',
    viz: 'self-attention',
    fit: 'shows',
    patterns: [/\bcausal(ly)? mask(ed|ing|s)?\b/i, /\bmasked (multi-head |self-)?attention\b/i],
    relation: 'The visualization opens with the causal mask on: each token can attend only to itself and earlier tokens.',
    params: { causal: '1' },
  },
  {
    id: 'attention-mechanisms',
    name: 'Attention mechanisms',
    viz: 'self-attention',
    fit: 'background',
    patterns: [/\battention (mechanisms?|weights|scores|layers?|maps?)\b/i, /\bcross-?attention\b/i, /\bencoder-decoder attention\b/i],
    relation:
      'Every attention mechanism scores queries against keys and mixes values by the resulting weights. The visualization shows self-attention, where a sequence attends to itself; cross-attention takes its keys and values from another sequence.',
  },

  // --- transformer -------------------------------------------------------------------------
  {
    id: 'transformer',
    name: 'Transformer architecture',
    inline: 'the Transformer architecture',
    viz: 'transformer',
    fit: 'shows',
    patterns: [/\btransformers?\b/i],
    relation:
      'The visualization is a decoder-only Transformer (GPT-2’s arrangement), with the shape and parameter count of each part. Encoder-only models (BERT) drop the causal mask, and encoder-decoder models (the original Transformer, T5) add cross-attention between two stacks.',
  },
  {
    id: 'transformer-models',
    name: 'Transformer-based models',
    inline: 'Transformer-based models',
    viz: 'transformer',
    fit: 'shows',
    patterns: [/\bBERT\b/, /\bRoBERTa\b/, /\bGPT(-?[1-4](\.\d)?|-?Neo|-?J)?\b/, /\bT5\b/, /\bBART\b/, /\bL[Ll]a[Mm][Aa]\b/, /\bViT\b/, /\bXLNet\b/, /\bELECTRA\b/],
    relation:
      'These models are Transformers. GPT models are decoder-only, like the visualization; BERT-style models are encoder-only, and T5 and BART are encoder-decoders. Try the GPT-2 presets to see where the parameters are.',
  },
  {
    id: 'language-models',
    name: 'Large language models',
    viz: 'transformer',
    fit: 'background',
    patterns: [/\blarge language models?\b/i, /\bLLMs?\b/],
    relation: 'Most large language models are decoder-only Transformers like the one shown, far larger. Raise the width and depth to see how the parameter count grows.',
  },
  {
    id: 'tokenization',
    name: 'Tokenization',
    viz: 'transformer',
    fit: 'shows',
    patterns: [/\bbyte[- ]pair encoding\b/i, /\bBPE\b/, /\bword-?pieces?\b/i, /\bsentence-?piece\b/i, /\btokeni[sz](er|ers|ation)\b/i],
    relation: 'The visualization starts from token ids and a vocabulary lookup. It doesn’t run a tokenizer itself.',
    params: { part: 'tokens' },
  },
  {
    id: 'positional-encoding',
    name: 'Positional encoding',
    viz: 'transformer',
    fit: 'shows',
    patterns: [/\bpositional (encodings?|embeddings?)\b/i, /\bposition embeddings?\b/i],
    relation: 'The visualization draws the sinusoidal positional encodings as a heatmap, and compares them with learned positions.',
    params: { part: 'position' },
  },
  {
    id: 'layer-norm',
    name: 'Layer normalization',
    viz: 'transformer',
    fit: 'shows',
    patterns: [/\blayer[- ]?norm(ali[sz]ation)?\b/i],
    relation: 'The visualization normalizes an example vector, before and after, and counts the norms’ parameters.',
    params: { part: 'norm' },
  },
  {
    id: 'residual-connections',
    name: 'Residual connections',
    viz: 'transformer',
    fit: 'shows',
    patterns: [/\bresidual (connections?|streams?|blocks?|learning)\b/i, /\bskip connections?\b/i],
    relation: 'The visualization shows the residual stream through a Transformer’s blocks. The idea, adding a block’s input back to its output, is the same in ResNets.',
    params: { part: 'residual' },
  },

  // --- RAG ---------------------------------------------------------------------------------
  {
    id: 'rag',
    name: 'Retrieval-augmented generation',
    viz: 'rag-pipeline',
    fit: 'shows',
    patterns: [/\bretrieval[- ]augmented\b/i, /\bRAG\b/],
    relation:
      'The visualization runs a RAG pipeline on a short text: chunking, vectors, retrieval and the assembled prompt. It matches words with TF-IDF and generates nothing; real systems embed with a neural model and then call a language model.',
  },
  {
    id: 'dense-retrieval',
    name: 'Passage retrieval',
    viz: 'rag-pipeline',
    fit: 'shows',
    patterns: [/\bdense (passage )?retriev(al|ers?)\b/i, /\bDPR\b/, /\bretrievers?\b/i, /\b(passage|document) retrieval\b/i],
    relation:
      'The visualization ranks passages by cosine similarity, as dense retrievers do. Its vectors are TF-IDF word weights; a dense retriever’s come from a trained neural encoder that matches meaning, not only words.',
    params: { stage: 'retrieve' },
  },
  {
    id: 'sparse-retrieval',
    name: 'TF-IDF and BM25',
    viz: 'rag-pipeline',
    fit: 'shows',
    patterns: [/\bTF-?IDF\b/i, /\bBM25\b/i],
    relation: 'The visualization’s vectors are TF-IDF, and you can inspect every weight. BM25 refines the same idea, with term-frequency saturation and length normalization.',
    params: { stage: 'embed' },
  },
  {
    id: 'vector-search',
    name: 'Vector search',
    viz: 'rag-pipeline',
    fit: 'shows',
    patterns: [/\bvector (databases?|search|stores?|index(es)?)\b/i, /\bnearest[- ]neighbou?r search\b/i, /\bsemantic search\b/i, /\bFAISS\b/i, /\bmaximum inner product search\b/i, /\bMIPS\b/],
    relation: 'The visualization does an exact similarity search over a handful of vectors, with a top-k and a minimum score. Vector databases do the same at scale, usually approximately.',
    params: { stage: 'retrieve' },
  },
  {
    id: 'chunking',
    name: 'Chunking',
    viz: 'rag-pipeline',
    fit: 'shows',
    patterns: [/\bchunking\b/i, /\b(text|document) chunks?\b/i],
    relation: 'The visualization packs whole sentences into chunks of a size you choose, with overlap.',
    params: { stage: 'chunk' },
  },
]

/** "Self-attention" → "self-attention"; acronyms ("TF-IDF", "GELU") and set forms are kept. */
export function inlineName(concept: Concept): string {
  if (concept.inline) return concept.inline
  return /^[A-Z][a-z]/.test(concept.name) ? concept.name[0].toLowerCase() + concept.name.slice(1) : concept.name
}

/** The analysis aspects that describe how a paper works. Results, data, limitations and plans don't. */
export const SCANNED_ASPECTS = ['contributions', 'methodology', 'models_and_techniques'] as const

/** The slice of a stored analysis this needs: both features' analysis types satisfy it. */
export type AnalysisLike = {
  sections: { key: string; title: string; items: { text: string; label: string | null; status: 'stated' | 'inferred' | 'unsupported'; sources: number[] }[] }[]
  passages: { number: number; page_label: string }[]
}

export type Evidence = {
  aspectTitle: string
  text: string
  status: 'stated' | 'inferred'
  /** The text that matched, as written in the item. */
  matched: string
  /** The item names the thing only as something the paper compares against. */
  baseline: boolean
  pages: string[]
}

export type ConceptMatch = { concept: Concept; evidence: Evidence[] }

export type Recommendation = {
  viz: VizId
  /** shows: a method the paper uses is shown directly; background: only the ideas behind it. */
  fit: Fit
  concepts: ConceptMatch[]
  /** Query string for the link (the first matched concept's params), without "?". */
  query: string
  score: number
}

const BASELINE = /\b(compared? (against|with|to)|baselines?|outperform(s|ed)?|than (the )?(previous|prior|existing))\b/i

function findMatch(concept: Concept, text: string): string | null {
  for (const pattern of concept.patterns) {
    const m = text.match(pattern)
    if (m) return m[0]
  }
  return null
}

/**
 * Recommendations from an analysis, best first. Only stated and inferred items of the
 * scanned aspects count. A visualization is recommended only when some concept of it is
 * found, so there are none for a paper whose methods none of them shows.
 */
export function recommendVisualizations(analysis: AnalysisLike): Recommendation[] {
  const pagesOf = new Map(analysis.passages.map((p) => [p.number, p.page_label]))
  const items = analysis.sections
    .filter((s) => (SCANNED_ASPECTS as readonly string[]).includes(s.key))
    .flatMap((s) => s.items.filter((it) => it.status !== 'unsupported').map((it) => ({ ...it, aspectTitle: s.title })))

  const byViz = new Map<VizId, ConceptMatch[]>()
  for (const concept of CONCEPTS) {
    const evidence: Evidence[] = []
    for (const item of items) {
      const text = item.label && !item.text.includes(item.label) ? `${item.label}: ${item.text}` : item.text
      const matched = findMatch(concept, text)
      if (!matched) continue
      evidence.push({
        aspectTitle: item.aspectTitle,
        text,
        status: item.status as 'stated' | 'inferred',
        matched,
        baseline: BASELINE.test(text),
        pages: [...new Set(item.sources.map((n) => pagesOf.get(n)).filter((p): p is string => !!p))],
      })
    }
    if (evidence.length) byViz.set(concept.viz, [...(byViz.get(concept.viz) ?? []), { concept, evidence }])
  }

  const recommendations: Recommendation[] = []
  for (const [viz, concepts] of byViz) {
    // A concept counts in full when the paper uses it (not only as a baseline), and states it.
    const weight = (m: ConceptMatch) => {
      const used = m.evidence.filter((e) => !e.baseline)
      const best = used.length ? used : m.evidence
      return (m.concept.fit === 'shows' ? 2 : 1) * (best.some((e) => e.status === 'stated') ? 1 : 0.6) * (used.length ? 1 : 0.5)
    }
    const direct = concepts.some((m) => m.concept.fit === 'shows' && m.evidence.some((e) => !e.baseline))
    recommendations.push({
      viz,
      fit: direct ? 'shows' : 'background',
      concepts,
      // The most central concept found decides where the visualization opens (CONCEPTS order).
      query: new URLSearchParams(concepts[0].concept.params).toString(),
      score: concepts.reduce((s, m) => s + weight(m), 0),
    })
  }
  return recommendations.sort((a, b) => (a.fit === b.fit ? 0 : a.fit === 'shows' ? -1 : 1) || b.score - a.score || VIZ_IDS.indexOf(a.viz) - VIZ_IDS.indexOf(b.viz))
}

/** The named methods the analysis lists (labels), to say what was checked when nothing matched. */
export function namedMethods(analysis: AnalysisLike): string[] {
  const labels = analysis.sections
    .filter((s) => (SCANNED_ASPECTS as readonly string[]).includes(s.key))
    .flatMap((s) => s.items.filter((it) => it.status !== 'unsupported' && it.label).map((it) => it.label as string))
  return [...new Set(labels)]
}
