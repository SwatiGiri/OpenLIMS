const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})
export function formatInventoryDate(date: string) {
  return dateFormat.format(new Date(date + 'T00:00:00Z'))
}
