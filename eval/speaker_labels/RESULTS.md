# Task 10.6 results — speaker-label accuracy

Run 2026-11-02 by Wei-Ju Li. Method and definitions: [README](README.md).

## Setup

| Item | Value |
| --- | --- |
| Ground truth | 10 hand-made logs (V01–V10) from 4 public YouTube mock speaking exams; 164 scorable turns, about 49 min of turn time |
| Transcription and diarization | WhisperX 3.8.6, Whisper `large-v3` (int8, CPU), `pyannote/speaker-diarization-community-1`, 2 speakers |
| Role labeling | VT ARC `gpt-oss-120b`, temperature 0, JSON schema, 3 runs per log |
| Hardware | Apple M1, 8 GB, CPU only |

## Accuracy

Totals over all 10 logs. Collar = seconds around each logged speaker change that are not scored (the logs' times are estimated from captions). **±1 s is the suggested headline.**

| Collar | Scored time | WhisperX diarization (best mapping) | **End to end (WhisperX + ARC)** | Turns correct, end to end | ARC step alone |
| --- | --- | --- | --- | --- | --- |
| ±0 s | 2,910 s | 96.7% | **96.8%** | 152/164 (92.7%) | 98.8% |
| ±1 s | 2,617 s | 99.0% | **99.1%** | 138/139 (99.3%) | 98.8% |
| ±2 s | 2,372 s | 99.4% | **99.5%** | 114/114 (100%) | 98.7% |

The three ARC runs gave the same turn counts and time accuracies within 0.1 percentage point.

Per log, ±2 s collar, run 1:

| Log | Scored s | Diarization | End to end |
| --- | --- | --- | --- |
| V01 | 252 | 100.0% | 100.0% |
| V02 | 222 | 96.9% | 96.9% |
| V03 | 292 | 99.8% | 99.8% |
| V04 | 284 | 99.6% | 99.6% |
| V05 | 191 | 98.3% | 99.2% |
| V06 | 228 | 99.7% | 99.7% |
| V07 | 199 | 99.9% | 99.9% |
| V08 | 214 | 100.0% | 100.0% |
| V09 | 248 | 100.0% | 100.0% |
| V10 | 242 | 99.6% | 99.6% |

## Findings

1. **Speaker labels are accurate by time.** End-to-end time accuracy is 99.1% at ±1 s. Nearly all errors lie within 1–2 s of a speaker change.
2. **Short turns are the weak spot.** Without a collar, 12 of 164 turns are wrong, mostly 1–2 s exchanges such as "Yes" or "Okay" (V09 alone has 5). Larger collars drop these turns from scoring (164 → 114 at ±2 s), so the ±2 s figure overstates accuracy on short answers.
3. **ARC always chose the right speaker as the Interviewer** (10/10 logs), although WhisperX's IDs were random (the Interviewer was `SPEAKER_00` in 5 logs and `SPEAKER_01` in 5). This step is required: without it the labels are a coin flip per recording.
4. **ARC rarely corrects diarization errors.** It followed WhisperX's speaker ID for 445 of 446 utterances. Of the 12 utterances whose speaker ID was wrong, ARC fixed 1 (V05, "plus years.") and kept 11. End to end is therefore almost the same as diarization with a perfect mapping.
5. **ARC was stable.** Across 3 runs, 1 of 446 utterance labels differed (V09).
6. **Some "errors" are log granularity.** For example, V02 turn 17 is logged as all Interviewer, but the candidate says "okay" and "Thank you" inside it; WhisperX labels those correctly and is charged for it.
7. **Speed.** About 2 minutes of CPU processing per minute of audio (49 min of audio took about 1.6 h), peak memory 4.3 GB. Each ARC call took 8–40 s.

## Not measured

- Transcription accuracy (word error rate): the logs hold only each turn's opening words.
- Real VIVA recordings, other accents or microphones, and more than two speakers.
- A deployed WhisperX (CS Launch) or GPU speed.
