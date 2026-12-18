import { kgGetLineage } from '../api/tinkarApi';
import type { SearchResult } from '../api/types';

/** The top of every Tinkar hierarchy: KernelConcept.ROOT_VERTEX. */
export const NAVIGATOR_ROOT = {
  id: '7c21b6c5-cf11-5af9-893b-743f004c97f5',
  name: 'Integrated Knowledge Management',
};

/** Komet desktop's navigator follows the inferred hierarchy by default, and offers no switch. */
export const NAVIGATOR_PREMISE = 'INFERRED' as const;

export type NavigatorConcept = { id: string; name: string };

/**
 * A request to open the tree down to a concept and pick it: the line of concepts from the root
 * to it, root first. A new nonce asks again, even for the same concept.
 */
export type NavigatorReveal = { line: NavigatorConcept[]; nonce: number };

export function nameOf(result: SearchResult): string {
  return result.descriptions.regularName || result.descriptions.fullyQualifiedName || result.publicId[0];
}

/**
 * The line from the root down to a concept, as Show in Navigator needs it. Throws, with a reason
 * to show, when the service cannot answer or the concept does not reach the root.
 */
export async function lineageOf(conceptId: string, conceptName: string): Promise<NavigatorConcept[]> {
  const response = await kgGetLineage(conceptId, { premiseType: NAVIGATOR_PREMISE });
  if (!response.success) {
    throw new Error(response.errorMessage || `Could not find where ${conceptName} sits in the hierarchy`);
  }
  const line = response.results.map((r) => ({ id: r.publicId[0], name: nameOf(r) }));
  if (line.length === 0 || line[0].id !== NAVIGATOR_ROOT.id) {
    throw new Error(`${conceptName} is not under ${NAVIGATOR_ROOT.name} in the inferred hierarchy`);
  }
  return line;
}
