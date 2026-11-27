"""Tests for agreement.py (synthetic data only). Run: python3 -m unittest discover -s eval/ai_grading"""

import io
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

import agreement as ag

HEADER = ("exam_id,exam_title,submission_id,criterion_id,criterion_position,criterion_name,max_points,"
          "ai_status,ai_points,ai_model,ai_prompt_version,ai_first_at,grader,is_second_grader,hand_points,decision,hand_updated_at")
AI_AT = "2026-11-20T10:00:00.000000Z"
BEFORE = "2026-11-20T09:00:00.000000Z"
AFTER = "2026-11-20T11:00:00.000000Z"


def line(submission, criterion, ai_points, grader="grader_1", hand=None, decision="overridden", *,
         exam="3", status="supported", saved=AFTER, second="false"):
    position, name, max_points = {"7": (1, "Content", "10.00"), "8": (2, "Delivery", "5.00"),
                                  "9": (1, "Recall", "4.00")}[criterion]
    has_ai = status is not None
    cells = [exam, "Synthetic oral exam", submission, criterion, str(position), name, max_points,
             status or "", ai_points or "", "gpt-oss-120b" if has_ai else "", "13.1-v2" if has_ai else "",
             AI_AT if has_ai else "", grader or "", second, hand or "", decision if hand else "", saved if hand else ""]
    return ",".join(cells)


def rows(*lines):
    return ag.load(io.StringIO("\n".join((HEADER, *lines)) + "\n"))


# The worked example of docs/api/grader-agreement-contract.md (task 20.3), with the AI as the first grader.
CONTRACT = rows(
    line("21", "7", "8.00", hand="6.00"),
    line("21", "8", "4.50", hand="4.50"),
    line("22", "7", "10.00", hand="10.00"),
)


class ContractExample(unittest.TestCase):
    def test_matches_the_grader_agreement_numbers(self):
        result = ag.summarize(CONTRACT, lambda row: True)
        [grader] = result["graders"]
        self.assertEqual(grader["grader"], "grader_1")
        self.assertEqual((grader["items"], grader["submissions"]), (3, 2))
        self.assertEqual(grader["mean_gap"], "0.6667")
        self.assertEqual(grader["max_gap"], "2")
        self.assertEqual(grader["exact_agreement"], "0.6667")
        self.assertEqual(grader["weighted_kappa"], "0.6667")
        self.assertEqual(grader["mean_total_gap"], "2")
        self.assertEqual(grader["bias"], "0.6667")  # the AI scored 2 points higher once

    def test_per_criterion_numbers(self):
        content, delivery = ag.summarize(CONTRACT, lambda row: True)["criteria"]
        self.assertEqual((content["criterion_id"], content["items"], content["weighted_kappa"]), ("7", 2, "0.6667"))
        self.assertEqual((content["exact_agreement"], content["mean_gap"]), ("0.5", "1"))
        self.assertEqual((delivery["items"], delivery["weighted_kappa"], delivery["bias"]), (1, None, "0"))


class WhichScoresCount(unittest.TestCase):
    def test_accept_is_left_out_of_the_excluding_group(self):
        data = rows(line("21", "7", "8.00", hand="8.00", decision="accepted"), line("22", "7", "6.00", hand="9.00"))
        _, excluding, _ = (ag.summarize(data, keep) for _, _, keep in ag.GROUPS)
        self.assertEqual(ag.summarize(data, lambda row: True)["overall"]["items"], 2)
        self.assertEqual(excluding["overall"]["items"], 1)
        self.assertEqual(excluding["overall"]["bias"], "-3")

    def test_blind_means_saved_before_the_first_suggestion(self):
        data = rows(line("21", "7", "8.00", hand="7.00", saved=BEFORE), line("22", "7", "8.00", hand="7.00", saved=AFTER))
        blind = ag.summarize(data, ag.GROUPS[2][2])
        self.assertEqual(blind["overall"]["items"], 1)
        self.assertEqual(blind["overall"]["submissions"], 1)

    def test_only_supported_ai_scores_with_a_hand_score_are_compared(self):
        data = rows(
            line("21", "7", None, hand="5.00", status="unsupported"),
            line("22", "7", None, hand="5.00", status="failed"),
            line("23", "7", None, hand="5.00", status=None),
            line("24", "7", "6.00", grader=None),
            line("25", "7", "6.00", hand="6.00"),
        )
        self.assertEqual(ag.summarize(data, lambda row: True)["overall"]["items"], 1)
        [exam] = ag.coverage(data)
        self.assertEqual((exam["supported"], exam["unsupported"], exam["failed"], exam["no_ai"]), (2, 1, 1, 1))
        self.assertEqual((exam["submissions"], exam["hand_scores"]), (5, 4))

    def test_two_graders_of_one_submission_are_two_pooled_items(self):
        data = rows(line("21", "7", "8.00", hand="8.00"), line("21", "7", "8.00", grader="grader_2", hand="6.00", second="true"))
        result = ag.summarize(data, lambda row: True)
        self.assertEqual([g["grader"] for g in result["graders"]], ["grader_1", "grader_2"])
        self.assertEqual((result["overall"]["items"], result["overall"]["submissions"]), (2, 1))
        self.assertTrue(data[1].second_grader)

    def test_exams_are_reported_separately_and_pooled(self):
        data = rows(line("21", "7", "8.00", hand="8.00"), line("31", "9", "1.00", hand="3.00", exam="12"))
        result = ag.summarize(data, lambda row: True)
        self.assertEqual([(g["exam_id"], g["mean_total_gap"]) for g in result["graders"]], [("3", "0"), ("12", "2")])
        self.assertEqual(result["overall"]["items"], 2)
        self.assertNotIn("mean_total_gap", result["overall"])


class HandGradingSheet(unittest.TestCase):
    EXPORT = rows(
        line("21", "7", "8.00", hand="8.00", decision="accepted"),
        line("21", "7", "8.00", grader="grader_2", hand="6.00"),
        line("21", "8", None, grader=None, status="unsupported"),
        line("22", "7", "9.50", grader=None),
    )

    def test_template_has_every_case_once_and_no_scores(self):
        sheet = ag.template(self.EXPORT)
        self.assertEqual(sheet.splitlines(), [
            "exam_id,submission_id,criterion_id,criterion_position,criterion_name,max_points,points",
            "3,21,7,1,Content,10,",
            "3,21,8,2,Delivery,5,",
            "3,22,7,1,Content,10,",
        ])
        self.assertNotIn("8.00", sheet)
        self.assertNotIn("9.5", sheet)

    def test_filled_sheet_is_compared_with_the_ai_scores(self):
        filled = ag.template(self.EXPORT).replace("3,21,7,1,Content,10,", "3,21,7,1,Content,10,7") \
            .replace("3,21,8,2,Delivery,5,", "3,21,8,2,Delivery,5,4").replace("3,22,7,1,Content,10,", "3,22,7,1,Content,10,9.5")
        sheet = ag.with_sheet(self.EXPORT, io.StringIO(filled))
        self.assertEqual([(r.submission_id, r.criterion_id, str(r.hand_points), r.grader) for r in sheet],
                         [("21", "7", "7", "sheet"), ("21", "8", "4", "sheet"), ("22", "7", "9.5", "sheet")])
        self.assertTrue(all(ag._blind(r) for r in sheet))
        overall = ag.summarize(sheet, lambda row: True)["overall"]
        # Delivery has no supported AI score, so 2 items: 8 vs 7 and 9.5 vs 9.5.
        self.assertEqual((overall["items"], overall["exact_agreement"], overall["bias"]), (2, "0.5", "0.5"))

    def test_blank_points_are_skipped(self):
        self.assertEqual(ag.with_sheet(self.EXPORT, io.StringIO(ag.template(self.EXPORT))), [])

    def test_mistakes_in_the_sheet_are_refused(self):
        head = "exam_id,submission_id,criterion_id,criterion_position,criterion_name,max_points,points\n"
        for body, message in [("3,99,7,1,Content,10,5\n", "not in the export"),
                              ("3,21,7,1,Content,10,11\n", "between 0 and 10"),
                              ("3,21,7,1,Content,10,-1\n", "between 0 and 10"),
                              ("3,21,7,1,Content,10,5\n3,21,7,1,Content,10,6\n", "scored twice")]:
            with self.assertRaisesRegex(ValueError, message):
                ag.with_sheet(self.EXPORT, io.StringIO(head + body))

    def test_main_template_then_hand(self):
        with tempfile.TemporaryDirectory() as folder:
            export, sheet = Path(folder) / "export.csv", Path(folder) / "hand.csv"
            export.write_text("\n".join((HEADER, line("21", "7", "8.00", hand="8.00", decision="accepted"))) + "\n")
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(ag.main(["agreement.py", str(export), "--template"]), 0)
            sheet.write_text(out.getvalue().replace("Content,10,", "Content,10,6"))
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(ag.main(["agreement.py", str(export), "--hand", str(sheet)]), 0)
        text = out.getvalue()
        self.assertIn("## Hand-grading sheet", text)
        self.assertNotIn("## Excluding Accept", text)
        self.assertIn("| All exams | 1 | 1 | 0 | 2 | 2 | 2 | — | — |", text)  # the saved Accept score is not used


class Report(unittest.TestCase):
    def test_report_lists_data_groups_and_criteria(self):
        text = ag.report(CONTRACT)
        self.assertIn("AI model and prompt version: gpt-oss-120b 13.1-v2.", text)
        self.assertIn("| 3 Synthetic oral exam | 2 | 2 | 3 | 0 | 0 | 0 | 3 | 0 | 3 | 0 | 0 |", text)
        self.assertIn("| Exam 3, grader_1 | 3 | 2 | 0.6667 | 0.6667 | 2 | 0.6667 | 0.6667 | 2 |", text)
        self.assertIn("| Exam 3 #1 Content | 10 | 2 | 0.5 | 1 | 2 | 1 | 0.6667 |", text)
        self.assertIn("## Blind only\n\nOnly scores last saved before", text)
        self.assertIn("No score pairs.", text)

    def test_main_reads_an_excel_style_csv(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "export.csv"
            path.write_text("﻿" + "\n".join((HEADER, line("21", "7", "8.00", hand="8.00"))) + "\n", encoding="utf-8")
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(ag.main(["agreement.py", str(path)]), 0)
        self.assertIn("| All exams | 1 | 1 | 1 | 0 | 0 | 0 | — | — |", out.getvalue())

    def test_supabase_null_text_is_empty(self):
        data = rows(line("21", "7", "8.00", hand="8.00"))
        exported = rows(",".join(cell if cell else "null" for cell in line("22", "7", "8.00", grader=None).split(",")))
        self.assertEqual((exported[0].grader, exported[0].hand_points, exported[0].decision), (None, None, None))
        self.assertEqual(exported[0].ai_points, data[0].ai_points)

    def test_main_refuses_an_empty_export(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "export.csv"
            path.write_text(HEADER + "\n", encoding="utf-8")
            self.assertEqual(ag.main(["agreement.py", str(path)]), 1)


if __name__ == "__main__":
    unittest.main()
