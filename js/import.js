// Single entry for the Import dialog: detect what was pasted/dropped and convert it. Pure/DOM-free.
import { isCurlCommand, parseCurlMany } from './curl.js';
import { detectPostman, importPostmanCollection, importPostmanEnvironment } from './postman.js';
import { isOpenApi, importOpenApi } from './openapi.js';
import { createLogger } from './log.js';
const log = createLogger('import');

/**
 * @returns {{kind:'curl'|'postman-collection'|'postman-environment'|'openapi'|'devstudio', requests?:[], collection?:object, collections?:[], environments?:[], environment?:object, warnings:string[], stats?:object}}
 * @throws Error when the text is not recognised
 */
export function importText(text) {
  const t = String(text || '').trim();
  if (!t) throw new Error('Nothing to import');
  if (isCurlCommand(t)) {
    const { requests, warnings } = parseCurlMany(t);
    log.info('detected curl', { requests: requests.length });
    return { kind: 'curl', requests, warnings };
  }
  let obj;
  try { obj = JSON.parse(t); } catch {
    if (/^\s*(openapi|swagger)\s*:/m.test(t)) throw new Error('YAML OpenAPI is not supported yet. Convert it to JSON first.');
    throw new Error('Unrecognised format. Paste a cURL command, or a Postman / OpenAPI / Dev Studio JSON file.');
  }
  const pm = detectPostman(obj);
  if (pm === 'collection') { log.info('detected postman collection'); return { kind: 'postman-collection', ...importPostmanCollection(obj) }; }
  if (pm === 'environment' || pm === 'globals') { const r = importPostmanEnvironment(obj); log.info('detected postman environment', { vars: r.environment.vars.length }); return { kind: 'postman-environment', ...r }; }
  if (isOpenApi(obj)) { log.info('detected openapi'); return { kind: 'openapi', ...importOpenApi(obj) }; }
  if (Array.isArray(obj.collections) || Array.isArray(obj.environments)) return { kind: 'devstudio', collections: obj.collections || [], environments: obj.environments || [], history: obj.history || [], warnings: [] };
  throw new Error('Unrecognised JSON. Expected a Postman collection/environment, an OpenAPI/Swagger document, or a Dev Studio export.');
}
