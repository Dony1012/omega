export function toCsv(headers: string[], rows: Array<Array<string | number | null>>) {
  const encodeCell = (value: string | number | null) => {
    let text = value === null ? '' : String(value)
    if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`
    return `"${text.replaceAll('"', '""')}"`
  }

  return [
    headers.map(encodeCell).join(','),
    ...rows.map((row) => row.map(encodeCell).join(',')),
  ].join('\r\n')
}
