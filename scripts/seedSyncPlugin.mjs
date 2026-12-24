import fs from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020';

const MAX_BODY_BYTES = 5 * 1024 * 1024;
export const SAVE_SEED_ENDPOINT = '/__api/save-seed';

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function writeSeedFile(rawBody, rootDir) {
  let parsed;
  try {
    parsed = JSON.parse(rawBody);
  } catch (err) {
    return {
      ok: false,
      status: 400,
      error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON',
    };
  }

  const schemaPath = path.resolve(rootDir, 'schema/glyph-library.schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);

  if (!validate(parsed)) {
    return {
      ok: false,
      status: 400,
      error: `Schema validation failed: ${ajv.errorsText(validate.errors)}`,
    };
  }

  const targetPath = path.resolve(rootDir, 'src/data/seedLibrary.json');
  const formatted = `${JSON.stringify(parsed, null, 2)}\n`;
  fs.writeFileSync(targetPath, formatted, 'utf8');
  return { ok: true, status: 200, path: targetPath };
}

export function seedSyncPlugin() {
  let rootDir = process.cwd();

  return {
    name: 'kufic-chakobsa-seed-sync',
    configResolved(config) {
      rootDir = config.root;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const reqPath = req.url?.split('?')[0];
        if (reqPath !== SAVE_SEED_ENDPOINT) {
          next();
          return;
        }
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Method not allowed' });
          return;
        }

        let body = '';
        let totalBytes = 0;
        let aborted = false;

        req.on('data', (chunk) => {
          if (aborted) return;
          totalBytes += chunk.length;
          if (totalBytes > MAX_BODY_BYTES) {
            aborted = true;
            sendJson(res, 413, { ok: false, error: 'Payload exceeds 5 MB limit' });
            req.destroy();
            return;
          }
          body += chunk.toString('utf8');
        });

        req.on('end', () => {
          if (aborted) return;
          try {
            const result = writeSeedFile(body, rootDir);
            if (!result.ok) {
              sendJson(res, result.status, { ok: false, error: result.error });
              return;
            }
            sendJson(res, 200, { ok: true });
          } catch (err) {
            sendJson(res, 500, {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        });
      });
    },
  };
}
