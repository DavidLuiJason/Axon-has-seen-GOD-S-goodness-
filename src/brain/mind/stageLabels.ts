/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * S16 (Director D84, 2026-12-01): HONEST LABELS FOR THE PIPELINE PLACEHOLDERS.
 * The B1 pipeline (stages.ts) still marks four of its stages "not built" and its notes promised "B5" and "B6" that were never going to land in this pipeline:
 * planning, judgment, checking and dialogue now run in the orchestrator that wraps it (shadow). The notes now say what is true: this pipeline does not run that stage,
 * and the orchestrator does the work around it. The stage STATE values stay as they were ('not-built', 'passed-through') because types, traces and tests read them;
 * only the notes change. One place holds the words so tests compare against these constants instead of copying the text.
 */
export const NOTE_DIALOGUE_NOT_HERE = 'not run in this pipeline: no dialogue state is attached here; the orchestrator keeps it';
export const NOTE_PLANNING_NOT_HERE = 'not run in this pipeline: planning and judgment are done by the orchestrator around it (shadow); this stage only marks the place';
export const NOTE_VERIFICATION_NOT_HERE = 'not run in this pipeline: the orchestrator re-checks tool answers after it (shadow); this stage only marks the place';
export const NOTE_RESPONSE_PASSED = 'reply passed through unchanged: this pipeline makes no response plan';
export const NOTE_RESOLUTION_NO_ANALYSIS = 'not run: analysis is missing';
export const NOTE_RESOLUTION_NO_MEANING = 'not run: Meaning structure is missing';
