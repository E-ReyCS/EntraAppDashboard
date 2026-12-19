import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING } from '../config/defaults';
import { GraphClient } from '../graph/client';
import { readZip } from '../lib/zipTestUtils';
import { scoreApps } from '../scoring';
import { ALL, cleanApp } from '../scoring/testUtils';
import type { AppRecord } from '../types';
import { collectEvidence, demoEvidence, summarizeEvidence, toAudit, toSignIn } from './evidence';
import { buildEvidencePack, timelineRows } from './pack';
import { generateRunbook, huntingQueries, psq, runbookActions } from './runbook';

const NOW = new Date('2026-12-19T00:00:00Z');
const G = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const score = (a: AppRecord) => scoreApps([a], DEFAULT_SCORING, NOW, ALL)[0]!;
const app = score(cleanApp({
  appId: G(1), spId: G(2), appObjectId: G(3), displayName: "O'Brien's ‘Sync’ #> evil",
  permissions: [{ resourceAppId: 'g', resourceName: 'Microsoft Graph', value: 'Application.ReadWrite.All', type: 'application', consent: 'admin' }],
  credentials: [{ id: G(9), appId: G(1), source: 'app', kind: 'secret', usage: 'clientAuth', start: '2026-01-01T00:00:00Z', end: '2027-01-01T00:00:00Z', isActiveSigningCert: false }],
}));

describe('runbook', () => {
  it('escapes names for PowerShell, including curly quotes', () => {
    expect(psq("a'b‘c’")).toBe("'a''b''c'''");
    expect(psq('line1\nline2')).toBe("'line1 line2'");
  });

  it('is a dry run by default, saves state first and only includes chosen actions', () => {
    const ps = generateRunbook({ app, tenantId: G(7), actions: ['disableSp', 'removeSecrets'], days: 30, generatedAt: NOW });
    expect(ps).toContain('$DryRun = -not $Execute');
    expect(ps.indexOf('servicePrincipal.before.json')).toBeLessThan(ps.indexOf('Update-MgServicePrincipal -ServicePrincipalId $ServicePrincipalId -AccountEnabled:$false'));
    expect(ps).toContain('Remove-MgApplicationPassword');
    expect(ps).not.toContain('KeyCredentials @()');
    expect(ps).not.toContain('confirmCompromised');
    expect(ps).toContain(`$TenantId            = '${G(7)}'`);
    expect(ps).toContain("$AppName             = 'O''Brien''s ''Sync'' #> evil'");
    // The name in the header comment can't close the comment block early
    expect(ps.split('\n').find((l) => l.includes('App:'))).not.toContain('#>');
    expect(ps).toMatch(/-Scopes @\('AuditLog.Read.All', 'Application.Read.All', 'Application.ReadWrite.All'\)/);
  });

  it('skips app registration steps for apps registered elsewhere, and refuses non-GUID ids', () => {
    const vendor = score(cleanApp({ appId: G(4), spId: G(5), appObjectId: undefined, appType: 'thirdParty' }));
    expect(runbookActions(vendor).find((a) => a.id === 'deactivateApp')?.unavailable).toMatch(/publisher/);
    const ps = generateRunbook({ app: vendor, actions: ['deactivateApp', 'removeSecrets'], days: 7, generatedAt: NOW });
    expect(ps).not.toContain('beta/applications');
    expect(ps).not.toContain('Remove-MgApplicationPassword');
    expect(ps).toContain('Remove-MgServicePrincipalPassword');
    expect(ps).toContain("'<your-tenant-id>'");
    expect(() => generateRunbook({ app: score(cleanApp({ appId: "x'; rm -rf" })), actions: [], days: 7, generatedAt: NOW })).toThrow();
  });

  it('writes hunting queries for the app', () => {
    const kql = huntingQueries(app, 30);
    expect(kql).toContain(`AppId == "${G(1)}"`);
    expect(kql).toContain('MicrosoftGraphActivityLogs');
  });
});

describe('evidence', () => {
  it('maps Graph sign-ins and audits', () => {
    const s = toSignIn({ id: '1', createdDateTime: 't', ipAddress: '1.2.3.4', location: { city: 'Paris', countryOrRegion: 'FR' }, status: { errorCode: 7000215, failureReason: 'Invalid secret' }, servicePrincipalCredentialKeyId: G(9) }, 'servicePrincipal');
    expect(s).toMatchObject({ success: false, error: '7000215: Invalid secret', location: 'Paris, FR', credentialKeyId: G(9) });
    const a = toAudit({ id: 'a', activityDateTime: 't', activityDisplayName: 'Add member to group', initiatedBy: { app: { displayName: 'X', appId: G(1).toUpperCase() } } }, G(1));
    expect(a.byApp).toBe(true);
  });

  it('collects every source with read-only GETs and keeps going after a failure', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${decodeURIComponent(input)}`);
      if (input.includes('nonInteractiveUser')) return new Response(JSON.stringify({ error: { code: 'Forbidden' } }), { status: 403 });
      const body = input.includes('signIns')
        ? { value: [{ id: input.includes('servicePrincipal') ? 'sp1' : 'u1', createdDateTime: '2026-12-18T00:00:00Z', ipAddress: '1.1.1.1' }] }
        : { value: [{ id: 'aud1', activityDateTime: '2026-12-17T00:00:00Z', activityDisplayName: 'Update application – Certificates and secrets management' }] };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    const client = new GraphClient({ getToken: async () => 't', fetchImpl, sleep: async () => {} });
    const ev = await collectEvidence(client, app, 7, NOW);
    expect(calls.every((c) => c.startsWith('GET '))).toBe(true);
    expect(calls.some((c) => c.includes(`targetResources/any(t: t/id eq '${G(2)}')`))).toBe(true);
    expect(calls.some((c) => c.includes(`initiatedBy/app/appId eq '${G(1)}'`))).toBe(true);
    expect(ev.signIns.map((s) => s.kind).sort()).toEqual(['interactive', 'servicePrincipal']);
    expect(ev.audits).toHaveLength(1); // same audit from three filters, deduped
    expect(ev.warnings).toEqual([expect.stringMatching(/Non-interactive user sign-ins: access denied/)]);
  });

  it('spots a credential that is not on the app, in demo evidence', () => {
    const ev = demoEvidence(app, 30, NOW);
    const sum = summarizeEvidence(ev, app);
    expect(sum.credentialsUsed.some((c) => !c.known)).toBe(true);
    expect(sum.credentialsUsed.some((c) => c.known)).toBe(true);
    expect(sum.suspicious.length).toBeGreaterThan(0);
    expect(sum.actionsByApp).toBe(2);
    expect(demoEvidence(app, 30, NOW)).toEqual(ev);
    expect(timelineRows(ev)[1]![0]! <= timelineRows(ev)[2]![0]!).toBe(true);
  });

  it('builds a valid evidence pack', () => {
    const ev = demoEvidence(app, 7, NOW);
    const zip = buildEvidencePack(app, ev, summarizeEvidence(ev, app), generateRunbook({ app, actions: ['disableSp'], days: 7, generatedAt: NOW }));
    const files = readZip(zip);
    for (const n of ['README.txt', 'timeline.csv', 'signins.csv', 'audits.csv', 'app.json', 'containment-runbook.ps1', 'hunting.kql']) expect(files.has(n)).toBe(true);
    expect(files.get('README.txt')).toContain('DEMO DATA');
  });
});
