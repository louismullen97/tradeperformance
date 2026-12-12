// Runs every simulated trading style through import and analysis and prints what Tradelens found.
// Usage: npx vite-node scripts/simulate.ts
import { JOURNALS } from '../src/domain/sim/strategies';
import { runSim } from '../src/domain/sim/run';

for (const make of JOURNALS) {
  const r = runSim(make());
  const pass = r.checks.filter((c) => c.pass).length;
  console.log(`\n## ${r.name}  (${pass}/${r.checks.length} found)`);
  console.log(`   ${r.records} rows → ${r.imported} imported, ${r.needsAttention} need attention, ${r.excluded} excluded ${JSON.stringify(r.issues)}`);
  console.log(`   taken ${r.taken.count} · win ${r.taken.winRate == null ? '—' : Math.round(r.taken.winRate * 100) + '%'} · net ${r.taken.netR.toFixed(1)}R · setups: ${r.setups.join(', ')}`);
  console.log(`   mapped: ${Object.entries(r.mapping).map(([k, v]) => `${k}←${v}`).join(', ')}`);
  for (const c of r.checks) console.log(`   ${c.pass ? '✓' : '✗'} ${c.what}: planted ${c.planted} · found ${c.found}`);
}
