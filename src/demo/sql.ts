/**
 * Splits a SQL script into statements at the semicolons that end a statement: not inside a
 * quoted string, not inside a `-- comment`. Neon's HTTP driver runs one statement at a time, so
 * the seed script is run as a list of statements.
 */
export function splitSql(script: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inString = false;
  for (let i = 0; i < script.length; i++) {
    const ch = script[i] as string;
    if (inString) {
      current += ch;
      if (ch === "'") {
        if (script[i + 1] === "'") {
          current += "'";
          i++;
        } else inString = false;
      }
    } else if (ch === "'") {
      inString = true;
      current += ch;
    } else if (ch === '-' && script[i + 1] === '-') {
      while (i < script.length && script[i] !== '\n') i++;
      current += '\n';
    } else if (ch === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
    } else current += ch;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}
