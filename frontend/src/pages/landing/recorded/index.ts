// What the landing page's demos replay. All of it is real output from Axiom, recorded on
// 25 December 2026, so a visitor sees true results without an account and without
// spending AI quota. Nothing here may be written or improved by hand.
//
//   answers.json  three replies of POST /papers/{id}/questions about arXiv:1706.03762
//                 (the text of uncited passages is left out)
//   graph.json    GET /graph for a library of four papers (metrics and evidence left out)
//   runs.json     the gradient-descent template, run in the worker's sandbox: every 10th step
//
// graph.json and runs.json are imported by the demos that use them, so they load with them.

import type { PaperAnswer } from '@/features/reader/api'
import answers from './answers.json'

export const RECORDED_ANSWERS = answers as unknown as PaperAnswer[]
