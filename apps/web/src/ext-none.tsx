// Extension slot: a build can plug extra screens into ALTTER. The standard build has none.
import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';

export type WebExt = {
  /** an extra Studio tab (optionally in place of a built-in one) */
  studioTab?: { id: string; replaces?: string; label: () => string; icon: LucideIcon; Pane: ComponentType };
};
const ext: WebExt = {};
export default ext;
