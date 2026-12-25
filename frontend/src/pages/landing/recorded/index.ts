// What the landing page's demos replay. All of it is real output from Axiom, recorded on
// 25 December 2026, so a visitor sees true results without an account and without
// spending AI quota. Nothing here may be written or improved by hand.
//
//   answers.json  three replies of POST /papers/{id}/questions about arXiv:1706.03762
//                 (the text of uncited passages is left out)
//   graph.json    GET /graph for a library of four papers (metrics and evidence left out)
//   sweep.json    fifteen runs of the gradient-descent template in the worker's sandbox: every
//                 20th step (all steps of a run that diverged), losses to 4 significant digits
//
// graph.json and sweep.json are imported by the demos that use them, so they load with them.

import type { PaperAnswer } from '@/features/reader/api'
import answers from './answers.json'

export const RECORDED_ANSWERS = answers as unknown as PaperAnswer[]
