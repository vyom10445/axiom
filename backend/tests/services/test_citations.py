"""citations.attribute: an answer split into claims, each tied to the passages it cites,
with the mechanical evidence checks (numbers, quotations). No database."""

import pytest

from app.services.citations import attribute, page_label

# Real sentences from "Attention Is All You Need", as extracted.
ENCODER = (
    "3.1 Encoder and Decoder Stacks Encoder: The encoder is composed of a stack of N = 6 identical layers. "
    "Each layer has two sub-layers. The first is a multi-head self-attention mechanism, and the second is a "
    "simple, position- wise fully connected feed-forward network."
)
RESULTS = (
    "On the WMT 2014 English-to-German translation task, the big transformer model outperforms the best "
    "previously reported models by more than 2.0 BLEU, establishing a new state-of-the-art BLEU score of 28.4. "
    "Training took 3.5 days on 8 P100 GPUs. We used 4,500,000 sentence pairs."
)
PASSAGES = [ENCODER, RESULTS]


def claims(answer: str, passages=PASSAGES):
    return [c for b in attribute(answer, passages).blocks for c in b.claims]


def test_each_sentence_gets_only_its_own_citations() -> None:
    first, second = claims("The encoder has six identical layers [1]. It scores 28.4 BLEU on EN-DE [2].")
    assert (first.citations, first.status) == ([1], "cited")
    assert (second.citations, second.status) == ([2], "cited")
    assert first.text == "The encoder has six identical layers." and "[" not in second.text


def test_abbreviations_do_not_split_a_claim() -> None:
    (claim,) = claims("Vaswani et al. propose it, e.g. for translation [1][2].")
    assert claim.citations == [1, 2]


def test_a_claim_without_citation_is_uncited_and_a_lead_in_is_not_a_claim() -> None:
    lead, uncited = claims("The architecture is described as follows:\nIt uses dropout of 0.1 everywhere.")
    assert lead.status == "no_claim"
    assert uncited.status == "uncited" and uncited.citations == []


def test_a_statement_of_missing_evidence_is_insufficient_not_uncited() -> None:
    (claim,) = claims("The paper does not contain enough information about the training cost.")
    assert claim.status == "insufficient"
    (claim,) = claims("The learning-rate warmup for the decoder is not stated.")
    assert claim.status == "insufficient"


def test_numbers_are_checked_against_the_cited_passages_only() -> None:
    right, wrong_passage, absent = claims(
        "It reaches 28.4 BLEU [2]. Training took 3.5 days [1]. The score on EN-FR was 41.8 BLEU [2]."
    )
    assert right.unmatched_numbers == []
    assert wrong_passage.unmatched_numbers == ["3.5"]  # true, but not in the passage it cites
    assert absent.unmatched_numbers == ["41.8"]  # in neither: e.g. read from the wrong table row


@pytest.mark.parametrize(
    ("sentence", "unmatched"),
    [
        ("It uses 4.5 million pairs: 4500000 [2].", ["4.5"]),  # 4500000 matches "4,500,000"; "4.5 million" doesn't
        ("It improves by more than 2.0 BLEU, using **8** P100 GPUs [2].", []),
        ("It has 6 layers and two sub-layers [1].", []),  # small integers aren't checked: "six" vs "6"
        ("Training is 28% faster [2].", ["28"]),  # "28.4" doesn't contain the number 28
        ("A score of 284 [2].", ["284"]),
    ],
)
def test_number_matching_is_exact_about_values(sentence, unmatched) -> None:
    (claim,) = claims(sentence)
    assert claim.unmatched_numbers == unmatched


def test_quotations_must_be_verbatim_in_the_cited_passage() -> None:
    real, fabricated = claims(
        'The paper says the first sub-layer is "a multi-head self-attention mechanism" [1]. '
        'It calls it "the most efficient translation model ever built" [1].'
    )
    assert real.unmatched_quotes == []
    assert fabricated.unmatched_quotes == ["the most efficient translation model ever built"]
    # PDF hyphenation and curly quotes don't count as a mismatch
    (claim,) = claims("It is a \u201csimple, position-wise fully connected feed-forward network\u201d [1].")
    assert claim.unmatched_quotes == []


def test_citations_to_passages_that_were_not_supplied_are_not_valid() -> None:
    (claim,) = claims("A result from elsewhere [7].")
    assert claim.status == "uncited" and claim.citations == [] and claim.invalid_citations == [7]


def test_lists_headings_and_the_summary() -> None:
    answer = (
        "**Architecture**\n"
        "1. The encoder stacks 6 layers [1].\n"
        "2. Each has two sub-layers [1].\n"
        "  - one is self-attention [Passage 1].\n"
        "The paper does not state the GPU memory.\n"
        "It is very fast."
    )
    result = attribute(answer, PASSAGES)
    assert [(b.type, b.depth, b.number) for b in result.blocks] == [
        ("heading", 0, None), ("list_item", 0, 1), ("list_item", 0, 2), ("list_item", 1, None),
        ("paragraph", 0, None), ("paragraph", 0, None),
    ]  # fmt: skip
    assert result.blocks[0].claims[0].status == "no_claim"
    s = result.summary
    assert (s.claims, s.cited, s.uncited, s.insufficient, s.with_unmatched_evidence) == (4, 3, 1, 1, 0)


def test_page_label() -> None:
    assert page_label(4, 4) == "p. 4"
    assert page_label(4, 5) == "pp. 4–5"
