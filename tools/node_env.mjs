// Lets node scripts use the site's own engine with the local data files.
import fs from 'node:fs'; import * as E from '../web/engine.js';
const dir = new URL('../web/data/', import.meta.url);
for (const f of fs.readdirSync(dir)) E.setData(f.replace('.json', ''), JSON.parse(fs.readFileSync(new URL(f, dir))));
export { E };
