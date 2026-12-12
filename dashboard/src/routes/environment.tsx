import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'

import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { api, qk } from '@/lib/api'

import type { EnvironmentReport } from '../../../src/core/dashboard-environment-types'

export const Route = createFileRoute('/environment')({
  component: EnvironmentPage,
})

const card = 'min-w-0 rounded-md border border-[var(--color-border)] p-4'
const heading = 'font-mono text-sm font-semibold mb-3'
const muted = 'text-xs text-[var(--color-text-secondary)] leading-relaxed'
const control = 'rounded border border-[var(--color-border)] bg-[var(--color-bg-surface)] px-3 py-1.5 text-xs font-mono'

function Status({ value }: { value: string }) {
  const color = ['passed', 'current', 'native'].includes(value)
    ? 'text-green-800 dark:text-green-400'
    : ['failed', 'missing', 'unsupported'].includes(value)
      ? 'text-red-700 dark:text-red-400'
      : 'text-amber-800 dark:text-amber-300'
  return <span className={`font-mono text-xs ${color}`}>{value}</span>
}

function Inventory({ title, items }: { title: string; items: string[] }) {
  return (
    <details className={card}>
      <summary className="cursor-pointer font-mono text-xs font-semibold">
        {title} ({items.length})
      </summary>
      {items.length === 0 && <p className={muted}>None detected.</p>}
      <ul className="mt-2 space-y-1 font-mono text-xs">
        {items.map(item => <li key={item}>{item}</li>)}
      </ul>
    </details>
  )
}

function ProviderChecks({ report }: { report: EnvironmentReport }) {
  return (
    <section>
      <h2 className={heading}>Provider checks</h2>
      <div className="space-y-2">
        {report.diagnostics.map(({ provider, findings, status }) => (
          <details className={card} key={provider}>
            <summary className="cursor-pointer text-sm">
              <strong className="font-mono">{provider}</strong>
              {provider === report.primary && <span className={muted}> · primary</span>}
              {' · '}<Status value={status} /> · {findings.length} {findings.length === 1 ? 'finding' : 'findings'}
            </summary>
            {status === 'current' && <p className={muted}>All checked files match the expected resources.</p>}
            {status === 'unknown' && <p className={muted}>Run ahk check locally to investigate.</p>}
            <ul className="divide-y divide-[var(--color-border)]">
              {findings.map(({ path, status, remedy }) => (
                <li className="py-2" key={path + status}>
                  <Status value={status} /> <code className="text-xs">{path}</code>
                  <p className={muted}>{remedy}</p>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  )
}

function CapabilityMatrix({ report }: { report: EnvironmentReport }) {
  const profiles = report.capabilities
  return (
    <section className={card}>
      <h2 className={heading}>Capability matrix</h2>
      <p className={muted}>AHK defaults for each adapter. Check the active client before relying on permissions or delegation.</p>
      <div role="region" aria-label="Compare provider capabilities" tabIndex={0} className="overflow-x-auto py-3">
        <table className="w-full text-left text-xs whitespace-nowrap">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 bg-[var(--color-bg-base)] py-2 pr-3">Capability</th>
              {profiles.map(({ provider }) => <th scope="col" key={provider} className="px-3">{provider}</th>)}
            </tr>
          </thead>
          <tbody>
            {Object.keys(profiles[0]?.capabilities ?? {}).map(key => (
              <tr key={key} className="border-t border-[var(--color-border)]">
                <th scope="row" className="sticky left-0 bg-[var(--color-bg-base)] py-2 pr-3 text-left font-normal capitalize">
                  {key === 'mcp' ? 'MCP' : key.replace(/[A-Z]/g, match => ' ' + match.toLowerCase())}
                </th>
                {profiles.map(({ provider, capabilities }) => (
                  <td key={provider} className="px-3"><Status value={capabilities[key]?.level ?? 'unknown'} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="mb-1 font-mono text-xs font-semibold">Manual checks and native locations</h3>
      {profiles.map(({ provider, capabilities, manualSteps }) => (
        <details key={provider} className="py-1">
          <summary className="cursor-pointer text-xs">{provider}{report.configured.includes(provider) && ' · configured'}</summary>
          <ul className={`ml-5 list-disc py-2 ${muted}`}>
            {manualSteps.map(step => <li key={step}>{step}</li>)}
            {Object.entries(capabilities).map(([key, detail]) => <li key={key}>{detail.detail}</li>)}
          </ul>
        </details>
      ))}
    </section>
  )
}

function Architecture({ report, select }: { report: EnvironmentReport; select: (task: number) => void }) {
  const { rules, taskIds, selectedTask } = report
  return (
    <section className={card}>
      <h2 className={heading}>Architecture rules</h2>
      {!rules.length && <p className={muted}>No architecture rules configured.</p>}
      {!!rules.length && (
        <>
          {taskIds.length > 0 && (
            <label className={muted}>
              Task evidence{' '}
              <select value={selectedTask ?? ''} className={control} onChange={e => select(Number(e.target.value))}>
                {!selectedTask && <option disabled value="">Select a task</option>}
                {taskIds.map(id => <option value={id} key={id}>#{id}</option>)}
              </select>
            </label>
          )}
          <ul className="divide-y divide-[var(--color-border)]">
            {rules.map(rule => (
              <li key={rule.id} className="py-2 text-xs">
                <code>{rule.id}</code> · {rule.mandatory ? 'Required health check' : 'Guidance'}
                {rule.review && ' · Independent review required'} · <Status value={rule.status} />{' '}
                {selectedTask !== null && rule.actionId !== null && (
                  <Link className="underline" to="/tasks/$id" params={{ id: String(selectedTask) }} hash={`action-${rule.actionId}`}>
                    Evidence #{rule.actionId}
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <p className={muted}>Pending checks need a fresh task health result for the matching rule ID. Review approval is separate.</p>
        </>
      )}
    </section>
  )
}

function EnvironmentPage() {
  const [taskId, setTaskId] = useState<number>()
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: qk.environment(taskId),
    queryFn: () => api.environment(taskId),
  })
  const inventory = data?.inventory
  return (
    <div>
      <PageHeader title="Environment" subtitle="Read-only project diagnostics"
        right={<button type="button" className={control} disabled={isFetching} onClick={() => void refetch()}>
          {isFetching ? 'Checking…' : 'Refresh'}
        </button>}
      />
      {isFetching && !data && <LoadingState />}
      {isError && <p role="alert" className="p-6 text-sm">Cannot refresh the environment. Check the dashboard connection and retry.</p>}
      {data && inventory && (
        <div className="p-4 md:p-6 max-w-6xl space-y-5 [overflow-wrap:anywhere]">
          <div className={muted}>
            <p>AHK {data.version} · Configured: {data.configured.join(', ')} · Detected: {inventory.providers.join(', ') || 'none'}</p>
            <p>Refresh checks files. Restart the dashboard after editing project settings.</p>
          </div>
          {data.warnings.length > 0 && <div role="alert" className="text-xs text-amber-800 dark:text-amber-300">
            {data.warnings.map(message => <p key={message}>{message}</p>)}
          </div>}
          <ProviderChecks report={data} />
          <section>
            <h2 className={heading}>Project inventory</h2>
            <div className="grid items-start sm:grid-cols-2 xl:grid-cols-4 gap-2">
              <Inventory title="Agents" items={inventory.agents} />
              <Inventory title="Skills" items={inventory.skills} />
              <Inventory title="MCP servers" items={inventory.servers.map(server => `${server.name} · ${server.path}`)} />
              <Inventory title="Configuration" items={[...inventory.configs, ...inventory.instructions]} />
            </div>
            {inventory.warnings.map(message => <p className={`mt-2 ${muted}`} key={message}>{message}</p>)}
          </section>
          <CapabilityMatrix report={data} />
          <Architecture report={data} select={setTaskId} />
          <section className={card}>
            <h2 className={heading}>Updates and recovery</h2>
            <p className={muted}>Use <code>ahk upgrade --dry-run</code> in the project root to preview replacements, additions and conflicts before changing files.</p>
            <p className={`my-2 ${muted}`}>Use <code>ahk rollback --dry-run</code> to check what would be restored. Review later edits before applying any recovery.</p>
            <Inventory title="Generation backups" items={data.backups} />
          </section>
        </div>
      )}
    </div>
  )
}
