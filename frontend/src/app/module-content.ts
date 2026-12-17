import {
  BookOpen,
  ChartScatter,
  FlaskConical,
  FolderPlus,
  Network,
  Puzzle,
  Search,
  Sparkles,
  Table2,
  Upload,
  type LucideIcon,
} from 'lucide-react'

/**
 * What each module page says before the module is built: its primary action,
 * its empty state, and what the module will let you do (taken from
 * docs/PRODUCT_OVERVIEW.md, so the copy stays truthful). Keyed by module id.
 */
export type ModuleContent = {
  action: { label: string; icon: LucideIcon }
  empty: { title: string; body: string }
  capabilities: string[]
}

export const MODULE_CONTENT: Record<string, ModuleContent> = {
  discovery: {
    action: { label: 'Search papers', icon: Search },
    empty: {
      title: 'Start with a question or a topic',
      body: 'Search by keyword or by meaning, then save what you find straight into your library.',
    },
    capabilities: [
      'Keyword and semantic search across scholarly sources',
      'Recommendations based on your library and current project',
      'Follow topics, authors and venues',
    ],
  },
  library: {
    action: { label: 'Upload a paper', icon: Upload },
    empty: {
      title: 'Your library is empty',
      body: 'Add papers by PDF, DOI, arXiv ID, URL or BibTeX. Every other module reads from here.',
    },
    capabilities: [
      'Automatic metadata extraction and duplicate detection',
      'Collections, tags, reading status and full-text search',
      'Citation export in BibTeX and common styles',
    ],
  },
  reader: {
    action: { label: 'Open a paper', icon: BookOpen },
    empty: {
      title: 'No paper open',
      body: 'Open a paper from your library to read it with highlights, explanations and answers cited to the passage.',
    },
    capabilities: [
      'Explanations of terms, equations and figures in context',
      'Questions answered with citations to specific passages',
      'Section summaries and previews of referenced works',
    ],
  },
  intelligence: {
    action: { label: 'Compare papers', icon: Table2 },
    empty: {
      title: 'Nothing to compare yet',
      body: 'Select papers from your library to extract their problems, methods, datasets and results side by side.',
    },
    capabilities: [
      'Structured extraction across many papers',
      'Comparison tables and cited literature-review drafts',
      'Track which papers support or contradict a claim',
    ],
  },
  graph: {
    action: { label: 'Explore the graph', icon: Network },
    empty: {
      title: 'The graph grows with your library',
      body: 'Papers, authors, concepts, methods and datasets become connected nodes as you add sources.',
    },
    capabilities: [
      'Citation, similarity, "uses", "extends" and "contradicts" links',
      'Expand, filter and find paths between ideas',
      'Graph context feeds Discovery, Gap Intelligence and Agents',
    ],
  },
  gaps: {
    action: { label: 'Find gaps', icon: Puzzle },
    empty: {
      title: 'No gaps identified yet',
      body: 'Gap analysis reads limitations and future-work sections across a collection to find what hasn’t been tried.',
    },
    capabilities: [
      'Under-explored combinations, contradictions and trend gaps',
      'Candidate research questions, each backed by citations',
      'Send a promising gap to the Experiment Lab or a workspace',
    ],
  },
  'visual-lab': {
    action: { label: 'New figure', icon: ChartScatter },
    empty: {
      title: 'No figures yet',
      body: 'Chart extracted results, draw concept maps and method diagrams, and export them for publication.',
    },
    capabilities: [
      'Benchmark charts from results extracted across papers',
      'Concept maps and architecture diagrams',
      'Trends over time by topic, venue or method',
    ],
  },
  'experiment-lab': {
    action: { label: 'New experiment', icon: FlaskConical },
    empty: {
      title: 'No experiments yet',
      body: 'Write down a hypothesis, define variables, baselines and metrics, then run it in a sandbox.',
    },
    capabilities: [
      'Sandboxed code and notebook runs',
      'Track parameters, runs and results; compare runs',
      'Link experiments back to their sources and gaps',
    ],
  },
  agents: {
    action: { label: 'New agent task', icon: Sparkles },
    empty: {
      title: 'No agents running',
      body: 'Describe a multi-step task. You see the plan, approve each step, and can stop it at any time.',
    },
    capabilities: [
      'Literature surveys, paper reproductions, gap analyses and sweeps',
      'Visible plans, step-by-step progress and approval points',
      'Every output cited and saved to your workspace',
    ],
  },
  workspace: {
    action: { label: 'Create workspace', icon: FolderPlus },
    empty: {
      title: 'No workspaces yet',
      body: 'A workspace gathers the sources, notes, experiments and agent runs for one research question.',
    },
    capabilities: [
      'Notes and long-form writing with inline citations',
      'Tasks and version history',
      'One place that ties the other nine modules together',
    ],
  },
}
