"""Tests for scoring.py. Run: python3 -m unittest discover -s eval/speaker_labels"""

import tempfile
import unittest
from pathlib import Path

import scoring
from scoring import Log, Turn, score_video

HERE = Path(__file__).parent
# Interviewer 0-10 s, Candidate 10-30 s, Interviewer 30-35 s.
LOG = Log("T01", None, [Turn(1, "Interviewer", 0, 10), Turn(2, "Candidate", 10, 30), Turn(3, "Interviewer", 30, 35)], [])


def segments(*spans):
    return [{"start": s, "end": e, "speaker": sp, **({"role": r} if r else {})} for s, e, sp, r in spans]


class ReadLog(unittest.TestCase):
    def test_reads_v01(self):
        log = scoring.read_log(HERE / "logs" / "V01.csv")
        self.assertEqual(log.video_id, "V01")
        self.assertEqual(len(log.turns), 16)
        self.assertEqual(log.skipped, [17])
        self.assertEqual(scoring.scored_window(log), (92.0, 403.0))
        self.assertTrue(log.url.startswith("https://youtu.be/9vLn6q5H9v8"))
        self.assertEqual({t.role for t in log.turns}, {"Interviewer", "Candidate"})

    def test_rejects_missing_speaker_and_overlap(self):
        header = "Video ID,Turn,Speaker,Start (h:mm:ss),End (h:mm:ss)\n"
        for body, message in [("X,1,,0:00:01,0:00:02\n", "no speaker"),
                              ("X,1,Interviewer,0:00:01,0:00:05\nX,2,Silence (prep),0:00:04,0:00:09\n", "overlap")]:
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "X.csv"
                path.write_text(header + body)
                with self.assertRaisesRegex(ValueError, message):
                    scoring.read_log(path)

    def test_rows_that_are_not_a_role_are_not_scored(self):
        header = "Video ID,Turn,Speaker,Start (h:mm:ss),End (h:mm:ss)\n"
        body = "X,1,Interviewer,0:00:00,0:00:10\nX,2,Silence (prep),0:00:10,0:00:20\nX,3,Candidate,0:00:20,0:00:30\n"
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "X.csv"
            path.write_text(header + body)
            log = scoring.read_log(path)
        self.assertEqual([t.number for t in log.turns], [1, 3])
        self.assertEqual([t.role for t in log.excluded], ["Silence (prep)"])
        # The hypothesis is wrong during the silence, which must not count.
        r = score_video(log, segments((0, 20, "A", "Interviewer"), (20, 30, "B", "Candidate")), 0)
        self.assertEqual(r["end_to_end"]["time_accuracy"], 1.0)
        self.assertEqual(r["end_to_end"]["scored_seconds"], 20.0)
        self.assertEqual(r["excluded_turns"], ["2 Silence (prep)"])

    def test_parses_times(self):
        self.assertEqual(scoring.seconds("0:01:32"), 92)
        self.assertEqual(scoring.seconds("1:05"), 65)
        self.assertEqual(scoring.seconds("7.5"), 7.5)


class Score(unittest.TestCase):
    def test_perfect_labels_score_one(self):
        r = score_video(LOG, segments((0, 10, "A", "Interviewer"), (10, 30, "B", "Candidate"), (30, 35, "A", "Interviewer")), 0)
        self.assertEqual(r["diarization"]["time_accuracy"], 1.0)
        self.assertEqual(r["end_to_end"]["time_accuracy"], 1.0)
        self.assertEqual(r["end_to_end"]["turn_accuracy"], 1.0)
        self.assertEqual(r["llm_only"]["time_accuracy"], 1.0)

    def test_diarization_ids_are_mapped_but_roles_are_not(self):
        # Speaker IDs are arbitrary, so B=Interviewer is fine for diarization; swapped roles are wrong.
        r = score_video(LOG, segments((0, 10, "B", "Candidate"), (10, 30, "A", "Interviewer"), (30, 35, "B", "Candidate")), 0)
        self.assertEqual(r["diarization"]["time_accuracy"], 1.0)
        self.assertEqual(r["diarization"]["mapping"], {"A": "Candidate", "B": "Interviewer"})
        self.assertEqual(r["end_to_end"]["time_accuracy"], 0.0)
        self.assertEqual(r["end_to_end"]["wrong_turns"], [1, 2, 3])

    def test_a_late_boundary_costs_time_until_the_collar_covers_it(self):
        # The hypothesis switches 1 s late at 10 s.
        hyp = segments((0, 11, "A", "Interviewer"), (11, 30, "B", "Candidate"), (30, 35, "A", "Interviewer"))
        no_collar = score_video(LOG, hyp, 0)["end_to_end"]
        self.assertAlmostEqual(no_collar["time_accuracy"], 34 / 35, places=3)
        self.assertEqual(no_collar["confusion_seconds"]["Candidate -> Interviewer"], 1.0)
        self.assertEqual(no_collar["turn_accuracy"], 1.0)
        with_collar = score_video(LOG, hyp, 1.0)["end_to_end"]
        self.assertEqual(with_collar["time_accuracy"], 1.0)
        self.assertEqual(with_collar["scored_seconds"], 31.0)  # two changes, 2 s each excluded

    def test_a_pause_between_segments_goes_to_the_nearer_one(self):
        # Gap 10-15 s between different speakers: 10-12.5 to A (wrong here), 12.5-15 to B.
        r = score_video(LOG, segments((0, 10, "A", "Interviewer"), (15, 30, "B", "Candidate"), (30, 35, "A", "Interviewer")), 0)
        self.assertEqual(r["end_to_end"]["missed_seconds"], 0.0)
        self.assertEqual(r["end_to_end"]["confusion_seconds"]["Candidate -> Interviewer"], 2.5)
        # Gap 12-20 s inside the same speaker's run is all theirs.
        r = score_video(LOG, segments((0, 10, "A", "Interviewer"), (10, 12, "B", "Candidate"), (20, 30, "B", "Candidate"), (30, 35, "A", "Interviewer")), 0)
        self.assertEqual(r["end_to_end"]["time_accuracy"], 1.0)

    def test_speech_outside_every_segment_counts_as_missed(self):
        r = score_video(LOG, segments((2, 10, "A", "Interviewer"), (10, 30, "B", "Candidate"), (30, 33, "A", "Interviewer")), 0)
        self.assertEqual(r["end_to_end"]["missed_seconds"], 4.0)
        self.assertAlmostEqual(r["end_to_end"]["time_accuracy"], 31 / 35, places=3)

    def test_a_third_speaker_is_never_mapped(self):
        r = score_video(LOG, segments((0, 10, "A", None), (10, 20, "B", None), (20, 30, "C", None), (30, 35, "A", None)), 0)
        self.assertEqual(sorted(r["diarization"]["mapping"].values()), ["Candidate", "Interviewer"])
        self.assertAlmostEqual(r["diarization"]["time_accuracy"], 25 / 35, places=3)
        self.assertNotIn("end_to_end", r)

    def test_llm_only_judges_each_segment_against_its_own_audio(self):
        # Segment 0-12 crosses the 10 s change; its audio is mostly the Interviewer, so that role is right for it.
        hyp = segments((0, 12, "A", "Interviewer"), (12, 30, "B", "Interviewer"), (30, 35, "A", "Interviewer"))
        llm = score_video(LOG, hyp, 0)["llm_only"]
        self.assertEqual(llm["segments_scored"], 3)
        self.assertEqual([w["start"] for w in llm["wrong_segments"]], [12])
        self.assertAlmostEqual(llm["time_accuracy"], 17 / 35, places=3)


class Utterances(unittest.TestCase):
    def test_groups_words_by_speaker_and_gap_in_video_seconds(self):
        from transcribe import utterances_from
        words = [{"word": "So", "start": 0.0, "end": 0.2, "speaker": "SPEAKER_00"},
                 {"word": "2020", "speaker": "SPEAKER_00"},  # untimed (numbers), joins the run
                 {"word": "tell", "start": 0.3, "end": 0.6, "speaker": "SPEAKER_00"},
                 {"word": "Uh", "start": 1.0, "end": 1.2, "speaker": "SPEAKER_01"},
                 {"word": "well", "start": 3.0, "end": 3.2, "speaker": "SPEAKER_01"},  # 1.8 s gap: new run
                 {"word": "yes", "start": 3.3, "end": 3.5}]  # no speaker: joins the current run
        runs = utterances_from([{"words": words}], offset=100)
        self.assertEqual([(r["id"], r["speaker"], r["start"], r["end"], r["text"]) for r in runs], [
            (1, "SPEAKER_00", 100.0, 100.6, "So 2020 tell"),
            (2, "SPEAKER_01", 101.0, 101.2, "Uh"),
            (3, "SPEAKER_01", 103.0, 103.5, "well yes")])


if __name__ == "__main__":
    unittest.main()
