import type Player from 'video.js/dist/types/player'

/** Strip signed URLs/server details before this player's Video.js error log. */
export function sanitizeVideoPlayerErrors(player: Player) {
  const original = player.error.bind(player)
  player.error = (value) => {
    if (value === undefined || value === null) return original(value)
    const candidate = typeof value === 'number' ? value : typeof value === 'object' ? value.code : 0
    const code = Number.isInteger(candidate) && candidate >= 0 && candidate <= 5 ? candidate : 0
    return original({ code, message: 'Video playback failed.' } as Parameters<Player['error']>[0])
  }
}
