#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
//
// Generates packages/core/src/generated/operations.ts, the operation table both tools are built on,
// from the pinned OpenAPI document (openapi/openapi.json, pinned by scripts/pin-openapi.mjs).
// One entry per operation with a non-null `x-reatch-sdk-method`, in document order, every `$ref`
// resolved inline (a cycle is cut with `{}`).
//
//   node scripts/gen.mjs [--root <dir>]       --root reads <dir>/openapi and writes <dir>/packages/core/src/generated
//   CI drift check: node scripts/gen.mjs && git diff --exit-code packages/core/src/generated
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HTTP_METHODS = ['get', 'put', 'post', 'patch', 'delete'];
const SCHEMA_PREFIX = '#/components/schemas/';
const PARAMETER_PREFIX = '#/components/parameters/';

function parseArgs(argv) {
  if (argv.length === 0) return resolve(dirname(fileURLToPath(import.meta.url)), '..');
  if (argv.length !== 2 || argv[0] !== '--root') throw new Error('usage: gen.mjs [--root <dir>]');
  return resolve(argv[1]);
}

function main() {
  const root = parseArgs(process.argv.slice(2));
  const bytes = readFileSync(join(root, 'openapi', 'openapi.json'));
  const doc = JSON.parse(bytes.toString('utf8'));
  const pinned = Object.fromEntries(
    readFileSync(join(root, 'openapi', 'PINNED'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('=', 2)),
  );
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (pinned.sha256 !== sha256) {
    throw new Error(`openapi/openapi.json does not match openapi/PINNED (sha256 ${sha256}); re-pin it with scripts/pin-openapi.mjs`);
  }

  const schemas = doc.components?.schemas ?? {};
  const parameters = doc.components?.parameters ?? {};

  function resolveSchema(schema, seen = []) {
    if (Array.isArray(schema)) return schema.map((item) => resolveSchema(item, seen));
    if (schema === null || typeof schema !== 'object') return schema;
    if (typeof schema.$ref === 'string') {
      if (!schema.$ref.startsWith(SCHEMA_PREFIX)) throw new Error(`unsupported $ref ${schema.$ref}`);
      const name = schema.$ref.slice(SCHEMA_PREFIX.length);
      if (seen.includes(name)) return {};
      if (!schemas[name]) throw new Error(`unknown schema ${name}`);
      return resolveSchema(schemas[name], [...seen, name]);
    }
    const out = {};
    for (const [key, value] of Object.entries(schema)) out[key] = resolveSchema(value, seen);
    return out;
  }

  function resolveParameter(p) {
    if (typeof p.$ref !== 'string') return p;
    if (!p.$ref.startsWith(PARAMETER_PREFIX)) throw new Error(`unsupported $ref ${p.$ref}`);
    const found = parameters[p.$ref.slice(PARAMETER_PREFIX.length)];
    if (!found) throw new Error(`unknown parameter ${p.$ref}`);
    return found;
  }

  function responseKind(op) {
    const success = Object.entries(op.responses ?? {}).filter(([status]) => /^2\d\d$/.test(status));
    const media = success.flatMap(([, r]) => Object.entries(r.content ?? {}));
    if (media.length === 0) return 'empty';
    if (media.some(([type, m]) => !/json/i.test(type) || m.schema?.format === 'binary')) return 'binary';
    const schema = resolveSchema(media.find(([type]) => /json/i.test(type))?.[1].schema ?? {});
    const data = schema.properties?.data;
    if (data && (data.type === 'array' || data.items) && schema.properties?.has_more) return 'page';
    return 'object';
  }

  const operations = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of Object.keys(item)) {
      if (!HTTP_METHODS.includes(method)) continue;
      const op = item[method];
      const sdkMethod = op['x-reatch-sdk-method'];
      if (sdkMethod === null || sdkMethod === undefined) continue;
      const phase = op['x-reatch-phase'];
      if (typeof phase !== 'number' || phase > 1) continue; // phase 2 and later are not part of the tools yet
      if (!op.operationId) throw new Error(`${method.toUpperCase()} ${path} has no operationId`);

      const params = [...(item.parameters ?? []), ...(op.parameters ?? [])].map(resolveParameter);
      const bodySchema = op.requestBody?.content?.['application/json']?.schema;
      const body = bodySchema === undefined ? null : resolveSchema(bodySchema);
      const bodyRequired = body
        ? [...new Set([...(body.required ?? []), ...(body.allOf ?? []).flatMap((s) => s.required ?? [])])]
        : [];

      operations.push({
        operationId: op.operationId,
        sdkMethod,
        method: method.toUpperCase(),
        path,
        pathParams: [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]),
        query: params
          .filter((p) => p.in === 'query')
          .map((p) => ({ name: p.name, schema: resolveSchema(p.schema ?? {}), required: p.required === true })),
        body,
        bodyRequired,
        response: responseKind(op),
        mcp: op['x-reatch-mcp'] ?? null,
        summary: op.summary ?? '',
        description: op.description ?? '',
      });
    }
  }

  const out = `// SPDX-License-Identifier: MIT
// Copyright (c) 2026 re@ch
// Generated by scripts/gen.mjs from openapi/openapi.json (tag=${pinned.tag}, sha256=${sha256}).
// Do not edit: change the API document, pin it and run \`npm run gen\`.

/** A plain JSON Schema object with every \`$ref\` resolved inline (a cycle is cut with \`{}\`). */
export type JsonSchema = { readonly [key: string]: unknown };

export interface ToolOperation {
  readonly operationId: string;
  readonly sdkMethod: string;
  readonly method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  readonly path: string;
  readonly pathParams: readonly string[];
  readonly query: readonly { readonly name: string; readonly schema: JsonSchema; readonly required: boolean }[];
  readonly body: JsonSchema | null;
  readonly bodyRequired: readonly string[];
  readonly response: 'object' | 'page' | 'binary' | 'empty';
  readonly mcp: 'read' | 'write' | 'destructive' | 'send' | null;
  readonly summary: string;
  readonly description: string;
}

export const operations: readonly ToolOperation[] = ${JSON.stringify(operations, null, 2)};
`;
  const outDir = join(root, 'packages', 'core', 'src', 'generated');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'operations.ts'), out);
  console.log(`generated ${operations.length} operations (tag ${pinned.tag})`);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
