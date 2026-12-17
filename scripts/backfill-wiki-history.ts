import { backfillWikiHistory } from "../src/lib/price-history.server";

const result = await backfillWikiHistory();
console.log(JSON.stringify(result, null, 2));
if (result.failures.length > 0) process.exitCode = 1;
