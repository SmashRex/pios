#!/usr/bin/env node
// Conservative static SQL schema checks. This tool never connects to a database or applies migrations.
const fs = require('node:fs'); const path = require('node:path'); const { parseArgs } = require('node:util');
const { values, positionals } = parseArgs({ allowPositionals:true, options:{ analyze:{type:'boolean'}, compare:{type:'string'}, output:{type:'string'}, help:{type:'boolean'} } });
if (values.help || !positionals[0]) { console.log('Usage: node database-migration-tool.js schema.sql --analyze | --compare newer-schema.sql [--output migrations/]'); process.exit(0); }
function read(file) { return fs.readFileSync(file,'utf8'); }
function tables(sql) {
  const found = new Map();
  // Intentionally supports conventional CREATE TABLE statements, not arbitrary SQL dialect syntax.
  for (const match of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"?([\w]+)"?\.)?"?([\w]+)"?\s*\(([\s\S]*?)\)\s*;/gi)) {
    const name = match[2], body = match[3];
    const columns = body.split(/,(?![^()]*\))/).map(x => x.trim()).filter(x => x && !/^(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK)\b/i.test(x)).map(x => (x.match(/^"?([\w]+)"?\s+/)||[])[1]).filter(Boolean);
    found.set(name, columns);
  }
  return found;
}
const base = path.resolve(positionals[0]), oldTables = tables(read(base));
if (values.compare) {
  const newTables = tables(read(values.compare)); const added = [...newTables.keys()].filter(x=>!oldTables.has(x)); const removed = [...oldTables.keys()].filter(x=>!newTables.has(x));
  const changed = [...newTables.keys()].filter(x=>oldTables.has(x) && JSON.stringify(newTables.get(x))!==JSON.stringify(oldTables.get(x)));
  const report = { oldSchema:base, newSchema:path.resolve(values.compare), addedTables:added, removedTables:removed, changedTables:changed, warning:'Static comparison only. Column-level SQL migration generation is intentionally not automated; review schema semantics and write a framework-native migration.' };
  console.log(JSON.stringify(report,null,2));
} else {
  const issues=[];
  for (const [table, cols] of oldTables) {
    if (!cols.length) issues.push({severity:'warning',table,message:'No columns detected; check SQL syntax or parser limitations.'});
    for (const col of cols) if (/_id$/.test(col) && !/^(id|.*_id)$/.test(col)) issues.push({severity:'info',table,column:col,message:'Review whether this foreign-key-like column needs an index.'});
  }
  const report={schema:base,tables:[...oldTables].map(([name,columns])=>({name,columns})),tableCount:oldTables.size,issues,limitations:'Static heuristic only. It does not connect to a database, inspect live indexes, parse every SQL dialect, or generate/apply migrations.'};
  console.log(JSON.stringify(report,null,2));
}
