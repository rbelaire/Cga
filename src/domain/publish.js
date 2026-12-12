import { FIELD_CAP } from './field.js'
import { scoreComplete, scoreOf } from './scores.js'
import { NEW_PLAYERS_FLIGHT, sortFlights } from '../utils/flightOrder.js'
import { calcFlightPOY } from '../utils/poy.js'
import { calcPtmFromHistory } from '../utils/roundPtm.js'

export function buildEventResult({ tournament, scoreData = {} }) {
  const leaderboard = {}
  const flightWinners = []

  for (const flight of sortFlights(Object.keys(scoreData))) {
    const newcomer = flight === NEW_PLAYERS_FLIGHT
    const players = scoreData[flight].filter(row => row?.name && scoreComplete(row))
    if (!players.length) continue
    const rows = newcomer ? players : calcFlightPOY(players.map(row => ({
      ...row, eligible: row.eligible !== false && (row.rounds ?? 0) >= 7,
    })))
    leaderboard[flight] = rows.map(row => ({
      rank: row.wd ? null : newcomer ? 0 : (row.rank ?? 0),
      name: row.name,
      eligible: !newcomer && row.eligible !== false && !row.wd,
      poy: newcomer ? 0 : (row.poy ?? 0),
      points: scoreOf(row) ?? 0,
      ptm: Math.round(Number(row.ptm)) || 0,
      plusMinus: newcomer ? 0 : (row.plusMinus ?? 0),
      ...(row.wd ? { wd: true } : {}),
    })).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))
    const winner = leaderboard[flight].find(row => row.rank === 1)
    if (winner) flightWinners.push({ flight, winner: winner.name, points: winner.poy })
  }

  return {
    id: tournament.id,
    name: tournament.name,
    date: tournament.date,
    course: tournament.course,
    format: tournament.format || 'Stroke Play',
    status: 'completed',
    flightWinners,
    leaderboard,
  }
}

// Legacy documents hold partial totals by flight. Only events have flights.
export function seasonRows(doc, field = 'poy') {
  const totals = new Map()
  for (const [flight, rows] of Object.entries(doc?.flights ?? {})) {
    if (flight === NEW_PLAYERS_FLIGHT) continue
    for (const row of rows) {
      const old = totals.get(row.name)
      totals.set(row.name, {
        ...row, flight, poy: (old?.poy ?? 0) + Number(row[field] ?? 0),
        events: (old?.events ?? 0) + Number(row.events ?? 0),
      })
    }
  }
  return [...totals.values()].sort((a, b) => b.poy - a.poy || a.name.localeCompare(b.name))
    .map((row, index) => ({ ...row, rank: index + 1 }))
}

export function pointsRecord(standings) {
  const flights = {}
  for (const [flight, rows] of Object.entries(standings.flights)) {
    flights[flight] = rows.map(({ name, rank, events, poy }) => ({ name, rank, events, points: poy }))
  }
  return { flights }
}

export function publicPtm(members, existing = []) {
  const list = new Map(existing.map(row => [row.name, row]))
  for (const member of members) {
    const { name } = member
    const prior = list.get(name)
    const history = member.history ?? prior?.history ?? []
    const rounds = member.rounds ?? prior?.rounds ?? history.length
    const ptm = member.ptm === undefined ? prior?.ptm : member.ptm
    const tee = member.tee ?? prior?.tee
    if (list.has(name) || history.length || ptm != null) {
      list.set(name, { ...prior, name, ptm: ptm ?? null, tee: tee ?? null, history, rounds })
    }
  }
  return [...list.values()]
}

function played(result) {
  return Object.entries(result?.leaderboard ?? {}).flatMap(([flight, rows]) =>
    rows.filter(row => row.name && !row.wd).map(row => ({ ...row, flight })))
}

function newestFirst(a, b) {
  return String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id))
}

// A legacy history is an unlabelled list. Only bind it to events when the
// complete visible sequence agrees. Equal scores alone cannot identify a round.
function openingFor(member, prior) {
  const history = (member.history ?? []).filter(Number.isFinite)
  const rounds = Math.max(member.rounds ?? 0, history.length)
  if (prior.some((score, i) => i < 7 && history[i] !== score) || prior.length > rounds) {
    throw new Error(`Check the imported round history for ${member.name} before correcting this event.`)
  }
  const rest = history.slice(prior.length)
  return { rounds: rounds - prior.length, history: rest, ptm: prior.length ? calcPtmFromHistory(rest) : member.ptm ?? null }
}

function applyRounds(base, rounds) {
  if (!rounds.length) return base
  const history = [...rounds.map(row => row.points), ...base.history].slice(0, 7)
  return { history, rounds: base.rounds + rounds.length, ptm: calcPtmFromHistory(history) }
}

function roundsByPlayer(docs, linked) {
  const map = new Map()
  for (const event of Object.values(docs).sort(newestFirst)) {
    if (Boolean(event.linked) !== linked) continue
    for (const row of played(event)) {
      if (!map.has(row.name)) map.set(row.name, [])
      map.get(row.name).push({ ...row, tournament: event.name })
    }
  }
  return map
}

export function buildPublish({ tournament, scoreData, standings, poy, members = [], ptmList, previousResult, results = {} }) {
  const field = Object.values(scoreData ?? {}).flat()
  if (!field.length || !field.every(scoreComplete)) throw new Error('Enter a score or WD for every player.')
  if (field.length > FIELD_CAP || new Set(field.map(row => row.name)).size !== field.length) {
    throw new Error('Check the field for duplicates or more than 120 players.')
  }
  const id = tournament.id
  const previous = results[id] ?? previousResult
  const roster = new Map(members.map(member => [member.name, member]))
  const stamped = {}
  for (const [flight, rows] of Object.entries(scoreData)) {
    stamped[flight] = rows.map(row => {
      const rounds = row.rounds ?? roster.get(row.name)?.rounds ?? 0
      return { ...row, rounds }
    })
  }
  const legacy = Boolean(previous && !previous.linked)
  const resultDoc = { ...buildEventResult({ tournament, scoreData: stamped }), linked: !legacy }
  const before = { ...results }
  if (previous) before[id] = previous
  const after = { ...before, [id]: resultDoc }
  const affected = new Set([...played(previous), ...played(resultDoc)].map(row => row.name))
  const playedRounds = roundsByPlayer(after, true)
  const legacyBefore = legacy && roundsByPlayer(before, false)
  const legacyAfter = legacy && roundsByPlayer(after, false)
  const nextMembers = members.map(member => {
    if (!affected.has(member.name)) return member
    let opening = member.opening ?? openingFor(member, [])
    if (legacy) {
      const prior = legacyBefore.get(member.name) ?? []
      const next = legacyAfter.get(member.name) ?? []
      if (prior.length < opening.rounds && opening.history.length === 7 && next.length < prior.length) {
        throw new Error(`Restore the older scores for ${member.name} before removing a legacy round.`)
      }
      const base = openingFor({ ...opening, name: member.name }, prior.map(row => row.points))
      opening = applyRounds(base, next)
    }
    return { ...member, opening, ...applyRounds(opening, playedRounds.get(member.name) ?? []) }
  })
  const flights = seasonFlights({ standings, poy, legacy, previous, resultDoc, playedRounds, nextMembers, affected, legacyAfter })
  return { resultDoc, standings: { flights }, poy: pointsRecord({ flights }), members: nextMembers, ptm: publicPtm(nextMembers, ptmList) }
}

function seasonFlights({ standings, poy, legacy, previous, resultDoc, playedRounds, nextMembers, affected, legacyAfter }) {
  const byName = new Map(nextMembers.map(member => [member.name, member]))
  const balances = new Map(seasonRows(poy, 'points').map(row => [row.name, row]))
  for (const row of seasonRows(standings)) balances.set(row.name, row)
  // Freeze the imported balances once. Rebuild from linked events on every publish.
  for (const row of balances.values()) {
    row.poy = row.openingPoints ?? row.poy
    row.events = row.openingEvents ?? row.events
  }
  if (legacy) {
    for (const [event, sign] of [[previous, -1], [resultDoc, 1]]) {
      for (const { name, flight, poy: award } of played(event)) {
        if (flight === NEW_PLAYERS_FLIGHT) continue
        const row = balances.get(name) ?? { name, flight, poy: 0, events: 0 }
        if (sign < 0 && !row.events) continue
        row.events += sign
        row.poy += sign * (award ?? 0)
        balances.set(name, row)
      }
    }
  }
  for (const [name, rounds] of playedRounds) {
    const scored = rounds.filter(row => row.flight !== NEW_PLAYERS_FLIGHT)
    if (!scored.length) continue
    const row = balances.get(name) ?? { name, flight: scored[0].flight, poy: 0, events: 0 }
    row.openingPoints = row.poy
    row.openingEvents = row.events
    row.events += scored.length
    row.poy = Math.round(scored.reduce((total, r) => total + (r.poy ?? 0), row.poy) * 10) / 10
    balances.set(name, row)
  }
  const flights = {}
  for (const row of [...balances.values()].sort((a, b) => b.poy - a.poy || a.name.localeCompare(b.name))) {
    if (!playedRounds.get(row.name)?.some(r => r.flight !== NEW_PLAYERS_FLIGHT)) {
      delete row.openingPoints
      delete row.openingEvents
    }
    if (!row.events && !row.poy && affected.has(row.name)) continue
    if (affected.has(row.name)) {
      const recent = playedRounds.get(row.name) ?? []
      const latest = recent[0] ?? (legacy ? legacyAfter.get(row.name)?.[0] : null)
      row.flight = recent.find(r => r.flight !== NEW_PLAYERS_FLIGHT)?.flight ?? row.flight
      row.ptm = byName.get(row.name)?.ptm ?? row.ptm ?? null
      row.ptmDelta = latest?.ptm && row.ptm != null ? row.ptm - latest.ptm : null
      row.trend = !row.ptmDelta ? null : row.ptmDelta > 0 ? 'up' : 'down'
      row.latestScore = latest?.points ?? null
      row.latestTournament = latest?.tournament ?? null
    }
    const { flight, ...data } = row
    const group = flights[flight] ??= []
    group.push({ ...data, rank: group.length + 1 })
  }
  return flights
}

export function zeroIneligibleSeasonPoints(standings, roundsByName) {
  const flights = {}
  for (const [flight, rows] of Object.entries(standings.flights)) {
    flights[flight] = rows.map(row => {
      const rounds = roundsByName[row.name.trim().toLowerCase()]
      return rounds != null && rounds < 7 ? { ...row, poy: 0, openingPoints: 0 } : row
    }).sort((a, b) => b.poy - a.poy || a.name.localeCompare(b.name))
      .map((row, index) => ({ ...row, rank: index + 1 }))
  }
  return { flights }
}
