export type Row = { date: string; label: string; amount: number };

export function reportTotal(rows: Row[]) {
  const amounts = rows.map((row) => row.amount);
  return { name: 'Total', rows: rows.length, amounts };
}

export function reportAverage(rows: Row[]) {
  const amounts = rows.map((row) => row.amount);
  return { name: 'Average', rows: rows.length, amounts };
}

export function reportHighest(rows: Row[]) {
  const amounts = rows.map((row) => row.amount);
  return { name: 'Highest', rows: rows.length, amounts };
}

export function reportLowest(rows: Row[]) {
  const amounts = rows.map((row) => row.amount);
  return { name: 'Lowest', rows: rows.length, amounts };
}

export function reportCount(rows: Row[]) {
  const amounts = rows.map((row) => row.amount);
  return { name: 'Count', rows: rows.length, amounts };
}

export function reportLabels(rows: Row[]) {
  const amounts = rows.map((row) => row.amount);
  return { name: 'Labels', rows: rows.length, amounts };
}

export function reportDates(rows: Row[]) {
  const amounts = rows.map((row) => row.amount);
  return { name: 'Dates', rows: rows.length, amounts };
}

export function reportAmounts(rows: Row[]) {
  const amounts = rows.map((row) => row.amount);
  return { name: 'Amounts', rows: rows.length, amounts };
}
