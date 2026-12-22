import { runChartTests } from './chart.test.ts';
import { runDataTests } from './data.test.ts';
import { runEngineTests } from './engine.test.ts';
import { runFunctionTests } from './functions.test.ts';
import { runLessonTests } from './lesson.test.ts';
import { runSessionTests } from './session.test.ts';
import { runTextTests } from './text.test.ts';

const cases = runFunctionTests();
runTextTests();
runSessionTests();
runDataTests();
runChartTests();
runLessonTests();
const speeds = runEngineTests();
console.log(`Sheets library tests passed (${cases} function cases). ${speeds}`);
