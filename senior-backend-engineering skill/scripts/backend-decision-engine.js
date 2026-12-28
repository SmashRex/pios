#!/usr/bin/env node
// Transparent advisory checks for a Node.js backend architecture profile.
const { parseArgs } = require('node:util'); const fs = require('node:fs'); const path = require('node:path');
const { values } = parseArgs({ options:{ 'team-size':{type:'string'}, 'qps-p99':{type:'string'}, 'read-write-ratio':{type:'string'}, tenancy:{type:'string'}, 'data-sensitivity':{type:'string'}, pattern:{type:'string'}, 'language-preference':{type:'string',default:'typescript'}, help:{type:'boolean'} } });
const required=['team-size','qps-p99','read-write-ratio','tenancy','data-sensitivity','pattern'];
if (values.help || required.some(k=>values[k]===undefined)) { console.log('Required: --team-size N --qps-p99 N --read-write-ratio N --tenancy single-tenant|shared-multi-tenant|isolated-multi-tenant --data-sensitivity public|internal|pii|phi|pci --pattern modular-monolith|microservices|serverless'); process.exit(values.help?0:2); }
const numeric=['team-size','qps-p99','read-write-ratio'].map(k=>Number(values[k]));
if (numeric.some(n=>!Number.isFinite(n)||n<0)) throw new Error('Numeric inputs must be non-negative numbers.');
const [team,qps,ratio]=numeric; const warnings=[];
if (values.pattern==='microservices' && (team<30 || qps<1000)) warnings.push('Microservices may be premature: justify independent bounded contexts, deployment ownership, and platform capability.');
if (values['data-sensitivity']==='phi' || values['data-sensitivity']==='pci') warnings.push('Regulated/sensitive data requires a named compliance owner and specialist security review.');
if (!['single-tenant','shared-multi-tenant','isolated-multi-tenant'].includes(values.tenancy)) throw new Error('Unsupported tenancy value.');
const profile=JSON.parse(fs.readFileSync(path.join(__dirname,'../profiles/node-express.json'),'utf8'));
console.log(JSON.stringify({recommendation:'Node.js modular monolith as the default starting point; validate against actual workload and team constraints.',inputs:values,profile:profile.profile_name,signals:{teamSize:team,qpsP99:qps,readWriteRatio:ratio},warnings,requiredNextSteps:['Define measurable SLO and error-budget owner.','Set RPO and RTO.','Review security and tenant-isolation design.','Validate with production-like load and independent tests.'],approval:'Advisory only. No architecture, deployment, or production change is auto-approved.'},null,2));
