import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPublish } from '../src/domain/publish.js'
import { calcFlightPOY } from '../src/utils/poy.js'
import { computeTournamentWorkflowState } from '../src/utils/tournamentWorkflow.js'

const tournament = { id: 'open', name: 'Open' }
const player = { name: 'A', rounds: 9, ptm: 30 }

test('unfinished cards neither rank nor publish, even after pasting invalid text', () => {
  for (const score of ['', ' ', null, undefined, 'x', '0x10', Infinity, false]) {
    const rows = [{ ...player, score }]
    assert.equal(calcFlightPOY(rows)[0].rank, null)
    const scoreData = { Championship: rows }
    const state = computeTournamentWorkflowState({ tournamentId: 'open', scoresByTournament: { open: scoreData } })
    assert.equal(state.counts.scoredCount, 0)
    assert.throws(() => buildPublish({ tournament, scoreData }), /score or WD/)
  }
})

test('zero counts once in an extra flight and a withdrawn newcomer gets no round', () => {
  const scoreData = { '6th Flight': [{ ...player, score: '0' }], 'New Players': [{ name: 'B', score: 20, wd: true }] }
  const members = [player, { name: 'B', rounds: 0 }]
  const state = computeTournamentWorkflowState({ tournamentId: 'open', scoresByTournament: { open: scoreData } })
  assert.equal(state.counts.scoredCount, 2)
  const first = buildPublish({ tournament, scoreData, members })
  assert.equal(first.resultDoc.leaderboard['New Players'][0].wd, true)
  const again = buildPublish({ ...first, tournament, scoreData, previousResult: first.resultDoc, ptmList: first.ptm })
  assert.deepEqual(again.members[0].history, [0])
  assert.equal(again.members[0].rounds, 10)
  assert.deepEqual(again.members[1], members[1])
  assert.equal(again.standings.flights['6th Flight'][0].poy, 350)
})

test('ties share points and retain input order, even with an invalid target', () => {
  const rows = calcFlightPOY([40, 42, 40, 40].map(score => ({ ...player, score })).concat({ score: 42, ptm: 'x' }))
  assert.deepEqual(rows.map(row => row.poy), [300, 350, 300, 300, null])
})
