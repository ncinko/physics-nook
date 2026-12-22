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

export interface ModulePathGroup {
  id: string;
  href: string;
  navLabel: string;
  summary: string;
  cardEyebrow: string;
  navVisibility: ModuleNavVisibility;
  pages: ModulePage[];
}
