/** Whether the visitor asked for less data. Speculative image downloads are skipped when they did. */
export function isSavingData() {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
  return connection?.saveData === true
}
