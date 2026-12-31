export function shiftDate(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`).getTime();
  return new Date(at + days * 86_400_000).toISOString().slice(0, 10);
}

export function shiftMonth(month: string, months: number): string {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1 + months;
  const at = new Date(Date.UTC(year, index, 1));
  return at.toISOString().slice(0, 7);
}
