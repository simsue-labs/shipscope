import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  DonutChart,
  EmptyState,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tag,
  Text,
  Toggle,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

/* ------------------------------------------------------------------ styles */

const pageStyle = xcss({
  backgroundColor: 'elevation.surface',
  padding: 'space.400',
  minHeight: '100%',
});

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'border.radius.200',
  padding: 'space.300',
  boxShadow: 'elevation.shadow.raised',
});

const heroStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'border.radius.200',
  padding: 'space.400',
  boxShadow: 'elevation.shadow.raised',
});

const growStyle = xcss({ flexGrow: 1 });
const growWideStyle = xcss({ flexGrow: 2 });
const growNarrowStyle = xcss({ flexGrow: 1, minWidth: '260px' });

const trackStyle = xcss({
  backgroundColor: 'color.background.neutral',
  borderRadius: 'border.radius.100',
  height: '8px',
  width: '100%',
});

const hairlineStyle = xcss({
  borderBlockStartColor: 'color.border',
  borderBlockStartWidth: 'border.width',
  borderBlockStartStyle: 'solid',
});

const barStyle = (widthPct, tone) =>
  xcss({
    backgroundColor:
      tone === 'danger'
        ? 'color.background.danger.bold'
        : tone === 'warning'
        ? 'color.background.warning.bold'
        : tone === 'success'
        ? 'color.background.success.bold'
        : 'color.background.information.bold',
    borderRadius: 'border.radius.100',
    height: '8px',
    width: `${Math.max(2, Math.min(100, widthPct))}%`,
  });

const TONE = {
  critical: { text: 'color.text.danger', bar: 'danger', tag: 'red', lozenge: 'removed' },
  high: { text: 'color.text.warning', bar: 'warning', tag: 'orange', lozenge: 'moved' },
  medium: { text: 'color.text.information', bar: 'info', tag: 'blue', lozenge: 'new' },
  low: { text: 'color.text.subtlest', bar: 'success', tag: 'green', lozenge: 'default' },
};

const VERDICT_TONE = { ontrack: 'success', holding: 'info', slipping: 'warning', atrisk: 'danger' };

function prettyDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

/* --------------------------------------------------------------- primitives */

const Bar = ({ value, tone }) => (
  <Box xcss={trackStyle}>
    <Box xcss={barStyle(Math.round(value * 100), tone)} />
  </Box>
);

const StatBlock = ({ label, value, sub, tone }) => (
  <Box xcss={growStyle}>
    <Stack space="space.050">
      <Text size="small" color="color.text.subtlest">
        {label}
      </Text>
      <Text size="large" weight="bold" color={tone ? TONE[tone].text : 'color.text'}>
        {value}
      </Text>
      {sub ? (
        <Text size="small" color="color.text.subtlest">
          {sub}
        </Text>
      ) : null}
    </Stack>
  </Box>
);

const ConfidenceCard = ({ model, simulated }) => {
  const tone = VERDICT_TONE[model.verdict.key] || 'info';
  return (
    <Box xcss={heroStyle}>
      <Inline space="space.400" alignBlock="center" spread="space-between">
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center">
            <Text size="small" weight="bold" color="color.text.subtlest">
              RELEASE CONFIDENCE
            </Text>
            <Lozenge appearance={tone === 'success' ? 'success' : tone === 'danger' ? 'removed' : tone === 'warning' ? 'moved' : 'new'}>
              {model.verdict.label}
            </Lozenge>
          </Inline>
          <Inline space="space.100" alignBlock="center">
            <Box xcss={xcss({ color: TONE[tone === 'success' ? 'low' : tone === 'danger' ? 'critical' : tone === 'warning' ? 'high' : 'medium'].text })}>
              <Heading as="h1" level="h900">
                {model.confidence}
              </Heading>
            </Box>
            <Text size="large" color="color.text.subtlest">
              / 100
            </Text>
            {simulated ? (
              <Tag text={`${simulated.from} → ${model.confidence}`} color={model.confidence >= simulated.from ? 'green' : 'red'} />
            ) : null}
          </Inline>
          <Text>{model.verdict.line}</Text>
          <Text size="small" color="color.text.subtlest">
            {model.scopeLabel} · {model.totals.remaining} issues · {model.totals.pointsRemaining} pts remaining ·{' '}
            {model.totals.done} done
          </Text>
        </Stack>

        <Inline space="space.400" alignBlock="start">
          <StatBlock
            label="Blocked"
            value={model.metrics.blocked.issues}
            sub={`${model.metrics.blocked.points} pts`}
            tone="critical"
          />
          <StatBlock label="Reopened" value={model.metrics.rework.issues} sub={`${model.metrics.rework.points} pts`} tone="high" />
          <StatBlock label="Unowned" value={model.metrics.unassigned.issues} sub={`${model.metrics.unassigned.points} pts`} tone="high" />
          <StatBlock label="Overdue" value={model.metrics.overdue.issues} sub="past due date" tone="critical" />
        </Inline>
      </Inline>
    </Box>
  );
};

const DriverRow = ({ driver }) => {
  const tone = driver.impact >= 6 ? 'danger' : driver.impact >= 3 ? 'warning' : 'info';
  return (
    <Box paddingBlock="space.100">
      <Inline space="space.200" alignBlock="center" spread="space-between">
        <Box xcss={growWideStyle}>
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Text weight="medium">{driver.label}</Text>
              <Text size="small" color="color.text.subtlest">
                {driver.affected} issue{driver.affected === 1 ? '' : 's'} · {driver.affectedPoints} pts
              </Text>
            </Inline>
            <Bar value={driver.share} tone={tone} />
          </Stack>
        </Box>
        <Box xcss={growNarrowStyle}>
          <Text size="small" color="color.text.subtlest">
            {driver.note}
          </Text>
        </Box>
        <Box xcss={xcss({ minWidth: '56px', textAlign: 'right' })}>
          <Text weight="bold" color={tone === 'danger' ? 'color.text.danger' : tone === 'warning' ? 'color.text.warning' : 'color.text.subtlest'}>
            -{driver.impact}
          </Text>
        </Box>
      </Inline>
    </Box>
  );
};

const RiskRow = ({ risk, expanded, detail, onToggle, onPost, posted, posting }) => {
  const tone = TONE[risk.level] || TONE.low;
  return (
    <Box paddingBlock="space.200">
      <Inline space="space.200" alignBlock="start" spread="space-between">
        <Box xcss={growWideStyle}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Lozenge appearance={tone.lozenge}>{risk.levelLabel}</Lozenge>
              <Link href={`/browse/${risk.key}`} target="_blank">
                {risk.key}
              </Link>
              <Text weight="medium">{risk.summary}</Text>
            </Inline>
            <Inline space="space.050" shouldWrap>
              {risk.evidence.map((e, i) => (
                <Tag key={`${risk.key}-${i}`} text={e.label} color={e.tone === 'danger' ? 'red' : e.tone === 'warning' ? 'orange' : 'gray'} />
              ))}
            </Inline>
            <Text size="small" color="color.text.subtlest">
              {risk.status}
              {risk.points !== null ? ` · ${risk.points} pts` : ' · no estimate'}
              {risk.due ? ` · due ${prettyDate(risk.due)}` : ''}
              {risk.owner ? '' : ' · no owner'}
            </Text>
          </Stack>
        </Box>
        <Inline space="space.100" alignBlock="center">
          <Text weight="bold" size="large" color={tone.text}>
            {risk.score}
          </Text>
          <Button appearance="subtle" onClick={() => onToggle(risk.key)}>
            {expanded ? 'Hide' : 'Inspect'}
          </Button>
        </Inline>
      </Inline>

      {expanded ? (
        <Box
          xcss={xcss({
            backgroundColor: 'elevation.surface.sunken',
            borderRadius: 'border.radius.200',
            padding: 'space.200',
            marginBlockStart: 'space.200',
          })}
        >
          <Stack space="space.150">
            <Text size="small" weight="bold" color="color.text.subtlest">
              WHY THIS SCORE
            </Text>
            {detail && detail.risk ? (
              <Stack space="space.050">
                {detail.risk.allEvidence.map((e, i) => (
                  <Text
                    key={i}
                    size="small"
                    color={e.tone === 'danger' ? 'color.text.danger' : e.tone === 'warning' ? 'color.text.warning' : 'color.text.subtle'}
                  >
                    • {e.detail || e.label}
                  </Text>
                ))}
                {detail.risk.blockers && detail.risk.blockers.length ? (
                  <Box paddingBlockStart="space.100">
                  <Inline space="space.100" shouldWrap>
                    <Text size="small" weight="bold" color="color.text.subtlest">
                      WAITING ON
                    </Text>
                    {detail.risk.blockers.map((b) => (
                      <Inline key={b.key} space="space.050" alignBlock="center">
                        <Link href={`/browse/${b.key}`} target="_blank">
                          {b.key}
                        </Link>
                        <Text size="small" color="color.text.subtlest">
                          {b.status}
                          {b.assignee ? '' : ' · no owner'}
                        </Text>
                      </Inline>
                    ))}
                  </Inline>
                  </Box>
                ) : null}
                <Text size="small" color="color.text.subtlest">
                  Risk {detail.rank} of {detail.total} in {detail.scopeLabel} · release confidence {detail.confidence}/100
                </Text>
              </Stack>
            ) : (
              <Inline space="space.100" alignBlock="center">
                <Spinner size="small" />
                <Text size="small" color="color.text.subtlest">
                  Reading the evidence…
                </Text>
              </Inline>
            )}
            <Inline space="space.100" alignBlock="center">
              {posted ? (
                <Tag text="Risk note posted to Jira" color="green" />
              ) : (
                <Button appearance="primary" onClick={() => onPost(risk.key, detail)} isDisabled={posting || !detail || !detail.risk}>
                  {posting ? 'Posting…' : 'Post risk note to Jira'}
                </Button>
              )}
              <Link href={`/browse/${risk.key}`} target="_blank">
                Open in Jira
              </Link>
            </Inline>
          </Stack>
        </Box>
      ) : null}
    </Box>
  );
};

/* ---------------------------------------------------------------- boundary */

class Boundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <Box xcss={pageStyle}>
          <SectionMessage appearance="error" title="Shipscope UI error">
            <Text>{String(this.state.error && this.state.error.message)}</Text>
          </SectionMessage>
        </Box>
      );
    }
    return this.props.children;
  }
}

/* --------------------------------------------------------------------- app */

const App = () => {
  const [bootstrap, setBootstrap] = useState(null);
  const [projectKey, setProjectKey] = useState(null);
  const [scopes, setScopes] = useState([]);
  const [scopeId, setScopeId] = useState(null);
  const [model, setModel] = useState(null);
  const [simulated, setSimulated] = useState(null);
  const [simulate, setSimulate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [openKey, setOpenKey] = useState(null);
  const [detail, setDetail] = useState(null);
  const [posting, setPosting] = useState(false);
  const [postedKey, setPostedKey] = useState(null);

  const scopeOf = (id) => scopes.find((s) => s.id === id);

  const load = useCallback(
    async (proj, scope) => {
      setLoading(true);
      setError(null);
      const res = await invoke('getOverview', { projectKey: proj, scope });
      if (res && res.error) setError(res.error);
      else setModel(res);
      setLoading(false);
    },
    [],
  );

  useEffect(() => {
    (async () => {
      const boot = await invoke('getBootstrap');
      if (boot && boot.error) {
        setError(boot.error);
        setLoading(false);
        return;
      }
      setBootstrap(boot);
      setProjectKey(boot.project.key);
      setScopes(boot.scopes);
      const first = boot.scopes.length ? boot.scopes[0].id : 'all';
      setScopeId(first);
      await load(boot.project.key, boot.scopes.length ? boot.scopes[0] : { type: 'all' });
    })();
  }, [load]);

  const onProjectChange = async (option) => {
    const proj = option.value;
    setProjectKey(proj);
    setSimulate(false);
    setSimulated(null);
    const res = await invoke('getScopes', { projectKey: proj });
    const nextScopes = res && res.scopes ? res.scopes : [{ id: 'all', type: 'all', label: 'All unresolved work' }];
    setScopes(nextScopes);
    const next = nextScopes[0];
    setScopeId(next.id);
    await load(proj, next);
  };

  const onScopeChange = async (option) => {
    const scope = scopeOf(option.value);
    setScopeId(option.value);
    setSimulate(false);
    setSimulated(null);
    await load(projectKey, scope);
  };

  const toggleRow = async (key) => {
    if (openKey === key) {
      setOpenKey(null);
      setDetail(null);
      return;
    }
    setOpenKey(key);
    setDetail(null);
    const res = await invoke('getIssueRisk', { issueKey: key });
    if (res && !res.error) setDetail(res);
  };

  const postNote = async (key, info) => {
    if (!info || !info.risk) return;
    setPosting(true);
    const lines = info.risk.allEvidence.map((e) => `- ${e.detail || e.label}`).join('\n');
    const text = [
      `Shipscope risk note — ${info.risk.levelLabel} (${info.risk.score}/100)`,
      '',
      `Risk ${info.rank} of ${info.total} in ${info.scopeLabel} (release confidence ${info.confidence}/100, ${info.verdict.label}).`,
      '',
      'Evidence from Jira:',
      lines || '- no adverse signals',
      '',
      'Generated by Shipscope.',
    ].join('\n');
    const res = await invoke('postNote', { issueKey: key, text });
    setPosting(false);
    if (res && res.ok) setPostedKey(key);
  };

  const shown = simulate && simulated && !simulated.error ? simulated : model;

  const topTwo = useMemo(() => (model && model.riskIssues ? model.riskIssues.slice(0, 2).map((r) => r.key) : []), [model]);

  const onSimulate = async () => {
    if (!model) return;
    if (simulate) {
      setSimulate(false);
      setSimulated(null);
      return;
    }
    if (!topTwo.length) return;
    setSimulate(true);
    const res = await invoke('getOverview', { projectKey, scope: scopeOf(scopeId), deferredKeys: topTwo });
    if (res && !res.error) setSimulated(res);
  };

  if (error) {
    return (
      <Box xcss={pageStyle}>
        <SectionMessage appearance="error" title="Shipscope could not read this project">
          <Text>{error}</Text>
        </SectionMessage>
      </Box>
    );
  }

  if (!bootstrap || (loading && !model)) {
    return (
      <Box xcss={pageStyle}>
        <Stack space="space.200" alignInline="center">
          <Spinner size="large" />
          <Text color="color.text.subtlest">Reading the work graph…</Text>
        </Stack>
      </Box>
    );
  }

  const projectOptions = bootstrap.projects.map((p) => ({ label: `${p.key} · ${p.name}`, value: p.key }));
  const scopeOptions = scopes.map((s) => ({ label: s.label, value: s.id }));

  return (
    <Box xcss={pageStyle}>
      <Stack space="space.300">
        <Inline space="space.200" alignBlock="center" spread="space-between">
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Text size="large" weight="bold">
                Release confidence, with evidence
              </Text>
              <Tag text="Forge · Jira" color="blue" />
            </Inline>
            <Text size="small" color="color.text.subtlest">
              Scored from the work graph: blockers, rework, estimate drift, ownership and deadlines.
            </Text>
          </Stack>
          <Inline space="space.100" alignBlock="center">
            <Box xcss={xcss({ minWidth: '240px' })}>
              <Select options={projectOptions} value={projectOptions.find((o) => o.value === projectKey)} onChange={onProjectChange} />
            </Box>
            <Box xcss={xcss({ minWidth: '200px' })}>
              <Select options={scopeOptions} value={scopeOptions.find((o) => o.value === scopeId)} onChange={onScopeChange} />
            </Box>
            <Button appearance="subtle" onClick={() => load(projectKey, scopeOf(scopeId))} isDisabled={loading}>
              Refresh
            </Button>
          </Inline>
        </Inline>

        {loading ? (
          <Inline space="space.100" alignBlock="center">
            <Spinner size="small" />
            <Text size="small" color="color.text.subtlest">
              Rescoring…
            </Text>
          </Inline>
        ) : null}

        {model && model.empty ? (
          <Box xcss={cardStyle}>
            <EmptyState header="Nothing in scope yet" description={`${model.scopeLabel} has no open issues. Pick another release, or add work to this sprint.`} />
          </Box>
        ) : null}

        {model && model.empty ? null : (
          <>
            {simulate && simulated ? (
              <SectionMessage appearance="info" title="Simulating a scope change">
                <Text size="small">
                  {topTwo.join(' and ')} moved out of {model.scopeLabel}. The confidence, drivers and register below reflect the reduced
                  scope.
                </Text>
              </SectionMessage>
            ) : null}
            <ConfidenceCard model={shown} simulated={simulated ? { from: model.confidence } : null} />

            <Inline space="space.300" alignBlock="stretch">
              <Box xcss={cardStyle}>
                <Stack space="space.200">
                  <Inline space="space.100" alignBlock="center" spread="space-between">
                    <Heading as="h3" level="h400">
                      What is eroding confidence
                    </Heading>
                    <Text size="small" color="color.text.subtlest">
                      weight × share of remaining scope
                    </Text>
                  </Inline>
                  {shown.drivers.map((d) => (
                    <DriverRow key={d.key} driver={d} />
                  ))}
                  <Box xcss={hairlineStyle} paddingBlockStart="space.200">
                    <Inline space="space.100" alignBlock="center" spread="space-between">
                      <Text size="small" color="color.text.subtlest">
                        Simulate moving the two riskiest issues out of scope
                      </Text>
                      <Toggle isChecked={simulate} onChange={onSimulate} label="Simulate" />
                    </Inline>
                    {simulated ? (
                      <Box paddingBlockStart="space.100">
                        <Inline space="space.100" alignBlock="center">
                          <Text weight="bold" color={simulated.confidence >= model.confidence ? 'color.text.success' : 'color.text.danger'}>
                            {model.confidence} → {simulated.confidence}
                          </Text>
                          <Text size="small" color="color.text.subtlest">
                            if {topTwo.join(' and ')} move out of this release
                          </Text>
                        </Inline>
                      </Box>
                    ) : null}
                  </Box>
                </Stack>
              </Box>

              <Box xcss={xcss({ ...cardStyle, flexGrow: 1, minWidth: '320px' })}>
                <Stack space="space.100">
                  <Heading as="h3" level="h400">
                    Risk mix
                  </Heading>
                  <Text size="small" color="color.text.subtlest">
                    {shown.riskIssues.length} open issues by risk level
                  </Text>
                  <DonutChart
                    data={[
                      { label: 'Critical', value: shown.mix.critical, key: 'critical' },
                      { label: 'High', value: shown.mix.high, key: 'high' },
                      { label: 'Medium', value: shown.mix.medium, key: 'medium' },
                      { label: 'Low', value: shown.mix.low, key: 'low' },
                    ].filter((d) => d.value > 0)}
                    colorAccessor="key"
                    labelAccessor="label"
                    valueAccessor="value"
                    colorPalette={[
                      { key: 'critical', value: '#C9372C' },
                      { key: 'high', value: '#E56910' },
                      { key: 'medium', value: '#357DE8' },
                      { key: 'low', value: '#22A06B' },
                    ]}
                    height={200}
                    width={300}
                    innerRadius={55}
                    outerRadius={88}
                    hideMenu
                    showBorder={false}
                  />
                  {model.externalBlockers && model.externalBlockers.length ? (
                    <Box xcss={hairlineStyle} paddingBlockStart="space.200">
                      <Stack space="space.100">
                        <Text size="small" weight="bold" color="color.text.subtlest">
                          WAITING ON OTHER TEAMS
                        </Text>
                        {model.externalBlockers.map((b) => (
                          <Inline key={b.key} space="space.100" alignBlock="center" spread="space-between">
                            <Inline space="space.100" alignBlock="center">
                              <Link href={`/browse/${b.key}`} target="_blank">
                                {b.key}
                              </Link>
                              <Text size="small" color="color.text.subtlest">
                                {b.status}
                                {b.assignee ? '' : ' · no owner'}
                              </Text>
                            </Inline>
                            <Text size="small" color="color.text.subtlest">
                              blocks {b.blocks.join(', ')}
                            </Text>
                          </Inline>
                        ))}
                      </Stack>
                    </Box>
                  ) : null}
                </Stack>
              </Box>
            </Inline>

            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Inline space="space.100" alignBlock="center" spread="space-between">
                  <Stack space="space.050">
                    <Heading as="h3" level="h400">
                      Where to look first
                    </Heading>
                    <Text size="small" color="color.text.subtlest">
                      Every score is evidence you can open in Jira
                    </Text>
                  </Stack>
                  <Inline space="space.100" alignBlock="center">
                    <Badge appearance="default">{shown.riskIssues.length}</Badge>
                    <Text size="small" color="color.text.subtlest">
                      open issues ranked
                    </Text>
                  </Inline>
                </Inline>
                {(showAll ? shown.riskIssues : shown.riskIssues.slice(0, 8)).map((risk, index) => (
                  <Box key={risk.key} xcss={index === 0 ? undefined : hairlineStyle}>
                    <RiskRow
                      risk={risk}
                      expanded={openKey === risk.key}
                      detail={openKey === risk.key ? detail : null}
                      onToggle={toggleRow}
                      onPost={postNote}
                      posted={postedKey === risk.key}
                      posting={posting}
                    />
                  </Box>
                ))}
                {shown.riskIssues.length > 8 ? (
                  <Inline alignBlock="center" alignInline="center" space="space.050">
                    <Button appearance="subtle" onClick={() => setShowAll(!showAll)}>
                      {showAll ? 'Show top 8' : `Show all ${shown.riskIssues.length}`}
                    </Button>
                  </Inline>
                ) : null}
              </Stack>
            </Box>

            {model.capped ? (
              <SectionMessage appearance="warning" title="Large scope">
                <Text size="small">
                  This scope has more than {model.limit} issues. Shipscope scored the first {model.limit} returned by Jira; narrow the
                  scope to a release or sprint for a complete score.
                </Text>
              </SectionMessage>
            ) : null}
            <Inline space="space.100" alignBlock="center" spread="space-between">
              <Text size="small" color="color.text.subtlest">
                Scored from {model.totals.issues} issues · read as you, so nothing you cannot open is used · {new Date(model.generatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} UTC
              </Text>
              <Text size="small" color="color.text.subtlest">
                Inspect any issue to see the evidence
              </Text>
            </Inline>
          </>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <Boundary>
      <App />
    </Boundary>
  </React.StrictMode>,
);
