"""The Research Graph builder (services/research_graph.build_graph): pure, no database.

The loading half (get_graph) is tested through the API (tests/api/test_research_graph_api.py).
"""

import uuid

from app.services.research_graph import (
    PaperSource,
    ReferenceChunk,
    author_key,
    build_graph,
    entity_key,
    find_reference,
    fold,
    paper_node_id,
)

A, B, C = (uuid.UUID(int=n) for n in (1, 2, 3))


def item(text, label=None, status="stated", sources=(1,)):
    return {"text": text, "label": label, "status": status, "sources": list(sources)}


def section(key, *items, title=None):
    return {"key": key, "title": title or key.replace("_", " ").capitalize(), "items": list(items)}


def found(work_id, *, topics=(), keywords=(), references=()):
    return {
        "status": "found", "work_id": work_id, "matched_by": "doi", "title": "t",
        "topics": [{"id": i, "name": n, "score": s, "subfield": "AI", "field": "CS"} for i, n, s in topics],
        "keywords": [{"id": i, "name": n, "score": s} for i, n, s in keywords],
        "referenced_works": list(references),
    }  # fmt: skip


def edges_of(graph, kind=None):
    return {(e.kind, e.source, e.target) for e in graph.edges if kind is None or e.kind == kind}


def node(graph, node_id):
    return next(n for n in graph.nodes if n.id == node_id)


def test_authors_meet_by_name_and_say_where_the_name_came_from() -> None:
    graph = build_graph([
        PaperSource(A, "First", authors=["Łukasz Kaiser", "Noam Shazeer"], metadata_sources={"authors": "arxiv"}),
        PaperSource(B, "Second", authors=["Lukasz  Kaiser", "N. Shazeer"]),
    ])  # fmt: skip
    kaiser = node(graph, "author:lukasz kaiser")
    assert kaiser.papers == 2 and kaiser.names == ["Łukasz Kaiser", "Lukasz Kaiser"]
    assert node(graph, "author:noam shazeer").papers == 1  # "N. Shazeer" isn't expanded: another node
    wrote = next(e for e in graph.edges if e.source == "author:lukasz kaiser" and e.target == paper_node_id(A))
    assert wrote.evidence == [{"source": "metadata", "name": "Łukasz Kaiser", "position": 1, "origin": "arxiv"}]


def test_analysis_labels_become_methods_datasets_and_metrics_with_their_evidence() -> None:
    analysis = [
        section("contributions", item("We introduce the Foo-1K dataset.", "Foo-1K")),
        section("methodology", item("The model is a Transformer.", "Transformer", sources=(1, 2))),
        section("models_and_techniques",
                item("ByteNet is a model compared against the Transformer.", "ByteNet"),
                item("An LSTM is used as an encoder.", "LSTM", status="inferred"),
                item("Made up.", "Ghost", status="unsupported")),
        section("datasets", item("Foo-1K has 1,000 images.", "Foo-1K"), item("WMT 2014 English–German.", "WMT 2014 English-German")),
        section("evaluation_metrics", item("BLEU measures translation.", "BLEU")),
        section("key_findings", item("It wins.", "Transformer")),  # results aren't "uses"
    ]  # fmt: skip
    graph = build_graph([PaperSource(A, "Paper", analysis=analysis, passage_pages={1: "p. 2", 2: "pp. 3–4"})])
    paper = paper_node_id(A)
    assert edges_of(graph) == {
        ("uses", paper, "method:transformer"),
        ("compares", paper, "method:bytenet"),  # only ever named as a baseline
        ("uses", paper, "method:lstm"),
        ("dataset", paper, "dataset:foo-1k"),  # a contributed dataset is still the dataset node
        ("dataset", paper, "dataset:wmt 2014 english-german"),
        ("metric", paper, "metric:bleu"),
    }
    assert not any(n.label == "Ghost" for n in graph.nodes)  # unsupported items never make edges
    transformer = next(e for e in graph.edges if e.target == "method:transformer")
    assert transformer.evidence == [{
        "source": "analysis", "aspect": "methodology", "aspect_title": "Methodology", "label": "Transformer",
        "text": "The model is a Transformer.", "status": "stated", "pages": ["p. 2", "pp. 3–4"], "baseline": False,
    }]  # fmt: skip
    lstm = next(e for e in graph.edges if e.target == "method:lstm")
    assert lstm.evidence[0]["status"] == "inferred"
    foo = next(e for e in graph.edges if e.target == "dataset:foo-1k")
    assert [ev["aspect"] for ev in foo.evidence] == ["contributions", "datasets"]


def test_a_method_used_somewhere_is_uses_even_if_also_a_baseline() -> None:
    analysis = [section("models_and_techniques", item("We fine-tune BERT.", "BERT"), item("BERT is a baseline.", "BERT"))]
    graph = build_graph([PaperSource(A, "P", analysis=analysis)])
    assert edges_of(graph) == {("uses", paper_node_id(A), "method:bert")}


def test_the_same_name_in_two_analyses_is_one_node() -> None:
    graph = build_graph([
        PaperSource(A, "A", analysis=[section("methodology", item("Uses a Transformer.", "Transformer"))]),
        PaperSource(B, "B", analysis=[section("models_and_techniques", item("A transformer encoder.", "transformer "))]),
    ])  # fmt: skip
    assert node(graph, "method:transformer").papers == 2
    assert node(graph, "method:transformer").names == ["Transformer", "transformer"]


def test_openalex_topics_and_keywords() -> None:
    record = found(
        "W1",
        topics=[("T1", "Natural Language Processing Techniques", 0.78), ("T2", "Topic Modeling", 0.19), ("T3", "Machine Translation", 0.6)],
        keywords=[("attention-mechanism", "attention mechanism", 0.89)],
    )  # fmt: skip
    graph = build_graph([PaperSource(A, "P", openalex=record), PaperSource(B, "Q", openalex={"status": "not_found"})])
    paper = paper_node_id(A)
    # The primary topic always; the others only at TOPIC_MIN_SCORE or above.
    assert edges_of(graph) == {("topic", paper, "topic:T1"), ("topic", paper, "topic:T3"), ("concept", paper, "concept:attention-mechanism")}
    primary = next(e for e in graph.edges if e.target == "topic:T1")
    assert primary.evidence == [{"source": "openalex", "score": 0.78, "primary": True}]
    assert node(graph, "topic:T1").topic == {"subfield": "AI", "field": "CS"}


def test_papers_on_one_topic_meet_at_the_topic_not_at_each_other() -> None:
    papers = [PaperSource(uuid.UUID(int=n), f"P{n}", openalex=found(f"W{n}", topics=[("T1", "NLP", 0.9)])) for n in range(1, 6)]
    graph = build_graph(papers)
    assert len(graph.edges) == 5  # n edges, not n(n-1)/2
    assert node(graph, "topic:T1").papers == 5


def test_openalex_citations_only_between_papers_of_the_graph() -> None:
    graph = build_graph([
        PaperSource(A, "Citing", openalex=found("W1", references=["W2", "W999", "W1"])),
        PaperSource(B, "Cited", openalex=found("W2")),
    ])  # fmt: skip
    assert edges_of(graph, "cites") == {("cites", paper_node_id(A), paper_node_id(B))}
    assert graph.edges[0].evidence == [{"source": "openalex", "work_id": "W2"}]
    assert node(graph, paper_node_id(B)).papers == 1


def test_no_records_no_edges() -> None:
    graph = build_graph([PaperSource(A, "Attention Is All You Need"), PaperSource(B, "Layer Normalization")])
    assert graph.edges == []
    assert node(graph, paper_node_id(A)).paper["openalex"] == {"status": "no_identifier"}


def test_paper_detail_says_what_is_and_isnt_linked() -> None:
    graph = build_graph([PaperSource(A, "P", arxiv_id="1706.03762", has_text=True, references=[ReferenceChunk("x", 9, 9)])])
    detail = node(graph, paper_node_id(A)).paper
    assert detail["openalex"] == {"status": "not_linked"} and detail["reference_list"] is True
    assert detail["analyzed"] is False and detail["has_text"] is True


# --- reference lists ------------------------------------------------------------------------

ATTENTION = PaperSource(B, "Attention Is All You Need", arxiv_id="1706.03762")
REFS = [
    ReferenceChunk(
        "[49] Ashish Vaswani, Noam Shazeer, and Illia Polosukhin. Attention is all you need. "
        "In Advances in Neural Information Processing Systems, pages 6000–6010, 2017.",
        13, 13,
    ),
]


def test_a_reference_list_cites_by_arxiv_id_first() -> None:
    chunks = [ReferenceChunk("[1] Some title. arXiv preprint arXiv:1706.03762v5, 2017.", 12, 13)]
    evidence = find_reference(chunks, ATTENTION)
    assert evidence["matched"] == "arxiv_id" and evidence["match"] == "1706.03762v5" and evidence["pages"] == ["pp. 12–13"]
    assert find_reference([ReferenceChunk("arXiv:1706.037621 and 21706.03762", 1, 1)], ATTENTION) is None  # not that id


def test_a_reference_list_cites_by_doi() -> None:
    cited = PaperSource(C, "Deep learning", doi="10.1038/nature14539")
    chunks = [ReferenceChunk("LeCun, Y. Deep learning. Nature 521, 436–444. doi:10.1038/NATURE14539.", 4, 4)]
    assert find_reference(chunks, cited)["matched"] == "doi"
    assert find_reference([ReferenceChunk("doi:10.1038/nature145390", 4, 4)], cited) is None


def test_a_reference_list_cites_by_whole_title() -> None:
    cited = PaperSource(B, "Attention Is All You Need")
    evidence = find_reference(REFS, cited)
    assert evidence["matched"] == "title" and evidence["match"] == "Attention is all you need"
    assert evidence["excerpt"].startswith("[49] Ashish Vaswani") and evidence["pages"] == ["p. 13"]


def test_a_title_inside_a_longer_title_isnt_a_citation() -> None:
    cited = PaperSource(B, "Attention Is All You Need")
    chunks = [ReferenceChunk("C. Subakan et al. Attention is all you need in speech separation. In ICASSP, 2021.", 3, 3)]
    assert find_reference(chunks, cited) is None


def test_short_titles_are_matched_by_id_only() -> None:
    cited = PaperSource(C, "Layer Normalization")
    chunks = [ReferenceChunk("Jimmy Lei Ba, Jamie Ryan Kiros, and Geoffrey E Hinton. Layer normalization. 2016.", 11, 11)]
    assert find_reference(chunks, cited) is None
    cited_with_id = PaperSource(C, "Layer Normalization", arxiv_id="1607.06450")
    chunks = [ReferenceChunk("Ba et al. Layer normalization. arXiv preprint arXiv:1607.06450, 2016.", 11, 11)]
    assert find_reference(chunks, cited_with_id)["matched"] == "arxiv_id"


def test_a_title_broken_across_lines_still_matches() -> None:
    cited = PaperSource(C, "Neural machine translation by jointly learning to align and translate")
    chunks = [ReferenceChunk("Dzmitry Bahdanau. Neural machine translation by jointly learning to align and trans- late. CoRR, 2014.", 10, 10)]
    evidence = find_reference(chunks, cited)
    assert evidence["matched"] == "title" and evidence["match"].endswith("trans- late")


def test_citations_from_pdfs_never_to_itself() -> None:
    citing = PaperSource(A, "BERT", references=REFS)
    graph = build_graph([citing, ATTENTION, PaperSource(C, "Attention Is All You Need", arxiv_id="1706.03762")])
    # C is the same arXiv paper as B: both are cited, and neither cites the other.
    assert edges_of(graph, "cites") == {("cites", paper_node_id(A), paper_node_id(B)), ("cites", paper_node_id(A), paper_node_id(C))}


def test_both_sources_on_one_edge() -> None:
    graph = build_graph([
        PaperSource(A, "BERT", references=REFS, openalex=found("W1", references=["W2"])),
        PaperSource(B, "Attention Is All You Need", arxiv_id="1706.03762", openalex=found("W2")),
    ])  # fmt: skip
    cites = [e for e in graph.edges if e.kind == "cites"]
    assert len(cites) == 1 and [ev["source"] for ev in cites[0].evidence] == ["openalex", "pdf"]


def test_keys_and_folding() -> None:
    assert author_key("Aidan N. Gomez") == "aidan n gomez"
    assert author_key("José  García-López") == "jose garcia-lopez"
    assert entity_key(" GNMT + RL. ") == "gnmt + rl"
    assert entity_key("WMT 2014 English–German") == "wmt 2014 english-german"
    folded, where = fold("Self- attention, “Ünïcode”!")
    assert folded == "selfattention unicode"  # a line-end hyphen before a lowercase word is joined
    assert len(where) == len(folded)
    assert fold("Self-Attention")[0] == fold("self- attention")[0] == "selfattention"
    assert fold("pages 1 - 2")[0] == "pages 1 2"  # a hyphen between words separates them


def test_a_hyphenated_title_matches_its_line_broken_copy() -> None:
    cited = PaperSource(C, "Self-Attention with Relative Position Representations")
    chunks = [ReferenceChunk("Peter Shaw et al. Self- attention with relative position representations. NAACL, 2018.", 9, 9)]
    assert find_reference(chunks, cited)["matched"] == "title"
