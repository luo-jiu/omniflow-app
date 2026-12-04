export function formatHlsDuration(seconds: number) {
  const total = Math.round(seconds)
  const hour = Math.floor(total / 3600)
  const min = Math.floor(total / 60) % 60
  const sec = String(total % 60).padStart(2, '0')
  return hour ? hour + ':' + String(min).padStart(2, '0') + ':' + sec : min + ':' + sec
}
