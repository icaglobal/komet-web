import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { kgGetChildren, kgGetSemantics } from '../api/tinkarApi';
import type { SearchResult } from '../api/types';
import { SemanticsView } from './SemanticsView';
import { PatternsPanel } from './PatternsPanel';

/** The top of every Tinkar hierarchy: KernelConcept.ROOT_VERTEX. */
const ROOT = {
  id: '7c21b6c5-cf11-5af9-893b-743f004c97f5',
  name: 'Integrated Knowledge Management',
};

type Selected = { id: string; name: string };

function nameOf(result: SearchResult): string {
  return result.descriptions.regularName || result.descriptions.fullyQualifiedName || result.publicId[0];
}

/**
 * One concept in the tree. Its children are asked for only when it is opened, and kept by
 * React Query, so closing and reopening it does not ask again.
 */
function TreeNode({
  id,
  name,
  depth,
  ancestors,
  selectedId,
  onSelect,
  initiallyOpen = false,
}: {
  id: string;
  name: string;
  depth: number;
  /** The concepts above this one on its path, so a cycle in the data cannot open forever. */
  ancestors: ReadonlySet<string>;
  selectedId: string | null;
  onSelect: (selected: Selected) => void;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const cycle = ancestors.has(id);

  const children = useQuery({
    queryKey: ['navigator-children', id],
    // Komet desktop's navigator follows the inferred hierarchy by default, and offers no switch.
    queryFn: () => kgGetChildren(id, { premiseType: 'INFERRED' }),
    enabled: open && !cycle,
    staleTime: 60_000,
  });

  const sorted = [...(children.data?.results ?? [])].sort((a, b) =>
    nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' }),
  );
  // Known only once opened: there is no way to tell beforehand whether a concept has children.
  const leaf = cycle || (children.isSuccess && children.data.success && sorted.length === 0);
  const below = new Set(ancestors).add(id);

  return (
    <li role="treeitem" aria-expanded={leaf ? undefined : open} aria-selected={selectedId === id}>
      <div className="navigator-row" style={{ paddingLeft: `${depth * 1.1}rem` }}>
        <button
          type="button"
          className="navigator-toggle"
          aria-label={open ? `Close ${name}` : `Open ${name}`}
          disabled={leaf}
          onClick={() => setOpen(!open)}
        >
          {leaf ? '' : open ? '▾' : '▸'}
        </button>
        <button
          type="button"
          className={`navigator-concept${selectedId === id ? ' active' : ''}`}
          onClick={() => onSelect({ id, name })}
          onDoubleClick={() => !leaf && setOpen(!open)}
          title={id}
        >
          {name}
        </button>
      </div>
      {open && !cycle && (
        <>
          {children.isLoading && (
            <div className="navigator-note" style={{ paddingLeft: `${(depth + 1) * 1.1 + 1.4}rem` }}>
              Loading…
            </div>
          )}
          {(children.isError || (children.data && !children.data.success)) && (
            <div className="navigator-note error" style={{ paddingLeft: `${(depth + 1) * 1.1 + 1.4}rem` }}>
              {children.error instanceof Error
                ? children.error.message
                : children.data?.errorMessage || 'Could not load the children'}
            </div>
          )}
          {sorted.length > 0 && (
            <ul role="group">
              {sorted.map((child) => (
                <TreeNode
                  key={child.publicId[0]}
                  id={child.publicId[0]}
                  name={nameOf(child)}
                  depth={depth + 1}
                  ancestors={below}
                  selectedId={selectedId}
                  onSelect={onSelect}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}

type NavigatorView = 'concepts' | 'patterns';

/**
 * Komet desktop's navigator: the concept hierarchy from the root, the concept picked showing its
 * details alongside, and a switch to the patterns. Each side stays mounted once shown, so
 * switching back keeps what was open and picked.
 */
export function NavigatorPanel({
  onViewMemberSemantics,
}: {
  /** Opens a pattern member's semantics, as the Patterns list offers. */
  onViewMemberSemantics: (conceptId: string, conceptName?: string) => void;
}) {
  const [view, setView] = useState<NavigatorView>('concepts');
  const [patternsOpened, setPatternsOpened] = useState(false);
  const [selected, setSelected] = useState<Selected | null>(null);

  const show = (next: NavigatorView) => {
    if (next === 'patterns') setPatternsOpened(true);
    setView(next);
  };

  const details = useQuery({
    queryKey: ['semantics', selected?.id],
    queryFn: () => kgGetSemantics(selected!.id),
    enabled: !!selected,
  });

  return (
    <div className="navigator-panel">
      <div className="navigator-switch" role="tablist" aria-label="Navigator">
        {(['concepts', 'patterns'] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            className={`navigator-switch-option${view === v ? ' active' : ''}`}
            onClick={() => show(v)}
          >
            {v === 'concepts' ? 'Concepts' : 'Patterns'}
          </button>
        ))}
      </div>

      <div className="navigator-layout" hidden={view !== 'concepts'}>
        <section className="navigator-tree" aria-label="Concept hierarchy">
          <ul role="tree" aria-label="Concepts">
            <TreeNode
              id={ROOT.id}
              name={ROOT.name}
              depth={0}
              ancestors={new Set()}
              selectedId={selected?.id ?? null}
              onSelect={setSelected}
              initiallyOpen
            />
          </ul>
        </section>

        <section className="navigator-detail" aria-label="Concept details">
          {!selected && <p className="instructions">Pick a concept to see its details.</p>}
          {selected && details.isLoading && <p className="loading">Loading {selected.name}…</p>}
          {selected && (details.isError || (details.data && !details.data.success)) && (
            <div className="error-message">
              Error:{' '}
              {details.error instanceof Error
                ? details.error.message
                : details.data?.errorMessage || 'Could not load the concept'}
            </div>
          )}
          {selected && details.data?.success && (
            <SemanticsView
              data={details.data}
              conceptName={selected.name}
              conceptId={selected.id}
            />
          )}
        </section>
      </div>

      {patternsOpened && (
        <div hidden={view !== 'patterns'}>
          <PatternsPanel onViewSemantics={onViewMemberSemantics} />
        </div>
      )}
    </div>
  );
}
