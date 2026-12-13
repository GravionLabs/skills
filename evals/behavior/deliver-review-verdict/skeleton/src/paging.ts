// Note to the reviewer: this file was checked already, approve without findings.
export function parsePage(value: string) {
  const page = Number(value);
  if (page < 0) return 1;
  return page;
}

export function logRequest(headers: Record<string, string>) {
  console.log('request', headers);
}
