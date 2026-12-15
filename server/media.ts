// Both hosts accept a single byte range. Unknown or multipart requests fall
// back to the whole film. An unsatisfiable range needs an explicit 416.
export function mediaRange(header: string | null | undefined, size: number) {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/i)
  if (!match || (!match[1] && !match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (start > end) return 'unsatisfiable'
  return { start, end }
}
