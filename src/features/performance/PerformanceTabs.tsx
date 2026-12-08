import type { ReactNode } from 'react';
import { PageHeader } from '../../ui/PageHeader';

export type PerformanceSub = 'overview' | 'tags' | 'edge';
export type AnalyseTab = PerformanceSub | 'setups' | 'psychology' | 'flow';

/** Analyse groups Performance, Strategy (setups) and Psychology under one set of tabs. */
const TABS = [
  { key: 'overview', label: 'Overview', href: '#/performance' },
  { key: 'setups', label: 'Setups', href: '#/strategy' },
  { key: 'tags', label: 'Tags', href: '#/performance/tags' },
  { key: 'psychology', label: 'Psychology', href: '#/psychology' },
  { key: 'flow', label: 'Flow', href: '#/psychology/flow' },
  { key: 'edge', label: 'Edge over time', href: '#/performance/edge' },
];

export function PerformanceTabs({ active, description, actions }: { active: AnalyseTab; description?: ReactNode; actions?: ReactNode }) {
  return <PageHeader title="Analyse" description={description ?? 'How your trades perform across setups, tags and conditions.'} tabs={TABS} activeTab={active} actions={actions} />;
}
