# Axiom — Product Overview

Axiom is an **AI-powered research and experimentation platform**. It covers the whole research lifecycle in one connected environment: finding literature, reading and understanding it, analysing a field, spotting open problems, visualizing ideas, running experiments, delegating multi-step work to AI agents, and organizing all of it in a workspace.

> **This vision is fixed.** All ten modules are part of the product. Development is phased, but capabilities are never dropped or redefined just to fit a timeline. If something is deferred, it is recorded as *deferred*, not removed.

> **Note:** The capability lists below are the **initial working definition** of each module, written in Session 1.1 from the module names and the product goal. They should be reviewed and refined with the product owner before each module is built.

---

## Product principles

1. **Grounded, not generated.** Every AI output (summaries, answers, gaps, agent results) must trace back to its sources: the paper, section, or data it came from.
2. **The researcher stays in control.** AI suggests, drafts, and automates; the user reviews, edits, and decides. Agent actions are transparent and interruptible.
3. **One connected system.** The modules share one library, one knowledge graph, and one workspace. Something learned in one module is available in all the others.
4. **Research-grade quality.** Correct citations, reproducible experiments, and clear provenance matter more than flashy output.
5. **A distinctive, premium, research-oriented interface.** Calm, dense with information where it needs to be, and consistent across all ten modules. No generic AI-SaaS look.

---

## The ten modules

### 1. Research Discovery
*Find the right literature.*
- Search across scholarly sources (candidate sources such as arXiv, Semantic Scholar, OpenAlex, and PubMed are still to be decided).
- Keyword search plus **semantic search**: find papers by meaning, not just matching words.
- Recommendations based on the user's library and current project.
- Follow topics, authors, and venues, with alerts for new work.
- Save results straight into the Research Library.

### 2. Research Library
*The user's organized collection of sources.*
- Import papers by PDF upload, DOI, arXiv ID, URL, or BibTeX.
- Automatic metadata extraction and duplicate detection.
- Collections, tags, reading status, and full-text search.
- Citation export (BibTeX and common styles).
- The single source of truth that every other module reads from.

### 3. Intelligent Reader
*Read and understand a paper deeply.*
- High-quality paper viewing with highlights and annotations.
- Explanations of terms, equations, and figures in context.
- Q&A about the paper, with answers cited to specific passages.
- Section-by-section summaries and previews of referenced works.
- Annotations flow into the Workspace and the Research Graph.

### 4. Research Intelligence
*Understand a body of literature, not just one paper.*
- Structured extraction across papers: problem, method, datasets, metrics, results, limitations.
- Comparison tables across selected papers.
- Cited synthesis, such as literature-review drafts and "state of the art" summaries.
- Tracking claims and evidence: which papers support or contradict a claim.

### 5. Research Graph
*See how research connects.*
- A knowledge graph of papers, authors, concepts, methods, datasets, and their relationships (citation, similarity, "uses", "extends", "contradicts").
- Interactive exploration: expand, filter, and find paths between ideas.
- Similarity links based on semantic embeddings.
- Graph context feeds Discovery, Gap Intelligence, and Agents.

*Built so far (Session 4.6):* the graph of the Library or of one workspace, drawn from what Axiom already records:
- papers, and their authors;
- the models, techniques, datasets and metrics their analyses name;
- OpenAlex's topics and concepts (one free lookup per paper, when you ask);
- the papers they cite, from OpenAlex's citation index or the PDFs' own reference lists.

Every link shows where it came from: the analysis sentence, the reference-list entry, or OpenAlex's score. Papers are never linked because they look alike. Zoom and pan, filter by kind, show only what links two or more papers, focus on one node's neighbourhood, and open any paper in the Reader, the Library or its analysis.

*Deferred:* similarity links from embeddings, "extends" and "contradicts" links, paths between ideas, cited works outside the Library, author identity beyond names, and graph context for Discovery, Gap Intelligence and Agents.

### 6. Research Gap Intelligence
*Find what hasn't been done yet.*
- Collect stated limitations and future-work sections across the literature.
- Detect under-explored combinations (for example, a method never applied to a dataset or domain), contradictions, and gaps in trends.
- Produce candidate research questions, each backed by supporting evidence and citations.
- Send a promising gap to the Experiment Lab or the Workspace.

*Built so far (Session 4.2):* possible gaps across 2–10 analyzed papers, chosen by hand or from a workspace: repeated limitations, underexplored directions, methodological weaknesses, conflicting findings and research opportunities. Each cites its passages and says how it is known (stated by the papers, a pattern across them, or a hypothesis), and each paper's own stated limitations and future work are shown alongside. A gap describes the selected papers only, never the literature, and links to Discovery to check further. *Deferred:* under-explored combination matrices, gaps in trends, corpora beyond 10 papers, and sending a gap to the Experiment Lab or the Workspace.

### 7. Visual Lab
*Think and communicate visually.*
- Charts from extracted results (for example, benchmark comparisons across papers).
- Concept maps and method/architecture diagrams.
- Trend visualizations over time, by topic, venue, or method.
- Export publication-ready figures.
- Interactive explorations of core AI/ML ideas, computed live from their equations.

*Built so far (Sessions 4.3–4.4):* a framework for interactive visualizations (parameters in the link, sliders with exact inputs, reset, playback of precomputed steps, typeset equations, charts with a table view, both themes, responsive), and five explorations computed in the browser:
- **gradient descent** on three loss surfaces, with the learning-rate stability bound;
- **a neural network's forward pass**, with editable weights;
- **self-attention** (Q, K, V, scaling, the causal mask);
- **the Transformer's architecture**, with exact parameter counts and shapes;
- **a RAG pipeline**, from chunking and TF-IDF retrieval to prompt assembly.

Papers link to them (Session 4.5): a paper's analysis and its Reader panel suggest the visualizations that explain its methods, each with the reason it was suggested, and say so when none applies.

*Deferred:* charts from extracted results, concept and architecture diagrams of papers, trends over time, and figure export.

### 8. Experiment Lab
*Turn ideas into evidence.*
- Write down hypotheses and design experiments (variables, baselines, metrics).
- Run code and notebooks in a sandboxed environment.
- Track parameters, runs, and results; compare runs.
- Reproduce results from papers and link experiments back to their sources and gaps.

*Built so far (Session 4.7):* experiment records:
- the design: a hypothesis, the model or method, the dataset, the metrics it's judged by (and which direction is better), and the paper or workspace it belongs to;
- runs, each with its configuration (typed values, typed in or pasted from a config file or command line), the status and times you report, results (a final value per metric and curves pasted from a log), and notes;
- the comparison of runs: the parameters that differ, each metric's final values with the best recorded, and curves side by side.

History is kept: a finished run's configuration and outcome stay as recorded, and trying something else means copying it into a new run, which remembers where it came from. A reported run's status and results are always the user's; nothing is filled in.

*Built so far (Session 4.8):* controlled execution of three predefined templates (gradient descent on a test function, logistic regression, a small neural network on two moons). You choose the parameters, within bounds; Axiom queues the run, a separate worker runs it in a limited process (memory, CPU and time limits, no access to Axiom's settings or keys), and records its status, log, environment and results, so it can be compared with any other run. Runs that fail or time out say why, and are never shown with results they didn't finish. *Deferred:* running your own code and notebooks (needs a properly isolated environment, which isn't available here), reproducing a paper's experiment, artifacts.

*Deferred:* sandboxed code and notebook runs, importing results from tracking tools, repeated runs with mean and spread, links to research gaps, and reproducing a paper's reported numbers.

### 9. AI Research Agents
*Delegate multi-step research work.*
- Agents that carry out multi-step tasks across modules, for example: a literature survey, a paper reproduction, a gap analysis, or an experiment sweep.
- Human-in-the-loop by design: visible plans, step-by-step progress, approval points, and the ability to stop them.
- Every agent output is cited and saved to the Workspace.

*Built (Session 4.9):* one coordinated **research workflow**, started from a workspace over 2 to 5 of its papers. It analyzes each paper (reusing current analyses), compares their findings and methods, finds recurring limitations and gaps, and writes a synthesis (overview, methods, findings, limitations, open questions). Each step is an existing Axiom capability, and its progress is shown as it runs. A failed step says why, and the run resumes there without repeating finished steps. Every sentence of the synthesis cites the checked statements it rests on, and those cite the papers' passages, which open in the Reader. Sentences that cite nothing valid, or name a paper their evidence doesn't cover, are set aside, never shown as findings.

*Deferred:* other workflows (a literature survey from Discovery, a paper reproduction, an experiment sweep from the Experiment Lab), approval points in the middle of a run, stopping a running workflow, and saving a synthesis into the Workspace as a note.

### 10. Research Workspace
*The home where everything comes together.*
- Projects that group sources, notes, graphs, gaps, experiments, and agent runs.
- Notes and long-form writing with inline citations from the Library.
- Tasks, version history, and (later) collaboration.
- The navigation hub that ties the other nine modules into one product.

---

## How the modules connect

```
 Discovery ──▶ Library ◀──────────────┐
                 │                     │
                 ▼                     │
              Reader ──▶ Intelligence ─┤
                 │            │        │
                 ▼            ▼        │
           Research Graph ◀───┘        │
                 │                     │
                 ▼                     │
          Gap Intelligence ──▶ Experiment Lab
                 │                     │
                 ▼                     ▼
             Visual Lab          AI Research Agents (act across all modules)
                 │                     │
                 └──────▶ Research Workspace ◀──┘
```

The **Library** is the shared data foundation; the **Workspace** is the shared user-facing home; the **Agents** can act on any module on the user's behalf.

---

## Development approach

Axiom is built in phases. **Phase 1 — Foundation and Product Interface** sets up the repository, environment, and core architecture, and establishes the design system and application shell that all ten modules will use. Later phases build the modules. Progress is recorded in [`SESSION_LOG.md`](SESSION_LOG.md).
