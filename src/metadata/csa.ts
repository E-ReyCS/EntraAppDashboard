/**
 * Optional: read metadata from Entra custom security attributes on service principals.
 * The user maps attribute names in Settings; unmapped or invalid values stay Unknown.
 */
import { cleanRecord, type MetadataMap } from './metadata';

export interface CsaMapping {
  attributeSet: string;
  businessOwner: string;
  criticality: string;
  internetFacing: string;
  documented: string;
  ssoCapable: string;
  lastReview: string;
}

export const EMPTY_CSA_MAPPING: CsaMapping = {
  attributeSet: '', businessOwner: '', criticality: '', internetFacing: '', documented: '', ssoCapable: '', lastReview: '',
};

export type CsaValues = Record<string, Record<string, unknown> | null | undefined>;

export function csaConfigured(m: CsaMapping): boolean {
  return !!m.attributeSet.trim() && (['businessOwner', 'criticality', 'internetFacing', 'documented', 'ssoCapable', 'lastReview'] as const).some((k) => m[k].trim());
}

/** Build a metadata map (keyed by appId) from each SP's customSecurityAttributes. */
export function csaMetadata(sps: { appId: string; customSecurityAttributes?: CsaValues | null }[], mapping: CsaMapping): MetadataMap {
  const out: MetadataMap = {};
  if (!csaConfigured(mapping)) return out;
  const set = mapping.attributeSet.trim();
  for (const sp of sps) {
    const values = sp.customSecurityAttributes?.[set];
    if (!values) continue;
    const pick = (name: string): unknown => {
      if (!name.trim()) return undefined;
      const v = values[name.trim()];
      return Array.isArray(v) ? v[0] : v;
    };
    const rec = cleanRecord({
      businessOwner: pick(mapping.businessOwner),
      criticality: pick(mapping.criticality),
      internetFacing: pick(mapping.internetFacing),
      documented: pick(mapping.documented),
      ssoCapable: pick(mapping.ssoCapable),
      lastReview: pick(mapping.lastReview),
    });
    if (Object.keys(rec).length) out[sp.appId] = rec;
  }
  return out;
}
