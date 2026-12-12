import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPublish, publicPtm, seasonRows } from '../src/domain/publish.js'
import { createMemoryDb } from '../src/db/memory.js'
import { autoAssignFlights } from '../src/domain/flights.js'
import { generatePairings } from '../src/domain/pairings.js'

const member = { name: 'A', rounds: 8, ptm: 30, history: [31, 30, 30, 30, 29, 29, 28] }

function play(state, id, score, flight = 'Championship') {
  const tournament = { id, date: id, name: id, course: 'Local' }
  const scoreData = { [flight]: [{ ...member, score, wd: score === 'WD' }] }
  const next = buildPublish({ ...state, tournament, scoreData, ptmList: state.ptm })
  return { ...next, results: { ...state.results, [id]: next.resultDoc } }
}

test('two identical rounds, cross-flight transfer, old correction and withdrawal', () => {
  const april = play({ members: [member] }, '2026-04', 40)
  const may = play(april, '2026-05', 40, '6th Flight')
  const fixed = play(may, '2026-04', 20)
  assert.deepEqual(fixed.members[0].history, [40, 20, 31, 30, 30, 30, 29])
  assert.equal(fixed.members[0].rounds, 10)
  assert.equal(fixed.ptm[0].ptm, 32)
  assert.equal(seasonRows(fixed.standings).length, 1)
  assert.equal(seasonRows(fixed.standings)[0].latestTournament, '2026-05')
  assert.equal(seasonRows(fixed.standings)[0].poy, 700)
  const wd = play(fixed, '2026-04', 'WD')
  assert.deepEqual(wd.members[0].history, [40,31,30,30,30,29,29])
  assert.equal(wd.members[0].rounds, 9)
  assert.equal(seasonRows(wd.poy, 'points')[0].poy, 350)
  const none = play(wd, '2026-05', 'WD')
  assert.deepEqual(none.members[0].history, member.history)
  assert.equal(none.members[0].rounds, 8)
  assert.deepEqual(seasonRows(none.standings), [])
})

test('legacy season rows sum once across flights and keep opening balances', () => {
  const standings = { flights: { Championship: [{ name: 'A', poy: 125, events: 1 }],
    '1st Flight': [{ name: 'A', poy: 275, events: 1 }] } }
  const state = play({ standings, members: [member] }, '2026-04', 30)
  assert.equal(seasonRows(state.standings)[0].poy, 750)
  assert.equal(seasonRows(state.standings)[0].events, 3)
  assert.deepEqual(play(state, '2026-04', 30).standings, state.standings)
})

test('unmatched legacy history blocks a correction rather than guessing', () => {
  const results = { old: { id: 'old', leaderboard: { Championship: [{ name: 'A', points: 20 }] } } }
  assert.throws(() => play({ results, members: [member] }, 'old', 40), /history/)
})

test('120 entrants each get one place, one pairing and one withdrawal or score', () => {
  const roster = Array.from({length:120}, (_, i) => ({ ...member, name: 'Player '+i, score: 30, wd: i === 0 }))
  const scoreData = autoAssignFlights(roster)
  assert.ok(Object.values(scoreData).every(rows => rows.length <= 14))
  const players = Object.entries(scoreData).flatMap(([flight, rows]) => rows.map(row => ({ ...row, flight })))
  const groups = generatePairings(players)
  assert.equal(groups.length, 30)
  assert.ok(groups.every(group => group.players.length === 4))
  assert.equal(new Set(groups.flatMap(group => group.players.map(p => p.name))).size, 120)
  const result = buildPublish({ members: roster, scoreData, tournament: { id: 'open' } })
  assert.equal(seasonRows(result.standings).length, 119)
  assert.equal(result.members.filter(p => p.rounds === 9).length, 119)
  assert.equal(result.resultDoc.leaderboard.Championship[0].poy, 200)
})

test('a stale write cannot replace a newer publish or add an orphan snapshot', async () => {
  const db = createMemoryDb()
  const data = { tid: 't', resultDoc: { id: 't' }, status: { revision: 'one' }, snapshot: { id: 'one' },
    standings: { flights: {} }, poy: { flights: {} }, members: [], ptm: [], expectedRevision: null }
  await db.batchPublish(data)
  await assert.rejects(db.batchPublish(data), /season changed/)
  assert.equal((await new Promise(db.listenSnapshots)).length, 1)
  await db.batchPublish({ ...data, snapshot: null, resultDoc: null, status: {}, expectedRevision: 'one' })
  assert.equal((await new Promise(db.listenResults)).t, undefined)
})

test('eligible players and absent roster records survive an eligibility cleanup', async () => {
  const { zeroIneligibleSeasonPoints } = await import('../src/domain/publish.js')
  const { buildRoundsByName } = await import('../src/utils/poy.js')
  const rows = ['A', 'New Guy', 'Former Member'].map(name => ({ name, poy: 350 }))
  const lookup = buildRoundsByName([member, { name: 'New Guy', rounds: 3 }])
  const cleaned = zeroIneligibleSeasonPoints({ flights: { Championship: rows } }, lookup)
  assert.deepEqual(cleaned.flights.Championship.map(row => [row.name, row.poy]),
    [['A',350], ['Former Member',350], ['New Guy',0]])
})

test('a verified legacy correction updates the opening history once, even after new events', () => {
  const results = { '2026-01': { id: '2026-01', date: '2026-01', name: 'January',
    leaderboard: { Championship: [{ name: 'A', points: 31, poy: 350 }] } } }
  const standings = { flights: { Championship: [{ name: 'A', poy: 350, events: 1 }] } }
  const feb = play({ members: [member], results, standings }, '2026-02', 42)
  const fixed = play(feb, '2026-01', 25)
  const march = play(fixed, '2026-03', 32)
  assert.deepEqual(march.members[0].history, [32,42,25,30,30,30,29])
  assert.equal(march.members[0].rounds, 10)
  assert.equal(seasonRows(march.standings)[0].poy, 1050)
})

test('roster edits preserve imported history and omit private contact fields', () => {
  const existing = [{name:'A', ptm:30, history:[30], rounds:1, tee:'Back'}]
  assert.deepEqual(publicPtm([{name:'A', cell:'private'}], existing), existing)
  assert.deepEqual(publicPtm([{name:'A', ptm:null}], existing), [{ ...existing[0], ptm:null }])
})
