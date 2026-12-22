import type { PageMeta } from '../site';

export type ModuleNavVisibility = 'menu' | 'hidden';

export interface ModulePage {
  id: string;
  href: string;
  title: string;
  shortTitle?: string;
  description: string;
  seo: PageMeta;
}

export interface ModuleMeta {
  slug: string;
  href: string;
  title: string;
  navLabel: string;
  summary: string;
  navVisibility: ModuleNavVisibility;
  cardEyebrow: string;
  accent: string;
  featured?: boolean;
  pages: ModulePage[];
}

/** A hands-on activity that needs equipment or a recording, beside the lesson it goes with. */
export interface ModuleLab {
  page: ModulePage;
  lesson: ModulePage;
}

/** A named run of lessons inside a long module, such as Forces within Mechanics. */
export interface ModuleUnit {
  id: string;
  label: string;
  pages: ModulePage[];
  labs?: ModuleLab[];
}

export interface ModulePathGroup {
  id: string;
  href: string;
  navLabel: string;
  summary: string;
  cardEyebrow: string;
  navVisibility: ModuleNavVisibility;
  /** Lessons in reading order. With units, the lessons of every unit in turn. */
  pages: ModulePage[];
  units?: ModuleUnit[];
}
