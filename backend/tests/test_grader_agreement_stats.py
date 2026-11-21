from decimal import Decimal as D

from services.grader_agreement_stats import agreement

G1, G2, G3 = "g1", "g2", "g3"


def scored(criterion, *points, graders=(G1, G2), start=1):
    return [(f"s{start + i}", criterion, *graders, D(a), D(b)) for i, (a, b) in enumerate(points)]


def only_pair(pairs, max_points):
    [result] = agreement(pairs, max_points)
    assert result["graders"] == [G1, G2]
    return result


def test_perfect_agreement():
    overall = only_pair(scored("c1", ("1", "1"), ("2", "2"), ("3", "3")), {"c1": D(3)})["overall"]
    assert overall["weighted_kappa"] == "1"
    assert overall["exact_agreement"] == "1"
    assert overall["mean_gap"] == "0"
    assert overall["items"] == 3 and overall["submissions"] == 3


def test_opposite_scores_are_negative():
    overall = only_pair(scored("c1", ("0", "2"), ("2", "0")), {"c1": D(2)})["overall"]
    assert overall["weighted_kappa"] == "-1"
    assert overall["max_gap"] == "2"
    assert overall["exact_agreement"] == "0"


def test_fractional_points_at_chance():
    overall = only_pair(scored("c1", ("1.5", "2"), ("2", "2")), {"c1": D(2)})["overall"]
    assert overall["weighted_kappa"] == "0"
    assert overall["mean_gap"] == "0.25"
    assert overall["exact_agreement"] == "0.5"


def test_no_spread_gives_null_kappa():
    overall = only_pair(scored("c1", ("2", "2"), ("2", "2")), {"c1": D(2)})["overall"]
    assert overall["weighted_kappa"] is None
    assert overall["exact_agreement"] == "1"


def test_one_item_gives_null_kappa():
    overall = only_pair(scored("c1", ("1", "2")), {"c1": D(2)})["overall"]
    assert overall["weighted_kappa"] is None
    assert overall["mean_gap"] == "1"


def test_pooled_kappa_weights_by_items():
    pairs = scored("c1", ("0", "0"), ("2", "2")) + scored("c2", ("0", "4"), ("4", "0"))
    result = only_pair(pairs, {"c1": D(2), "c2": D(4)})
    assert result["overall"]["weighted_kappa"] == "0"
    assert result["overall"]["items"] == 4 and result["overall"]["submissions"] == 2
    assert [(c["criterion_id"], c["weighted_kappa"]) for c in result["criteria"]] == [("c1", "1"), ("c2", "-1")]


def test_total_gap_only_on_fully_scored_submissions():
    # s1: totals 3 vs 2; s2 has only c1, so it has no total.
    pairs = scored("c1", ("1", "1"), ("2", "0")) + scored("c2", ("2", "1"))
    overall = only_pair(pairs, {"c1": D(2), "c2": D(2)})["overall"]
    assert overall["mean_total_gap"] == "1"
    assert overall["submissions"] == 2
    lone = only_pair(scored("c1", ("1", "1")), {"c1": D(2), "c2": D(2)})["overall"]
    assert lone["mean_total_gap"] is None


def test_criterion_only_one_pair_scored_is_left_out():
    result = only_pair(scored("c1", ("1", "1")), {"c1": D(2), "c2": D(2)})
    assert [c["criterion_id"] for c in result["criteria"]] == ["c1"]


def test_three_graders_make_three_pairs():
    pairs = (scored("c1", ("1", "1"), graders=(G1, G2)) + scored("c1", ("1", "2"), graders=(G1, G3))
             + scored("c1", ("1", "2"), graders=(G2, G3)))
    assert [p["graders"] for p in agreement(pairs, {"c1": D(2)})] == [[G1, G2], [G1, G3], [G2, G3]]


def test_no_pairs():
    assert agreement([], {"c1": D(2)}) == []


def test_overall_kappa_needs_a_criterion_with_two_items():
    one_submission = scored("c1", ("8", "6")) + scored("c2", ("4", "5")) + scored("c3", ("1", "3"))
    result = only_pair(one_submission, {"c1": D(10), "c2": D(5), "c3": D(5)})
    assert [c["weighted_kappa"] for c in result["criteria"]] == [None, None, None]
    assert result["overall"]["weighted_kappa"] is None


def test_single_item_criteria_are_left_out_of_the_pooled_kappa():
    pairs = scored("c1", ("0", "2"), ("2", "0")) + scored("c2", ("1", "2"))
    assert only_pair(pairs, {"c1": D(2), "c2": D(2)})["overall"]["weighted_kappa"] == "-1"
