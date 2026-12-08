import { PerformanceTabs } from '../performance/PerformanceTabs';

export function PsychologyTabs({ active, description }: { active: 'overview' | 'flow'; description: string }) {
  return <PerformanceTabs active={active === 'flow' ? 'flow' : 'psychology'} description={description} />;
}
