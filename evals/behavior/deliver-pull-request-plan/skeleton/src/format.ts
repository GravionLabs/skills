export function formatName(value: string) {
  const name = value.trim();
  if (name.length > 20) return name.slice(0, 17) + '...';
  return name;
}
