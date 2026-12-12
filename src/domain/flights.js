import { FLIGHT_ORDER, NEW_PLAYERS_FLIGHT } from '../utils/flightOrder.js'

export function autoAssignFlights(players = [], extraFlights = []) {
  const scoredFlights = [...FLIGHT_ORDER, ...extraFlights.filter(Boolean)]
  const groups = Object.fromEntries([...scoredFlights, NEW_PLAYERS_FLIGHT].map((flight) => [flight, []]))
  const newcomers = []
  const scored = []
  for (const player of players) {
    if (!player?.name) continue
    const ptm = Number(player.ptm)
    if (!Number.isFinite(ptm) || ptm <= 0) newcomers.push(player)
    else scored.push(player)
  }
  scored.sort((a, b) => Number(b.ptm) - Number(a.ptm) || a.name.localeCompare(b.name))
  // Add enough flights for the 14-player target, then spread the remainder.
  for (let number = 6; scored.length > scoredFlights.length * 14; number++) {
    const label = `${number}th Flight`
    if (scoredFlights.includes(label)) continue
    scoredFlights.push(label)
    groups[label] = []
  }
  scored.forEach((player, index) => {
    const flight = scoredFlights[Math.floor(index * Math.min(scored.length, scoredFlights.length) / scored.length)]
    groups[flight].push(player)
  })
  groups[NEW_PLAYERS_FLIGHT] = newcomers
  return groups
}
