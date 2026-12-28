import base from './playwright.config.ts';
import '../../spike-browser.ts';
const out = process.env.SPIKE_OUT!;
export default { ...base, outputDir: `${out}/artifacts`, reporter: [['list'], ['json', { outputFile: `${out}/report.json` }]] };
