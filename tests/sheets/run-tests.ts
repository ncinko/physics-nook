import { runEngineTests } from './engine.test.ts';
import { runFunctionTests } from './functions.test.ts';
import { runTextTests } from './text.test.ts';

const cases = runFunctionTests();
runTextTests();
const speeds = runEngineTests();
console.log(`Sheets library tests passed (${cases} function cases). ${speeds}`);
