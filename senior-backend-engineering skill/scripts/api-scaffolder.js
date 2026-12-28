#!/usr/bin/env node
// Generate minimal TypeScript route stubs from an OpenAPI JSON document. Review before use.
const fs = require('node:fs'); const path = require('node:path'); const { parseArgs } = require('node:util');
const { values, positionals } = parseArgs({ allowPositionals: true, options: { framework: { type:'string', default:'express' }, output:{ type:'string', default:'generated-routes' }, help:{type:'boolean'} } });
if (values.help || !positionals[0]) { console.log('Usage: node api-scaffolder.js openapi.json --framework express|fastify --output generated-routes'); process.exit(0); }
if (!['express','fastify'].includes(values.framework)) throw new Error('Supported frameworks: express, fastify.');
const spec = JSON.parse(fs.readFileSync(positionals[0], 'utf8'));
if (!spec.paths || typeof spec.paths !== 'object') throw new Error('OpenAPI document must contain a paths object. YAML is not supported without adding a YAML parser.');
const output = path.resolve(values.output); fs.mkdirSync(output, { recursive:true }); let count = 0;
for (const [route, methods] of Object.entries(spec.paths)) for (const [method, operation] of Object.entries(methods)) {
  if (!['get','post','put','patch','delete','options','head'].includes(method)) continue;
  const safe = `${method}-${route}`.replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'').toLowerCase();
  const file = path.join(output, `${safe || 'route'}.ts`);
  if (fs.existsSync(file)) throw new Error(`Refusing to overwrite existing file: ${file}`);
  const summary = String(operation.summary || operation.operationId || `${method.toUpperCase()} ${route}`).replace(/\*\//g,'');
  const code = values.framework === 'express'
    ? `import { Router } from 'express';\n\nconst router = Router();\n\n// ${summary}\nrouter.${method}('${route}', async (req, res, next) => {\n  try {\n    // TODO: validate input and call the appropriate service.\n    res.status(501).json({ error: 'Not implemented' });\n  } catch (error) {\n    next(error);\n  }\n});\n\nexport default router;\n`
    : `import type { FastifyPluginAsync } from 'fastify';\n\n// ${summary}\nconst route: FastifyPluginAsync = async (app) => {\n  app.${method}('${route}', async (request, reply) => {\n    // TODO: validate input and call the appropriate service.\n    return reply.code(501).send({ error: 'Not implemented' });\n  });\n};\n\nexport default route;\n`;
  fs.writeFileSync(file, code, { flag:'wx' }); count++;
}
console.log(`Generated ${count} review-required TypeScript stubs in ${output}. No existing files were overwritten.`);
