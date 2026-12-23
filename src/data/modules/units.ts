import { normalizePath } from '../../utils/paths.ts';
import type { ModuleLab, ModulePage, ModulePathGroup, ModuleUnit } from './types';

type WithUnits = Pick<ModulePathGroup, 'pages' | 'units'>;

const isAt = (page: ModulePage, path: string) => normalizePath(page.href) === normalizePath(path);

/** Every lesson in the units, in teaching order. Labs are not lessons. */
export const lessonPages = (units: ModuleUnit[]): ModulePage[] => units.flatMap((unit) => unit.pages);

/** Every lab in a group; empty for a group without units. */
export const labPages = ({ units = [] }: WithUnits): ModulePage[] =>
  units.flatMap((unit) => (unit.labs ?? []).map((lab) => lab.page));

export const findLab = ({ units = [] }: WithUnits, path: string): ModuleLab | undefined =>
  units.flatMap((unit) => unit.labs ?? []).find((lab) => isAt(lab.page, path));

/** The unit holding this path, whether it is a lesson or a lab. */
export const findUnit = ({ units = [] }: WithUnits, path: string): ModuleUnit | undefined =>
  units.find(
    (unit) =>
      unit.pages.some((page) => isAt(page, path)) ||
      (unit.labs ?? []).some((lab) => isAt(lab.page, path)),
  );
