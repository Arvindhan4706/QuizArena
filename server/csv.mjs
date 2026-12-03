export function parseCsvRecords(input) {
  const records = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let fieldStartedWithQuote = false;
  let atFieldStart = true;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (next === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      if (!atFieldStart && field.length > 0) {
        throw new Error('Malformed CSV quote: unexpected quotation mark inside unquoted field.');
      }
      inQuotes = true;
      fieldStartedWithQuote = true;
      atFieldStart = false;
      continue;
    }

    if (char === ',') {
      row.push(fieldStartedWithQuote ? field.trim() : field.trim());
      field = '';
      fieldStartedWithQuote = false;
      atFieldStart = true;
      continue;
    }

    if (char === '\r' || char === '\n') {
      if (char === '\r' && next === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        records.push(row);
      }
      row = [];
      field = '';
      fieldStartedWithQuote = false;
      atFieldStart = true;
      continue;
    }

    field += char;
    atFieldStart = false;
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed quoted field.');
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) {
      records.push(row);
    }
  }

  return records;
}

export function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
