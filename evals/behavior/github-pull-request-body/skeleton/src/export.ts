export function toRows(items: Item[]) {
  return items.map((i) => [i.id, i.title]);
}

export function toCsv(items: Item[]) {
  return toRows(items)
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\n');
}
