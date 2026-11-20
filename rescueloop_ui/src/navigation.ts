import { Activity, Boxes, GitBranch, LayoutDashboard, ListChecks, Radio, ShieldCheck } from 'lucide-react';
import type { ObjectId } from './Salesforce';

export const navigation = [
  { id: 'overview', label: 'Recovery overview', icon: LayoutDashboard },
  { id: 'investigation', label: 'Investigation', icon: Activity },
  { id: 'agents', label: 'Agent workbench', icon: Boxes },
  { id: 'approval', label: 'Human approval', icon: ShieldCheck },
  { id: 'salesforce', label: 'Salesforce recovery', icon: GitBranch },
  { id: 'audit', label: 'Audit & evidence', icon: ListChecks },
  { id: 'live', label: 'Live execution', icon: Radio },
] as const;
export type Page = (typeof navigation)[number]['id'];
export type Go = (page: Page, object?: ObjectId) => void;
export function locationPage(): Page {
  const hash = window.location.hash.slice(1).split("/", 1)[0];
  return navigation.find((entry) => entry.id === hash)?.id ?? 'overview';
}
